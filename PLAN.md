# Plan: Org Map (Kinfold)

## 1. Goal & Scope
- **Objective:** Kinfold is a local, backend-free family tree editor (Vite + React 19 + TypeScript, drawn in plain SVG, laid out with ELK.js). It lets one person build, browse and exchange a family tree without an account or a server.
- **In Scope (built):**
  - Person cards with quick-add (parent, partner, child, sibling), a details side panel and form validation
  - Optional "Goes by" name (shown instead of the first name) and "Lives in" residence for living people
  - Place fields with suggestions from the tree and an opt-in online lookup (cities, states, countries)
  - Layout across generations: partner units, child buses, ▲/▼ generation limits, "View from here" re-rooting
  - Relationship labels relative to the home person (cousins and removals, half, step, in-law; "-in-law" only for marriages, otherwise e.g. "son's partner", "ex-wife's brother")
  - Pan, zoom, fit and center; keyboard navigation; search (`/`) by name, "goes by", maiden name or residence; undo and redo (`Ctrl+Z` / `Ctrl+Y`, 100 steps)
  - JSON and GEDCOM 5.5.1 import and export; PNG and SVG export; a sample family; autosave to `localStorage`
- **Out of Scope:** a backend, accounts, sync or sharing; collaborative editing; storing photos as files or exporting them to GEDCOM; keeping GEDCOM date qualifiers (`ABT`, `BEF`); org-chart or other non-family data models.

## 2. Architecture & File Map
| File | Role |
| --- | --- |
| `src/types.ts` | `Person` (incl. optional `goesBy`, `residence`), `ParentChildLink`, `PartnerLink` (`married` / `divorced` / `partner`), `FamilyTree` (version 1) |
| `src/model.ts` | Queries (`parentsOf`, `childrenOf`, …), `displayFirstName` / `fullName`, `validatePerson`, `normalizeTree`, immutable mutations |
| `src/store.ts` | `useFamilyStore`: reducer with undo/redo history; debounced (250 ms) save to `localStorage` key `kinfold.tree.v1` |
| `src/layout.ts` | Pure pipeline: visible generations → partner units → families → ELK layered layout → boxes and connector paths |
| `src/relationship.ts` | Kinship labels |
| `src/gedcom.ts` | GEDCOM import/export (`NICK` for goes-by, `RESI` for residence), with underscore tags `_GENDER`, `_PART`, `_END`, `_UNLINKED` |
| `src/dates.ts` | Partial ISO dates (`1932`, `1932-05`, `1932-05-14`) |
| `src/places.ts` | Place suggestions from the tree; opt-in online lookup via Photon (`photon.komoot.io`), setting in `localStorage` key `kinfold.placeLookup.v1` |
| `src/exportImage.ts` | PNG and SVG export of the tree on screen |
| `src/sample.ts` | Fictional 4-generation sample family |
| `src/App.tsx` | App shell: wires store, layout, menus and panels |
| `src/components/` | `TreeCanvas`, `PersonCard`, `PersonForm`, `PlaceInput`, `SidePanel`, `SearchBox`, `Menu`, `Dialog`, `Icon` |
| `src/__tests__/` | Vitest suites for layout, relationships, the GEDCOM round trip, places and search |

**Key Decisions:**
- No backend. All state lives in the browser, and JSON export is the backup path.
- Plain SVG instead of a canvas or graph library, so cards stay accessible (Tab and Enter) and export as SVG cleanly.
- ELK's layered algorithm with generations pinned to rows; Kinfold's own code handles partner grouping and connectors.
- Layout, kinship and GEDCOM logic stay pure and UI-free, so each can be unit-tested on its own.
- Place fields suggest places already in the tree. Online lookup (Photon, OpenStreetMap data) offers only cities, states and countries, labelled "City, State, Country"; it is off by default and turned on from the place dropdown, because it sends typed text to an outside server. It is the app's only network call and must stay optional.
- Residence belongs to living people only: `upsertPerson` drops it when someone is marked as dead, and search and place suggestions ignore it for the dead.
- History is whole-tree snapshots (immutable updates), capped at 100.

## 3. Execution Phases
### Phase 1: Baseline (done)
- [x] Data model, store, layout, relationships, GEDCOM, UI
- [x] **Verify:** `npm test` → 3 files, 45 tests passing; `npm run build` → succeeds (checked 2026-12-12)

### Phase 1b: People and places (done)
- [x] Residence ("Lives in") for living people, in the form, panel, search and GEDCOM (`RESI`)
- [x] Place suggestions from the tree; opt-in Photon lookup limited to cities, states and countries
- [x] "Goes by" name on cards, panel, search and GEDCOM (`NICK`)
- [x] "-in-law" labels only for marriages; partners and ex-partners spelled out
- [x] **Verify:** `npm test` → 5 files, 61 tests passing; `npm run build` → succeeds (checked 2026-12-12)

### Phase 2: Bundle size (proposed)
- [ ] The build emits a single 1.76 MB chunk (548 kB gzipped), mostly `elkjs/lib/elk.bundled.js`. Run ELK in a Web Worker (`elk-api` + `elk-worker`) or lazy-load it with dynamic `import()`.
- [ ] **Verify:** `npm run build` shows no chunk over 500 kB in the main entry; `npm test` still passes; the tree lays out in `npm run dev`.

### Phase 3: Test coverage (proposed)
- [ ] Add a `PlaceInput` test for the lookup toggle and its aborted requests (`places.ts` and search are covered).
- [ ] Add Vitest suites for `model.ts` (mutations, `normalizeTree`, `validatePerson`), `store.ts` reducer (undo/redo, history cap) and `dates.ts`.
- [ ] **Verify:** `npm test` all passing.

### Phase 4: Lint (proposed, needs approval)
- [ ] There is no lint script yet. Adding ESLint means new dev dependencies (see constraints).
- [ ] **Verify:** `npm run build` and `npm run lint` with zero errors.

## 4. Constraints & Edge Cases
- Online place lookup must stay opt-in and fail quietly (offline, rate limits, errors) so tree suggestions keep working.
- `localStorage` quota: large photos can make saves fail. The app warns in the console and keeps working in memory; export JSON to keep the data.
- GEDCOM round trip: the underscore tags are ignored by other programs; photos and date qualifiers are lost.
- Partial dates must keep sorting and displaying correctly at year, month and day precision.
- Complex families (remarriage, half siblings, co-parents who aren't partners) must lay out without crossings where possible. Add layout tests for any new case.
- Do not add third-party dependencies without approval. Runtime dependencies are currently only `react`, `react-dom` and `elkjs`.
- The `FamilyTree` shape is versioned (`version: 1`). A breaking change needs a migration in `normalizeTree` so existing saved trees still load.

## 5. Progress Log & Blockers
- **2026-12-12:** Documented the current state. Tests (45/45) and build pass. Open items: the bundle-size warning; no lint setup; the repo had no commits yet.
- **2026-12-12 (later):** Committed the baseline, then added residence, place search with opt-in Photon lookup (simplified to city/state/country), "Goes by" names and marriage-only in-law labels. Tests 61/61 across 5 files; build passes with the same bundle-size warning.
- *Update this section after each phase with completed work, failed attempts, or open questions.*
