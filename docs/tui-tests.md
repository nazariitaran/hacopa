# Tests of the TUI

Testing conventions, harnesses, and timing traps for `tests/tui/`. See `docs/opentui.md` for the
underlying OpenTUI behaviours.

## Headless tests

- Render with `testRender()` from `@opentui/react/test-utils`, read frames with
  `captureCharFrame()`, and dispose the renderer inside `act()`.
- `testRender()` defaults to `exitOnCtrlC: true`; pass `exitOnCtrlC: false` in any test that presses
  `ctrl+c`.
- `pressKey("tab")` types `t`, `a`, `b`. Use `pressTab()`, `pressArrow()`, `pressEnter()`, or a key
  code name like `pressKey("TAB")`. Enter is named `return`.
- Click hit-testing reads the last drawn layout: render a frame after any state change before
  clicking.
- A lone `esc` waits 20 ms (see `docs/opentui.md`): pass a `ManualClock` and advance it 20 ms. Never
  send `esc` and a letter back to back (arrives as `meta+<letter>`).
- Tests never touch the real system clipboard: use `createClipboard()` over a fake host/terminal.
  `tests/preload.ts` installs `tests/system-clipboard.ts`, which blocks OpenTUI's host clipboard and
  OS clipboard binaries (`pbcopy`, `pbpaste`, `xclip`, `xsel`, `wl-copy`, `wl-paste`, `clip.exe`)
  and fails the test in `afterEach` even if caught. Native host clipboard calls are intercepted via
  a `Bun.plugin` load hook on `@opentui/core`, so non-TUI test runs pay zero overhead.

## Harnesses

- `tests/tui/render.ts`: `withLook()` wraps in a fixed look (dark, Unicode icons by default);
  `memoryClipboard()` provides an in-memory clipboard; `mountPerTest()` wraps `testRender()` with
  `exitOnCtrlC: false`, `autoFocus: false`, and an in-memory clipboard, disposing after each test.
  Its `renderOnce()` draws inside `act()` (layout hooks set React state); `step()` runs the action
  in one `act()` and the render in a second, because React flushes updates queued inside `act()`
  only as it ends. Always call app actions inside `step()` or `act()`.
- Two async `act()` calls that overlap leave React's act scope open, and no later mount in the file
  renders ("the root did not render"). A test that times out keeps running while the next ones do,
  so `step()`, `renderOnce()` and the dispose in `afterEach` run their acts one after another, and
  a renderer takes no more once the test that mounted it has ended. So never call `step()` or a
  mounted `renderOnce()` inside a `step()` action: it waits for its own turn until the test times
  out. A bare `await act()` in a test is outside that queue.
- `tests/tui/commands/harness.tsx`: `mountApp()` wires the root frame and providers as `runTui()`
  does (`followLook` tracks theme/icon changes). Both `mountApp()` and `loadedApp()`
  (`tests/tui/state/helpers.ts`) set `icons` to `unicode` so assertions can spell glyphs; a bare
  `freshHome()` (`tests/workspace.ts`) uses the default Nerd Font set.
- `tests/tui/tickets/helpers.tsx`: `ticketsProject()` seeds exact tickets in rank order;
  `mountTickets()` opens the Tickets page; `runElsewhere()` runs a separate hacopa process against
  the same data folder; `cliJson()` runs the CLI in-process to verify CLI agreement.
- `tests/tui/widgets/helpers.tsx` and `tests/tui/frame.ts`: locate rows, cells, and form fields by
  content (`cursorLine()`, `unmark()`, `tabToField()`, `cellOf()`, `coloursOf()`), never hardcoded
  cursor glyphs, mark widths, or tab counts. `until()` draws one extra frame after its predicate
  holds so layout-triggered updates settle.
- Assert the whole footer, header, and global command list only in `tests/tui/commands/` and
  `tests/tui/shell/`; feature tests assert only the hint they own.

## PTY tests

- `tests/tui/pty.ts`: `runPty()` spawns under a pty, records timestamped bytes, passes the exact
  `env` given, and optionally answers Kitty protocol queries (without replies, OpenTUI never pushes
  the Kitty protocol). `PtySession.resize()` sends `SIGWINCH` explicitly because resizing a
  `Bun.Terminal` does not signal the child.
- `tests/tui/pty.test.ts` runs `src/main.ts` with an isolated `HACOPA_HOME`. Wait for a run of the
  header rule (`─`) as the first frame (diff updates can split spaced text across chunks), and under
  Kitty protocol wait for the push sequence (`\e[>5u`) before sending keys or signals.
