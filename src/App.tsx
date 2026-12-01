import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ConfigurationPanel } from './components/ConfigurationPanel';
import { MediaDropzone } from './components/MediaDropzone';
import { ProcessingStatus } from './components/ProcessingStatus';
import { ReferenceSections } from './components/ReferenceSections';
import { TopBar } from './components/TopBar';
import { TranscriptStudio } from './components/TranscriptStudio';
import { DEFAULT_MODEL_ID } from './constants/models';
import {
  LocalTranscriptionEngine,
  detectWebGPUSupport,
} from './services/transcriptionEngine';
import type {
  MediaFileInfo,
  ProgressSnapshot,
  TranscriptChunk,
  TranscriptResult,
  TranscriptionConfig,
} from './types/transcription';
import { inspectMediaFile } from './utils/formatters';

const INITIAL_PROGRESS: ProgressSnapshot = {
  stage: 'idle',
  message: '',
  ffmpegProgress: 0,
  modelFiles: {},
  overallModelProgress: 0,
  transcriptionProgress: 0,
  streamingPreview: '',
  activeBackend: null,
};

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaElementRef = useRef<HTMLAudioElement | HTMLVideoElement | null>(null);
  const engineRef = useRef<LocalTranscriptionEngine | null>(null);

  const [webgpuAvailable, setWebgpuAvailable] = useState<boolean | null>(null);
  const [media, setMedia] = useState<MediaFileInfo | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [config, setConfig] = useState<TranscriptionConfig>({
    modelId: DEFAULT_MODEL_ID,
    language: 'auto',
    devicePreference: 'auto',
    includeTimestamps: true,
  });

  const [progress, setProgress] = useState<ProgressSnapshot>(INITIAL_PROGRESS);
  const [processError, setProcessError] = useState<string | null>(null);
  const [result, setResult] = useState<TranscriptResult | null>(null);
  const [editableText, setEditableText] = useState<string>('');
  const [editableChunks, setEditableChunks] = useState<TranscriptChunk[]>([]);

  useEffect(() => {
    engineRef.current = new LocalTranscriptionEngine();
    detectWebGPUSupport().then(setWebgpuAvailable);

    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (media?.objectUrl) {
        URL.revokeObjectURL(media.objectUrl);
      }
    };
  }, [media]);

  const isProcessing =
    progress.stage === 'extracting_audio' ||
    progress.stage === 'loading_model' ||
    progress.stage === 'transcribing';

  const triggerFilePicker = () => {
    if (isProcessing) return;
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (file: File) => {
    setMediaError(null);
    setProcessError(null);

    try {
      const inspected = await inspectMediaFile(file);
      setMedia(inspected);
      setResult(null);
      setEditableText('');
      setEditableChunks([]);
      setProgress(INITIAL_PROGRESS);
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : 'No se pudo leer el archivo seleccionado.';
      setMediaError(msg);
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void handleFileSelected(file);
    }
  };

  const handleStartTranscription = async () => {
    if (!media || !engineRef.current || isProcessing) return;

    setProcessError(null);
    setResult(null);
    setEditableText('');
    setEditableChunks([]);

    try {
      const output = await engineRef.current.transcribeMedia(media, config, (snapshot) => {
        setProgress(snapshot);
      });

      setResult(output);
      setEditableText(output.text);
      setEditableChunks(output.chunks);
    } catch (error) {
      if (error instanceof Error && error.message === 'CANCELLED_BY_USER') {
        setProgress({
          ...INITIAL_PROGRESS,
          stage: 'cancelled',
          message: 'Procesamiento cancelado por el usuario.',
        });
        return;
      }

      const msg =
        error instanceof Error
          ? error.message
          : 'Ocurrió un error inesperado durante la transcripción local.';
      setProcessError(msg);
      setProgress((prev) => ({
        ...prev,
        stage: 'error',
        message: msg,
      }));
    }
  };

  const handleCancelTranscription = () => {
    engineRef.current?.cancel();
    setProgress({
      ...INITIAL_PROGRESS,
      stage: 'cancelled',
      message: 'Procesamiento cancelado.',
    });
  };

  const handleChunkTextChange = (chunkId: string, nextChunkText: string) => {
    setEditableChunks((prev) => {
      const updated = prev.map((chunk) =>
        chunk.id === chunkId ? { ...chunk, text: nextChunkText } : chunk
      );
      setEditableText(updated.map((chunk) => chunk.text.trim()).filter(Boolean).join(' '));
      return updated;
    });
  };

  const handleSeekTo = (seconds: number) => {
    const el = mediaElementRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, seconds);
    void el.play().catch(() => {
      // Ignorar si el navegador bloquea reproducción automática tras el salto
    });
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#18181B]">
      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.mp4,audio/mpeg,video/mp4"
        onChange={handleFileInputChange}
        className="sr-only"
        aria-label="Seleccionar archivo MP3 o MP4"
      />

      <TopBar onPickFileClick={triggerFilePicker} isProcessing={isProcessing} />

      <main id="estudio" className="mx-auto max-w-[1200px] px-6 py-10">
        <div className="max-w-2xl">
          <h1 className="font-[var(--font-display)] text-[clamp(1.85rem,3vw,2.6rem)] font-semibold leading-[1.15] tracking-tight text-[#18181B] [text-wrap:balance]">
            Transcripción fiel de audio y vídeo sin salir de tu navegador
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-[#52525B]">
            Extrae el audio de archivos MP4 o normaliza MP3 con FFmpeg.wasm y ejecuta modelos
            Whisper ONNX mediante WebGPU o WebAssembly, respetando el habla original palabra por
            palabra.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[390px_1fr]">
          <div className="space-y-5">
            <MediaDropzone
              media={media}
              mediaError={mediaError}
              isProcessing={isProcessing}
              mediaElementRef={mediaElementRef}
              onFileSelected={(file) => void handleFileSelected(file)}
              onTriggerFilePicker={triggerFilePicker}
            />

            <ConfigurationPanel
              config={config}
              webgpuAvailable={webgpuAvailable}
              hasMedia={Boolean(media)}
              isProcessing={isProcessing}
              onChangeConfig={setConfig}
              onStartTranscription={() => void handleStartTranscription()}
              onCancelTranscription={handleCancelTranscription}
            />

            <ProcessingStatus progress={progress} errorMessage={processError} />
          </div>

          <TranscriptStudio
            result={result}
            editableText={editableText}
            editableChunks={editableChunks}
            sourceFileName={media?.name ?? null}
            onChangeText={setEditableText}
            onChangeChunkText={handleChunkTextChange}
            onSeekTo={handleSeekTo}
          />
        </div>

        <ReferenceSections />
      </main>

      <footer className="mt-16 border-t border-[#E5E4DF] py-7">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 text-xs text-[#71717A]">
          <span>Escriba Local · Ejecución íntegra en navegador mediante FFmpeg.wasm y Transformers.js</span>
          <span>Sin subida de archivos ni posprocesamiento generativo</span>
        </div>
      </footer>
    </div>
  );
}
