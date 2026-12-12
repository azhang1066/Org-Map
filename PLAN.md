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
  - JSON and GEDCOM 5.5.1 import and export; PNG and SVG export; a sample family; autosave to IndexedDB, and (Chrome and Edge) to a JSON file the person picks
- **Out of Scope:** a backend, accounts, sync or sharing; collaborative editing; storing photos as files or exporting them to GEDCOM; keeping GEDCOM date qualifiers (`ABT`, `BEF`); org-chart or other non-family data models.

## 2. Architecture & File Map
| File | Role |
| --- | --- |
| `src/types.ts` | `Person` (incl. optional `goesBy`, `residence`), `ParentChildLink`, `PartnerLink` (`married` / `divorced` / `partner`), `FamilyTree` (version 1) |
| `src/model.ts` | Queries (`parentsOf`, `childrenOf`, …), `displayFirstName` / `fullName`, `validatePerson`, `normalizeTree`, immutable mutations |
| `src/store.ts` | `useFamilyStore`: reducer with undo/redo history; debounced (250 ms) save via `persist.ts`; asks for persistent storage on the first edit |
| `src/persist.ts` | IndexedDB (database `kinfold`, store `kv`, key `tree`); `loadTree` runs before the first render and moves a tree from the old `localStorage` key `kinfold.tree.v1` |
| `src/fileSave.ts` | `useFileSave`: autosave to a picked file (File System Access API); handle kept in IndexedDB key `file`; reconnect after restart; detects outside changes by `lastModified` |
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
- Storage: IndexedDB plus `navigator.storage.persist()`, so photos fit and the browser doesn't evict the tree. Where supported, a linked JSON file is the durable copy: Save to file / Open file / Stop saving to file in the File menu. Starting a new tree or loading the sample stops saving to the file, so the file keeps the old tree. If the file changed outside Kinfold, the person chooses which version to keep.
- History is whole-tree snapshots (immutable updates), capped at 100.

## 3. Execution Phases
### Phase 1: Bundle size (proposed)
- [ ] The build emits a single 1.76 MB chunk (548 kB gzipped), mostly `elkjs/lib/elk.bundled.js`. Run ELK in a Web Worker (`elk-api` + `elk-worker`) or lazy-load it with dynamic `import()`.
- [ ] **Verify:** `npm run build` shows no chunk over 500 kB in the main entry; `npm test` still passes; the tree lays out in `npm run dev`.

### Phase 2: Test coverage (proposed)
- [ ] Add a `PlaceInput` test for the lookup toggle and its aborted requests (`places.ts` and search are covered).
- [ ] Add Vitest suites for `model.ts` (mutations, `normalizeTree`, `validatePerson`), `store.ts` reducer (undo/redo, history cap) and `dates.ts`.
- [ ] **Verify:** `npm test` all passing.

### Phase 3: Lint (proposed, needs approval)
- [ ] There is no lint script yet. Adding ESLint means new dev dependencies (see constraints).
- [ ] **Verify:** `npm run build` and `npm run lint` with zero errors.

## 4. Constraints & Edge Cases
- Online place lookup must stay opt-in and fail quietly (offline, rate limits, errors) so tree suggestions keep working.
- If saving in the browser fails (quota, storage blocked), the app keeps working in memory and shows a warning in the subbar; a linked file or JSON export keeps the data.
- File autosave needs write permission again after a browser restart, and only a click can grant it, so the subbar shows "Reconnect" until then. Never write over a file that changed outside Kinfold without asking.
- GEDCOM round trip: the underscore tags are ignored by other programs; photos and date qualifiers are lost.
- Partial dates must keep sorting and displaying correctly at year, month and day precision.
- Complex families (remarriage, half siblings, co-parents who aren't partners) must lay out without crossings where possible. Add layout tests for any new case.
- Do not add third-party dependencies without approval. Runtime dependencies are currently only `react`, `react-dom` and `elkjs`.
- The `FamilyTree` shape is versioned (`version: 1`). A breaking change needs a migration in `normalizeTree` so existing saved trees still load.

## 5. Known Gaps & Risks
- **Data loss (Firefox and Safari):** these browsers lack the File System Access API, so the tree lives only in IndexedDB there. Clearing site data, a private window or another browser or device means no tree; exporting JSON is the only backup. In Chrome and Edge it is covered once the person saves to a file, but until then (or while the file waits for "Reconnect") changes are in the browser only.
- **File autosave is untested in automated tests:** the native pickers can't be driven headless; it was checked in Chrome with a stand-in file from the origin-private file system.
- **Bundle size:** the main chunk is 1.76 MB (548 kB gzipped), mostly ELK, which slows the first load (Phase 1).
- **Untested code:** `model.ts`, the `store.ts` reducer, `dates.ts` and `PlaceInput` have no tests, so regressions in mutations, undo/redo or date handling could go unnoticed (Phase 2).
- **No lint:** nothing checks the code beyond the TypeScript build (Phase 3).
- **Photon dependency:** online lookup uses a free public service with no key or service guarantee. It may rate-limit, change or shut down; the app then falls back to suggestions from the tree.
- **GEDCOM fidelity:** exports drop photos and date qualifiers, and other programs ignore Kinfold's underscore tags, so a round trip through another program can lose gender, partner type, end dates and unlinked people.
- **Single user:** no sync or sharing, so two copies of a tree drift apart and can't be merged.
