# Tests of the TUI

Sections refer to each other by name; they may be in a sibling file of `docs/`.

## Headless tests

- A headless TUI test renders with `testRender()` from `@opentui/react/test-utils` and reads the frame
  with `captureCharFrame()`. It disposes the renderer inside `act()`.
- `testRender()` defaults to `exitOnCtrlC: true`; a test that presses `ctrl+c` turns it off.
- `pressKey("tab")` types the letters `t`, `a`, `b`. Use `pressTab()`, `pressArrow()`, `pressEnter()`
  or a key code name such as `pressKey("TAB")`. Enter is named `return`.
- A click hits the last drawn layout: draw a frame after a change, then click.
- A lone `esc` arrives 20 ms after it is sent: pass a `ManualClock` and advance it. Never send `esc`
  and a letter back to back; they arrive as `meta+` the letter.
- A test never touches the system clipboard: it uses `createClipboard()` over a fake host and terminal.
  `tests/preload.ts` installs `tests/system-clipboard.ts`, which refuses OpenTUI's host clipboard
  and `pbcopy`, `pbpaste`, `xclip`, `xsel`, `wl-copy`, `wl-paste` and `clip.exe`: the call throws,
  and the preload's `afterEach` fails the test even when it caught the error. The host clipboard's
  native calls are replaced by a `Bun.plugin` load hook as `@opentui/core` loads, so a run that
  never loads OpenTUI pays nothing for it.

## Harnesses

- `tests/tui/render.ts`: `withLook()` wraps a node in a fixed look (dark, Unicode icons, by
  default); `memoryClipboard()` is the in-memory clipboard; `mountPerTest()` wraps `testRender()`
  with `exitOnCtrlC` and `autoFocus` off, as the app runs, and an in-memory clipboard, and disposes
  every renderer after its test. Its `renderOnce()` draws inside `act()`: a frame's layout runs
  size, scroll and keymap hooks that set React state. `step()` runs the change in one `act()` and
  the frame in another, since React applies what an `act()` queued only as it ends.
- A test that calls an app action while a frame is mounted calls it inside `step()` or `act()`.
- `tests/tui/commands/harness.tsx`: `mountApp()` mounts the root frame with the keymap, the registry
  and the providers as `runTui()` wires them; `followLook` makes the look follow the app state as in
  the app. It and `loadedApp()` in `tests/tui/state/helpers.ts` set `icons` to `unicode` in their
  data folder, so a frame holds glyphs a test can spell; an app state made on a bare `freshHome()`
  (`tests/workspace.ts`) draws the default Nerd Font set.
- `tests/tui/tickets/helpers.tsx` is for the Tickets views' tests: `ticketsProject()` creates a
  project holding exactly the tickets given, through the service in rank order; `mountTickets()`
  mounts the app over the Tickets page; `runElsewhere()` runs hacopa in a process of its own on the
  same data folder, and `cliJson()` runs the CLI in-process, to check "the CLI agrees".
- `tests/tui/widgets/helpers.tsx`: `cursorLine()` returns the one line that holds `CURSOR`
  (`ICONS.unicode.cursor`), `cellOf()` and `coloursOf()` a text's cell and colours. A test finds
  what it checks by its content, not by a literal glyph or a fixed cell.
- `tests/tui/frame.ts` finds things by content: `cursorLine(frame, from)` returns the first line at
  or below `from` that holds the icon set's cursor mark, `unmark()` lets a pattern ignore the mark,
  and `tabToField()` reaches a form field by its label. A test never writes the cursor glyph, the
  mark's width or a count of tabs. A change that lands while a frame is drawn shows in the next
  frame, so its `until()` draws one more after its check holds.
- The whole footer, header and global command list are asserted only in `tests/tui/commands/` and
  `tests/tui/shell/`. A feature's test asserts only the hint it is about.
- `tests/tui/pty.ts`: `runPty()` runs a program under a pty and records every byte with its time. It
  can answer the terminal queries as a Kitty-protocol terminal does; without the replies OpenTUI
  never pushes the Kitty protocol. It passes exactly the `env` it is given.
- `PtySession.resize()` sends `SIGWINCH` itself: resizing a `Bun.Terminal` does not signal the
  child.
- `tests/tui/pty.test.ts` runs `src/main.ts` under a pty, each run with its own `HACOPA_HOME`. It
  waits for a run of the header's rule (`─`) as the first frame: the first frame can arrive as changes to a blank
  one, so text with spaces is not one run of bytes. In a Kitty-protocol terminal it also waits for
  the protocol push (`\e[>5u`) before it sends a key or a signal.
