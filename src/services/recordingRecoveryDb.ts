import type { LiveTranslationSegment } from '../types/liveTranslation';

const DB_NAME = 'escriba-local-recovery';
const DB_VERSION = 1;
const STORE_NAME = 'live_sessions';
const ACTIVE_KEY = 'latest';

export interface RecoverableLiveSession {
  id: string;
  updatedAt: number;
  sourceLanguage: string;
  modelId: string;
  segments: LiveTranslationSegment[];
  elapsedMs: number;
  interruptionReason: string | null;
}

function openRecoveryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no está disponible en este navegador.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir IndexedDB.'));
  });
}

export async function saveRecoverableLiveSession(
  data: Omit<RecoverableLiveSession, 'id' | 'updatedAt'>
): Promise<void> {
  if (data.segments.length === 0) {
    await clearRecoverableLiveSession();
    return;
  }
  try {
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: RecoverableLiveSession = {
        id: ACTIVE_KEY,
        updatedAt: Date.now(),
        sourceLanguage: data.sourceLanguage,
        modelId: data.modelId,
        segments: data.segments,
        elapsedMs: data.elapsedMs,
        interruptionReason: data.interruptionReason,
      };
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('No se pudo guardar la sesión.'));
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
  } catch {
    // Degradación silenciosa si el almacenamiento está restringido
  }
}

export async function loadRecoverableLiveSession(): Promise<RecoverableLiveSession | null> {
  try {
    const db = await openRecoveryDb();
    return await new Promise<RecoverableLiveSession | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(ACTIVE_KEY);
      req.onsuccess = () => {
        const value = req.result as RecoverableLiveSession | undefined;
        if (value && Array.isArray(value.segments) && value.segments.length > 0) {
          resolve(value);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function clearRecoverableLiveSession(): Promise<void> {
  try {
    const db = await openRecoveryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(ACTIVE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
  } catch {
    // Ignorar si no existe
  }
}
