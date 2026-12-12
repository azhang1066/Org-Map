import { forwardRef, useId, useMemo, useState } from 'react';
import { lifespan } from '../dates';
import { fullName } from '../model';
import { fold } from '../places';
import type { FamilyTree, Person } from '../types';
import { Icon } from './Icon';


export function searchPeople(tree: FamilyTree, query: string, limit = 8): Person[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return Object.values(tree.people)
    .map((p) => {
      const hay = fold([p.firstName, p.goesBy ?? '', p.lastName, p.maidenName ?? '', p.living ? (p.residence ?? '') : ''].join(' '));
      if (!terms.every((t) => hay.includes(t))) return null;
      const starts = terms.filter((t) => hay.split(' ').some((w) => w.replace(/^\W+/, '').startsWith(t))).length;
      return { p, score: starts };
    })
    .filter((x): x is { p: Person; score: number } => Boolean(x))
    .sort((a, b) => b.score - a.score || fullName(a.p).localeCompare(fullName(b.p)))
    .slice(0, limit)
    .map((x) => x.p);
}

interface Props {
  tree: FamilyTree;
  onPick: (id: string) => void;
}

export const SearchBox = forwardRef<HTMLInputElement, Props>(function SearchBox({ tree, onPick }, ref) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const results = useMemo(() => searchPeople(tree, q), [tree, q]);

  const pick = (p: Person | undefined) => {
    if (!p) return;
    onPick(p.id);
    setQ('');
    setOpen(false);
  };

  return (
    <div className="search" role="search">
      <Icon name="search" size={16} />
      <input
        ref={ref}
        type="search"
        placeholder="Find a person or place…"
        aria-label="Find a person by name or where they live"
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${listId}-${results[active].id}` : undefined}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(results[active]);
          } else if (e.key === 'Escape') {
            setQ('');
            setOpen(false);
          }
        }}
      />
      {open && q && (
        <ul className="search-results" id={listId} role="listbox">
          {results.length === 0 && <li className="search-empty">No one matches “{q}”.</li>}
          {results.map((p, i) => (
            <li
              key={p.id}
              id={`${listId}-${p.id}`}
              role="option"
              aria-selected={i === active}
              className={`g-${p.gender}${i === active ? ' is-active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="dot" />
              <span>
                {fullName(p)}
                {p.goesBy?.trim() && p.firstName && p.goesBy.trim() !== p.firstName && <small> ({p.firstName})</small>}
                {p.maidenName && <small> née {p.maidenName}</small>}
                {p.living && p.residence && <small className="muted search-place">{p.residence}</small>}
              </span>
              <small className="muted">{lifespan(p.birthDate, p.deathDate, p.living)}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
