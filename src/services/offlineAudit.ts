import { registerSW } from 'virtual:pwa-register';
import { isCachedEntryIncomplete } from './cacheValidation';
import { inspectLocalTTSCacheStatus } from './ttsController';
import { getTtsLibrarySummary } from './ttsLibraryDb';

export type ServiceWorkerAuditState =
  | 'active'
  | 'installing'
  | 'waiting'
  | 'unregistered'
  | 'unsupported';

export interface OfflineAuditReport {
  checkedAt: number;
  isOnline: boolean;
  isSecureContext: boolean;
  serviceWorkerState: ServiceWorkerAuditState;
  serviceWorkerScope: string | null;
  shellCacheEntries: number;
  shellCacheBytes: number;
  shellHtmlCached: boolean;
  wasmAssetsCachedCount: number;
  piperPhonemizerCached: boolean;
  whisperCacheFiles: number;
  whisperCacheBytes: number;
  kokoroReadyOffline: boolean;
  kokoroBytes: number;
  piperReadyOffline: boolean;
  piperBytes: number;
  piperVoices: string[];
  pocketReadyOffline: boolean;
  pocketBytes: number;
  supertonicReadyOffline: boolean;
  supertonicBytes: number;
  supertonicVoicesCached: number;
  indexedDbCount: number;
  indexedDbBytes: number;
  totalLocalBytes: number;
  appShellOfflineReady: boolean;
  anyVoiceOfflineReady: boolean;
  anyWhisperOfflineReady: boolean;
  warnings: string[];
}

export interface ServiceWorkerUpdateState {
  offlineReady: boolean;
  needRefresh: boolean;
}

type SwListener = (state: ServiceWorkerUpdateState) => void;

let swInitialized = false;
let swUpdateFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swState: ServiceWorkerUpdateState = {
  offlineReady: false,
  needRefresh: false,
};
const swListeners = new Set<SwListener>();

function emitSwState() {
  for (const listener of swListeners) {
    listener({ ...swState });
  }
}

export async function countActiveServiceWorkers(): Promise<number> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return 0;
  }
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    return registrations.length;
  } catch {
    return 0;
  }
}

export interface IncompleteCacheEntry {
  storage: 'cache' | 'opfs';
  bucket: string;
  key: string;
  reason: string;
}

export { isCachedEntryIncomplete };

export async function detectIncompleteModelEntries(): Promise<IncompleteCacheEntry[]> {
  const broken: IncompleteCacheEntry[] = [];
  const cacheBuckets = ['transformers-cache', 'pocket-tts-fr-cache', 'supertonic-voices-cache'];

  if (typeof caches !== 'undefined') {
    try {
      const names = await caches.keys();
      for (const name of cacheBuckets) {
        if (!names.includes(name)) continue;
        const cache = await caches.open(name);
        const keys = await cache.keys();
        for (const req of keys) {
          const res = await cache.match(req);
          if (!res) continue;
          const clHeader = res.headers.get('content-length');
          const expected = clHeader ? Number(clHeader) : NaN;
          // Evita leer en memoria archivos gigantes si content-length falta salvo cuando es sospechoso
          if (Number.isFinite(expected) && expected >= 0) {
            const cloneBlob = await res.clone().blob();
            const check = isCachedEntryIncomplete(cloneBlob.size, clHeader);
            if (check.incomplete) {
              broken.push({
                storage: 'cache',
                bucket: name,
                key: req.url,
                reason: check.reason,
              });
            }
          }
        }
      }
    } catch {
      // Ignorar si Cache API no está accesible
    }
  }

  if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
    try {
      const root = await navigator.storage.getDirectory();
      const piperDir = await root.getDirectoryHandle('piper');
      for await (const [entryName, handle] of piperDir as unknown as AsyncIterable<
        [string, FileSystemHandle]
      >) {
        if (handle.kind === 'file') {
          const file = await (handle as FileSystemFileHandle).getFile();
          if (entryName.endsWith('.onnx') && file.size < 1024 * 1024) {
            broken.push({
              storage: 'opfs',
              bucket: 'piper',
              key: entryName,
              reason: `Modelo Piper demasiado pequeño (${file.size} bytes)`,
            });
          }
        }
      }
    } catch {
      // Directorio OPFS 'piper' aún no existe
    }
  }

  return broken;
}

export async function cleanIncompleteModelEntries(
  entries?: IncompleteCacheEntry[]
): Promise<number> {
  const targets = entries ?? (await detectIncompleteModelEntries());
  let removed = 0;

  for (const item of targets) {
    try {
      if (item.storage === 'cache' && typeof caches !== 'undefined') {
        const cache = await caches.open(item.bucket);
        if (await cache.delete(item.key)) {
          removed += 1;
        }
      } else if (
        item.storage === 'opfs' &&
        typeof navigator !== 'undefined' &&
        navigator.storage?.getDirectory
      ) {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(item.bucket);
        await dir.removeEntry(item.key);
        removed += 1;
      }
    } catch {
      // Continuar con los demás elementos
    }
  }

  return removed;
}

export async function clearSingleWhisperModelCache(modelId: string): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  const needle = modelId.toLowerCase();
  const shortNeedle = needle.split('/').pop() ?? needle;
  let removed = 0;

  try {
    const names = await caches.keys();
    for (const name of names) {
      if (name !== 'transformers-cache' && !name.includes('whisper')) continue;
      const cache = await caches.open(name);
      const keys = await cache.keys();
      for (const req of keys) {
        const url = req.url.toLowerCase();
        if (url.includes(needle) || url.includes(shortNeedle)) {
          if (await cache.delete(req)) {
            removed += 1;
          }
        }
      }
    }
  } catch {
    // Ignorar
  }

  return removed;
}

export async function clearWhisperAndOnnxCaches(): Promise<{
  deletedEntries: number;
  unregisteredWorkers: number;
}> {
  let deletedEntries = 0;
  let unregisteredWorkers = 0;

  if (typeof caches !== 'undefined') {
    try {
      const cacheNames = await caches.keys();
      for (const name of cacheNames) {
        if (name === 'transformers-cache' || name.includes('transformers') || name.includes('whisper')) {
          const cache = await caches.open(name);
          const keys = await cache.keys();
          for (const req of keys) {
            const url = req.url.toLowerCase();
            if (url.includes('whisper') || url.includes('ort-wasm') || url.includes('onnx')) {
              const removed = await cache.delete(req);
              if (removed) deletedEntries += 1;
            }
          }
        }
      }
    } catch {
      // Ignorar si Cache API está bloqueada en este origen
    }
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.DEV) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const reg of registrations) {
        const ok = await reg.unregister();
        if (ok) unregisteredWorkers += 1;
      }
    } catch {
      // Ignorar si no es posible desregistrar Service Workers
    }
  }

  return { deletedEntries, unregisteredWorkers };
}

export function initOfflineServiceWorker(): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }

  if (import.meta.env.DEV) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => Promise.all(registrations.map((reg) => reg.unregister())))
      .catch(() => {});
    return () => {};
  }

  if (!swInitialized) {
    swInitialized = true;
    try {
      swUpdateFn = registerSW({
        immediate: true,
        onOfflineReady() {
          swState = { ...swState, offlineReady: true };
          emitSwState();
        },
        onNeedRefresh() {
          swState = { ...swState, needRefresh: true };
          emitSwState();
        },
        onRegisterError() {
          // Degradación silenciosa si el contexto bloquea Service Workers (p. ej. file://)
        },
      });

      const warmFonts = () => {
        if (!navigator.onLine || !navigator.serviceWorker.controller) return;
        const fontLink = document.querySelector<HTMLLinkElement>(
          'link[href^="https://fonts.googleapis.com/"]'
        );
        if (!fontLink?.href) return;
        void fetch(fontLink.href, { mode: 'cors' })
          .then((res) => (res.ok ? res.text() : ''))
          .then((cssText) => {
            if (!cssText) return;
            const fontUrls = cssText.match(/https:\/\/fonts\.gstatic\.com\/[^)"']+/g) ?? [];
            for (const url of new Set(fontUrls)) {
              void fetch(url, { mode: 'cors' }).catch(() => {});
            }
          })
          .catch(() => {});
      };

      void navigator.serviceWorker.ready.then(() => {
        if (navigator.serviceWorker.controller) {
          warmFonts();
        } else {
          navigator.serviceWorker.addEventListener('controllerchange', warmFonts, { once: true });
        }
      });
    } catch {
      // Ignorar si no es compatible en este contexto
    }
  }

  return () => {};
}

export function subscribeServiceWorkerState(listener: SwListener): () => void {
  swListeners.add(listener);
  listener({ ...swState });
  return () => {
    swListeners.delete(listener);
  };
}

export async function applyServiceWorkerUpdate(): Promise<void> {
  if (swUpdateFn) {
    await swUpdateFn(true);
  }
}

async function readCacheEntryBytes(cache: Cache, req: Request): Promise<number> {
  try {
    const res = await cache.match(req);
    if (!res) return 0;
    const cl = res.headers.get('content-length');
    if (cl && Number.isFinite(Number(cl)) && Number(cl) > 0) {
      return Number(cl);
    }
    const blob = await res.clone().blob();
    return blob.size;
  } catch {
    return 0;
  }
}

export async function runLocalOfflineAudit(): Promise<OfflineAuditReport> {
  const checkedAt = Date.now();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const isSecureContext = typeof window !== 'undefined' ? window.isSecureContext : false;

  let serviceWorkerState: ServiceWorkerAuditState = 'unsupported';
  let serviceWorkerScope: string | null = null;

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        serviceWorkerState = 'unregistered';
      } else {
        serviceWorkerScope = reg.scope;
        if (reg.waiting) serviceWorkerState = 'waiting';
        else if (reg.active) serviceWorkerState = 'active';
        else if (reg.installing) serviceWorkerState = 'installing';
        else serviceWorkerState = 'unregistered';
      }
    } catch {
      serviceWorkerState = 'unsupported';
    }
  }

  let shellCacheEntries = 0;
  let shellCacheBytes = 0;
  let shellHtmlCached = false;
  let wasmAssetsCachedCount = 0;
  let piperPhonemizerCached = false;
  let whisperCacheFiles = 0;
  let whisperCacheBytes = 0;

  if (typeof caches !== 'undefined') {
    try {
      const cacheNames = await caches.keys();
      for (const name of cacheNames) {
        if (name === 'transformers-cache') {
          const tfCache = await caches.open(name);
          const keys = await tfCache.keys();
          const whisperKeys = keys.filter(
            (req) =>
              !req.url.includes('Kokoro-82M') &&
              !req.url.includes('Supertonic-3-ONNX') &&
              req.url.toLowerCase().includes('whisper')
          );
          whisperCacheFiles += whisperKeys.length;
          const sizes = await Promise.all(whisperKeys.map((req) => readCacheEntryBytes(tfCache, req)));
          whisperCacheBytes += sizes.reduce((acc, s) => acc + s, 0);
          continue;
        }

        if (
          name === 'kokoro-voices' ||
          name === 'pocket-tts-fr-cache' ||
          name === 'supertonic-voices-cache'
        ) {
          continue;
        }

        const cache = await caches.open(name);
        const keys = await cache.keys();
        shellCacheEntries += keys.length;

        for (const req of keys) {
          const url = req.url;
          if (url.endsWith('/') || url.includes('/index.html')) {
            shellHtmlCached = true;
          }
          if (url.includes('.wasm') || url.includes('.data')) {
            wasmAssetsCachedCount++;
          }
          if (url.includes('piper_phonemize')) {
            piperPhonemizerCached = true;
          }
        }

        const sizes = await Promise.all(keys.map((req) => readCacheEntryBytes(cache, req)));
        shellCacheBytes += sizes.reduce((acc, s) => acc + s, 0);
      }

      if (!shellHtmlCached) {
        const matchedIndex = (await caches.match('/index.html')) || (await caches.match('/'));
        shellHtmlCached = Boolean(matchedIndex);
      }
    } catch {
      // Cache Storage restringido
    }
  }

  const [ttsCache, library] = await Promise.all([
    inspectLocalTTSCacheStatus(),
    getTtsLibrarySummary(),
  ]);

  const kokoroReadyOffline = ttsCache.kokoroCached && ttsCache.kokoroVoicesCached;
  const piperReadyOffline = ttsCache.piperCached;
  const pocketReadyOffline = ttsCache.pocketCached;
  const supertonicReadyOffline = ttsCache.supertonicCached;
  const appShellOfflineReady =
    serviceWorkerState === 'active' && (shellHtmlCached || shellCacheEntries > 0);
  const anyVoiceOfflineReady =
    kokoroReadyOffline || piperReadyOffline || pocketReadyOffline || supertonicReadyOffline;
  const anyWhisperOfflineReady = whisperCacheFiles > 0;

  const totalLocalBytes =
    shellCacheBytes +
    whisperCacheBytes +
    ttsCache.totalTtsBytes +
    library.bytes;

  const warnings: string[] = [];
  if (!isSecureContext) {
    warnings.push(
      'El contexto actual no es seguro (HTTPS o localhost). En HTTP remoto los Service Workers no se activan.'
    );
  }
  if (serviceWorkerState === 'unregistered' || serviceWorkerState === 'installing') {
    warnings.push(
      'El Service Worker aún está preparando la caché de la interfaz. Espera unos segundos y vuelve a ejecutar la auditoría.'
    );
  }
  if (!anyVoiceOfflineReady) {
    warnings.push(
      'Ningún modelo de voz está descargado todavía; pulsa «Precargar modelo» o genera un audio mientras tengas red para usarlo sin conexión.'
    );
  }
  if (piperReadyOffline && !piperPhonemizerCached && serviceWorkerState === 'active') {
    warnings.push(
      'La voz Piper está en OPFS; si aún no ejecutaste una síntesis con Piper tras activar la caché offline, conviene probar una frase corta con red para fijar su fonemizador.'
    );
  }

  return {
    checkedAt,
    isOnline,
    isSecureContext,
    serviceWorkerState,
    serviceWorkerScope,
    shellCacheEntries,
    shellCacheBytes,
    shellHtmlCached,
    wasmAssetsCachedCount,
    piperPhonemizerCached,
    whisperCacheFiles,
    whisperCacheBytes,
    kokoroReadyOffline,
    kokoroBytes: ttsCache.kokoroBytes,
    piperReadyOffline,
    piperBytes: ttsCache.piperBytes,
    piperVoices: ttsCache.piperOpfsVoices,
    pocketReadyOffline,
    pocketBytes: ttsCache.pocketBytes,
    supertonicReadyOffline,
    supertonicBytes: ttsCache.supertonicBytes,
    supertonicVoicesCached: ttsCache.supertonicVoicesCached,
    indexedDbCount: library.count,
    indexedDbBytes: library.bytes,
    totalLocalBytes,
    appShellOfflineReady,
    anyVoiceOfflineReady,
    anyWhisperOfflineReady,
    warnings,
  };
}
