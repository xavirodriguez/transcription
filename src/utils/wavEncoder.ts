import type { TTSTimedSegment } from '../types/tts';

export function encodePcmToWav(
  pcm: Float32Array,
  sampleRate: number,
  numChannels = 1
): Blob {
  if (!pcm || pcm.length === 0) {
    throw new Error('No hay muestras PCM para codificar el archivo WAV.');
  }

  const bytesPerSample = 2; // PCM 16-bit signed little-endian
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataByteLength = pcm.length * bytesPerSample;
  const headerLength = 44;

  const buffer = new ArrayBuffer(headerLength + dataByteLength);
  const view = new DataView(buffer);

  // RIFF chunk descriptor
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');

  // fmt sub-chunk
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // BitsPerSample = 16

  // data sub-chunk
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = headerLength;
  for (let i = 0; i < pcm.length; i++) {
    const clamped = Math.max(-1, Math.min(1, pcm[i]));
    const intSample = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    view.setInt16(offset, intSample, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export function decodeWavToPcm(wavBuffer: ArrayBuffer): {
  pcm: Float32Array;
  sampleRate: number;
  channels: number;
} {
  const view = new DataView(wavBuffer);
  if (wavBuffer.byteLength < 44) {
    throw new Error('Archivo WAV demasiado corto o inválido.');
  }

  const channels = view.getUint16(22, true) || 1;
  const sampleRate = view.getUint32(24, true) || 22050;
  const bitsPerSample = view.getUint16(34, true) || 16;

  // Buscar el sub-chunk 'data' dinámicamente por si hay metadatos extra
  let offset = 12;
  let dataOffset = 44;
  let dataSize = wavBuffer.byteLength - 44;

  while (offset + 8 <= wavBuffer.byteLength) {
    const chunkId =
      String.fromCharCode(view.getUint8(offset)) +
      String.fromCharCode(view.getUint8(offset + 1)) +
      String.fromCharCode(view.getUint8(offset + 2)) +
      String.fromCharCode(view.getUint8(offset + 3));
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, wavBuffer.byteLength - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (bitsPerSample === 32) {
    const sampleCount = Math.floor(dataSize / 4);
    const pcm = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      pcm[i] = view.getFloat32(dataOffset + i * 4, true);
    }
    return { pcm, sampleRate, channels };
  }

  const sampleCount = Math.floor(dataSize / 2);
  const pcm = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    pcm[i] = view.getInt16(dataOffset + i * 2, true) / 32768;
  }
  return { pcm, sampleRate, channels };
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function concatPcmWithPauses(
  items: Array<{ pcm: Float32Array; pauseAfterMs: number; text?: string; index?: number }>,
  sampleRate: number
): { merged: Float32Array; totalPauseMs: number; timings: TTSTimedSegment[] } {
  if (items.length === 0) {
    return { merged: new Float32Array(0), totalPauseMs: 0, timings: [] };
  }

  let totalSamples = 0;
  let totalPauseMs = 0;
  const silenceCounts: number[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    totalSamples += item.pcm.length;
    const applyPause = i < items.length - 1 && item.pauseAfterMs > 0;
    const silenceSamples = applyPause
      ? Math.max(0, Math.round((item.pauseAfterMs / 1000) * sampleRate))
      : 0;
    silenceCounts.push(silenceSamples);
    totalSamples += silenceSamples;
    if (applyPause) {
      totalPauseMs += item.pauseAfterMs;
    }
  }

  const merged = new Float32Array(totalSamples);
  const timings: TTSTimedSegment[] = [];
  let offset = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const chunk = item.pcm;
    const startSec = offset / sampleRate;
    merged.set(chunk, offset);
    const endSec = (offset + chunk.length) / sampleRate;

    if (typeof item.text === 'string' && item.text.trim()) {
      timings.push({
        index: item.index ?? i,
        text: item.text,
        startSec,
        endSec,
        pauseAfterMs: i < items.length - 1 ? item.pauseAfterMs : 0,
      });
    }

    offset += chunk.length + silenceCounts[i];
  }

  return { merged, totalPauseMs, timings };
}
