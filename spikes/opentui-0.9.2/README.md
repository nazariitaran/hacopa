# OpenTUI checks that need a pty or a real terminal

The headless probes are in `tests/opentui/`. The scripts here run the real program: under a
pseudo-terminal (`Bun.Terminal`, which `Bun.spawn` takes as its `terminal` option), or by hand in Rex,
tmux and Terminal.app. They use the root install; run them from this folder.

## Pty checks

`./run-all.sh` runs both and writes `results/*.out`.

- `pty.ts`: runs a program under a pty and records every byte with its time. It can answer the
  Kitty keyboard and device-attribute queries the way a Kitty-protocol terminal does.
- `pty-first-frame.ts [runs] [series]`: start-up of `one-line.tsx`: time to the first byte, the
  alternate screen and the first frame, and whether a key sent at a given time after launch arrives.
- `pty-exit-bytes.ts [results folder]`: what `exit-check.tsx` leaves the terminal in after a quit, an
  error in a component, a timer or a promise, and SIGTERM, SIGINT and SIGHUP; with and without the
  app's own error handling.
- `pty-startup-bytes.ts [kitty] [apple] [alt-first]`: the control sequences `one-line.tsx` writes
  before it enters the alternate screen and after it leaves it. `apple` runs with Terminal.app's
  `TERM_PROGRAM`; `alt-first` makes the app enter the alternate screen before the renderer starts.
- `pty-repaint.ts`: the bytes written after each way of asking `one-line.tsx` for a repaint.

## Apps

- `one-line.tsx`: one line of text, mouse on, `exitOnCtrlC` off. `KEY_LOG=<file>` logs each key;
  `ALT_FIRST=1` enters the alternate screen before the renderer starts. `x`, `f`, `s` and `g` ask for a
  repaint in the ways `pty-repaint.ts` compares.
- `exit-check.tsx [quit|component|timer|promise|wait] [guard]`: `q` quits, `e` fails in the chosen way.
  `guard` adds an error boundary and process handlers that restore the terminal, print one line and
  exit 1.

## By hand

- `key-inspector.tsx`: prints what OpenTUI receives for each key: name, modifiers, raw sequence.
- `clipboard.tsx`: select text with the mouse and copy it, then paste it in another program.
- `click-cursor.tsx`: click in a textarea to place the cursor.
- `exit-check.tsx`: quit and crash, then check the shell prompt and the terminal's own mouse selection.

## Other

- `list-exports.ts`: lists the renderables and JSX elements that the pinned OpenTUI exports, into
  `results/exports.txt`.
