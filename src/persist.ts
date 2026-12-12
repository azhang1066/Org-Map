import { normalizeTree } from './model';
import type { FamilyTree } from './types';

/**
 * Browser storage for the tree: IndexedDB, which has a far larger quota than localStorage
 * (photos fit) and can be marked persistent so the browser doesn't evict it under storage pressure.
 */

const DB_NAME = 'kinfold';
const STORE = 'kv';
const TREE_KEY = 'tree';
/** Where versions before IndexedDB kept the tree. Migrated once, then removed. */
const LEGACY_KEY = 'kinfold.tree.v1';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbPromise.catch(() => (dbPromise = null));
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = op(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result as T);
        tx.onerror = tx.onabort = () => reject(tx.error ?? req.error);
      }),
  );
}

export const idbGet = <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key));
export const idbSet = (key: string, value: unknown) => run<void>('readwrite', (s) => s.put(value, key));
export const idbDelete = (key: string) => run<void>('readwrite', (s) => s.delete(key));

/** The saved tree, or null if there is none. Moves a tree saved by older versions out of localStorage. */
export async function loadTree(): Promise<FamilyTree | null> {
  try {
    const saved = await idbGet<FamilyTree>(TREE_KEY);
    if (saved) return normalizeTree(saved);
  } catch (err) {
    console.warn('Could not read the saved tree from IndexedDB', err);
  }
  let legacy: FamilyTree | null = null;
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (raw) legacy = normalizeTree(JSON.parse(raw));
  } catch (err) {
    console.warn('Could not read the tree saved in localStorage', err);
  }
  if (legacy) {
    try {
      await idbSet(TREE_KEY, legacy);
      localStorage.removeItem(LEGACY_KEY); // only once the copy in IndexedDB is safe
    } catch (err) {
      console.warn('Could not move the tree to IndexedDB; keeping the localStorage copy', err);
    }
  }
  return legacy;
}

export const saveTree = (tree: FamilyTree) => idbSet(TREE_KEY, tree);

/**
 * Ask the browser not to evict our storage. Chrome and Edge decide silently; Firefox may ask the person,
 * so call this after they have started editing rather than on page load.
 */
export async function requestPersistence(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // Not supported: nothing to do.
  }
}
