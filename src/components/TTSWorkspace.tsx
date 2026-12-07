import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_TTS_SEGMENTATION,
  TTS_MAX_LONG_CHARS,
  TTS_PROFILES,
  TTS_STUDY_PRESETS,
} from '../constants/ttsProfiles';
import {
  TTSController,
  clearKokoroCache,
  clearLocalTTSCache,
  clearPiperCache,
  inspectLocalTTSCacheStatus,
} from '../services/ttsController';
import { TTSMp3Exporter, type MP3ExportProgress } from '../services/ttsMp3Exporter';
import {
  clearTtsLibraryDb,
  deleteTtsTakeFromDb,
  loadSavedTtsTakes,
  saveTtsTake,
} from '../services/ttsLibraryDb';
import type {
  TTSAppError,
  TTSCacheStatus,
  TTSEngineConfig,
  TTSMp3Bitrate,
  TTSProgressInfo,
  TTSSegmentationSettings,
  TTSSessionTake,
} from '../types/tts';
import { TTSConfigPanel } from './TTSConfigPanel';
import { TTSStudio } from './TTSStudio';

interface TTSWorkspaceProps {
  webgpuAvailable: boolean | null;
  incomingTextRequest?: { text: string; id: number } | null;
}

const MAX_SESSION_HISTORY = 12;

function revokeTakeUrls(take: TTSSessionTake) {
  URL.revokeObjectURL(take.audioUrl);
  if (take.mp3Url) {
    URL.revokeObjectURL(take.mp3Url);
  }
}

export function TTSWorkspace({ webgpuAvailable, incomingTextRequest }: TTSWorkspaceProps) {
  const controllerRef = useRef<TTSController | null>(null);
  const mp3ExporterRef = useRef<TTSMp3Exporter | null>(null);
  const historyRef = useRef<TTSSessionTake[]>([]);
  const lastIncomingIdRef = useRef<number | null>(null);

  const [selectedProfileId, setSelectedProfileId] = useState<string>(TTS_PROFILES[0].profileId);
  const [text, setText] = useState<string>(TTS_STUDY_PRESETS[0].text);
  const [speed, setSpeed] = useState<number>(1.0);
  const [segmentation, setSegmentation] = useState<TTSSegmentationSettings>(
    DEFAULT_TTS_SEGMENTATION
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const wasmSupported = typeof WebAssembly !== 'undefined';

  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [loadedProfileId, setLoadedProfileId] = useState<string | null>(null);
  const [progress, setProgress] = useState<TTSProgressInfo | null>(null);
  const [errorState, setErrorState] = useState<TTSAppError | null>(null);

  const [mp3Bitrate, setMp3Bitrate] = useState<TTSMp3Bitrate>(128);
  const [isExportingMp3, setIsExportingMp3] = useState<boolean>(false);
  const [mp3Progress, setMp3Progress] = useState<MP3ExportProgress | null>(null);
  const [mp3Error, setMp3Error] = useState<string | null>(null);
  const [ffmpegLoaded, setFfmpegLoaded] = useState<boolean>(false);

  const [history, setHistory] = useState<TTSSessionTake[]>([]);
  const [currentTakeId, setCurrentTakeId] = useState<string | null>(null);
  const [cacheStatus, setCacheStatus] = useState<TTSCacheStatus | null>(null);

  const selectedProfile = useMemo(
    () => TTS_PROFILES.find((p) => p.profileId === selectedProfileId) ?? TTS_PROFILES[0],
    [selectedProfileId]
  );

  const currentTake = useMemo(
    () => history.find((item) => item.id === currentTakeId) ?? history[0] ?? null,
    [history, currentTakeId]
  );

  const refreshCacheStatus = useCallback(async () => {
    const status = await inspectLocalTTSCacheStatus();
    setCacheStatus(status);
  }, []);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    if (
      incomingTextRequest &&
      incomingTextRequest.id !== lastIncomingIdRef.current &&
      incomingTextRequest.text.trim()
    ) {
      lastIncomingIdRef.current = incomingTextRequest.id;
      const incoming = incomingTextRequest.text.trim();
      if (incoming.length > TTS_MAX_LONG_CHARS) {
        setText(incoming.slice(0, TTS_MAX_LONG_CHARS));
        setErrorState({
          code: 'TEXT_TOO_LONG',
          title: 'Texto importado recortado al límite máximo',
          message: `La transcripción supera los ${TTS_MAX_LONG_CHARS} caracteres y se ajustó al máximo permitido.`,
          recoverable: true,
          suggestedAction: 'Revisa o divide el texto si deseas conservar el fragmento completo.',
        });
      } else {
        setText(incoming);
        setErrorState(null);
      }
    }
  }, [incomingTextRequest]);

  useEffect(() => {
    let active = true;
    controllerRef.current = new TTSController();
    mp3ExporterRef.current = new TTSMp3Exporter();
    void refreshCacheStatus();

    void loadSavedTtsTakes(MAX_SESSION_HISTORY).then((saved) => {
      if (!active || saved.length === 0) {
        for (const item of saved) {
          revokeTakeUrls(item);
        }
        return;
      }
      if (historyRef.current.length > 0) {
        for (const item of saved) {
          revokeTakeUrls(item);
        }
        return;
      }
      setHistory(saved);
      setCurrentTakeId(saved[0].id);
    });

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      void controllerRef.current?.dispose();
      controllerRef.current = null;
      mp3ExporterRef.current?.dispose();
      mp3ExporterRef.current = null;
      for (const item of historyRef.current) {
        revokeTakeUrls(item);
      }
    };
  }, [refreshCacheStatus]);

  useEffect(() => {
    if (webgpuAvailable === false && selectedProfileId === 'kokoro-webgpu-fp32') {
      setSelectedProfileId('kokoro-wasm-q8');
    }
  }, [webgpuAvailable, selectedProfileId]);

  const buildConfig = useCallback(
    (profile = selectedProfile): TTSEngineConfig => ({
      engineId: profile.engineId,
      modelId: profile.modelId,
      voiceId: profile.voiceId,
      backend: profile.backend,
      dtype: profile.dtype,
    }),
    [selectedProfile]
  );

  const handleSelectProfile = (profileId: string) => {
    if (isBusy) return;
    setSelectedProfileId(profileId);
    setErrorState(null);
  };

  const handlePreloadModel = async () => {
    if (!controllerRef.current || isBusy) return;
    setErrorState(null);
    setIsBusy(true);
    setProgress({
      stage: 'downloading',
      message: `Preparando ${selectedProfile.shortLabel}…`,
      progress: 0,
    });

    try {
      const stats = await controllerRef.current.loadModel(buildConfig(), webgpuAvailable, {
        onProgress: (info) => setProgress(info),
      });
      setLoadedProfileId(selectedProfile.profileId);
      setProgress({
        stage: 'initializing',
        message: `Modelo listo en ${(stats.loadTimeMs / 1000).toFixed(2)} s.`,
        progress: 100,
      });
      await refreshCacheStatus();
      setTimeout(() => {
        setProgress((prev) =>
          prev?.progress === 100 && prev.stage === 'initializing' ? null : prev
        );
      }, 2200);
    } catch (err) {
      setErrorState(err as TTSAppError);
      setProgress(null);
    } finally {
      setIsBusy(false);
    }
  };

  const handleGenerate = async () => {
    if (!controllerRef.current || isBusy) return;

    if (!text.trim()) {
      setErrorState({
        code: 'EMPTY_TEXT',
        title: 'Texto vacío',
        message: 'Introduce un texto en francés antes de generar audio.',
        recoverable: true,
        suggestedAction: 'Escribe una frase o elige uno de los ejemplos de estudio.',
      });
      return;
    }

    if (text.length > TTS_MAX_LONG_CHARS) {
      setErrorState({
        code: 'TEXT_TOO_LONG',
        title: 'Límite de caracteres superado',
        message: `El texto tiene ${text.length} caracteres y supera el límite máximo de ${TTS_MAX_LONG_CHARS}.`,
        recoverable: true,
        suggestedAction: 'Divide el texto en bloques más cortos antes de generar.',
      });
      return;
    }

    setErrorState(null);
    setMp3Error(null);
    setIsBusy(true);
    setProgress({
      stage: 'initializing',
      message: 'Iniciando síntesis local en Web Worker…',
      progress: 5,
    });

    const appliedSpeed = selectedProfile.supportsSpeedControl ? speed : 1.0;

    try {
      const result = await controllerRef.current.synthesize(
        text,
        buildConfig(),
        webgpuAvailable,
        appliedSpeed,
        {
          onProgress: (info) => setProgress(info),
        },
        segmentation
      );

      const audioUrl = URL.createObjectURL(result.wavBlob);
      const take: TTSSessionTake = {
        id: `take-${Date.now()}`,
        text: text.trim(),
        createdAt: Date.now(),
        audioUrl,
        wavBlob: result.wavBlob,
        wavSizeBytes: result.wavBlob.size,
        sampleRate: result.sampleRate,
        profileId: selectedProfile.profileId,
        profileLabel: selectedProfile.shortLabel,
        engineId: selectedProfile.engineId,
        voiceId: selectedProfile.voiceId,
        backend: selectedProfile.backend,
        durationSeconds: result.report.audioDurationSeconds,
        generationTimeMs: result.report.generationTimeMs,
        loadTimeMs: result.report.loadTimeMs,
        downloadedBytes: result.report.downloadedBytes,
        fromCacheLikely: result.report.fromCacheLikely,
        realTimeFactor: result.report.realTimeFactor,
        speed: appliedSpeed,
        segmentCount: result.report.segmentCount,
        totalPauseMs: result.report.totalPauseMs,
        segments: result.report.segments,
        phonemes: result.report.phonemes,
        warnings: result.report.warnings,
      };

      setHistory((prev) => {
        const next = [take, ...prev];
        if (next.length > MAX_SESSION_HISTORY) {
          const evicted = next.slice(MAX_SESSION_HISTORY);
          for (const old of evicted) {
            revokeTakeUrls(old);
          }
          return next.slice(0, MAX_SESSION_HISTORY);
        }
        return next;
      });
      setCurrentTakeId(take.id);
      setLoadedProfileId(selectedProfile.profileId);
      setProgress(null);
      void saveTtsTake(take, MAX_SESSION_HISTORY);
      await refreshCacheStatus();
    } catch (err) {
      setErrorState(err as TTSAppError);
      setProgress(null);
    } finally {
      setIsBusy(false);
    }
  };

  const handleImportTextFile = async (file: File) => {
    if (isBusy) return;
    try {
      const raw = await file.text();
      const cleaned = raw.trim();
      if (!cleaned) {
        setErrorState({
          code: 'EMPTY_TEXT',
          title: 'Archivo sin texto',
          message: `El archivo «${file.name}» está vacío.`,
          recoverable: true,
          suggestedAction: 'Selecciona un archivo .txt o .md con contenido en francés.',
        });
        return;
      }

      if (cleaned.length > TTS_MAX_LONG_CHARS) {
        setText(cleaned.slice(0, TTS_MAX_LONG_CHARS));
        setErrorState({
          code: 'TEXT_TOO_LONG',
          title: 'Archivo ajustado al límite de estudio',
          message: `«${file.name}» supera los ${TTS_MAX_LONG_CHARS} caracteres y se importaron los primeros ${TTS_MAX_LONG_CHARS}.`,
          recoverable: true,
          suggestedAction: 'Puedes generar este bloque directamente o editarlo antes de sintetizar.',
        });
      } else {
        setText(cleaned);
        setErrorState(null);
      }
    } catch {
      setErrorState({
        code: 'UNKNOWN',
        title: 'No se pudo leer el archivo',
        message: `Error al abrir «${file.name}» en el navegador.`,
        recoverable: true,
        suggestedAction: 'Comprueba que sea un archivo de texto plano (.txt o .md) válido.',
      });
    }
  };

  const handleCancel = async () => {
    if (!controllerRef.current) return;
    await controllerRef.current.cancel();
    setLoadedProfileId(null);
    setProgress(null);
    setIsBusy(false);
  };

  const handleDisposeModel = async () => {
    if (!controllerRef.current || isBusy) return;
    await controllerRef.current.dispose();
    setLoadedProfileId(null);
    setProgress(null);
  };

  const handleClearKokoroCache = async () => {
    if (isBusy) return;
    if (loadedProfileId?.startsWith('kokoro')) {
      await controllerRef.current?.dispose();
      setLoadedProfileId(null);
    }
    await clearKokoroCache();
    await refreshCacheStatus();
  };

  const handleClearPiperCache = async () => {
    if (isBusy) return;
    if (loadedProfileId?.startsWith('piper')) {
      await controllerRef.current?.dispose();
      setLoadedProfileId(null);
    }
    await clearPiperCache();
    await refreshCacheStatus();
  };

  const handleClearAllTtsCache = async () => {
    if (isBusy) return;
    await controllerRef.current?.dispose();
    setLoadedProfileId(null);
    await clearLocalTTSCache();
    await refreshCacheStatus();
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadTakeWav = (take: TTSSessionTake) => {
    const dateStamp = new Date(take.createdAt).toISOString().slice(0, 10);
    triggerDownload(take.wavBlob, `frances_${take.engineId}_${take.voiceId}_${dateStamp}.wav`);
  };

  const handleDownloadTakeMp3 = (take: TTSSessionTake) => {
    if (!take.mp3Blob) return;
    const dateStamp = new Date(take.createdAt).toISOString().slice(0, 10);
    triggerDownload(take.mp3Blob, `frances_${take.engineId}_${take.voiceId}_${dateStamp}.mp3`);
  };

  const handleExportMp3 = async (take: TTSSessionTake) => {
    if (!mp3ExporterRef.current || isExportingMp3 || isBusy) return;

    setMp3Error(null);
    setIsExportingMp3(true);
    setMp3Progress({
      stage: mp3ExporterRef.current.isLoaded() ? 'encoding' : 'loading_ffmpeg',
      message: mp3ExporterRef.current.isLoaded()
        ? `Codificando a MP3 (${mp3Bitrate} kbps)…`
        : 'Preparando FFmpeg.wasm bajo demanda…',
      progress: 8,
    });

    try {
      const { mp3Blob, report } = await mp3ExporterRef.current.encodeWavToMp3(
        take.wavBlob,
        mp3Bitrate,
        (prog) => setMp3Progress(prog)
      );

      const mp3Url = URL.createObjectURL(mp3Blob);
      let updatedForDb: TTSSessionTake | null = null;
      setHistory((prev) =>
        prev.map((item) => {
          if (item.id !== take.id) return item;
          if (item.mp3Url) {
            URL.revokeObjectURL(item.mp3Url);
          }
          updatedForDb = {
            ...item,
            mp3Blob,
            mp3Url,
            mp3Report: report,
          };
          return updatedForDb;
        })
      );
      if (updatedForDb) {
        void saveTtsTake(updatedForDb, MAX_SESSION_HISTORY);
      }
      setFfmpegLoaded(mp3ExporterRef.current.isLoaded());
      setMp3Progress(null);

      const dateStamp = new Date(take.createdAt).toISOString().slice(0, 10);
      triggerDownload(mp3Blob, `frances_${take.engineId}_${take.voiceId}_${dateStamp}.mp3`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo exportar a MP3 con FFmpeg.wasm.';
      setMp3Error(msg);
      setMp3Progress(null);
      setFfmpegLoaded(Boolean(mp3ExporterRef.current?.isLoaded()));
    } finally {
      setIsExportingMp3(false);
    }
  };

  const handleCancelMp3 = () => {
    mp3ExporterRef.current?.cancel();
    setIsExportingMp3(false);
    setMp3Progress(null);
    setFfmpegLoaded(false);
  };

  const handleDisposeFfmpeg = () => {
    if (isExportingMp3) return;
    mp3ExporterRef.current?.dispose();
    setFfmpegLoaded(false);
  };

  const handleDeleteTake = (takeId: string) => {
    void deleteTtsTakeFromDb(takeId);
    setHistory((prev) => {
      const target = prev.find((item) => item.id === takeId);
      if (target) {
        revokeTakeUrls(target);
      }
      const next = prev.filter((item) => item.id !== takeId);
      if (currentTakeId === takeId) {
        setCurrentTakeId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleClearHistory = () => {
    void clearTtsLibraryDb();
    setHistory((prev) => {
      for (const item of prev) {
        revokeTakeUrls(item);
      }
      return [];
    });
    setCurrentTakeId(null);
  };

  const handleRecoverClearCurrentEngineCache = async () => {
    if (isBusy) return;
    setErrorState(null);
    if (selectedProfile.engineId === 'kokoro') {
      await handleClearKokoroCache();
    } else {
      await handleClearPiperCache();
    }
  };

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[390px_1fr]">
      <TTSConfigPanel
        selectedProfileId={selectedProfileId}
        selectedProfile={selectedProfile}
        webgpuAvailable={webgpuAvailable}
        wasmSupported={wasmSupported}
        isOnline={isOnline}
        speed={speed}
        segmentation={segmentation}
        isBusy={isBusy}
        loadedProfileId={loadedProfileId}
        cacheStatus={cacheStatus}
        progress={progress}
        onSelectProfile={handleSelectProfile}
        onChangeSpeed={setSpeed}
        onChangeSegmentation={setSegmentation}
        onPreloadModel={() => void handlePreloadModel()}
        onDisposeModel={() => void handleDisposeModel()}
        onGenerate={() => void handleGenerate()}
        onCancel={() => void handleCancel()}
        onClearKokoroCache={() => void handleClearKokoroCache()}
        onClearPiperCache={() => void handleClearPiperCache()}
        onClearAllTtsCache={() => void handleClearAllTtsCache()}
      />

      <TTSStudio
        text={text}
        segmentation={segmentation}
        isBusy={isBusy}
        errorState={errorState}
        currentTake={currentTake}
        history={history}
        mp3Bitrate={mp3Bitrate}
        isExportingMp3={isExportingMp3}
        mp3Progress={mp3Progress}
        mp3Error={mp3Error}
        ffmpegLoaded={ffmpegLoaded}
        onChangeText={(next) => {
          setText(next);
          if (errorState?.code === 'EMPTY_TEXT' || errorState?.code === 'TEXT_TOO_LONG') {
            setErrorState(null);
          }
        }}
        onSelectPreset={(presetText) => {
          setText(presetText);
          setErrorState(null);
        }}
        onImportTextFile={(file) => void handleImportTextFile(file)}
        onClearText={() => {
          setText('');
          setErrorState(null);
        }}
        onDownloadTakeWav={handleDownloadTakeWav}
        onDownloadTakeMp3={handleDownloadTakeMp3}
        onExportMp3={(take) => void handleExportMp3(take)}
        onCancelMp3={handleCancelMp3}
        onDisposeFfmpeg={handleDisposeFfmpeg}
        onChangeMp3Bitrate={setMp3Bitrate}
        onSelectTake={(take) => setCurrentTakeId(take.id)}
        onDeleteTake={handleDeleteTake}
        onClearHistory={handleClearHistory}
        onRecoverSwitchProfile={(profileId) => {
          setSelectedProfileId(profileId);
          setErrorState(null);
        }}
        onRecoverClearCurrentEngineCache={() => void handleRecoverClearCurrentEngineCache()}
        onRecoverDisposeMemory={() => {
          void handleDisposeModel();
          setErrorState(null);
        }}
      />
    </div>
  );
}
