import type { TTSSessionTake } from '../types/tts';

const DB_NAME = 'escriba-local-tts-library';
const DB_VERSION = 1;
const STORE_NAME = 'takes';

interface StoredTTSTake extends Omit<TTSSessionTake, 'audioUrl'> {}

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB no disponible en este contexto.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('No se pudo abrir IndexedDB.'));
  });
}

function serializeTake(take: TTSSessionTake): StoredTTSTake {
  const { audioUrl: _audioUrl, mp3Blob, mp3Report, ...rest } = take;
  const record: StoredTTSTake = { ...rest };
  if (mp3Blob instanceof Blob && mp3Report) {
    record.mp3Blob = mp3Blob;
    record.mp3Report = mp3Report;
  }
  return record;
}

function hydrateTake(stored: StoredTTSTake): TTSSessionTake {
  const hasValidMp3 = stored.mp3Blob instanceof Blob && Boolean(stored.mp3Report);
  return {
    ...stored,
    segments: Array.isArray(stored.segments) ? stored.segments : [],
    warnings: Array.isArray(stored.warnings) ? stored.warnings : [],
    audioUrl: URL.createObjectURL(stored.wavBlob),
    mp3Blob: hasValidMp3 ? stored.mp3Blob : undefined,
    mp3Report: hasValidMp3 ? stored.mp3Report : undefined,
  };
}

export async function loadSavedTtsTakes(maxTakes = 12): Promise<TTSSessionTake[]> {
  if (!isIndexedDbAvailable()) return [];
  let db: IDBDatabase | null = null;

  try {
    db = await openLibraryDb();
    const records = await new Promise<StoredTTSTake[]>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredTTSTake[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Error al leer biblioteca local.'));
    });

    const sorted = records
      .filter((item) => item && item.wavBlob instanceof Blob)
      .sort((a, b) => b.createdAt - a.createdAt);

    if (sorted.length > maxTakes) {
      const stale = sorted.slice(maxTakes);
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const old of stale) {
        store.delete(old.id);
      }
    }

    return sorted.slice(0, maxTakes).map(hydrateTake);
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

export async function saveTtsTake(take: TTSSessionTake, maxTakes = 12): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  let db: IDBDatabase | null = null;

  try {
    db = await openLibraryDb();
    const record = serializeTake(take);

    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('No se pudo guardar en IndexedDB.'));
    });

    const all = await new Promise<StoredTTSTake[]>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredTTSTake[]) ?? []);
      req.onerror = () => reject(req.error);
    });

    if (all.length > maxTakes) {
      const sorted = all.sort((a, b) => b.createdAt - a.createdAt);
      const excess = sorted.slice(maxTakes);
      await new Promise<void>((resolve) => {
        const tx = db!.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const item of excess) {
          store.delete(item.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // Degradación silenciosa si IndexedDB está restringido (p. ej., modo privado estricto)
  } finally {
    db?.close();
  }
}

export async function deleteTtsTakeFromDb(takeId: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(takeId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignorar si IndexedDB no está disponible
  } finally {
    db?.close();
  }
}

export async function clearTtsLibraryDb(): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignorar si IndexedDB no está disponible
  } finally {
    db?.close();
  }
}

export async function getTtsLibrarySummary(): Promise<{ count: number; bytes: number }> {
  if (!isIndexedDbAvailable()) return { count: 0, bytes: 0 };
  let db: IDBDatabase | null = null;
  try {
    db = await openLibraryDb();
    const records = await new Promise<StoredTTSTake[]>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredTTSTake[]) ?? []);
      req.onerror = () => reject(req.error);
    });

    let bytes = 0;
    let count = 0;
    for (const item of records) {
      if (item && item.wavBlob instanceof Blob) {
        count++;
        bytes += item.wavBlob.size + (item.mp3Blob instanceof Blob ? item.mp3Blob.size : 0);
      }
    }
    return { count, bytes };
  } catch {
    return { count: 0, bytes: 0 };
  } finally {
    db?.close();
  }
}
