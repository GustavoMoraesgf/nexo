const DB_NAME = 'enem_hub_local_v1';
const DB_VERSION = 2;
const STORES = ['kv', 'uploads', 'backups', 'handles'] as const;
type StoreName = (typeof STORES)[number];

const memoryFallback: Record<'kv' | 'uploads' | 'backups', Map<string, Uint8Array>> = {
  kv: new Map(),
  uploads: new Map(),
  backups: new Map(),
};
const handleMemoryFallback = new Map<string, unknown>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const store of STORES) {
            if (!db.objectStoreNames.contains(store)) {
              db.createObjectStore(store);
            }
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function idbGet(store: 'kv' | 'uploads' | 'backups', key: string): Promise<Uint8Array | null> {
  const db = await openDb();
  if (!db) {
    return memoryFallback[store].get(key) ?? null;
  }
  return new Promise<Uint8Array | null>((resolve) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => {
      const val = req.result;
      if (val instanceof Uint8Array) resolve(val);
      else if (val instanceof ArrayBuffer) resolve(new Uint8Array(val));
      else resolve(null);
    };
    req.onerror = () => resolve(null);
  });
}

async function idbPut(store: 'kv' | 'uploads' | 'backups', key: string, bytes: Uint8Array): Promise<void> {
  const copy = new Uint8Array(bytes);
  const db = await openDb();
  if (!db) {
    memoryFallback[store].set(key, copy);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(copy, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB write error'));
  });
}

async function idbDelete(store: StoreName, key: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    if (store === 'handles') {
      handleMemoryFallback.delete(key);
    } else {
      memoryFallback[store].delete(key);
    }
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function idbGetObject<T>(store: 'handles', key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) {
    return (handleMemoryFallback.get(key) as T | undefined) ?? null;
  }
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutObject(store: 'handles', key: string, value: unknown): Promise<void> {
  const db = await openDb();
  if (!db) {
    handleMemoryFallback.set(key, value);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB handle write error'));
    } catch (err) {
      reject(err);
    }
  });
}

async function idbList(store: 'kv' | 'uploads' | 'backups'): Promise<Array<{ name: string; data: Uint8Array }>> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryFallback[store].entries()).map(([name, data]) => ({ name, data }));
  }
  return new Promise((resolve) => {
    const tx = db.transaction(store, 'readonly');
    const objStore = tx.objectStore(store);
    const items: Array<{ name: string; data: Uint8Array }> = [];
    const cursorReq = objStore.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        const val = cursor.value;
        const data =
          val instanceof Uint8Array
            ? val
            : val instanceof ArrayBuffer
              ? new Uint8Array(val)
              : new Uint8Array();
        items.push({ name: String(cursor.key), data });
        cursor.continue();
      } else {
        resolve(items);
      }
    };
    cursorReq.onerror = () => resolve([]);
  });
}

async function idbClear(store: 'kv' | 'uploads' | 'backups'): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryFallback[store].clear();
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export const idbStore = {
  getKvBytes: (key: string) => idbGet('kv', key),
  setKvBytes: (key: string, bytes: Uint8Array) => idbPut('kv', key, bytes),
  putUpload: (name: string, bytes: Uint8Array) => idbPut('uploads', name, bytes),
  getUpload: (name: string) => idbGet('uploads', name),
  deleteUpload: (name: string) => idbDelete('uploads', name),
  listUploads: () => idbList('uploads'),
  clearUploads: () => idbClear('uploads'),
  putBackup: (name: string, bytes: Uint8Array) => idbPut('backups', name, bytes),
  getBackup: (name: string) => idbGet('backups', name),
  deleteBackup: (name: string) => idbDelete('backups', name),
  listBackups: () => idbList('backups'),
  putHandle: <T>(key: string, handle: T) => idbPutObject('handles', key, handle),
  getHandle: <T>(key: string) => idbGetObject<T>('handles', key),
  deleteHandle: (key: string) => idbDelete('handles', key),
};
