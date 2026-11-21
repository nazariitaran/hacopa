# poc-projecttui — proof of concept report

A terminal project manager built with [OpenTUI](https://opentui.com/docs/) 0.8.1 and the React binding.
This page is the report for the PoC: what was built, how it is put together, and what OpenTUI taught us.

## The short version

Eighteen things we learned the hard way, in order of how much they cost us:

1. **The built-in markdown renderer did not work here.** It paints through a Tree-sitter worker that never started,
   so the PoC ships its own markdown parser.
2. **Global key handlers run before the focused component.** Typing "n" in a text field would otherwise open the
   "new item" dialog. Shortcuts must be gated on "no modal is open".
3. **React state is not synchronously visible to the next keypress.** The app keeps a `ref` mirror of its state
   and reads the mirror inside key handlers.
4. **React removes a prop by setting it to `null`,** and OpenTUI's text renderable rejects `null` content. Never
   mix the `content` prop and children in the same component.
5. **With `useMouse: true`, copy and paste are the app's job.** The terminal loses its own selection, so the app
   must copy on select through OpenTUI's clipboard service. And turn off `exitOnCtrlC`: it quits from inside an
   unsaved form, exactly where users press `ctrl+c` to copy.
6. **Click-to-place-the-cursor needs `useMouse: true`.** The textarea has no click handler of its own; the
   renderer's text selection system does the work.
7. **`⌘`+arrow only works in terminals that report the "super" modifier** (kitty, Ghostty, WezTerm, foot, Rio).
   macOS Terminal.app swallows those keys, so the app also ships `⌥`+arrow and `ctrl`+arrow fallbacks. A
   terminal can also keep a `⌘` shortcut for itself: Rex opens its own palette on `⌘⇧P` (section 32).
8. **OpenTUI's default editor keymap is the macOS one.** Windows and Linux users need their own: `ctrl+a`,
   `ctrl+z` and `Home`/`End` mean something else there. Pick by platform, with an override for SSH.
9. **Focus is a prop** (`<input focused={...} />`), which turns a multi-field form into a single index.
10. **A mutable palette makes runtime theming almost free:** mutate one object, re-render, and every panel repaints.
11. **A command should never start the renderer.** The CLI shares the storage layer and answers in ~80 ms.
12. **Real pictures work, with two settings that are not the defaults.** Pan a big image with `crop`, and set
    `kittyImageTransport: "zlib"`, or a zoomed-out picture silently degrades to block characters.
13. **A picture is verified by looking at it.** Correct escape sequences, `effectiveProtocol: "kitty"` and the
    terminal's OK all held while Rex showed nothing; only screenshots found it.
14. **A diagram you interact with should be cells, not a picture.** The plan drawn into a `FrameBuffer` redraws
    in under 1 ms where the picture took 80–200 ms, works in every terminal, keeps its headers on screen while
    panning, and can be tested as a frame. The picture path was the source of items 12 and 13. The same cells draw
    flowcharts, state, C4 and sequence diagrams, inline in a page as well as full screen (section 29). That path is
    deleted now: the app draws nothing as a picture, and items 12 and 13 apply only to picture files a page shows.
15. **Expect to build your own widgets.** OpenTUI's primitives are strong, but there is no toggle, checkbox, tree
    view or interactive table, and React props that a Core renderable reads only in its constructor (an input's
    enter binding, a slider's `onChange`) are silently lost.
16. **A TUI can be tested headlessly.** `testRender()` gives real frames, and a pty harness covers the rest.
17. **Icons are the terminal font's job, not OpenTUI's.** A Nerd Font icon is one Private Use Area character in a
    string; the app cannot tell whether the font has it, so the icon set is a setting with a Unicode fallback.
18. **A selection reports where it is, in display columns.** Each selected text node gives a start and an end
    over its own text, which is enough to build Google-Docs-style comments on a page with no library. The offsets
    count a wide character as two, so they are not string indices (section 30).
19. **A document can be a tree of widgets and still take comments,** if the text is known without drawing it. Tabs
    and expanders are plain conditionals over boxes; what is hidden has no nodes, so anything that must outlive a
    closed tab (comment anchors, focus stops) is computed from the source and the UI state, not from the mounted
    tree (section 31).

## What we built

`poc-projecttui` is a command you can run in any folder. That folder becomes the project, and the app keeps
everything in `./.projecttui`:

```
<project>/.projecttui/
  project.json        # project name and creation date
  config.json         # preferences, e.g. the active theme
  items.jsonl         # one work item per line
  docs/<name>.md      # one markdown page per file, named after the document
  docs/<folder>/…     # folders of pages, nested as deep as you like
  docs/<name>.comments.jsonl  # a page's comment threads (spike, section 30)
  assets/…            # picture files a rich page shows (section 31)
```

The same data is also reachable from a shell, without starting the UI:

```
poc-projecttui issues list --status=todo
poc-projecttui issues add "Ship the CLI" --tag=feature --assignee=ada
poc-projecttui issues move <id> in-progress
poc-projecttui docs show "Release checklist" | grep -c "^-"
```

Three views, selected from the sidebar, plus what grew on them since:

- **Board** — work items with `title`, `description`, `tag`, `assignee` and a status
  (`todo`, `in-progress`, `done`). Create, edit, inspect, change status, delete.
- **Docs** — markdown pages. Create, edit (raw markdown in a textarea), read (list preview or full screen), delete.
  A page is a real file: the document name *is* the file name and *is* the title, so the list, the editor and
  the file on disk never disagree. Renaming a page renames the file. Pages can live in folders, shown as a tree
  that opens and closes (section 28). A page can carry comment threads on selected text (a spike, section 30).
- **Chart** — a swimlane of the work items. Lanes are assignees (or tags, or statuses), the horizontal axis is a
  window of days, and every item is a bar from the day it was created to the day it was last touched. Overlapping
  items in a lane are packed onto sub rows so nothing hides behind anything else.
- **Charts in a page** — a page can point at a diagram with a fenced block (` ```chart architecture `), and the
  diagram is drawn where the page is read. The engine behind it is a small character grid: boxes, orthogonal
  arrows and junctions, all of it pure and testable. (Since section 31 this, and Mermaid diagrams, are drawn in
  rich pages only.)
- **Rich pages** (a spike, section 31) — a second kind of page next to markdown: tabs, expanders, callouts,
  columns, checkboxes that save, a sortable work-item table, the plan, diagrams, pictures and links to pages and
  work items, with comments working on all of its text. A page shows and navigates the project; it does not
  change work items.
- **Plan** — `p`: lanes × dependency steps drawn as cells, with live tracing (sections 23, 25 and 27).

In the docs list, `page up` / `page down` scroll the preview pane; in the full screen reader, `↑`/`↓`,
`page up`/`page down`, `home` and `end` scroll the page.

Screens:

```
┌──────────────┬────────────────────────────────────────────────────────┐
│ PROJECT      │ Board                                     3 items · 1 done
│ poc-project  │ ┌────────────┬──────────────┬──────────────┐
│ /tmp/demo    │ │ TODO    2  │ IN PROGRESS 1│ DONE      0  │
│ ──────────── │ │┌──────────┐│┌────────────┐│              │
│ ▸ ▦ Board  3 │ ││ card     │││ card       ││              │
│   ▤ Docs   1 │ ││ #tag     │││ #tag @who  ││              │
│              │ │└──────────┘│└────────────┘│              │
│ tab focus    │ └────────────┴──────────────┴──────────────┘
│ ? help       │ n new · enter open · e edit · s status · d delete
└──────────────┴────────────────────────────────────────────────────────┘
```

## How it is put together

```
src/
  index.tsx             command entry: cwd -> ProjectStore -> renderer -> App
  app.tsx               app state, modal stack, global key dispatch
  storage.ts            JSONL items + markdown files, atomic writes
  types.ts              WorkItem, DocMeta, statuses
  theme.ts              palette and small formatting helpers
  lib/markdown.ts       dependency-free markdown parser (blocks + inline)
  lib/chart.ts          the swimlane model, plus an ascii renderer for the CLI
  lib/diagram.ts        boxes, orthogonal arrows, and the character grid they are drawn on
  lib/diagrams/         the drawings a page can point at
  components/           Sidebar, BoardView, DocsView, ChartView, MarkdownView, DiagramView, ItemForm,
                        ItemDetail, DocEditor, DeleteConfirm, HelpOverlay, Footer
  cli/
    args.ts             a tiny argument parser (subcommands, positionals, flags)
    commands.ts         the issues and docs commands
    help.ts             help texts
scripts/
  publish-report.ts     publishes report.md as a page of a project folder
tests/
  storage.test.ts       persistence, malformed lines, document names, traversal
  markdown.test.ts      block and inline parsing
  markdown-view.test.tsx every block type change, and the "never null content" invariant
  app.test.tsx          headless render, keyboard flows, editor crash regression
  cli.test.ts           the command line, exit codes and json output
  chart.test.ts         the swimlane model: lanes, bars, overlaps, sparkline
  diagram.test.ts       the diagram engine: boxes, arrows, junctions, and the chart fence
```

(This is the tree as it was at the first write-up. `AGENTS.md` has the current one, with the plan, the cell
drawings, comments and rich pages.)

Data flow is deliberately boring: every mutation goes through `ProjectStore`, which rewrites the JSONL file or
one markdown file and then the UI reloads from disk. There is no in-memory cache to keep in sync.

Most of it was written with subagents: one wrote the storage layer and its tests, one the sidebar and the docs
view, one the markdown parser. Two of the three ran into a usage limit halfway through and left half-finished
files behind, which is its own kind of lesson: give every agent a disjoint set of files and a written contract,
and check the diff before merging.

## Learnings about OpenTUI

### 1. The runtime requirement is real

OpenTUI 0.8.1 needs **Bun 1.3.14+**, or Node.js 26.4+ with `--experimental-ffi` and ESM. The machine had
Node 24, so the PoC installed Bun 1.4.4 (`brew install oven-sh/bun/bun`). The native `@opentui/core-*` package
is resolved per platform at import time, so a Bun install on macOS arm64 just works.

### 2. The React binding is the fastest way in

`@opentui/react` maps JSX intrinsics to Core renderables (`<box>`, `<text>`, `<input>`, `<textarea>`,
`<scrollbox>`, `<select>`). Components are ordinary React components, so `useState` for app state and
`useKeyboard` for shortcuts were enough to build the whole app.

Two patterns we used everywhere:

- **Focus is a prop, not a state machine**: `<input focused={focusIndex === 0} />`. Focus follows React state,
  which made modal forms (title → description → tag → assignee) a simple index.
- **Every panel is a renderable tree**, so a modal is just a different tree. We render the modal instead of the
  app (rather than overlaying it) to avoid fighting with absolute positioning.

### 3. `MarkdownRenderable` depends on a Tree-sitter worker, and that worker did not start

This was the biggest surprise. `MarkdownRenderable` renders text blocks as `CodeRenderable`s whose content is
painted by a Tree-sitter worker. In this environment:

- `getTreeSitterClient().initialize()` never resolved (no error, no timeout message) under Bun 1.4.4,
- the markdown renderable stayed blank (height was correct, zero cells painted),
- forcing `streaming: true` made the *unstyled preview* visible, but the moment the worker "finished" with an
  empty result the raw markdown markers came back and the layout reflowed.

**Learning:** if your app needs markdown, budget for a fallback renderer. The PoC ships
`src/lib/markdown.ts`, a ~430 line dependency-free parser (headings, paragraphs, lists, fenced code,
blockquotes, rules, pipe tables, and inline `**bold**`, `*italic*`, `` `code` ``, `[link](url)`, `~~strike~~`)
plus `MarkdownView.tsx`, which renders it with `<text>` and inline `<span>` elements. It is less capable than
the built-in component (no syntax highlighting inside code fences, no nested lists) but it always paints.

The upside: no worker, no WASM grammar assets, no startup cost.

### 4. Global key handlers run *before* the focused component

`useKeyboard` listeners receive every key, including characters typed into an `<input>` or `<textarea>`.
`key.preventDefault()` stops the focused component from seeing the key, but later global listeners still run.

So the app needs an explicit rule: **shortcuts are only active when no modal is open**. Our key handler starts
with `if (current.modal.kind !== "none") return`, and each modal owns its own `useKeyboard` handler for
`esc`, `ctrl+s` and `tab`. Without that gate, typing "n" in a text field would open a new item.

### 5. React state is not synchronously visible to the next keypress

Two keypresses that arrive before React commits both see the *old* state. We hit this in tests: pressing `2`
(switch to docs) and then `n` opened the item form, because the second keypress was handled by a closure that
still had `view === "board"`.

**Learning:** in an event-driven TUI, keep a synchronous mirror of the state next to the React state and read
from the mirror inside key handlers. `src/app.tsx` keeps a `ref` that mirrors the state object and a `patch()`
helper that updates both at once. This also made the app feel more responsive in a real terminal.

### 6. Layout behaves like flexbox, with a few terminal-specific rules

- `ScrollBox` collapses its siblings unless the parent gives it `flexBasis: 0` / `minHeight: 0`, and headers
  need `flexShrink: 0` or they shrink to zero rows when content grows.
- A three-column board is `flexDirection: "row"` with `flexGrow: 1, flexBasis: 0, minWidth: 0` per column.
  `minWidth: 0` matters; without it the columns refuse to shrink below their content width.
- Terminal apps want density. Borders instead of margins, `marginBottom={1}` at most between blocks.
- The `truncate` prop on `<text>` truncates in the *middle* (`"Three co...s, one c"`), which looks odd for a
  description preview. We kept descriptions in the detail modal and left short lines on the cards.

### 7. Headless testing works well

`@opentui/react/test-utils` exposes `testRender()`: it mounts a React tree in a real `CliRenderer` with an
in-memory output sink, and `setup.captureCharFrame()` returns the rendered screen as text. We assert on that
text ("Board", "New work item", "Ship the board"), which is close to a snapshot test but readable.

One gotcha: the mock keyboard API is literal. `mockInput.pressKey("tab")` types the four characters `t`, `a`,
`b`; you need `pressTab()`, `pressArrow("down")` and `pressEnter()`. We lost a test cycle to that.

### 8. The app needs a moment to boot

The native renderer, the React tree and the first frame take roughly a second and a half. Keys that arrive before
the first frame are dropped, so scripted interaction has to wait for the app to paint. For a human user this is
invisible; for a scripted demo it is the difference between "the shortcut does nothing" and "the shortcut fires".

### 9. Runtime theming without touching a single call site

The palette used to be a frozen `const theme = {...}` object that every component imported. Adding a light/dark
switcher turned out to be a small change, because the object is now *mutable*:

```ts
export const theme: Theme = { ...THEMES.dark }

export function applyTheme(mode: ThemeMode): ThemeMode {
  Object.assign(theme, THEMES[mode])
  return mode
}
```

Every component already reads `theme.accent` while it renders, so mutating the object and re-rendering the tree
repaints everything. No component knows a theme exists, and no prop threading was needed.

Two details that matter:

- **The palette must be applied before the first frame**, otherwise the app flashes dark before switching. The
  theme is read from `.projecttui/config.json` in the `useState` initialiser of `App` and applied again in
  `index.tsx` before `createCliRenderer()`, so the renderer background matches from the very first paint.
- **The renderer background is separate from the root box.** `createCliRenderer({ backgroundColor })` is only read
  once, so a switch also calls `renderer.setBackgroundColor(theme.bg)`.

The switch is a real control, not only a hotkey: the sidebar footer shows the active palette (`dark`/`light` with
a `t` hint) and the row is clickable. `t` does the same thing from the keyboard.

### 10. Shipping a command from a local project

`package.json` declares `"bin": { "poc-projecttui": "./src/index.tsx" }` and the entry file starts with
`#!/usr/bin/env bun`. `npm link` then symlinks the command into the active Node prefix's `bin` directory, which
is already on `PATH`. The alternative (`bun link`) writes into `~/.bun/bin`, which was *not* on `PATH` here.

### 11. Mouse support is one renderer flag

`createCliRenderer({ useMouse: true })` turns on mouse reporting, and every renderable then accepts
`onMouseDown`, `onMouseOver`, `onMouseOut` and friends as plain props. The sidebar menu entries and the theme
row are clickable, with a hover highlight built from a local `useState`.

The trade-off is worth naming: while mouse reporting is on, the terminal no longer does its own text selection,
so dragging over the app selects app content instead of the terminal buffer.

That trade-off turned out to mean "nobody can copy anything", which is what section 20 fixes.

### 12. The document name is the title, and the title is the file name

The first version took the page title from the first `# ` heading inside the markdown file. That is a trap: the
heading is content, so editing a sentence in the file could silently rename the page in the UI, and the file name
said something else entirely.

The rule now is simple: **the document name is the file name and the title**. `Release checklist.md` is shown as
"Release checklist" everywhere. That means:

- names are human readable (spaces are allowed, only path separators and control characters are stripped),
- the editor has a NAME field in create *and* edit mode; saving with a new name renames the file,
- renaming onto an existing name keeps both documents ("Taken (2)"), so nothing is ever overwritten by accident,
- the title can no longer drift away from the file on disk.

### 13. Text editing in a terminal: what the terminal actually reports

Editing a textarea in a terminal is a negotiation with the terminal emulator, and it is worth writing down what
worked:

| Shortcut | Action | Notes |
| --- | --- | --- |
| click | place the cursor | needs `useMouse: true`; the click is mapped to a buffer offset |
| `⌥←` / `⌥→` | move by word | `alt` is reported by almost every terminal (as `meta`) |
| `ctrl+←` / `ctrl+→` | move by word | works, but macOS steals it for spaces and Mission Control |
| `⌘←` / `⌘→` | start / end of line | needs the "super" modifier to be reported |
| `⌘↑` / `⌘↓` | start / end of document | same |
| `⌘A`, `⌘Z`, `⌘⇧Z` | select all, undo, redo | same |
| `⌘⌫` | delete to line start | added by this PoC, OpenTUI does not bind it by default |

OpenTUI binds all of the `⌘` combinations already, but only when the terminal reports the *super* modifier.
OpenTUI asks for the Kitty keyboard protocol by default, and terminals that implement it (kitty, Ghostty,
WezTerm, foot, Rio) report `super` correctly. **macOS Terminal.app does not**, and it swallows `⌘`+arrow for its
own line editing, so those shortcuts never reach the app. That is a terminal limitation, not an app bug, and the
answer is to use a terminal that speaks Kitty keyboard.

The click-to-position behaviour was the other half of the puzzle. `TextareaRenderable` has no click handler of its
own; it only reacts to wheel events. What moves the cursor is the renderer's *text selection* system:
`shouldStartSelection(x, y)` claims the click and `onSelectionChanged` converts the global selection into a local
one and moves the cursor with it. That only happens when mouse reporting is enabled, so `useMouse: true` is the
switch that makes click-to-position work.

### 14. The crash that taught us how React removes a prop

Saving a document that changed shape (a heading turning into a paragraph) killed the app with:

```
TypeError: Native scene text requires a string or branded StyledText
    at encodeStyledText (src/zig.ts)
    at setText (src/NativeScene.ts)
    at content (src/renderables/Text.ts)
    at setProperty (@opentui/react/chunk-...js)
```

The chain is worth spelling out, because none of the individual parts looks like a bug:

1. React removes a prop by **setting it to `null`**. In `@opentui/react`, `updateProperties` walks the old props
   and calls `setProperty(instance, "content", null)` for every prop that disappeared.
2. `setProperty` falls through to `instance[propKey] = propValue`, so OpenTUI's `content` setter runs.
3. The setter calls `setText(null)`, and the native layer refuses anything that is not a string or a
   `StyledText`.

The trigger was our own code: `MarkdownView` used the `content` prop for some blocks (headings, code lines,
table cells) and *children* for others (paragraphs, list items, quotes). When the markdown changed shape, React
reused the same `<text>` element, dropped its `content` prop, and the app crashed.

The fix is a convention, not a patch:

- **One convention per element.** Every text in `MarkdownView` is now children-only; no `<text>` in that file uses
  the `content` prop at all. The rest of the app is content-only, and never switches.
- **Stable keys.** Blocks are keyed `type:index`, so a block that changes type is remounted instead of updated.
- **A regression test that would have caught it.** `tests/app.test.tsx` edits a document until its first block
  changes type and asserts that no error is logged; `tests/markdown-view.test.tsx` steps the renderer through every
  block type and patches `TextRenderable.prototype.content` to assert that it is **never** handed a `null`.

The general rule for React + OpenTUI: a host element must not switch between the `content` prop and children
across renders, and no prop that OpenTUI validates may be allowed to disappear.

### 15. One binary, two front ends

The TUI and the command line share the same `ProjectStore`, so `poc-projecttui issues list --status=todo` and the
board in the terminal can never disagree.

The rule that keeps it simple: **a command never starts the renderer**. `resolveCliOptions()` splits the global
options (`--dir`, `--help`, `--version`) from the command, and when a command is present the entry point runs it
and exits before `createCliRenderer()` is ever called. A CLI invocation takes about 80 ms instead of the ~1.5 s the
UI needs to boot, and it never touches the terminal, so it pipes cleanly:

```
poc-projecttui docs show "Release checklist" | grep -c "^-"
```

The command layer is deliberately small: a ~60 line argument parser (subcommands, positionals, `--flag=value`,
`--flag value`, `--flag`), two command groups, and an `io` object with `out`/`err` so the tests can capture output
instead of writing to the terminal. Exit codes follow the usual convention: `0` success, `1` runtime failure
(nothing found), `2` usage error (unknown status, unknown command).

### 16. The data model: JSONL, atomic writes, and no cache

The storage layer is deliberately small, and three decisions did most of the work:

- **JSONL for the board.** One work item per line means a malformed line costs one item, not the whole file. The
  loader skips lines it cannot parse and keeps going, which is the difference between "one bad item" and "the
  board is gone".
- **Atomic writes.** Every file is written to a sibling temp file and then renamed over the target. A crash
  mid-write leaves the old file intact instead of a half-written one.
- **No in-memory cache.** Every mutation goes through the store, which rewrites the file, and the UI then reloads
  from disk. It is a little wasteful and it is very hard to get wrong. The cost is invisible at PoC scale; the
  first thing to change if the data grows is a real store with a schema version.

The same rules made the command line free: because the CLI and the UI share one store, neither can show stale
data.

### 17. How do you test a terminal UI?

Two tools, used together:

- **`@opentui/react/test-utils` gives real frames.** `testRender()` mounts the app in a real `CliRenderer` with an
  in-memory output sink, and `captureCharFrame()` returns the screen as text. That is enough for most assertions:
  "the sidebar shows Docs", "the item form opens", "the editor shows the new name". `mockInput` and `mockMouse`
  drive the app the way a user would — with one trap: `pressKey("tab")` types the four characters `t`, `a`, `b`,
  use `pressTab()`, `pressArrow("down")` and `pressEnter()` instead.
- **A pty harness covers what the headless renderer cannot.** A small Python script forks a pty, runs the real
  command, sends real key sequences (including mouse reports and `ctrl+s`) and reads the bytes back. That is how
  we verified that the app survives a save in a real terminal, that the theme really repaints, and that the CLI and
  the UI show the same data.

The combination caught bugs that neither would have caught alone: the headless renderer found the `content: null`
crash, and the pty found that the mouse never reached the textarea.

### 18. Drawing in a terminal: three levels, and where we stopped
OpenTUI offers three ways to draw, and the PoC uses the cheapest one that fits:

1. **Layout and text (what we used).** Boxes with a background colour, `<text>` with block characters
   (`█▓▒░`, `▁▂▃▄▅▆▇█`), and flexbox for the geometry. The swimlane is a column of rows: a fixed width label
   column, then a spacer of `start * dayWidth` cells, then the bar. Overlapping bars are packed onto sub rows by a
   greedy interval packing, which is the whole trick behind a Gantt chart.
2. **A `FrameBuffer` (cell-level drawing).** `FrameBufferRenderable` gives a real 2D cell buffer with `setCell`,
   `drawText`, `fillRect`, `drawImage` and colour matrices. It is the right tool for sparklines with half-cell
   resolution, freeform diagrams and post-processing effects. The catch: it is not exposed to the React binding,
   so it needs a custom renderable registered with `extend()`.
3. **Native images (kitty/sixel).** The `Image` renderable can place real images, and `FrameBuffer.drawImage()`
   can composite them, so a generated SVG chart could be rendered at pixel resolution. This needs terminal support
   for the protocol, and it is a lot of machinery for a project manager.

**The lesson:** the level you need is usually the lowest one. A swimlane made of coloured boxes is readable,
scales with the terminal, survives a resize and costs nothing. The pixel-level APIs are there when you genuinely
need pixels.

The chart model itself (`src/lib/chart.ts`) is pure: items in, lanes and bars out, with no OpenTUI import at all.
That is what makes the same chart renderable twice — as coloured boxes in the UI and as block characters on the
command line:

```
$ poc-projecttui chart --by=tag
tag · last 14 days · Oct 19 → Nov 1

                M T W T F S S M T W T F S S
core                      ██████████████████
docs                              ██████████
feature           ██████████████████████
```

### 19. A page can point at a drawing

The last thing we added is the one that made the docs worth reading: a page can point at a diagram, and the
diagram is drawn where the page is read.

The syntax is a fenced block with a language of its own:

````markdown
```chart architecture
```
````

The word after `chart` is the name of the drawing; anything after that is a caption. It slots into the
markdown parser as one more block type, and the docs list preview names the chart instead of drawing it,
because the preview pane is too narrow for a 72 column drawing and a clipped diagram is worse than no
diagram.

The engine (`src/lib/diagram.ts`) is the interesting part, and it is smaller than it looks:

- **A cell remembers which way a line leaves it.** Every cell keeps four bits — north, east, south, west — and
  the character is derived from them. That one decision buys the junctions and the crossings for free: two
  lines that meet turn into `┴`, two that cross turn into `┼`, and the drawing never has to know that a
  junction is there.
- **Edges are routed with a cheap rule.** Leave the source perpendicular to its border, arrive at the target
  perpendicular to its border, put at most one jog in between. When that rule is not enough — a loop back to an
  earlier box, two edges that share a bus line — the edge takes waypoints by hand.
- **It is pure.** Boxes in, cells out, no OpenTUI import. The UI draws the cells as coloured `<text>` lines; a
  test can read the same drawing as plain strings.

The two diagrams we drew with it are the architecture of the app itself and the textbook bubble sort
flowchart. The flowchart is the harder of the two, and the reason is worth naming: a nested loop needs two
loop-back arrows, and both of them want the same side of the diagram. The first draft had two edges leaving
the same cell, which is where the drawing stops being readable and starts being a puzzle.

### 20. Copy and paste is the app's job once the mouse is on

A user reported that copy and paste did not work in the item form. Measured, the picture was more specific:

- **Paste already worked**, as long as the terminal did the pasting. The terminal wraps the text in a *bracketed
  paste* and the focused `<input>` or `<textarea>` inserts it with no code from us. What did not work was a terminal
  that sends `ctrl+v` or `⌘V` to the app as a keystroke: no editor binds those.
- **Copy was impossible.** With `useMouse: true` the terminal has no selection of its own (section 11), and OpenTUI
  highlights a selection but never puts it on a clipboard.
- **`ctrl+c` threw the form away.** `exitOnCtrlC: true` quit the app from inside an unsaved form, which is
  exactly where a user reaches for `ctrl+c` to copy.

The fix uses the OpenTUI clipboard service, not shell-outs to `pbcopy`: `createClipboard()` over
`createHostClipboard()` and `createRendererClipboardAdapter(renderer)`. A write with `destination:
"best-available"` goes to the system clipboard locally and to OSC 52 over SSH. A read is skipped over SSH,
because there the host clipboard belongs to the server.

On top of it, one hook (`src/useClipboard.ts`) and no per-form wiring:

- `useSelectionHandler` copies whatever the mouse selected, on release,
- `renderer.currentFocusedEditor` is the field the clipboard keys act on, whichever form is open,
- a paste from the clipboard goes through the field's own `handlePaste(new PasteEvent(...))`, so it is cleaned
  up exactly like a terminal paste (a single-line input drops the newlines),
- the renderer runs with `exitOnCtrlC: false`, and the app quits on `ctrl+c` only from the main screen.

Clipboard keys are the one exception to "global shortcuts only run when no modal is open" (section 4): they
matter most inside the forms. Two testing traps came out of it. `testRender()` defaults to `exitOnCtrlC: true`,
so a test that presses `ctrl+c` destroys its own renderer unless it opts out. And the app takes the clipboard
as a prop, so tests pass an in-memory one and never touch the real system clipboard.

### 21. The shortcuts people already know depend on their OS

OpenTUI's default editor keymap is the macOS one: `⌘` and `⌥` combinations, plus the emacs-style `ctrl+a` /
`ctrl+e` / `ctrl+k` that every Cocoa text field understands. A Windows or Linux user gets none of their
habits: `ctrl+a` jumps to the line start instead of selecting all, `ctrl+z` does nothing (undo is `ctrl+-`),
and `Home`/`End` jump to the ends of the whole document.

Only two of the conventions actually collide: `ctrl+a`, and `Home`/`End`. So `src/keymap.ts` has two families:

- **shared**, on every platform: `ctrl+z` / `ctrl+y` / `ctrl+shift+z` undo and redo, `ctrl+shift+←/→` select a
  word, `ctrl+home` / `ctrl+end` document start and end, plus the PoC's `⌘⌫` / `⌘⌦`,
- **pc** adds `ctrl+a` select all and line-wise `Home` / `End`; **mac** keeps the OpenTUI defaults.

The family follows `process.platform`. That is a guess about the keyboard, and over SSH it is the server's
platform, so `POC_PROJECTTUI_KEYMAP=mac|pc` overrides it. The clipboard keys accept the Windows/Linux variants
too: `ctrl+insert`, `shift+insert`, `shift+delete` (which stays a plain delete when nothing is selected) and
the Linux terminal habit `ctrl+shift+c/v`.

What an app cannot fix: the terminal sees every key first. `⌘` combinations only arrive in terminals that report
the super modifier (section 13); elsewhere the terminal keeps `⌘C` and `⌘V`. `⌘V` still works as the
terminal's own paste. `⌘C` has nothing to copy, because the app owns the mouse, so there mouse selection is the
way to copy.

### 22. Arrow keys should cross into the sidebar

The sidebar could only be reached with `tab`. On the board, `←` in the first column did nothing, which reads as
a dead end. Now `←` from the first board column (or from the docs and chart views, which have no columns) moves
focus to the sidebar, with the menu cursor on the open view, and `→` or `enter` goes back into it. The rule
underneath: a direction key at the edge of one region should land in the neighbouring region, not stop.

### 23. A project plan: lanes × dependency steps

The first real use for diagrams was a project plan: tickets in lanes of work, with the dependencies between
them. Work items gained one field, `dependsOn` (the ids an item waits for). Storage refuses unknown ids, an
item waiting for itself and cycles, and deleting an item takes it out of every other item's list, so the command
line and the UI cannot disagree about what is valid.

We spiked the drawing before building it, on a believable 29-ticket plan across six lanes:

| Approach | Verdict |
| --- | --- |
| Mermaid flowchart, left to right, no lanes | A good dependency graph, but no lanes |
| Mermaid flowchart with a subgraph per lane | The layout engine (ELK) places lanes as free-floating boxes, not rows; edges cross everything |
| Mermaid as text | Unreadable at this size: edges merge into shared buses |
| **Our own layout: lanes are rows, a column is the dependency depth** | **Kept** |

The kept layout is about 200 lines (`src/lib/plan.ts`) and pure. An item's column is one past the deepest
column of anything it waits for, so a column is work that can run in parallel. It can also show what a generic
graph cannot: whether a todo item is *ready* (everything it waits for is done) or *blocked*, which is the
question a plan exists to answer. Opened from a selected item, the plan centres on it and draws its
dependencies in the accent colour. The text version is the same grid with dependencies written out as short
labels (`← B3, B4`), and it doubles as the `poc-projecttui plan` command.

The lane is the tag for now, in one function (`laneOf`), because what a lane *is* is still an open question.

A small bug surfaced on the way: the command line matched an id by its first prefix match, and items created in
the same millisecond share a long prefix, so `issues show wi_mw6g1i02_` silently showed the wrong item. A
prefix now has to match exactly one item.

### 24. Pictures in a terminal: Mermaid, resvg and Kitty

Diagrams in pages are [Mermaid](https://mermaid.js.org/) fences. Two libraries do the work without a browser:
beautiful-mermaid (Mermaid to SVG or to Unicode box drawing) and resvg (SVG to PNG, native). OpenTUI's
`<image>` shows the PNG with Kitty graphics or Sixel. The official Mermaid CLI drives a headless Chromium, and
hosted renderers send page content off the machine; neither fits a terminal tool.

What it took:

- **resvg does not implement CSS variables or `color-mix()`,** and beautiful-mermaid colours everything with
  them, so the first render was solid black shapes. The fix resolves the palette before rasterizing, from the
  app's own theme.
- **Fonts:** letting resvg scan every system font costs ~100 ms per render; pointing it at one file costs
  ~40 ms. Glyphs the font lacks (`✓ ▶ ○`) come out as boxes, so the picture says status with colour.
- **Panning a picture bigger than the screen** works by moving a `crop` window over the full PNG, with the
  `<image>` sized to the crop in cells and `fit="fit"`, which keeps pixels 1:1. The terminal receives the PNG
  once and crops it itself: a pan costs 2–7 KB and ~2 ms. A big image inside a `<scrollbox>` works too, but
  zoom needs a relayout and the wheel moves a column at a time.
- **The silent fallback.** Zoomed out, OpenTUI sends a shrunken copy each frame. With the default raw Kitty
  transport that copy was ~9 MB, over the 8 MiB frame limit, and the picture quietly became block characters
  while `effectiveProtocol` still said `kitty` and no event fired. `kittyImageTransport: "zlib"` brings it to
  100–300 KB.
- **`renderer.resolution` is null at start and after every resize,** and comes back without an event; keep the
  last measured cell size rather than guessing 8×16.
- **Where pictures cannot be shown**, the viewer falls back to the text version rather than OpenTUI's block
  rendering, which is unreadable for a diagram.

**Correction, found the next day: the pictures were not on screen.** Every check above was made on bytes —
the escape sequences, `effectiveProtocol`, the terminal's `OK` reply to each upload — and all of them held while
Rex showed a blank pane at 100% and a half-drawn one when zoomed. Only screenshots of the Rex window found it.
Three separate causes, each found by isolating one variable in a raw Kitty probe and photographing the result:

1. **The z-index.** OpenTUI places every image at z=-1073741823: under the text layer, and per the Kitty spec
   still above cell backgrounds. Rex draws such an image partly or not at all once cells around it are written,
   which an app always does. The same image at z=0 draws in full every time. OpenTUI fixes the value in its
   native layer, but `createCliRenderer` accepts a custom `stdout`, so `createImageSafeRenderer`
   (`src/lib/terminal-output.ts`) writes through a stream that rewrites the placement to z=0.
2. **Resizes.** With a custom stdout the renderer no longer listens for SIGWINCH (it does only for
   `process.stdout`), so the app froze at its first size; the helper forwards resizes itself.
3. **Large uploads.** After a ~1 MB inline upload Rex occasionally dropped a character the app wrote next
   ("F3" left on screen where "F5" was sent). The `file` transport sends the terminal a path instead of the
   pixels, and the problem went away; where a terminal cannot read files the helper falls back to `zlib`.

The lesson is the one that cost the most here: in a terminal UI, a picture is verified by looking at it.

Pages read diagrams inline as text, which works in every terminal and in the narrow preview; the picture is one
key away (`i`). Inline pictures inside the reader's scrollbox were left out on purpose: we could not verify
that a half-scrolled Kitty image clips correctly, and once saw part of an escape sequence printed on screen.

### 25. Tracing a ticket's dependencies, interactively

The plan opened from a selected ticket highlights its dependencies; the next step was to make that live, as a
browser graph does: pick a ticket, and everything it needs and everything it unblocks lights up, transitively,
while the rest fades. The spike (`spikes/plan-trace/`) does it with the same pieces: arrows move the trace to
the nearest ticket in that direction, a click on the picture is mapped from screen cells to picture pixels to
plan coordinates and hits a ticket, and the status line reads "needs 11 · unblocks 3".

A picture cannot restyle itself, so every trace change is a new render. Two measurements made that fast enough:

- **Fonts dominate resvg's time.** Rendering the plan with the HelveticaNeue `.ttc` collection took 178 ms;
  with two plain Arial `.ttf` files, 57 ms; with no text at all, 10 ms. Rasterizing only the visible part
  saved almost nothing, because the font parsing is per render, not per pixel.
- **No PNG in between.** resvg's pixels go straight into `NativeImage.fromRgba` and on to OpenTUI, skipping a
  ~100 ms PNG encode and the matching decode.

A trace change now costs ~80 ms end to end; panning stays a crop and costs nothing extra.

### 26. A showcase: what OpenTUI can draw, and what it takes

The app now carries a tour of OpenTUI (`4`, or `bun run showcase`): 48 live demos in five groups, written by
five agents in parallel against one small contract — a demo is a component that gets `focused`, `width` and
`height`, and handles keys only through `useDemoKeys`. A shared smoke test renders every demo, moves the keys
into it and back out, and fails on any console error. A sixth group, Sound, came later: the first pass missed
OpenTUI's audio engine entirely, so the showcase now has 51 demos.

| Group | Demos |
| --- | --- |
| Text & layout | text styles, borders and titles, a flex playground, scrollbox, a sticky log with two-axis scroll, a scrollbar on an external model, ASCII fonts, colours, Unicode and wrapping, selection and links |
| Input | toggles, checkboxes (tri-state), radio groups, buttons, text input, textarea, select, tab select, slider, a form, `@opentui/keymap` sequences and a leader key |
| Data & code | TextTable, an interactive table, a pivot table, a file tree, a JSON tree, diff (unified and split), code with a line-number gutter, OpenTUI's markdown, an 18k-row list |
| Graphics & motion | a FrameBuffer canvas (plasma, fire, Life), charts from cells (braille, eighth blocks), timeline and easing, Kitty images, QR codes, 26 post-processing effects, three.js on WebGPU, MP4 video |
| Sound | a sound pad (loaded sounds, voices, mix groups, pan, a looping voice, a scope of the master tap), a generated PCM stream with a spectrum, microphone capture with WAV recording and playback |
| System | keyboard inspector, paste, mouse, focus, selection, terminal capabilities, console overlay, notifications and program status, clipboard, an embedded terminal on a real PTY |

What it showed about OpenTUI:

- **The primitives are strong; the widgets are few.** There is no toggle, checkbox, radio, button, tree view or
  interactive table: each is a `<box>` and some `<text>`, keys and mouse handlers. That is quick to write and
  looks right, but every app will write its own.
- **Several components are Core-only** (TextTable, Slider, ScrollBar, FrameBuffer, EmbeddedTerminal) and reach
  React through `extend()`, where props set only in a constructor do not survive: ScrollBar's and Slider's
  `onChange` are read once, so a React update is ignored. ScrollBar needed a small subclass.
- **`keyBindings` replaces an input's own bindings.** An `<input>` adds "enter submits" in its constructor;
  setting `keyBindings` from React replaces the whole list, and enter silently stops working. This bit the app
  itself: since the shortcut work, enter in a form's TITLE no longer moved to the description. Fixed with
  `INPUT_KEY_BINDINGS`, and covered by a test now.
- **Listener order is subscription order.** A demo mounted after the showcase heard keys second, so it could not
  keep `esc`; demo handlers now subscribe with `prependListener`.
- **Select, TabSelect and Slider ignore the mouse** (clicks do nothing; Slider has no keyboard support).
  **TextTable** has no per-column alignment and no row selection; **Diff** has no word-level highlighting and
  shows only the first file of a patch.
- **`truncate` cuts the middle of a line**, and a box title that does not fit is dropped, not shortened.
- **A live render loop breaks headless tests.** three.js's WebGPU renderer starts its own animation loop on the
  renderer, so it never goes idle and `flush()` times out; the 3D demo stops that loop and draws on its own tick.
- **Rex** supports Kitty graphics, the Kitty keyboard protocol, OSC 52 and program status (OSC 7501), but no
  desktop notifications. The embedded terminal runs a real shell over Bun's PTY.
- **Audio is native and complete, and easy to miss.** `Audio` (miniaudio in the Zig layer) decodes WAV, FLAC and MP3,
  mixes 32 voices with pan and named groups, streams raw `f32le` PCM from an async generator, captures from an input
  device as a `ReadableStream<Float32Array>` and records straight to WAV. There is no completion event for a voice and
  no pause for a stream (dispose and open another), and capture has one owner per engine, so listening must stop
  before recording starts. The master tap gives the last mixed frames for a scope or a spectrum; the FFT is ours.
- **Pace a generated stream by `framesPlayed`, not the wall clock.** The native input queue is 256 KiB, about 0.7 s of
  stereo float, so a generator that runs free makes every key change late; ours waits until it is less than 120 ms
  ahead of what the device has played. The same counter tells the UI which step is audible now.
- **An audio demo opens nothing until a key asks for it.** The engine is created on the first key and disposed when the
  demo unmounts, so browsing the showcase and its smoke test never open a sound device or a microphone. The engine
  itself runs headless (`startMixer()` and `mixFrames()`), which is how `tests/sound.test.ts` checks pan and groups.

### 27. The plan as cells: a FrameBuffer instead of a picture (spike)

> **Done since (section 31, "Round two"):** cells are the only drawing. `PlanView`, `DiagramViewer`, `raster.ts`,
> `viewport.ts`, `planToSvg` and the resvg dependency are deleted, `p` opens the cell plan and `o` is no key.
> `createImageSafeRenderer` stays, because rich pages show picture files. What follows is the spike as written.

The plan and the Mermaid diagrams were pictures: SVG, rasterized by resvg, shown with Kitty graphics. The spike
draws both as terminal cells in a `FrameBuffer` and puts the two side by side: `p` opens the plan as a picture
and `o` as cells (either key flips an open plan and keeps the traced ticket); in the page reader `i` opens a
page's diagrams as pictures and `u` as cells. The code is in `src/spike-cells/`.

**Decision: the real version draws cells only.** Compared by eye in Rex on a 60-ticket, ten-lane plan, the cell
version won clearly.

A `FrameBuffer` is a grid of cells (a character, a foreground and a background colour), not pixels. "Native"
means the grid lives in OpenTUI's Zig layer and is composited there.

How the plan is drawn (`plan-cells.ts`, pure except for the paint function):

- **The same layout, in cells.** `layoutPlan` is unchanged: lanes are rows, a column is the dependency depth. A
  card is 28×2 cells with a coloured bar on its left; the card's background says its readiness, and `✓ ▶ ● ○`
  finally work, because the glyphs come from the terminal's font and not from resvg's.
- **Edges at right angles, routed so they stay readable.** Every gutter between two columns holds one vertical
  *trunk* per source, so two sources never share a vertical line, and the gutter grows with the number of trunks.
  An edge that skips columns travels along a *track*: the empty row under its source (or over it, whichever is
  free), so it never runs behind a card where it would look like that card's own edge. Inside a gutter the trunks
  are ordered so that a stub entering on a row sits left of a trunk leaving on that row; otherwise the two overlap
  and read as one edge.
- **A cell holds direction bits** (north, east, south, west) that edges add to as they pass; the bits pick the
  box-drawing character, so corners, junctions and crossings come out by themselves.
- **A trace is drawn alone and heavy.** A cell has one foreground colour, so a crossing cannot be two colours:
  a traced edge replaces whatever is under it and is drawn with heavy lines (`━ ┃ ┏`), amber for "needs" and blue
  for "unblocks", while the rest fades.
- **Three densities stand in for zoom,** because a cell cannot be scaled: normal (title and details), compact
  (one line per card) and mini (labels only). `0` picks the densest one that fits the screen.
- **Headers that do not scroll.** The step header and the lane names are painted last, at fixed positions; a
  lane's name stays on screen for as long as any of the lane does. A picture cannot do this.
- **Only the visible part is painted,** with the scroll offset subtracted from every coordinate. The buffer clips
  negative positions itself, so panning is just painting again.

Measured on the drawing code, headless (a trace change is a full redraw in both versions):

| | Cells | Picture |
| --- | --- | --- |
| Trace change, 29 tickets | 0.3 ms | 83 ms |
| Trace change, 60 tickets | 0.6 ms | 205 ms |
| Size, 60 tickets | 398×68 cells (mini: 157×39) | 6260×2888 px, 69 MiB decoded |

What cells gave beyond speed: any terminal instead of Kitty or Sixel only; no z-index rewrite, image transport,
font files or resolution polling; a click is a cell lookup; and the real drawing is tested as a frame, colours
included, where the picture could only be tested through its text fallback. What they cost: no curves, and no
true zoomed-out overview (in mini density the edges dominate the labels).

What it taught about `FrameBuffer`:

- It is Core-only: a subclass registered with `extend()` (`canvas.ts`). **A resize reallocates the buffer and
  clears it,** so the subclass repaints from `onResize`, and nothing else has to know when layout changed.
- **Paint in `useLayoutEffect`, not `useEffect`.** With `useEffect` the first frame after a change showed the old
  buffer (blank on mount); a headless test caught it.
- `OptimizedBuffer.create` with a `ResourceContext` draws without a renderer or a terminal, and `getSpanLines()`
  returns text with colours: the painting is unit-tested directly.
- A per-cell `setCell` loop over a 200×50 view costs well under a millisecond.
- Its cells are not selectable: copying a title from the plan would need selection support written for it.

Mermaid as cells (`mermaid-cells.ts`) needs no layout of ours: beautiful-mermaid's text renderer colours its
output with truecolor escape codes, which are parsed back into spans and drawn with `drawText`. The result is
only as good as that library's text layout: spacing is generous and a state diagram's start node is an odd
empty box.

For the real version:

1. Make cells the only renderer, and delete the picture path: `planToSvg`, `raster.ts`, `viewport.ts`, the image
   mode of `DiagramViewer`, `createImageSafeRenderer` (its z-index, SIGWINCH and transport workarounds exist only
   for pictures) and the `@resvg/resvg-js` dependency (3.4 MB of native code per platform).
2. Replace the text fallback too: the cell drawing works everywhere, and `poc-projecttui plan` can print the same
   grid from a standalone buffer.
3. Colour the Mermaid text inside pages the same way, so the reader and the viewer agree.
4. Known rough edges of the router: when both rows next to a card are taken, two sources share a track and their
   edges can merge; trunk order does not try to minimise crossings; a faded edge loses its first cells where a
   traced one runs over it.
5. Not built: selecting and copying text from the plan, panning by dragging.
6. Not checked: the light theme, and how touchpad scrolling feels (a wheel step is a whole cell now).
7. Not tried: OpenTUI's full custom-renderable API. `CellCanvasRenderable` subclasses `FrameBufferRenderable`, so it
   paints into an offscreen buffer and its owner works out the size (`SceneBlock` passes the scene's bounds as
   `width` and `height`). A renderable of its own could report an intrinsic size to the layout and paint straight
   into the frame from `renderSelf`. Whether that is simpler or faster here is unmeasured; it is the obvious
   alternative to look at before the cell canvas becomes permanent.

### 28. Folders in the docs list, and icons from the terminal's font

Pages can live in folders now. Two things fell out of building it.

**There is no tree view, so the tree is rows.** OpenTUI has no tree component (item 15 again). The docs list is a
pure function, `buildDocTree(docs, folders, collapsed)` in `src/lib/doc-tree.ts`, that flattens the folders and
pages into the rows the list draws, with a depth for the indent. Keyboard and mouse then work on a flat list, as
before: `↑`/`↓` move through the rows, `→`/`←` open and close a folder (and `←` on a page climbs to its folder),
a click on a folder toggles it. The selection is "a page or a folder, by path", and closing a folder around the
selection moves the selection onto the folder so it never points at a hidden row.

**A folder is a directory, and a page's name becomes its path.** `DocMeta.name` is "Guides/Setup", the identity
used by the selection, the modals and the CLI; `title` ("Setup") is what the UI shows, so section 12 still holds
for the file name. Typing a path into the editor's NAME field puts the page in that folder, and a different path
moves it. Every segment is cleaned like a document name, so `..` and hidden directories cannot get in. Folders
are listed from disk, not inferred from pages, so an empty folder survives a reload.

**Icons: what OpenTUI does and does not do.** OpenTUI has no icon set and no font control. It writes characters
into cells, and the *terminal* draws each one with its own font. [Nerd Fonts](https://www.nerdfonts.com/) are
patched programming fonts that put thousands of icons (Font Awesome, Codicons, Octicons, …) in Unicode's Private
Use Area, so an icon is just `"\uf07b"` in a `<text>`. It takes `fg` like any text, so it follows the theme.

What we learned getting them on screen:

- **Nothing can ask the terminal whether its font has a glyph.** A missing glyph is an empty box. So the icon set
  is a choice (`src/icons.ts`): the env var `PROJECTTUI_ICONS`, then `config.json`, then a guess. Only Ghostty and
  WezTerm ship the Nerd Font symbols built in; everywhere else the default stays plain Unicode. `I` switches.
- **The font is the terminal's, for every program.** With a Nerd Font installed, most terminals use it as a
  *fallback*: the app's text stays in the main font and only the icons come from the Nerd Font. Rex does this; it
  has no symbols of its own and drew the icons from the FiraCode Nerd Font installed on the machine.
- **Stay in the Basic Multilingual Plane.** The Material Design icons live at U+F0000 and above: two UTF-16 units
  in a JS string, which breaks a `.length`-based `truncate()`. The set uses Font Awesome and Codicons only, and a
  test checks that every glyph is one code unit and one cell (`Bun.stringWidth`).
- **"Mono" variants matter.** Both OpenTUI and the terminal count an icon as one cell, but a non-Mono Nerd Font
  draws it wider, so it touches the next character. Always put a space after an icon.
- **The icon replaces the disclosure mark.** With an open and a closed folder icon, a `▾`/`▸` in front is noise,
  so the Nerd Font set drops it; the Unicode set keeps it, because there it is the only sign of a folder.
- **An icon slot is an element, not an empty string.** When the Unicode set has no icon, the row renders no
  `<text>` for it, instead of one with `content=""`, so the row never depends on how an empty text behaves.
- **Verified by a screenshot of Rex**, as with pictures (item 13): a probe (`spikes/nerd-glyphs/probe.ts`)
  printed candidate glyphs in a pane, then the app itself was captured with the icons on.

Single-letter global keys are a shared namespace and they are running out: `g` was claimed by a spike while the
icon toggle was being written, and only a test caught it. A key layer (next step 4) would make such clashes an
error.

### 29. Other diagram types as cells: flowchart, state, C4, sequence (spike)

> **Decided since (section 31, "Round two"):** our own drawing won. beautiful-mermaid, the `b` before/after toggle,
> the `i` picture viewer for diagrams and the old coloured-cells viewer are gone, and diagrams are drawn in rich
> pages only. What follows is the spike as it was written, comparison included.

The question: the plan drawn as cells worked so well, can the same approach draw the diagrams people actually put
in docs — flowcharts, C4, sequence diagrams? The spike says yes, and it shows where the work is. The code is in
`src/spike-diagrams/`; `g` opens a gallery of four made-up diagrams, and pages draw their own.

**What carries over from the plan unchanged:** cells in a `FrameBuffer`, direction bits per cell that pick the
box-drawing character, "a lit edge is drawn alone and heavy", pan with sticky headers, focus by arrows or a click
with the incoming edges amber and the outgoing ones blue, hit-testing as a cell lookup. That became one shared
*scene* (boxes, frames, routed edges, labels, text) and one painter (`scene.ts`).

**What is per diagram type is the layout,** and the types fall into two families:

- **Boxes and arrows** (flowchart, state, C4; class, ER and deployment would be the same) share a layered layout
  (`layered.ts`: cycles broken by DFS, layers by longest path, barycentre ordering, x by pulling towards
  neighbours) and a router (`router.ts`).
- **Rows over time** (sequence; a timeline or Gantt chart would be the same) need no search at all: participants
  are columns, every event takes the next rows, and the only constraint is that a gap holds the widest label
  that spans it. It is the best fit for a terminal, and the participant header stays on screen while scrolling.

How it is built, and what it taught:

- **A router that only knows obstacles.** The plan routes with rules that only fit its own layout (trunks in the
  gutters, tracks under the cards). Any other layout needs a router, so this one is an A* search over cells, with
  the direction of travel in the state so that a bend costs something. Boxes are walls, a frame's border is
  crossed straight at a price, two different edges never run along the same cell (they would read as one), and
  edges from one source may share cells, which draws a fan-out as a tree. A cost for running next to another edge
  stops two lines from reading as one double line.
- **Groups are laid out inside first, then placed as one big node.** That keeps a C4 boundary's members together.
  The catch: one level up, the boundary is a single node, so the external systems were ordered as if every edge
  left from its middle, and the payment provider landed far from the worker that calls it. The fix was to let an
  edge into a group carry the x of the node it really ends at, which inner levels already know.
- **Labels are placed last, greedily,** above or below a horizontal run, beside a vertical one, and as a last
  resort on the line itself. One label of the C4 sample still finds no room; it is listed in the diagram's notes
  and shown when its edge is focused.
- **Mermaid syntax, our own parsers.** The data is the Mermaid a page already holds: flowchart, `stateDiagram`,
  `sequenceDiagram`, and Mermaid's own C4 syntax, read by small parsers for the subset we draw. No library.
  Mermaid's front matter (`---\ntitle: …\n---`) gives the title.
- **Check a lenient parser against the strict one.** Our parser accepted a `title` line in a flowchart, which real
  Mermaid does not; the before/after comparison showed it, because beautiful-mermaid drew a box called "title".
  beautiful-mermaid in turn rejects front matter, so the old path now strips it.

**In pages.** A flowchart, state, C4 or sequence fence is drawn inline as cells, cropped to what is drawn, with a
caption; a click on it, or `u`, opens it full screen with focus and panning. Other kinds (class, ER, xy charts)
keep beautiful-mermaid's text. The docs list preview only names the diagram, as before.

- **A `FrameBuffer` sits in flowing content like any other renderable.** Inside the reader's scrollbox it scrolls
  and is clipped at the viewport's edge, checked in a real terminal. It only needs its height up front, which the
  crop gives.
- **`b` in the reader flips a page between before and after:** beautiful-mermaid's text inline and its coloured
  cells on `u`, against ours. Kept so the two can be compared until one is chosen.

Measured, layout and routing together:

| | Size (cells) | Build |
| --- | --- | --- |
| Flowchart, 14 nodes, a subgraph, a loop | 105×77 | ~9 ms |
| State, 10 states, a composite state | 69×90 | ~7 ms |
| C4 containers, 11 elements, 11 relationships | 164×62 | ~12 ms |
| Sequence, 6 participants, 15 messages, blocks | 177×68 | ~1 ms |

**Not decided yet: ours or beautiful-mermaid's.** Both are reasonable:

| | Ours (cells, own layout) | beautiful-mermaid (text) |
| --- | --- | --- |
| Interaction | focus, trace in and out, pan, sticky headers | pan only |
| Coverage | flowchart, state, C4, sequence (a subset of each) | flowchart, state, sequence, class, ER, xy charts; no C4 |
| Layout | top to bottom only; greedy labels | both directions; generous spacing |
| Looks | the same visual language as the plan | its own; a state diagram's start is an odd box |
| Cost | ours to maintain: parsers, layout, router (~2,500 lines) | a dependency; no work |
| Mermaid fidelity | our subset, more lenient than Mermaid | Mermaid's syntax, minus front matter |

Rough edges: a diagram wider than the page is cut at the right edge inline (the C4 and sequence samples are 164
and 177 columns); no left-to-right layout; crossings are reduced, not minimised; no zoom-out beyond C4's
"descriptions off" (`-`); text in a drawing cannot be selected. Not checked by eye: the colours and the light
theme.

### 30. Comments on a page, like Google Docs (spike)

The question: can a page carry discussions the way a Google Doc does — highlight a part, start a thread — in a
terminal, with no library? Yes. Whether it belongs in the product is not decided; this section is what it took,
and what to delete if it goes.

What it does: in the reader, drag over text (or press `v` for a keyboard caret) and `c` to comment. The text stays
highlighted and the thread sits in a panel beside the page (below it under 90 columns; `m` hides it). `]` `[` step
through threads, `r` replies, `x` resolves, `d d` deletes, a click on a highlight picks its thread. The docs list
shows a page's open-thread count, and `docs comments list|add|reply|resolve|reopen|rm` does the same from a shell.

**What OpenTUI gives, found with a throwaway probe before any design:**

- **A selection reports offsets, not only text.** `selection.selectedRenderables` lists the selected `<text>`
  nodes, and each one's `getSelection()` is a `{start, end}` over its own text, across its spans and wrapped
  lines. A drag over two paragraphs gives one range per node, and the node's `id` comes through, so a selection
  can be traced back to a markdown block.
- **The offsets are display columns.** A selection holding `日本語` was 43 wide for 40 characters. Converting
  needs a walk over graphemes (`Intl.Segmenter`) summing `Bun.stringWidth`; both are built in. The same unit is
  used by a text node's `lineInfo`, which maps a click or a caret to a wrapped line.
- **A highlight is a span with a background.** Split the inline tokens at the range's edges and give the pieces
  a `bg`. It scrolls with the text and needs nothing from the renderer.
- **A selection can be driven from code** (`startSelection`, `updateSelection`), but the app copies every
  selection to the clipboard (section 20), so a keyboard caret built on it would copy on each keypress. The caret
  is drawn as a highlight instead, and its movement is a pure function over the page's text.

**The real problem is anchoring, not drawing.** Google Docs can store positions because it owns every edit. Here a
page is a file that the editor, the command line and other tools rewrite, and our parser keeps no source
positions. So a thread stores a quote: the selected text as it is *rendered* (inline markers stripped), about 30
characters before and after, and a position hint. On every read the quote is looked up again: at the hint first,
then anywhere on the page, the surrounding text choosing between repeats. A quote that is gone leaves the thread
*detached*: still listed, with its original text. Saving a page in the app refreshes the hints.

- **A page is cut into segments,** one per `<text>` the reader draws: a heading, a paragraph, a list item, a
  quote, a code line. The segment's key is the node's `id`, which ties a selection, a highlight, a click and a
  scroll target to the same piece of text. Tables and diagrams have no segments: a table cell is padded and cut
  on screen, so its offsets do not map back to its content.
- **Threads live in a file next to the page,** `docs/<name>.comments.jsonl`, one thread per line. Renaming or
  deleting a folder carries them with no code, the docs list ignores them (it reads `.md` only), and they diff
  like the rest of the project.
- **The composer is one more place where typed letters reach global keys** (section 4). The plan key runs before
  the modal gate, so a typed "p" opened the plan until the reader told the app it was taking text.
- **Opening the panel re-wraps the page under a live selection,** so `c` clears the renderer's selection at once
  and the page draws the pending range itself.

Built by four subagents from written briefs, in three steps: the pure core and storage first, then the reader and
the command line side by side (disjoint files), then the keyboard caret and the list count. About 1,750 lines of
code and 2,350 of tests (about 150 tests); the reader's hook is the largest single piece.

Rough edges: no fuzzy matching, so editing the quoted words detaches the thread; a short quote that still sits at
its old position after an edit is taken without checking its surroundings; a page renamed outside the app loses
its comments unless the sidecar is renamed too; selecting to comment also copies; tabs in a code line count as
zero columns; the caret can stop on the invisible space at a wrap. Checked in a real terminal as text only: the
highlight and caret colours, in both themes, have not been looked at.

**If it goes,** delete `src/lib/comments.ts`, `src/lib/caret.ts`, `src/useReaderComments.ts`,
`src/components/CommentsPanel.tsx`, `src/cli/comments-command.ts`, `src/cli/quote.ts` and their five test files,
then follow the type errors: the thread methods and sidecar handling in `storage.ts`, `highlights` and the ids in
`MarkdownView`, the reader's wiring and `typingRef` in `app.tsx`, the count in `doc-tree.ts` and `DocsView`, the
three theme colours, the icon and the help rows. The sidecar files in `docs/` are then inert.

### 31. Rich pages: tabs, expanders and live widgets in a document (spike)

The question: can there be a second kind of page, next to markdown, that is built from richer UI (tabs,
expanders and whatever else OpenTUI can draw), that people can still comment on, and that both an agent and a
person can write? Yes to all three. Whether it stays is not decided; this section is the reasoning, what was
built, and what to delete.

**Three ways to make a page a UI, and the one chosen:**

| | A. Markdown plus directives (built) | B. A JSON tree of components | C. The page is a TSX module |
| --- | --- | --- | --- |
| What a page is | text: markdown, `::: tabs` containers, `::items` widgets | `{type: "tabs", children: [...]}` | code that returns OpenTUI elements |
| An agent writes it | yes; one `docs new --stdin`, checked by `docs check` | yes; validates well | yes |
| A person writes it | in the existing textarea, plus a block menu | not by hand: needs a structural editor built first | only a programmer |
| Comments | yes: the text is known without running anything | yes, same reason | no: the text exists only after the code runs |
| What it can show | the widgets we give it | the widgets we give it | anything |
| Risk | none new | none new | a page runs with the app's full access |
| Diffs, merges | line by line | prose escaped inside JSON strings | as code |

A and B are the same model (a tree of blocks whose leaves are markdown) in two spellings; A's spelling is the one
a person can also type, so B buys nothing until there is a structural editor, and then it can be added as a
second serialisation. C was tried (`spikes/rich-doc/jsx-page.tsx`): Bun imports and renders a `.tsx` page in
about 11 ms, so it is feasible, but the page read `process.env` on the way, and a page stored outside the app's
folder resolves its own copy of React and dies with "Invalid hook call". A document that can run code is a
plugin, not a document.

**What was built first** (`src/lib/rich.ts`, `src/rich/`, about 1,400 lines and 21 tests; "Round two" below added more):

- A page is rich when its front matter says `kind: rich`. It is still a `.md` file in `docs/`, so storage,
  folders, renaming, the docs list and the command line needed no change. A markdown page is never parsed for
  directives, so the two kinds cannot leak into each other.
- Containers: `tabs` / `tab`, `details` (an expander), `callout` (note, tip, warning, danger), `columns` /
  `column`. They nest. Widgets: `::items` (a live, filtered list of work items), `::progress` (done of all, live),
  `::meter`. `- [ ]` lines are checkboxes; ticking one rewrites that line of the file. Everything between is
  markdown, drawn by the existing `MarkdownView`, diagrams included.
- The reader: `tab` and `shift+tab` move between the widgets on screen, `←` `→` switch tabs, `space` or `enter`
  opens an expander or ticks a task, and the mouse does all three. `esc` leaves the widget, then the reader.
- The editor (`N` in the docs view, `e` on a rich page): the source on the left, the page it makes on the right,
  the first problem with its line under both, and `F2` (or `ctrl+g`) opens a menu that inserts a block at the
  cursor. The preview hides under 100 columns.
- For agents: `docs syntax` prints the format, `docs check <page>` lists problems with line numbers and exits 1
  if there are any. The parser never throws; what it does not understand stays as text and is reported.

**What it took from OpenTUI, and what it did not need:**

- **Nothing new from the renderer.** Tabs and expanders are React conditionals over boxes and text; a tab label is
  a `<text>` with a background and a click handler. OpenTUI's own `<tab-select>` was not used: it ignores the
  mouse (section 26) and wants the focus, which in a page belongs to the reader.
- **Focus is ours.** The reader keeps one "focus stop" id; the stops are computed from the tree and the UI state
  (only what is on screen), so there is no focus state inside any widget. This is section 9's lesson again.
- **UI state lives beside the tree, never in it.** Which tab is shown and what is open are two maps keyed by node
  id (a node's path, `1.0.2`). The same source always parses to the same tree.
- **Switching a tab must remount its body.** The body is keyed by the tab's id; without the key React would morph
  one tab's blocks into the other's, which is the crash of section 14 waiting to happen.

**Comments carried over with three small changes,** because section 30 anchored threads to rendered text per
segment, not to markdown:

1. Segment keys got a prefix. Each markdown node of a rich page is drawn by its own `MarkdownView` with the id
   prefix `r<node id>`, and `pageSegments` (which the store, the reader and the command line all call) builds the
   segments of a rich page the same way. Task text is a segment too.
2. **Segments come from the source, not from what is mounted.** A closed tab has no text nodes, but its segments
   still exist, so a thread there stays "open" instead of "detached", its anchor does not depend on what a reader
   had open, and `docs comments add --quote` finds text in any tab.
3. The reader's hook asks the page to reveal a segment (pick its tab, open its expander) before scrolling to a
   thread, and the keyboard caret and selections skip segments that have no element.

Ticking a task with a comment on it keeps the comment: the tick goes through `updateDoc`, which re-anchors.

**Checked how:** 21 tests (the model, the reader with keys and mouse, comments across tabs, the editor, the
command line); the whole suite passes. In a real Rex pane, as text only: keys, a mouse click on a tab, a tick
reaching the file, `N`, `F2` and a save. Not looked at: colours, the light theme, how the page feels to read.

**Rough edges:** tab, expander and callout titles and the widgets' rows cannot be commented on (they are not
segments); columns stack only in the narrow preview, not in
a narrow reader; a tick rewrites the whole file, so a simultaneous edit elsewhere loses; the docs list does not
mark rich pages (the preview's path line does); `docs show` prints the source; the editor is text plus a menu, so
moving a block is cut and paste; revealing a thread's tab waits 30 ms for React before scrolling. There is no
input widget (a text field in a page): it is drawable, but it needs an answer to "where does the value go".

**Round two: links, a table, the plan, pictures, and diagrams moved here.** The first version was liked, so it
grew, with one line drawn on purpose: a page may *show* the project and *navigate* it, but it does not *change*
work items. Ticking a page's own checkbox is the only write. Acting on items from a page (cycling a status in a
table row) is the first step towards building apps inside the app, and that is undecided.

- **Links are focus stops.** A markdown link to a page (`[text](Guides/Setup)`: a path, a path next to the
  linking page, or just a title) or to a work item (`[text](item:<id or title>)`) takes `tab`, opens with
  `enter` or a click, and `esc` comes back. A link is a span inside a text node, not a node, so it cannot hold a
  mouse handler or a focus of its own: the focused link is drawn by the markdown view (a token index in a segment),
  and a click is mapped back from the cell to the text with the same `lineInfo` arithmetic the comments use
  (section 30). Web links are drawn as before and are not stops.
- **Coming back needs the page as it was left.** A modal that opens another replaces it, so the reader unmounts.
  The app keeps each rich page's UI state, focus and scroll by page name and hands them back on mount, which also
  made the open tab survive closing the reader. The reader reads the page again on mount, because a tick may have
  rewritten it.
- **`::table`** is a work-item table: `←` `→` pick the sort column, `s` reverses, `↑` `↓` move a row cursor,
  `enter` opens the item; a click on a header sorts, on a row opens. The sort and the cursor are UI state next to
  the tabs.
- **`::plan`** draws the dependency plan of the filtered items as cells (section 27's painter in an inline
  canvas, cut at the page's right edge); `enter` or a click opens the full plan with tracing, on those items only.
- **Pictures:** `::image src=…` or a `![caption](path)` line. The path is looked up in the project folder, then
  in `.projecttui/`, and a path that climbs out of either is refused. The row count comes from the picture's
  own size once it has loaded. Without Kitty graphics OpenTUI falls back to block characters by itself. The
  narrow preview names a picture instead of drawing it.
- **Diagrams left markdown.** `mermaid` and `chart` fences are parsed as diagrams only for a rich page
  (`parseMarkdown(source, { diagrams: true })`); in a markdown page a fence is a code block, whatever its
  language. The rule is now simple: markdown is text, everything drawn or interactive is a rich page. The
  full-screen diagram view (`u`, or a click) moved to the rich reader, and the markdown reader lost `u`, `i`
  and `b`.
- **beautiful-mermaid is gone,** and with it the text rendering, the SVG-to-picture path for diagrams and the old
  coloured-cells viewer (about 330 lines). A mermaid kind we do not draw (class, ER, gantt…) now says so and
  shows its source.
- **The plan's picture went too** (next step 12): `p` opens the cell plan, and `PlanView`, `DiagramViewer`,
  `raster.ts`, `viewport.ts`, `planToSvg` and the resvg dependency are deleted, about 1,000 lines with their
  tests. The two pictures the app still generates (the demo page's chart, the showcase's image) are computed as
  pixels and written by a 60-line PNG encoder (`src/lib/png.ts`). `createImageSafeRenderer` stays: picture
  files in pages need its z-index fix.

Checked: 30 tests in the rich suite and the whole suite; in a real Rex pane as text: a link and back, the table
sort, the plan block, a diagram full screen.

**Pictures were looked at in Rex** (screenshots): sharp at any pane width, cut correctly where a scrolled page
clips them at the top, gone when scrolled away, redrawn on the way back. One fix came out of looking: the row
count assumed a cell twice as tall as wide and left a gap, so it now comes from the image's own `getFittedSize`,
which uses the terminal's real cell shape. Other terminals have not been looked at.

More rough edges: the plan block and wide diagrams are cut at the
right edge instead of scrolling; a link in a heading or a table cell is not a stop; `truncate` cuts the middle
of a long title in a table (section 26).

**If it goes,** delete `src/lib/rich.ts`, `src/rich/`, `tests/rich.test.tsx`, `scripts/seed-rich-demo.ts` and
`spikes/rich-doc/`, then follow the type errors: `richSegments` and the branch in `pageSegments`
(`src/lib/comments.ts`), `onReveal` and the mounted checks in `useReaderComments`, the two branches and `N` in
`app.tsx`, the branch in `DocsView`, `docs check` and `docs syntax`, the help rows. `idPrefix` in `MarkdownView`
and `segmentsOf` can stay; it is harmless. Since round two there is one more thing to decide first: diagrams are
drawn only here, so removing rich pages means giving `MarkdownView` its `diagrams="render"` default back.

### 32. Search: one palette for tickets and pages (spike)

`/` or `ctrl+k` opens a palette over the main screen, a ticket's detail or the page reader, the same places the plan
key works, and `esc` goes back there. It searches work items and pages together. Every term has to match somewhere,
and the ranking is layered so that a title always beats the body: title prefix, word start, substring, then a fuzzy
subsequence (`rlc` finds "Release checklist"); then tag, assignee, status or folder; then the body, with the
matching line shown under the result. An empty query lists everything newest first, so it is also a recent list.
Opening a result from the main screen also selects it on the board or in the docs list, so `esc` lands on it.

The ranking is pure (`src/lib/search.ts`); the palette is `src/components/CommandPalette.tsx` and a `palette`
modal in `app.tsx`. `tests/search.test.tsx` covers both.

The shortcut was meant to be `⌘⇧P`. OpenTUI does receive it: the kitty keyboard protocol is on by default, so `⌘`
arrives as `super`, and a test with `kittyKeyboard: true` passed. In Rex the physical keys never reach the app,
because Rex opens its own command palette on `⌘⇧P`; `rex send-key super+shift+p` had looked fine, since it goes
around Rex's own bindings. The lesson extends section 21: the terminal owns its `⌘` shortcuts, and a test that
injects a key says nothing about whether a person can press it. `/` is the usual search key in terminal apps and
`ctrl+k` the Slack and Linear habit; neither was taken. The palette's own keys are `↑↓` (or `ctrl+n/p`), `enter`
and `esc`, and a click opens a row.

Left out: the palette searches but runs no commands, despite the name. Every page is read from disk each time it
opens, which is fine at this size and would want an index for a large project. The body line has inline markers
stripped but is the source, not the rendered page, and matches in a page are not highlighted when it opens.

## What we did not build

Deliberately out of scope for a PoC: syncing, multiple projects, users, rich editing, drag and drop, custom
statuses, full-text search beyond the palette (section 32), attachments. There is also no undo, no file watching (the `r` key reloads), and the command line
has no interactive `edit` yet.

## Next steps if this continues

1. Move the item store to a single JSON document with a schema version, or keep JSONL but append events.
2. Add a proper "focus model" instead of the modal-replaces-tree trick, so the board stays visible behind detail.
3. Use `@opentui/keymap` for the command layer instead of one big `useKeyboard` handler.
4. Package the app with `bun build --compile` so the command does not depend on the source checkout.
5. Move the theme switcher into the sidebar as a third menu entry once the "two menu items" rule is relaxed.
6. Grow the command line: `issues edit` that opens `$EDITOR`, bulk moves, and `docs export` to a single file.
7. Draw the chart in a `FrameBuffer` for half-cell bars, and add a burndown chart once the store keeps history.
   The cell canvas from section 27 is the starting point.
8. Docs folders: remember which folders are closed, drag a page onto a folder, and give `docs list` a tree
   output. Icons could also mark a page that holds a diagram.
9. Decide what a plan lane is (tag, assignee, a field of its own), and let the plan filter by lane.
10. Retire the hand-drawn diagram engine in favour of Mermaid, or keep it for the drawings Mermaid lays out badly.
11. Done: cells are the only renderer for the plan and for diagrams (section 31, round two). Left from section
    27's list: `poc-projecttui plan` still prints the older text grid, not the cell drawing.
12. Diagrams are ours now (section 31, round two). Still missing: a left-to-right layout, a fit-to-width mode for
    wide diagrams inline, and parsers for class and ER diagrams.
13. Decide whether comments stay (section 30). If they do: fuzzy re-anchoring for edited quotes, comments on
    table cells and diagrams, a look at the colours in both themes, and file watching so a thread added from the
    shell shows up without `r`.
14. Rich pages (section 31): decide whether a page may act on work items (a status change from a table row), or
    stays read-and-navigate. Then: comments on titles and widget rows, a structural editor (move, wrap and unwrap
    blocks) and with it possibly a JSON spelling, charts from the board, stat tiles, saved choices, an outline, a
    mark in the docs list, links in markdown pages too, and a look at the colours and at pictures in each terminal.
15. Showcase gaps: microphone capture, recording and playback in the Sound group have not been checked in a real
    terminal (the idle screen and device switching have). Not shown at all: the custom-renderable API (intrinsic
    size, `renderSelf`; see section 27, item 7) and `@opentui/ssh`, which serves the app over SSH but needs a new
    dependency and its own entry point.
16. Search (section 32): commands in the palette (new item, switch view, toggle theme), highlight the match in
    the opened page, and an index instead of reading every page on open.

## Reproducing

```
cd poc-projecttui
bun install
bun test
bun run typecheck
npm link      # makes `poc-projecttui` available on PATH
cd /any/folder && poc-projecttui

# the same project, without the UI
cd /any/folder && poc-projecttui issues list --status=todo
cd /any/folder && poc-projecttui docs show "My report" | less

# publish this report as a page of a project folder
bun scripts/publish-report.ts /any/folder "My report"
```
