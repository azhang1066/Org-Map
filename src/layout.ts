/**
 * Pure layout logic for the family tree.
 *
 * Pipeline:
 *   1. visibleGenerations(): pick the people within N generations of the view root and
 *      assign each a generation number (0 = root, negative = ancestors).
 *   2. buildUnits(): group partners of the same generation into "units" that sit side by
 *      side (e.g. [ex-husband, Susan, husband]).
 *   3. buildFamilies(): group visible children by their visible parents.
 *   4. layoutTree(): hand units + family edges to ELK's layered algorithm (generations are
 *      pinned to rows; ELK orders units within rows and picks x positions), then
 *   5. buildConnectors(): turn boxes into SVG paths for partner lines and child buses.
 *
 * Everything except layoutTree() is synchronous; layoutTree() is async only because ELK is.
 */
import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkExtendedEdge, ElkNode, ElkPort } from 'elkjs/lib/elk-api';
import { childrenOf, parentsOf, partnerLinksOf, sortByBirth } from './model';
import type { FamilyTree, PartnerType } from './types';

export interface LayoutConfig {
  cardW: number;
  cardH: number;
  /** Horizontal gap between partners in the same unit. */
  partnerGap: number;
  /** Minimum horizontal gap between neighbouring units. */
  unitGap: number;
  /** Vertical gap between generation rows. */
  rowGap: number;
}

export const DEFAULT_CONFIG: LayoutConfig = {
  cardW: 184,
  cardH: 72,
  partnerGap: 44,
  unitGap: 36,
  rowGap: 104,
};

export interface Unit {
  id: string;
  gen: number;
  members: string[];
}

export interface Family {
  id: string;
  /** 1 or 2 visible parents, all in the same unit. */
  parentIds: string[];
  unitId: string;
  childIds: string[];
}

export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  gen: number;
  unitId: string;
}

export interface PartnerConnector {
  id: string;
  a: string;
  b: string;
  type: PartnerType;
  adjacent: boolean;
  d: string;
  /** Midpoint, for drawing a small marker on the line. */
  mid: { x: number; y: number };
}

export interface FamilyConnector {
  id: string;
  parentIds: string[];
  childIds: string[];
  junction: { x: number; y: number };
  busY: number;
  d: string;
}

export interface TreeLayout {
  boxes: Record<string, Box>;
  units: Unit[];
  partners: PartnerConnector[];
  families: FamilyConnector[];
  bounds: { x: number; y: number; width: number; height: number };
  minGen: number;
  maxGen: number;
}

// ------------------------------------------------------------------ 1. visibility

/**
 * Breadth-first walk from the root over parent (gen - 1), child (gen + 1) and partner
 * (same gen) links, staying inside [-up, +down]. Collateral relatives (siblings, aunts,
 * cousins, in-laws) are included as long as their generation is inside the window.
 */
export function visibleGenerations(tree: FamilyTree, rootId: string, up: number, down: number): Map<string, number> {
  const gens = new Map<string, number>();
  if (!tree.people[rootId]) return gens;
  gens.set(rootId, 0);
  const queue = [rootId];
  while (queue.length) {
    const id = queue.shift()!;
    const g = gens.get(id)!;
    const visit = (next: string, ng: number) => {
      if (gens.has(next) || ng < -up || ng > down) return;
      gens.set(next, ng);
      queue.push(next);
    };
    for (const p of partnerLinksOf(tree, id)) visit(p.a === id ? p.b : p.a, g);
    for (const p of parentsOf(tree, id)) visit(p, g - 1);
    for (const c of childrenOf(tree, id)) visit(c, g + 1);
  }
  return gens;
}

// ------------------------------------------------------------------ 2. units

/** Order partners within a connected partner group so that partner lines are short. */
export function orderUnitMembers(tree: FamilyTree, members: string[]): string[] {
  if (members.length === 1) return members;
  const set = new Set(members);
  const adj = new Map<string, string[]>();
  for (const m of members) {
    adj.set(
      m,
      partnerLinksOf(tree, m)
        .map((l) => (l.a === m ? l.b : l.a))
        .filter((x) => set.has(x)),
    );
  }
  if (members.length === 2) {
    const [a, b] = members;
    const ga = tree.people[a].gender;
    const gb = tree.people[b].gender;
    // Conventional, not required: male on the left when the couple is mixed.
    if (gb === 'male' && ga !== 'male') return [b, a];
    if (ga === 'female' && gb !== 'female') return [b, a];
    return [a, b];
  }
  const isPath = [...adj.values()].every((n) => n.length <= 2);
  const ends = members.filter((m) => adj.get(m)!.length === 1);
  if (isPath && ends.length === 2) {
    // Walk the chain starting from the end whose relationship began earliest.
    const startOf = (end: string) => {
      const l = partnerLinksOf(tree, end).find((x) => set.has(x.a === end ? x.b : x.a));
      return l?.startDate ?? '9999';
    };
    const start = startOf(ends[0]) <= startOf(ends[1]) ? ends[0] : ends[1];
    const out = [start];
    const seen = new Set(out);
    let cur = start;
    for (;;) {
      const next = adj.get(cur)!.find((n) => !seen.has(n));
      if (!next) break;
      out.push(next);
      seen.add(next);
      cur = next;
    }
    return out;
  }
  // Star or more complex: earliest partner of the hub on the left, everyone else on the right.
  const hub = [...members].sort((x, y) => adj.get(y)!.length - adj.get(x)!.length)[0];
  const hubPartners = adj.get(hub)!; // already sorted by start date
  const left = hubPartners[0];
  const out = [left, hub];
  const seen = new Set(out);
  const queue = hubPartners.slice(1);
  while (queue.length) {
    const n = queue.shift()!;
    if (seen.has(n)) continue;
    seen.add(n);
    out.push(n);
    queue.push(...adj.get(n)!);
  }
  for (const m of members) if (!seen.has(m)) out.push(m);
  return out;
}

export function buildUnits(tree: FamilyTree, gens: Map<string, number>): Unit[] {
  const assigned = new Set<string>();
  const units: Unit[] = [];
  for (const id of gens.keys()) {
    if (assigned.has(id)) continue;
    const g = gens.get(id)!;
    const comp: string[] = [];
    const stack = [id];
    assigned.add(id);
    while (stack.length) {
      const cur = stack.pop()!;
      comp.push(cur);
      for (const l of partnerLinksOf(tree, cur)) {
        const other = l.a === cur ? l.b : l.a;
        if (!assigned.has(other) && gens.get(other) === g) {
          assigned.add(other);
          stack.push(other);
        }
      }
    }
    const members = orderUnitMembers(tree, comp);
    units.push({ id: `unit:${members[0]}`, gen: g, members });
  }
  return units;
}

// ------------------------------------------------------------------ 3. families

export function buildFamilies(tree: FamilyTree, gens: Map<string, number>, units: Unit[]): Family[] {
  const unitOf = new Map<string, Unit>();
  for (const u of units) for (const m of u.members) unitOf.set(m, u);
  const families = new Map<string, Family>();
  const addTo = (parentIds: string[], child: string) => {
    const sorted = [...parentIds].sort();
    const key = `fam:${sorted.join('+')}`;
    let f = families.get(key);
    if (!f) {
      f = { id: key, parentIds: sorted, unitId: unitOf.get(sorted[0])!.id, childIds: [] };
      families.set(key, f);
    }
    f.childIds.push(child);
  };
  for (const child of gens.keys()) {
    const ps = parentsOf(tree, child).filter((p) => gens.has(p) && gens.get(p)! < gens.get(child)!);
    if (ps.length === 0) continue;
    if (ps.length === 2 && unitOf.get(ps[0]) === unitOf.get(ps[1])) addTo(ps, child);
    else for (const p of ps) addTo([p], child);
  }
  for (const f of families.values()) f.childIds = sortByBirth(tree, f.childIds);
  return [...families.values()];
}

// ------------------------------------------------------------------ 4. ELK layout

const elk = new ELK();

function memberCenter(unit: Unit, id: string, cfg: LayoutConfig): number {
  const i = unit.members.indexOf(id);
  return i * (cfg.cardW + cfg.partnerGap) + cfg.cardW / 2;
}

export function unitWidth(unit: Unit, cfg: LayoutConfig): number {
  const n = unit.members.length;
  return n * cfg.cardW + (n - 1) * cfg.partnerGap;
}

/** x (relative to the unit) from which a family's line drops. */
function familyAnchorX(unit: Unit, f: Family, cfg: LayoutConfig): number {
  const xs = f.parentIds.map((p) => memberCenter(unit, p, cfg));
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

export function buildElkGraph(
  units: Unit[],
  families: Family[],
  cfg: LayoutConfig,
): ElkNode {
  const minGen = Math.min(...units.map((u) => u.gen));
  const rowH = cfg.cardH + cfg.rowGap;
  const unitOf = new Map<string, Unit>();
  for (const u of units) for (const m of u.members) unitOf.set(m, u);

  const hasParentFamily = new Set(families.flatMap((f) => f.childIds));
  // Model order: by generation, then by first appearance. ELK uses it as a tie-breaker.
  const ordered = [...units].sort((a, b) => a.gen - b.gen);
  const children: ElkNode[] = ordered.map((u, i) => {
    const ports: ElkPort[] = [];
    u.members.forEach((m) => {
      if (hasParentFamily.has(m)) {
        ports.push({
          id: `${u.id}|in|${m}`,
          x: memberCenter(u, m, cfg),
          y: 0,
          width: 1,
          height: 1,
          layoutOptions: { 'elk.port.side': 'NORTH' },
        });
      }
    });
    for (const f of families) {
      if (f.unitId !== u.id) continue;
      ports.push({
        id: `${u.id}|out|${f.id}`,
        x: familyAnchorX(u, f, cfg),
        y: cfg.cardH,
        width: 1,
        height: 1,
        layoutOptions: { 'elk.port.side': 'SOUTH' },
      });
    }
    return {
      id: u.id,
      width: unitWidth(u, cfg),
      height: cfg.cardH,
      x: i * 10,
      y: (u.gen - minGen) * rowH,
      ports,
      layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
    };
  });

  const edges: ElkExtendedEdge[] = [];
  for (const f of families) {
    for (const c of f.childIds) {
      const cu = unitOf.get(c)!;
      edges.push({
        id: `${f.id}->${c}`,
        sources: [`${f.unitId}|out|${f.id}`],
        targets: [`${cu.id}|in|${c}`],
      });
    }
  }

  return {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.layered.layering.strategy': 'INTERACTIVE',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
      'elk.layered.nodePlacement.bk.fixedAlignment': 'BALANCED',
      'elk.spacing.nodeNode': String(cfg.unitGap),
      'elk.layered.spacing.nodeNodeBetweenLayers': String(cfg.rowGap),
      'elk.spacing.edgeNode': '12',
      'elk.spacing.edgeEdge': '8',
      'elk.separateConnectedComponents': 'false',
      'elk.edgeRouting': 'ORTHOGONAL',
    },
    children,
    edges,
  };
}

export async function layoutTree(
  tree: FamilyTree,
  rootId: string,
  up: number,
  down: number,
  cfg: LayoutConfig = DEFAULT_CONFIG,
): Promise<TreeLayout> {
  const gens = visibleGenerations(tree, rootId, up, down);
  if (gens.size === 0) {
    return { boxes: {}, units: [], partners: [], families: [], bounds: { x: 0, y: 0, width: 0, height: 0 }, minGen: 0, maxGen: 0 };
  }
  const units = buildUnits(tree, gens);
  const families = buildFamilies(tree, gens, units);
  const graph = buildElkGraph(units, families, cfg);
  const result = await elk.layout(graph);
  const xs = new Map<string, number>();
  for (const n of result.children ?? []) xs.set(n.id, n.x ?? 0);
  return assembleLayout(tree, units, families, xs, cfg);
}

/**
 * Turn unit x positions into person boxes and connectors. Rows are pinned to generations
 * regardless of what the layout engine returned for y. Exported so tests can feed in
 * arbitrary x positions.
 */
export function assembleLayout(
  tree: FamilyTree,
  units: Unit[],
  families: Family[],
  unitX: Map<string, number>,
  cfg: LayoutConfig = DEFAULT_CONFIG,
): TreeLayout {
  const minGen = Math.min(...units.map((u) => u.gen));
  const maxGen = Math.max(...units.map((u) => u.gen));
  const rowH = cfg.cardH + cfg.rowGap;
  const boxes: Record<string, Box> = {};
  for (const u of resolveRowOverlaps(units, unitX, cfg)) {
    const ux = unitX.get(u.id) ?? 0;
    u.members.forEach((m, i) => {
      boxes[m] = {
        id: m,
        x: ux + i * (cfg.cardW + cfg.partnerGap),
        y: (u.gen - minGen) * rowH,
        w: cfg.cardW,
        h: cfg.cardH,
        gen: u.gen,
        unitId: u.id,
      };
    });
  }
  const { partners, families: famConnectors } = buildConnectors(tree, units, families, boxes, cfg);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of Object.values(boxes)) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return {
    boxes,
    units,
    partners,
    families: famConnectors,
    bounds: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
    minGen,
    maxGen,
  };
}

/** Safety net: guarantee units in the same row never overlap, keeping their order. */
function resolveRowOverlaps(units: Unit[], unitX: Map<string, number>, cfg: LayoutConfig): Unit[] {
  const byGen = new Map<number, Unit[]>();
  for (const u of units) {
    if (!byGen.has(u.gen)) byGen.set(u.gen, []);
    byGen.get(u.gen)!.push(u);
  }
  for (const row of byGen.values()) {
    row.sort((a, b) => (unitX.get(a.id) ?? 0) - (unitX.get(b.id) ?? 0));
    let minX = -Infinity;
    for (const u of row) {
      const x = Math.max(unitX.get(u.id) ?? 0, minX);
      unitX.set(u.id, x);
      minX = x + unitWidth(u, cfg) + cfg.unitGap;
    }
  }
  return units;
}

// ------------------------------------------------------------------ 5. connectors

export function buildConnectors(
  tree: FamilyTree,
  units: Unit[],
  families: Family[],
  boxes: Record<string, Box>,
  cfg: LayoutConfig,
): { partners: PartnerConnector[]; families: FamilyConnector[] } {
  const partners: PartnerConnector[] = [];
  const seen = new Set<string>();
  for (const u of units) {
    for (const m of u.members) {
      for (const l of partnerLinksOf(tree, m)) {
        if (seen.has(l.id)) continue;
        const ba = boxes[l.a];
        const bb = boxes[l.b];
        if (!ba || !bb || ba.unitId !== bb.unitId) continue;
        seen.add(l.id);
        const [left, right] = ba.x < bb.x ? [ba, bb] : [bb, ba];
        const ia = u.members.indexOf(left.id);
        const ib = u.members.indexOf(right.id);
        const adjacent = Math.abs(ia - ib) === 1;
        const y = left.y + cfg.cardH / 2;
        let d: string;
        let mid: { x: number; y: number };
        if (adjacent) {
          d = `M${left.x + left.w},${y} H${right.x}`;
          mid = { x: (left.x + left.w + right.x) / 2, y };
        } else {
          // Arc over the cards in between.
          const x1 = left.x + left.w / 2;
          const x2 = right.x + right.w / 2;
          const top = left.y - 22;
          d = `M${x1},${left.y} C${x1},${top} ${x2},${top} ${x2},${right.y}`;
          mid = { x: (x1 + x2) / 2, y: top + 5 };
        }
        partners.push({ id: l.id, a: l.a, b: l.b, type: l.type, adjacent, d, mid });
      }
    }
  }

  // Family buses. Families whose horizontal spans overlap in the same row get separate
  // "tracks" (different bus heights) so their lines don't merge.
  type Draft = { f: Family; jx: number; jy: number; x0: number; x1: number; gen: number; track: number };
  const drafts: Draft[] = [];
  for (const f of families) {
    const pb = f.parentIds.map((p) => boxes[p]);
    const kids = f.childIds.map((c) => boxes[c]).filter(Boolean);
    if (pb.some((b) => !b) || kids.length === 0) continue;
    const jx = pb.reduce((s, b) => s + b.x + b.w / 2, 0) / pb.length;
    let jy = pb[0].y + cfg.cardH;
    if (pb.length === 2) {
      const ia = units.find((u) => u.id === f.unitId)!.members.indexOf(f.parentIds[0]);
      const ib = units.find((u) => u.id === f.unitId)!.members.indexOf(f.parentIds[1]);
      if (Math.abs(ia - ib) === 1) jy = pb[0].y + cfg.cardH / 2; // drop from the partner line
    }
    const cxs = kids.map((k) => k.x + k.w / 2);
    drafts.push({ f, jx, jy, x0: Math.min(jx, ...cxs), x1: Math.max(jx, ...cxs), gen: pb[0].gen, track: 0 });
  }
  const tracksPerGen = new Map<number, number>();
  const byGen = new Map<number, Draft[]>();
  for (const d of drafts) {
    if (!byGen.has(d.gen)) byGen.set(d.gen, []);
    byGen.get(d.gen)!.push(d);
  }
  for (const [g, row] of byGen) {
    row.sort((a, b) => a.x0 - b.x0);
    const trackEnds: number[] = [];
    for (const d of row) {
      let t = trackEnds.findIndex((end) => end + 14 < d.x0);
      if (t === -1) {
        t = trackEnds.length;
        trackEnds.push(d.x1);
      } else trackEnds[t] = d.x1;
      d.track = t;
    }
    tracksPerGen.set(g, trackEnds.length);
  }

  const famConnectors: FamilyConnector[] = drafts.map((d) => {
    const n = tracksPerGen.get(d.gen) ?? 1;
    const rowBottom = boxes[d.f.parentIds[0]].y + cfg.cardH;
    const busY = Math.round(rowBottom + (cfg.rowGap * (d.track + 1)) / (n + 1));
    const kids = d.f.childIds.map((c) => boxes[c]).filter(Boolean);
    let path = `M${d.jx},${d.jy} V${busY}`;
    if (d.x1 - d.x0 > 0.5) path += ` M${d.x0},${busY} H${d.x1}`;
    for (const k of kids) path += ` M${k.x + k.w / 2},${busY} V${k.y}`;
    return {
      id: d.f.id,
      parentIds: d.f.parentIds,
      childIds: d.f.childIds,
      junction: { x: d.jx, y: d.jy },
      busY,
      d: path,
    };
  });

  return { partners, families: famConnectors };
}
