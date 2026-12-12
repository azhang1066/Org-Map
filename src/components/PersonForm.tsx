import { useId, useMemo, useState } from 'react';
import {
  blankPerson,
  defaultOtherParent,
  fullName,
  initials,
  oppositeGender,
  parentsOf,
  partnersOf,
  validatePerson,
  type AddOptions,
  type PersonErrors,
  type Relation,
} from '../model';
import { isValidDate, compareDates } from '../dates';
import { knownPlaces } from '../places';
import type { FamilyTree, Gender, PartnerType, Person } from '../types';
import { PlaceInput } from './PlaceInput';

export type FormMode =
  | { kind: 'edit'; personId: string }
  | { kind: 'add'; relation: Relation; anchorId: string }
  | { kind: 'first' };

interface Props {
  tree: FamilyTree;
  mode: FormMode;
  onSubmit: (person: Person, opts: AddOptions) => string | null;
  onCancel: () => void;
}

const GENDERS: { value: Gender; label: string }[] = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'unknown', label: 'Unknown' },
];

const TITLES: Record<Relation, string> = {
  parent: 'Add a parent',
  partner: 'Add a partner',
  child: 'Add a child',
  sibling: 'Add a sibling',
};

async function resizePhoto(file: File, size = 192): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('Not an image'));
      img.src = url;
    });
    const s = Math.min(img.width, img.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function initialPerson(tree: FamilyTree, mode: FormMode): Person {
  if (mode.kind === 'edit') return { ...tree.people[mode.personId] };
  if (mode.kind === 'first') return blankPerson();
  const anchor = tree.people[mode.anchorId];
  switch (mode.relation) {
    case 'parent': {
      const existing = parentsOf(tree, mode.anchorId).map((id) => tree.people[id]);
      const gender = existing.length ? oppositeGender(existing[0].gender) : 'unknown';
      return blankPerson({ gender, lastName: gender === 'female' ? '' : anchor.maidenName || anchor.lastName });
    }
    case 'partner':
      return blankPerson({ gender: oppositeGender(anchor.gender) });
    case 'child':
    case 'sibling':
      return blankPerson({ lastName: mode.relation === 'sibling' ? anchor.maidenName || anchor.lastName : anchor.lastName });
  }
}

export function PersonForm({ tree, mode, onSubmit, onCancel }: Props) {
  const uid = useId();
  const [p, setP] = useState<Person>(() => initialPerson(tree, mode));
  const [errors, setErrors] = useState<PersonErrors>({});
  const [linkError, setLinkError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const anchorId = mode.kind === 'add' ? mode.anchorId : null;
  const relation = mode.kind === 'add' ? mode.relation : null;
  const anchor = anchorId ? tree.people[anchorId] : null;
  const anchorParents = useMemo(() => (anchorId ? parentsOf(tree, anchorId) : []), [tree, anchorId]);
  const places = useMemo(() => knownPlaces(tree), [tree]);
  const anchorPartners = useMemo(() => (anchorId ? partnersOf(tree, anchorId) : []), [tree, anchorId]);

  const [otherParent, setOtherParent] = useState<string>(() => (anchorId ? (defaultOtherParent(tree, anchorId) ?? '') : ''));
  const [partnerWithExisting, setPartnerWithExisting] = useState(true);
  const [partnerType, setPartnerType] = useState<PartnerType>('married');
  const [partnerStart, setPartnerStart] = useState('');
  const [partnerEnd, setPartnerEnd] = useState('');
  const [siblingShare, setSiblingShare] = useState<string>('all');

  const set = <K extends keyof Person>(key: K, value: Person[K]) => {
    setP((cur) => ({ ...cur, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const id = (s: string) => `${uid}-${s}`;
  const title =
    mode.kind === 'edit' ? `Edit ${fullName(tree.people[mode.personId])}` : mode.kind === 'first' ? 'Start a new tree' : TITLES[mode.relation];

  const showPartnerFields = relation === 'partner' || (relation === 'parent' && anchorParents.length === 1 && partnerWithExisting);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validatePerson(p);
    setErrors(errs);
    let partnerErr: string | null = null;
    if (showPartnerFields) {
      if (!isValidDate(partnerStart) || !isValidDate(partnerEnd)) partnerErr = 'Relationship dates must be YYYY, YYYY-MM or YYYY-MM-DD.';
      else if (partnerStart && partnerEnd && compareDates(partnerEnd, partnerStart) < 0) partnerErr = 'The relationship must end after it starts.';
    }
    setLinkError(partnerErr);
    if (Object.values(errs).some(Boolean) || partnerErr) return;
    const opts: AddOptions = {
      otherParentId: otherParent || null,
      partnerWithExistingParent: partnerWithExisting,
      partnerType,
      partnerStart: partnerStart || undefined,
      partnerEnd: partnerEnd || undefined,
      siblingParents: siblingShare === 'all' ? anchorParents : [siblingShare],
    };
    const err = onSubmit(
      {
        ...p,
        firstName: p.firstName.trim(),
        goesBy: p.goesBy?.trim(),
        lastName: p.lastName.trim(),
        maidenName: p.maidenName?.trim(),
        birthPlace: p.birthPlace?.trim(),
        deathPlace: p.deathPlace?.trim(),
        residence: p.residence?.trim(),
      },
      opts,
    );
    if (err) setLinkError(err);
  };

  const field = (key: keyof Person, label: string, input: React.ReactNode, hint?: string) => (
    <div className={`field${errors[key] ? ' has-error' : ''}`}>
      <label htmlFor={id(key)}>{label}</label>
      {input}
      {errors[key] ? (
        <p className="field-error" id={id(`${key}-err`)} role="alert">
          {errors[key]}
        </p>
      ) : (
        hint && <p className="field-hint">{hint}</p>
      )}
    </div>
  );

  const textInput = (key: 'firstName' | 'goesBy' | 'lastName' | 'maidenName', autoFocus = false, disabled = false) => (
    <input
      id={id(key)}
      type="text"
      value={p[key] ?? ''}
      onChange={(e) => set(key, e.target.value)}
      autoFocus={autoFocus}
      disabled={disabled}
      aria-invalid={Boolean(errors[key])}
      aria-describedby={errors[key] ? id(`${key}-err`) : undefined}
      autoComplete="off"
    />
  );

  const placeInput = (key: 'birthPlace' | 'deathPlace' | 'residence') => (
    <PlaceInput
      id={id(key)}
      value={p[key] ?? ''}
      onChange={(v) => set(key, v)}
      known={places}
      invalid={Boolean(errors[key])}
      describedBy={errors[key] ? id(`${key}-err`) : undefined}
    />
  );

  const dateInput = (key: 'birthDate' | 'deathDate', disabled = false) => (
    <input
      id={id(key)}
      type="text"
      inputMode="numeric"
      placeholder="YYYY-MM-DD"
      value={p[key] ?? ''}
      onChange={(e) => set(key, e.target.value)}
      disabled={disabled}
      aria-invalid={Boolean(errors[key])}
      aria-describedby={errors[key] ? id(`${key}-err`) : undefined}
    />
  );

  return (
    <form className="dialog-body person-form" onSubmit={submit} noValidate>
      <h2>{title}</h2>
      {anchor && (
        <p className="form-context">
          {relation === 'partner' && <>Partner of <strong>{fullName(anchor)}</strong></>}
          {relation === 'parent' && <>Parent of <strong>{fullName(anchor)}</strong></>}
          {relation === 'child' && <>Child of <strong>{fullName(anchor)}</strong></>}
          {relation === 'sibling' && <>Sibling of <strong>{fullName(anchor)}</strong></>}
        </p>
      )}

      <div className="form-grid">
        {field('firstName', 'First name', textInput('firstName', true))}
        {field('goesBy', 'Goes by', textInput('goesBy'), 'Shown instead of the first name, e.g. "Bob"')}
        {field('lastName', 'Last name', textInput('lastName'))}
        {field('maidenName', 'Birth surname (if different)', textInput('maidenName'))}
        <fieldset className="field gender-field">
          <legend>Gender</legend>
          <div className="segmented">
            {GENDERS.map((g) => (
              <label key={g.value} className={`seg g-${g.value}${p.gender === g.value ? ' is-on' : ''}`}>
                <input type="radio" name={id('gender')} value={g.value} checked={p.gender === g.value} onChange={() => set('gender', g.value)} />
                {g.label}
              </label>
            ))}
          </div>
        </fieldset>
        {field('birthDate', 'Birth date', dateInput('birthDate'), 'YYYY, YYYY-MM or YYYY-MM-DD')}
        {field('birthPlace', 'Birth place', placeInput('birthPlace'))}
        <div className="field field-wide checkbox-field">
          <label>
            <input type="checkbox" checked={p.living} onChange={(e) => set('living', e.target.checked)} /> Living
          </label>
        </div>
        {p.living && field('residence', 'Lives in', placeInput('residence'), 'Town or city, e.g. Leeds, England')}
        {!p.living && (
          <>
            {field('deathDate', 'Death date', dateInput('deathDate'), 'Must be after the birth date')}
            {field('deathPlace', 'Death place', placeInput('deathPlace'))}
          </>
        )}
        {p.living && errors.deathDate && <p className="field-error field-wide" role="alert">{errors.deathDate}</p>}

        <div className="field field-wide photo-field">
          <span className="label-like">Photo</span>
          <div className="photo-row">
            <span className={`photo-preview g-${p.gender}`}>
              {p.photo ? <img src={p.photo} alt="" /> : <span>{initials(p)}</span>}
            </span>
            <label className="btn btn-small">
              {p.photo ? 'Replace photo' : 'Choose photo'}
              <input
                type="file"
                accept="image/*"
                className="visually-hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    set('photo', await resizePhoto(file));
                    setPhotoError(null);
                  } catch {
                    setPhotoError('That file could not be read as an image.');
                  }
                }}
              />
            </label>
            {p.photo && (
              <button type="button" className="btn btn-small btn-ghost" onClick={() => set('photo', undefined)}>
                Remove
              </button>
            )}
          </div>
          {photoError && <p className="field-error" role="alert">{photoError}</p>}
        </div>

        <div className="field field-wide">
          <label htmlFor={id('notes')}>Notes</label>
          <textarea id={id('notes')} rows={3} value={p.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
        </div>
      </div>

      {/* Relation-specific options */}
      {relation === 'child' && anchor && (
        <div className="field relation-box">
          <label htmlFor={id('other')}>Other parent</label>
          <select id={id('other')} value={otherParent} onChange={(e) => setOtherParent(e.target.value)}>
            {anchorPartners.map((pid) => (
              <option key={pid} value={pid}>
                {fullName(tree.people[pid])}
              </option>
            ))}
            <option value="">Unknown / not recorded</option>
          </select>
        </div>
      )}
      {relation === 'parent' && anchorParents.length === 1 && (
        <div className="field relation-box checkbox-field">
          <label>
            <input type="checkbox" checked={partnerWithExisting} onChange={(e) => setPartnerWithExisting(e.target.checked)} /> Partner of{' '}
            {fullName(tree.people[anchorParents[0]])}
          </label>
        </div>
      )}
      {relation === 'sibling' && anchorParents.length > 0 && (
        <div className="field relation-box">
          <label htmlFor={id('share')}>Shares parents</label>
          <select id={id('share')} value={siblingShare} onChange={(e) => setSiblingShare(e.target.value)}>
            <option value="all">{anchorParents.map((x) => fullName(tree.people[x])).join(' & ')}</option>
            {anchorParents.length > 1 &&
              anchorParents.map((x) => (
                <option key={x} value={x}>
                  Only {fullName(tree.people[x])} (half-sibling)
                </option>
              ))}
          </select>
        </div>
      )}
      {showPartnerFields && (
        <div className="relation-box form-grid">
          <div className="field">
            <label htmlFor={id('ptype')}>Relationship</label>
            <select id={id('ptype')} value={partnerType} onChange={(e) => setPartnerType(e.target.value as PartnerType)}>
              <option value="married">Married</option>
              <option value="partner">Partners</option>
              <option value="divorced">Divorced</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor={id('pstart')}>{partnerType === 'partner' ? 'Since' : 'Married on'}</label>
            <input id={id('pstart')} type="text" placeholder="YYYY-MM-DD" value={partnerStart} onChange={(e) => setPartnerStart(e.target.value)} />
          </div>
          {partnerType !== 'married' && (
            <div className="field">
              <label htmlFor={id('pend')}>{partnerType === 'divorced' ? 'Divorced on' : 'Ended'}</label>
              <input id={id('pend')} type="text" placeholder="YYYY-MM-DD" value={partnerEnd} onChange={(e) => setPartnerEnd(e.target.value)} />
            </div>
          )}
        </div>
      )}

      {linkError && (
        <p className="field-error form-error" role="alert">
          {linkError}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          {mode.kind === 'edit' ? 'Save changes' : mode.kind === 'first' ? 'Create tree' : 'Add person'}
        </button>
      </div>
    </form>
  );
}
