import { useCallback, useEffect, useReducer } from 'react';
import { normalizeTree } from './model';
import { sampleTree } from './sample';
import type { FamilyTree } from './types';

const STORAGE_KEY = 'kinfold.tree.v1';
const HISTORY_LIMIT = 100;

interface HistoryState {
  tree: FamilyTree;
  past: FamilyTree[];
  future: FamilyTree[];
}

type Action = { type: 'commit'; tree: FamilyTree } | { type: 'undo' } | { type: 'redo' };

function reducer(state: HistoryState, action: Action): HistoryState {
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

function loadInitial(): FamilyTree {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeTree(JSON.parse(raw));
  } catch {
    // fall through to the sample
  }
  return sampleTree();
}

export function useFamilyStore() {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({ tree: loadInitial(), past: [], future: [] }));

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state.tree));
      } catch {
        // Quota exceeded (large photos). The in-memory tree still works; export JSON to keep it.
        console.warn('Could not save to localStorage');
      }
    }, 250);
    return () => clearTimeout(t);
  }, [state.tree]);

  const commit = useCallback((tree: FamilyTree) => dispatch({ type: 'commit', tree }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);

  return {
    tree: state.tree,
    commit,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
