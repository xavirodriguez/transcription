/// <reference lib="webworker" />
import createFFmpegCore, { type FFmpegCoreModule } from '@ffmpeg/core';
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';
import type { PcmSignalStats } from '../types/transcription';

interface ExtractRequest {
  id: string;
  action: 'extract';
  file: File;
  format: 'mp3' | 'mp4';
}

let ffmpegCore: FFmpegCoreModule | null = null;
let ffmpegCoreLoadingPromise: Promise<FFmpegCoreModule> | null = null;
let activeJobId: string | null = null;
let recentLogs: string[] = [];

function postStatus(id: string, substageLabel: string, message: string, progress?: number): void {
  self.postMessage({
    type: 'status',
    id,
    substageLabel,
    message,
    ...(typeof progress === 'number' ? { progress } : {}),
  });
}

function analyzePcmSignal(pcmData: Float32Array): PcmSignalStats {
  const sampleCount = pcmData.length;
  let peakAmplitude = 0;
  let sumSquares = 0;
  let nonZeroCount = 0;
  let invalidCount = 0;

  for (let i = 0; i < sampleCount; i++) {
    const sample = pcmData[i];
    if (!Number.isFinite(sample)) {
      invalidCount += 1;
      continue;
    }
    const abs = Math.abs(sample);
    if (abs > peakAmplitude) {
      peakAmplitude = abs;
    }
    if (abs > 1e-6) {
      nonZeroCount += 1;
    }
    sumSquares += sample * sample;
  }

  const validSamples = Math.max(1, sampleCount - invalidCount);
  const rms = Math.sqrt(sumSquares / validSamples);
  const nonZeroRatio = sampleCount > 0 ? nonZeroCount / sampleCount : 0;

  return {
    sampleCount,
    durationSeconds: sampleCount / 16000,
    peakAmplitude,
    rms,
    nonZeroRatio,
    invalidCount,
  };
}

async function getFFmpegCore(jobId: string): Promise<FFmpegCoreModule> {
  if (ffmpegCore) {
    return ffmpegCore;
  }

  if (!ffmpegCoreLoadingPromise) {
    postStatus(
      jobId,
      'Inicializando núcleo FFmpeg.wasm',
      'Cargando módulo local de FFmpeg.wasm…',
      2
    );

    const encodedConfig = btoa(JSON.stringify({ wasmURL, workerURL: '' }));
    ffmpegCoreLoadingPromise = createFFmpegCore({
      locateFile: (filePath: string) => (filePath.endsWith('.wasm') ? wasmURL : filePath),
      mainScriptUrlOrBlob: `${coreURL}#${encodedConfig}`,
    })
      .then((instance) => {
        instance.setLogger(({ type, message }) => {
          if (type === 'stderr' && message.trim()) {
            recentLogs.push(message.trim());
            if (recentLogs.length > 12) {
              recentLogs.shift();
            }
          }
        });

        instance.setProgress(({ progress }) => {
          if (!activeJobId || !Number.isFinite(progress)) return;
          const clamped = Math.max(5, Math.min(98, Math.round(progress * 100)));
          self.postMessage({
            type: 'progress',
            id: activeJobId,
            progress: clamped,
          });
        });

        ffmpegCore = instance;
        return instance;
      })
      .catch((err) => {
        ffmpegCoreLoadingPromise = null;
        throw err;
      });
  }

  return ffmpegCoreLoadingPromise;
}

self.onmessage = async (event: MessageEvent<ExtractRequest>) => {
  const message = event.data;
  if (!message || message.action !== 'extract') return;

  const { id, file, format } = message;
  const inputName = `input_${id}.${format}`;
  const outputName = `normalized_${id}.f32le`;

  activeJobId = id;
  recentLogs = [];

  let core: FFmpegCoreModule | null = null;

  try {
    if (!file || file.size <= 0) {
      throw new Error('El archivo seleccionado está vacío o no pudo leerse en el navegador.');
    }

    postStatus(
      id,
      'Cargando motor FFmpeg.wasm',
      format === 'mp4'
        ? 'Preparando FFmpeg.wasm para extraer audio del vídeo MP4…'
        : 'Preparando FFmpeg.wasm para normalizar el archivo MP3…',
      1
    );

    core = await getFFmpegCore(id);

    postStatus(
      id,
      'Cargando archivo en memoria local',
      `Leyendo ${file.name} (${Math.max(1, Math.round(file.size / (1024 * 1024)))} MB)…`,
      5
    );

    const inputBytes = new Uint8Array(await file.arrayBuffer());
    core.FS.writeFile(inputName, inputBytes);

    postStatus(
      id,
      format === 'mp4' ? 'Extrayendo pista de audio del MP4' : 'Normalizando audio a PCM 16 kHz',
      format === 'mp4'
        ? 'Decodificando pista de audio del MP4 a PCM mono de 16 kHz…'
        : 'Convirtiendo MP3 a PCM mono de 16 kHz…',
      10
    );

    let exitCode = -1;
    try {
      core.setTimeout(-1);
      exitCode = core.exec(
        '-i',
        inputName,
        '-vn',
        '-acodec',
        'pcm_f32le',
        '-f',
        'f32le',
        '-ac',
        '1',
        '-ar',
        '16000',
        outputName
      );
    } finally {
      core.reset();
    }

    if (exitCode !== 0) {
      const logHint = recentLogs.slice(-3).join(' | ');
      const baseMsg =
        format === 'mp4'
          ? 'FFmpeg no pudo extraer una pista de audio válida del archivo MP4.'
          : 'FFmpeg no pudo decodificar el archivo MP3 seleccionado.';
      throw new Error(logHint ? `${baseMsg} Detalle: ${logHint}` : baseMsg);
    }

    postStatus(id, 'Validando señal de audio extraída', 'Analizando amplitud y muestras PCM de 16 kHz…', 99);

    const rawOutput = core.FS.readFile(outputName);
    if (!(rawOutput instanceof Uint8Array) || rawOutput.byteLength < 4 || rawOutput.byteLength % 4 !== 0) {
      throw new Error(
        format === 'mp4'
          ? 'El vídeo MP4 no contiene una pista de audio audible.'
          : 'El archivo MP3 no contiene datos de audio válidos.'
      );
    }

    // Copiar en un ArrayBuffer alineado para transferencia zero-copy segura
    const alignedBuffer = rawOutput.slice().buffer;
    const pcmData = new Float32Array(alignedBuffer);
    if (pcmData.length === 0) {
      throw new Error('La pista de audio extraída no contiene muestras válidas.');
    }

    const pcmStats = analyzePcmSignal(pcmData);
    if (pcmStats.invalidCount === pcmData.length) {
      throw new Error('La decodificación de audio produjo únicamente muestras no válidas (NaN/Inf).');
    }
    if (pcmStats.peakAmplitude < 1e-6 || pcmStats.nonZeroRatio === 0) {
      const logHint = recentLogs.slice(-2).join(' | ');
      throw new Error(
        `La pista extraída por FFmpeg es silencio absoluto (pico ${pcmStats.peakAmplitude.toExponential(2)}).${
          logHint ? ` Detalle: ${logHint}` : ''
        }`
      );
    }

    self.postMessage(
      {
        type: 'result',
        id,
        pcmBuffer: pcmData.buffer,
        sampleCount: pcmData.length,
        pcmStats,
        ffmpegLogs: [...recentLogs],
      },
      [pcmData.buffer]
    );
  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : 'Error inesperado al procesar el audio con FFmpeg.wasm.';
    self.postMessage({
      type: 'error',
      id,
      error: errorMessage,
      ffmpegLogs: [...recentLogs],
    });
  } finally {
    activeJobId = null;
    if (core) {
      try {
        core.FS.unlink(inputName);
      } catch {
        // Ignorar si no llegó a escribirse
      }
      try {
        core.FS.unlink(outputName);
      } catch {
        // Ignorar si no llegó a generarse
      }
    }
  }
};
