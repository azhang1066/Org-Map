import { useMemo, useState } from 'react';
import { formatDate, lifespan } from '../dates';
import {
  addParentLink,
  addPartnerLink,
  canAddParent,
  canAddPartner,
  childrenOf,
  fullName,
  initials,
  parentsOf,
  partnerLinksOf,
  removeParentLink,
  removePartnerLink,
  siblingsOf,
  updatePartnerLink,
} from '../model';
import { relationship } from '../relationship';
import type { FamilyTree, PartnerType } from '../types';
import { Icon } from './Icon';

interface Props {
  tree: FamilyTree;
  personId: string;
  viewRootId: string;
  onClose: () => void;
  onEdit: (id: string) => void;
  onSetHome: (id: string) => void;
  onReroot: (id: string) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string) => void;
  onCommit: (tree: FamilyTree) => void;
}

const GENDER_LABEL = { male: 'Male', female: 'Female', other: 'Other', unknown: 'Gender unknown' } as const;

export function SidePanel({ tree, personId, viewRootId, onClose, onEdit, onSetHome, onReroot, onDelete, onSelect, onCommit }: Props) {
  const p = tree.people[personId];
  const [linkRel, setLinkRel] = useState<'parent' | 'partner' | 'child'>('parent');
  const [linkTarget, setLinkTarget] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const rel = useMemo(() => relationship(tree, tree.homeId, personId), [tree, personId]);
  const others = useMemo(
    () =>
      Object.values(tree.people)
        .filter((x) => x.id !== personId)
        .sort((a, b) => fullName(a).localeCompare(fullName(b))),
    [tree.people, personId],
  );
  if (!p) return null;

  const home = tree.homeId ? tree.people[tree.homeId] : null;
  const isHome = tree.homeId === personId;
  const parents = parentsOf(tree, personId);
  const partnerLinks = partnerLinksOf(tree, personId);
  const children = childrenOf(tree, personId);
  const siblings = siblingsOf(tree, personId);

  const personLink = (id: string, extra?: React.ReactNode, onUnlink?: () => void) => {
    const x = tree.people[id];
    return (
      <li key={id} className="rel-item">
        <button type="button" className={`rel-person g-${x.gender}`} onClick={() => onSelect(id)}>
          <span className="mini-avatar">{x.photo ? <img src={x.photo} alt="" /> : initials(x)}</span>
          <span className="rel-name">
            {fullName(x)}
            <small>{lifespan(x.birthDate, x.deathDate, x.living)}</small>
          </span>
        </button>
        {extra}
        {onUnlink && (
          <button type="button" className="icon-btn icon-btn-sm" onClick={onUnlink} aria-label={`Remove link to ${fullName(x)}`} title="Remove this link">
            <Icon name="unlink" size={15} />
          </button>
        )}
      </li>
    );
  };

  const doLink = () => {
    if (!linkTarget) return;
    let err: string | null = null;
    if (linkRel === 'parent') err = canAddParent(tree, linkTarget, personId);
    else if (linkRel === 'child') err = canAddParent(tree, personId, linkTarget);
    else err = canAddPartner(tree, personId, linkTarget);
    if (err) {
      setLinkError(err);
      return;
    }
    if (linkRel === 'parent') onCommit(addParentLink(tree, linkTarget, personId));
    else if (linkRel === 'child') onCommit(addParentLink(tree, personId, linkTarget));
    else onCommit(addPartnerLink(tree, personId, linkTarget, 'married'));
    setLinkTarget('');
    setLinkError(null);
  };

  const facts: [string, string | undefined][] = [
    ['Born', [formatDate(p.birthDate), p.birthPlace].filter(Boolean).join(' · ') || undefined],
    ['Lives in', p.living ? p.residence : undefined],
    ['Died', p.living ? undefined : [formatDate(p.deathDate), p.deathPlace].filter(Boolean).join(' · ') || 'Date unknown'],
  ];

  return (
    <aside className="side-panel" aria-label={`Details for ${fullName(p)}`}>
      <div className="panel-head">
        <div className={`big-avatar g-${p.gender}${p.living ? '' : ' deceased'}`}>
          {p.photo ? <img src={p.photo} alt={`Photo of ${fullName(p)}`} /> : <span>{initials(p)}</span>}
        </div>
        <div className="panel-title">
          <h2>{fullName(p)}</h2>
          {p.goesBy?.trim() && p.firstName && p.goesBy.trim() !== p.firstName && (
            <p className="nee">First name {p.firstName}</p>
          )}
          {p.maidenName && <p className="nee">née {p.maidenName}</p>}
          <p className="muted">
            {GENDER_LABEL[p.gender]}
            {lifespan(p.birthDate, p.deathDate, p.living) && ` · ${lifespan(p.birthDate, p.deathDate, p.living)}`}
            {!p.living && ' · deceased'}
          </p>
        </div>
        <button type="button" className="icon-btn panel-close" onClick={onClose} aria-label="Close details">
          <Icon name="close" />
        </button>
      </div>

      {rel && home && (
        <div className={`rel-chip kind-${rel.kind}`} aria-live="polite">
          {isHome ? (
            <>
              <Icon name="home" size={15} /> Home person
            </>
          ) : (
            <>
              <span className="rel-label">{rel.label}</span>
              <span className="rel-of">
                {rel.kind === 'none' ? 'to' : 'of'} {fullName(home)}
              </span>
            </>
          )}
        </div>
      )}

      <div className="panel-actions">
        <button type="button" className="btn btn-primary" onClick={() => onEdit(personId)}>
          <Icon name="edit" size={16} /> Edit
        </button>
        {!isHome && (
          <button type="button" className="btn" onClick={() => onSetHome(personId)} title="Highlight this person and describe everyone relative to them">
            <Icon name="home" size={16} /> Set as home
          </button>
        )}
        {viewRootId !== personId && (
          <button type="button" className="btn" onClick={() => onReroot(personId)} title="Center the visible generations on this person">
            <Icon name="root" size={16} /> View from here
          </button>
        )}
        <button type="button" className="btn btn-danger-ghost" onClick={() => onDelete(personId)}>
          <Icon name="trash" size={16} /> Delete
        </button>
      </div>

      <dl className="facts">
        {facts
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
      {p.notes && <p className="notes">{p.notes}</p>}

      <section className="rel-section">
        <h3>Parents</h3>
        {parents.length ? (
          <ul>{parents.map((id) => personLink(id, null, () => onCommit(removeParentLink(tree, id, personId))))}</ul>
        ) : (
          <p className="muted empty">No parents recorded.</p>
        )}
      </section>

      <section className="rel-section">
        <h3>Partners</h3>
        {partnerLinks.length ? (
          <ul>
            {partnerLinks.map((l) => {
              const other = l.a === personId ? l.b : l.a;
              return personLink(
                other,
                <span className="partner-meta">
                  <select
                    aria-label={`Relationship with ${fullName(tree.people[other])}`}
                    value={l.type}
                    onChange={(e) => onCommit(updatePartnerLink(tree, { ...l, type: e.target.value as PartnerType }))}
                  >
                    <option value="married">Married</option>
                    <option value="partner">Partners</option>
                    <option value="divorced">Divorced</option>
                  </select>
                  {(l.startDate || l.endDate) && (
                    <small>
                      {formatDate(l.startDate) || '?'}
                      {l.endDate && ` – ${formatDate(l.endDate)}`}
                    </small>
                  )}
                </span>,
                () => onCommit(removePartnerLink(tree, l.id)),
              );
            })}
          </ul>
        ) : (
          <p className="muted empty">No partners recorded.</p>
        )}
      </section>

      <section className="rel-section">
        <h3>Children</h3>
        {children.length ? (
          <ul>{children.map((id) => personLink(id, null, () => onCommit(removeParentLink(tree, personId, id))))}</ul>
        ) : (
          <p className="muted empty">No children recorded.</p>
        )}
      </section>

      {siblings.length > 0 && (
        <section className="rel-section">
          <h3>Siblings</h3>
          <ul>{siblings.map((s) => personLink(s.id, s.half ? <span className="tag">half</span> : null))}</ul>
        </section>
      )}

      <section className="rel-section link-existing">
        <h3>Link an existing person</h3>
        <div className="link-row">
          <select aria-label="Relationship to link" value={linkRel} onChange={(e) => { setLinkRel(e.target.value as typeof linkRel); setLinkError(null); }}>
            <option value="parent">as parent</option>
            <option value="partner">as partner</option>
            <option value="child">as child</option>
          </select>
          <select aria-label="Person to link" value={linkTarget} onChange={(e) => { setLinkTarget(e.target.value); setLinkError(null); }}>
            <option value="">Choose…</option>
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {fullName(o)} {lifespan(o.birthDate, o.deathDate, o.living) && `(${lifespan(o.birthDate, o.deathDate, o.living)})`}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-small" onClick={doLink} disabled={!linkTarget}>
            <Icon name="link" size={15} /> Link
          </button>
        </div>
        {linkError && <p className="field-error" role="alert">{linkError}</p>}
      </section>
    </aside>
  );
}
