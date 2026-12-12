import { memo } from 'react';
import { lifespan } from '../dates';
import { displayFirstName, fullName, initials } from '../model';
import type { Box } from '../layout';
import type { Person } from '../types';

export type QuickRelation = 'parent' | 'partner' | 'child' | 'sibling';

interface Props {
  person: Person;
  box: Box;
  selected: boolean;
  home: boolean;
  canAddParent: boolean;
  canAddSibling: boolean;
  registerRef: (id: string, el: SVGGElement | null) => void;
  onActivate: (id: string) => void;
  onKeyDown: (id: string, e: React.KeyboardEvent<SVGGElement>) => void;
  onQuickAdd: (id: string, rel: QuickRelation) => void;
}

function clip(text: string, max: number) {
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}

const QUICK: { rel: QuickRelation; label: string }[] = [
  { rel: 'parent', label: 'Add parent' },
  { rel: 'partner', label: 'Add partner' },
  { rel: 'child', label: 'Add child' },
  { rel: 'sibling', label: 'Add sibling' },
];

export const PersonCard = memo(function PersonCard({
  person,
  box,
  selected,
  home,
  canAddParent,
  canAddSibling,
  registerRef,
  onActivate,
  onKeyDown,
  onQuickAdd,
}: Props) {
  const { w, h } = box;
  const span = lifespan(person.birthDate, person.deathDate, person.living);
  const name = fullName(person);
  const clipId = `clip-${person.id}`;
  const r = 22;
  const cx = 14 + r;
  const cy = h / 2;
  const quickPos: Record<QuickRelation, [number, number]> = {
    parent: [w / 2, -1],
    partner: [w + 1, h / 2],
    child: [w / 2, h + 1],
    sibling: [-1, h / 2],
  };
  const disabled: Record<QuickRelation, string | null> = {
    parent: canAddParent ? null : 'Already has two parents',
    partner: null,
    child: null,
    sibling: canAddSibling ? null : 'Add a parent first',
  };

  const label = [
    name,
    span && `(${span})`,
    !person.living && 'deceased',
    home && 'home person',
    selected && 'selected',
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <g
      ref={(el) => registerRef(person.id, el)}
      className={`card g-${person.gender}${person.living ? '' : ' deceased'}${selected ? ' selected' : ''}${home ? ' home' : ''}`}
      transform={`translate(${box.x},${box.y})`}
      tabIndex={0}
      role="button"
      aria-label={label}
      aria-pressed={selected}
      data-person-id={person.id}
      onClick={(e) => {
        if ((e.target as Element).closest('.quick')) return;
        onActivate(person.id);
      }}
      onKeyDown={(e) => onKeyDown(person.id, e)}
    >
      {home && <rect className="home-ring" x={-6} y={-6} width={w + 12} height={h + 12} rx={19} />}
      <rect className="select-ring" data-export="skip" x={-4} y={-4} width={w + 8} height={h + 8} rx={17} />
      <g className="card-body">
        <rect className="card-bg" width={w} height={h} rx={14} />
        <rect className="card-band" x={0} y={0} width={6} height={h} rx={3} />
        <clipPath id={clipId}>
          <circle cx={cx} cy={cy} r={r} />
        </clipPath>
        <circle className="avatar-bg" cx={cx} cy={cy} r={r} />
        {person.photo ? (
          <image
            href={person.photo}
            x={cx - r}
            y={cy - r}
            width={r * 2}
            height={r * 2}
            preserveAspectRatio="xMidYMid slice"
            clipPath={`url(#${clipId})`}
          />
        ) : (
          <text className="avatar-text" x={cx} y={cy + 1} textAnchor="middle" dominantBaseline="central">
            {initials(person)}
          </text>
        )}
        <text className="name" x={70} y={span ? 29 : 33}>
          {clip(displayFirstName(person) || person.lastName || 'Unnamed', 15)}
        </text>
        <text className="surname" x={70} y={span ? 46 : 52}>
          {clip(displayFirstName(person) ? person.lastName : '', 17)}
        </text>
        {span && (
          <text className="span" x={70} y={62}>
            {span}
          </text>
        )}
      </g>
      {home && (
        <g className="home-badge" transform={`translate(${w - 14},${-2})`}>
          <circle r={11} />
          <path d="M-5.5,0.5 L0,-4.5 L5.5,0.5 M-3.6,-0.8 V4.6 H3.6 V-0.8" />
        </g>
      )}
      <g className="quick-group" data-export="skip">
        {QUICK.map(({ rel, label: ql }) => {
          const [qx, qy] = quickPos[rel];
          const why = disabled[rel];
          return (
            <g
              key={rel}
              className={`quick quick-${rel}${why ? ' is-disabled' : ''}`}
              transform={`translate(${qx},${qy})`}
              role="button"
              tabIndex={selected ? 0 : -1}
              aria-label={why ? `${ql} (unavailable: ${why})` : `${ql} to ${name}`}
              aria-disabled={Boolean(why)}
              onClick={(e) => {
                e.stopPropagation();
                if (!why) onQuickAdd(person.id, rel);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!why) onQuickAdd(person.id, rel);
                }
              }}
            >
              <title>{why ? `${ql} — ${why}` : ql}</title>
              <circle r={12} />
              <path d="M-5,0 H5 M0,-5 V5" />
              <text className="quick-label" y={rel === 'parent' ? -18 : rel === 'child' ? 26 : 4} x={rel === 'partner' ? 18 : rel === 'sibling' ? -18 : 0}
                textAnchor={rel === 'partner' ? 'start' : rel === 'sibling' ? 'end' : 'middle'}>
                {rel}
              </text>
            </g>
          );
        })}
      </g>
    </g>
  );
});
