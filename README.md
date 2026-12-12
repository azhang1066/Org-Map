# Kinfold — family tree builder

A local, backend-free family tree editor. Vite + React + TypeScript, drawn in plain SVG, laid out with ELK.js.

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest: layout, relationships, GEDCOM round-trip, places, search
npm run build
```

## Using it
- **Select** a card by clicking it (or Tab to it and press Enter) to open the details panel.
- **Hover** (or select) a card for quick-add buttons: parent (top), partner (right), child (bottom), sibling (left).
- **Pan** by dragging, **zoom** with the wheel or a pinch; the bottom-right buttons zoom, fit, and center.
- **Search** (`/`) finds people by first name, "goes by" name, surname, maiden name, or where a living person lives.
- **Keyboard:** arrow keys move between relatives, `/` focuses search, `Ctrl+Z` / `Ctrl+Y` undo and redo, `Esc` closes the panel.
- **Home person** (gold ring) is the reference for relationship labels. "-in-law" is used only for marriages; for unmarried or divorced partners the label is spelled out ("son's partner", "ex-wife's brother"). "View from here" re-roots the view; the ▲/▼ selectors set how many generations show above and below.
- **Names:** an optional "Goes by" name replaces the first name on cards, in search and in labels; the panel still shows the first name.
- **Places:** birth, death and "Lives in" (living people only) fields suggest places already in the tree. From the place dropdown you can turn on online lookup, which suggests real cities, states and countries as "City, State, Country". It is off by default because it sends what you type to Photon (`photon.komoot.io`, OpenStreetMap data); it is the app's only network request.
- **File menu:** JSON and GEDCOM import/export, PNG and SVG export of the tree on screen, load the sample family, start a new tree.

Data autosaves to `localStorage`. Photos are stored as small data URLs; export JSON to keep a backup.

## Code map
| File | What it does |
| --- | --- |
| `src/layout.ts` | Pure layout: visible generations → partner units → families → ELK → boxes and connector paths |
| `src/relationship.ts` | Kinship labels ("2nd cousin once removed", half/step/in-law) |
| `src/gedcom.ts` | GEDCOM 5.5.1 import/export (INDI, FAM, NAME, NICK, SEX, BIRT, DEAT, RESI, MARR, DIV, NOTE) |
| `src/model.ts` | Data queries, display names, validation and immutable mutations |
| `src/places.ts` | Place suggestions from the tree, and the opt-in Photon lookup |
| `src/dates.ts` | Partial dates (`1932`, `1932-05`, `1932-05-14`) |
| `src/exportImage.ts` | PNG and SVG export |
| `src/components/` | UI: tree canvas, cards, forms, place input, side panel, search, menus |
| `src/store.ts` | Undo/redo history and persistence |
| `src/sample.ts` | Fictional 4-generation sample family |

### GEDCOM notes
Gender "other", partnership dates of unmarried couples, and co-parents who aren't partners use underscore tags (`_GENDER`, `_PART`, `_END`, `_UNLINKED`). Other programs ignore them. Photos are not exported to GEDCOM. Imported date qualifiers such as `ABT` and `BEF` are dropped. "Goes by" is written as `NICK`; residence as a `RESI` place, and on import the last `RESI` with a place becomes the residence of a living person.
