/** Persists each conversation's measured transcript layouts in the browser's IndexedDB; every operation quietly does nothing where IndexedDB is unavailable. */

import { isExpired, type RowHeightLayout } from "./row-height-layouts";

export interface RowHeightStoreUsage {
  sessions: number;
  /** The stored records' size as JSON text; the browser's own bookkeeping adds some overhead on disk. */
  bytes: number;
}

export interface RowHeightStore {
  load(sessionId: string): Promise<RowHeightLayout[]>;
  save(sessionId: string, layouts: RowHeightLayout[]): Promise<void>;
  usage(): Promise<RowHeightStoreUsage>;
  clear(): Promise<void>;
}

interface SessionRecord {
  sessionId: string;
  /** Newest `lastUsed` among the layouts, so a sweep can drop a whole conversation without reading its heights. */
  lastUsed: number;
  layouts: RowHeightLayout[];
}

const DB_NAME = "omp-frond-row-heights";
const STORE = "sessions";

let database: Promise<IDBDatabase | null> | undefined;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

async function sweepExpired(db: IDBDatabase) {
  const tx = db.transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  const now = Date.now();
  const cursorRequest = store.openCursor();
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (!cursor) return;
    if (isExpired((cursor.value as SessionRecord).lastUsed, now)) cursor.delete();
    cursor.continue();
  };
  await transactionDone(tx);
}

function open(): Promise<IDBDatabase | null> {
  database ??= (async () => {
    if (typeof indexedDB === "undefined") return null;
    try {
      const opening = indexedDB.open(DB_NAME, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(STORE, { keyPath: "sessionId" });
      const db = await request(opening);
      void sweepExpired(db).catch(() => {});
      return db;
    } catch {
      return null;
    }
  })();
  return database;
}

export const indexedDbRowHeightStore: RowHeightStore = {
  async load(sessionId) {
    const db = await open();
    if (!db) return [];
    try {
      const record = await request<SessionRecord | undefined>(db.transaction(STORE).objectStore(STORE).get(sessionId));
      return record?.layouts ?? [];
    } catch {
      return [];
    }
  },
  async save(sessionId, layouts) {
    const db = await open();
    if (!db) return;
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    if (layouts.length) {
      const record: SessionRecord = { sessionId, lastUsed: Math.max(...layouts.map((layout) => layout.lastUsed)), layouts };
      store.put(record);
    } else {
      store.delete(sessionId);
    }
    try {
      await transactionDone(tx);
    } catch {
      // A full or blocked database only costs the next visit its cache hit.
    }
  },
  async usage() {
    const db = await open();
    if (!db) return { sessions: 0, bytes: 0 };
    try {
      const records = await request<SessionRecord[]>(db.transaction(STORE).objectStore(STORE).getAll());
      return { sessions: records.length, bytes: records.reduce((total, record) => total + JSON.stringify(record).length, 0) };
    } catch {
      return { sessions: 0, bytes: 0 };
    }
  },
  async clear() {
    const db = await open();
    if (!db) return;
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
    try {
      await transactionDone(tx);
    } catch {
      // Nothing to clear if the database is blocked.
    }
  },
};
