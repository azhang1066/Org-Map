import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatPhotonPlace, knownPlaces, lookupPlaces, suggestPlaces } from '../places';
import { sampleTree } from '../sample';

describe('knownPlaces', () => {
  it('lists each place once, most used first', () => {
    const places = knownPlaces(sampleTree());
    expect(new Set(places.map((p) => p.toLowerCase())).size).toBe(places.length);
    expect(places.slice(0, 2)).toEqual(['Leeds, England', 'Harrogate, England']);
    expect(places).toContain('Lyon, France');
    expect(places).toContain('Gdańsk, Poland');
  });
});

describe('suggestPlaces', () => {
  const places = ['Leeds, England', 'Harrogate, England', 'Gdańsk, Poland', 'Sleedale, Wales'];

  it('ranks places that start with the query first', () => {
    expect(suggestPlaces(places, 'lee')).toEqual(['Leeds, England', 'Sleedale, Wales']);
  });

  it('ignores accents, case and commas', () => {
    expect(suggestPlaces(places, 'GDANSK pol')).toEqual(['Gdańsk, Poland']);
    expect(suggestPlaces(places, 'leeds,')).toEqual(['Leeds, England']);
  });

  it('offers nothing for an empty query or one already typed in full', () => {
    expect(suggestPlaces(places, '  ')).toEqual([]);
    expect(suggestPlaces(places, 'leeds, england')).toEqual([]);
  });
});

describe('formatPhotonPlace', () => {
  it('joins city, state and country, each once', () => {
    expect(formatPhotonPlace({ name: 'Leeds', state: 'England', country: 'United Kingdom' })).toBe(
      'Leeds, England, United Kingdom',
    );
    expect(formatPhotonPlace({ name: 'Bavaria', state: 'Bavaria', country: 'Germany' })).toBe('Bavaria, Germany');
    expect(formatPhotonPlace({ name: 'France', country: 'France' })).toBe('France');
    expect(formatPhotonPlace({ country: 'France' })).toBeNull();
  });

  it('keeps a city distinct from a state of the same name', () => {
    expect(formatPhotonPlace({ type: 'city', name: 'New York', state: 'New York', country: 'United States' })).toBe(
      'New York, New York, United States',
    );
    expect(formatPhotonPlace({ type: 'state', name: 'New York', country: 'United States' })).toBe(
      'New York, United States',
    );
    expect(formatPhotonPlace({ type: 'city', name: 'Singapore', country: 'Singapore' })).toBe('Singapore');
    expect(formatPhotonPlace({ type: 'country', name: 'France', country: 'France' })).toBe('France');
  });

  it('leaves out county and other finer parts', () => {
    const withCounty = { name: 'Leeds', county: 'West Yorkshire', state: 'England', country: 'United Kingdom' };
    expect(formatPhotonPlace(withCounty)).toBe('Leeds, England, United Kingdom');
  });
});

describe('lookupPlaces', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('offers both New York City and New York State', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          features: [
            { properties: { type: 'city', name: 'New York', state: 'New York', country: 'United States' } },
            { properties: { type: 'state', name: 'New York', country: 'United States' } },
          ],
        }),
      })),
    );
    expect(await lookupPlaces('new york')).toEqual(['New York, New York, United States', 'New York, United States']);
  });

  it('asks Photon for places only and de-duplicates results', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        features: [
          { properties: { name: 'York', state: 'England', country: 'United Kingdom' } },
          { properties: { name: 'York', state: 'England', country: 'United Kingdom' } },
          { properties: { name: 'York', state: 'Pennsylvania', country: 'United States' } },
        ],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await lookupPlaces('york')).toEqual(['York, England, United Kingdom', 'York, Pennsylvania, United States']);
    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]));
    expect(url.host).toBe('photon.komoot.io');
    expect(url.searchParams.get('q')).toBe('york');
    expect(url.searchParams.getAll('layer')).toEqual(['city', 'state', 'country']);
    expect(url.searchParams.has('osm_tag')).toBe(false);

    await lookupPlaces('York '); // cached: same query once trimmed and folded
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports a failed request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 })));
    await expect(lookupPlaces('nowhere-at-all')).rejects.toThrow('503');
  });
});
