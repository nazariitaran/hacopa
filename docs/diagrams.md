# Diagrams

Sections refer to each other by name; they may be in a sibling file of `docs/`.

The engine is `src/core/diagram/`: Mermaid source in, a scene out. `diagramOf()` in `diagram.ts` parses, lays out and routes; `checkDiagram()` in `check.ts` only parses, and that module loads no layout or routing code, so `page check` stays cheap: layout lives in `graph-scene.ts` and `sequence-scene.ts`, apart from the parsers.

## The fence index

- `mermaidFences()` lists every fenced block whose language is `mermaid` in any case, in document order, `:::` blocks included, whether its kind is drawn or not. A diagram is named by its index in that list between the reader and the full-screen view, so the list is never filtered before it is numbered.
- An unclosed fence runs to the end of what holds it, as the markdown parser has it, `:::` lines included.
- A fence's `line` is the 1-based page line of its first content line. A problem's page line is `fence.line + problem.line - 1`.

## Problems and notes

- A problem is about the source: a line the parser does not read (`syntax`) or a source over a limit (`too-large`). Its line is 1-based within the fence's content, front matter and comments counted. Problems are what `page check` reports.
- A note is about the drawing: a direction drawn top to bottom, an edge with no route, a label with no room, valid Mermaid that is read but not drawn (an edge to a subgraph, a state note, a participant box). A note is never a page problem; the reader shows it under the diagram.
- Valid Mermaid that is not drawn is a note, not a problem, so `page check` stays quiet on a page Mermaid itself draws.
- `checkPage()` turns a problem into a page problem, rule `diagram-syntax` or `diagram-too-large`, with the `checkDiagram()` its caller passes. The TUI always passes it; `page check` loads it with `import()` only when `mermaidFences()` finds a fence, and passes `null` otherwise (see "CLI startup budget"). Given `null` for a page with a mermaid fence, `checkPage()` throws, so no caller drops diagram problems unseen.
- The subset each kind reads and the limits are documented for users in "Diagrams" in `src/core/markdown/syntax.md`, which `hacopa syntax` prints and whose examples its test checks: a change to what a parser reads or to `DIAGRAM_LIMITS` changes that section.
- Labels, ids and notes are stored text and are not sanitized here: whatever draws them passes them through `sanitize()`. A problem's message quotes source text only when it is a plain identifier.

## Limits

- The limits are `DIAGRAM_LIMITS` in `src/core/diagram/source.ts`. Over one, the diagram has no scene and one `too-large` problem, on the line that passes it; the parser stops there.
- The source's length is checked before anything is parsed, so the parsers never see more than it.
- The laid-out area (`cells`) is known only after layout, so `checkDiagram()` cannot report it: a fence can check clean and still be too large to draw. It applies to every kind, sequence diagrams included, whose notes and dividers can reach millions of cells within the other limits. It is checked before any route or line's cells are made, and it bounds the router's memory, which is several dozen bytes a cell.
- Groups reach the layout as a tree whatever the parser gives: `soundGroups()` in `src/core/diagram/layered.ts` keeps the first of a repeated id and moves a group whose parent is unknown or its own descendant to the root, since the layout recurses over groups.
- Routing is bounded by search steps, not by the area: `ROUTE_STEPS` for one route and `SCENE_ROUTE_STEPS` for all routes of a diagram, in `src/core/diagram/graph-scene.ts`. A route that cannot be found otherwise searches the whole grid, and a fan-in into one box takes every way into it, so without the budgets a diagram well inside the count limits takes minutes. Steps are counted, not timed, so a scene is the same on every machine. An edge left unrouted is a note; more than three are one note.
- A route with every way into its target taken fails at once, before any search.
- Every regex in a parser runs in linear time on a long hostile line. Two whitespace runs on either side of an optional group (`\s*(x)?\s*`) can split one run of spaces in quadratic ways: put the second run inside the group (`\s*(?:x\s*)?`). `tests/core/diagram/limits.test.ts` runs each parser on lines of 300,000 characters; a synchronous loop cannot be stopped by a test's timeout, so a quadratic one hangs the run.

## Scenes

- The same source and detail give the same scene: nothing is random, ties keep the source's order, and there is no module-level cache. The reader caches scenes per parsed node.
- Text is measured with `textWidth()` in `src/core/diagram/text.ts`: a grapheme takes at most two cells, as the drawing gives it.
- Tones are what a box or line stands for, not colours; the drawing maps each to a theme token.

## Drawing

- `diagramPicture()` in `src/core/diagram/picture.ts` draws a scene, or a window of it, as a `CellPicture` (`src/core/picture.ts`), the plan's cell type, so the `Canvas` widget and `pictureLines()` take either. It is pure: the same scene, highlight and window give the same cells.
- Colours are theme tokens only. A tone draws in its token of `DIAGRAM_TONE_TOKENS` (`src/core/themes/tokens.ts`); a box is filled with `surface`, the focused box with `selection` and a border in `focus`; an edge out of the focused box is `accent`, one into it `warning`, the focused edge `focus`; an edge with no tone is `mutedText`. While anything is focused, what is not bright or lit draws in `diagramFaded`. A new colour is a token in every theme with its contrast pairs, never a colour computed from others.
- The edge grid holds the window's cells only, and a box outside the window is not drawn: a picture walks each route's cells once and otherwise costs what the window does, whatever the scene's area. Keep any new pass to the window.
- The first `stickyTop` rows of the scene stay at the top of every window, and the rows below pan by `top` under them. Any new part goes through the same row mapping, so a window is always the same cells as the full picture at its rows.
- Labels, frame titles and free texts pass through `plainLine()` (`sanitize()`, then tabs and newlines as spaces) where they are drawn, and are cut with `…` to their room; a wide grapheme takes two cells, and half of one cut by the window's edge is a blank.
