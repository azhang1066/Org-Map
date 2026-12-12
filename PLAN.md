# Plan: Org Map (Kinfold)

## 1. Goal & Scope
- **Objective:** Kinfold is a family tree editor (Vite + React 19 + TypeScript, drawn in plain SVG, laid out with ELK.js). It is moving from a local, backend-free app to shared trees: a family signs in, and everyone invited to a tree sees and edits the same tree, stored in Supabase (hosted Postgres, auth and file storage).
- **In Scope (built):**
  - Person cards with quick-add (parent, partner, child, sibling), a details side panel and form validation
  - Optional "Goes by" name (shown instead of the first name) and "Lives in" residence for living people
  - Place fields with suggestions from the tree and an opt-in online lookup (cities, states, countries)
  - Layout across generations: partner units, child buses, ▲/▼ generation limits, "View from here" re-rooting
  - Relationship labels relative to the home person (cousins and removals, half, step, in-law; "-in-law" only for marriages, otherwise e.g. "son's partner", "ex-wife's brother")
  - Pan, zoom, fit and center; keyboard navigation; search (`/`) by name, "goes by", maiden name or residence; undo and redo (`Ctrl+Z` / `Ctrl+Y`, 100 steps)
  - JSON and GEDCOM 5.5.1 import and export; PNG and SVG export; a sample family; autosave to IndexedDB, and (Chrome and Edge) to a JSON file the person picks
- **In Scope (planned):**
  - Accounts (Supabase Auth, email sign-in link) and any number of trees per account
  - Sharing a tree by invite link; every member can view, edit and invite (no roles)
  - Each edit saved to the server as it happens; other members' edits show up on reload
  - Photos in Supabase Storage instead of inside the tree data
  - Moving an existing browser-stored tree into an account
- **Out of Scope:** offline editing; live updates while a tree is open; roles or per-person permissions; merging edits to the same field (the later save asks before overwriting); self-hosting; storing photos in GEDCOM; keeping GEDCOM date qualifiers (`ABT`, `BEF`); org-chart or other non-family data models.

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
| `src/components/` | `TreeCanvas`, `PersonCard`, `PersonForm` (incl. `resizePhoto`), `PlaceInput`, `SidePanel`, `SearchBox`, `Menu`, `Dialog`, `Icon` |
| `src/__tests__/` | Vitest suites for layout, relationships, the GEDCOM round trip, places and search |

**Planned files:**
| File | Role |
| --- | --- |
| `supabase/migrations/*.sql` | Schema, row-level security policies and RPC functions, applied with the Supabase CLI |
| `src/supabase.ts` | The Supabase client, from `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` (git-ignored by `*.local`) |
| `src/sync.ts` | `diffTrees(prev, next)` → row operations (pure), and `applyOps` that sends them in order |
| `src/remote.ts` | Load a tree from its rows; create a tree from a `FamilyTree` (import, sample, upload of a local tree) |
| `src/photos.ts` | Upload, signed URLs and inlining photos for JSON export |
| `src/components/SignIn.tsx`, `TreePicker.tsx`, `ShareDialog.tsx` | Sign-in screen, list of the person's trees, invite link |

**Schema (planned):** every table is keyed by `tree_id` plus the app's existing text ids, so trees imported from JSON keep their ids.
| Table | Columns |
| --- | --- |
| `trees` | `id uuid`, `name`, `created_by → auth.users`, `created_at` |
| `tree_members` | `tree_id`, `user_id`, `home_person_id` (each member's own home person), `joined_at`; PK (`tree_id`, `user_id`) |
| `people` | PK (`tree_id`, `id`); one column per `Person` field; `photo_path`; `version int`, `updated_at`, `updated_by` |
| `parent_child` | PK (`tree_id`, `parent_id`, `child_id`); FKs to `people` with `on delete cascade` |
| `partners` | PK (`tree_id`, `id`); `a`, `b` (FKs to `people`, cascade), `type`, `start_date`, `end_date`; `version`, `updated_at`, `updated_by` |
| `tree_invites` | `token` (random), `tree_id`, `created_by`, `expires_at` |

**Access rule:** one row-level security policy per table: a row is readable and writable only by users in `tree_members` for its `tree_id`. Joining goes through a `security definer` function `accept_invite(token)`; creating a tree goes through `create_tree(name)`, which also adds the creator as a member. Storage bucket `photos` is private, with paths `{tree_id}/{person_id}/{uuid}.webp` and the same membership rule.

**Key Decisions:**
- Supabase (hosted) over self-hosting: auth, HTTPS, backups and patching are handled for us, and the data is personal information about living people. It is plain Postgres, so the schema can move to another Postgres host later. PocketBase on a VPS is the fallback if self-hosting becomes a goal.
- Online only. The tree loads from the server on open and on "Reload"; there is no offline queue and no live subscription.
- The in-memory `FamilyTree` and the immutable mutations in `model.ts` stay as they are. After every commit, undo or redo, `diffTrees(prev, next)` turns the change into row operations (upsert or delete of people, links and partners). Undo and redo therefore sync like any other edit, and layout, kinship and GEDCOM code don't change.
- Overwrite protection: updates to `people` and `partners` send the `version` they were loaded with (`update … where version = $loaded`). If no row matches, someone else changed it: the person sees both versions and chooses which to keep, and nothing is overwritten silently.
- The home person is per member (`tree_members.home_person_id`), because "Mum" and relationship labels depend on who is looking.
- No roles: every member can edit and invite. Only the tree's creator can delete the tree or remove members.
- Plain SVG instead of a canvas or graph library, so cards stay accessible (Tab and Enter) and export as SVG cleanly.
- ELK's layered algorithm with generations pinned to rows; Kinfold's own code handles partner grouping and connectors.
- Layout, kinship, GEDCOM and diff logic stay pure and UI-free, so each can be unit-tested on its own.
- Place fields suggest places already in the tree. Online lookup (Photon, OpenStreetMap data) offers only cities, states and countries, labelled "City, State, Country"; it is off by default and turned on from the place dropdown, because it sends typed text to an outside server. Apart from Supabase it stays the only network call, and it stays optional.
- Residence belongs to living people only: `upsertPerson` drops it when someone is marked as dead, and search and place suggestions ignore it for the dead.
- History is whole-tree snapshots (immutable updates), capped at 100, kept per browser session.

## 3. Execution Phases
### Phase 1: Test coverage (safety net for the store rewrite)
- [ ] Add Vitest suites for `model.ts` (mutations, `normalizeTree`, `validatePerson`), the `store.ts` reducer (undo/redo, history cap) and `dates.ts`.
- [ ] Add a `PlaceInput` test for the lookup toggle and its aborted requests.
- [ ] **Verify:** `npm test` all passing.

### Phase 2: Supabase project and schema
- [ ] Create the Supabase project; add `@supabase/supabase-js` (approved runtime dependency) and the Supabase CLI (`npx supabase`, dev only).
- [ ] Write the migration: tables, FKs with cascade, `version` / `updated_at` triggers, RLS policies, `create_tree`, `accept_invite`, the private `photos` bucket and its policies.
- [ ] Add `src/supabase.ts` and `.env.example` (URL and anon key only; the service key never goes in the client or the repo).
- [ ] **Verify:** `npx supabase db reset` applies cleanly on a local stack (needs Docker); a SQL or script test with two users shows user B can't read, write or upload to user A's tree until B accepts an invite.

### Phase 3: Sign-in and tree picker
- [ ] `SignIn`: email sign-in link (Supabase Auth); sign-out in the File menu; keep the session across reloads.
- [ ] `TreePicker`: list the person's trees, create one (empty or sample), rename, delete (creator only); open the last-used tree on start.
- [ ] `remote.ts`: load a tree's rows into a `FamilyTree`; the home person comes from `tree_members`.
- [ ] **Verify:** sign in on two browsers as different users; each sees only their own trees; reload keeps the session.

### Phase 4: Saving edits to the server
- [ ] `diffTrees(prev, next)` in `sync.ts` with unit tests: add, edit and delete a person; add and remove parent and partner links; delete a person with links (one delete, links cascade); undo and redo.
- [ ] `useFamilyStore` sends the operations for each commit, undo and redo, in order, one batch at a time; `setHome` writes `tree_members.home_person_id`.
- [ ] Version check on `people` and `partners` updates; on a mismatch, a dialog shows "theirs" and "yours" and the person picks one.
- [ ] Save state in the subbar ("Saving…", "Saved", "Couldn't save, Retry"). Failed operations stay queued in memory and the edit stays on screen; warn on leaving the page while anything is unsaved.
- [ ] Add a "Reload" button in the subbar that fetches the tree again (asks first if anything is unsaved).
- [ ] **Verify:** `npm test`; two browsers on one tree: an edit in A shows in B after Reload; editing the same person in both raises the dialog in the later one; going offline in dev tools shows Retry and nothing is lost when it comes back.

### Phase 5: Photos in storage
- [ ] Replace `Person.photo` (data URL) with `photoPath`; `resizePhoto` outputs WebP at about 800 px, uploaded to `photos/{tree_id}/{person_id}/{uuid}.webp`; delete the old file on replace or remove.
- [ ] Show photos through signed URLs, cached per session; cards, side panel and PNG/SVG export use them.
- [ ] JSON export inlines photos as data URLs, so the file stays self-contained; JSON import uploads them.
- [ ] **Verify:** add, replace and remove a photo, then reload and check the other browser; a JSON export and re-import into a new tree keeps the photos; a non-member can't fetch a photo URL.

### Phase 6: Sharing by invite link
- [ ] `ShareDialog`: create an invite link (random token, expires in 7 days), copy it, list current members; the creator can remove members; anyone can leave a tree.
- [ ] Opening `/?invite=<token>` signs the person in if needed, calls `accept_invite`, and opens the tree.
- [ ] **Verify:** user B joins by link and can edit; an expired or invalid token shows an error; after B is removed, B's Reload no longer shows the tree.

### Phase 7: Moving off browser storage
- [ ] On first sign-in, if IndexedDB holds a tree (or the old `localStorage` key), offer "Upload this tree to your account" via `remote.ts`; keep the local copy until the upload is confirmed, then remove it.
- [ ] Remove the IndexedDB tree autosave (`persist.ts` tree functions, `requestPersistence`) and the linked file autosave (`fileSave.ts` and its File menu items). JSON export stays as the backup path.
- [ ] JSON / GEDCOM import and "Load sample" create a new tree instead of replacing the open one.
- [ ] Update README.md: no longer backend-free; sign-in, sharing, Supabase setup and `.env.local`.
- [ ] **Verify:** a browser with an old local tree uploads it intact, including photos; `npm run build` has no references to `fileSave`; `npm test` passes.

### Phase 8: Deploy
- [ ] Host the static build (Netlify, Vercel, Cloudflare Pages or GitHub Pages); set the env vars; add the site URL to Supabase Auth's redirect URLs.
- [ ] Configure Supabase Auth email (custom SMTP if the built-in sender's limits are too low for the family).
- [ ] Add a short privacy note: what is stored, who can see a tree, how to delete it.
- [ ] **Verify:** sign in and invite on the deployed site from a phone and a desktop.

### Phase 9: Bundle size
- [ ] The build emits a single 1.76 MB chunk (548 kB gzipped), mostly `elkjs/lib/elk.bundled.js`. Run ELK in a Web Worker (`elk-api` + `elk-worker`) or lazy-load it with dynamic `import()`.
- [ ] **Verify:** `npm run build` shows no chunk over 500 kB in the main entry; `npm test` still passes; the tree lays out in `npm run dev`.

### Phase 10: Lint (needs approval)
- [ ] There is no lint script yet. Adding ESLint means new dev dependencies (see constraints).
- [ ] **Verify:** `npm run build` and `npm run lint` with zero errors.

## 4. Constraints & Edge Cases
- Never write over someone else's change without asking: every update to a person or partner link checks its `version`.
- Operations must reach the server in the order they were made (e.g. add a person before linking them); a failed operation blocks the ones after it until Retry succeeds.
- Deleting a person relies on FK cascades for their links; `diffTrees` must not also send link deletes that then fail.
- An edit that refers to someone another member already deleted fails on the FK: tell the person and offer Reload.
- RLS must cover every table and the photo bucket; the anon key is public by design, so the policies are the only protection. Never ship the service-role key to the client.
- Online place lookup must stay opt-in and fail quietly (offline, rate limits, errors) so tree suggestions keep working.
- GEDCOM round trip: the underscore tags are ignored by other programs; photos and date qualifiers are lost.
- Partial dates must keep sorting and displaying correctly at year, month and day precision.
- Complex families (remarriage, half siblings, co-parents who aren't partners) must lay out without crossings where possible. Add layout tests for any new case.
- Do not add third-party dependencies without approval. Runtime dependencies are `react`, `react-dom`, `elkjs`, and (approved for Phase 2) `@supabase/supabase-js`.
- The `FamilyTree` shape is versioned (`version: 1`). A breaking change (such as `photo` → `photoPath`) needs a migration in `normalizeTree` so old JSON exports still import. Schema changes go in a new SQL migration, never by editing an applied one.

## 5. Known Gaps & Risks
- **Supabase free tier:** free projects may be paused after a period of inactivity, and database and storage sizes are capped. Check current terms before launch; a family tree can sit unused for weeks, so plan for the paid plan or a scheduled keep-alive.
- **Online only:** with no connection the tree can't be opened, and edits made while offline wait in memory until Retry succeeds; closing the tab loses them.
- **Stale views:** with no live updates, a member works on what they loaded. The version check stops overwrites of the same person, but someone may add a person another member just added (duplicates).
- **Undo across members:** undo reverts your own last change by writing the earlier version; if someone else changed that person since, it goes through the version-check dialog.
- **Privacy:** trees hold names, dates and residences of living people. An invite link works for anyone who has it until it expires; members can export everything.
- **Supabase dependency:** an outage or pricing change affects every user; JSON export is the escape hatch.
- **Bundle size:** the main chunk is 1.76 MB (548 kB gzipped), mostly ELK, and `@supabase/supabase-js` adds to it (Phase 9).
- **Untested code:** `model.ts`, the `store.ts` reducer, `dates.ts` and `PlaceInput` have no tests yet (Phase 1).
- **No lint:** nothing checks the code beyond the TypeScript build (Phase 10).
- **Photon dependency:** online lookup uses a free public service with no key or service guarantee. It may rate-limit, change or shut down; the app then falls back to suggestions from the tree.
- **GEDCOM fidelity:** exports drop photos and date qualifiers, and other programs ignore Kinfold's underscore tags, so a round trip through another program can lose gender, partner type, end dates and unlinked people.
