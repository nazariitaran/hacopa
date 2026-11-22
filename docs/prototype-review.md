# Prototype review

Status on 2026-11-22. The module-by-module check of the prototype (task M0-4, approach step 0.3).

The prototype is `opentui-test/poc-projecttui`, on OpenTUI 0.8.4. It is
reference material: this review takes code and test ideas from it, not requirements. File paths are
relative to its `src/`, test paths to its `tests/`.

- **Port:** the code moves with mechanical edits, listed with the tests that come with it.
- **Rewrite:** the behaviour is wanted and the code is not. The notes list behaviours worth a test.
- **Drop:** in neither v0.1 nor section 6 of the approach doc.
- **Keep for later:** serves an item in section 6 of the approach doc.

## Differences from section 4 of the approach doc

Every verdict section 4 gives stands. The review adds verdicts for the modules section 4 does not name,
for the user to accept into section 4:

1. **Port:** the docs tree; the search ranking, as the match order of the palette and the dependency
   picker; the clipboard service; the editor key bindings; the plan test fixture
   `spikes/plan-cells/plan-big.ts`.
2. **Rewrite:** the page block model, the clipboard keys, the theme and the icons.
3. **Drop:** the prototype's scripts and its other spikes.

The cell painter ports across two layers: its geometry and routing go to `core`, its painting and its
canvas to `tui`. The verdicts on the cell painter and the reader caret are provisional, finished after
the OpenTUI re-check (rows D1, D2).

## Verdicts

| Module group | Files | Lines | Section 4 | Verdict | Layer | Target | Reason |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Storage | `storage.ts`, `types.ts` | 793 | Rewrite | Rewrite | `store`, `service`, `core` | M1-6, M1-8 to M1-11; steps 4.1, 5.1 | JSONL files in the working directory, random string ids, one tag, three fixed statuses. |
| CLI | `cli/` | 1,163 | Rewrite | Rewrite | `cli` | M1-2, M1-12, M1-13; steps 4.9, 5.4, 7.3 | No `--json` errors, no error codes, unknown flags ignored, `-` cannot be a flag value. |
| App shell | `index.tsx`, `app.tsx` | 1,355 | Rewrite | Rewrite | `tui` | M2-1 to M2-5, M2-13 | One component holds every screen's state and key handling; no command registry or screen stack. |
| Views | `components/` without the three below | 2,441 | Rewrite | Rewrite | `tui` | M2-8 to M2-10, M3-2 to M3-8; steps 4.2, 4.4, 4.6 | Built without a widget kit, on the prototype's item model. |
| Page block views | `rich/` | 1,364 | Rewrite | Rewrite | `tui` | step 4.7; plan block 7.6 | Built on the prototype's block model and parser. |
| Markdown parser | `lib/markdown.ts` | 486 | Rewrite | Rewrite | `core` | step 4.3 | The rewrite is `spikes/markdown-parser/` in this repository. |
| Plan layout | `lib/plan.ts` | 237 | Port after review | Port | `core` | steps 7.4, 7.5 | Pure, no OpenTUI, file or store import; small domain edits. |
| Cell painter | `spike-cells/plan-cells.ts`, `canvas.ts` | 509 | Port after review | Port, provisional, finished after the OpenTUI re-check (rows D1, D2) | `core` (geometry, routing), `tui` (painting, canvas) | step 7.4 | Geometry and routing are pure; only the painter and canvas touch OpenTUI. |
| Plan view | `spike-cells/PlanCellsView.tsx` | 195 | Rewrite | Rewrite | `tui` | steps 7.4, 7.5 | A spike screen wired into the prototype's app. |
| Comment anchoring | `lib/comments.ts` | 486 | Port after review | Port | `core` | step 5.1 | Pure; only its segment builders depend on the old parser. |
| Reader caret | `lib/caret.ts` | 259 | Port after review | Port, provisional, finished after the OpenTUI re-check (rows D1, D2) | `core` | step 5.2 | Pure; takes the wrapped lines as input. |
| Reader comment state and panel | `useReaderComments.ts`, `components/CommentsPanel.tsx` | 817 | Rewrite | Rewrite | `tui` | steps 5.2, 5.3 | Key handling in a hook ahead of the app's handler; no commands or layers. |
| Page block model | `lib/rich.ts` | 646 | not named | Rewrite | `core` | steps 4.7, 4.9 | Its own `kind: rich` page type and line parser; the new parser reads `:::` blocks in the same pass. |
| Docs tree | `lib/doc-tree.ts` | 97 | not named | Port | `core` | step 4.2 | Pure; gives the flat rows with depth that the tree widget (M2-8) takes. |
| Search ranking | `lib/search.ts` | 109 | not named | Port | `core` | M2-10, M3-7 | Its title score is the palette's order: prefix, word start, substring, subsequence. |
| Clipboard service | `clipboard.ts` | 52 | not named | Port | `tui` | M2-4; the in-memory clipboard in M2-1 | A thin wrapper over OpenTUI's clipboard service, with an in-memory twin. |
| Clipboard keys | `useClipboard.ts` | 92 | not named | Rewrite | `tui` | M2-4 | A hook in front of the key handler; the keys become commands on keymap layers. |
| Editor key bindings | `keymap.ts` | 78 | not named | Port | `tui` | M2-4 | Data for the mac and pc key families, with tests on a bare textarea. |
| Theme and icons | `theme.ts`, `icons.ts` | 207 | not named | Rewrite | `core` (data), `tui` | M2-6 | Colours named by hue and mutated in place; M2-6 wants semantic tokens checked on load. |
| Showcase | `showcase/` | 10,234 | Drop | Drop | none | not carried | OpenTUI demos; in neither v0.1 nor section 6. |
| Swimlane chart | `lib/chart.ts`, `components/ChartView.tsx` | 452 | Drop | Drop | none | not carried | In neither v0.1 nor section 6. |
| Hand-drawn chart fences | `lib/diagram.ts`, `lib/diagrams/`, `components/DiagramView.tsx` | 754 | Drop | Drop | none | not carried | Fixed demo drawings; section 6's diagrams come from the diagram router. |
| Image-safe renderer | `lib/terminal-output.ts`, `lib/png.ts` | 161 | Drop | Drop | none | not carried | Serves pictures, which are out of v0.1. |
| Diagram router and layouts | `spike-diagrams/` | 2,658 | Keep for later | Keep for later | `core`, `tui` | after v0.1 | Serves "Diagrams in pages" in section 6. |
| Plan test fixture | `spikes/plan-cells/plan-big.ts`, beside `src/` | not counted | not named | Port | `tests/` | step 7.4 | The large plan the cell painter's tests run on. |
| Scripts and spikes | the rest of `scripts/` and `spikes/`, beside `src/` | not counted | not named | Drop | none | not carried | Seed scripts and one-off probes for the prototype's file store. |

The clipboard and the scripts and spikes are two rows each, since their halves get different verdicts.

## For milestone 1: storage, the CLI and the dependency rules

### Storage

Behaviours worth a test in the rewrite:

- A title is trimmed. An empty or whitespace-only title is refused, on create and on update.
- An update of an unknown id changes nothing.
- A requested `dependsOn` list is deduplicated, with blank entries dropped, before it is checked.
- An unknown id, the ticket itself and a cycle are refused. Deleting a ticket removes it from every
  `dependsOn`.

What the rewrite does differently:

- The prototype's cycle check walks the closure from every ticket. The rewrite walks from the new
  dependencies only, which the 20 ms bound of M1-11 needs.
- The prototype's cycle error names a ticket's title. The rewrite's names ids only.
- Not carried: the `.projecttui` folder in the working directory, repair of malformed lines, random
  string ids, the single tag, the fixed statuses, the colour literals in `types.ts`.

For step 4.1 (pages and folders):

- A page name loses control characters and `/`, collapses whitespace, drops leading and trailing dots
  and is at most 80 characters. An empty one becomes "untitled".
- A taken name gets " (2)", " (3)" on create and on rename.
- A folder cannot move into itself. Deleting a folder deletes its pages. Empty folders are listed.
- A page's comment threads follow a rename and go with a delete.

For step 5.1 (comment storage):

- A thread's id is the highest one plus one, so a deleted thread's id is not reused.
- A thread needs at least one anchor and a non-empty body.
- A page write re-anchors its threads, and writes nothing when no anchor moved.

### CLI

Behaviours worth a test in the rewrite:

- `--` ends the flags. `--flag=value` and `--flag value` both work.
- The prototype reads a value that starts with `-` as the next flag, so `--description -` would lose its
  `-`. The rewrite takes `-` as a value.
- The prototype ignores unknown flags. The rewrite refuses them with `usage` (M1-2).
- `--help` and `--version` need no project and write nothing.
- Human-readable tables have no trailing whitespace, and a cell that does not fit is cut with `…`. The
  prototype measures with `.length`; the rewrite measures display width, tested with CJK text.
- Not carried: id prefixes, `--dir`, `--from-file`, `\n` escapes in flag values, command aliases.

For later milestones:

- Step 5.4: a quote is matched against the drawn text. A quote holding markdown markers gets a hint with
  its drawn form. A quote across two blocks is not found. A repeated quote is refused with its numbered
  occurrences, and `--occurrence <n>` picks one. A thread whose text is gone is listed as detached.
- Step 4.9: the checker exits 1 when a page has problems, each with its line.
- Step 7.3: the plan as text gives lanes, steps and what each ticket waits for; a trace marks what a
  ticket needs and what it unblocks.

### Dependency rules

The rules live in `storage.ts` (`checkDependencies`, `dependents`, `dependencyClosure`). The storage notes
above cover them for M1-11. Two more uses:

- The prototype's form does not offer a ticket that already waits for the edited one. M3-7 shows it as
  unavailable instead.
- The plan's readiness (in `lib/plan.ts`): blocked while a dependency is not done, ready otherwise.

## For milestone 2: clipboard, editor keys, theme, icons, shell and views

### Clipboard service (Port)

- Imports `createClipboard`, `createHostClipboard`, `createRendererClipboardAdapter` and `CliRenderer`
  from `@opentui/core`. No file system, no store, no prototype type. C1 checks the names on 0.9.2.
- Edits: none from the domain.
- Keeps: a copy counts as done when the host clipboard was written or the terminal write was attempted;
  a paste over SSH reads nothing, since the host clipboard belongs to the server.
  `createMemoryClipboard` is the in-memory clipboard for the test helper of M2-1.
- Tests: the seven cases of `clipboard.test.tsx` mount the whole app. They become headless tests in M2-4
  on the new test helper.

### Clipboard keys (Rewrite)

Behaviours worth a test:

- Copy, cut and paste on `ctrl` or `cmd` with `c`, `x`, `v`, also with `shift`; `ctrl+insert` copies,
  `shift+insert` pastes, `shift+delete` cuts.
- `shift+delete` without a selection stays a delete.
- Copy takes the focused field's selection, else the page's selection, else does nothing and lets the key
  through.
- A paste goes through the field's own paste handling, so it is cleaned like a terminal paste.
- A mouse selection is copied when it ends. A failed copy or paste shows a notice.

### Editor key bindings (Port)

- Imports only the `TextareaAction` type from `@opentui/core`. No prototype type.
- Edits: the family comes from the user setting instead of `POC_PROJECTTUI_KEYMAP`; the bindings are built
  when the setting loads, not at import; `editorHint` goes, since footer hints come from the command
  registry. `INPUT_KEY_BINDINGS`, which restores "enter submits" (K4), stays.
- Tests: `keymap.test.tsx`, the `keymapFamily` block (2) and the `editor shortcuts` block (5), which mount
  a bare textarea. The CUA block (2) goes with the clipboard keys.
- K5 confirms on 0.9.2 that the mac family can keep OpenTUI's defaults.

### Theme and icons (Rewrite)

- The theme is applied before the first frame, the renderer's background included.
- The reader's comment highlight, active comment and caret need colours; milestone 5 adds them as tokens.
- Every icon is one cell wide and in the Basic Multilingual Plane, and both icon sets name the same icons
  (`icons.test.tsx`, the first two cases).
- `truncate` in `theme.ts` measures with `.length`. The kit's cut (M2-8) measures display width.

### App shell (Rewrite)

Behaviours worth a test:

- A command never starts the renderer.
- `exitOnCtrlC` is off, and `ctrl+c` never quits from a form or a dialog.
- Shutdown runs once, on quit, SIGINT and SIGTERM. A failing clipboard cleanup still destroys the
  renderer.
- Letters typed into any text box run no command.
- `esc` from a screen returns to the one it was opened from, as it was: back from a ticket, the plan is
  still traced on it.
- Closing a folder that holds the selection selects the folder.

### Views (Rewrite)

Behaviours worth a test:

- A click is a press and a release on the same cell, so a drag that selects text opens nothing.
- A click selects, and a click on the selected card or page opens it.
- Key handlers read refs, not React state, since two keys can arrive before a commit (K3).
- `tab` moves between form fields, and `enter` in a single-line field moves to the next one.
- The cursor row and the active row look different.
- A closed folder shows the sum of its pages' open threads; an open one leaves it to its pages.
- Text elements never switch between children and the `content` prop (R1).

## Port candidates for milestones 4 to 7

| Module | OpenTUI | Files | Store | Prototype types |
| --- | --- | --- | --- | --- |
| `lib/plan.ts` | no | no | no | `WorkItem`; an unused `Theme` import |
| `spike-cells/plan-cells.ts` | `RGBA`, `TextAttributes`, `OptimizedBuffer`, in the painter only | no | no | `PlanLayout`, `PlanNode`, `PlanTrace`, `Readiness`, `Theme` |
| `spike-cells/canvas.ts` | `FrameBufferRenderable`, `extend`, React | no | no | none |
| `lib/comments.ts` | no | no | no | `InlineToken`, `MarkdownBlock`, the rich page tree |
| `lib/caret.ts` | no | no | no | `Segment`, `SelectionPoint` from `lib/comments.ts` |
| `lib/doc-tree.ts` | no | no | `leafName`, `parentPath` from `storage.ts` | `DocMeta` |
| `lib/search.ts` | no | no | no | `WorkItem`, `DocMeta` |

### Plan layout

- Edits:
  - the ticket replaces `WorkItem`;
  - readiness from the status category: complete is done, started is in progress, and the others are
    ready or blocked by whether every dependency is complete;
  - lanes come from the lane choice of step 7.1 instead of the tag, and there is one lane when lanes
    are off;
  - inside a cell, rank order instead of creation time;
  - problems name ids, not titles;
  - the plan-local labels (`B3`) exist because the prototype's ids are random strings; milestone 7
    decides whether ticket ids replace them;
  - the leftovers of an SVG drawing (`mix`, `escape`, the `Theme` import) go.
- Tests: `plan.test.tsx`, the `plan layout` block (4) and the `plan trace` block (3). The `plan in the
  app` block stays behind.

### Cell painter

- Edits:
  - `cellGeometry`, `fitDensity`, `cardAt`, `routeEdges` and `edgeGlyph` go to `core`; `paintPlan`, the
    colour cache and `canvas.ts` go to `tui`;
  - colours come from the theme's status category tokens (M2-6), not hue names;
  - a done source becomes a source in the complete category.
- Tests: `plan-cells.test.tsx`, the `geometry and routing` block (5, three of them per density) and the
  `painting` block (2), on the fixture `spikes/plan-cells/plan-big.ts`. The `in the app` block stays
  behind.
- `spike-diagrams/` draws through `canvas.ts` too.
- D1: if 0.9.2 offers no `FrameBuffer` renderable through `extend()` that repaints on resize, the row
  splits: `canvas.ts` becomes Rewrite, and the geometry, routing and painter stay Port.

### Comment anchoring

- Edits:
  - `Segment` and `InlineToken` become the parser's `Segment` and `Inline`
    (`spikes/markdown-parser/src/segments.ts`), and its `segmentsOf(page)` replaces `segmentsOf`,
    `richSegments` and `pageSegments`. The new model also has item, cell and html segments;
  - `normalizeThread`, `normalizeEntry` and `nextThreadId` go, since threads are database rows;
  - thread ids and times follow the comment rows of milestone 5.
- Keeps: the 32-character context, the display column mapping, anchor creation over several segments,
  resolution by hint then by context score, re-anchoring, and the token splitting for highlights.
- Tests: `comments.test.ts`, the `display columns` (4), `creating anchors` (5), `resolving anchors` (8) and
  `splitting tokens` (6) blocks. The `segments` block (4) is rewritten against the new parser. The
  `stored threads` block (2) goes. The `re-anchoring on write` block of `storage-comments.test.ts` (6)
  becomes service tests in step 5.1.

### Reader caret

- Edits: `Segment` comes from the new parser, through the ported `lib/comments.ts`.
- Tests: all of `caret.test.ts` (22), with the page segments built by the new parser.
- D2: if 0.9.2 moves a text selection by keyboard itself, the caret becomes Drop; if `lineInfo` reports
  no start and width per wrapped line, the caret stays Port and only the reader's adapter to it changes.

### Docs tree

- Edits: the page and folder records of step 4.1 replace `DocMeta` and the path strings, and
  `leafName` and `parentPath` move with the tree. Open thread counts arrive in milestone 5. The set of
  collapsed folders stays in memory.
- Tests: `doc-folders.test.tsx`, the `buildDocTree` block (2).

### Search ranking

- Edits: the ranking works over any entry with a title and the fields the caller gives, instead of
  `WorkItem` and pages. The body search, snippets and front matter handling go; full-text search over
  pages is section 6's, through SQLite.
- Tests: `search.test.tsx`, "title matches rank prefix, word start, substring, then fuzzy", and "every
  term must match", over the fields given.

## Rewrites for milestones 4 to 7

### Markdown parser

The rewrite is `spikes/markdown-parser/`. The ten cases of `markdown.test.ts` are covered by the spec
examples. Nothing else is carried.

### Page block model

Behaviours worth a test:

- A block's id is its path in the tree.
- Which tab is open, what is expanded and what has focus live beside the tree, never in it, so the same
  source gives the same tree and anchors do not depend on what a reader opened.
- Segments cover hidden tabs and expanders too. Revealing a node opens its tab and its expander.
- Focus stops are what is on screen. Links to pages and to tickets are focus stops; web links are not.
- A problem carries its line, and the tree still comes back.
- Every snippet of the block menu parses with no problem.
- A ticket table filters, sorts by a column with status in status order, and reverses.

### Page block views

Behaviours worth a test:

- A node that changes kind is remounted. A tab switch remounts the tab's body.
- Narrow panes stack columns.
- Ticking a task rewrites its source line.
- `enter` on a focused link opens the page; `esc` comes back to the page as it was left.

### Plan view

Behaviours worth a test:

- Arrows move to the nearest card in that direction and trace it. A click traces a card.
- `-` and `+` change the density, and the first density is the densest one that fits.
- The wheel pans by whole cells and sums a touchpad's burst of events.
- `esc` clears a trace before it closes the plan.

### Reader comment state and panel

Behaviours worth a test (`comments-reader.test.tsx` has each):

- A selection across two paragraphs gives two anchors. A wide character before the selection does not
  shift the anchor.
- Text outside the page, such as the panel, cannot be commented on.
- `]` and `[` walk the threads in page order and scroll each into view.
- A click on a highlight activates its thread, on a wrapped line and after scrolling too.
- Resolving takes the highlight away. Deleting asks for a second key.
- A thread whose text is gone is listed last, with its quote.
- `esc` closes the comment box, then the active thread, then the reader.
- The panel is a column on a wide terminal and a pane under the page on a narrow one.
- Select mode starts the caret on the first segment in view. Commenting on a bare caret takes the word
  under it; on a space it says there is nothing to comment on. The page scrolls to keep the caret in
  view, and the caret skips text that is not on screen.

## Drops and the import check

The import graph, from Bun's import scanner over every file in `src/`:

- `lib/chart.ts` is imported by `cli/commands.ts` and `components/ChartView.tsx`.
- `components/ChartView.tsx` and `showcase/` are imported by `app.tsx`.
- `lib/diagrams/` and `components/DiagramView.tsx` are imported by `components/MarkdownView.tsx` and the
  showcase.
- `lib/terminal-output.ts` is imported by `index.tsx` and the showcase; `lib/png.ts` by the showcase only.

Every importer is a Rewrite or a Drop. No Port or Keep for later module imports a dropped one.
`spike-diagrams/` imports `spike-cells/canvas.ts` (Port) and `theme.ts` (Rewrite), and is imported only by
`app.tsx`, `components/MarkdownView.tsx` and `rich/RichReader.tsx`, all Rewrite.

## Coverage

A script maps every `.ts` and `.tsx` file under the prototype's `src/` to the rows above and sums its
lines as `wc -l` counts them:

```
Storage                             2 files    793 lines
CLI                                 5 files   1163 lines
App shell                           2 files   1355 lines
Views                              13 files   2441 lines
Page block views                    3 files   1364 lines
Markdown parser                     1 files    486 lines
Plan layout                         1 files    237 lines
Cell painter                        2 files    509 lines
Plan view                           1 files    195 lines
Comment anchoring                   1 files    486 lines
Reader caret                        1 files    259 lines
Reader comment state and panel      2 files    817 lines
Page block model                    1 files    646 lines
Docs tree                           1 files     97 lines
Search ranking                      1 files    109 lines
Clipboard service                   1 files     52 lines
Clipboard keys                      1 files     92 lines
Editor key bindings                 1 files     78 lines
Theme and icons                     2 files    207 lines
Showcase                           74 files  10234 lines
Swimlane chart                      2 files    452 lines
Hand-drawn chart fences             5 files    754 lines
Image-safe renderer                 2 files    161 lines
Diagram router and layouts         10 files   2658 lines
TOTAL                             135 files  25645 lines
non-TypeScript files under src/ (not counted): showcase/assets/data/theme.before.txt, showcase/assets/data/useClick.before.txt, showcase/assets/graphics/testsrc.mp4
every .ts/.tsx file is in exactly one row
```
