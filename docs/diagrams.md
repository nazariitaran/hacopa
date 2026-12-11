# Diagrams

Sections refer to each other by name; they may be in a sibling file of `docs/`.

The engine is `src/core/diagram/`: Mermaid source in, a scene out. `diagramOf()` in `diagram.ts` parses, lays out and routes; `checkDiagram()` in `check.ts` only parses, and that module loads no layout or routing code, so `page check` stays cheap: layout lives in `graph-scene.ts`, `sequence-scene.ts` and `mindmap-scene.ts`, apart from the parsers.

## The fence index

- `mermaidFences()` lists every fenced block whose language is `mermaid` in any case, in document order, `:::` blocks included, whether its kind is drawn or not. A diagram is named by its index in that list between the reader and the full-screen view, so the list is never filtered before it is numbered.
- An unclosed fence runs to the end of what holds it, as the markdown parser has it, `:::` lines included.
- A fence's `line` is the 1-based page line of its first content line. A problem's page line is `fence.line + problem.line - 1`.

## Problems and notes

- A problem is about the source: a line the parser does not read (`syntax`) or a source over a limit (`too-large`). Its line is 1-based within the fence's content, front matter and comments counted. Problems are what `page check` reports.
- A note is about the drawing: a direction drawn top to bottom, an edge with no route, a label with no room, valid Mermaid that is read but not drawn (an edge to a subgraph, a state note, a participant box). A note is never a page problem; the reader shows it under the diagram.
- A diagram with problems and something to draw shows them too: `problemLines()` in `diagram.ts` gives one line a problem at its page line, or one line for more than `NOTES_EACH` (`graph-scene.ts`), as the notes are capped. The reader draws them muted under the diagram before its notes, and the full-screen view shows them with its notes while nothing is focused.
- A scene with no box but frames is no scene: `diagramOf()` gives a `null` scene, so the reader draws the fence as code and the full-screen view counts it as not drawn, as for a kind not drawn.
- Valid Mermaid that is not drawn is a note, not a problem, so `page check` stays quiet on a page Mermaid itself draws.
- `checkPage()` turns a problem into a page problem, rule `diagram-syntax` or `diagram-too-large`, with the `checkDiagram()` its caller passes. The TUI always passes it; `page check` loads it with `import()` only when `mermaidFences()` finds a fence, and passes `null` otherwise (see "CLI startup budget"). Given `null` for a page with a mermaid fence, `checkPage()` throws, so no caller drops diagram problems unseen.
- The subset each kind reads and the limits are documented for users in "Diagrams" in `src/core/markdown/syntax.md`, which `hacopa syntax` prints and whose examples its test checks: a change to what a parser reads or to `DIAGRAM_LIMITS` changes that section.
- Labels, ids and notes are stored text and are not sanitized here: whatever draws them passes them through `sanitize()`. A problem's message quotes source text only when it is a plain identifier.

## Limits

- The limits are `DIAGRAM_LIMITS` in `src/core/diagram/source.ts`. Over one, the diagram has no scene and one `too-large` problem, on the line that passes it; the parser stops there.
- The source's length is checked before anything is parsed, so the parsers never see more than it.
- The laid-out area (`cells`) is known only after layout, so `checkDiagram()` cannot report it: a fence can check clean and still be too large to draw. It applies to every kind, sequence diagrams included, whose notes and dividers can reach millions of cells within the other limits. It is checked before any route or line's cells are made, and it bounds the router's memory, which is 91 bytes a cell: some 45 MB at the limit.
- Groups reach the layout as a tree whatever the parser gives: `soundGroups()` in `src/core/diagram/layered.ts` keeps the first of a repeated id and moves a group whose parent is unknown or its own descendant to the root, since the layout recurses over groups.
- Routing is bounded by search steps, not by the area: `ROUTE_STEPS` for one route and `SCENE_ROUTE_STEPS` for all routes of a diagram, in `src/core/diagram/graph-scene.ts`. A route that cannot be found otherwise searches the whole grid, and a fan-in into one box takes every way into it, so without the budgets a diagram well inside the count limits takes minutes. Steps are counted, not timed, so a scene is the same on every machine. An edge left unrouted is a note; more than three are one note. A graph laid out a second time for its labels ("Edge labels") routes again with budgets of its own, so a scene costs at most two layouts and two routings.
- A route with every way into its target taken fails at once, before any search.
- Every regex in a parser runs in linear time on a long hostile line. Two whitespace runs on either side of an optional group (`\s*(x)?\s*`) can split one run of spaces in quadratic ways: put the second run inside the group (`\s*(?:x\s*)?`). `tests/core/diagram/limits.test.ts` runs each parser on lines of 300,000 characters; a synchronous loop cannot be stopped by a test's timeout, so a quadratic one hangs the run.
- ER attributes have no limit of their own: the source's length bounds them to a few thousand rows, which cost linear time, and the area they take counts against `cells`.

## ER diagrams

- A relationship's cardinality is drawn as glyphs over the two cells of its route next to each box (`cardinalityGlyphs()` in `src/core/diagram/marks.ts`). Each marked edge is a net of its own and is routed with `lead` 2: those cells run straight out of the box, no other net crosses or touches them, and the route is at least four cells long. So the glyphs never land on a corner, a crossing or each other, and need no room beside the line, as a label does. A label that falls back to its own line keeps off those cells (`labelSpot()`'s `lead`).
- A bar is double (`╪`, `╫`), so a mark never reads as two lines crossing.
- A marked edge has no arrowhead, so it gets a junction on the border where it meets its target too; on a table's divider row the junction is `┼`.
- Compact detail leaves out attribute types and comments; names and keys stay.

## Mind maps

- A node's depth is its line's leading whitespace counted in characters, a tab as one, as Mermaid's lexer counts it, so `readSource()` keeps each line's indentation in `indents` beside the trimmed `lines`. Its parent is the nearest node above it indented less; a node indented no deeper than the root is a `syntax` problem, as Mermaid refuses it, and is dropped. A markdown string can run over several lines, which the node takes; a line that is no node takes them too once its string closes, so a typo is one problem and no line is read twice (a hostile fence of such lines is otherwise quadratic). An unclosed string takes only its own line.
- The layout (`mindmap-scene.ts`) is a tree layout of its own, not the layered layout: nothing is routed, and each edge is three runs (out of the parent's side, along the trunk, into the child's side), so a scene costs linear time. Each subtree has a band of rows of its own, and every descendant lies further from the root than its ancestors, which is what keeps boxes, markers and lines from overlapping.
- A first-level branch's side is chosen on the whole map, never on what is shown, so collapsing a branch never moves another to the other side.
- The full-screen view lays a mind map out again for each set of collapsed nodes, from `Diagram.mindmap`; collapsing only takes boxes away, so that scene is within `cells` whenever the whole map is. Node ids are `n<k>` by source order.
- A collapsed node's hidden-count marker is a free text with `box` set: it stays bright while its box does, and a click on it is a click for that node.

## Zoom levels

- `ZOOM_LEVELS` in `source.ts` lists each kind's levels, most detailed first; the reader uses `full` and `compact` only. A level only leaves text out and moves boxes closer: it keeps every box and edge of the full diagram, by id, so the full-screen view's focus carries across a zoom. Edge ids are `edge:<i>` by the parsed edge's index, so a level never drops or reorders an edge. The test "zoom levels" in `tests/core/diagram/diagram.test.ts` checks it on every sample.
- A level that draws no edge label sets `edgeLabels: false` on the graph's spec rather than dropping the labels: the label then reserves no room and makes no edge a net of its own, and stays in the edge's detail and in its source's neighbours. A node whose lines cut its label gives the whole label as `name`, which details use.
- A level is not sure to be smaller than the one before: fewer rows or labels can pack the layers wider.

## Scenes

- The same source and detail give the same scene: nothing is random, ties keep the source's order, and there is no module-level cache. The reader caches scenes per parsed node.
- Text is measured with `textWidth()` in `src/core/diagram/text.ts`: a grapheme takes at most two cells, as the drawing gives it.
- Tones are what a box or line stands for, not colours; the drawing maps each to a theme token.

## Edge labels

- A labelled edge's placeholders in the layered layout are as wide as its label's room (the line, a blank, the label and a blank), with the line at their left column, so packing keeps that room free of other placeholders and inside the frame. Edges between the same two items are one link, with the widest of their labels' room.
- A label takes its spot as soon as its edge is routed, and the spot is reserved with a blank each side, so the edges routed after it go round it rather than through the room beside its line.
- `labelSpot()` tries, in order: centred above or below a horizontal run or just beside a vertical one, from the middle of the route (or its source, for short flowchart labels) outwards; then every other free spot along the whole route, its first and last cells included, on either side; only then the line itself, which the label interrupts.
- A graph with a label that finds no room, or only its own line, is laid out again with `labelRoom`: under each layer a labelled edge leaves for the next one, a row with no height where every edge crossing it gets a placeholder. It is routed again, and `worseDrawing()` picks between the two: fewer edges with no route first, then fewer labels with no room, then fewer labels on their lines, the first drawing on a tie. An edge counts more than any number of labels. A graph whose labels all find room is laid out once.

## Drawing

- `diagramPicture()` in `src/core/diagram/picture.ts` draws a scene, or a window of it, as a `CellPicture` (`src/core/picture.ts`), the cell type the plan view's picture uses too, so the `Canvas` widget and `pictureLines()` take either. It is pure: the same scene, highlight and window give the same cells.
- Colours are theme tokens only. A tone draws in its token of `DIAGRAM_TONE_TOKENS` (`src/core/themes/tokens.ts`); a box is filled with `surface`, the focused box with `selection` and a border in `focus`, heavy where its shape has a heavy glyph and keeping its shape's sides (a stadium's `(` and `)`, a diamond's `<` and `>`, a cloud's dashes); a bang stays double, as there are no heavy double glyphs, so only the colours say it is focused, and while bright and not focused its border is `warning` (`SHAPE_STROKE` in `picture.ts`), its text and lines in its tone; an edge out of the focused box is `accent`, one into it `warning`, the focused edge `focus`; an edge with no tone is `mutedText`. While anything is focused, what is not bright or lit draws in `diagramFaded`. A new colour is a token in every theme with its contrast pairs, never a colour computed from others.
- The edge grid holds the window's cells only, and a box outside the window is not drawn: a picture walks each route's cells once and otherwise costs what the window does, whatever the scene's area. Keep any new pass to the window.
- The first `stickyTop` rows of the scene stay at the top of every window, and the rows below pan by `top` under them. Any new part goes through the same row mapping, so a window is always the same cells as the full picture at its rows, but for the divider under the sticky rows when panned down (`top > 0`) and any overflow cues drawn when `icons` is given.
- A line meets a box's side with a junction in the side's own style: `╟`, `╢`, `╤` or `╧` on a bang's double border.
- Labels, frame titles and free texts pass through `plainLine()` (`sanitize()`, then tabs and newlines as spaces) where they are drawn, and are cut with `…` to their room; a wide grapheme takes two cells, and half of one cut by the window's edge is a blank.
