import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { requestPersistence, saveTree } from './persist';
import type { FamilyTree } from './types';

export const HISTORY_LIMIT = 100;

export interface HistoryState {
  tree: FamilyTree;
  past: FamilyTree[];
  future: FamilyTree[];
}

export type Action = { type: 'commit'; tree: FamilyTree } | { type: 'undo' } | { type: 'redo' };

export function reducer(state: HistoryState, action: Action): HistoryState {
  switch (action.type) {
    case 'commit':
      if (action.tree === state.tree) return state;
      return { tree: action.tree, past: [...state.past, state.tree].slice(-HISTORY_LIMIT), future: [] };
    case 'undo': {
      if (!state.past.length) return state;
      const prev = state.past[state.past.length - 1];
      return { tree: prev, past: state.past.slice(0, -1), future: [state.tree, ...state.future] };
    }
    case 'redo': {
      if (!state.future.length) return state;
      const [next, ...rest] = state.future;
      return { tree: next, past: [...state.past, state.tree], future: rest };
    }
  }
}

/** The tree with undo/redo, saved to IndexedDB (debounced) on every change. `initial` comes from `loadTree()`. */
export function useFamilyStore(initial: FamilyTree) {
  const [state, dispatch] = useReducer(reducer, initial, (tree) => ({ tree, past: [], future: [] }));
  const [saveFailed, setSaveFailed] = useState(false);
  const askedPersist = useRef(false);

  useEffect(() => {
    if (state.tree === initial) return; // nothing new to save yet
    const t = setTimeout(() => {
      saveTree(state.tree).then(
        () => setSaveFailed(false),
        (err) => {
          // Quota exceeded or storage blocked. The in-memory tree still works; a file or JSON export keeps it.
          console.warn('Could not save to IndexedDB', err);
          setSaveFailed(true);
        },
      );
    }, 250);
    return () => clearTimeout(t);
  }, [state.tree, initial]);

  const commit = useCallback((tree: FamilyTree) => {
    dispatch({ type: 'commit', tree });
    if (!askedPersist.current) {
      askedPersist.current = true;
      void requestPersistence();
    }
  }, []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);

  return {
    tree: state.tree,
    commit,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    /** The last save to browser storage failed. */
    saveFailed,
  };
}
