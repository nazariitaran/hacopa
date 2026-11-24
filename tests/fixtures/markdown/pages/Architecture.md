---
kind: rich
---
# Architecture

One command, two front ends, one storage layer. The picture below is drawn by the app itself: the
document points at a chart, and the chart is rendered where the document is read.

```chart architecture
```

## The command

`poc-projecttui` starts in `src/index.tsx`. It splits the arguments in two: if there is a command
(`issues`, `docs`, `chart`), the CLI runs it and the process exits without ever touching the
terminal. Anything else opens the renderer and mounts `App`.

That rule is the reason the same data can never disagree between the two front ends: both go
through `ProjectStore`, and neither keeps a cache.

## The front ends

- **CLI** (`src/cli/*`) — a small argument parser, two command groups, and an `io` object with
  `out` and `err` so the tests can capture output instead of writing to the terminal.
- **TUI** (`src/app.tsx`, `src/components/*`) — the board, the docs and the chart. App state lives
  in React, and a `ref` mirrors it so a key handler always reads the current value.

## The models

`src/lib/chart.ts` and `src/lib/markdown.ts` are pure. They take items or text and give a model
back, with no OpenTUI import anywhere. That is what lets the chart be drawn twice, as coloured
boxes in the UI and as block characters on the command line.

## The storage

`src/storage.ts` owns every write. Items live in `items.jsonl`, one per line; pages live in
`docs/<name>.md`. Writes are atomic: a sibling temp file, then a rename over the target.

The data is plain files in `.projecttui/`, which is the whole point of the PoC: you can read it,
diff it and put it in git without the app.
