/// <reference lib="webworker" />
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';

interface ExtractRequest {
  id: string;
  action: 'extract';
  file: File;
  format: 'mp3' | 'mp4';
}

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadingPromise: Promise<FFmpeg> | null = null;

async function getFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance) {
    return ffmpegInstance;
  }

  if (!ffmpegLoadingPromise) {
    ffmpegLoadingPromise = (async () => {
      const instance = new FFmpeg();

      instance.on('progress', ({ progress }) => {
        const clamped = Math.max(0, Math.min(100, Math.round(progress * 100)));
        self.postMessage({
          type: 'progress',
          progress: clamped,
        });
      });

      await instance.load({
        coreURL,
        wasmURL,
      });

      ffmpegInstance = instance;
      return instance;
    })();
  }

  return ffmpegLoadingPromise;
}

self.onmessage = async (event: MessageEvent<ExtractRequest>) => {
  const message = event.data;
  if (!message || message.action !== 'extract') return;

  const { id, file, format } = message;
  const inputName = `input_${id}.${format}`;
  const outputName = `normalized_${id}.f32le`;

  let ffmpeg: FFmpeg | null = null;

  try {
    self.postMessage({
      type: 'status',
      id,
      message:
        format === 'mp4'
          ? 'Inicializando FFmpeg.wasm y extrayendo pista de audio del vídeo MP4…'
          : 'Inicializando FFmpeg.wasm y normalizando MP3 a PCM mono de 16 kHz…',
    });

    ffmpeg = await getFFmpeg();
    const inputBytes = await fetchFile(file);
    await ffmpeg.writeFile(inputName, inputBytes);

    // Extraer únicamente audio (-vn) y normalizar a PCM float32 little-endian mono 16 kHz
    const exitCode = await ffmpeg.exec([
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
      outputName,
    ]);

    if (exitCode !== 0) {
      throw new Error(
        format === 'mp4'
          ? 'FFmpeg no pudo extraer una pista de audio válida del archivo MP4.'
          : 'FFmpeg no pudo decodificar el archivo MP3 seleccionado.'
      );
    }

    const rawOutput = await ffmpeg.readFile(outputName);
    if (!(rawOutput instanceof Uint8Array) || rawOutput.byteLength < 4) {
      throw new Error(
        format === 'mp4'
          ? 'El vídeo MP4 no contiene una pista de audio audible.'
          : 'El archivo MP3 no contiene datos de audio válidos.'
      );
    }

    // Copiar en un ArrayBuffer alineado para transferencia zero-copy segura
    const alignedBuffer = rawOutput.slice().buffer;
    const pcmData = new Float32Array(alignedBuffer);

    self.postMessage(
      {
        type: 'result',
        id,
        pcmBuffer: pcmData.buffer,
        sampleCount: pcmData.length,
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
    });
  } finally {
    if (ffmpeg) {
      try {
        await ffmpeg.deleteFile(inputName);
      } catch {
        // Ignorar si no llegó a escribirse
      }
      try {
        await ffmpeg.deleteFile(outputName);
      } catch {
        // Ignorar si no llegó a generarse
      }
    }
  }
};
