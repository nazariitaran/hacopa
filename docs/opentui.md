# OpenTUI

Sections refer to each other by name; they may be in a sibling file of `docs/`.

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
    sees keys typed into a focused field. `useKeyboard` is only for `src/tui/commands/` and
    `src/tui/widgets/`; everything else binds keys through command layers or `useBindings`.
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
  - A command that returns `false` lets the key go on to the next binding that matches it, in its
    layer or a lower one, and the key reaches the field when none takes it.
- Clipboard: OpenTUI copies nothing on a mouse selection. The app copies on selection release, pastes
  through the field's `handlePaste()`, and on a remote session copies through the terminal's OSC 52
  alone and never reads or starts the host clipboard.
- A selection made with `shift` and a key holds the character after the cursor too (row K10).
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
  theme sets the text colour too: OpenTUI's default text is white on any background. Every `<text>`
  gets `fg`, and every box that draws a border gets `borderColor` and, with a title, `titleColor`.
  OpenTUI fills a box's blank cells with a white foreground, which a space never shows.
- Tree-sitter: hacopa's client is the only one, made by `treeSitterClient()` in
  `src/tui/widgets/markdown/highlighter.ts` with `treeSitterFolder()` as its data path and OpenTUI's
  bundled worker named as `workerPath`. Nothing calls `getTreeSitterClient()`,
  `addFiletypeParser()` or `addDefaultParsers()`. hacopa draws no `<code>`, which the architecture
  test allows only inside the widget kit: one without the `treeSitterClient` prop makes OpenTUI's
  default client, which writes to `~/.local/share/opentui`. The client is asked only for the bundled
  grammars (`TREE_SITTER_FILETYPES`); `TOKENIZER_FILETYPES` are highlighted by built-in tokenizers
  in `src/core/syntax-highlight.ts`. Tests give a client a temporary data path; every wait on its
  worker has a timeout.

