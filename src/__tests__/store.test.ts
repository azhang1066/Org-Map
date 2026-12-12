import { describe, expect, it } from 'vitest';
import { blankPerson, emptyTree, upsertPerson } from '../model';
import { HISTORY_LIMIT, reducer, type HistoryState } from '../store';
import type { FamilyTree } from '../types';

const start = (tree: FamilyTree = emptyTree()): HistoryState => ({ tree, past: [], future: [] });

/** A distinct tree per step, so each commit is a real change. */
const step = (n: number): FamilyTree => upsertPerson(emptyTree(), blankPerson({ id: `p${n}`, firstName: `P${n}` }));

describe('store reducer', () => {
  it('commit makes the new tree current and records the old one', () => {
    const s0 = start(step(0));
    const s1 = reducer(s0, { type: 'commit', tree: step(1) });
    expect(s1.tree.people.p1).toBeDefined();
    expect(s1.past).toEqual([s0.tree]);
    expect(s1.future).toEqual([]);
  });

  it('ignores a commit of the same tree object', () => {
    const s0 = start(step(0));
    expect(reducer(s0, { type: 'commit', tree: s0.tree })).toBe(s0);
  });

  it('undo and redo walk the history in both directions', () => {
    const t0 = step(0);
    const t1 = step(1);
    const t2 = step(2);
    let s = start(t0);
    s = reducer(s, { type: 'commit', tree: t1 });
    s = reducer(s, { type: 'commit', tree: t2 });

    s = reducer(s, { type: 'undo' });
    expect(s.tree).toBe(t1);
    s = reducer(s, { type: 'undo' });
    expect(s.tree).toBe(t0);
    expect(s.past).toEqual([]);
    expect(s.future).toEqual([t1, t2]);

    s = reducer(s, { type: 'redo' });
    expect(s.tree).toBe(t1);
    s = reducer(s, { type: 'redo' });
    expect(s.tree).toBe(t2);
    expect(s.future).toEqual([]);
    expect(s.past).toEqual([t0, t1]);
  });

  it('undo and redo with nothing to do return the same state', () => {
    const s0 = start(step(0));
    expect(reducer(s0, { type: 'undo' })).toBe(s0);
    expect(reducer(s0, { type: 'redo' })).toBe(s0);
  });

  it('a commit after undo drops the redo branch', () => {
    let s = start(step(0));
    s = reducer(s, { type: 'commit', tree: step(1) });
    s = reducer(s, { type: 'undo' });
    expect(s.future).toHaveLength(1);
    const t9 = step(9);
    s = reducer(s, { type: 'commit', tree: t9 });
    expect(s.tree).toBe(t9);
    expect(s.future).toEqual([]);
    expect(reducer(s, { type: 'redo' })).toBe(s);
  });

  it(`keeps at most ${HISTORY_LIMIT} undo steps, dropping the oldest`, () => {
    const trees = Array.from({ length: HISTORY_LIMIT + 6 }, (_, i) => step(i));
    let s = start(trees[0]);
    for (const t of trees.slice(1)) s = reducer(s, { type: 'commit', tree: t });
    expect(s.past).toHaveLength(HISTORY_LIMIT);
    expect(s.past[0]).toBe(trees[5]);

    for (let i = 0; i < HISTORY_LIMIT + 10; i++) s = reducer(s, { type: 'undo' });
    expect(s.tree).toBe(trees[5]);
    expect(s.future).toHaveLength(HISTORY_LIMIT);
  });
});
