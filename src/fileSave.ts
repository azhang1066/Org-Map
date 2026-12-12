import { useCallback, useEffect, useRef, useState } from 'react';
import { normalizeTree } from './model';
import { idbDelete, idbGet, idbSet } from './persist';
import type { FamilyTree } from './types';

/**
 * Autosave to a JSON file the person picks, with the File System Access API (Chrome and Edge only).
 * The file outlives browser storage, so clearing site data or moving to another device loses nothing:
 * "Open file…" brings the tree back. The handle is kept in IndexedDB; after a restart the browser
 * asks again for write access, which needs a click ("Reconnect").
 */

type Access = { mode: 'readwrite' };
interface FileHandle extends FileSystemFileHandle {
  queryPermission(d: Access): Promise<PermissionState>;
  requestPermission(d: Access): Promise<PermissionState>;
}
type PickerTypes = { types: { description: string; accept: Record<string, string[]> }[]; excludeAcceptAllOption?: boolean };
interface Pickers {
  showSaveFilePicker(o: PickerTypes & { suggestedName?: string }): Promise<FileHandle>;
  showOpenFilePicker(o: PickerTypes & { multiple?: false }): Promise<FileHandle[]>;
}

const pickers = () => window as unknown as Partial<Pickers>;
const JSON_TYPES: PickerTypes = { types: [{ description: 'Kinfold family tree', accept: { 'application/json': ['.json'] } }] };
const FILE_KEY = 'file';
const SAVE_DELAY = 400;

interface Linked {
  handle: FileHandle;
  /** `lastModified` of the file right after Kinfold last wrote or read it; anything else means it changed outside. */
  syncedAt: number;
}

export type FileStatus =
  | { kind: 'off' }
  | { kind: 'reconnect'; name: string }
  | { kind: 'saving'; name: string }
  | { kind: 'saved'; name: string }
  | { kind: 'conflict'; name: string }
  | { kind: 'error'; name: string; message: string };

export const fileSaveSupported = () => typeof pickers().showSaveFilePicker === 'function';

const serialize = (tree: FamilyTree) => JSON.stringify(tree, null, 2);
const isAbort = (err: unknown) => (err as DOMException)?.name === 'AbortError';

async function readTree(handle: FileHandle): Promise<{ tree: FamilyTree; lastModified: number }> {
  const file = await handle.getFile();
  const tree = normalizeTree(JSON.parse(await file.text()));
  return { tree, lastModified: file.lastModified };
}

/**
 * @param tree the current tree; changes are written to the linked file.
 * @param onLoad called with a tree read from the file (Open file…, or keeping the file's version in a conflict).
 */
export function useFileSave(tree: FamilyTree, onLoad: (tree: FamilyTree, fileName: string) => void) {
  const [status, setStatus] = useState<FileStatus>({ kind: 'off' });
  const linked = useRef<Linked | null>(null);
  const treeRef = useRef(tree);
  treeRef.current = tree;
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;
  /** Writes run one at a time, in order. */
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** The tree last written to (or read from) the file, so unchanged trees aren't written again. */
  const written = useRef<FamilyTree | null>(null);

  const link = async (l: Linked | null) => {
    linked.current = l;
    try {
      if (l) await idbSet(FILE_KEY, l);
      else await idbDelete(FILE_KEY);
    } catch (err) {
      console.warn('Could not remember the linked file', err);
    }
  };

  const fail = (name: string, err: unknown) => {
    const e = err as DOMException;
    if (e?.name === 'NotAllowedError') setStatus({ kind: 'reconnect', name });
    else if (e?.name === 'NotFoundError') setStatus({ kind: 'error', name, message: 'The file was moved or deleted.' });
    else setStatus({ kind: 'error', name, message: e?.message || String(err) });
  };

  /** Write the tree to the linked file. Unless `force`, stop if the file changed outside Kinfold. */
  const write = useCallback((next: FamilyTree, force = false) => {
    queue.current = queue.current.then(async () => {
      const l = linked.current;
      if (!l) return;
      const name = l.handle.name;
      try {
        if (!force && (await l.handle.getFile()).lastModified !== l.syncedAt) {
          setStatus({ kind: 'conflict', name });
          return;
        }
        setStatus({ kind: 'saving', name });
        const w = await l.handle.createWritable();
        await w.write(serialize(next));
        await w.close();
        written.current = next;
        await link({ handle: l.handle, syncedAt: (await l.handle.getFile()).lastModified });
        setStatus({ kind: 'saved', name });
      } catch (err) {
        fail(name, err);
      }
    });
    return queue.current;
  }, []);

  /** With write access granted: pick up where we left off, unless the file changed meanwhile. */
  const resume = useCallback(
    async (l: Linked) => {
      const name = l.handle.name;
      try {
        const file = await l.handle.getFile();
        if (file.lastModified !== l.syncedAt) {
          let same = false;
          try {
            same = serialize(normalizeTree(JSON.parse(await file.text()))) === serialize(treeRef.current);
          } catch {
            // Not a readable tree: let the person decide.
          }
          if (!same) {
            setStatus({ kind: 'conflict', name });
            return;
          }
          await link({ handle: l.handle, syncedAt: file.lastModified });
        }
        await write(treeRef.current);
      } catch (err) {
        fail(name, err);
      }
    },
    [write],
  );

  // On start-up: find the file linked last time. Write access usually has to be granted again.
  useEffect(() => {
    if (!fileSaveSupported()) return;
    let cancelled = false;
    (async () => {
      try {
        const l = await idbGet<Linked>(FILE_KEY);
        if (!l || cancelled) return;
        linked.current = l;
        if ((await l.handle.queryPermission({ mode: 'readwrite' })) === 'granted') await resume(l);
        else if (!cancelled) setStatus({ kind: 'reconnect', name: l.handle.name });
      } catch (err) {
        console.warn('Could not restore the linked file', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [resume]);

  // Autosave: write each change to the file shortly after it happens.
  const active = status.kind === 'saved' || status.kind === 'saving';
  useEffect(() => {
    if (!active || tree === written.current) return;
    const t = setTimeout(() => void write(tree), SAVE_DELAY);
    return () => clearTimeout(t);
  }, [tree, active, write]);

  /** Choose a new file and save the tree there from now on. Returns false if the person cancelled. */
  const saveAs = async (): Promise<boolean> => {
    try {
      const handle = await pickers().showSaveFilePicker!({ ...JSON_TYPES, suggestedName: 'family-tree.json' });
      await link({ handle, syncedAt: 0 });
      await write(treeRef.current, true);
      return true;
    } catch (err) {
      if (isAbort(err)) return false;
      throw err;
    }
  };

  /** Choose an existing file, load its tree and save to it from now on. Returns false if cancelled. */
  const open = async (): Promise<boolean> => {
    let handle: FileHandle;
    try {
      [handle] = await pickers().showOpenFilePicker!(JSON_TYPES);
    } catch (err) {
      if (isAbort(err)) return false;
      throw err;
    }
    const { tree: loaded, lastModified } = await readTree(handle);
    if (!Object.keys(loaded.people).length) throw new Error('The file contains no people.');
    // Reading is allowed by the picker; ask for write access now, while we still have the click.
    const access = await handle.requestPermission({ mode: 'readwrite' });
    await link({ handle, syncedAt: lastModified });
    written.current = loaded;
    onLoadRef.current(loaded, handle.name);
    setStatus(access === 'granted' ? { kind: 'saved', name: handle.name } : { kind: 'reconnect', name: handle.name });
    return true;
  };

  /** Ask again for write access to the linked file (must run from a click). */
  const reconnect = async () => {
    const l = linked.current;
    if (!l) return;
    try {
      if ((await l.handle.requestPermission({ mode: 'readwrite' })) === 'granted') await resume(l);
    } catch (err) {
      fail(l.handle.name, err);
    }
  };

  /** The file changed outside Kinfold: load it (`'file'`) or overwrite it with this tree (`'mine'`). */
  const resolveConflict = async (keep: 'file' | 'mine') => {
    const l = linked.current;
    if (!l) return;
    if (keep === 'mine') {
      await write(treeRef.current, true);
      return;
    }
    try {
      const { tree: loaded, lastModified } = await readTree(l.handle);
      await link({ handle: l.handle, syncedAt: lastModified });
      written.current = loaded;
      onLoadRef.current(loaded, l.handle.name);
      setStatus({ kind: 'saved', name: l.handle.name });
    } catch (err) {
      fail(l.handle.name, err);
    }
  };

  /** Stop saving to the file. The file itself is left as it is. */
  const unlink = async () => {
    await queue.current;
    await link(null);
    written.current = null;
    setStatus({ kind: 'off' });
  };

  return { supported: fileSaveSupported(), status, saveAs, open, reconnect, resolveConflict, unlink };
}
