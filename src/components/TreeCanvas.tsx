import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Box, TreeLayout } from '../layout';
import { MAX_PARENTS, childrenOf, parentsOf } from '../model';
import type { FamilyTree } from '../types';
import { Icon } from './Icon';
import { PersonCard, type QuickRelation } from './PersonCard';

interface Transform {
  x: number;
  y: number;
  k: number;
}

export interface TreeCanvasHandle {
  fit: (animate?: boolean) => void;
  centerOn: (id: string, animate?: boolean, yFrac?: number) => void;
  focusCard: (id: string) => void;
  svg: () => SVGSVGElement | null;
}

interface Props {
  tree: FamilyTree;
  layout: TreeLayout | null;
  selectedId: string | null;
  homeId: string | null;
  onActivate: (id: string) => void;
  onQuickAdd: (id: string, rel: QuickRelation) => void;
  onCenterHome: () => void;
}

const MIN_K = 0.15;
const MAX_K = 2.5;
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));

export const TreeCanvas = forwardRef<TreeCanvasHandle, Props>(function TreeCanvas(
  { tree, layout, selectedId, homeId, onActivate, onQuickAdd, onCenterHome },
  ref,
) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [t, setT] = useState<Transform>({ x: 0, y: 0, k: 1 });
  const tRef = useRef(t);
  tRef.current = t;
  const anim = useRef<number | null>(null);
  const cardEls = useRef(new Map<string, SVGGElement>());
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const registerRef = useCallback((id: string, el: SVGGElement | null) => {
    if (el) cardEls.current.set(id, el);
    else cardEls.current.delete(id);
  }, []);

  // ------------------------------------------------------------ transform helpers
  const animateTo = useCallback((target: Transform, animate = true) => {
    if (anim.current) cancelAnimationFrame(anim.current);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!animate || reduce) {
      setT(target);
      return;
    }
    const from = tRef.current;
    const start = performance.now();
    const dur = 380;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      setT({ x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, k: from.k + (target.k - from.k) * e });
      anim.current = p < 1 ? requestAnimationFrame(step) : null;
    };
    anim.current = requestAnimationFrame(step);
  }, []);

  const size = () => {
    const r = svgRef.current?.getBoundingClientRect();
    return { w: r?.width ?? 800, h: r?.height ?? 600 };
  };

  const fit = useCallback(
    (animate = true) => {
      const l = layoutRef.current;
      if (!l || !Object.keys(l.boxes).length) return;
      const { w, h } = size();
      const pad = 48;
      const b = l.bounds;
      const k = clampK(Math.min((w - pad * 2) / Math.max(b.width, 1), (h - pad * 2) / Math.max(b.height, 1), 1.1));
      animateTo({ k, x: w / 2 - (b.x + b.width / 2) * k, y: h / 2 - (b.y + b.height / 2) * k }, animate);
    },
    [animateTo],
  );

  const centerOn = useCallback(
    (id: string, animate = true, yFrac = 0.5) => {
      const box = layoutRef.current?.boxes[id];
      if (!box) return;
      const { w, h } = size();
      const k = Math.max(tRef.current.k, 0.7);
      animateTo({ k, x: w / 2 - (box.x + box.w / 2) * k, y: h * yFrac - (box.y + box.h / 2) * k }, animate);
    },
    [animateTo],
  );

  const ensureVisible = useCallback(
    (box: Box) => {
      const { w, h } = size();
      const { x, y, k } = tRef.current;
      const sx = box.x * k + x;
      const sy = box.y * k + y;
      const m = 40;
      if (sx < m || sy < m || sx + box.w * k > w - m || sy + box.h * k > h - m) {
        animateTo({ k, x: w / 2 - (box.x + box.w / 2) * k, y: h / 2 - (box.y + box.h / 2) * k });
      }
    },
    [animateTo],
  );

  const focusCard = useCallback(
    (id: string) => {
      const el = cardEls.current.get(id);
      const box = layoutRef.current?.boxes[id];
      if (el) el.focus({ preventScroll: true });
      if (box) ensureVisible(box);
    },
    [ensureVisible],
  );

  useImperativeHandle(ref, () => ({ fit, centerOn, focusCard, svg: () => svgRef.current }), [fit, centerOn, focusCard]);

  const zoomAt = useCallback((factor: number, px: number, py: number) => {
    if (anim.current) cancelAnimationFrame(anim.current);
    setT((cur) => {
      const k = clampK(cur.k * factor);
      const f = k / cur.k;
      return { k, x: px - (px - cur.x) * f, y: py - (py - cur.y) * f };
    });
  }, []);

  const zoomCenter = (factor: number) => {
    const { w, h } = size();
    zoomAt(factor, w / 2, h / 2);
  };

  // ------------------------------------------------------------ wheel (non-passive)
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const factor = Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015));
      zoomAt(factor, e.clientX - r.left, e.clientY - r.top);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // ------------------------------------------------------------ pan + pinch
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; startX: number; startY: number; pinchDist?: number; captured: boolean }>({
    moved: false,
    startX: 0,
    startY: 0,
    captured: false,
  });
  const suppressClick = useRef(false);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as Element).closest('.quick')) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    suppressClick.current = false;
    if (pointers.current.size === 1) {
      gesture.current = { moved: false, startX: e.clientX, startY: e.clientY, captured: false };
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      gesture.current.moved = true;
      svgRef.current?.setPointerCapture(e.pointerId);
    }
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const g = gesture.current;
    const cur = { x: e.clientX, y: e.clientY };
    if (pointers.current.size === 1) {
      if (!g.moved && Math.hypot(cur.x - g.startX, cur.y - g.startY) > 4) {
        g.moved = true;
        if (!g.captured) {
          svgRef.current?.setPointerCapture(e.pointerId);
          g.captured = true;
        }
      }
      if (g.moved) {
        if (anim.current) cancelAnimationFrame(anim.current);
        setT((tt) => ({ ...tt, x: tt.x + cur.x - prev.x, y: tt.y + cur.y - prev.y }));
      }
      pointers.current.set(e.pointerId, cur);
    } else if (pointers.current.size === 2) {
      pointers.current.set(e.pointerId, cur);
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const r = svgRef.current!.getBoundingClientRect();
      const mx = (a.x + b.x) / 2 - r.left;
      const my = (a.y + b.y) / 2 - r.top;
      if (g.pinchDist) zoomAt(dist / g.pinchDist, mx, my);
      // pan by half the movement of this pointer (the midpoint moves half as far)
      setT((tt) => ({ ...tt, x: tt.x + (cur.x - prev.x) / 2, y: tt.y + (cur.y - prev.y) / 2 }));
      g.pinchDist = dist;
    }
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (gesture.current.moved) suppressClick.current = true;
    if (pointers.current.size < 2) gesture.current.pinchDist = undefined;
  };

  const activate = useCallback(
    (id: string) => {
      if (suppressClick.current) {
        suppressClick.current = false;
        return;
      }
      onActivate(id);
    },
    [onActivate],
  );

  // ------------------------------------------------------------ keyboard navigation
  const onCardKey = useCallback(
    (id: string, e: React.KeyboardEvent<SVGGElement>) => {
      const l = layoutRef.current;
      if (!l) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onActivate(id);
        return;
      }
      const me = l.boxes[id];
      const visible = (ids: string[]) => ids.filter((x) => l.boxes[x]);
      const closestX = (cands: Box[]) =>
        cands.sort((a, b) => Math.abs(a.x - me.x) - Math.abs(b.x - me.x))[0]?.id;
      let target: string | undefined;
      const all = Object.values(l.boxes);
      switch (e.key) {
        case 'ArrowUp':
          target = visible(parentsOf(tree, id))[0] ?? closestX(all.filter((b) => b.gen === me.gen - 1));
          break;
        case 'ArrowDown':
          target = visible(childrenOf(tree, id))[0] ?? closestX(all.filter((b) => b.gen === me.gen + 1));
          break;
        case 'ArrowLeft':
          target = all.filter((b) => b.gen === me.gen && b.x < me.x).sort((a, b) => b.x - a.x)[0]?.id;
          break;
        case 'ArrowRight':
          target = all.filter((b) => b.gen === me.gen && b.x > me.x).sort((a, b) => a.x - b.x)[0]?.id;
          break;
        default:
          return;
      }
      e.preventDefault();
      if (target) focusCard(target);
    },
    [tree, onActivate, focusCard],
  );

  // ------------------------------------------------------------ render
  const people = layout ? Object.values(layout.boxes) : [];
  // Draw the selected card last so its quick-add buttons sit above neighbours.
  people.sort((a, b) => (a.id === selectedId ? 1 : 0) - (b.id === selectedId ? 1 : 0));

  return (
    <div className="canvas-wrap">
      <svg
        ref={svgRef}
        className="tree-svg"
        role="group"
        aria-label="Family tree. Use Tab to reach a person, arrow keys to move between relatives, Enter to open details."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <defs>
          <pattern id="dots" width={24} height={24} patternUnits="userSpaceOnUse" patternTransform={`translate(${t.x},${t.y}) scale(${t.k})`}>
            <circle cx={2} cy={2} r={1.1} className="grid-dot" />
          </pattern>
        </defs>
        <rect className="grid-bg" data-export="skip" width="100%" height="100%" fill="url(#dots)" />
        <g data-viewport transform={`translate(${t.x},${t.y}) scale(${t.k})`}>
          <g className="families">
            {layout?.families.map((f) => (
              <path
                key={f.id}
                className={`family-line${selectedId && (f.parentIds.includes(selectedId) || f.childIds.includes(selectedId)) ? ' is-active' : ''}`}
                d={f.d}
              />
            ))}
          </g>
          <g className="partners">
            {layout?.partners.map((p) => (
              <g key={p.id} className={`partner-line t-${p.type}`}>
                <path d={p.d} />
                {p.type === 'married' && <circle className="marker" cx={p.mid.x} cy={p.mid.y} r={4} />}
                {p.type === 'partner' && <circle className="marker hollow" cx={p.mid.x} cy={p.mid.y} r={4} />}
                {p.type === 'divorced' && (
                  <path
                    className="marker-slash"
                    d={`M${p.mid.x - 5},${p.mid.y + 7} L${p.mid.x - 1},${p.mid.y - 7} M${p.mid.x + 1},${p.mid.y + 7} L${p.mid.x + 5},${p.mid.y - 7}`}
                  />
                )}
              </g>
            ))}
          </g>
          <g className="cards">
            {people.map((box) => {
              const person = tree.people[box.id];
              if (!person) return null;
              return (
                <PersonCard
                  key={box.id}
                  person={person}
                  box={box}
                  selected={box.id === selectedId}
                  home={box.id === homeId}
                  canAddParent={parentsOf(tree, box.id).length < MAX_PARENTS}
                  canAddSibling={parentsOf(tree, box.id).length > 0}
                  registerRef={registerRef}
                  onActivate={activate}
                  onKeyDown={onCardKey}
                  onQuickAdd={onQuickAdd}
                />
              );
            })}
          </g>
        </g>
      </svg>
      {!layout && <div className="canvas-status">Laying out…</div>}
      <div className="zoom-controls" role="toolbar" aria-label="View controls">
        <button type="button" className="icon-btn" onClick={() => zoomCenter(1.25)} aria-label="Zoom in" title="Zoom in">
          <Icon name="plus" />
        </button>
        <button type="button" className="icon-btn" onClick={() => zoomCenter(0.8)} aria-label="Zoom out" title="Zoom out">
          <Icon name="minus" />
        </button>
        <button type="button" className="icon-btn" onClick={() => fit()} aria-label="Zoom to fit" title="Zoom to fit">
          <Icon name="fit" />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => (selectedId ? centerOn(selectedId) : onCenterHome())}
          aria-label="Center on selected person"
          title="Center on selected person"
        >
          <Icon name="target" />
        </button>
        <button type="button" className="icon-btn" onClick={onCenterHome} aria-label="Center on home person" title="Center on home person">
          <Icon name="home" />
        </button>
      </div>
    </div>
  );
});
