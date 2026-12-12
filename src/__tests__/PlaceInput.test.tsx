// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlaceInput } from '../components/PlaceInput';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LOOKUP_KEY = 'kinfold.placeLookup.v1';

interface Pending {
  query: string;
  signal: AbortSignal;
  resolve: (names: string[]) => void;
}

let requests: Pending[];
let container: HTMLDivElement;
let root: Root;

/** A fetch that stays pending until the test answers it, and rejects like the browser when aborted. */
function fakeFetch(url: URL, init: { signal: AbortSignal }): Promise<Response> {
  return new Promise((resolve, reject) => {
    const { signal } = init;
    signal.addEventListener('abort', () => reject(new DOMException('The request was aborted.', 'AbortError')));
    requests.push({
      query: url.searchParams.get('q') ?? '',
      signal,
      resolve: (names) =>
        resolve(
          new Response(JSON.stringify({ features: names.map((name) => ({ properties: { name, type: 'city', country: 'Testland' } })) })),
        ),
    });
  });
}

function Harness({ known }: { known: string[] }) {
  const [value, setValue] = useState('');
  return <PlaceInput id="place" value={value} onChange={setValue} known={known} />;
}

const input = () => container.querySelector('input')!;
const options = () => [...container.querySelectorAll('[role="option"]')].map((li) => li.textContent ?? '');
const toggle = () => container.querySelector('.place-toggle')!;

function type(text: string) {
  const el = input();
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function press(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  });
}

function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

async function settle() {
  await act(async () => {
    await vi.runOnlyPendingTimersAsync();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  requests = [];
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('PlaceInput online lookup', () => {
  it('is off by default: tree suggestions only, nothing sent', () => {
    act(() => root.render(<Harness known={['Leeds, England', 'York, England']} />));
    type('Lee');
    wait(1000);

    expect(options()[0]).toContain('Leeds, England');
    expect(toggle().textContent).toContain('Also search places online');
    expect(toggle().textContent).toContain('photon.komoot.io');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('offers the toggle only from two characters', () => {
    act(() => root.render(<Harness known={[]} />));
    type('L');
    expect(container.querySelector('.place-toggle')).toBeNull();
    type('Le');
    expect(toggle()).not.toBeNull();
  });

  it('turning it on saves the choice and searches what was typed', async () => {
    act(() => root.render(<Harness known={[]} />));
    type('Lisbon');
    press(toggle());

    expect(localStorage.getItem(LOOKUP_KEY)).toBe('on');
    expect(toggle().textContent).toContain('Turn off online lookup');
    wait(349);
    expect(requests).toHaveLength(0);
    wait(1);
    expect(requests.map((r) => r.query)).toEqual(['Lisbon']);

    await act(async () => requests[0].resolve(['Lisbon']));
    expect(options()[0]).toContain('Lisbon, Testland');
    expect(options()[0]).toContain('Map');
  });

  it('waits for typing to pause, so only the last text is sent', () => {
    localStorage.setItem(LOOKUP_KEY, 'on');
    act(() => root.render(<Harness known={[]} />));
    type('Mad');
    wait(200);
    type('Madr');
    wait(200);
    type('Madri');
    wait(350);
    expect(requests.map((r) => r.query)).toEqual(['Madri']);
  });

  it('aborts a request in flight when the text changes, without showing an error', async () => {
    localStorage.setItem(LOOKUP_KEY, 'on');
    act(() => root.render(<Harness known={[]} />));
    type('Oslo');
    wait(350);
    expect(requests).toHaveLength(1);
    expect(toggle().textContent).toContain('Searching places online');

    type('Oslo N');
    await settle();
    expect(requests[0].signal.aborted).toBe(true);
    expect(toggle().textContent).not.toContain('failed');

    expect(requests.map((r) => r.query)).toEqual(['Oslo', 'Oslo N']);
    await act(async () => requests[1].resolve(['Oslo North']));
    expect(options()[0]).toContain('Oslo North, Testland');
  });

  it('turning it off aborts the request in flight and forgets the choice', async () => {
    localStorage.setItem(LOOKUP_KEY, 'on');
    act(() => root.render(<Harness known={[]} />));
    type('Bergen');
    wait(350);
    expect(requests).toHaveLength(1);

    press(toggle());
    expect(requests[0].signal.aborted).toBe(true);
    expect(localStorage.getItem(LOOKUP_KEY)).toBeNull();
    expect(toggle().textContent).toContain('Also search places online');
    await settle();
    expect(requests).toHaveLength(1);
  });

  it('reports a failed lookup but keeps tree suggestions', async () => {
    localStorage.setItem(LOOKUP_KEY, 'on');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 429 })));
    act(() => root.render(<Harness known={['Turku, Finland']} />));
    type('Turku');
    await settle();
    expect(toggle().textContent).toContain('Online lookup failed');
    expect(options()[0]).toContain('Turku, Finland');
  });
});
