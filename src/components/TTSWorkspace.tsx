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
  clearPocketCache,
  clearSupertonicCache,
  inspectLocalTTSCacheStatus,
} from '../services/ttsController';
import {
  AudioExportService,
  createInitialAudioExportState,
  summarizeTakeLabel,
} from '../services/audioExportService';
import {
  clearTtsLibraryDb,
  deleteTtsTakeFromDb,
  loadSavedTtsTakes,
  saveTtsTake,
} from '../services/ttsLibraryDb';
import type {
  AudioExportState,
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
  isMobile?: boolean;
  onBusyChange?: (busy: boolean) => void;
}

const MAX_SESSION_HISTORY = 12;

function revokeTakeUrls(take: TTSSessionTake) {
  URL.revokeObjectURL(take.audioUrl);
}

function toTtsAppError(err: unknown): TTSAppError {
  if (
    err &&
    typeof err === 'object' &&
    'code' in err &&
    'title' in err &&
    'message' in err &&
    'recoverable' in err &&
    'suggestedAction' in err
  ) {
    return err as TTSAppError;
  }
  return {
    code: 'UNKNOWN',
    title: 'No se pudo completar la operación de voz',
    message: err instanceof Error ? err.message : 'Error inesperado en el motor TTS.',
    recoverable: true,
    suggestedAction: 'Vuelve a intentarlo o cambia de motor en el panel lateral.',
  };
}

export function TTSWorkspace({
  webgpuAvailable,
  incomingTextRequest,
  isMobile = false,
  onBusyChange,
}: TTSWorkspaceProps) {
  const controllerRef = useRef<TTSController | null>(null);
  const audioExportServiceRef = useRef<AudioExportService | null>(null);
  const historyRef = useRef<TTSSessionTake[]>([]);
  const lastIncomingIdRef = useRef<number | null>(null);

  const [selectedProfileId, setSelectedProfileId] = useState<string>(TTS_PROFILES[0].profileId);
  const [selectedVoicesByProfile, setSelectedVoicesByProfile] = useState<Record<string, string>>(
    {}
  );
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
  const [saveMp3InLibrary, setSaveMp3InLibrary] = useState<boolean>(true);
  const [exportState, setExportState] = useState<AudioExportState>(() =>
    createInitialAudioExportState(128)
  );
  const [ffmpegLoaded, setFfmpegLoaded] = useState<boolean>(false);

  const isExportingMp3 =
    exportState.status === 'loading_ffmpeg' || exportState.status === 'encoding';

  useEffect(() => {
    onBusyChange?.(isBusy || isExportingMp3);
    return () => {
      onBusyChange?.(false);
    };
  }, [isBusy, isExportingMp3, onBusyChange]);

  const [history, setHistory] = useState<TTSSessionTake[]>([]);
  const [currentTakeId, setCurrentTakeId] = useState<string | null>(null);
  const [cacheStatus, setCacheStatus] = useState<TTSCacheStatus | null>(null);

  const selectedProfile = useMemo(
    () => TTS_PROFILES.find((p) => p.profileId === selectedProfileId) ?? TTS_PROFILES[0],
    [selectedProfileId]
  );

  const activeVoiceId = useMemo(() => {
    if (selectedProfile.voices && selectedProfile.voices.length > 0) {
      const stored = selectedVoicesByProfile[selectedProfile.profileId];
      if (stored && selectedProfile.voices.some((v) => v.id === stored)) {
        return stored;
      }
    }
    return selectedProfile.voiceId;
  }, [selectedProfile, selectedVoicesByProfile]);

  const effectiveSegmentation = useMemo<TTSSegmentationSettings>(() => {
    if (
      selectedProfile.maxSegmentCharsOverride &&
      segmentation.maxCharsPerSegment > selectedProfile.maxSegmentCharsOverride
    ) {
      return {
        ...segmentation,
        maxCharsPerSegment: selectedProfile.maxSegmentCharsOverride,
      };
    }
    return segmentation;
  }, [segmentation, selectedProfile]);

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
    audioExportServiceRef.current = new AudioExportService();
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
      audioExportServiceRef.current?.disposeAll();
      audioExportServiceRef.current = null;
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
      voiceId: profile.profileId === selectedProfile.profileId ? activeVoiceId : profile.voiceId,
      backend: profile.backend,
      dtype: profile.dtype,
      language: profile.languageScope,
    }),
    [selectedProfile, activeVoiceId]
  );

  const handleSelectProfile = (profileId: string) => {
    if (isBusy) return;
    setSelectedProfileId(profileId);
    setErrorState(null);
  };

  const handleSelectVoice = (voiceId: string) => {
    if (isBusy) return;
    setSelectedVoicesByProfile((prev) => ({
      ...prev,
      [selectedProfile.profileId]: voiceId,
    }));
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
      const appErr = toTtsAppError(err);
      setErrorState(appErr.code === 'CANCELLED' ? null : appErr);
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
    if (!audioExportServiceRef.current?.isBusy()) {
      setExportState(createInitialAudioExportState(mp3Bitrate));
    }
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
        effectiveSegmentation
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
        voiceId: activeVoiceId,
        backend: result.report.backend,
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
      await saveTtsTake(take, MAX_SESSION_HISTORY);
      await refreshCacheStatus();
    } catch (err) {
      const appErr = toTtsAppError(err);
      setErrorState(appErr.code === 'CANCELLED' ? null : appErr);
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
    setErrorState(null);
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

  const handleClearPocketCache = async () => {
    if (isBusy) return;
    if (loadedProfileId?.startsWith('pocket')) {
      await controllerRef.current?.dispose();
      setLoadedProfileId(null);
    }
    await clearPocketCache();
    await refreshCacheStatus();
  };

  const handleClearSupertonicCache = async () => {
    if (isBusy) return;
    if (loadedProfileId?.startsWith('supertonic')) {
      await controllerRef.current?.dispose();
      setLoadedProfileId(null);
    }
    await clearSupertonicCache();
    await refreshCacheStatus();
  };

  const handleClearAllTtsCache = async () => {
    if (isBusy) return;
    await controllerRef.current?.dispose();
    setLoadedProfileId(null);
    await clearLocalTTSCache();
    await refreshCacheStatus();
  };

  const handleDownloadTakeWav = (take: TTSSessionTake) => {
    if (!audioExportServiceRef.current) return;
    try {
      const { filename } = audioExportServiceRef.current.downloadWav(take);
      if (!audioExportServiceRef.current.isBusy()) {
        setExportState({
          status: 'completed',
          activeTakeId: take.id,
          activeTakeLabel: summarizeTakeLabel(take),
          format: 'wav',
          bitrateKbps: mp3Bitrate,
          progress: 100,
          message: `WAV maestro descargado sin recodificación (${filename}).`,
          errorMessage: null,
        });
      }
    } catch (err) {
      if (!audioExportServiceRef.current.isBusy()) {
        setExportState({
          status: 'error',
          activeTakeId: take.id,
          activeTakeLabel: summarizeTakeLabel(take),
          format: 'wav',
          bitrateKbps: mp3Bitrate,
          progress: 0,
          message: 'Error al descargar WAV maestro.',
          errorMessage:
            err instanceof Error ? err.message : 'No se pudo descargar el WAV maestro.',
        });
      }
    }
  };

  const handleDownloadStoredTakeMp3 = (take: TTSSessionTake) => {
    if (!audioExportServiceRef.current) return;
    try {
      const { filename } = audioExportServiceRef.current.downloadStoredMp3(take);
      if (!audioExportServiceRef.current.isBusy()) {
        setExportState({
          status: 'completed',
          activeTakeId: take.id,
          activeTakeLabel: summarizeTakeLabel(take),
          format: 'mp3',
          bitrateKbps: take.mp3Report?.bitrateKbps ?? mp3Bitrate,
          progress: 100,
          message: `MP3 guardado (${take.mp3Report?.bitrateKbps ?? mp3Bitrate} kbps) descargado desde biblioteca local (${filename}).`,
          errorMessage: null,
        });
      }
    } catch (err) {
      if (!audioExportServiceRef.current.isBusy()) {
        setExportState({
          status: 'error',
          activeTakeId: take.id,
          activeTakeLabel: summarizeTakeLabel(take),
          format: 'mp3',
          bitrateKbps: mp3Bitrate,
          progress: 0,
          message: 'Error al descargar MP3 guardado.',
          errorMessage:
            err instanceof Error ? err.message : 'No se pudo descargar el MP3 almacenado.',
        });
      }
    }
  };

  const runMp3Export = async (take: TTSSessionTake, forceReencode = false) => {
    if (!audioExportServiceRef.current || isBusy) return;

    if (
      !forceReencode &&
      take.mp3Blob instanceof Blob &&
      take.mp3Report?.bitrateKbps === mp3Bitrate
    ) {
      handleDownloadStoredTakeMp3(take);
      return;
    }

    if (audioExportServiceRef.current.isBusy()) {
      setExportState((prev) => ({
        ...prev,
        status: 'error',
        errorMessage:
          'Ya hay otra exportación a MP3 en curso. Espera a que finalice o cancélala primero.',
      }));
      return;
    }

    const takeLabel = summarizeTakeLabel(take);
    const alreadyLoaded = audioExportServiceRef.current.isFfmpegLoaded();
    setExportState({
      status: alreadyLoaded ? 'encoding' : 'loading_ffmpeg',
      activeTakeId: take.id,
      activeTakeLabel: takeLabel,
      format: 'mp3',
      bitrateKbps: mp3Bitrate,
      progress: 8,
      message: alreadyLoaded
        ? `Codificando a MP3 (${mp3Bitrate} kbps)…`
        : 'Preparando FFmpeg.wasm bajo demanda…',
      errorMessage: null,
    });

    try {
      const outcome = await audioExportServiceRef.current.exportMp3FromTake(
        take,
        mp3Bitrate,
        (prog) => {
          setExportState({
            status: prog.stage === 'loading_ffmpeg' ? 'loading_ffmpeg' : 'encoding',
            activeTakeId: take.id,
            activeTakeLabel: takeLabel,
            format: 'mp3',
            bitrateKbps: mp3Bitrate,
            progress: prog.progress,
            message: prog.message,
            errorMessage: null,
          });
        }
      );

      if (outcome.status === 'cancelled') {
        setFfmpegLoaded(false);
        setExportState({
          status: 'cancelled',
          activeTakeId: take.id,
          activeTakeLabel: takeLabel,
          format: 'mp3',
          bitrateKbps: mp3Bitrate,
          progress: 0,
          message: 'Exportación MP3 cancelada. El WAV maestro se conserva intacto.',
          errorMessage: null,
        });
        return;
      }

      setFfmpegLoaded(audioExportServiceRef.current.isFfmpegLoaded());

      if (saveMp3InLibrary) {
        const existingItem = historyRef.current.find((item) => item.id === take.id);
        if (existingItem) {
          const updatedForDb: TTSSessionTake = {
            ...existingItem,
            mp3Blob: outcome.mp3Blob,
            mp3Report: outcome.report,
          };
          setHistory((prev) =>
            prev.map((item) => (item.id === take.id ? updatedForDb : item))
          );
          await saveTtsTake(updatedForDb, MAX_SESSION_HISTORY);
        }
      }

      setExportState({
        status: 'completed',
        activeTakeId: take.id,
        activeTakeLabel: takeLabel,
        format: 'mp3',
        bitrateKbps: mp3Bitrate,
        progress: 100,
        message: saveMp3InLibrary
          ? `MP3 (${mp3Bitrate} kbps) exportado, descargado (${outcome.filename}) y guardado en IndexedDB.`
          : `MP3 (${mp3Bitrate} kbps) descargado (${outcome.filename}); se conserva solo el WAV maestro en IndexedDB.`,
        errorMessage: null,
      });
    } catch (err) {
      setFfmpegLoaded(Boolean(audioExportServiceRef.current?.isFfmpegLoaded()));
      setExportState({
        status: 'error',
        activeTakeId: take.id,
        activeTakeLabel: takeLabel,
        format: 'mp3',
        bitrateKbps: mp3Bitrate,
        progress: 0,
        message: 'Error al exportar a MP3.',
        errorMessage:
          err instanceof Error
            ? err.message
            : 'No se pudo exportar a MP3 con FFmpeg.wasm.',
      });
    }
  };

  const handleRemoveTakeMp3 = async (takeId: string) => {
    const existingItem = historyRef.current.find((item) => item.id === takeId);
    if (existingItem) {
      const updatedForDb: TTSSessionTake = {
        ...existingItem,
        mp3Blob: undefined,
        mp3Report: undefined,
      };
      setHistory((prev) =>
        prev.map((item) => (item.id === takeId ? updatedForDb : item))
      );
      await saveTtsTake(updatedForDb, MAX_SESSION_HISTORY);
    }
    setExportState((prev) =>
      prev.activeTakeId === takeId
        ? {
            ...createInitialAudioExportState(mp3Bitrate),
            status: 'completed',
            activeTakeId: takeId,
            message: 'MP3 eliminado de IndexedDB; el WAV maestro permanece guardado.',
          }
        : prev
    );
  };

  const handleCancelMp3 = () => {
    audioExportServiceRef.current?.cancelMp3();
    setFfmpegLoaded(false);
    setExportState((prev) => ({
      ...prev,
      status: 'cancelled',
      progress: 0,
      message: 'Exportación MP3 cancelada. El WAV maestro se conserva intacto.',
      errorMessage: null,
    }));
  };

  const handleDisposeFfmpeg = () => {
    if (audioExportServiceRef.current?.isBusy()) return;
    audioExportServiceRef.current?.disposeFfmpeg();
    setFfmpegLoaded(false);
    setExportState((prev) =>
      prev.status === 'error' ? prev : createInitialAudioExportState(mp3Bitrate)
    );
  };

  const handleDeleteTake = (takeId: string) => {
    if (audioExportServiceRef.current?.isBusy() && exportState.activeTakeId === takeId) {
      handleCancelMp3();
    }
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
    if (audioExportServiceRef.current?.isBusy()) {
      handleCancelMp3();
    }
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
    } else if (selectedProfile.engineId === 'piper') {
      await handleClearPiperCache();
    } else if (selectedProfile.engineId === 'pocket') {
      await handleClearPocketCache();
    } else {
      await handleClearSupertonicCache();
    }
  };

  return (
    <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[320px_minmax(0,1fr)] lg:grid-cols-[344px_minmax(0,1fr)] lg:gap-6">
      <TTSConfigPanel
        selectedProfileId={selectedProfileId}
        selectedProfile={selectedProfile}
        selectedVoiceId={activeVoiceId}
        webgpuAvailable={webgpuAvailable}
        wasmSupported={wasmSupported}
        isOnline={isOnline}
        isMobile={isMobile}
        speed={speed}
        segmentation={segmentation}
        isBusy={isBusy}
        loadedProfileId={loadedProfileId}
        cacheStatus={cacheStatus}
        progress={progress}
        onSelectProfile={handleSelectProfile}
        onSelectVoice={handleSelectVoice}
        onChangeSpeed={setSpeed}
        onChangeSegmentation={setSegmentation}
        onPreloadModel={() => void handlePreloadModel()}
        onDisposeModel={() => void handleDisposeModel()}
        onGenerate={() => void handleGenerate()}
        onCancel={() => void handleCancel()}
        onClearKokoroCache={() => void handleClearKokoroCache()}
        onClearPiperCache={() => void handleClearPiperCache()}
        onClearPocketCache={() => void handleClearPocketCache()}
        onClearSupertonicCache={() => void handleClearSupertonicCache()}
        onClearAllTtsCache={() => void handleClearAllTtsCache()}
      />

      <TTSStudio
        text={text}
        segmentation={effectiveSegmentation}
        isBusy={isBusy}
        errorState={errorState}
        currentTake={currentTake}
        history={history}
        mp3Bitrate={mp3Bitrate}
        saveMp3InLibrary={saveMp3InLibrary}
        exportState={exportState}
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
        onDownloadStoredTakeMp3={handleDownloadStoredTakeMp3}
        onExportOrDownloadMp3={(take) => void runMp3Export(take, false)}
        onForceReencodeMp3={(take) => void runMp3Export(take, true)}
        onRemoveStoredMp3={(takeId) => void handleRemoveTakeMp3(takeId)}
        onCancelMp3={handleCancelMp3}
        onDisposeFfmpeg={handleDisposeFfmpeg}
        onClearExportFeedback={() => setExportState(createInitialAudioExportState(mp3Bitrate))}
        onChangeMp3Bitrate={(bitrate) => {
          setMp3Bitrate(bitrate);
          setExportState((prev) => ({ ...prev, bitrateKbps: bitrate }));
        }}
        onToggleSaveMp3InLibrary={setSaveMp3InLibrary}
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
