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
| `src/core` | pure domain: ids, statuses, tickets, dependencies, rank, validation, escape stripping, errors, themes as data | nothing outside `core`; no file, database, network or OpenTUI module |
| `src/log` | the diagnostic logger | `core` |
| `src/store` | the async provider interface, the SQLite provider, the registry, settings files, paths | `core` |
| `src/service` | every mutation; the only caller of `store` | `core`, `store`, `log` |
| `src/cli` | argument parsing, commands, output | `core`, `service`, `log` |
| `src/tui` | the TUI | `core`, `service`, `log`, `@opentui/*`, `react` |

- Only `src/tui` imports `@opentui/*` or `react`. `src/main.ts` reaches `src/tui` only through
  `import()`, so the CLI never loads OpenTUI.
- `tests/architecture.test.ts` checks the imports in `src/` against these rules, with fixture trees
  in `tests/fixtures/architecture/` that break each rule. A new import rule goes there.
- No code in `src/` uses `eval`, `new Function`, `fetch`, `WebSocket`, `Bun.serve` or `Bun.connect`.
  Biome enforces it.

## Logging

- `src/log/logger.ts` is the diagnostic logger, at most 150 lines with no library. The entry point
  creates it with the log folder (`logFolder()`), the front end and the level.
- One file per UTC day, `YYYY-MM-DD.jsonl`, mode `0600`, in a folder of mode `0700`. Each line is one
  JSON object written with one synchronous append: `time`, `level`, `pid`, `front`, `project` (an id,
  or `null`), `event`, then the event's fields.
- A field holds a number, a boolean, `null`, an `ErrorCode`, a `CommandName` (from `commandName()`)
  or a `ProjectId`. A plain string does not type-check, so content and argument values cannot reach
  the log through a field. Free text enters only through `logError()` (an error's stack) and
  `logConsole()` (captured `console.*` output).
- A line that cannot be written is dropped; no log call throws.
- `prune()` deletes days older than 14 days, then the oldest days while the folder is over 50 MiB,
  never today's file. It does work only if this process created a day's file. The caller runs it
  after its output is written.

## CLI

- `src/main.ts` hands the command line to `runProcess` in `src/cli/run.ts`. `runCli` runs one call
  against an injected `CliIo` (stdout, stderr, stdin, working directory, environment), and every
  call starts and ends there. It returns the command name, the exit code and the duration.
- A command is a `CommandSpec` in `COMMANDS` in `src/cli/commands.ts`: its path (`ticket create`), a
  summary, its arguments, its flags and a `run` handler. Help is generated from the specs. Add your
  own entries and change no one else's.
- `run` loads its module with `import()`, so a call loads only the command it runs and
  `hacopa --version` stays cheap.
- Flags are `boolean`, `string` or `strings` (repeatable). `--flag value` and `--flag=value` both
  work, a string flag takes the next token whatever it starts with, and `--` ends the flags. Every
  argument is required. A flag marked `body` reads all of stdin when given `-`; one body per call.
- The global flags `--project`, `--json`, `--debug`, `--help` and `--version` stand anywhere on the
  line. A command's flags cannot reuse their names.
- A handler never writes to stdout or stderr. It returns `{ value, text? }`. With `--json` the runner
  prints `value` as one JSON document, with every control character escaped. Otherwise it prints
  `text` (or the value as indented JSON) through `core/sanitize`.
- A handler fails by throwing a `HacopaError`. stdout stays empty and stderr gets
  `{"error":{"code","message","details"}}` with `--json`, or one `hacopa: <message>` line. Any other
  error becomes `unexpected` and its message is not printed. The exit code comes from `exitCodeOf`.
- Tests run calls in-process with `run()` from `tests/cli/harness.ts`, which registers test-only
  commands. `tests/cli/entry.ts` is the process entry with those commands added.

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
- A headless TUI test renders with `testRender()` from `@opentui/react/test-utils` and reads the frame
  with `captureCharFrame()`. It disposes the renderer inside `act()`.
