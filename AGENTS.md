# hacopa

A terminal project tracker: a CLI for people and agents, and a TUI. The design is in
`docs/v0.1-approach.md` and the work plan in `docs/v0.1-plan.md`.

## Stack

- Bun 1.4.4, run straight from the TypeScript source.
- TypeScript in strict mode, type-checked with `tsc`.
- OpenTUI 0.9.2 (`@opentui/core`, `@opentui/react`, `@opentui/keymap`) with React for the TUI.
- SQLite through `bun:sqlite`.
- Biome for lint and format. `bun test` for tests.

## Commands

| Command | What it does |
| --- | --- |
| `bun install --frozen-lockfile` | install exactly what `bun.lock` lists |
| `bun run check` | the pin check, lint, the type check and the tests; must pass before every merge |
| `bun run check-pins` | `scripts/check-pins.ts`: exact versions, no trusted dependencies, Bun 1.4.4, no `ws` or `react-devtools-core` |
| `bun run lint` | `biome check .`; `bunx biome check --write .` applies the fixes |
| `bun run typecheck` | `tsc --noEmit` |
| `bun run test` | `bun test` over `tests/` |
| `bun link` | puts `hacopa` in `~/.bun/bin`, running from this checkout; that folder has to be on `PATH` |

## Dependencies

- Every version in `package.json` is exact, and `bun.lock` is committed.
- `trustedDependencies` stays empty, so no dependency runs an install script.
- `bunfig.toml` turns off peer installs: `@opentui/react` lists `ws` and `react-devtools-core` as
  peers for React DevTools, which opens a WebSocket. A peer that hacopa needs is added to
  `package.json` by name.

## Layers

| Folder | Holds | May import |
| --- | --- | --- |
| `src/core` | pure domain: statuses, tickets, dependencies, rank, validation, escape stripping, errors, themes as data | nothing outside `core`; no file, database, network or OpenTUI module |
| `src/log` | the diagnostic logger | `core` |
| `src/store` | the async provider interface, the SQLite provider, the registry, settings files, paths | `core` |
| `src/service` | every mutation; the only caller of `store` | `core`, `store`, `log` |
| `src/cli` | argument parsing, commands, output | `core`, `service`, `log` |
| `src/tui` | the TUI | `core`, `service`, `log`, `@opentui/*`, `react` |

- Only `src/tui` imports `@opentui/*` or `react`. `src/main.ts` reaches `src/tui` only through
  `import()`, so the CLI never loads OpenTUI.
- No code in `src/` uses `eval`, `new Function`, `fetch`, `WebSocket`, `Bun.serve` or `Bun.connect`.
  Biome enforces it.

## Other folders

- `tests/` mirrors `src/`. `tests/opentui/` holds the OpenTUI probes.
- `scripts/` holds development scripts.
- `skill/` holds the hand-written hacopa skill.
- `spikes/` holds experiments with their own `package.json`. They are outside `bun run check`, the
  type check, lint and the tests.

## Data folder

- hacopa keeps its data in `~/.hacopa`. The environment variable `HACOPA_HOME` replaces it.
- Tests and development never touch the real `~/.hacopa`. `tests/preload.ts` runs before every test
  run: it sets `HACOPA_HOME` to a new temporary folder and fails the run if the data folder is the
  real one.

## OpenTUI

`docs/opentui-notes.md` holds what OpenTUI 0.9.2 does and the probe behind each rule. After an OpenTUI
bump, run `bun test tests/opentui` and update the notes.

- The renderer runs with `exitOnCtrlC: false`, `consoleMode: "disabled"`, `openConsoleOnError: false`
  and `autoFocus: false`. The mouse is on.
- hacopa enters the alternate screen itself before it creates the renderer: OpenTUI writes its
  terminal queries before it switches, and Terminal.app shows them as text on the main screen.
- OpenTUI does not end the app on an uncaught error. hacopa's root error boundary and its
  `uncaughtException` and `unhandledRejection` handlers call `renderer.destroy()`, await
  `renderer.closed`, log the stack and exit 1. On SIGINT, SIGTERM and SIGHUP OpenTUI restores the
  terminal itself; hacopa exits with `128 + n`.
- OpenTUI empties the terminal title on exit: hacopa saves the title on the terminal's title stack
  before the renderer starts and restores it after exit.
- `console.*` and the keymap's `warning` and `error` events go to the log.
- Keys:
  - The keymap is the one key dispatcher. It runs before `useKeyboard` listeners, and every listener
    sees keys typed into a focused field.
  - A layer stays active while a field has focus. The global and page layers carry an `enabled` check
    that is false while `renderer.currentFocusedEditor` is set.
  - `mod+` needs `registerModBindings`. A command bound to `mod+<letter>` is also bound to
    `ctrl+<letter>`: without the Kitty keyboard protocol `cmd+r` arrives as a plain `r`, and Rex, tmux
    and Terminal.app keep `cmd+r` and `cmd+k` for themselves. Hints show the `ctrl+` binding where the
    terminal does not report `super`.
  - Refresh repaints every cell, since a terminal can clear the screen behind the app:
    `renderer.resize()` one row smaller and then back. `requestRender()` repaints only what changed.
  - Key handlers read app state from the external store, never from a React closure.
  - `keyBindings` on an input are merged over its defaults but drop "enter submits": a single-line
    field's list includes `{ name: "return", action: "submit" }`.
- Clipboard: OpenTUI copies nothing on a mouse selection. The app copies on selection release, pastes
  through the field's `handlePaste()`, and skips the host read on a remote session.
- React:
  - An element never switches between the `content` prop and children, and never drops `content`. A
    block that changes type gets a new key.
  - Focus is the `focused` prop. A click moves focus by changing state.
  - A Core renderable registered with `extend()` keeps the callbacks it was created with: pass a stable
    function that calls the latest handler through a ref.
  - A `FrameBuffer` subclass repaints from `onResize` and is painted in `useLayoutEffect`.
- Layout:
  - A growing scrollbox gets `flexBasis: 0`. Headers and footers get `flexShrink: 0`.
  - Growing columns get `flexGrow: 1, flexBasis: 0`.
  - `truncate` cuts the middle, and a box title that does not fit is dropped: the widget kit cuts at
    the end with `…` itself.
- Selection offsets and `lineInfo` are in display columns, not string indices.
- The renderer's background is set at creation; a theme switch also calls `setBackgroundColor()`. A
  theme sets the text colour too: OpenTUI's default text is white on any background.
- The Tree-sitter client is never the default one, which writes to `~/.local/share/opentui`; tests give
  it a temporary data path. Every wait on its worker has a timeout.

### Headless tests

- A headless TUI test renders with `testRender()` from `@opentui/react/test-utils` and reads the frame
  with `captureCharFrame()`. It disposes the renderer inside `act()`.
- `tests/opentui/harness.ts`: `renderersPerTest()` mounts and disposes renderers, `step()` runs a
  change in `act()` and draws a frame, `extendForFile()` registers components for one file.
- `testRender()` defaults to `exitOnCtrlC: true`; a test that presses `ctrl+c` turns it off.
- `pressKey("tab")` types the letters `t`, `a`, `b`. Use `pressTab()`, `pressArrow()`, `pressEnter()`
  or a key code name such as `pressKey("TAB")`. Enter is named `return`.
- A click hits the last drawn layout: draw a frame after a change, then click.
- A lone `esc` arrives 20 ms after it is sent: pass a `ManualClock` and advance it. Never send `esc`
  and a letter back to back; they arrive as `meta+` the letter.
- A test never touches the system clipboard: it uses `createClipboard()` over a fake host and terminal.
- Pty and by-hand checks live in `spikes/opentui-0.9.2/`.
