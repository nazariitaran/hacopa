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
- `tests/architecture.test.ts` checks the imports in `src/` against these rules, with fixture trees
  in `tests/fixtures/architecture/` that break each rule. A new import rule goes there.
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
- A test that spawns a process passes `env: { ...process.env }` to `Bun.spawn`. Without it the child
  gets the environment the run started with, which lacks the temporary `HACOPA_HOME`.
- A headless TUI test renders with `testRender()` from `@opentui/react/test-utils` and reads the frame
  with `captureCharFrame()`. It disposes the renderer inside `act()`.

## Storage

- Each project has one SQLite database, `projects/<id>/project.db` in the data folder. Its schema is
  `src/store/sqlite/schema.sql`, applied in one transaction when the project is created. The database
  holds no path and nothing else specific to one machine.
- The version stamp is `PRAGMA user_version`, and the code's copy is `SCHEMA_VERSION` in
  `src/store/sqlite/database.ts`. Every change to `schema.sql` raises it. Until go-live there are no
  migrations: a database with another version is refused with `schema-version`, and its data is
  recreated.
- Opening checks the version before anything writes, so a refused database is left unchanged. Then it
  turns on WAL and foreign keys. The open is retried on `SQLITE_BUSY`, because several processes
  switching a brand-new file to WAL at once get it, and the busy timeout does not cover that.
- Every write goes through `writeTransaction` in `src/store/sqlite/database.ts`, which starts with
  `BEGIN IMMEDIATE`. A transaction that reads and then writes without it fails with `SQLITE_BUSY`
  when other processes write at the same time.
- Services reach a project through the `Store` interface in `src/store/store.ts`. `src/store/sqlite/`
  is the provider behind it. Every method returns a promise; `tests/store/store-types.test.ts` fails
  the type check otherwise.
- To add a `Store` method: add it to the interface, implement it in `SqliteStore`, and add its cases to
  the contract suite in `tests/store/contract/`. Each group of methods has its own file there, called
  from `runStoreContract` in `index.ts`, so a later provider runs the same cases. Tests of the SQLite
  provider alone (schema constraints, files, several processes) go in `tests/store/sqlite/`.
