# TUI

Architecture contracts, extension points, and non-obvious traps for `src/tui/`. See
`docs/architecture.md` for the high-level startup/exit lifecycle, provider stack, and external
`AppStore` architecture, and `docs/opentui.md` for OpenTUI runtime quirks. Screen layouts, keys, and
hint wording live in code and tests.

## Start-up, state and exit traps

- `src/main.ts` loads `src/tui/main.tsx` via dynamic `import()` only when `process.stdout.isTTY` and
  `tuiLine()` (`src/cli/tui-line.ts`) accepts the arguments, keeping OpenTUI out of CLI startup.
- Production React is required: dev React leaks `performance` measures on every commit, and Bun
  picks the JSX runtime from `NODE_ENV` at process start (mixing production React with dev JSX
  crashes on `jsxDEV`). `src/main.ts`'s shebang sets `NODE_ENV=production` and `--no-env-file` (so
  a working directory's `.env` cannot redirect `HACOPA_HOME`), and strips `DEV` (otherwise OpenTUI
  loads React DevTools and opens a WebSocket). Compiled builds need
  `--define process.env.NODE_ENV="production"`.
- Before touching the terminal, `runTui()` calls `findOrCreateProject()` (`src/tui/main.tsx`):
  `no-project` auto-creates a project named after the directory unless `--project` or an open target
  (`ticket|page|plan|milestone open`) was passed, in which case `no-project` fails before any bytes
  reach the terminal. `StartPage` is retained for tests and the null-project state; live `runTui()`
  never opens it.
- The project opens after the first frame (`openAppState()`). If opening fails (e.g. failed
  migration or `schema-version`), `startFailure()` tears down the TUI and prints the full notice on
  stderr (exit 1) rather than letting the one-line notice bar truncate a backup path. Once open,
  `offerAgentSkill()` prompts once while `agentSkills` is unset and an agent exists under `HOME`.
- The update check (`src/tui/update-check.ts`) starts after the project is attached and is not
  awaited, so neither the first frame nor the agent question waits on the network. Only a compiled
  binary checks (`isCompiledBinary(Bun.main)`): a run from the source is a checkout, and tests never
  reach the network. `HACOPA_TEST_UPDATE_SOURCES` (`<latest.json URL> <release URL>`) points it at
  another server, which `scripts/smoke-binary.ts` uses. Its news sets `update` in the app state and
  becomes the notice unless one is on show.
- `AppStore` (`src/tui/state/app-state.ts`) serializes every service call on one queue so reads
  never overtake later writes and dependent actions resolve against current state on their turn.
  `open(project)` closes the previous handle only after the new one loads; a failed handle closes
  immediately.
- Every service read/write starts with `checkProjectSchema()`. A schema mismatch flips `readOnly` on
  permanently (even across `refresh()`) until another project loads.
- `refresh()` is manual-only (no polling, timers, or file watchers) and diffs against known writes
  (`diffRefresh()` in `src/tui/state/refresh-changes.ts`), so TUI writes that add/remove page or
  ticket comments must update known comment ids/counts or the next refresh flags the TUI's own work.
- Any state update replacing the project closes pushed screens (`ticket`, `doc`, `milestone`, `plan`,
  `description` overlay) for records no longer present, showing a deletion notice.
- Unknown stored theme names fall back to `hacopa` (`DEFAULT_THEME` in `src/core/themes/names.ts`)
  with a notice; corrupt settings fall back to defaults. Each look problem is shown and logged once,
  not repeated on refresh while unchanged.
- `HACOPA_TEST_CRASH=component|timer|promise` (`src/tui/test-crash.tsx`) is test-only.

## Commands, layers and focus gate

- Every action is registered in `APP_COMMANDS` (`src/tui/commands/app-commands.ts`) with a stable
  dotted `id` (never rename: user `keyBindings` reference it). `createCommandRegistry()` rejects
  duplicate ids, multi-key defaults, or same-layer default collisions. A handler returning `false`
  passes the key to the next matching binding or focused field.
- Layer priority (highest first): `field:<name>` → `overlay:<name>` → `page:<name>` → `stack` →
  `global`. **Every non-field layer is disabled while `renderer.currentFocusedEditor` is set** so
  typing reaches the field; any key that must work inside a field belongs in a field layer. A
  `field:` layer with `within: true` runs at `WITHIN_PRIORITY` (below direct `focus` field layers),
  so the focused widget handles keys before its enclosing form/dialog/page.
- **Command handlers must read `app.getState()` when they run**, never values captured in a React
  closure (consecutive key presses before a render would read stale state).
- Arrow navigation falls through when a widget or text field consumes the key: `RowsControl` returns
  `false` at ends, and arrow commands in `field:`/`within` layers must return `false` while
  `arrowInField()` (`src/tui/widgets/commands.ts`) says the focused text field can still move its
  cursor.
- `useUnsavedWork()` (`src/tui/shell/unsaved-work.ts`): every form, editor, or composer holding
  unsaved text must call it so Quit prompts instead of silently discarding work (`ConfirmDialog`
  always defaults focus to Cancel). Anything else that closes screens from outside them, as a page
  key or a click in the header, goes through `leaveScreens()` (`src/tui/shell/leave.ts`).
- `available(context)` hides unusable commands from footer, help, and palette and prevents them from
  stealing keys from lower layers. Views whose availability or dynamic `footer.order` reads React
  state must call `useAvailabilityReport(value)` (`src/tui/commands/availability.ts`) so the footer
  re-evaluates. Tickets views report their cursor via `useShownTicket()` so actions use
  `shownTicket(app)`.
- Invalid user `keyBindings` entries (unknown id, multi-key string, same-layer collision) drop only
  that command's override and log a warning with ids only, never key strings. `mod+<letter>`
  automatically registers a `ctrl+<letter>` partner (`withCtrlPartners()`).

## Screen stack and dialogs

- `ScreenSet` (`src/tui/shell/screens.tsx`) maps each `ScreenKind` to its title, layer, and
  component (`page:` fills the page area; `overlay:` positions itself; `apart` screens such as
  settings highlight no header tab).
- The stack keeps every screen mounted so covered screens retain React state; covered pages hide
  with `visible={false}`. Screens must gate their bindings and focus on `useScreen()` (`isTop`,
  `active`). Any `useKeyboard` listener still fires while covered and must check `isTop`.
- Dialogs (`src/tui/shell/dialogs.tsx`) push a `dialog` screen while a host beside `AppStore` holds
  the dialog props and promise by screen id. If the screen leaves the stack any other way (such as
  `showPage()`), the promise resolves as cancelled.
- The notice line clears via a keymap `key` intercept before the key's command runs, preserving any
  notice set by that command.
- The command palette ranks commands and entities via `rankMatches()` capped at `MOST_MATCHES`
  (budgeted in `bench/tui/shell/palette.test.tsx`). Closing **must blur the palette's input before
  unmounting** (a removed field keeps focus until renderer destroy) and invoke the chosen action
  from effect cleanup so it runs against the restored screen and focus.
- List filter bars share `filterCommands()` / `filterControl()`
  (`src/tui/commands/filter-commands.ts`). Any write that selects a record hidden by the active
  filter clears the filter so the selection remains visible.

## Widget kit contracts

- Enforced by `tests/architecture.test.ts`: stored content reaches the screen only through
  `src/tui/widgets/` (which strips escapes via `core/sanitize`), `<text>`/`<span>`/etc. live only in
  `src/tui/widgets/`, and colours come exclusively from `useColours()`/`useIcons()` tokens.
- `Text` accepts only text/Span children (throws on arbitrary JSX elements). `Line` truncates at the
  end with `…` in display cells (`Bun.stringWidth`, grapheme-safe). `kit-line` and `kit-box`
  (`src/tui/widgets/renderables.ts`) refit text and box titles in `onResize` with no React state;
  `kit-scroll-bar` updates go through `sizeScrollBar()` (see `docs/opentui.md`).
- Callers own widget state (`FocusProps`, `useControl()`, `nearest()`). `List`, `Tree`, and `Table`
  virtualize visible rows only.
- `Select` dropdowns and `Tree` hover labels render in `position="absolute"` boxes with `surface`
  background and `zIndex` on both the widget and ancestor wrappers (such as a form's focused field).
  Open `Select` lists re-measure clipping ancestors (`roomAround()`) in `renderBefore` on every
  frame because OpenTUI emits no move event.
- `Form` uses a `focus-within` layer; `changed` compares against mount values (pass a new `key` when
  reloading). It scrolls only when its parent permits shrinking and clips only while overflowing (so
  non-overflowing forms do not clip open selects). Inside `onSizeChange`, read geometry via
  `getLayout()` (a renderable's own `y`/`height` may still be the previous frame's). While a
  textarea has focus, check cursor visibility in `renderBefore` because `onCursorChange` does not
  fire for cursor keys. `Form` with `arrange` does not scroll. Empty `Dialog` or `Form` throws.
- `TextArea` calls `setText()` only when the value differs. `TextEditor` holds its own buffer and
  reads `plainText` only on save and close (never per keystroke, keeping 1 MB pages fast per
  `bench/tui/docs/editor.test.tsx`); it never strips escapes since `<textarea>` displays control
  characters safely in caret notation.
- `Canvas` (`kit-canvas`) paints a `CellPicture` (`src/core/drawing/picture.ts`) into a frame buffer
  only on resize, a new painter function, or a theme change. Before first layout it skips painting
  (buffer has a placeholder size); laid out with zero room it keeps its last buffer. Callers must
  sanitize stored text when building the picture.
- `SaveMark` ticks via `useAnimationTick` only while spinning, so `ManualClock` tests drive it and
  it never acts as a refresh timer.

## Editing keys and clipboard

- Every `<input>` / `<textarea>` must use `useTextField("input" | "textarea", active?)`
  (`src/tui/editing/field.tsx`) to bind `field:text` (copy/cut/paste) and override OpenTUI's
  line/text-move selection collapse (see `docs/opentui.md`).
- `editingFamily()` reads `editingKeys` once at startup (`platform` → `mac` on macOS, `pc`
  elsewhere); `fieldKeyBindings()` supplies only overrides over OpenTUI's mac defaults.
- `ctrl+c` runs `selection.copy` while text is selected and falls through to Quit when empty (never
  quits inside a focused text field). `SelectionClipboard` copies on mouse release; because OpenTUI
  emits no clear event, `page:selection` checks for selected text per frame.
- `AppClipboard` starts the host clipboard lazily on first local copy/paste and disposes it after
  `renderer.closed`. On `remote` sessions (or unsupported Linux hosts), copies go over OSC 52 alone,
  host clipboard never starts, and paste shows the terminal-paste notice.

## Per-screen state, caching and sync traps

- **Tickets**: `hideDoneBefore` is snapshotted on open, refresh, and setting change — never
  evaluated against a live clock — so tickets do not vanish mid-session. Every Tickets view and
  selection rule must read via `onShow()` (`ticket-selection.ts`) and keep selection valid via
  `shownSelection()` / `selectionAfterChange()` in the same state change as writes. Board columns
  measure room in lines (cards with milestones are taller) and virtualize visible cards. Ticket
  detail passes a `readOnly` reader (`useDescriptionData()`) that omits write callbacks (`pageId`,
  `body`, `save`, `tick`), keeps the reader at one tree position across `WIDE_TICKET_COLUMNS`
  resizes, and draws comments as `MarkdownLine` rows (never a nested `<Reader>`).
- **Docs**: `folder.collapsed` is the sole persisted UI state, loaded into `closed` on open and
  written back via `setFoldersCollapsed()` on the write queue (awaited by `settled()` on exit;
  skipped when `readOnly` or while a filter forces folders open with `keepOpen`). Page bodies and
  threads load lazily only for shown pages (dropped when unshown; never fetched in components).
  Folder and page ids overlap, so tree keys use `f<id>` and `p<id>`. `doc-editor` captures its
  initial body and etag once, saves against each returned etag, ignores refreshes, and stays mounted
  if its page is deleted elsewhere. Page/folder renames and moves run `pathChange()` in their queued
  turn, diffing pre/post store paths and parsing only bodies containing `[[` (skipping case-only
  renames) to report broken links. Archived pages are read-only and excluded from Inbox and palette;
  `docsView()` filters `live` vs `archived` while sharing `closed`.
- **Inbox**: Marking items read when shown (only while the page view with active thread or ticket
  detail is the top screen, via `readInbox()` re-checking unread state on its queue turn and
  skipping when `readOnly`) is the sole read-triggered write. `pushDoc(id, { threadId })` drops
  held threads lacking `threadId` so the view does not drop the thread before the fresh read lands;
  `inbox.open` refreshes first if the target ticket/page is missing from state.
- **Milestones & Plans**: Tickets store milestone names, so any write reloading milestones
  (`withMilestones()`) also reloads tickets via `ticketsAfter()` if a milestone was renamed or
  deleted. Because plan counts, `missing` warnings, and filters depend on tickets and milestone
  renames, plans reload alongside milestones on open, refresh, and ticket/milestone writes. Edit
  forms save atomically against their opened etag; plan `x` rewrites the filter with `filterWithout()`
  and reloads on `conflict` or `plan-filter` refusal.
- **Plan view**: Uses pure `planView` state (`src/tui/state/plan-view.ts`); `milestonePlan()`
  synthesizes an unstored plan keyed per milestone record. Caches in three tiers — layout per
  tickets+plan → geometry per layout+density → routes per geometry — shared with the reader's
  `::plan` block; painters must never bypass `planGraphOf()` / `geometryOf()`. `planPicture()`
  rasterizes only viewport edges (avoiding O(n²) full-plan buffers), and every paint clamps stored
  pan to current bounds (writes/refreshes can shrink a plan without a resize).
- **Diagram view**: Holds `(pageId, fenceIndex)`, never source text, and closes if the page or drawn
  fence disappears. Caches fences by body text string (not object identity, since refresh allocates
  new strings), diagrams by source string, and highlights/bounds per scene; painters must not call
  `diagramOf()` directly. Always render via `viewScene(drawn, view, size)` at the paint size — never
  `shownDiagram()` (uses last drawn size) and never `drawn.scene` (ignores mind-map `collapsed`
  state). Zoom levels cache per full diagram via `levelDiagram()`.

## The reader

- `src/tui/widgets/markdown/` renders pages (never OpenTUI's `<markdown>`, checked by
  `tests/architecture.test.ts`). `layout.ts` is pure; `Reader` parses once per `body` and caches
  layout per width (ignoring zero width when hidden; reserving the scrollbar column so width stays
  stable), and lays out again when the screen's height changes, as a diagram's rows depend on it.
  `ReaderModel` lives outside React and writes visible rows directly into `kit-page-line`
  renderables so scroll and resize trigger zero React renders. Key `<Reader>` by page id.
- **Extension points**: custom `:::`/`::` blocks register in `BLOCK_SPECS`
  (`src/core/markdown/block-specs.ts`) and `BLOCK_VIEWS` (`views.ts`); custom fenced languages
  register lowercase in `FENCE_VIEWS` (implement `reveal(key)` to show source when revealing an
  anchored thread); markdown stops hook into `MARKDOWN_STOPS`; extra stop keys use `stopCommand()`
  in `APP_COMMANDS`; extra context fields extend `ReaderData` via TypeScript declaration merging and
  `usePageData()`.
- Web links are terminal hyperlinks (OSC 8): a run's `link`, set from `webLinkUrl()`
  (`src/core/markdown/web-link.ts`, http, https and mailto only, percent-encoded to printable
  ASCII), becomes the chunk's `link`, and the terminal opens it as it opens a URL it detects in the
  text. hacopa never opens a URL itself, so a link opens on the machine of the person at the
  terminal, over ssh or a multiplexer too. OpenTUI sends hyperlinks only when the terminal reports
  them.
- Only visible content emits stops (hidden tabs/expanders emit none until opened via
  `context.state`; revealing a thread opens ancestor containers and calls fence `reveal()` first).
  `readOnly` omits write stops (such as task ticks). Task ticks queue via `tickTask()` against the
  visible etag and no-op if a refresh/conflict replaced the body.
- `fitRows` sizing: line count is unknown until slots get a width, so the reader measures out-of-flow
  at `opacity: 0` until the model reports its height (fitting one frame after first layout without
  shifting surrounding content).
- **Overlays and segments**: thread highlights, search highlights, keyboard selection, and the caret
  paint per visible slot in `ReaderModel.lineAt()` via `splitTokens()`, leaving `PageLayout`
  untouched so caret, find, and thread moves skip relayout. `segmentsOf()` is lazy; every run of
  page text must carry its segment key and starting column so `segmentAt()` maps selections back
  (marks, bars, and padding omit segment metadata). In-document find (`DocumentSearchIndex` in
  `src/core/markdown/search.ts`) converts match indices to display columns lazily per visible
  segment only, skips fences whose `FenceView.hidesCode()` hides raw source (such as rendered
  Mermaid diagrams), skips undrawn matches (such as dropped narrow table columns), auto-expands
  closed `details`/`tabs`, docks `FindBar` at bottom-right when a top match sits behind it, keeps
  `FindBar` visible until `escape` (switching `READER_FIND_CLOSE_LAYER` between direct focus and
  `within: true` so `escape` beats `PAGE_THREADS_LAYER`), and relies on `PageView` gating
  `PAGE_THREADS_LAYER` with `noFieldFocused()` so typing in `FindBar` never triggers thread keys.
  `ReaderModel` calls `notifyAvailability()` whenever visible stops, focus, selection, find state,
  or select mode changes.
- **Code wider than its room** scrolls sideways in a `Reader` (static `MarkdownLines` wrap it).
  `PageLine.runs` then holds only what shows before any scroll, and `regions` the whole code lines:
  read a line's text with `eachFullRun()` and what it draws with `splicedRuns()`
  (`code-scroll.ts`), never from `runs`. Whatever rebuilds a line around another's runs must pass its
  regions on with `movedRegions()`, or the block stops scrolling there.
- Code highlighting runs synchronously via `tokenizeCode()` (`src/core/markdown/syntax/`), cached
  per page in `ReaderModel`, and falls back to plain text past `MOST_HIGHLIGHTED_CHARS`.
