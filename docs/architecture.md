# Architecture

Authoritative system map for hacopa. Sibling docs hold area-specific gotchas and mechanics:
[`storage.md`](./storage.md), [`cli.md`](./cli.md), [`tui.md`](./tui.md), [`opentui.md`](./opentui.md),
[`tui-tests.md`](./tui-tests.md), [`settings-and-themes.md`](./settings-and-themes.md),
[`markdown-subset.md`](./markdown-subset.md), [`diagrams.md`](./diagrams.md), and [`site.md`](./site.md).

## Overview and principles

hacopa is a local-first, single-user terminal project tracker written in TypeScript on Bun 1.4.4.

- **Two equal front ends, one stack**: the CLI (for coding agents and scripts: `--json`, stdin bodies,
  stable error codes, no MCP server) and the TUI (for humans, built on React + OpenTUI) both call
  `src/service/` over `src/store/` and `src/core/`.
- **One network request**: the TUI's update check (`src/service/update-check.ts`), at most once a
  day; no other file in `src/` uses `fetch`, and no WebSocket or raw socket API exists there.
- **Zero background I/O**: no polling, timers, or file watchers; the TUI refreshes only on explicit
  user action (`mod+r`) or its own writes.
- **Zero repository pollution**: all state lives under `~/.hacopa` (or `HACOPA_HOME`), never inside
  tracked project directories.

## Layers and enforced boundaries

```
              ┌──────────────┐
              │ src/main.ts  │
              └──────┬───────┘
         static      │      dynamic import()
         ┌───────────┴───────────┐
         ▼                       ▼
   ┌──────────┐            ┌──────────┐
   │ src/cli  │            │ src/tui  │  ← @opentui/*, react
   └────┬─────┘            └────┬─────┘
        │                       │
        └───────────┬───────────┘
                    ▼
             ┌─────────────┐
             │ src/service │  ← sole owner of Store / handle.ts
             └──────┬──────┘
                    │
         ┌──────────┼──────────┐
         ▼          ▼          ▼
   ┌───────────┐ ┌─────────┐ ┌──────────┐
   │ src/store │ │ src/log │ │ src/core │  ← pure domain
   └─────┬─────┘ └────┬────┘ └──────────┘
         └────────────┴───────────▲
                                  │
```

| Layer | Responsibility | May import |
| --- | --- | --- |
| `src/main.ts` | Process entrypoint; TTY/CLI routing | `core`, `cli`, `log`, `service`, `store`; `tui` via `import()` only |
| `src/core/` | Pure domain, validation, themes, parsers, layouts, highlighters | `core` only; no `node:fs*`, `bun:sqlite`, network, or UI packages |
| `src/log/` | Structured diagnostic JSONL logger and its reader | `core` |
| `src/store/` | Async `Store` interface, SQLite provider, registry, paths, worktrees | `core` |
| `src/service/` | All mutations, project lifecycle, business orchestration | `core`, `store`, `log` |
| `src/cli/` | Argument parsing, command specs, output formatting | `core`, `service`, `log` |
| `src/tui/` | React + OpenTUI interface, external state, keymap, widget kit | `core`, `service`, `log`, `@opentui/*`, `react` |

Thirteen mechanical rules in `tests/architecture.test.ts` (backed by failing fixture trees in
`tests/fixtures/architecture/`) enforce boundaries across `src/`, including type-only imports:

1. **Layer table**: every file under `src/` belongs to one layer and obeys the table above.
2. **CLI loads no TUI**: nothing reachable statically from `src/main.ts` or `src/cli/` imports
   `src/tui/`, `@opentui/*`, or `react`.
3. **No network modules**: `node:net`, `node:http`, `node:https`, `node:http2`, `node:tls`, `node:dgram`.
   **Fetch only in the update check**: `fetch` appears only in `src/service/update-check.ts`, which
   nothing on the CLI path loads.
4. **Test flags in TUI only**: `HACOPA_TEST_` env vars appear only in `src/tui/`.
5. **Store stays in service**: `src/service/handle.ts` is imported only inside `src/service/`, and no
   service file re-exports `src/store/store.ts` or `src/store/sqlite/*`.
6. **App state has no UI**: `src/tui/state/` imports no `@opentui/*`, `react`, or sibling `src/tui/` modules.
7. **App state has no timer or watcher**: `src/tui/state/` bans `node:timers*`, `node:fs*`,
   `setTimeout`, `setInterval`, `setImmediate`, `watch()`, `watchFile`, and `Bun.sleep*`.
8. **Key listeners stay in commands and widgets**: `useKeyboard` is allowed only in
   `src/tui/commands/` and `src/tui/widgets/`.
9. **Colours only in themes**: `#hex` strings, `rgb()`/`hsl()`, colour parser calls, and named OpenTUI
   colour props (`fg`, `bg`, `*Color`) are confined to `src/core/themes/`.
10. **Text only in the widget kit**: raw text elements (`<text>`, `<code>`, `<span>`, `<b>`, `<strong>`,
    `<i>`, `<em>`, `<u>`, `<a>`, `kit-line`, `kit-page-line`, `kit-canvas`) and `content` props are
    confined to `src/tui/widgets/` so all rendered text passes through escape stripping.
11. **No OpenTUI markdown element**: `<markdown>` and `MarkdownRenderable` are banned; pages render
    via `src/tui/widgets/markdown/`.
12. **No Tree-sitter client**: `TreeSitterClient`, `getTreeSitterClient`, `addFiletypeParser`,
    `addDefaultParsers`, and `CodeRenderable` are banned (OpenTUI's default Tree-sitter client writes
    to `~/.local/share/opentui`).
13. **No `devDependencies` in `src/`**: test/script packages (e.g., reference markdown parsers) cannot
    be imported by production code.

Biome (`biome.json` + `biome/src-globals.grit`) additionally bans `eval`, `Function`, `fetch`,
`WebSocket`, `Bun.serve`, and `Bun.connect` in `src/`.

## Entrypoint routing (`src/main.ts`)

`src/main.ts` starts with `#!/usr/bin/env -S NODE_ENV=production bun --no-env-file`. Routing runs
synchronously before loading any UI code:

1. If `process.stdout.isTTY`, `tuiLine(argv, COMMANDS)` (`src/cli/tui-line.ts`) matches bare `hacopa`,
   `--project <name>`, or `<noun> open <ref>` (`ticket`, `page`, `plan`, `milestone`) without `--json`,
   `--debug`, `--help`, or `--version`. Any other or malformed line returns `undefined`.
2. On a TUI match, `delete process.env.DEV` runs first (with `DEV=true`, OpenTUI's React binding
   loads React DevTools and opens a WebSocket), then `await import("./tui/main.tsx")` launches `runTui`.
3. Otherwise, `runProcess(COMMANDS)` runs the CLI without ever loading OpenTUI or React.

## The `ProjectHandle` / `Store` boundary

- Services access storage through the async `Store` interface (`src/store/store.ts`), implemented by
  `SqliteStore` (`src/store/sqlite/`).
- Callers outside `src/service/` receive a frozen `ProjectHandle` (`{ id, name, close() }`) created by
  `handleFor()` in `src/service/handle.ts`. Its `Store` is stored in a module-private `WeakMap` and
  retrieved only inside `src/service/` via `storeOf(handle)`.
- Data folder layout (`~/.hacopa` or `HACOPA_HOME`): `registry.json`, `registry.lock`, `settings.json`,
  `update-check.json`, `logs/YYYY-MM-DD.jsonl`, and `projects/<id>/project.db`.
- Directory lookup (`resolveProject` in `src/service/projects.ts`) resolves symlinks and checks exact
  registered roots, then falls back to the main checkout for linked git worktrees via
  `src/store/worktree.ts`, which parses `.git` and `commondir` directly without spawning `git`.
- Full storage, concurrency, and migration invariants live in [`storage.md`](./storage.md).

## CLI request lifecycle (`src/cli/run.ts`)

Every CLI invocation enters `runCli(argv, io, commands)` (wrapped by `runProcess` for real stdio):

1. `parse()` builds the command registry and parses global/local flags and positional args.
2. `configuredLevel()` validates `userSettings` and `HACOPA_LOG_LEVEL` (skipped for `--version`/help).
3. `callLogger()` (`src/cli/logging.ts`) creates the per-call `cli` logger (mirroring to stderr on
   `--debug`).
4. Fast path handles `--version`, `--help`, or empty argv (prints help, exit code 2).
5. `checkComplete()` validates required args/flags; `spec.check()` runs command-specific syntax checks
   before any project lookup or stdin read.
6. If `spec.needsProject` is true (or its predicate returns true), `openCallProject()` runs
   `resolveProject()`, attaches the project id to the logger (`log.setProject`), and opens the handle.
7. `readBodies()` reads stdin once if a single `body`-marked flag or argument passed `-`.
8. `spec.run()` dynamically imports the handler module and returns `{ value, text? }`; the `finally`
   block always closes the `ProjectHandle`.
9. Output is rendered (control-escaped JSON with `--json`, else sanitized text) or `HacopaError` is
   formatted to stderr; `cli.call` is logged, `io.flush()` completes, and `logger.prune()` runs.

Details on addressing, budgets, and dynamic-import closures live in [`cli.md`](./cli.md).

## TUI lifecycle, state, and action model (`src/tui/`)

- **Startup (`runTui` in `src/tui/main.tsx`)**: initializes `tui` logger → `findOrCreateProject()`
  resolves or auto-creates a project *before* touching the terminal (failures exit cleanly on stderr via
  `lookUpFailed`) → `captureConsole()` redirects `console.*` to the log → installs `SIGINT`/`SIGTERM`/
  `SIGHUP`, `uncaughtException`, and `unhandledRejection` traps → writes save-title, alternate-screen, and
  OSC 11 background sequences → `createCliRenderer()` → renders the initial frame → on `once("frame")`,
  prunes logs, lazily imports `src/tui/state/app-state.ts` (`openAppState`), attaches via
  `wiring.attach(opened)`, starts the update check without waiting for it (`checkForUpdateAtStart`),
  and lazily offers agent skill installation (`offerAgentSkill`).
- **Unified exit**: quitting, signals, or crashes call `renderer.destroy()`; `renderer.closed` drains
  queued writes (`app.actions.settled()`), closes the `ProjectHandle` and system clipboard, resets OSC 11
  background and restores the terminal title, logs `tui.exit`, and exits (`0` quit, `1` crash/failure,
  `128 + signum` signal).
- **External state & write queue**: `AppStore` (`src/tui/state/app-state.ts`) lives outside React and
  binds through `AppSlot` + `useSyncExternalStore` (`src/tui/shell/app-slot.tsx`). All async mutations
  and refreshes serialize through a single-writer promise queue (`queued()` / `settled()`). Command
  handlers read live state via `app.getState()`, never React closures.
- **Refresh & write boundaries**: manual refresh (`mod+r`) runs `diffRefresh()`
  (`src/tui/state/refresh-changes.ts`) to highlight new/changed records in memory. The TUI writes no
  interface state to disk except `folder.collapsed` (on each folder row) and marking inbox items read
  when their comment is shown.
- **Provider stack (`main.tsx` + `app-wiring.tsx`)**: `ErrorBoundary` → `KeymapProvider` →
  `LookProvider` → `AppSlotProvider` → `CommandsProvider` → `EditingKeysProvider` →
  `SelectionClipboard` + `RootFrame`.
- **Screen stack (`src/tui/shell/screen-stack.tsx`)**: screens declare a `page:<name>` or
  `overlay:<name>` command layer (`screens.tsx`). Every stacked screen stays mounted to preserve local
  state; only the top page and overlays above it have `visible={true}`.

See [`tui.md`](./tui.md) and [`opentui.md`](./opentui.md) for TUI internals.

## Pure-core pipelines (`src/core/`)

- **Markdown (`src/core/markdown/`)**: `parsePage()` → `checkBlocks()` / `checkPage()` → `segmentsOf()`
  (plus anchor mapping and `toggleTask()`). See [`markdown-subset.md`](./markdown-subset.md).
- **Syntax highlighting (`src/core/markdown/syntax/`)**: built-in pure TypeScript tokenizers
  (`tokenizeCode()`); zero WASM, workers, Tree-sitter, or disk cache.
- **Plans (`src/core/plan/`)**: `filter.ts` + `planInput()` → `layoutPlan()` → `cellGeometry()` +
  `routeEdges()` → `planPicture()` producing a `CellPicture` (`src/core/drawing/picture.ts`), plus
  `traceOf()` for dependency tracing shared by CLI and TUI.
- **Diagrams (`src/core/markdown/diagram/`)**: `mermaidFences()` (`fences.ts`) → `checkDiagram()`
  (`check.ts`, parse-only for CLI `page check`) or `diagramOf()` (`diagram.ts`) →
  `diagramPicture()` (`picture.ts`) producing a `CellPicture`. See [`diagrams.md`](./diagrams.md).
- **Themes (`src/core/themes/`)**: data-only colour token tables (`tokens.ts`, `registry.ts`) verified
  against WCAG contrast minimums (`contrast.ts`). See [`settings-and-themes.md`](./settings-and-themes.md).

## Error and logging model

- `HacopaError` (`src/core/errors.ts`) carries `code`, `message`, `details`, and optional `cause`.
  `exitCodeOf()` returns `2` for `usage` and `1` for all other codes.
- **Privacy invariant**: error messages name ids and hacopa-defined concepts, never user content.
  `Logger` (`src/log/logger.ts`) rejects plain strings in structured fields (`FieldValue` union);
  `logError()` records only `redactedStack()` / `errorTrace()` (error name and stack frames, never
  `.message`) plus `code` and numeric details (`numberDetails()`).

## Security, build, and testing boundaries

- **Sanitization & paths**: `src/core/sanitize.ts` strips terminal escape sequences from CLI text output
  and inside `src/tui/widgets/`. `src/store/paths.ts` confines all data-folder paths. Agent skill
  installers refuse symlinks and only touch missing, empty, or `STUB_MARK`-tagged `SKILL.md` files.
- **Dependencies & release build**: exact versions in `package.json`, empty `trustedDependencies`,
  peer installs off in `bunfig.toml` (checked by `scripts/check-pins.ts`). Release binaries
  (`BUILD_FLAGS` in `scripts/build-release.ts`) compile with `--compile --splitting --bytecode`,
  `--no-compile-autoload-dotenv`, `--no-compile-autoload-bunfig`, `NODE_ENV="production"`,
  `DEV="false"`, and `--external` for `web-tree-sitter` and Linux musl OpenTUI packages.
- **Testing tiers**: unit/integration (`bun test`), architecture rules (`tests/architecture.test.ts`),
  executable skill doc tests (`tests/skill/skill.test.ts`), speed budgets (`bench/` and
  `scripts/bench-cli.ts`), real-pty TUI tests (`tests/tui/pty.test.ts`, see [`tui-tests.md`](./tui-tests.md)),
  and compiled-binary smoke tests (`scripts/smoke-binary.ts`). `tests/preload.ts` isolates `HACOPA_HOME`
  and `HOME` to temp dirs, wraps `Bun.spawn*` to propagate them, and fails any test that touches the
  system clipboard or the real `~/.hacopa`.
