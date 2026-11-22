# OpenTUI 0.9.2 notes

What OpenTUI 0.9.2 does in the areas hacopa relies on, the rule hacopa follows for each, and the probe
that shows it. Pins: `@opentui/core`, `@opentui/react` and `@opentui/keymap` 0.9.2, `web-tree-sitter`
0.25.10, Bun 1.4.4. Measured on darwin arm64 (Apple M2 Max).

- Headless probes: `tests/opentui/`. They assert what 0.9.2 does, so after an OpenTUI bump
  `bun test tests/opentui` shows what changed. Then update this doc.
- Pty checks: `spikes/opentui-0.9.2/run-all.sh` writes `spikes/opentui-0.9.2/results/`.
- By-hand scripts: `spikes/opentui-0.9.2/`, run in Rex, tmux and Terminal.app.

## Open for milestone 4

**The Tree-sitter data path.** The default client writes to `~/.local/share/opentui`, outside hacopa's
data folder; a client given a `dataPath` writes only there (row D3). Milestone 4 decides the path for
step 4.5.

## Results

| # | Behaviour on 0.9.2 | Rule | Probe |
| --- | --- | --- | --- |
| K1 | Every `useKeyboard` listener sees a key typed into a focused input, in subscription order, before the input. `preventDefault()` keeps the key from the input; later listeners still run, with `defaultPrevented` set. `stopPropagation()` also skips the later listeners. `renderer.keyInput.prependListener` runs first; the keymap subscribes that way, so its bindings run before `useKeyboard`. | The keymap is the one key dispatcher. A handler that consumes a key calls `preventDefault()`, and `stopPropagation()` to keep it from later listeners. | `keys.test.tsx`, "global key listeners and a focused input" |
| K2 | A keymap layer is not turned off by a focused field: a global layer takes `q` and `r` from a focused input and runs their commands. A layer with `enabled: () => renderer.currentFocusedEditor === null` runs nothing while the input has focus, and the input gets the letters. A layer with `targetMode: "focus"` is active only while its target has focus. `mod+` needs `registerModBindings`; it resolves to `super` on macOS and `ctrl` on Linux, Windows and unknown platforms, from `process.platform`. `getCommandEntries()` lists every command with its fields and bindings. | Global and page layers carry the focus gate. Field bindings live in focus-targeted layers. Install `registerModBindings`. Build the keymap host with injectable metadata, so tests set the platform. | `keymap.test.tsx`, "keymap layers and a focused input", "mod+ bindings", "the command registry" |
| K3 | Two presses with no render between them: the second handler reads the old React state; a plain object outside React, changed by the first handler, reads the new value. | Commands read the external store's `getState()`, never a React closure. | `keys.test.tsx`, "the second handler sees the old React state, and an outside store sees the change" |
| K4 | Enter submits a plain `<input>`. With `keyBindings` set, enter no longer submits; adding `{ name: "return", action: "submit" }` brings it back. The list is merged over the defaults: only the input's own "enter submits" is lost. | A single-line field's bindings always include return to submit, and hold only overrides. | `editor-keys.test.tsx`, "keyBindings on an input" |
| K5 | The default editor keys are the macOS ones, with no platform switch. `ctrl+a`/`ctrl+e`: line start and end. `home`/`end`: start and end of the whole text, also in a multi-line textarea. `meta+left/right` and `ctrl+left/right`: word moves. `super+left/right`: line start and end; `super+up/down`: text start and end. `super+a`: select all. `super+backspace` and `ctrl+u`: delete to line start. Undo is `super+z` and `ctrl+-`; `ctrl+z` does nothing. | The mac family keeps the defaults. The pc family overrides `ctrl+a`, `home`/`end`, `ctrl+z` and `ctrl+y`. | `editor-keys.test.tsx`, "the default editor keys" |
| K6 | With the Kitty protocol, `super` arrives on letters and arrows (`super+r` is `\x1b[114;9u`). Without it, `super+r` arrives as a plain `r` and `super+c` as `c`; `super+arrow` still arrives with `super` set (`\x1b[1;9D`). `meta+left` arrives with `meta` and `option` set. The keymap host reports `super` as unknown unless `renderer.capabilities.kitty_keyboard` is true. By hand: see below. | Never bind a command only to `super+letter`: pair `mod+r` with `ctrl+r`. | `keys.test.tsx`, "the super modifier"; by hand `spikes/opentui-0.9.2/key-inspector.tsx` |
| K7 | A lone escape arrives 20 ms after it is sent: medians of 21.0 to 22.3 ms over 20 presses per run, min 20.1 ms, max 36.4 ms across 7 runs. No renderer option changes it. With `clock: new ManualClock()` it arrives when the clock reaches 20 ms. An escape followed at once by a letter arrives as `meta+` the letter. | A test that presses escape passes a `ManualClock` and advances it 20 ms, or waits 50 ms. A test never sends escape and a letter back to back. | `keys.test.tsx`, "a lone escape" |
| R1 | A `<text>` that goes from the `content` prop to children, to `content={undefined}` or to `content={null}` under the same key fails with `TypeError: Native scene text requires a string or branded StyledText`. React logs it to `console.error`, and the binding's root error boundary replaces the whole tree with the stack. Children to `content`, and either convention kept, work. | An element never switches from `content` to children and never drops `content`. A block that changes type gets a new key. | `react.test.tsx`, "a text that drops its content prop …" and the four tests after it |
| R2 | `focused={index === i}` moves focus; `renderer.currentFocusedRenderable` follows, and typed text goes to the focused input. With the mouse on, a click focuses the input under it, whatever the prop says. `autoFocus: false` in the renderer config stops that. | Focus is a prop. The renderer runs with `autoFocus: false`; a click changes focus by changing state. | `react.test.tsx`, "the focused prop moves focus …", "with autoFocus off, a click leaves focus to the focused prop" |
| R3 | `SliderRenderable` and `ScrollBarRenderable` are not JSX elements and need `extend()`. After a re-render with a new `onChange`, the first `onChange` still runs, for both. Setter-backed props such as the slider's `value` do update. | A constructor-only callback is a stable function that calls the latest handler through a ref. | `react.test.tsx`, "a slider keeps the onChange it was created with …", "a scrollbar keeps …" |
| C1 | `createClipboard`, `createHostClipboard` and `createRendererClipboardAdapter` exist; there is no memory clipboard. `best-available` writes the host clipboard locally and OSC 52 on a remote session, and falls back to OSC 52 when the host is unsupported. A read always asks the host, also when remote. A mouse drag selects text and `useSelectionHandler` fires on release; OpenTUI copies nothing itself. A field's `setSelection` and `deleteSelection` give cut; `handlePaste(new PasteEvent(bytes))` drops newlines in an input and keeps them in a textarea. Fields bind no `ctrl+c`, `ctrl+x` or `ctrl+v`. A bracketed paste reaches the focused field with no app code. By hand: see below. | Copy, cut and paste are the app's, through the injected clipboard service: copy on selection release, paste through `handlePaste`, no host read when remote. Tests use a fake host and terminal pair. | `clipboard.test.tsx`; by hand `spikes/opentui-0.9.2/clipboard.tsx` |
| C2 | The renderer and `testRender()` default to `exitOnCtrlC: true`: `ctrl+c` destroys the renderer on the next tick, after the app's listeners have seen it. With it off, `ctrl+c` is an ordinary key named `c` with `ctrl` set. | The renderer, and every test renderer that presses `ctrl+c`, runs with `exitOnCtrlC: false`. | `ctrl-c.test.tsx` |
| C3 | With `useMouse` on (the default), a click in a `<textarea>` puts the cursor at the clicked cell, or at the line end past the text. With it off, the cursor stays. By hand: see below. | Keep `useMouse` on. | `click-cursor.test.tsx`; by hand `spikes/opentui-0.9.2/click-cursor.tsx` |
| W1 | A click on a `<select>` row neither moves its selection nor fires `onChange`, and the wheel does not move it; the arrows do. A click on a `<tab-select>` tab does not select it. `TextTableRenderable` needs `extend()`, aligns per column and selects text by drag, but has no row cursor and no row click. A click focuses an `<input>` or `<textarea>`, the wheel scrolls a `<scrollbox>`, a click sets a slider. Core and the React binding export no tree, checkbox, button, dialog, toggle, radio, list or menu. | The kit builds list, tree, table, tabs, checkbox, button and dialog on `<box>` and `<text>` with its own mouse handlers. | `widgets.test.tsx`; `exports.test.ts`, "core and the React binding export no tree, checkbox, button or dialog widget" |
| W2 | (1) A scrollbox with `flexGrow: 1` pushes its header and footer out of the frame; `flexBasis: 0` keeps them, `minHeight: 0` alone does not. (2) A bordered header with no fixed height shrinks to its border when the content below is too tall; `flexShrink: 0` keeps it. Rows that do not fit a plain column overlap. (3) Growing columns without `flexBasis: 0` take their content's width and the last collapses; with it they share the width equally, with or without `minWidth: 0`. (4) `truncate` with `wrapMode="none"` cuts the middle with `...`; on wrapping text it does nothing; there is no end ellipsis. (5) A box title that does not fit is dropped. | A growing scrollbox gets `flexBasis: 0`. Headers and footers get `flexShrink: 0`. Long content goes in a scrollbox. Growing columns get `flexGrow: 1, flexBasis: 0`. The kit cuts at the end with `…` itself, and shortens titles itself. | `layout.test.tsx` |
| L1 | The first frame of a one-line app comes at a median of 77 to 81 ms in a terminal that answers no query, and 92 ms in one that answers like a Kitty terminal (where the first frame drawn is blank and the text follows 10 ms later). Keys sent before the renderer's first write are dropped and echoed by the pty; keys sent after the first frame arrive. A key at 100 ms arrives when the first frame came before it. Loading the modules is most of the time: `bun -e` takes 17 ms, importing `@opentui/react` 53 ms. Numbers below. | A scripted or pty test waits for the first frame before it sends keys. | `spikes/opentui-0.9.2/pty-first-frame.ts`, `results/first-frame.out` |
| L2 | After `destroy()`, SIGTERM, SIGINT and SIGHUP the terminal is fully restored and the exit code is 0. An error in a component, a timer or a promise does not end the app: the modes stay on until something calls `destroy()`, and the stack is never printed after exit. With the guard (own error boundary, `process.on` handlers, `openConsoleOnError: false`), each case restores the terminal, prints one line and exits 1. By hand: see below. | hacopa ends a crash itself: destroy, await `renderer.closed`, log the stack, print one line, exit 1. | `spikes/opentui-0.9.2/pty-exit-bytes.ts`, `results/exit-bytes.out`; by hand `spikes/opentui-0.9.2/exit-check.tsx` |
| L3 | `createCliRenderer` defaults to `consoleMode: "console-overlay"`: it replaces the global console's `log`, `info`, `warn`, `error` and `debug`, keeps up to 1000 lines off screen until `renderer.console.show()`, offers them as text through `renderer.console.getCachedLogs()`, and has no per-line event. It puts the original console back on destroy. `testRender()` defaults to `consoleMode: "disabled"`, where console calls reach whatever the app installed and never the frame. A keymap warning goes to `console.warn("[code] message")` unless `keymap.on("warning")` has a listener, and then only to the listener; errors work the same through `console.error` and `keymap.on("error")`. `createOpenTuiKeymap()` has no binding parser; `createDefaultOpenTuiKeymap()` has. | The renderer runs with `consoleMode: "disabled"`, and hacopa installs console methods that write to the log. `keymap.on("warning")` and `keymap.on("error")` write to the log. The keymap is `createDefaultOpenTuiKeymap`. | `console.test.tsx` |
| L4 | `backgroundColor` paints the cells no box covers. A palette switch through React repaints boxes and text but not the renderer's background; `renderer.setBackgroundColor()` repaints it on the next frame. Text with no colour set is drawn white (`38;2;255;255;255`) whatever the terminal's background, so on Terminal.app's light "Basic" profile it is nearly invisible. | The theme is applied before the renderer is created, `backgroundColor` included, and a switch also calls `setBackgroundColor`. A theme sets the text colour as well as the background. | `theme.test.tsx` |
| T1 | `captureCharFrame()` gives the drawn characters and `captureSpans()` their colours. `pressKey("tab")` types `t`, `a`, `b`; `pressKey("TAB")` (a key code name) presses Tab. `pressTab()`, `pressArrow()` and `pressEnter()` press the keys; enter is named `return`. Hit testing uses the last drawn layout: a click after a state change but before a frame hits the old layout. `waitForFrame()` and `flush()` count render passes, not time. | Drive changes with `act()` and `renderOnce()`. Read click targets from a frame drawn after the change. Use the `press*` helpers or key code names. | `test-utils.test.tsx`, `smoke.test.tsx` |
| D1 | `FrameBufferRenderable` is not a JSX element; a subclass registered with `extend()` is. A resize clears the buffer; a subclass that repaints from `onResize` keeps its drawing. Painted in `useLayoutEffect`, the first frame after a change is right; in `useEffect`, with the render loop running, it showed the old drawing. A painter draws into `OptimizedBuffer.create(w, h, "unicode", { owner: new ResourceContext(…) })` and `getSpanLines()` reads text and colours, with no renderer. In a scrollbox the canvas clips and scrolls. A 200 by 50 `setCell` loop takes a median of 1.1 to 1.7 ms. | Reach React through an `extend()`-registered subclass, repaint from `onResize`, paint in `useLayoutEffect`, unit-test painters on an `OptimizedBuffer`. A test that calls `extend()` removes its names afterwards (`extendForFile()` in the harness). | `framebuffer.test.tsx` |
| D2 | Each text node's `getSelection()` gives `{ start, end }` in display columns, end exclusive (日本語 counts 2 per character, a combining accent 0). A selection over several nodes lists them in `selectedRenderables` with their `id`s, each with its own range; `getSelectedText()` joins them with a newline. `lineInfo` has `lineStartCols`, `lineWidthCols`, `lineSources`, `lineWraps` and `lineWidthColsMax`, which is the longest source line, not the longest visual line. `renderer.startSelection()` and `updateSelection()` select from code and emit no selection event. A double click selects a word, a triple click the line. Shift and the arrows do not move a selection over plain text. | Convert between display columns and string indices. Key text nodes by `id`. Use `lineInfo` for wrapped lines, not `lineWidthColsMax` as a visual width. A selection made from code does not trigger copy-on-select. | `selection.test.tsx` |
| D3 | The grammars ship in `@opentui/core/assets/` (JavaScript, TypeScript, TSX, Zig, markdown, markdown inline: a wasm file and queries each), with the worker at `@opentui/core/parser.worker.js`. `new TreeSitterClient({ dataPath })` initialises in 11 to 19 ms; `highlightOnce` on a 7-line TypeScript sample returns 55 ranges in 20 groups in 71 to 109 ms. `<code>` draws the style's colours once the highlights arrive. The client creates empty `tree-sitter/languages` and `tree-sitter/queries` folders in its data path and downloads nothing for a bundled grammar; the default client's data path is `$XDG_DATA_HOME/opentui` or `~/.local/share/opentui`. | `web-tree-sitter` is an exact dependency. A test gives the client a temporary data path. Every wait on the worker has a timeout. hacopa's own data path is open for milestone 4. | `tree-sitter.test.tsx` |
| K8 | Terminal shortcuts act behind the app. Terminal.app keeps `cmd+r` and uses it to turn "Allow Mouse Reporting" off, so the mouse silently stops working in the app. Its `cmd+k` clears the screen and the scrollback without telling the app, and OpenTUI's next frame writes only the cells that changed, so the screen stays wrong. Rex keeps `cmd+r` (it refreshes its sessions) and opens its session picker on `cmd+k`; the app sees the focus go and come back. `requestRender()` and `resize()` to the current size write nothing. `resize()` one row smaller and then back repaints every cell and stays on the alternate screen; `suspend()` then `resume()` repaints too, but leaves the alternate screen for a moment. | No command relies on `cmd+r` or `cmd+k`: each has a `ctrl+` binding. Refresh repaints every cell, through `resize()` one row smaller and back. | by hand, `spikes/opentui-0.9.2/key-inspector.tsx`; `spikes/opentui-0.9.2/pty-repaint.ts`, `results/repaint.out` |
| K9 | Rex sends `cmd+left` and `cmd+right` as `ctrl+a` and `ctrl+e` (`\e[97;5u`, `\e[101;5u`), and so does tmux inside Rex (`\x01`, `\x05`). | Line start and end keep `ctrl+a` and `ctrl+e` in the mac family. | by hand, `key-inspector.tsx` |
| C4 | tmux with `mouse on` hands the mouse to the app while it runs. Outside the app, or with the app's mouse off, tmux's copy mode takes a drag and copies on release, and `cmd+c` then does nothing. | Copy through the app's own selection works the same under tmux. A by-hand check in tmux expects tmux's selection, not the terminal's. | by hand, `clipboard.tsx`, `click-cursor.tsx --no-mouse` |
| L5 | OpenTUI writes its capability queries to the main screen, before `\e[?1049h`: OSC 10 and 11, `\e[>0q`, a cursor report, XTGETTCAP `\eP+q4d73\e\\`, DECRQM `\e[?…$p` for modes 1016, 2027, 2031, 1004, 2004 and 2026, the Kitty keyboard query, OSC 99, OSC 1337, OSC 7501 and the Kitty graphics query `\e_Gi=31337,…\e\\`. It does the same with Terminal.app's `TERM_PROGRAM`, and no option changes it. Terminal.app prints what it does not understand: `+q4d73ppppppGi=31337,s=1,v=1,a=q,t=d,f=24;AAAA` stays on the main screen after every exit, with no newline. Rex and tmux show nothing. When the app writes `\e[?1049h` before `createCliRenderer()`, no query reaches the main screen. | hacopa enters the alternate screen itself before it creates the renderer. | `spikes/opentui-0.9.2/pty-startup-bytes.ts`, `results/startup-bytes.out`, `results/startup-bytes-alt-first.out`; by hand, `exit-check.tsx` |
| L6 | On exit OpenTUI sets the terminal title to empty (`\e]0;\a`), and the pane or window title is empty afterwards in all three terminals. OpenTUI has `setTerminalTitle()` and no way to restore the old title. | hacopa saves the title on the terminal's title stack before the renderer starts and restores it after exit. | `results/startup-bytes.out`; by hand, `exit-check.tsx` |

### By hand

Run with real macOS key and mouse input, using the scripts in `spikes/opentui-0.9.2/`.

- Rex: "Rex Beta" 0.1.0 (build 2061), reporting `rex 0.1.0-preview.19`; `TERM=xterm-256color`.
- tmux: 3.8 inside Rex; `TERM=tmux-256color`, `mouse on`, `extended-keys off`, `set-clipboard external`.
- Terminal.app: 2.15 (`TERM_PROGRAM_VERSION` 488.9); `TERM=xterm-256color`, the light "Basic" profile.

| # | Rex | tmux in Rex | Terminal.app |
| --- | --- | --- | --- |
| K6: `cmd+r`, `ctrl+r`, `cmd+arrows`, `cmd+c`, `cmd+v`, `cmd+k`, `cmd+s` | Kitty keyboard reported, flags 5. `ctrl+r` arrives (`\e[114;5u`). `cmd+c` and `cmd+s` arrive as `super+c` (`\e[99;9u`) and `super+s`. `cmd+v` arrives as a bracketed paste. `cmd+left` and `cmd+right` arrive as `ctrl+a` and `ctrl+e`. Rex keeps `cmd+r`, `cmd+k` (its session picker; the app sees focus out and in, then `\e[?5u`) and `cmd+up`/`cmd+down`. | No Kitty keyboard: tmux sends legacy keys, although OpenTUI asked for the protocol. `ctrl+r` arrives (`\x12`). `cmd+left` and `cmd+right` arrive as `\x01` and `\x05`. `cmd+v` arrives as a paste. Nothing arrives for `cmd+r`, `cmd+c`, `cmd+s`, `cmd+up` and `cmd+down`; `cmd+k` opens Rex's picker. | No Kitty keyboard; `super` never arrives. `ctrl+r` arrives (`\x12`). `cmd+v` arrives as a paste. Terminal.app keeps the rest: `cmd+r` turns mouse reporting off, `cmd+k` clears the screen and scrollback, `cmd+up`/`cmd+down` jump to marks, `cmd+s` opens "Export Text As", and `cmd+left`, `cmd+right` and `cmd+c` reach nothing. |
| C1: a mouse selection reaches the system clipboard; paste into the field | A drag copies exactly (`host=written`; OSC 52 supported). The line with 日本語 and café pastes byte for byte, U+0301 kept. `ctrl+v` pastes into the field, and a two-line paste into the input drops the newline. `cmd+v` is Rex's own paste: the app sees a paste, not `super+v`. | The same, with OSC 52 unknown. `cmd+v` arrives as a paste. After the app exits, tmux's own drag copy takes over (row C4). | The same, with OSC 52 unknown. `cmd+v` is Terminal.app's own paste. |
| C3: a click places the textarea cursor | A click on "5" gives col 5; past the end of row 1, col 43, the line end; either half of 語, col 4; just after café, col 4. With `--no-mouse` the cursor stays at row 0, col 0 and Rex makes its own selection. | The same clicks give the same columns. With `--no-mouse` the cursor stays and tmux's copy mode makes the selection. | The same clicks give the same columns. With `--no-mouse` the cursor stays and Terminal.app makes its own selection. |
| L2: after a quit and a crash, the prompt, the cursor and the terminal's own mouse selection are back | After a quit, a guarded crash (one line, exit 1) and an unguarded timer error (the overlay opens, the app keeps running, `q` exits 0, no stack after): the primary screen is back, the cursor shows with its usual shape, mouse reporting is off, `echo ok`, up-arrow and `ctrl+c` work, the terminal's selection and `cmd+c` work, and the wheel scrolls with no `[<` text. The title is left empty (row L6). | The same, with tmux's selection. The title is left empty. | The same, but the start-up query text (row L5) stays on the main screen after every exit, and the guarded crash's line is printed right after it. The title is left empty. |

### Pty numbers

From `spikes/opentui-0.9.2/results/`, Bun 1.4.4, darwin arm64, Apple M2 Max, 10 runs per series after
one warm-up run, with nothing else running.

| First frame of `one-line.tsx` | Series | Median | Min | Max |
| --- | --- | --- | --- | --- |
| Terminal answers no query | 1 | 76.9 ms | 67.1 ms | 80.6 ms |
| Terminal answers no query | 2 | 80.7 ms | 73.3 ms | 81.9 ms |
| Terminal answers like a Kitty terminal | 1 | 92.2 ms | 79.7 ms | 94.6 ms |
| Terminal answers like a Kitty terminal | 2 | 92.3 ms | 86.1 ms | 95.2 ms |

- The first frame is the first output that holds the app's text, after the switch to the alternate
  screen.
- Keys: of 'a' sent at 0, 25 and 100 ms, 0 of 19 sent before the first write arrived, 1 of 3 sent
  between the first write and the first frame, and 11 of 11 sent after the first frame.
- Turned on at start: the alternate screen, mouse modes 1000, 1002, 1003 and 1006, bracketed paste
  2004, grapheme mode 2027, theme reports 2031, cursor hidden, `modifyOtherKeys`; with Kitty replies
  also `CSI > 5 u`. Focus reports (1004) are queried, not turned on. Every one is off
  once the app has ended, in each exit case.

## What 0.9.2 exports

Generated by `bun spikes/opentui-0.9.2/list-exports.ts` (`spikes/opentui-0.9.2/results/exports.txt`)
and guarded by `tests/opentui/exports.test.ts`.

JSX elements of `@opentui/react`:

| Element | Renderable |
| --- | --- |
| `<box>` | `BoxRenderable` |
| `<text>` | `TextRenderable` |
| `<span>`, `<b>`, `<strong>`, `<i>`, `<em>`, `<u>`, `<br>`, `<a>` | the binding's span, bold, italic, underline, line break and link renderables |
| `<scrollbox>` | `ScrollBoxRenderable` |
| `<input>` | `InputRenderable` |
| `<textarea>` | `TextareaRenderable` |
| `<select>` | `SelectRenderable` |
| `<tab-select>` | `TabSelectRenderable` |
| `<code>` | `CodeRenderable` |
| `<diff>` | `DiffRenderable` |
| `<markdown>` | `MarkdownRenderable` |
| `<line-number>` | `LineNumberRenderable` |
| `<ascii-font>` | `ASCIIFontRenderable` |
| `<image>` | `ImageRenderable` |
| `<video>` | `VideoRenderable` |
| `<time-to-first-draw>` | `TimeToFirstDrawRenderable` |

Renderables of `@opentui/core` with no JSX element, reached through `extend()`: `ArrowRenderable`,
`EditBufferRenderable`, `EmbeddedTerminalRenderable`, `FrameBufferRenderable`, `RootRenderable`,
`ScrollBarRenderable`, `SliderRenderable`, `SlotRenderable`, `TextBufferRenderable`,
`TextTableRenderable`. The other `*Renderable` exports are base classes: `Renderable`,
`BaseRenderable`, `TextNodeRenderable`, `RootTextNodeRenderable`.

Hooks of `@opentui/react`: `useAnimationTick`, `useAppContext`, `useBlur`, `useFocus`, `useKeyboard`,
`useOnResize`, `usePaste`, `useRenderer`, `useSelectionHandler`, `useTerminalDimensions`,
`useTimeline`.

`@opentui/keymap`: `Keymap` and the key formatting functions; `/opentui`: `createDefaultOpenTuiKeymap`,
`createOpenTuiKeymap`, `createOpenTuiKeymapHost`; `/react`: `KeymapProvider`, `useKeymap`,
`useBindings`, `useActiveKeys`, `usePendingSequence`, `reactiveMatcherFromStore`; `/addons/opentui`: the
`register*` add-ons, `registerModBindings` and `registerEnabledFields` among them; `/extras`:
`commandBindings`, `createBindingLookup`, `formatCommandBindings`, `formatKeySequence`.
