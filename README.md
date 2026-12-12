# Kinfold — family tree builder

A local, backend-free family tree editor. Vite + React + TypeScript, drawn in plain SVG, laid out with ELK.js.

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest: layout, relationship calculator, GEDCOM round-trip
npm run build
```

## Using it
- **Select** a card by clicking it (or Tab to it and press Enter) to open the details panel.
- **Hover** (or select) a card for quick-add buttons: parent (top), partner (right), child (bottom), sibling (left).
- **Pan** by dragging, **zoom** with the wheel or a pinch; the bottom-right buttons zoom, fit, and center.
- **Keyboard:** arrow keys move between relatives, `/` focuses search, `Ctrl+Z` / `Ctrl+Y` undo and redo, `Esc` closes the panel.
- **Home person** (gold ring) is the reference for relationship labels. "View from here" re-roots the view; the ▲/▼ selectors set how many generations show above and below.
- **File menu:** JSON and GEDCOM import/export, PNG and SVG export of the tree on screen, load the sample family, start a new tree.

Data autosaves to `localStorage`. Photos are stored as small data URLs; export JSON to keep a backup.

## Code map
| File | What it does |
| --- | --- |
| `src/layout.ts` | Pure layout: visible generations → partner units → families → ELK → boxes and connector paths |
| `src/relationship.ts` | Kinship labels ("2nd cousin once removed", half/step/in-law) |
| `src/gedcom.ts` | GEDCOM 5.5.1 import/export (INDI, FAM, NAME, SEX, BIRT, DEAT, MARR, DIV, NOTE) |
| `src/model.ts` | Data queries, validation and immutable mutations |
| `src/store.ts` | Undo/redo history and persistence |
| `src/sample.ts` | Fictional 4-generation sample family |

### GEDCOM notes
Gender "other", partnership dates of unmarried couples, and co-parents who aren't partners use underscore tags (`_GENDER`, `_PART`, `_END`, `_UNLINKED`). Other programs ignore them. Photos are not exported to GEDCOM. Imported date qualifiers such as `ABT` and `BEF` are dropped.
