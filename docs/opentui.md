# OpenTUI

Durable runtime quirks of OpenTUI 0.9.9 (`@opentui/core`, `@opentui/react`, `@opentui/keymap`) and
the rules hacopa follows for each.

## Renderer and terminal lifecycle

- `createCliRenderer()` runs with `exitOnCtrlC: false`, `consoleMode: "disabled"`,
  `openConsoleOnError: false`, `autoFocus: false`, and `useMouse: true` (default `exitOnCtrlC:
  true` destroys the renderer on the next tick after listeners see `ctrl+c`).
- Enter the alternate screen (`\x1b[?1049h`) before `createCliRenderer()`: OpenTUI sends capability
  queries first, and Terminal.app prints unrecognized queries onto the main screen.
- Save/restore the terminal title stack (`\x1b[22;0t` / `\x1b[23;0t`) around the renderer: OpenTUI
  clears the title (`\e]0;\a`) on exit with no restore.
- Paint the terminal background via OSC 11 (`\x1b]11;rgb:RR/GG/BB\x07`) on startup and theme switch
  (after `renderer.idle()` between frames, alongside `renderer.setBackgroundColor()`), and reset
  (`\x1b]111\x07`) on exit so Terminal.app margins match the theme. Default text is white on any
  background, so every `<text>` sets `fg` and bordered boxes set `borderColor`/`titleColor`.
- OpenTUI does not exit on uncaught errors. The error boundary and `uncaughtException`/
  `unhandledRejection` handlers log the stack, call `renderer.destroy()`, await `renderer.closed`,
  restore background/title, print one stderr line pointing to the log, and exit 1. On
  `SIGINT`/`SIGTERM`/`SIGHUP`, OpenTUI restores the terminal and hacopa exits `128 + n`.
- `console.*` and keymap `warning`/`error` events route to the logger. Full-screen refresh repaints
  via `renderer.resize()` one row smaller and back (`requestRender()` / same-size `resize()` repaint
  dirty cells only, leaving Terminal.app's `cmd+k` clear stale).

## React and layout quirks

- Never switch `<text>` from `content` to JSX children, or drop `content` (`undefined`/`null`),
  under the same key — crashes the reconciler (`Native scene text requires a string or branded
  StyledText`). Re-key blocks when type changes.
- `borderStyle` and `borderColor` setters on a box turn `border` back on even when `border={false}`.
  When conditionally rendering a borderless box (such as `FindBar`'s compact 1-row fallback), omit
  `borderStyle` and `borderColor` completely and re-key the box when switching between bordered and
  borderless modes.
- Focus is driven by `focused` (`autoFocus: false`); clicks update state instead of letting OpenTUI
  focus inputs directly.
- `extend()` renderables keep constructor-only callbacks (`onChange` on `SliderRenderable`/
  `ScrollBarRenderable`) across re-renders while setter props update; wrap callbacks via a ref.
  `FrameBufferRenderable` subclasses clear on resize: repaint in `onResize` and paint in
  `useLayoutEffect` (not `useEffect`).
- Growing `<scrollbox>` elements and flex columns need `flexBasis: 0` (`flexGrow: 1, flexBasis: 0`)
  to avoid pushing headers/footers out or collapsing; headers/footers need `flexShrink: 0`.
- `zIndex` orders siblings only. Floating overlays (`Select` lists, `Tree` hover labels) use
  `position="absolute"` + `backgroundColor` and raise themselves and every ancestor wrapper between
  them and covered siblings.
- Native scene boxes throw on `on("layout-changed")`. Use `onSizeChange`/`onResize` for size, and
  `renderBefore` (every drawn frame after layout) for screen coordinates or `<textarea>` cursor
  moves (`onCursorChange` does not fire on cursor keys).
- `ScrollBarRenderable` updates its thumb only when `viewportSize` changes, clamped to current
  `scrollSize`; growing `scrollSize` later leaves the thumb tiny. Resize scrollbars via
  `sizeScrollBar()` (`src/tui/widgets/scroll-bar.ts`).
- `truncate` cuts the middle and oversized box titles drop; the widget kit truncates at the end with
  `…` and shortens titles itself. Selection offsets and `lineInfo` are in display columns, not
  string indices (`lineWidthColsMax` is longest source line, not visual line).

## Keyboard, selection and clipboard quirks

- The keymap (`prependListener`) runs before `useKeyboard`, and all listeners see keys typed into
  focused inputs (`useKeyboard` is restricted to `src/tui/commands/` and `src/tui/widgets/`).
  Global/page layers need `enabled: () => renderer.currentFocusedEditor === null`; field bindings
  use `focus`/`focus-within` layers. Read external store state, never React closures; returning
  `false` passes the key through.
- Lone `escape` waits ~20 ms for CSI/meta disambiguation (`escape` + letter becomes `meta+<letter>`).
- `mod+` needs `registerModBindings`, resolving to `super` on macOS (only with Kitty keyboard
  protocol) and `ctrl` elsewhere. Always pair `mod+<letter>` with `ctrl+<letter>`: without Kitty
  `cmd+r` arrives as `r`, Terminal.app hijacks `cmd+r` (disables mouse reporting) and `cmd+k`
  (clears screen), and tmux strips Kitty. Rex maps `cmd+left`/`cmd+right` to `ctrl+a`/`ctrl+e`.
- `<input>` `keyBindings` merges over defaults but drops Enter-to-submit; include
  `{ name: "return", action: "submit" }`.
- Shift-selections in `<input>`/`<textarea>` include the character after the cursor. Line/text moves
  with a selection only collapse it; `useTextField()` overrides them to drop selection and move from
  the cursor. `<textarea>` shows control chars in caret notation; `plainText` keeps raw bytes.
- `clearSelection()` skips a renderable whose `selectable` is false by then, which keeps its
  highlight and its selected text. Never turn `selectable` off on one that may hold a selection, such
  as a pooled row: override `shouldStartSelection()` and `getSelectedText()` instead.
- OpenTUI copies nothing on mouse selection (`useSelectionHandler` fires on release, not clear) and
  fields bind no copy/cut/paste. App copies on release, pastes via `handlePaste()`, and on remote
  sessions writes OSC 52 only without starting or reading the host clipboard.

## No Tree-sitter or `<code>`

- Never install `web-tree-sitter`, construct `TreeSitterClient`, call `getTreeSitterClient()`,
  `addFiletypeParser()`, or `addDefaultParsers()`, or render `<code>` (spawns the default
  Tree-sitter client and writes to `~/.local/share/opentui`). Code highlighting is pure TypeScript
  in `src/core/syntax-highlight.ts`.

## Rechecking after an OpenTUI bump

1. Run `bun test tests/tui/pty.test.ts` and `bun scripts/bench-tui-start.ts`.
2. In Terminal.app, Rex, and tmux: check no startup queries leak, title restores, OSC 11 margins
   match and reset on exit, quit/crash/signals restore the terminal, and a page's markdown web
   link opens with the terminal's link click (an OSC 8 hyperlink where the terminal supports one).
3. Run `bun scripts/try-fields.tsx` in all three: verify `ctrl+`/`cmd+`, mouse copy/paste (and
   remote OSC 52), click cursor placement, shift-selections, and line moves.
4. Recheck `<text>` `content`/children switching, `ScrollBarRenderable` thumb sizing, and whether
   `<textarea>` `onCursorChange` / `layout-changed` still need `renderBefore`.
5. Confirm normal TUI runs never create `~/.local/share/opentui`.
