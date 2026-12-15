/// <reference lib="webworker" />
import { FFmpeg } from '@ffmpeg/ffmpeg';
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';
import type { TTSMp3Bitrate } from '../types/tts';

export type TTSMp3WorkerRequest =
  | {
      type: 'ENCODE_MP3';
      requestId: string;
      payload: {
        wavBuffer: ArrayBuffer;
        bitrateKbps: TTSMp3Bitrate;
      };
    }
  | {
      type: 'DISPOSE';
      requestId?: string;
    };

export type TTSMp3WorkerResponse =
  | {
      type: 'MP3_PROGRESS';
      requestId: string;
      payload: {
        stage: 'loading_ffmpeg' | 'encoding';
        message: string;
        progress: number;
      };
    }
  | {
      type: 'MP3_COMPLETE';
      requestId: string;
      payload: {
        mp3Buffer: ArrayBuffer;
        loadTimeMs: number;
        encodeTimeMs: number;
        fromLoadedInstance: boolean;
      };
    }
  | {
      type: 'DISPOSED';
      requestId?: string;
    }
  | {
      type: 'ERROR';
      requestId?: string;
      payload: {
        message: string;
      };
    };

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadingPromise: Promise<FFmpeg> | null = null;
let activeRequestId: string | null = null;

async function getFFmpeg(requestId: string): Promise<{ ffmpeg: FFmpeg; loadTimeMs: number; fromLoadedInstance: boolean }> {
  if (ffmpegInstance) {
    return { ffmpeg: ffmpegInstance, loadTimeMs: 0, fromLoadedInstance: true };
  }

  const startMs = performance.now();
  self.postMessage({
    type: 'MP3_PROGRESS',
    requestId,
    payload: {
      stage: 'loading_ffmpeg',
      message: 'Cargando FFmpeg.wasm bajo demanda…',
      progress: 12,
    },
  } satisfies TTSMp3WorkerResponse);

  if (!ffmpegLoadingPromise) {
    ffmpegLoadingPromise = (async () => {
      const instance = new FFmpeg();
      instance.on('progress', ({ progress }) => {
        if (!activeRequestId) return;
        const clamped = Math.max(25, Math.min(98, 25 + Math.round(progress * 73)));
        self.postMessage({
          type: 'MP3_PROGRESS',
          requestId: activeRequestId,
          payload: {
            stage: 'encoding',
            message: 'Codificando audio WAV a MP3 (libmp3lame)…',
            progress: clamped,
          },
        } satisfies TTSMp3WorkerResponse);
      });

      await instance.load({
        coreURL,
        wasmURL,
      });

      ffmpegInstance = instance;
      return instance;
    })();
  }

  const ffmpeg = await ffmpegLoadingPromise;
  return {
    ffmpeg,
    loadTimeMs: Math.round(performance.now() - startMs),
    fromLoadedInstance: false,
  };
}

self.onmessage = async (event: MessageEvent<TTSMp3WorkerRequest>) => {
  const req = event.data;
  if (!req) return;

  if (req.type === 'DISPOSE') {
    if (ffmpegInstance) {
      try {
        ffmpegInstance.terminate();
      } catch {
        // Ignorar
      }
      ffmpegInstance = null;
      ffmpegLoadingPromise = null;
    }
    activeRequestId = null;
    self.postMessage({ type: 'DISPOSED', requestId: req.requestId } satisfies TTSMp3WorkerResponse);
    return;
  }

  if (req.type === 'ENCODE_MP3') {
    const { requestId, payload } = req;
    const inputName = `tts_in_${requestId}.wav`;
    const outputName = `tts_out_${requestId}.mp3`;
    activeRequestId = requestId;

    let ffmpeg: FFmpeg | null = null;

    try {
      if (!payload.wavBuffer || payload.wavBuffer.byteLength < 44) {
        throw new Error('El audio WAV maestro está vacío o dañado y no se puede convertir a MP3.');
      }

      const loaded = await getFFmpeg(requestId);
      ffmpeg = loaded.ffmpeg;

      self.postMessage({
        type: 'MP3_PROGRESS',
        requestId,
        payload: {
          stage: 'encoding',
          message: `Codificando a MP3 (${payload.bitrateKbps} kbps)…`,
          progress: 28,
        },
      } satisfies TTSMp3WorkerResponse);

      const encodeStartMs = performance.now();
      await ffmpeg.writeFile(inputName, new Uint8Array(payload.wavBuffer));

      const exitCode = await ffmpeg.exec([
        '-i',
        inputName,
        '-vn',
        '-codec:a',
        'libmp3lame',
        '-b:a',
        `${payload.bitrateKbps}k`,
        '-y',
        outputName,
      ]);

      if (exitCode !== 0) {
        throw new Error('FFmpeg.wasm no pudo completar la codificación a MP3 con libmp3lame.');
      }

      const rawMp3 = await ffmpeg.readFile(outputName);
      if (!(rawMp3 instanceof Uint8Array) || rawMp3.byteLength === 0) {
        throw new Error('El archivo MP3 resultante está vacío.');
      }

      const encodeTimeMs = Math.round(performance.now() - encodeStartMs);
      const mp3Buffer = rawMp3.slice().buffer;

      self.postMessage(
        {
          type: 'MP3_COMPLETE',
          requestId,
          payload: {
            mp3Buffer,
            loadTimeMs: loaded.loadTimeMs,
            encodeTimeMs,
            fromLoadedInstance: loaded.fromLoadedInstance,
          },
        } satisfies TTSMp3WorkerResponse,
        [mp3Buffer]
      );
    } catch (error) {
      if (!ffmpegInstance) {
        ffmpegLoadingPromise = null;
      }
      const rawMessage =
        error instanceof Error ? error.message : 'Error inesperado al codificar MP3 con FFmpeg.wasm.';
      const isLoadIssue =
        !ffmpegInstance &&
        /fetch|network|import|instantiate|wasm|load/i.test(rawMessage);
      const message = isLoadIssue
        ? 'No se pudo cargar FFmpeg.wasm. Si estás sin conexión, verifica que los recursos locales estén en caché desde la pestaña «Sin conexión».'
        : rawMessage;
      self.postMessage({
        type: 'ERROR',
        requestId,
        payload: { message },
      } satisfies TTSMp3WorkerResponse);
    } finally {
      activeRequestId = null;
      if (ffmpeg) {
        try {
          await ffmpeg.deleteFile(inputName);
        } catch {
          // Ignorar
        }
        try {
          await ffmpeg.deleteFile(outputName);
        } catch {
          // Ignorar
        }
      }
    }
  }
};
