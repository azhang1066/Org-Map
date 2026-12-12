import type { FamilyTree } from './types';

export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Every distinct place in the tree (birth, death, residence), most used first. */
export function knownPlaces(tree: FamilyTree): string[] {
  const counts = new Map<string, { label: string; n: number }>();
  for (const p of Object.values(tree.people)) {
    for (const raw of [p.birthPlace, p.deathPlace, p.living ? p.residence : undefined]) {
      const label = raw?.trim();
      if (!label) continue;
      const key = fold(label);
      const hit = counts.get(key);
      if (hit) hit.n++;
      else counts.set(key, { label, n: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).map((x) => x.label);
}

/**
 * Places whose words match every typed term. A place whose words start with the
 * terms ranks above one that only contains them; ties keep the most-used order.
 */
export function suggestPlaces(places: string[], query: string, limit = 6): string[] {
  const terms = fold(query).split(/[\s,]+/).filter(Boolean);
  if (!terms.length) return [];
  const q = fold(query).trim();
  return places
    .map((label, i) => {
      const hay = fold(label);
      if (hay === q) return null; // already typed in full
      if (!terms.every((t) => hay.includes(t))) return null;
      const words = hay.split(/[\s,]+/);
      const starts = terms.filter((t) => words.some((w) => w.startsWith(t))).length;
      return { label, score: (hay.startsWith(terms[0]) ? 100 : 0) + starts, i };
    })
    .filter((x): x is { label: string; score: number; i: number } => Boolean(x))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.label);
}

// ---------------------------------------------------------------- online lookup (opt-in)

export const LOOKUP_HOST = 'photon.komoot.io';
const LOOKUP_KEY = 'kinfold.placeLookup.v1';

export function onlineLookupEnabled(): boolean {
  try {
    return localStorage.getItem(LOOKUP_KEY) === 'on';
  } catch {
    return false;
  }
}

export function setOnlineLookupEnabled(on: boolean): void {
  try {
    if (on) localStorage.setItem(LOOKUP_KEY, 'on');
    else localStorage.removeItem(LOOKUP_KEY);
  } catch {
    // Storage unavailable: the choice lasts for this session only.
  }
  window.dispatchEvent(new Event(LOOKUP_KEY));
}

export function onLookupSettingChange(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => e.key === LOOKUP_KEY && cb();
  window.addEventListener(LOOKUP_KEY, cb);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(LOOKUP_KEY, cb);
    window.removeEventListener('storage', onStorage);
  };
}

interface PhotonProps {
  name?: string;
  type?: string;
  state?: string;
  country?: string;
}

/** Only these Photon layers are offered: cities (incl. towns and villages), states and countries. */
const LOOKUP_LAYERS = ['city', 'state', 'country'];

/**
 * "Leeds, England, United Kingdom": a city gets its state and country, a state its
 * country, a country stands alone. A city keeps its state even when they share a
 * name ("New York, New York, United States"), so it stays distinct from the state.
 */
export function formatPhotonPlace(p: PhotonProps): string | null {
  const name = p.name?.trim();
  if (!name) return null;
  const state = p.type === 'state' || p.type === 'country' ? undefined : p.state?.trim();
  const country = p.type === 'country' ? undefined : p.country?.trim();
  const parts = [name];
  // A city may repeat its name as its state; otherwise a part already shown is not repeated.
  if (state && (p.type === 'city' || fold(state) !== fold(name))) parts.push(state);
  if (country && !parts.some((x) => fold(x) === fold(country))) parts.push(country);
  return parts.join(', ');
}

const cache = new Map<string, string[]>();

/** Real-world places from Photon (OpenStreetMap data). Only called when the user turned it on. */
export async function lookupPlaces(query: string, signal?: AbortSignal, limit = 5): Promise<string[]> {
  const q = query.trim();
  const key = fold(q);
  const hit = cache.get(key);
  if (hit) return hit;
  const url = new URL(`https://${LOOKUP_HOST}/api/`);
  url.searchParams.set('q', q);
  url.searchParams.set('limit', String(limit));
  for (const layer of LOOKUP_LAYERS) url.searchParams.append('layer', layer);
  const lang = (navigator.language || '').slice(0, 2);
  if (['en', 'de', 'fr'].includes(lang)) url.searchParams.set('lang', lang);
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Place lookup failed (${res.status}).`);
  const data = (await res.json()) as { features?: { properties?: PhotonProps }[] };
  const out: string[] = [];
  for (const f of data.features ?? []) {
    const label = f.properties && formatPhotonPlace(f.properties);
    if (label && !out.some((x) => fold(x) === fold(label))) out.push(label);
  }
  cache.set(key, out);
  return out;
}
