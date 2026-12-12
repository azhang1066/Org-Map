import { useEffect, useId, useMemo, useState } from 'react';
import {
  LOOKUP_HOST,
  fold,
  lookupPlaces,
  onLookupSettingChange,
  onlineLookupEnabled,
  setOnlineLookupEnabled,
  suggestPlaces,
} from '../places';

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Places already used in the tree, most used first. */
  known: string[];
  invalid?: boolean;
  describedBy?: string;
}

type Option =
  | { kind: 'place'; label: string; source: 'tree' | 'online' }
  | { kind: 'toggle'; on: boolean };

const MIN_ONLINE = 3;
const DEBOUNCE_MS = 350;

function useOnlineLookup(): boolean {
  const [on, setOn] = useState(onlineLookupEnabled);
  useEffect(() => onLookupSettingChange(() => setOn(onlineLookupEnabled())), []);
  return on;
}

/** Text input with place suggestions: places from the tree first, then (if turned on) real places from Photon. */
export function PlaceInput({ id, value, onChange, known, invalid, describedBy }: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const online = useOnlineLookup();
  const [remote, setRemote] = useState<{ q: string; places: string[] } | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');

  const q = value.trim();
  const fromTree = useMemo(() => suggestPlaces(known, value), [known, value]);
  const wantOnline = online && open && q.length >= MIN_ONLINE;

  useEffect(() => {
    if (!wantOnline) {
      setStatus('idle');
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setStatus('loading');
      lookupPlaces(q, ctrl.signal)
        .then((places) => {
          setRemote({ q, places });
          setStatus('idle');
        })
        .catch((e: unknown) => {
          if ((e as Error).name !== 'AbortError') setStatus('error');
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [wantOnline, q]);

  const options: Option[] = useMemo(() => {
    const out: Option[] = fromTree.map((label) => ({ kind: 'place', label, source: 'tree' }) as const);
    if (online && remote && fold(remote.q) === fold(q)) {
      const seen = new Set([...fromTree, value].map(fold));
      for (const label of remote.places) if (!seen.has(fold(label))) out.push({ kind: 'place', label, source: 'online' });
    }
    if (q.length >= 2) out.push({ kind: 'toggle', on: online });
    return out;
  }, [fromTree, online, remote, q, value]);

  const firstOnline = options.findIndex((o) => o.kind === 'place' && o.source === 'online');
  const showList = open && options.length > 0;
  const optId = (i: number) => `${listId}-${i}`;

  const choose = (o: Option | undefined) => {
    if (!o) return;
    if (o.kind === 'toggle') {
      setOnlineLookupEnabled(!o.on);
      setActive(-1);
      return;
    }
    onChange(o.label);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className="place-input">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && active >= 0 ? optId(active) : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        autoComplete="off"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, -1));
          } else if (e.key === 'Enter' && showList && active >= 0) {
            e.preventDefault(); // pick the suggestion instead of submitting the form
            choose(options[active]);
          } else if (e.key === 'Escape' && showList) {
            e.preventDefault(); // close the list, not the dialog
            e.stopPropagation();
            setOpen(false);
            setActive(-1);
          } else if (e.key === 'Tab') setOpen(false);
        }}
      />
      {showList && (
        <ul className="place-results" id={listId} role="listbox" aria-label="Place suggestions">
          {options.map((o, i) => (
            <li
              key={o.kind === 'place' ? `${o.source}:${o.label}` : 'toggle'}
              id={optId(i)}
              role="option"
              aria-selected={i === active}
              className={[
                o.kind === 'toggle' ? 'place-toggle' : `place-${o.source}`,
                i === active ? 'is-active' : '',
                i === firstOnline || (o.kind === 'toggle' && i > 0) ? 'sep' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onMouseDown={(e) => {
                e.preventDefault(); // keep focus in the input
                choose(o);
              }}
              onMouseEnter={() => setActive(i)}
            >
              {o.kind === 'place' ? (
                <>
                  <span>{o.label}</span>
                  <small className="muted">{o.source === 'tree' ? 'In this tree' : 'Map'}</small>
                </>
              ) : o.on ? (
                <span>
                  {status === 'loading' ? 'Searching places online…' : status === 'error' ? 'Online lookup failed. ' : ''}
                  <u>Turn off online lookup</u>
                </span>
              ) : (
                <span>
                  <u>Also search places online</u>
                  <small className="muted"> Sends what you type to {LOOKUP_HOST}</small>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
