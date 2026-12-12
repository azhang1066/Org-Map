import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDialog, Dialog } from './components/Dialog';
import { Icon } from './components/Icon';
import { Menu } from './components/Menu';
import { PersonForm, type FormMode } from './components/PersonForm';
import { SearchBox } from './components/SearchBox';
import { SidePanel } from './components/SidePanel';
import { TreeCanvas, type TreeCanvasHandle } from './components/TreeCanvas';
import type { QuickRelation } from './components/PersonCard';
import { useFileSave } from './fileSave';
import { buildStandaloneSvg, downloadBlob, downloadText, svgToPngBlob } from './exportImage';
import { exportGedcom, importGedcom } from './gedcom';
import { layoutTree, visibleGenerations, type TreeLayout } from './layout';
import {
  addRelative,
  childrenOf,
  deletePerson,
  emptyTree,
  fullName,
  normalizeTree,
  parentsOf,
  partnersOf,
  setHome,
  upsertPerson,
  type AddOptions,
} from './model';
import { sampleTree } from './sample';
import { useFamilyStore } from './store';
import type { FamilyTree, Person } from './types';

const GEN_OPTIONS = [1, 2, 3, 4, 5, 6, 8, 10];

type Confirm = { kind: 'delete'; id: string } | { kind: 'new' } | { kind: 'sample' } | null;

const today = () => new Date().toISOString().slice(0, 10);

function isTypingTarget(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

export default function App({ initialTree }: { initialTree: FamilyTree }) {
  const { tree, commit, undo, redo, canUndo, canRedo, saveFailed } = useFamilyStore(initialTree);
  const file = useFileSave(tree, (next, name) => replaceTree(next, `Opened ${name}. Changes are saved to it automatically.`));
  const [selectedRaw, setSelected] = useState<string | null>(null);
  const [viewRootRaw, setViewRoot] = useState<string | null>(tree.homeId);
  const [up, setUp] = useState(3);
  const [down, setDown] = useState(3);
  const [layout, setLayout] = useState<TreeLayout | null>(null);
  const [form, setForm] = useState<FormMode | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [toast, setToast] = useState<string | null>(null);
  const canvas = useRef<TreeCanvasHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importKind = useRef<'json' | 'gedcom'>('json');
  const pending = useRef<{ type: 'fit' } | { type: 'center'; id: string; focus?: boolean } | null>({ type: 'fit' });

  // Derived ids stay valid across undo/redo and deletes.
  const selectedId = selectedRaw && tree.people[selectedRaw] ? selectedRaw : null;
  const viewRootId =
    viewRootRaw && tree.people[viewRootRaw] ? viewRootRaw : (tree.homeId ?? Object.keys(tree.people)[0] ?? null);

  // ------------------------------------------------------------------ layout
  useEffect(() => {
    let cancelled = false;
    if (!viewRootId) {
      setLayout(null);
      return;
    }
    layoutTree(tree, viewRootId, up, down)
      .then((l) => {
        if (!cancelled) setLayout(l);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setToast('Layout failed: ' + (err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [tree, viewRootId, up, down]);

  useEffect(() => {
    if (!layout || !pending.current) return;
    const req = pending.current;
    pending.current = null;
    // Wait a frame so newly rendered cards exist before we focus them.
    requestAnimationFrame(() => {
      if (req.type === 'fit') canvas.current?.fit(false);
      else if (layout.boxes[req.id]) {
        canvas.current?.centerOn(req.id);
        if (req.focus) canvas.current?.focusCard(req.id);
      }
    });
  }, [layout]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(t);
  }, [toast]);

  // ------------------------------------------------------------------ actions
  const centerOnPerson = useCallback(
    (id: string, focus = false) => {
      if (layout?.boxes[id]) {
        canvas.current?.centerOn(id);
        if (focus) canvas.current?.focusCard(id);
      } else {
        // Not in the visible window: re-root the view around them.
        pending.current = { type: 'center', id, focus };
        setViewRoot(id);
      }
    },
    [layout],
  );

  const ensureVisibleAfter = (next: FamilyTree, id: string, anchorId?: string) => {
    if (!viewRootId) {
      setViewRoot(id);
      return;
    }
    if (!visibleGenerations(next, viewRootId, up, down).has(id)) setViewRoot(anchorId ?? id);
  };

  // On phones the details panel is a bottom sheet: keep the selected card visible above it.
  const onActivate = useCallback((id: string) => {
    setSelected(id);
    if (window.matchMedia('(max-width: 720px)').matches) {
      requestAnimationFrame(() => canvas.current?.centerOn(id, true, 0.18));
    }
  }, []);

  const onQuickAdd = useCallback((id: string, rel: QuickRelation) => {
    setSelected(id);
    setForm({ kind: 'add', relation: rel, anchorId: id });
  }, []);

  const onFormSubmit = (person: Person, opts: AddOptions): string | null => {
    if (!form) return null;
    try {
      let next: FamilyTree;
      if (form.kind === 'edit') next = upsertPerson(tree, person);
      else if (form.kind === 'first') next = setHome(upsertPerson(emptyTree(), person), person.id);
      else next = addRelative(tree, form.relation, form.anchorId, person, opts);
      commit(next);
      setForm(null);
      setSelected(person.id);
      if (form.kind === 'first') {
        setViewRoot(person.id);
        pending.current = { type: 'fit' };
      } else if (form.kind === 'add') {
        ensureVisibleAfter(next, person.id, form.anchorId);
        pending.current = { type: 'center', id: person.id, focus: true };
        setToast(`Added ${fullName(person)}.`);
      } else {
        pending.current = { type: 'center', id: person.id, focus: true };
      }
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  };

  const doDelete = (id: string) => {
    const name = fullName(tree.people[id]);
    const next = deletePerson(tree, id);
    commit(next);
    setConfirm(null);
    setSelected(null);
    if (viewRootId === id) setViewRoot(next.homeId);
    setToast(`Deleted ${name}. Press Ctrl+Z to undo.`);
  };

  const replaceTree = (next: FamilyTree, message: string) => {
    commit(next);
    setSelected(null);
    setViewRoot(next.homeId);
    pending.current = { type: 'fit' };
    setToast(message);
  };

  const onImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const next = importKind.current === 'json' ? normalizeTree(JSON.parse(text)) : importGedcom(text);
      if (!Object.keys(next.people).length) throw new Error('The file contains no people.');
      replaceTree(next, `Imported ${Object.keys(next.people).length} people from ${file.name}. Ctrl+Z undoes the import.`);
    } catch (err) {
      setToast(`Import failed: ${(err as Error).message}`);
    }
  };

  const onFileAction = async (action: () => Promise<boolean>, done: string) => {
    try {
      if ((await action()) && done) setToast(done);
    } catch (err) {
      setToast(`Could not use the file: ${(err as Error).message}`);
    }
  };

  const exportImage = async (kind: 'svg' | 'png') => {
    const svg = canvas.current?.svg();
    if (!svg || !layout) return;
    try {
      const text = buildStandaloneSvg(svg, layout.bounds);
      if (kind === 'svg') downloadText(text, `family-tree-${today()}.svg`, 'image/svg+xml');
      else downloadBlob(await svgToPngBlob(text, 2), `family-tree-${today()}.png`);
    } catch (err) {
      setToast(`Export failed: ${(err as Error).message}`);
    }
  };

  // ------------------------------------------------------------------ keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !isTypingTarget(e.target)) {
        const k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) {
          e.preventDefault();
          undo();
        } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
          e.preventDefault();
          redo();
        }
        return;
      }
      if (isTypingTarget(e.target)) return;
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape' && selectedId) {
        setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, selectedId]);

  const home = tree.homeId ? tree.people[tree.homeId] : null;
  const count = Object.keys(tree.people).length;
  const visibleCount = layout ? Object.keys(layout.boxes).length : 0;

  const linked = file.status.kind !== 'off';
  const menuItems = useMemo(
    () => [
      ...(file.supported
        ? [
            { label: linked ? 'Save to a different file…' : 'Save to file…', onSelect: () => onFileAction(file.saveAs, 'Saving to the file from now on.') },
            { label: 'Open file…', onSelect: () => onFileAction(file.open, '') },
            ...(linked ? [{ label: 'Stop saving to file', onSelect: () => { void file.unlink(); setToast('Stopped saving to the file. The file is unchanged.'); } }] : []),
          ]
        : []),
      { label: 'Export JSON', onSelect: () => downloadText(JSON.stringify(tree, null, 2), `family-tree-${today()}.json`, 'application/json'), separatorBefore: file.supported },
      { label: 'Import JSON…', onSelect: () => { importKind.current = 'json'; fileInput.current!.accept = '.json,application/json'; fileInput.current!.click(); } },
      { label: 'Export GEDCOM (.ged)', onSelect: () => downloadText(exportGedcom(tree), `family-tree-${today()}.ged`, 'text/vnd.familysearch.gedcom'), separatorBefore: true },
      { label: 'Import GEDCOM…', onSelect: () => { importKind.current = 'gedcom'; fileInput.current!.accept = '.ged,.gedcom,text/plain'; fileInput.current!.click(); } },
      { label: 'Export image (PNG)', onSelect: () => exportImage('png'), separatorBefore: true },
      { label: 'Export image (SVG)', onSelect: () => exportImage('svg') },
      { label: 'Load sample family', onSelect: () => setConfirm({ kind: 'sample' }), separatorBefore: true },
      { label: 'Start new tree…', onSelect: () => setConfirm({ kind: 'new' }), danger: true },
    ],
    [tree, layout, file.supported, file.status.kind],
  );

  const st = file.status;
  const storageNote = saveFailed ? (
    <span className="save-status warn">Couldn't save in this browser. {file.supported ? 'Save to a file' : 'Export JSON'} to keep your changes.</span>
  ) : null;
  const fileNote =
    st.kind === 'saved' || st.kind === 'saving' ? (
      <span className="save-status" title="Every change is saved to this file">Autosaving to <strong>{st.name}</strong></span>
    ) : st.kind === 'reconnect' ? (
      <span className="save-status warn">
        Not saving to <strong>{st.name}</strong> ·{' '}
        <button type="button" className="linkish" onClick={() => void file.reconnect()}>Reconnect</button>
      </span>
    ) : st.kind === 'error' ? (
      <span className="save-status warn">
        Couldn't save to <strong>{st.name}</strong>: {st.message} ·{' '}
        <button type="button" className="linkish" onClick={() => onFileAction(file.saveAs, 'Saving to the file from now on.')}>Choose a file</button>
      </span>
    ) : st.kind === 'off' && file.supported && count > 0 ? (
      <span className="save-status muted">
        Saved in this browser only ·{' '}
        <button type="button" className="linkish" onClick={() => onFileAction(file.saveAs, 'Saving to the file from now on.')}>Save to file</button>
      </span>
    ) : null;

  return (
    <div className={`app${selectedId ? ' has-panel' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <rect width="32" height="32" rx="8" className="brand-bg" />
            <circle cx="16" cy="9" r="4" className="brand-fg" />
            <circle cx="9" cy="23" r="4" className="brand-fg" />
            <circle cx="23" cy="23" r="4" className="brand-fg" />
            <path d="M16 13v4M9 19v-2h14v2" className="brand-stroke" />
          </svg>
          <span className="brand-name">Kinfold</span>
        </div>
        <SearchBox ref={searchRef} tree={tree} onPick={(id) => { setSelected(id); centerOnPerson(id, true); }} />
        <div className="gen-controls" role="group" aria-label="Generations shown">
          <label title="Generations above the focus person">
            <Icon name="chevronUp" size={15} />
            <span className="visually-hidden">Generations up</span>
            <select value={up} onChange={(e) => setUp(Number(e.target.value))}>
              {GEN_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label title="Generations below the focus person">
            <Icon name="chevronDown" size={15} />
            <span className="visually-hidden">Generations down</span>
            <select value={down} onChange={(e) => setDown(Number(e.target.value))}>
              {GEN_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        <div className="history" role="group" aria-label="History">
          <button type="button" className="icon-btn" onClick={undo} disabled={!canUndo} aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)">
            <Icon name="undo" />
          </button>
          <button type="button" className="icon-btn" onClick={redo} disabled={!canRedo} aria-label="Redo (Ctrl+Y)" title="Redo (Ctrl+Y)">
            <Icon name="redo" />
          </button>
        </div>
        <Menu label="File" icon={<Icon name="file" size={16} />} items={menuItems} />
      </header>

      <div className="subbar">
        {viewRootId && tree.homeId && viewRootId !== tree.homeId ? (
          <span>
            Viewing around <strong>{fullName(tree.people[viewRootId])}</strong> ·{' '}
            <button type="button" className="linkish" onClick={() => { setViewRoot(tree.homeId); pending.current = { type: 'center', id: tree.homeId! }; }}>
              back to {home ? fullName(home) : 'home'}
            </button>
          </span>
        ) : (
          <span>{home ? <>Home: <strong>{fullName(home)}</strong></> : 'No home person'}</span>
        )}
        <span className="subbar-right">
          {storageNote ?? fileNote}
          <span className="muted">
            {visibleCount} of {count} {count === 1 ? 'person' : 'people'} shown
          </span>
        </span>
      </div>

      <main className="workspace">
        {count === 0 ? (
          <div className="empty-state">
            <h2>Your tree is empty</h2>
            <p>Start with yourself or anyone you know well, then add parents, partners and children from their card.</p>
            <button type="button" className="btn btn-primary" onClick={() => setForm({ kind: 'first' })}>
              Add the first person
            </button>
          </div>
        ) : (
          <TreeCanvas
            ref={canvas}
            tree={tree}
            layout={layout}
            selectedId={selectedId}
            homeId={tree.homeId}
            onActivate={onActivate}
            onQuickAdd={onQuickAdd}
            onCenterHome={() => tree.homeId && centerOnPerson(tree.homeId)}
          />
        )}
        {selectedId && viewRootId && (
          <SidePanel
            key={selectedId}
            tree={tree}
            personId={selectedId}
            viewRootId={viewRootId}
            onClose={() => {
              const id = selectedId;
              setSelected(null);
              requestAnimationFrame(() => canvas.current?.focusCard(id));
            }}
            onEdit={(id) => setForm({ kind: 'edit', personId: id })}
            onSetHome={(id) => {
              commit(setHome(tree, id));
              setToast(`${fullName(tree.people[id])} is now the home person.`);
            }}
            onReroot={(id) => {
              pending.current = { type: 'center', id };
              setViewRoot(id);
            }}
            onDelete={(id) => setConfirm({ kind: 'delete', id })}
            onSelect={(id) => {
              setSelected(id);
              centerOnPerson(id);
            }}
            onCommit={commit}
          />
        )}
      </main>

      <Dialog open={form !== null} title="Person details" onClose={() => setForm(null)}>
        {form && <PersonForm key={JSON.stringify(form)} tree={tree} mode={form} onSubmit={onFormSubmit} onCancel={() => setForm(null)} />}
      </Dialog>

      <ConfirmDialog
        open={confirm?.kind === 'delete'}
        title="Delete this person?"
        message={
          confirm?.kind === 'delete' && tree.people[confirm.id] ? (
            <p>
              <strong>{fullName(tree.people[confirm.id])}</strong> will be removed, along with their links to{' '}
              {parentsOf(tree, confirm.id).length} parent(s), {partnersOf(tree, confirm.id).length} partner(s) and{' '}
              {childrenOf(tree, confirm.id).length} child(ren). The relatives themselves stay. You can undo with Ctrl+Z.
            </p>
          ) : null
        }
        confirmLabel="Delete"
        danger
        onConfirm={() => confirm?.kind === 'delete' && doDelete(confirm.id)}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm?.kind === 'new'}
        title="Start a new tree?"
        message={
          <p>
            This clears the current tree ({count} people).{' '}
            {linked ? 'Kinfold stops saving to the file, so it keeps the current tree.' : 'Export it first if you want a copy.'} You can also undo with Ctrl+Z.
          </p>
        }
        confirmLabel="Start new tree"
        danger
        onConfirm={() => {
          if (linked) void file.unlink();
          setConfirm(null);
          setSelected(null);
          setForm({ kind: 'first' });
        }}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm?.kind === 'sample'}
        title="Load the sample family?"
        message={
          <p>
            This replaces the current tree with the fictional Whitcombe–Kowalczyk family.{' '}
            {linked && 'Kinfold stops saving to the file, so it keeps the current tree. '}You can undo with Ctrl+Z.
          </p>
        }
        confirmLabel="Load sample"
        onConfirm={() => {
          if (linked) void file.unlink();
          setConfirm(null);
          replaceTree(sampleTree(), 'Loaded the sample family.');
        }}
        onCancel={() => setConfirm(null)}
      />

      <Dialog open={st.kind === 'conflict'} title="The file changed" onClose={() => { void file.unlink(); setToast('Stopped saving to the file. The file is unchanged.'); }} className="dialog-sm">
        <div className="dialog-body">
          <h2>The file changed</h2>
          <div className="confirm-message">
            <p>
              <strong>{st.kind === 'conflict' ? st.name : ''}</strong> was changed outside Kinfold since it was last saved here, perhaps
              on another device. Which version do you want to keep?
            </p>
          </div>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => void file.resolveConflict('mine')}>
              Keep this browser's tree
            </button>
            <button type="button" className="btn btn-primary" autoFocus onClick={() => void file.resolveConflict('file')}>
              Load the file
            </button>
          </div>
        </div>
      </Dialog>

      <input
        ref={fileInput}
        type="file"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onImportFile(f);
        }}
      />
      <div className="toast-region" aria-live="polite" role="status">
        {toast && <div className="toast">{toast}</div>}
      </div>
    </div>
  );
}
