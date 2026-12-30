// PagePress v0.0.27 - 2026-12-30
// A copy of unsaved page content in IndexedDB, for when the browser closes or the server is away.
// Every function swallows errors: without storage the builder works as before.

export interface LocalCopy {
  content: Record<string, unknown>;
  /** Milliseconds since 1970 */
  editedAt: number;
  /** The draft version the changes were made on */
  baseVersion: number;
}

const STORE = 'unsaved';
let database: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('pagepress', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function run<T>(mode: IDBTransactionMode, task: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = task(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } catch (error) {
    console.warn('Local copy not available:', error);
    return undefined;
  }
}

export const readLocalCopy = (key: string) =>
  run<LocalCopy | undefined>('readonly', (store) => store.get(key));

export const writeLocalCopy = (key: string, copy: LocalCopy) =>
  run('readwrite', (store) => store.put(copy, key));

export const deleteLocalCopy = (key: string) =>
  run('readwrite', (store) => store.delete(key));
