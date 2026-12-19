import type {
  ActionEvent,
  ConsoleEvent,
  NetworkEvent,
  ScreenshotMeta,
  SessionManifest,
} from '@tracesnap/trace-schema';
import {
  DB_NAME,
  DB_VERSION,
  STORE_ACTIONS,
  STORE_CONSOLE,
  STORE_NETWORK,
  STORE_SCREENSHOTS,
  STORE_SESSIONS,
} from './constants';

export interface StoredScreenshot {
  id: string;
  sessionId: string;
  meta: ScreenshotMeta;
  /** Raw image bytes stored as ArrayBuffer for reliable MV3 Service Worker IDB cloning */
  data: ArrayBuffer;
  /** Legacy field for sessions recorded before v0.1.1 */
  blob?: Blob;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, { keyPath: 'sessionId' });
      }
      if (!db.objectStoreNames.contains(STORE_ACTIONS)) {
        const store = db.createObjectStore(STORE_ACTIONS, { keyPath: 'id' });
        store.createIndex('sessionId', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_NETWORK)) {
        const store = db.createObjectStore(STORE_NETWORK, { keyPath: 'id' });
        store.createIndex('sessionId', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CONSOLE)) {
        const store = db.createObjectStore(STORE_CONSOLE, { keyPath: 'id' });
        store.createIndex('sessionId', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SCREENSHOTS)) {
        const store = db.createObjectStore(STORE_SCREENSHOTS, { keyPath: 'id' });
        store.createIndex('sessionId', 'sessionId', { unique: false });
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function putRecord<T>(storeName: string, record: T): Promise<void> {
  return openDatabase().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error ?? new Error(`Failed to write to ${storeName}`));
        tx.onabort = () =>
          reject(tx.error ?? new Error(`Transaction aborted on ${storeName}`));
      }),
  );
}

function getRecord<T>(
  storeName: string,
  key: IDBValidKey,
): Promise<T | undefined> {
  return openDatabase().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () =>
          reject(req.error ?? new Error(`Failed to read from ${storeName}`));
      }),
  );
}

function getAllBySession<T>(storeName: string, sessionId: string): Promise<T[]> {
  return openDatabase().then(
    (db) =>
      new Promise<T[]>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const index = tx.objectStore(storeName).index('sessionId');
        const req = index.getAll(IDBKeyRange.only(sessionId));
        req.onsuccess = () => resolve((req.result as T[]) ?? []);
        req.onerror = () =>
          reject(req.error ?? new Error(`Failed to query ${storeName}`));
      }),
  );
}

function deleteBySession(storeName: string, sessionId: string): Promise<void> {
  return openDatabase().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const index = store.index('sessionId');
        const req = index.openKeyCursor(IDBKeyRange.only(sessionId));
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error ?? new Error(`Failed to clear ${storeName}`));
      }),
  );
}

export async function saveSessionManifest(
  manifest: SessionManifest,
): Promise<void> {
  await putRecord(STORE_SESSIONS, manifest);
}

export async function getSessionManifest(
  sessionId: string,
): Promise<SessionManifest | undefined> {
  return getRecord<SessionManifest>(STORE_SESSIONS, sessionId);
}

export async function listSessionManifests(): Promise<SessionManifest[]> {
  const db = await openDatabase();
  return new Promise<SessionManifest[]>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readonly');
    const req = tx.objectStore(STORE_SESSIONS).getAll();
    req.onsuccess = () => {
      const items = (req.result as SessionManifest[]) ?? [];
      items.sort((a, b) => b.startedAt - a.startedAt);
      resolve(items);
    };
    req.onerror = () =>
      reject(req.error ?? new Error('Failed to list sessions'));
  });
}

export async function saveActionEvent(event: ActionEvent): Promise<void> {
  await putRecord(STORE_ACTIONS, event);
}

export async function getActionEvent(
  id: string,
): Promise<ActionEvent | undefined> {
  return getRecord<ActionEvent>(STORE_ACTIONS, id);
}

export async function patchActionEvent(
  id: string,
  patch: Partial<ActionEvent>,
): Promise<void> {
  const existing = await getActionEvent(id);
  if (!existing) return;
  await putRecord(STORE_ACTIONS, { ...existing, ...patch });
}

export async function saveNetworkEvent(event: NetworkEvent): Promise<void> {
  await putRecord(STORE_NETWORK, event);
}

export async function saveConsoleEvent(event: ConsoleEvent): Promise<void> {
  await putRecord(STORE_CONSOLE, event);
}

export async function getConsoleEvent(
  id: string,
): Promise<ConsoleEvent | undefined> {
  return getRecord<ConsoleEvent>(STORE_CONSOLE, id);
}

export async function patchConsoleEvent(
  id: string,
  patch: Partial<ConsoleEvent>,
): Promise<void> {
  const existing = await getConsoleEvent(id);
  if (!existing) return;
  await putRecord(STORE_CONSOLE, { ...existing, ...patch });
}

export async function saveScreenshot(record: StoredScreenshot): Promise<void> {
  await putRecord(STORE_SCREENSHOTS, record);
}

export async function getSessionActions(
  sessionId: string,
): Promise<ActionEvent[]> {
  const rows = await getAllBySession<ActionEvent>(STORE_ACTIONS, sessionId);
  return rows.sort((a, b) => a.timestamp - b.timestamp);
}

export async function getSessionNetwork(
  sessionId: string,
): Promise<NetworkEvent[]> {
  const rows = await getAllBySession<NetworkEvent>(STORE_NETWORK, sessionId);
  return rows.sort((a, b) => a.timestamp - b.timestamp);
}

export async function getSessionConsole(
  sessionId: string,
): Promise<ConsoleEvent[]> {
  const rows = await getAllBySession<ConsoleEvent>(STORE_CONSOLE, sessionId);
  return rows.sort((a, b) => a.timestamp - b.timestamp);
}

export async function getSessionScreenshots(
  sessionId: string,
): Promise<StoredScreenshot[]> {
  const rows = await getAllBySession<StoredScreenshot>(
    STORE_SCREENSHOTS,
    sessionId,
  );
  return rows.sort((a, b) => a.meta.timestamp - b.meta.timestamp);
}

export async function deleteSessionData(sessionId: string): Promise<void> {
  await Promise.all([
    deleteBySession(STORE_ACTIONS, sessionId),
    deleteBySession(STORE_NETWORK, sessionId),
    deleteBySession(STORE_CONSOLE, sessionId),
    deleteBySession(STORE_SCREENSHOTS, sessionId),
  ]);
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).delete(sessionId);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('Failed to delete session manifest'));
  });
}
