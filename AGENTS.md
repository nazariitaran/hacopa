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
| `bun run check` | the pin check, lint, the type check, the tests, then the CLI startup bench; must pass before every merge |
| `bun run check-pins` | `scripts/check-pins.ts`: exact versions, no trusted dependencies, Bun 1.4.4, no `ws` or `react-devtools-core` |
| `bun run lint` | `biome check .`; `bunx biome check --write .` applies the fixes |
| `bun run typecheck` | `tsc --noEmit` |
| `bun run test` | `bun test` over `tests/` |
| `bun run bench-cli` | `scripts/bench-cli.ts [rounds]`: the CLI startup budget, below |
| `bun link` | puts `hacopa` in `~/.bun/bin`, running from this checkout; that folder has to be on `PATH` |
| `bun src/main.ts` | runs hacopa from this checkout; with no command, or only `--project <name>`, in a terminal, it opens the TUI |
| `bun scripts/check-tracking.ts [--project <name>]` | compares the project's tickets (the working directory's by default) with the task table in `docs/v0.1-plan.md` section 3; outside `bun run check` |
| `bun scripts/dev-reload.ts dump <file> [--project <name>]` | writes a project's settings, statuses, tags, tickets, order and dependencies to a JSON file of mode `0600`; run it with the build that made the database |
| `bun scripts/dev-reload.ts load <file> [--name <name>]` | creates the project from a dump with the same ids, ranks, etags and times, in the data folder `HACOPA_HOME` names; registers no folder; refuses a name or project id the data folder has, and a dump that breaks the status, id, rank, etag or dependency rules |
| `bun scripts/bench-tui-start.ts [runs]` | time to the TUI's first frame under a pty, in a folder that opens a project, against the one-line OpenTUI app; outside `bun run check` |
| `bun scripts/screen-stack-demo.tsx` | the shell frame over demo screens, in a temporary data folder: `p` pushes a page, `o` an overlay, `escape` closes the top one, `q` quits |
| `bun scripts/try-fields.tsx [mac\|pc]` | a screen for trying the editing keys and the clipboard by hand; uses the real system clipboard |
| `bun scripts/widget-gallery.tsx [theme] [unicode\|nerd-font]` | the widget kit with sample data in a theme, for checking by hand: `tab` moves focus, a click focuses a widget, `q` or `ctrl+c` quits; inside the form and the dialog `tab` moves between their parts and `escape` leaves them; it reads and writes no file, and the form's text fields copy and paste through the system clipboard |

## Dependencies

- Every version in `package.json` is exact, and `bun.lock` is committed.
- `trustedDependencies` stays empty, so no dependency runs an install script.
- `bunfig.toml` turns off peer installs: `@opentui/react` lists `ws` and `react-devtools-core` as
  peers for React DevTools, which opens a WebSocket. A peer that hacopa needs is added to
  `package.json` by name.

## Layers

| Folder | Holds | May import |
| --- | --- | --- |
| `src/core` | pure domain: ids, statuses, tickets, dependencies, rank, validation, escape stripping, errors, themes as data, match ranking | nothing outside `core`; no file, database, network or OpenTUI module |
| `src/log` | the diagnostic logger | `core` |
| `src/store` | the async provider interface, the SQLite provider, the registry, settings files, paths | `core` |
| `src/service` | every mutation; the only caller of `store` | `core`, `store`, `log` |
| `src/cli` | argument parsing, commands, output | `core`, `service`, `log` |
| `src/tui` | the TUI | `core`, `service`, `log`, `@opentui/*`, `react` |

- Only `src/tui` imports `@opentui/*` or `react`. `src/main.ts` reaches `src/tui` only through
  `import()`, so the CLI never loads OpenTUI.
- `tests/architecture.test.ts` checks the imports in `src/` against these rules, type-only imports
  included, with fixture trees in `tests/fixtures/architecture/` that break each rule. A new import
  rule goes there. It also checks that only `src/tui` reads a `HACOPA_TEST_` variable, that
  `useKeyboard` appears only in `src/tui/commands/` and `src/tui/widgets/`, and that text is drawn
  only inside `src/tui/widgets/`: no `<text>`, `<span>`, `<b>`, `<strong>`, `<i>`, `<em>`, `<u>`, `<a>`
  or `<kit-line>` element and no `content` prop anywhere else, through JSX or `createElement`.
- Only `src/service/` touches a project's `Store`. Other layers hold a `ProjectHandle` (id, name,
  `close()`) and pass it to service functions, which get the store with `storeOf()` from
  `src/service/handle.ts`. No file outside `src/service/` imports that module, and no service file
  re-exports `src/store/store.ts` or the SQLite provider.
- No code in `src/` uses `eval`, `new Function`, `fetch`, `WebSocket`, `Bun.serve` or `Bun.connect`.
  Biome enforces it.
- `src/tui/state/` imports no `@opentui/*`, no `react` and no other `src/tui` file, type-only imports
  included. It starts no timer or file watcher: no `setTimeout`, `setInterval`, `setImmediate`,
  `watchFile` (named at all, so an alias is caught), `watch(`, `Bun.sleep`, `node:timers`, and no
  `node:fs` or `node:fs/promises`, since it reaches files only through service. The architecture
  test checks both.
- No colour literal in `src/` outside `src/core/themes/`: no `#rgb`, `#rrggbb` (or with alpha) string,
  no `rgb(`/`hsl(`, no `fromHex`, `fromInts`, `fromValues` or `parseColor` call with a literal, and
  no OpenTUI colour name (`white`, `red`, `transparent`, ...) on `fg`, `bg` or a `*Color` prop. A
  string that only starts with `#` (`#tag`, `# Heading`) is not a colour. The architecture test
  checks it.

## Logging

- `src/log/logger.ts` is the diagnostic logger, at most 150 lines with no library. The entry point
  creates it with the log folder (`logFolder()`), the front end, the level and an optional mirror
  that receives each line too.
- One file per UTC day, `YYYY-MM-DD.jsonl`, mode `0600`, in a folder of mode `0700`. Each line is one
  JSON object written with one synchronous append: `time`, `level`, `pid`, `front`, `project` (an id,
  or `null`), `event`, then the event's fields.
- A field holds a number, a boolean, `null`, an `ErrorCode`, a `CommandName` (from `commandName()`:
  a CLI command's words separated by single spaces, or a TUI command's dotted id, never both), a `ProjectId` or a `SignalName`. A plain string does not type-check, so content and argument values cannot reach
  the log through a field. Free text enters only through `logError()` (an error's stack) and
  `logConsole()` (captured `console.*` output). `logError()` writes an error's name and stack frames
  (`redactedStack()`), never its message, which can hold a name, a path or an argument value; a
  `HacopaError` adds its `code`.
- A line that cannot be written is dropped; no log call throws.
- `prune()` deletes days older than 14 days, then the oldest days while the folder is over 50 MiB,
  never today's file. It does work only if this process created a day's file. The caller runs it
  after its output is written.
- In the CLI, `runCli` creates one logger per call with the front end `cli`. `logLevel()` in
  `src/cli/run.ts` is the one place the level is chosen: the user setting `logLevel` (info by
  default), or debug with `--debug`, which also mirrors each line to stderr. The settings file is read
  only for a call that runs a command, so `--version` and help skip it. The handler gets the logger as
  `call.log`; project lookup calls `setProject` on it.
- Every call ends with one info line `cli.call`: `command` (the command path, `version` for
  `--version`, `help` for help, `null` when the line names no command), `durationMs`, `exitCode`,
  and `code` when it failed. A data folder that cannot be resolved leaves the call unlogged.
- An `unexpected` failure writes `cli.unexpected` with the stack, and the error points to today's
  file: `see <path>` in the message and `details.logFile`.
- `hacopa logs [--level <level>] [--project <name>]` prints every kept line oldest first, one line
  each with a stack or console text on indented lines below, through `core/sanitize`; with `--json`,
  one array of the line objects. A line that does not parse is skipped. `--project` keeps the lines
  with that project's id; the call's own line carries no project.

## CLI

- `src/main.ts` hands the command line to `runProcess` in `src/cli/run.ts`. `runCli` runs one call
  against an injected `CliIo` (stdout, stderr, stdin, working directory, environment, flush), and
  every call starts and ends there. It writes the call's log line, flushes the output, then prunes
  the log. It returns the command name, the exit code and the duration.
- `cli` reaches the data folder and the registry only through `service`: `service/logs.ts` gives the
  log folder and reads the log, `service/projects.ts` creates, links, lists, resolves and renames
  projects, `service/user-settings.ts` reads and changes the user settings and
  `service/settings.ts` the project settings.
- A command is a `CommandSpec` in `COMMANDS` in `src/cli/commands.ts`: its path (`ticket create`), a
  summary, its arguments, its flags and a `run` handler. Help is generated from the specs. Add your
  own entries and change no one else's.
- `run` loads its module with `import()`, so a call loads only the command it runs and
  `hacopa --version` stays cheap.
- A command that works on a project sets `needsProject: true` in its spec, or a function of the
  call's arguments and flags when only some calls need one (`settings` with `--scope user` does not).
  The runner calls it before anything else, so it may throw a usage or validation error. It loads its
  module with `import()`, as `run` does. The runner then resolves the project before stdin is read, calls `call.log.setProject(id)`, opens it, and closes it after
  the handler returns or throws. The handler gets the `ProjectHandle` from `call.resolvedProject()`
  and calls service functions with it; only service touches the store. No project fails the call
  with `no-project`, which names `hacopa init` and lists the projects (`details.projects`).
- A spec's optional `check` gets the call's arguments and flags after the generic argument and flag
  checks and before `needsProject`, project lookup and stdin, so a malformed argument is `usage` even
  where no project opens. A body flag still holds `-` there. It loads its module with `import()`.
- Lookup, in `resolveProject` in `src/service/projects.ts`: `--project <name>` (ignoring case), then
  the working directory with symlinks resolved, matched exactly against the registered folders, then
  the main checkout when the working directory is the root of a linked git worktree. A subfolder
  finds nothing. `src/store/worktree.ts` reads the worktree's `.git` file and `commondir` and starts
  no `git` process.
- `hacopa init` holds the registry lock from its first check to the registry write, and writes the
  registry entry last: a project folder that the registry does not name is a leftover of a crash,
  and nothing opens it.
- Flags are `boolean`, `string` or `strings` (repeatable). `--flag value` and `--flag=value` both
  work, a string flag takes the next token whatever it starts with, and `--` ends the flags. Every
  argument is required. A flag marked `body` reads all of stdin when given `-`; one body per call.
- The global flags `--project`, `--json`, `--debug`, `--help` and `--version` stand anywhere on the
  line. A command's flags cannot reuse their names.
- A line with no command and no `--help` or `--version` prints the help to stdout and exits 2; its
  `cli.call` line has the command `help` and the code `usage`.
- A handler never writes to stdout or stderr. It returns `{ value, text? }`. With `--json` the runner
  prints `value` as one JSON document, with every control character escaped. Otherwise it prints
  `text` (or the value as indented JSON) through `core/sanitize`.
- A handler fails by throwing a `HacopaError`. stdout stays empty and stderr gets
  `{"error":{"code","message","details"}}` with `--json`, or one `hacopa: <message>` line. Any other
  error becomes `unexpected` and its message is not printed; its stack goes to the log. The exit code
  comes from `exitCodeOf`.
- Tests run calls in-process with `run()` from `tests/cli/harness.ts`, which registers test-only
  commands, and takes `home` to run against a data folder of the test's own and `cwd` for the
  working directory. `ALL_COMMANDS` adds the shipped commands; the test-only `where` needs a project.
  A test-only command never takes a shipped command's name. `tests/cli/entry.ts` is the process
  entry with all of them. `tests/workspace.ts` makes data folders, work folders and git repositories
  with a linked worktree.
- The ticket commands are in `src/cli/tickets.ts`, the status commands in `src/cli/statuses.ts` and
  the tag commands in `src/cli/tags.ts`. An `<id>` that is not a positive whole number (`abc`, `0`,
  `1.5`, `01`) is a malformed argument, so `usage`, and the message does not echo it. The same holds
  for a ticket id given as a flag: `--before`, `--after`, each `--add-dep` and `--remove-dep` (one id
  each, repeatable) and each item of `--depends-on`, which takes ids separated by commas with no
  spaces. An update that names no field, and a `ticket move` or `status move` without exactly one
  place flag, is `usage` too; these are the commands' `check`. `""` for `--description`,
  `--assignee` or `--depends-on` on update clears it, and `--depends-on ""` on create is none. All
  the flags of one update are one write and one etag change.
- A status or tag that a command addresses and that does not exist is `not-found`; a status named
  by `--status`, `--move-to` or a `status move` place is `validation` (`unknown-status`), and so is
  an unknown dependency or move target.
- Each command's JSON and human-readable output has an inline snapshot in `tests/cli/tickets.test.ts`,
  `tests/cli/statuses.test.ts` or `tests/cli/tags.test.ts`, with times and etags replaced by
  placeholders, and every error path of each command is a row of its file's error table.
  `tests/cli/project-calls.ts` holds what they share: a project per test, the placeholders and
  `expectErrorRow()`. `tests/cli/tickets-session.test.ts` runs the agent sessions from the plan under
  `bash` with `jq`, and is skipped when either is missing.

### CLI startup budget

- `scripts/bench-cli.ts` builds the 4,000-ticket fixture, with 2,000 dependencies, in a temporary
  data folder and times fresh `bun` processes, stdout read to the end: an empty script
  (`scripts/bench-cli/empty.ts`), a bare script that prints the tickets from plain SQL
  (`scripts/bench-cli/list-tickets.ts`), `hacopa --version` and
  `hacopa ticket list --json --project bench`. It runs one warm-up round, then 30 rounds, each
  running the four in a new random order, and prints each one's median, min and max.
- Budgets: `--version` within 10 ms of the empty script's median, `ticket list --json` within 20 ms
  of the bare script's. Before timing, the bench checks that the bare script prints the same bytes
  as hacopa, so the gap is hacopa's own cost.
- A missed budget is measured again, with 30 more rounds of its pair alone. The bench fails only when
  both runs miss: load from other processes can push one run over.
- When it fails, something entered the CLI's import graph: remove it, or load it with `import()`
  where it is used. The budgets are the user's to change.

## Other folders

- `tests/` mirrors `src/`. `tests/opentui/` holds the OpenTUI probes.
- `scripts/` holds development scripts.
- `skill/hacopa/SKILL.md` is the hand-written hacopa skill, at most 150 lines. `.claude/skills/hacopa`
  links to its folder, so sessions in this repository load it. `tests/skill/skill.test.ts` runs the
  lines of its `sh` blocks in order under one `bash`, against one fresh project in an empty working
  folder: a line exits 0 unless a trailing `# exits <n>, code: <code>[, rule: <rule>]` states
  otherwise. It also checks that every shipped command runs in an example and every error code is a
  row of its table with its exit code, so a new command or code changes the skill.
- `spikes/` holds experiments with their own `package.json`. They are outside `bun run check`, the
  type check, lint and the tests.

## Data folder

- hacopa keeps its data in `~/.hacopa`. The environment variable `HACOPA_HOME` replaces it.
- Tests and development never touch the real `~/.hacopa`. `tests/preload.ts` runs before every test
  run: it sets `HACOPA_HOME` to a new temporary folder and fails the run if the data folder is the
  real one.

## Storage

- Each project has one SQLite database, `projects/<id>/project.db` in the data folder. Its schema is
  `src/store/sqlite/schema.sql`, applied in one transaction when the project is created. The database
  holds no path and nothing else specific to one machine.
- No table holds exactly one row; value rules live in code, not in CHECK constraints. The schema keeps
  structure only: types, NOT NULL, keys, foreign keys and unique indexes. The rules (a status's
  category, an etag's format, a non-empty name) are in `src/core`.
- The project's own id and name and its settings are rows of the `setting` table, under the keys in
  `SETTING` in `src/store/sqlite/database.ts`. A key with no row has its default.
- A new project's statuses are `DEFAULT_STATUSES` in `src/core/status.ts`: Backlog (fixed), To do
  (the starting status), In progress and Done, inserted in the transaction that creates the database.
  Status positions are always 0 to n - 1: a move or a removal renumbers them.
- A write that names a thing (a status, a move target) looks the name up inside its own write
  transaction, never from an earlier read, so a rename by another process cannot redirect it.
- Names (projects, statuses, tags) and the assignee filter ignore case. Every such match is made in
  code with `sameName` and `foldName` in `src/core/names.ts`, and tags sort with `compareNames`.
  SQLite's `NOCASE` folds only ASCII letters, so the `NOCASE` unique indexes are a backstop, never
  the match.
- A write that changes a ticket's fields gives it a new etag (`newEtag` in `src/core/ticket.ts`) and
  sets `updated` to the write's time, or a millisecond after its last value when that is later, so it
  changes on every edit. That includes a status change made by removing the status, and the loss of
  a dependency when the ticket it named is deleted.
- A ticket update checks the etag in the `UPDATE` itself (`WHERE id = ? AND etag = ?`): the etag the
  caller loaded when it passes one, else the one read in the transaction. No changed row is
  `conflict`.
- Ticket ids come from `AUTOINCREMENT`, so a deleted ticket's id is never given again.
- A new ticket's rank is `rankAfter()` of the largest rank (`src/core/rank.ts`), read in its write
  transaction. Every ticket list is ordered by rank, and no record holds the rank.
- `moveTicket` places a ticket before or after another, or at the top or the bottom. It reads the
  neighbours' ranks in its write transaction and writes only the moved ticket's rank,
  `rankBetween()` of the two (a midpoint; null is the open end). The etag and `updated` stay, so a
  reorder never conflicts with an edit. A ticket already in its place writes nothing. A rank longer
  than `MAX_RANK_LENGTH` rewrites every rank with `evenRanks()` in the same transaction, each row
  first set to a value no rank can be, since the rank is unique row by row.
- The store keeps times as milliseconds; a `TicketRecord` holds them as ISO 8601 in UTC. A service
  passes the write's time to the store.
- Names (projects, statuses, tags), ticket titles and assignees are not blank and hold no control
  character: `checkName` in `src/core/names.ts`. An empty description or assignee is stored as NULL.
- A tag is a row of `tag`, created on first use, named ignoring case with its first spelling kept. A
  write that takes a tag off a ticket or deletes a ticket calls `deleteUnusedTags` in the same
  transaction, so no tag outlives its last ticket.
- `listTags` gives each tag with the number of tickets that have it (`{ name, tickets }`), sorted
  with `compareNames`. `renameTag` changes the one `tag` row; a name another tag has, ignoring case,
  is `name-taken`, and a change of case only is allowed. `deleteTag` takes the tag off every ticket
  and deletes the row. Both are an edit of every ticket that has the tag, since its `tags` change: a
  new etag and `updated`, so a stale edit cannot write the old name back. Both return the changed
  ticket ids, and a rename the name the tag had as stored (`previousName`). A rename to the exact
  current name writes nothing.
- Dependencies are rows of `ticket_dependency`, one per edge from a ticket to a ticket it depends on.
  `dependsOn` is set at create and changed by `updateTicket` through `dependsOn`, `addDeps` and
  `removeDeps`, like tags; removing an absent id does nothing. Such a change is an edit of that
  ticket only. `checkDependencies` in `src/core/dependencies.ts` checks the new set against the
  whole graph, read with one query inside the write transaction, and refuses the ticket itself, an
  id that is no ticket and a cycle (`details.rule` `self-dependency`, `unknown-dependency`, `cycle`).
  A cycle's `details.path` is the shortest one, from the ticket along what each ticket depends on
  and back: `[2, 1, 2]` when 2 would depend on 1 and 1 depends on 2.
- `tests/fixtures/tickets.ts` builds a registered project with 4,000 tickets in a given data folder,
  for tests and benchmarks that need a large list, and with `dependencies` that many random edges,
  each to a lower id. `tests/fixtures/dependencies.ts` is the reference cycle check for tests.
- The version stamp is `PRAGMA user_version`, and the code's copy is `SCHEMA_VERSION` in
  `src/store/sqlite/database.ts`. Every change to `schema.sql` that reaches `main` raises it. Until
  go-live there are no migrations: a database with another version is refused with
  `schema-version`, and its data is recreated.
- hacopa tracks its own build in the project `hacopa`. To recreate it after a schema change: `dump`
  with the old build, move `~/.hacopa` aside, `load` with the new build, run
  `hacopa init --link hacopa` in the repository and copy `settings.json` back.
- `checkProjectSchema()` in `src/service/schema.ts` (the store's `checkSchemaVersion()`) reads the
  open connection's `PRAGMA user_version` and fails with `schema-version` when another hacopa has
  changed it. It reads nothing else.
- Opening checks the version before anything writes, so a refused database is left unchanged. Then it
  turns on WAL and foreign keys. The open is retried on `SQLITE_BUSY`, because several processes
  switching a brand-new file to WAL at once get it, and the busy timeout does not cover that.
- Every write goes through `writeTransaction` in `src/store/sqlite/database.ts`, which starts with
  `BEGIN IMMEDIATE`. A transaction that reads and then writes without it fails with `SQLITE_BUSY`
  when other processes write at the same time. Under that lock it checks the version stamp first, so
  a write after another hacopa changed the file fails with `schema-version` and writes nothing. Only
  the creation of a database, whose stamp is 0 until that transaction sets it, skips the check.
- Services reach a project through the `Store` interface in `src/store/store.ts`. `src/store/sqlite/`
  is the provider behind it. Every method returns a promise; `tests/store/store-types.test.ts` fails
  the type check otherwise.
- To add a `Store` method: add it to the interface, implement it in `SqliteStore`, and add its cases to
  the contract suite in `tests/store/contract/`. Each group of methods has its own file there, called
  from `runStoreContract` in `index.ts`, so a later provider runs the same cases. Tests of the SQLite
  provider alone (schema constraints, files, several processes) go in `tests/store/sqlite/`.
- `registry.json` and `settings.json` are replaced with `writeFileAtomically` in
  `src/store/atomic-file.ts`: a temporary file in the same folder, then a rename.

## Settings

- The keys, their types, defaults and rules are in `src/core/settings.ts`; the files and rows are
  read and written in `src/store`, and changed only through `src/service/user-settings.ts` (the user
  settings) and `src/service/settings.ts` (the project settings). `user-settings.ts` reaches no
  project store, so reading the user settings loads no SQLite code: the TUI reads them before its
  first frame.
- User settings are `settings.json` in the data folder: `theme` (dark), `icons` (`unicode` or
  `nerd-font`, unicode), `keyBindings` (command id to a list of keys, none), `editingKeys` (the text
  fields' key family: `platform`, `mac` or `pc`, platform), `name` (your name, unset), `logLevel`
  (`error`, `warn`, `info` or `debug`, info) and `agentIntegration` (false).
- The file holds only the keys that are set, in that order. A missing file is all defaults, and
  reading creates nothing. A file that does not parse, an unknown key or a bad value is a
  `validation` error with the rule `settings-file`, `details.file` and, for one key, `details.key`.
  It fails every command except `--version` and help, and is never written over.
- Writes take no lock: of two writes at once, the last rename wins.
- Project settings are rows of `setting`: `name` (`project-name`), `startupPage` (`startup-page`,
  `board` or `docs`, board) and `theme` (`theme`, unset). An unset one has no row.
- A theme name being set, in either scope, is checked by `checkThemeName` in
  `src/core/themes/names.ts`: it is a name in the registry, or `validation` with the rule `theme-name`
  and the names in `details.values`; the store checks it too when it writes a project's theme. A
  stored name (in `settings.json` or the `setting` row) is only
  checked as a name (`checkStoredThemeName`), so a hand edit does not stop every command; the TUI
  draws the default theme for it and shows a notice. `effectiveTheme` there gives the project's
  theme, else the user's, else dark; `appliedTheme` gives that theme, or dark with the unknown name.
- Renaming a project takes the registry lock, checks the name against the registry, writes the
  database, then the registry. A stop between the two leaves the old name in the registry, which
  still opens the project, and the next rename writes both. The project's folder never moves.
- `hacopa settings list|get|set`: `--scope user|project`. Without it, `get` and `set` take the one
  scope that has the key, and `name` and `theme`, which both have, are a `usage` error; `list` shows
  both scopes and needs a project. An unknown key is `not-found`. An empty value, as in
  `settings set theme "" --scope project`, puts the setting back to its default. `keyBindings` takes a
  JSON object, checked for its shape only.
- Each entry printed is `{ scope, key, value, isDefault }`; an unset setting with no default has the
  value `null`. `list` prints an array, `get` and `set` one entry.
- Nothing about the interface is stored: no other key, no remembered view.

## Themes and icons

- `src/core/themes/` holds the themes as data. `tokens.ts` lists the semantic colour tokens
  (`COLOUR_TOKENS`) and `STATUS_TOKENS`, the token of each status category. A theme file calls
  `defineTheme(name, kind, colours)`, which refuses a missing token, a key that is no token and a
  colour that is not `#rrggbb`, naming the token (rule `theme-tokens`). Colours are `#rrggbb`.
- `registry.ts` lists every theme (`THEMES`), each marked `dark` or `light`: `dark` and `light`
  first, then the others by name. A name is lower case with hyphens. A new theme is a file here and
  an entry in `THEMES`; the registry tests then check it.
- The themes: `dark` and `light`, hacopa's own; `catppuccin-latte` and `catppuccin-mocha`;
  `github-light` and `github-dark`; `monokai`; `high-contrast-dark` and `high-contrast-light`,
  hacopa's own.
- A theme taken from a published palette names the palette and its version at the top of its file,
  and each token's line names the palette colour it takes. Tokens map by role: background the
  palette's base, surface its slightly raised background, text its foreground, muted text its
  subdued text, accent and focus two different hues, selection its selection or highlight
  background, and the status categories grey (backlog), blue (unstarted), yellow or orange
  (started) and green (complete). A palette colour that fails the contrast check is replaced by
  another of the palette that fits the role, or else shifted in lightness by the least that passes,
  with a comment naming the original.
- `contrast.ts`: `checkContrast(theme)` measures the WCAG contrast ratio of `CONTRAST_PAIRS`, each on
  the background, the surface and the selection, since the widgets draw the cursor row on
  `selection` with focus and on `surface` without: text at least 4.5; muted text, accent, focus,
  error, warning, success and each status colour at least 3. A refusal names the pair (rule
  `theme-contrast`, `details.fg` and `details.bg`). Every theme passes it and has four different
  status colours. The high-contrast themes meet a stricter bar on the same three backgrounds,
  checked in their tests: text at least 7, the other colours at least 4.5.
- `tests/tui/widgets/gallery-themes.test.tsx` keeps a snapshot of the widget gallery's frame in
  every theme: each row's text and its runs of colour named by token. A change to the gallery or a
  theme changes it; `bun test --update-snapshots` writes the new one, which a person reviews.
- `src/core/icons.ts`: the icon sets, `unicode` (the default) and `nerd-font`, chosen by the user
  setting `icons`; hacopa does not guess the set. Every icon is one UTF-16 unit and
  `Bun.stringWidth` 1: a Nerd Font icon is a private-use glyph below U+FFFF. `STATUS_ICONS` maps a
  status category to its icon. `moreLeft` and `moreRight` mark content hidden at a side.
- The `nerd-font` set is checked against Nerd Fonts 3.5.1. `icons.ts` builds it from one table of
  each icon's glyph name (`nf-cod-check`) and character, and exports the names as
  `NERD_FONT_GLYPHS`; `tests/core/themes.test.ts` pins each name to its code point in that
  release's `glyphnames.json`. The icons are codicons where codicons have one. Each is in the
  private use area, U+E000 to U+F8FF, and none is in U+F000 to U+F0FF, where symbol fonts such as
  Wingdings map their glyphs, so a terminal falling back from a font without the icon cannot draw
  one of theirs.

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
- The default Tree-sitter client writes to `~/.local/share/opentui`. Tests give the client a temporary
  data path; hacopa's own path is decided in milestone 4. Every wait on its worker has a timeout.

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
  `tests/preload.ts` installs `tests/system-clipboard.ts`, which refuses OpenTUI's host clipboard
  and `pbcopy`, `pbpaste`, `xclip`, `xsel`, `wl-copy`, `wl-paste` and `clip.exe`: the call throws,
  and the preload's `afterEach` fails the test even when it caught the error. The host clipboard's
  native calls are replaced by a `Bun.plugin` load hook as `@opentui/core` loads, so a run that
  never loads OpenTUI pays nothing for it.
- The OpenTUI probes' pty and by-hand checks live in `spikes/opentui-0.9.2/`.

## TUI

- `src/main.ts` opens the TUI when `process.stdout.isTTY` and the arguments are none, or only
  `--project <name>` (or `--project=<name>`) with a name; any other line, and any line without a
  terminal, runs the CLI. It deletes `DEV` from the environment, then loads `src/tui/main.tsx` with
  `import()` and calls `runTui()` with the name.
- Before it touches the terminal, `runTui()` looks the project up (`lookUpProject()`, over
  `resolveProject`): `--project`, else the working directory. Reading the working directory is part
  of the lookup, so a removed one ends there too, as an unexpected error. `no-project` is no failure: the app
  opens on the start page. Any other failure, such as an unknown `--project`, writes one
  `hacopa: <message>` line through `core/sanitize` to stderr (the names listed), logs `tui.exit` with
  `exitCode` and `code` (never the message, which holds the typed name) and exits with
  `exitCodeOf()`, before any byte reaches the terminal.
- `runTui()` creates the logger with the front end `tui`, sends `console.*` to the log
  (`src/tui/console.ts`), installs the signal and error handlers, writes the title save and
  `\e[?1049h`, then creates the renderer. If the renderer fails to start, or `destroy()` or
  `renderer.closed` fails, hacopa leaves the alternate screen and pops the title itself. An ending
  that comes while the renderer starts waits for it and destroys it at once; a second one does not
  wait. Before it writes to the terminal, `startLook(env)` (`src/tui/theme.tsx`) reads the user's
  theme and icons, and the renderer is created with that theme's background. Everything after the
  renderer starts runs inside a `try` that ends as a crash. The root is the error boundary
  (`src/tui/error-boundary.tsx`), then `KeymapProvider`, then `LookProvider` (`src/tui/theme.tsx`),
  then `AppSlotProvider` (`src/tui/shell/app-slot.tsx`), then `CommandsProvider`, then
  `EditingKeysProvider`, then `SelectionClipboard` and the root frame.
- Every way out ends in one place, after `renderer.closed`: it closes the project and the
  clipboard, restores the title, writes `tui.exit` and exits.
  - Quit: the `app.quit` command, exit 0.
  - SIGINT, SIGTERM, SIGHUP: exit `128 + n`; `tui.exit` has `signal`.
  - A crash (the error boundary, `uncaughtException`, `unhandledRejection`, a renderer that fails to
    start): `tui.crash` with the stack, then one stderr line `hacopa: an unexpected error stopped the
    app; see <log file>`, exit 1.
- Log lines: `tui.start`; `tui.exit` with `durationMs`, `exitCode`, and `signal` or, for a failed
  lookup, `code` when there was one;
  `tui.crash`; `tui.error` for a failed app state action, with `code` for a `HacopaError`;
  `console.output` for `console.*` and the keymap's `warning` and `error` events
  (`logKeymapDiagnostics()`). An error passed to the console keeps its name and frames, never its
  message (`redactedStack()` in `src/core/errors.ts`, which `logError()` uses too), objects are written
  one level deep, and a value that throws when shown drops its line. `prune()` runs after the first frame.
- A data folder that cannot be resolved stops the TUI before it touches the terminal, with one
  `hacopa: <message>` line and exit 1.
- `HACOPA_TEST_CRASH=component|timer|promise` is for tests only: then `x` makes the app throw in a
  component, throw in a timer or reject a promise (`src/tui/test-crash.tsx`, a keymap binding with
  no command).

### Commands

- Every action is a command in `APP_COMMANDS` in `src/tui/commands/app-commands.ts`: an id, a title, a
  layer, its default keys and a `run` handler that gets the `RunContext`, which is the
  `CommandContext` (the renderer, `app()`, which is undefined until the state opens, `quit()` and
  the `clipboard`) with the `keymap` and the `registry` that `CommandsProvider` adds, and the key
  that ran it, when a key did. A handler returns `false`
  when it had nothing to do, so the key goes on to the next binding. Add your own entries and change
  no one else's. An id is dotted lower-case words (`app.refresh`); it is what `keyBindings` names, so it
  never changes.
- `createCommandRegistry()` in `src/tui/commands/registry.ts` refuses a command with no title, an id
  that is not dotted, no layer, an id given twice, a default that is not one key, and two commands of
  one layer sharing a default key.
- A layer is `global`, `stack`, `page:<name>`, `overlay:<name>` or `field:<name>`.
  `useCommandLayer(layer)` in `src/tui/commands/layers.tsx` registers the layer's commands with
  their keys; `CommandsProvider` registers the global one. Priority, highest first: field, overlay,
  page, stack, global. Every layer but a field layer is off while a field has focus
  (`renderer.currentFocusedEditor`), so typed letters reach the field; a key that must work in a
  field goes in that field's layer. A field layer must be given the field's ref, and is active only
  while it has focus; given `within: true` it is active while focus is on the target or anything
  inside it (`focus-within`), and ranks below the other field layers (`WITHIN_PRIORITY`), so the
  focused widget takes a key first and can pass it on. A page or overlay that is not on top passes `active`, a reactive matcher that
  is false then.
- The keymap is `createKeymap()` in `src/tui/commands/keymap.ts`: what `createDefaultOpenTuiKeymap`
  builds, plus `registerModBindings` and the `layer`, `priority` and `footer` command fields, over a
  host whose platform and command-key support a test can set. A default or user key `mod+<letter>` is also bound to
  `ctrl+<letter>` (`shift+mod+k` with `shift+ctrl+k`); a key that already has `ctrl` gets none.
- The keymap is the registry: `keymap.getCommandEntries()` lists the registered commands with their
  bindings, and help, the footer and the palette read it. `useCommandRegistry()` in `layers.tsx`
  gives every command with the keys the user's bindings leave it, mounted or not.
- Rebinding: `keyBindings` in `settings.json` replaces a command's default keys. A key string must be
  one key (`cmd+q` and `esc` are not; the parser would read them as letters typed in turn). An
  unknown id, a string that is not one key, or a key that another command of the same layer has
  drops that command's whole entry, and its defaults stay. Two entries can swap keys. Each dropped
  entry is a warn line, `tui.key-binding-unknown-command`, `tui.key-binding-not-a-key` or
  `tui.key-binding-clash`, with `command` (and `other` for a clash): ids only, no key string. An
  unknown entry whose name is not a dotted id is logged with no `command`, since it is free text. The
  first one is the notice once the state opens, unless the open left a notice. A `settings.json` that
  does not read leaves the default keys; the app state shows and logs its error.
- `app.quit`: `q`, `ctrl+c`. `app.refresh`: `mod+r`, `ctrl+r`; it runs the state's `refresh()` and
  `repaintAll()`, which resizes the renderer one row smaller and back, so every cell is written
  again (one row taller and back at a height of 1, nothing at a zero size).
- `screen.back`: `escape`, the one command of the layer `stack`, which the screen stack registers
  and turns on only while it holds more than one screen. It pops the top screen, and does nothing
  on the last one however it is run. A field, overlay or page layer that binds `escape` takes it
  first; `stack` outranks only `global`.
- `page.tickets` and `page.docs` run `showPage()`; they have no default keys. With no project open,
  as on the start page, they return `false`, and their `available` check is false, so the palette
  and help leave them out.
- A spec's optional `available(context)` is false while the command could do nothing however it is
  run; `availableCommands()` leaves such a command out.
- `palette.open` (`mod+k`, so `ctrl+k` too) opens the command palette and `help.open` (`?`) opens
  help, or closes it when help is on top; both are global. See "Help and palette".
- `start.next-part` (`tab`) and `start.link` (`return`), layer `page:start`: see "The start page".
- The status list's commands, `STATUS_COMMANDS` in `src/tui/settings/status-commands.ts`, layer
  `field:statuses`: `statuses.add` (`a`), `statuses.rename` (`r`), `statuses.move-up`
  (`shift+up`), `statuses.move-down` (`shift+down`), `statuses.remove` (`delete`, `backspace`)
  and `statuses.set-starting` (`s`); see "The settings screen".
- The Tickets page's commands, `TICKETS_COMMANDS` in `src/tui/tickets/commands.ts`, layer
  `page:tickets`: `tickets.next-view` (`]`), `tickets.previous-view` (`[`), `tickets.view-board`
  (`1`), `tickets.view-table` (`2`), `tickets.view-backlog` (`3`) and `tickets.open` (`return`); see
  "The Tickets page".
- The board's commands, `BOARD_COMMANDS` in `src/tui/tickets/board-commands.ts`, layer
  `field:board`: `board.up`, `board.down`, `board.left`, `board.right`, `board.page-up`,
  `board.page-down`, `board.first` and `board.last`; see "The board view".
- The ticket detail's commands, `TICKET_DETAIL_COMMANDS` in `src/tui/tickets/detail-commands.ts`,
  layer `page:ticket`: `ticket.next-part` (`tab`), `ticket.open-dependency` (`return`),
  `ticket.edit` (`e`), `ticket.change-status` (`s`) and `ticket.delete` (`delete`, `backspace`);
  see "The ticket detail".
- The ticket form's commands, `TICKET_FORM_COMMANDS` in `src/tui/tickets/form-commands.ts`, layer
  `page:tickets`, so in every view: `tickets.new` (`n`) and `tickets.edit` (`e`); see "The ticket
  form".
- The table view's commands, `TICKET_TABLE_COMMANDS` in `src/tui/tickets/table-commands.ts`, layers
  `field:ticket-table` and `field:ticket-filter`: see "Table view".
- The backlog view's commands, `BACKLOG_COMMANDS` in `src/tui/tickets/backlog-commands.ts`, layer
  `field:backlog`: `backlog.move-up` (`shift+up`), `backlog.move-down` (`shift+down`),
  `backlog.move-top` (`shift+home`) and `backlog.move-bottom` (`shift+end`); see "The backlog view".
- `app.settings` (global, `,`): pushes the settings page, unless it is on top already. It and
  `settings.next` and `settings.previous` are `SETTINGS_COMMANDS` in `src/tui/settings/commands.ts`;
  see "The settings screen".
- `selection.copy` (layer `page:selection`, `mod+c`): copies the screen's selection, and is active
  only while there is one, so `ctrl+c` copies then and quits otherwise. Its run returns `false` when
  the selection is empty, and the key goes on to `app.quit`.
- `field.copy`, `field.cut`, `field.paste` (layer `field:text`, `mod+c`, `mod+x`, `mod+v`, so `ctrl+`
  too): see "Editing keys and clipboard". In a focused field `ctrl+c` never quits: the global layer is
  off there.
- Keys are shown, in the footer, help and the palette, by `formatKey()` in
  `src/tui/commands/key-format.ts`: the arrows `↑ ↓ ← →`, `enter`, `esc`, `del`, `⌫` (backspace),
  `pgup`, `pgdn`, any other key by its name; the modifiers `ctrl+`, `alt+` (meta), `cmd+` on macOS
  and `super+` elsewhere, then `⇧` next to the key: `ctrl+r`, `⇧tab`, `ctrl+⇧k`.
  `formatKeyGroup()` writes several keys as one: one-cell keys with the same modifiers run together,
  arrows in the order up, down, left, right (`↑↓←→`, `⇧↑↓`); others are separated by `/`.
- The footer (`src/tui/commands/footer.tsx`), one `PartsLine` in the theme's muted text colour,
  shows one hint per command of the active layers, skipping a key a higher layer took
  (`activeCommands()` gives each command with every key that runs it, `footerHints()` the hints).
  A layer ranks by the priority it was registered with, which each command carries in its
  `priority` field, so a focus-within layer comes after the focused widget's. It passes over a
  `super` binding where the terminal does not report the command key, and always for `r` and `k`,
  which Rex, tmux and Terminal.app keep. It leaves out a command whose `available` check is false,
  read again on every change of the app state, so it sits inside `AppSlotProvider`, and on every
  notice of `src/tui/commands/availability.ts`: a view whose checks read its own React state calls
  `useAvailabilityReport(value)`, which notifies from a layout effect when the value changes, and
  `useShownTicket` reports the ticket it gives that way. A command that is not available takes no
  key from a lower layer, in the footer, help and the palette, since its run passes the key on; a
  hidden one takes its keys still.
- A spec's `footer` (`FooterSpec` in `registry.ts`) says how the footer shows it: `"hide"` leaves it
  out (page up, page down, home and end; help and the palette list them still), else `place`
  (`move`, `action` unless given, `view`), `group`, `title` (a shorter one for the footer), `order`
  and `essential`. The hints go by place, the moves first, then the actions, then the view keys,
  then every global command's; within a place the top layer first, then by `order`, then the
  registry's order. The commands of one group in one place are one hint where the first would be:
  their first keys through `formatKeyGroup()` and the first one's title, kept as long as its most
  kept member. `FOOTER_MOVE` is the move
  group (`↑↓←→ Move`): `rows.up` and `rows.down`, `tree.open` and `tree.close`, the board's arrows,
  the palette's up and down and the table filter's. The backlog's and the status list's `shift+up`
  and `shift+down` are the group `reorder` (`⇧↑↓ Reorder`).
- What does not fit is left out a whole hint at a time (`fitParts()`): the moves and the `essential`
  hints (`? Help`) stay longest, then the actions, then the global keys; the view keys go first.
  Within one of those an earlier hint stays longer, and a later one is shown where it still fits.
  On the Tickets page at 80 columns the board's footer is
  `↑↓←→ Move  n New  e Edit  s Status  del Delete  enter Open  ? Help  q Quit`.

### Widget kit

- `src/tui/widgets/` is the widget kit, and stored content reaches the screen only through it. `Text`
  takes children only: strings, numbers, `Span`s, and fragments and arrays of them at any depth; any
  other element throws, since OpenTUI types every JSX element as `ReactNode` and the type cannot
  refuse it. It may wrap. `Line` is one line, cut at the end with `…` to the width its layout gives
  it, its line breaks and tabs made spaces. In a row a `Line` needs `width` (with `shrink` it may
  give up cells) or `grow`; in a column it takes the column's width. Both strip escape sequences from
  every string with `core/sanitize`.
- `PartsLine` is a `Line` of parts two spaces apart, each with a `keep`: at every layout it shows as
  many as fit (`fitParts()`), taken by `keep`, highest first, an earlier part before a later one with
  the same, each that still fits, in their order; the first taken is cut with `…` when it alone is
  too wide.
- `cut.ts`: `cut`, `fit` (cut, then padded to the width by `align`), `fitTitle`, `oneLine`,
  `fitParts` and `lineWidth` (the cells a `Line` takes for a text). Widths
  are display cells from `Bun.stringWidth`, and a cut never splits a grapheme. OpenTUI drops a box
  title wider than the box less 4 cells; `fitTitle` shortens it to fit.
- The kit's own Core renderables, in `renderables.ts`, registered with `extend()` when it is
  imported: `kit-line` and `kit-box` (a box with `fittedTitle`) cut their text again on every
  layout, in `onResize`, so a resize needs no React state; `kit-scroll-bar` is OpenTUI's scrollbar.
  `ScrollBar` gives it a stable `onChange` that calls the latest `onScroll` through a ref.
- `List`, `Tree` and `Table` draw one-line rows. The caller owns the rows, the cursor (a row key:
  `cursor` and `onCursorChange`), focus (`focused`, and `onFocusRequest` on a click), a tree's open
  nodes (`open`, `onOpenChange`) and a table's order (`sort`, `onSortRequest`). A cursor key that is
  gone keeps the cursor's place. A key or a click asks for a new cursor through `onCursorChange` and
  the next one starts from the cursor the caller last drew, so a change the caller ignores is not
  remembered. With a `title` the widget has a border and the title, shortened; `empty` is the text
  for no rows.
- Only the rows on screen are drawn: from the first row shown, at most a screen's height of rows,
  the rest clipped. The viewport's height is read from its renderable when a key or the wheel needs
  it. A cursor move scrolls as little as it takes to show the cursor; the wheel scrolls and leaves it.
  The first row shown is kept within the rows and the viewport's height as they change, so rows that
  come back after a filter do not scroll it, and a viewport that grows has no blank rows below the
  last row. A new height scrolls to a cursor that was in view before it.
- Colours: the cursor row `selection` while the widget has focus and `surface` when not, the cursor
  mark `focus` (`mutedText` without focus); `drawFocused` draws the cursor as with focus while focus
  is elsewhere, as in the palette, whose field keeps it; the border and title `focus` with focus, else `border`
  and `accent`, the header `mutedText` and the sorted column `accent`, a tree's marks `mutedText`, the
  scrollbar `mutedText` on `surface`.
- Keys are the commands in `WIDGET_COMMANDS` (`src/tui/widgets/commands.ts`, part of
  `APP_COMMANDS`): `rows.up`, `rows.down`, `rows.page-up`, `rows.page-down`, `rows.first` and
  `rows.last` (`up`, `down`, `pageup`, `pagedown`, `home`, `end`) in `field:rows`, and `tree.open` and
  `tree.close` (`right`, `left`) in `field:tree`. Each widget registers those layers with its own box,
  which takes focus, as the target, so they are active only while that widget has focus; `active`
  turns them off while its screen is not on top. The global and page layers stay on, since a widget
  is not an editor. A command reaches the focused widget through `renderer.currentFocusedRenderable`;
  a rebound row key changes in every widget.
- Tree: `nodes` in order, each followed by its children one deeper. `treeRows()` gives the rows on
  show. `right` opens a closed node, or moves to the first child of an open one; `left` closes an
  open node, or moves to the parent.
- Table columns: `width` is fixed; a column without it is flexible, with `flexGrow: 1, flexBasis: 0`
  and `minWidth` (1 unless given), and gets its least width plus an equal share of what is left, as
  Yoga gives it. Columns are 1 cell apart, after the 2-cell cursor gutter. `align` is per column,
  `tone` gives a cell a theme token, and `sortable: false` keeps a header click from asking for a
  sort. The sorted column shows `sortAscending` or `sortDescending` from the icons. The header is
  clipped to the table, and each header cell to its column, when the widths add up to more than a
  narrow pane.
- Mouse: a click on a row moves the cursor there, a click anywhere asks for focus, the wheel scrolls,
  a click on a tree's mark opens or closes it, and a click on a sortable header asks for a sort.
- The other widgets take `FocusProps` (`controls.ts`): `focused`, `onFocusRequest` and `active`. The
  caller owns focus and the value; a click asks for focus and never relies on the renderer's, which
  runs with `autoFocus: false`. Each widget ties its actions to the box that takes focus with
  `useControl()`, and its commands find them with `nearest()`: the focused renderable's control, or
  the nearest box around it that has one. A command with nothing to do returns `false`.
- `Checkbox` (`checkbox.tsx`): a mark (`checkboxOn`, `checkboxOff` from the icons) and a label;
  `checkbox.toggle` (`space`, `return`, layer `field:checkbox`) and a click toggle it. `Button`
  (`button.tsx`): `[ label ]`, on `selection` with focus and `surface` without; `button.press`
  (`return`, `space`, `field:button`) and a click press it.
- `Tabs` (`tabs.tsx`): a row of tabs over the body of the one on show, `selected` and `onSelect` the
  caller's. `tabs.previous` and `tabs.next` (`left`, `right`, `field:tabs`) stop at the ends and
  pass the key on; a click on a tab selects it. The body is keyed by the tab, so a switch mounts it
  afresh. Each tab keeps its width; the last one is cut with `…` and those past the row are clipped.
- `TextField` and `TextArea` (`text-field.tsx`): OpenTUI's `<input>` and `<textarea>` with
  `useTextField`, the value the caller's (`value`, `onChange`), a `placeholder` in `mutedText`, text
  on `surface`. `onSubmit` is `enter` in a `TextField`. `active` reaches their `field:text` layer. A text area is given a value through
  `setText()` only when it differs from its text, and reports only a change of it.
- `Select` (`select.tsx`): the chosen option on one line. `select.open` (`return`, `space`,
  `field:select`) or a click opens a list of at most `SELECT_ROWS` rows under it; `select.choose`
  (`return`) or a click on an option chooses and closes, `select.close` (`escape`, both in
  `field:select-list`) and losing focus close it unchanged. With no options it does not open, and
  an open list whose options shrink keeps its cursor on the last one. The list is an absolute box with the
  `surface` background and `zIndex`, drawn over what is below without moving it; `zIndex` orders a
  box among its siblings only (row W3), so the select raises itself while open, and a box that holds
  it raises itself too (the form raises its focused field).
- `Form` (`form.tsx`): fields in order (`text`, `textarea`, `select`, `checkbox`, `picker`), each
  under its label with its message below it in `error`, then the buttons when `submitLabel` or
  `cancelLabel` is given. The values are the caller's (`values`, `onChange`). It owns which field has focus,
  `focused` says whether it holds focus at all, and a click on a field focuses it there and calls
  `onFocusRequest`. Its keys are a `focus-within` layer on its box, `field:form`: `form.next` and
  `form.previous` (`tab`, `shift+tab`) walk the fields and buttons and wrap, and `tab` leaves a text
  area; `form.submit` (`mod+s`) and `enter` in a `TextField` call `onSubmit(values, changed)`;
  `form.cancel` (`escape`) calls `onCancel(changed)`. A focused widget's own key comes first, so
  `escape` in an open select closes the list. `changed` compares the values with those the form was
  mounted with (`formChanged(fields, opened, values)`), a field the opening values leave out
  counting as its kind's empty value (`""`, or `false` for a checkbox); a form opened again on other values, as after a reload, gets a
  new `key`. A
  field's message goes once the field changes and shows again after the next submit if the caller
  still gives it, or at once when the caller gives the field another message; an empty message is
  none. Focus moves to the first field with a message when the
  messages say something new (compared by field key and text, so a field that comes or goes moves
  nothing) and when the first messages after a submit arrive, the same ones included.
- A form that is one part of a page: `onFieldLeave(key)` reports focus leaving a field, by a key, a
  click on another field or the form losing focus; with `onPassFocus(step)`, `tab` on the last stop
  and `shift+tab` on the first hand focus to the caller instead of wrapping; `entry` (1 or -1) puts
  focus on the first or the last stop when the form takes it again, and unset it keeps the stop it
  had or the one a click chose.
- `Dialog` (`dialog.tsx`): a box with a title, a body (wrapping `Text`), optional content and any
  number of buttons in a row, centred in its area on `surface` with a `focus` border. Its keys are a
  `focus-within` layer, `field:dialog`: `dialog.next` (`tab`, `right`) and `dialog.previous`
  (`shift+tab`, `left`) move focus between the content and the buttons and wrap, `dialog.cancel`
  (`escape`) calls `onCancel`, and `dialog.accept` (`return`) calls `onAccept` when the content has
  focus, checked by the command itself; `enter` on a button is the button's. While a text field
  has focus, `left` and `right` pass on to it; `tab` and `shift+tab` still move. The first button has focus, or `initialButton`, or the
  content when there is one. `ConfirmDialog`: confirm and cancel buttons, answering true or false.
  `ChoiceDialog`: a `List` of options with `initial` under the cursor, then confirm and cancel;
  `enter` in the list or confirm answers the option under the cursor, cancel and `escape` undefined.
  `FormDialog`: a `Form` in the dialog's box, its submit and cancel buttons after the fields, the
  edited values its own; its keys are the form's alone, so `tab` walks the fields and the buttons.
- A `Dialog` with no buttons, and a `Form` with no fields and no buttons, throw when drawn: they
  could never take focus.
- `PickerField` (`picker-field.tsx`), the form's `picker` kind: a value picked elsewhere, on one
  line, which the field's `describe(value)` writes. `picker.open` (`return`, `space`,
  `field:picker`) and a click call `onOpen(value, change)`; the caller picks, then hands the new value
  to `change`, which changes the field as typing does.
- `Palette` (`palette.tsx`): a `TextField` over a `List` that its text filters and ranks with
  `rankMatches()`, the items' `texts` given best first; it owns the filter and the cursor, which a
  new filter, or items that no longer hold the cursor's item, put on the best match. `pageup` and
  `pagedown` move by the rows the list is laid out with. `rank(query, items)` in place of `texts`
  ranks with a rule of its own. The field keeps focus and the list draws its cursor with
  `drawFocused`. Its keys are a `focus-within` layer, `field:palette`: `palette.up`,
  `palette.down`, `palette.page-up` and `palette.page-down` (`up`, `down`, `pageup`, `pagedown`)
  move the cursor, `palette.choose` (`return`) calls `onChoose` with the item under it, and
  `palette.close` (`escape`) calls `onCancel`. No palette command takes `left`, `right`, `home` or
  `end`, so they reach the field. A palette that picks several gives `onToggle(item)`, which
  registers `field:palette-toggle` on its box: `palette.toggle` (`tab`) toggles the item under the
  cursor, and `onToggle` returns false to refuse it. A palette takes exactly one of `onChoose` and
  `onConfirm`, which `enter` calls whatever the cursor is on.
- `ScrollText` (`scroll-text.tsx`): `text` drawn with `Text`, wrapped, in OpenTUI's scrollbox,
  which holds the scroll position, so a covered screen keeps it; with a `title` it has a border as
  the row widgets do. It ties a `RowsControl` to its box and registers `field:rows` there, so the
  row keys scroll it while it has focus: `up` and `down` a line, `pageup` and `pagedown` the
  viewport's height, `home` and `end` to either end. The wheel scrolls it under the pointer, with or
  without focus; a click asks for focus.
- Tests: one file per widget in `tests/tui/widgets/`; `focusedButton()` in `helpers.tsx` reads the
  focused button's label from the frame, and `hintsOf()` the footer's hints. `tests/tui/shell/dialogs.test.tsx` runs the dialogs over a
  page.
- Tests are in `tests/tui/widgets/`. `inKit()` mounts with the look and the app's commands. The
  gallery's widgets, each focused in turn (the select open), pass the colour walk in every theme. `table-speed.test.tsx`
  times a 4,000-row table: the first frame within 50 ms and a cursor move, key to frame, within
  16 ms, medians of 100 runs. `gallery-pty.test.ts` checks under a pty that the bytes written for a
  title holding OSC 52 and colour sequences hold neither.

### Editing keys and clipboard

- `src/tui/editing/` holds them. A text field is OpenTUI's `<input>` or `<textarea>` with
  `useTextField("input" | "textarea", active?)` from `field.tsx`: put its `ref` and `keyBindings` on
  the element. The hook registers the `field:text` layer on that field, so copy, cut and paste run
  while it has focus and, with `active`, while its screen is on top.
- The family is `editingFamily()` in `keys.ts`: the user setting `editingKeys`, where `platform` is
  mac on macOS and pc elsewhere. `runTui()` reads it once at start (`userEditingFamily()`, the
  platform's when `settings.json` does not read) and gives it to the tree with
  `EditingKeysProvider`; without one a field takes the platform's.
- `fieldKeyBindings(family, kind)` is a field's `keyBindings`, merged over OpenTUI's defaults, so it
  holds only what differs: `{ name: "return", action: "submit" }` for an input, then the family's
  overrides. The mac family is OpenTUI's defaults (row K5), with no override. The pc family:
  `ctrl+a` select all, `ctrl+z` undo, `ctrl+y` and `ctrl+shift+z` redo, `home` and `end` line start
  and end (with `shift` they select), `ctrl+home` and `ctrl+end` document start and end (with `shift`
  they select), `ctrl+shift+left` and `ctrl+shift+right` select a word. `ctrl+left`, `ctrl+right`,
  `ctrl+u` and `super+backspace` are defaults in both.
- The clipboard is an `AppClipboard` (`clipboard.ts`) in the `CommandContext`: `systemClipboard()`
  in the app, over OpenTUI's clipboard service with the host clipboard and the renderer's terminal
  adapter. The host service starts at the first local copy or paste and is disposed after
  `renderer.closed`. A local copy is `best-available` and counts as done when the host was written or
  the terminal write was attempted. When the adapter reports `remote`, a copy goes to the terminal
  alone, no read is made, and the host service never starts.
- `field.copy` copies the field's selection, else the screen's; `field.cut` copies the field's
  selection and deletes it; each returns `false` when no text is selected. `field.paste` reads the
  clipboard and hands the text to the field's `handlePaste()`, so an input drops the newlines; if the
  field lost focus while the read ran, the text goes nowhere. An empty clipboard pastes nothing and
  shows nothing. On a remote session, or when the read fails, the notice says to use the terminal's
  paste key; a failed copy is a notice too (`clipboard-keys.ts`).
- `SelectionClipboard` (`selection.tsx`), beside the root frame, copies a mouse selection on release
  (`useSelectionHandler`) and registers the `page:selection` layer. OpenTUI reports a selection
  only when it ends, not when a click or `clearSelection()` clears it, so the layer's matcher checks
  on each frame whether there is a selected text.
- By hand: `bun scripts/try-fields.tsx [mac|pc]` shows an input, a text area and a line to select,
  wired as the app wires them, with what each copy and paste did. It reads no settings and uses the
  real system clipboard.

### App state

- `createAppStore({ log, env })` in `src/tui/state/app-state.ts` is the one state object, outside React:
  `getState()`, `subscribe()` and `actions`. A change replaces the state object, so a component reads
  it with `useSyncExternalStore(app.subscribe, app.getState)`. A key handler or command reads
  `app.getState()` at the moment it runs, never a value from its render.
- It holds the open project (`project`: the handle, the name, the project settings, the statuses and
  the tickets in rank order), what the start page offers (`start`: the default name and the
  registered projects' names, or `null`), the screen stack (`screens`, each with an `id` and a `kind`, the top
  last; a ticket's detail, and the form editing a ticket, also has its `ticketId`), the notice line (`notice`, one string or `null`; the next one replaces it; `noticeKind` is
  `error` for a failed or refused action and a settings or theme problem, else `info`), `readOnly`,
  and the look: `theme`
  (the project's theme, else the user's, else dark) and `icons` (the user's icon set). `user` holds
  the user settings the look was read from (the defaults when `settings.json` does not read), and
  `settingsFile` the full path of `settings.json`. `ticketsPage` holds the Tickets page's view and
  selected ticket; see "The Tickets page". `ticketTable` holds the table view's sort and filter; see
  "Table view". A later slice is a
  new field with its own actions.
- The state holds no copy of the data beside the service's: a write action calls the service and puts
  the record the service returns into the state. Service calls run one at a time, so a read cannot
  land after a later write.
- The look is read at creation, on `load()` and on `refresh()`, which with no project open reads only
  the look. A theme name no theme has gives dark and a notice; a settings file that does not read
  gives the defaults, its message as the notice and a `tui.error` line. A problem is shown and logged
  once, not again on a refresh while it lasts; when it is gone, its notice clears unless another
  notice replaced it. With no project open, a refresh is false when the settings file does not read.
- Components draw with the look through `useColours()` and `useIcons()` from `src/tui/theme.tsx`,
  never a colour of their own. `LookProvider` reads a `LookStore`: from the first frame it holds
  `startLook()`, and once the app state opens it follows the state's look (`follow(app)`). A theme
  change re-renders every component that reads it and hands the renderer the new background.
- The stack's actions: `pushScreen`, `replaceScreen` (the top one), `popScreen`, `pushTicket(id)`
  (a ticket's detail), and `showPage`, which leaves one page: the bottom one, with its state, when it
  is of that kind, else a new one. `pushScreen`, `replaceScreen` and `showPage` take a
  `PlainScreenKind`, every kind but `ticket`, so a detail always names its ticket.
- Every change that puts the project into the state closes the details of tickets it no longer
  holds, wherever they stand on the stack, with the notice `ticket N was deleted` (`tickets N, M
  were deleted` for several); the screens around them stay. A notice that the same change
  brings, such as a delete's own or a `settings.json` that does not read on a refresh, stays
  instead. Another project
  closes every detail, with no notice.
- `refresh()` reads everything the state holds again through the service. Nothing else reloads it:
  no polling, no timer, no file watcher.
- Every read and write starts with `checkProjectSchema()`. When the open project's database has
  another stamp, the state turns read-only: a newer one shows `RESTART_NOTICE`, an older one the
  error's message, and every later write is refused before it reaches the service, with the same
  notice. A refresh keeps it read-only; only a successful load of another project clears it. A
  project that fails to load is not the open one, so its stamp error only shows its message (for a
  newer database, the upgrade message).
- `load()` sets the log's project while it runs, and gives back the open project's id if it fails.
- A failed call becomes the notice and one `tui.error` line through `logError()`: a `HacopaError`
  shows its message and logs its `code`, never the message; any other error shows a notice that points to the log file
  and logs only its name and frames. A write that fails or is refused returns `undefined`.
- The settings writes are the exception: `setUserSetting(key, value)` (`undefined` clears the key),
  `setProjectSetting(change)` and `setStartingStatus(name)` resolve to the refusal's message, which
  the settings screen shows under its field, or to undefined once saved. A refusal is logged as
  `tui.error` and leaves the notice alone, except that a stamp mismatch turns the state read-only
  as any write's does. Each puts the result into the state and reads the look again, so a theme or
  icon change applies at once.
- The status editor's writes: `addStatus` and `renameStatus` resolve to a refusal's message as the
  settings writes do; `moveStatusBy(id, step)` and `removeStatus` are writes like the others and
  resolve to the service's result. `moveStatusBy` finds the neighbour when its turn in the queue
  comes, so moves sent in a row each see the one before. A rename reads the tickets again, since
  they name their status; a removal reads the statuses and the tickets again.
- `moveTicket(id, move, within)` moves a ticket `up`, `down`, to the `top` or the `bottom` of the
  list `within` gives of the tickets in rank order (all of them unless given). It finds the place
  when its turn in the queue comes (`placeInList()` in `src/tui/state/ticket-moves.ts`: before the
  ticket above or the list's first, after the ticket below or the list's last), so moves sent in a
  row each see the one before. A ticket already at that end writes nothing and changes no state
  but the selection, and is no write in a read-only state either. Otherwise it is one service
  `moveTicket` call, and `placeTicket()` puts the returned record at its new place in the state's
  tickets, every other ticket where it was; nothing is read again. Either way the ticket becomes
  the selection, in the same change as the order, and its record comes back. A refused or failed
  move, or one of a ticket the list does not hold, leaves the selection alone and resolves to
  undefined.
- The ticket form's actions: `pushTicketForm(id?)` pushes the form, on the ticket or on a new one;
  `closeScreen(id)` takes a screen off the stack wherever it stands; `readTicket(id)` reads the
  statuses and the tickets through the service into the state in one change, since a status added
  or renamed elsewhere may be the ticket's now, and gives back the ticket (`not-found` as the
  notice when it is gone). `saveNewTicket(ticket)` and
  `saveTicket(id, change, ifEtag)` are writes whose `validation` or `conflict` refusal resolves to
  `{ refused }` for the form, logged as `tui.error` with no notice; any other failure is the notice
  and resolves to undefined, and a saved record resolves to `{ saved }`. A new ticket goes at the
  end of the tickets and becomes the selection in the same change.
- `createAppStore()` takes the working directory as `cwd` (`process.cwd()` unless given), which the
  start page creates or links a project for.
- `open(project)` runs in the queue like every service call: it opens the project through the
  service, loads it (the same step as `load()`) and shows its startup page with `showPage()`: the
  project setting `startupPage` `docs` shows Docs, `board` the Tickets page. It sets the log's project
  inside the queue and gives back the previous one if the open fails; a handle that does not load is
  closed at once. Once the new project has loaded, the one open before it is closed and `start` is
  `null`. An open or load failure is the notice and leaves the stack as it was.
- `showStart()` reads the default name (`defaultNameFor()` in `service/projects.ts`, the name
  `createProject` gives) and the projects into `start`, and shows the page `start`.
  `createProject(name)` and `linkProject(name)` call the service's `createProject` and `linkFolder`
  (what `hacopa init` and `hacopa init --link` call, so a linked worktree's root registers the main
  checkout), then `open()` the project. A `HacopaError` from the create comes back as the message for
  the name field (`name-taken` worded without the CLI's `--name`) and is logged, with no notice; any
  other failure of either is the notice.
- `openAppState(place, project, log)` in `src/tui/main.tsx` runs after the first frame with what the
  lookup found: it imports the state, then `open()`s the project, or with none `showStart()`s. The
  loaded project's handle is closed after `renderer.closed`, before the exit, or at once when an
  ending came while it loaded.
- `tests/tui/start/start-page.test.tsx` starts as `runTui()` does, the lookup then `openAppState()`,
  drawn with `mountApp()`; `tests/tui/open-app-state.test.ts` and `tests/tui/state/start.test.ts`
  cover the same without a renderer.
- Tests: `tests/tui/state/` runs the state with no renderer, against fixture projects in a data
  folder of the test's own (`helpers.ts`), and in headless renders.

### The shell and the screen stack

- The root frame (`src/tui/root-frame.tsx`) is a column: the header, the page area, the notice line,
  the footer. The page area grows (`flexGrow: 1, flexBasis: 0`); the other three are one row each
  with `flexShrink: 0`.
- Components reach the app state through the app slot (`src/tui/shell/app-slot.tsx`): it is empty for
  the first frame and filled once the state opens. `useAppState()` gives the state, re-read on each
  change, or undefined until then; `useAppStore()` gives the store for its actions. The commands'
  `app()` reads the same slot.
- The header (`src/tui/shell/header.tsx`) shows the open project's name and a tab per page that has
  `tab: true`; the tab of the page on show is drawn on the selection colour, and a click on a tab
  runs `showPage()`. With no project open it shows neither. The name, the tabs and the notice are the kit's `Line`s: a name too long for the
  row gives up cells to the tabs and ends in `…`, and so does a long notice.
- `ScreenSet` in `src/tui/shell/screens.tsx` maps each screen kind to its definition: a title, its
  command layer and its component. A `page:` layer makes it a page, drawn over the whole page area;
  an `overlay:` layer makes it an overlay, drawn over the screen below, which shows around it. The
  overlay's component places its own box. `APP_SCREENS` is the app's set; a new kind is an entry
  there and in `ScreenKind`.
- The screen stack (`src/tui/shell/screen-stack.tsx`) keeps every screen of the stack mounted, so a
  covered screen keeps its React state: its cursor, its scroll position, its unsaved input. The top
  page and the overlays over it are drawn; the pages below it are hidden with `visible={false}`.
  The page area and each screen clip what they draw (`overflow="hidden"`), so a screen too big for
  the terminal leaves the notice line, the footer and the border alone.
  Nothing about a screen is written to disk, and nothing to the app state but the Tickets page's
  view and selection, the table view's sort and filter and the ticket a detail shows or a form
  edits.
  `showPage()` drops the screens over the page, and a page of another kind
  starts fresh.
- Each screen's layer is registered by the stack and is active only while the screen is on top.
  `useScreen()` (`src/tui/shell/screen-place.tsx`) gives a screen its place: `screen`, `isTop` and `active`, the matcher to pass as
  `enabled` to bindings of its own. A screen gives a field focus only while `isTop`, so a covered
  screen holds no focus. A `useKeyboard` listener is no layer: in a covered screen it still sees
  every key, so it acts only while its screen is on top.
- Dialogs (`src/tui/shell/dialogs.tsx`): `confirm(app, spec)` resolves true or false, `choose(app,
  spec)` the chosen option's value or undefined, and `ask(app, spec)` the pressed button's key or
  undefined, for a dialog with any buttons; `askWith(app, draw)` a dialog that draws itself and
  places its own box, `draw` getting `focused`, `active` and `answer(value)`, which takes it off the
  stack; `askForm(app, spec)` a form dialog whose `submit(values)`
  runs on each submit while it stays open, resolving to messages by field key, which refuse the
  values and show under the fields, or to undefined, which closes it with the values as the answer.
  While a submit runs, `escape` and the cancel button do nothing; a submit that throws shows as the
  notice and leaves the dialog open.
  Each pushes a screen of the kind `dialog` (layer
  `overlay:dialog`), so the page under it takes no keys, and its focused widget gets focus back when
  the dialog closes, since a screen gives focus only while `isTop`. The app state holds only the
  screen; what the dialog shows and its promise are held by a host beside the state, one per
  `AppStore`, by screen id. Only the dialog on top answers, and its answer takes it off the stack;
  the host listens to the app state only while a dialog is open. A dialog that leaves the stack
  any other way, as when `showPage()` drops it, answers as cancelled. `DialogScreen` draws the kit's
  dialog for the screen's id.
- The pages: `tickets` draws the Tickets page and `docs` the placeholder `Docs`, until milestone 4;
  `ticket` draws a ticket's detail and `ticket-form` the ticket form; neither has a header tab.
- The notice line clears on the next key press, through a keymap `key` intercept that runs before
  the key's command (`src/tui/commands/notice-keys.ts`), so a notice that command shows stays. A key
  typed into a field clears it too.

### Help and palette

- Both read the keymap and the registry; neither has a list of its own. `availableCommands()`
  (`src/tui/commands/available.ts`) gives the commands of the active layers, in the registry's
  order, each with every key that runs it now and its layer's registered priority. It is read
  as the screen opens, before it covers the screen below: the focused widget's field layer and any
  `focus-within` layer around it (a form's, a dialog's, the status list's), that screen's layer,
  `stack` when there is a screen to go back to, `global`, and `page:selection` while there is a
  selection. A key a higher layer took is not shown. It leaves out a command whose `available`
  check is false and the `UNLISTED` layers: the palette's own (`overlay:palette`,
  `field:palette`, `field:palette-toggle`), help's (`overlay:help`) and `field:text`, whose copy, cut and paste are the
  platform's keys and act only on the field that has focus.
- `openPalette()` and `toggleHelp()` (`src/tui/shell/command-lists.ts`) push a screen of the kind
  `palette` (layer `overlay:palette`) or `help` (`overlay:help`). The app state holds only the
  screen; the commands it lists are held beside it, by screen id.
- The command palette (`command-palette.tsx`) is the kit's `Palette` titled "Commands", matching a
  command's title, then its id, each row with its first key. It never lists `palette.open`, the
  cursor moves of `field:rows`, `field:tree` and `field:board`, which do from there what one key
  press does, nor
  `field:select-list`: an open select's list closes as the palette takes focus.
  `enter` closes it and runs the chosen command's handler with the `RunContext` once the palette
  has unmounted (from its effect's cleanup), so the command acts on the screen that was under it,
  with that screen's layers on and focus back on the widget that had it, so a field command finds
  that widget; a handler that returns `false` leaves nothing more. Its field has
  focus, so every layer but the field layers is off and a typed letter runs no command. Closing it
  blurs its field first: a removed field keeps focus until the renderer destroys it, which comes
  after the effects.
- Help (`help.tsx`) is a focused `List` titled "Help": a heading per layer, the top layer first by
  registered priority (`byLayer()`), so the focused widget's layer comes before a `focus-within`
  one around it, then each command with all its keys, in the forms of `formatKey()`. It lists the
  row, tree and board moves too, page up, page down, home and end included. A
  heading is `layerTitle()`: `General` for `global`, `Screens` for `stack`, else the layer's name
  capitalised with its hyphens as spaces (`field:statuses` is `Statuses`, `field:rows` `Rows`).
  `escape` closes it through `screen.back`, and `?` again through `help.open`.
- The ranking is `rankMatches(query, items, texts)` in `src/core/match.ts`, pure and ignoring case:
  every term of the query (split at white space) must match one of an item's texts; a prefix ranks
  over a word start (after white space, `-`, `_`, `/`, `.` or `:`), a word start over a substring,
  a substring over letters in order, and closer letters over looser ones. A match in an earlier
  text outranks any match in a later one, and scores by its text's place alone, whatever the number
  of texts. Ties keep the given order.

### The Tickets page

- `src/tui/tickets/tickets-page.tsx`, the page `tickets` (layer `page:tickets`), is the kit's `Tabs`
  with the views Board, Table and Backlog (`TICKET_VIEWS` in `src/tui/state/tickets.ts`, each drawn
  by its entry in `TICKET_VIEW_DEFINITIONS`). The startup page `board` opens it on Board.
- The view on show and the selected ticket are the app state's `ticketsPage`: `{ view, selected }`,
  the selection a ticket id or `null`. `showTicketsView(view)` and `selectTicket(id)` set them. They
  last while the project stays open, through a view switch, another page and a refresh; loading
  another project starts them afresh, on Board with no selection. Neither is written to disk.
- Every action that puts the project's tickets into the state keeps the selection on its ticket.
  When the ticket is gone, the selection becomes the next ticket in the earlier rank order that is
  still there, else the previous one, else none (`selectionAfter()`).
- Each view is one file, `board-view.tsx`, `table-view.tsx` and `backlog-view.tsx`, taking
  `TicketViewProps` (`view.ts`): every ticket in rank order, the statuses, `selected`, `onSelect`,
  `onOpen` (what `tickets.open` runs, for a way of opening of the view's own, such as a second
  click), `focused`, `onFocusRequest` and `active`. The view is the page's one part that takes focus,
  so it has it while the page is on top, and the tab row never does. A view draws its own list from
  the selectors and calls `onSelect` when the user moves its cursor. Until a view is built it is a
  `ViewPlaceholder`: a line with its name, its count and the selected ticket over a `List` of its
  tickets.
- Every view reports the ticket under its cursor, or `null` for none, with
  `useShownTicket(() => id | null)` (`src/tui/tickets/shown.ts`), called once per render; only the
  view knows its order, its filter and which of its parts holds the cursor. The report is kept per
  app and Tickets page screen, and `shownTicket(app)` reads it for the top Tickets page: every
  command that acts on "the ticket under the cursor", and its `available` check, goes through it.
- `TicketsPageOf({ views })` draws the page over other views (`TicketViewDefinitions`); `TicketsPage`
  is it over `TICKET_VIEW_DEFINITIONS`. Tests use it to put views of their own on the page.
- A view's list holds what `viewTickets(view, tickets)` gives: the board every ticket outside the
  backlog category, the backlog the tickets in it, the table all of them. Its cursor is
  `cursorTicket(list, tickets, selected)`: the selected ticket when the list holds it, in whatever
  order the list is; else, reading rank order and not the list's, the list's ticket next at or after
  it, else the list's last in rank order; with no selection, the list's first. A view whose list does
  not hold the selection leaves it alone until the user moves.
- The selectors in `src/tui/state/tickets.ts` are pure and keep rank order: `ticketsOfStatus`,
  `ticketsOfCategory`, `ticketsByStatus` (a group per status, in status order), `countsByStatus` (by
  status id), `countsByCategory`, `viewTickets` and `rankPositions`, the last two kept per tickets
  array, which the state replaces on every change. Names match with `foldName`.
- `tickets.next-view` and `tickets.previous-view` step through the views and wrap; `1`, `2` and `3`
  go to a view; a click on a view's tab shows it. `tickets.open` acts on the ticket the view on
  show reports under its cursor (`shownTicket()`): it selects it and pushes its detail
  (`openTicket()`). With none it returns `false` and its `available` check is false.
- Tests: `tests/tui/state/tickets.test.ts` runs the selectors with no renderer, on records of its own
  and on the 4,000-ticket fixture; `tickets-load-speed.test.ts` times `load()` of the fixture with
  2,000 dependencies into a new state, within 50 ms, the median of 100 runs.
  `tests/tui/tickets/helpers.tsx` is for every view's tests: `ticketsProject(tickets, statuses?)`
  (a project `demo` holding exactly the tickets given, created through the service in rank order,
  after any statuses given, such as `WONT_DO`, loaded into a state), `spread(count, statuses)`,
  `mountTickets()` (the app over the Tickets page on a view,
  with key, click and refresh helpers, and a screen set of the test's own), `selectedId()`, `selectedTicket()`, `viewOf()`,
  `rankOrder()`, `runElsewhere()` (hacopa in a process of its own on the same data folder),
  `cliJson()` and `cliRankOrder()` (the CLI in-process, for "the CLI agrees") and `until()`.
  `tests/tui/tickets/tickets-page.test.tsx` covers the page, over placeholder views.

#### The backlog view

- `src/tui/tickets/backlog-view.tsx`: the tickets in the Backlog status (`viewTickets("backlog")`),
  in rank order, on the kit's `Table` with the columns id, title, tags and assignee, unsorted and
  with no header click. An empty backlog says so (`BACKLOG_EMPTY`).
- Its commands are a `focus-within` layer on the box around the table, `field:backlog`, below the
  table's row keys, reaching the view through `BACKLOG_VIEWS` (`backlog-commands.ts`). Each acts on
  the ticket under the cursor, read from the app state when it runs, and runs the state's
  `moveTicket()` within the backlog: one service call, the list drawn from the result, and the
  ticket selected once it is in place, so the cursor stays on it. The view reports the ticket under
  its cursor from the app state too, so `enter` right after a cursor key opens the ticket the key
  moved to.
- Up and down are within the backlog: up places the ticket before the previous Backlog ticket, down
  after the next one. Top places it before the first Backlog ticket and bottom after the last, so
  tickets of other statuses keep their places in the rank order. A ticket already at that end
  writes nothing, and the command returns `false`. While a move is under way the order it leaves is
  not known, so a move sent meanwhile is always queued, and the state finds its place from the order
  the earlier ones left: `shift+down` and at once `shift+up` leave the ticket where it was.
- Tests: `tests/tui/tickets/backlog-view.test.tsx` compares each move with
  `hacopa ticket list --status Backlog --json` run in-process, and checks a move that writes
  nothing with the database file's hash; `backlog-speed.test.tsx` times a move with 4,000 tickets
  in the backlog, key to frame, within 50 ms, the median of 100 runs.
  `tests/tui/state/ticket-moves.test.ts` covers `placeInList()` and `placeTicket()`.

#### The board view

- `src/tui/tickets/board-view.tsx`: one column per status outside the backlog category, in status
  order, each holding its tickets as cards in rank order (`boardColumns()` in `board-layout.ts`,
  kept per tickets array and statuses). Each column is a bordered panel: its header line holds the
  category's icon and the status name in capitals, bold, in the category's colour (`STATUS_ICONS`,
  `STATUS_TOKENS`), and the count at the right in `mutedText`. An empty column says `No tickets`
  inside its panel.
- A card is its own bordered box, `CARD_HEIGHT` (4) lines: a border, `#id` in `mutedText` and the
  title in bold, the tags as `#tag #other` in `accent` and `@assignee` at the right in `focus`, a
  border. It has a cell of padding at each side. Cards stack with no line between them: one card's
  bottom border sits right above the next one's top border, so a click on either border picks
  that border's card. Either part of the second line is left out when empty, so every card is as
  tall. No description shows.
  Every text is the kit's `Line`, cut with `…`; the boxes are plain `<box>` borders.
- Colours: a card's border is `border` on the background. The cursor's card is `selection` with a
  `focus` border while the board has focus, else `surface` with a `mutedText` border; a parked
  cursor tints its `No tickets` line the same way. The cursor's column has a `focus` border while
  the board has focus; every other column has `border`. There is no cursor mark.
- Columns are `flexGrow: 1, flexBasis: 0`, 1 cell apart, at least `COLUMN_MIN_WIDTH` (24) cells
  wide. When they do not all fit, as many as fit are shown with a 1-cell mark at each side,
  `moreLeft` or `moreRight` from the icons where columns are hidden, and the board scrolls sideways
  as little as it takes to keep the cursor's column in view, after a move, a refresh that moves its
  status, or a width that fits another number of columns. The width and height are read from the
  board's last layout; before the first one they are the screen's less the root frame's border
  and padding, and less its rows and the page's view tabs. A new width redraws only when it changes
  how many columns fit, and a new height when it changes how many whole cards fit; a new height
  also keeps every column's first card within it, so a taller board shows no blank rows, and
  scrolls the cursor's column to show its card.
- Only the columns and the cards on screen are drawn: from each column's first card shown, the
  whole cards that fit, `CARD_HEIGHT` lines each, counted from the column's height less its borders
  and header (`COLUMN_CHROME`), so no part card shows at a column's bottom. Each column scrolls on
  its own; a cursor
  move scrolls its column as little as it takes, and the wheel scrolls the column under it and
  leaves the cursor. A sideways wheel, or a click on a side mark, scrolls the columns. Each
  column's first card is stored clamped to its cards, so a column that shrinks and grows again
  stays where it was drawn, and every change to it is made from the latest stored value.
- The cursor is the selection: it sits on `cursorTicket()` of the board's tickets, so after a
  refresh it stays on its ticket in whatever column it now is, or follows `selectionAfter()`.
  Every move calls `onSelect`. It can also rest on an empty column, which tints its
  `No tickets` line and reports `null` to `useShownTicket`; that lasts while the column stays empty,
  its status is there and the selection stays what it was, and is dropped as soon as one of them
  changes.
- Keys are `BOARD_COMMANDS` (`src/tui/tickets/board-commands.ts`), layer `field:board` on the
  board's box, which takes focus: `board.up` and `board.down` (`up`, `down`), `board.page-up` and
  `board.page-down` (`pageup`, `pagedown`, by the cards that fit), `board.first` and `board.last`
  (`home`, `end`) move within the column; `board.left` and `board.right` (`left`, `right`) move to
  the next column, onto the card at the same height on screen, else its last card, else onto the
  empty column. The height is kept to the cards shown, so a cursor that the wheel took off screen
  lands on a card in view. Each returns `false` when there is nothing to do. They reach the board
  through `BOARDS`, a `Controls`. Help lists them under `Board`; the palette leaves them out; the
  footer shows the arrows as `↑↓←→ Move` and none of the others.
- Mouse: a click on a card selects it, and a click on the selected card under the cursor calls
  `onOpen`; a click on an empty column puts the cursor there.
- Tests: `tests/tui/tickets/board-view.test.tsx` reads each column's cards from the frame
  (`columnsOf()` in `helpers.tsx`, an id only on a card's title row), the cursor from its tint (`boardCursor()`, `parkedCell()`),
  and resizes as the app sees it, React first, then the layout (`resize()`); it holds the board's
  text at 80 and 120 columns;
  `board-speed.test.tsx` times the board's first frame on the 4,000-ticket fixture, each over a
  new copy of the tickets array so no cache is warm, within 100 ms and a cursor move, key to frame,
  within 16 ms, medians of 100 runs.

#### Table view

- `table-view.tsx`: every ticket as a row of the kit's `Table`, under one row with the filter field
  and the count (`12 of 40 tickets` while the filter hides some, else `40 tickets`). The columns are
  `#` (the id, right-aligned), Title, Status (its category's icon and the name, in the category's
  colour), Tags (comma-separated), Assignee and Updated (local time to the minute,
  `2026-11-23 14:05`). Title and Tags are flexible; the others are as wide as their content needs,
  the assignee at most 16 cells, and at least their header with the 2-cell sort mark.
- The sort and the filter are the app state's `ticketTable`: `{ sort, filter }`, the sort a column
  and a direction or `null` for rank order. `sortTicketTable(sort)` and `filterTicketTable(text)`
  set them. They last while the project stays open, through a view switch, another page and a
  refresh; loading another project starts them afresh. Neither is written to disk.
- `src/tui/state/ticket-table.ts` holds the pure parts: `tableRows(tickets, statuses, table)` (the
  sorted rows the filter matches, kept per tickets array), `tableSelection`, `sortTickets`,
  `filterTickets`, `sortByColumn`, `nextSort`, `reverseSort`, `shortLocalTime` and `tableCount`.
- Sort: status by the statuses' order, id by number, updated by time, title, tags and assignee
  ignoring case (`foldName`). A ticket with no tags or no assignee comes last either way round; ties
  keep rank order. A click on a column's header sorts by it, ascending, or descending for Updated;
  a click on the sorted column turns it round. The sorted column's header shows the sort mark; rank
  order shows none.
- Filter: each word of the text, ignoring case, must be part of the title, a tag or the assignee; a
  word never matches across two of them. When the rows change and the ticket the cursor was on is
  still a ticket but no longer a row, the selection moves to the first row shown
  (`tableSelection()`). The state applies it when `filterTicketTable()` runs, and while the table is
  the view on show, whenever it puts the project's tickets in, as on a refresh; a deleted ticket's
  successor stays `selectionAfter()`'s. With no row shown the view reports `null` and the selection
  stays.
- The cursor is `cursorTicket()` over the rows shown. The view owns which of its two parts has
  focus, the table first; a click on either gives it focus.
- Keys, `TICKET_TABLE_COMMANDS` in `src/tui/tickets/table-commands.ts`, reaching the view through
  `TICKET_TABLES`: in `field:ticket-table`, a focus-within layer on the table, below its row keys,
  `ticket-table.filter` (`/`) focuses the field, `ticket-table.clear-filter` (`escape`) clears the
  filter and passes the key on when it is empty, `ticket-table.next-sort` (`o`) sorts by the next
  column in turn, from rank order through the columns and back to rank order, and
  `ticket-table.reverse-sort` (`shift+o`) turns the sort round. In `field:ticket-filter`, a
  focus-within layer on the field: `ticket-filter.leave` (`escape`) gives focus back to the table
  and keeps the filter, and `ticket-filter.up` and `ticket-filter.down` (`up`, `down`) move the
  table's cursor. `enter` in the field gives focus back to the table too.
- Tests: `tests/tui/state/ticket-table.test.ts` runs the pure parts with no renderer;
  `tests/tui/tickets/table-view.test.tsx` the view, against the CLI where the order matters; and
  `table-speed.test.tsx` times the view on the 4,000-ticket fixture: the first frame within 100 ms, a
  cursor move within 16 ms and a filter keystroke within 30 ms, key to frame, medians of 100 runs,
  each keystroke to a filter that is not empty.

#### Status change and delete

- Commands, in `src/tui/tickets/ticket-actions.ts`: `tickets.change-status` (`s`) and
  `tickets.delete` (`delete`, and `backspace`, which the delete key of a Mac keyboard sends) in
  `page:tickets` act on `shownTicket()`; `ticket.change-status` and `ticket.delete` in
  `page:ticket`, the same keys, on `detailTicket()`. Each one's `available` check is false, and its
  run returns `false`, while there is no such ticket in the state. In the table's filter field the
  keys are typed, since the page layer is off there.
- The status picker is `choose()`: the statuses in order, each with its category's icon, the
  current one under the cursor and marked `(current)`. The app state's
  `changeTicketStatus(id, status)` looks at the ticket when its turn in the queue comes, so changes
  sent in a row each see the one before. It writes nothing for the status the ticket is in, even in
  a read-only state, and nothing for a ticket the state does not hold, since it has no etag to
  check. Another status is one service `updateTicket` with the etag the state holds, the returned
  record put in the state and the notice `ticket 7 is now in Done`. On `conflict` it reads the
  ticket again, keeps its status, shows an error notice and logs `tui.error`.
- The delete dialog is `confirm()` with a `Delete` button: `Delete ticket 7, Fix the login?`, then
  the tickets of the state that depend on it, `#id title`, each cut to the dialog's width, at most
  `DEPENDENTS_SHOWN` and then `and N more`. `deleteTicket(id)` is one service `deleteTicket`, then
  `listTickets`, since the service names the changed tickets by id only. The change closes every
  detail of the ticket, and of any ticket the read found gone, and its notice is the delete's own:
  `ticket 7 deleted; 2 tickets lost a dependency`, or `ticket 7 deleted`.
- Selection after either (`selectionAfterChange()` in `src/tui/state/ticket-selection.ts`, pure):
  the ticket acted on stays selected while the view on show lists it, so the board's cursor follows
  it to its new column. When it leaves that view's list, the selection goes to the next ticket of
  the list as the view showed it (`viewOrder()`: the board column by column, the table's rows, the
  backlog in rank order), else the previous one, else none. A ticket the view did not list, such
  as a backlog ticket deleted from its detail over the board, hands on in rank order. Both actions pass that selection to `write()` with the
  state change, so a view never draws the in-between one.
- Tests: `tests/tui/tickets/status-and-delete.test.tsx` from the three views and the detail, against
  the CLI and the database file's hash; `tests/tui/state/ticket-status-delete.test.ts` the actions
  without a renderer; `tests/tui/state/ticket-selection.test.ts` the rule.

### The ticket detail

- `src/tui/tickets/ticket-detail.tsx`, the page `ticket` (layer `page:ticket`), shows the ticket
  its screen's `ticketId` names, read from the app state on each change, so a refresh shows its new
  values. `openTicket(app, id)` selects the ticket and pushes its detail (`pushTicket()`): from the
  Tickets page and from a detail's dependency, so details stack and `escape` (`screen.back`) goes
  back through them, each at its scroll position and focus.
- Its parts, top to bottom: `#id title`, then the status in its category's colour with its icon,
  the tags, the assignee (`none` for either when empty), created and updated in local time
  (`localDateTime()` in `src/core/local-time.ts`, `2026-11-23 14:05`); the description in a
  `ScrollText` titled `Description`, `No description` when it has none; the `Depends on` list, a
  `List` of at most 6 rows before it scrolls, each with the id, the title and the status in its
  colour, or `#N unknown ticket` for an id the state does not hold. A detail whose ticket is gone
  is closed by the state (see "App state"); one whose dependency is gone stays.
- Focus: the description first; `ticket.next-part` (`tab`) moves between it and the dependency
  list; a click on either focuses it. When the dependencies are all gone, focus goes back to the
  description and stays there when one comes again. `ticket.open-dependency` (`return`) opens the
  dependency under the list's cursor while the list has focus. Each one's `available` check is
  false while it could not act (no dependencies; the list without focus, or its cursor on a ticket
  the state does not hold), and its run returns `false` then. Both reach the detail through
  `TICKET_DETAILS` (`detail-commands.ts`), a `Controls` tied to its box. `detailTicket(app)` gives
  the ticket of the detail on top, for commands that act on it.
- `ticket.edit` (`e`) opens the ticket form on the detail's ticket; see "The ticket form".
  `ticket.change-status` (`s`) and `ticket.delete` (`delete`, `backspace`) act on the detail's
  ticket; see "Status change and delete".
- Tests: `tests/tui/tickets/ticket-detail.test.tsx` through `mountTickets()`, with outside changes
  from `runElsewhere()`; `tests/tui/state/ticket-details.test.ts` covers the stack without a
  renderer; `tests/tui/widgets/scroll-text.test.tsx` the widget.

### The ticket form

- `src/tui/tickets/ticket-form.tsx`, the page `ticket-form` (layer `page:ticket-form`, which binds
  no key, so every letter types into the fields), is one form for a new ticket and for an edit.
  `openTicketForm(app, id?)` (`form-commands.ts`) pushes it: `tickets.new` with no ticket, and
  `tickets.edit` and the detail's `ticket.edit` on the ticket under the cursor or on show, which
  becomes the selection. Like the detail it carries only the ticket's id.
- It is the kit's `Form`: Title (`TextField`), Description (`TextArea`), Status (`Select` over the
  statuses in order), Tags (`TextField`, separated by commas), Assignee (`TextField`) and Depends on
  (a picker field; see "Dependency picker"), then the Save and Cancel buttons. A new ticket opens empty on the project's starting status. An edit opens
  on the ticket as the state held it then, read once: the record it saves against, whatever a
  refresh brings meanwhile.
- The pure parts are `src/tui/state/ticket-form.ts`: `ticketFields`, `parseTags` (each tag
  trimmed, the empty ones dropped, a repeat ignoring case dropped with the first spelling kept),
  `newTicketOf`, `ticketChangeOf` (only the fields that differ from the loaded record; tags compared
  as sets ignoring case; an empty description or assignee clears it; the dependencies as a whole
  set, sent as `dependsOn` when it differs, as the CLI's `--depends-on`), `refusedField`, which maps
  a refusal's rule to its field (`ticket-title`, `unknown-status`, `tag-name`, `assignee`; `cycle`,
  `self-dependency` and `unknown-dependency` to Depends on), and `refusalMessage`, the message shown,
  a cycle's path written `#1 → #2 → #1` (`cyclePath()`). `TicketFields.dependsOn` holds ids; the form
  holds them as one value, sorted and separated by commas (`idsText`, `idsOf`).
- Save: `enter` in a one-line field, `mod+s` (so `ctrl+s`) or the Save button. A blank title is
  checked with `checkTitle` before any service call and shows under the field. A create runs
  `saveNewTicket()`: the ticket goes at the end, becomes the selection, the form closes and the
  notice says `ticket N created`. An edit with no change closes and writes nothing; otherwise it runs
  `saveTicket()` with the changed fields and the loaded etag, then closes with `ticket N saved`. One
  save runs at a time.
- A refusal shows under its field and writes nothing; one no field shows is the notice. A submit
  whose title passes clears the earlier messages, so a refusal already answered does not come back
  whatever the save comes to. A
  `conflict` opens `ask()` titled `Ticket changed`, with Overwrite, Reload and Keep editing (focused
  first). Overwrite reads the ticket again and saves the form's values against its new etag; Reload
  reads it again and opens the form afresh on its values (a new `key`), the edits gone; Keep editing
  writes nothing. Any other failure, such as a ticket deleted elsewhere (on a save, or while the
  dialog is open and Overwrite or Reload reads it), is the notice, and the form stays with its
  values. After a Reload the form is unchanged, so `escape` closes it without asking.
- `escape` is the form's `form.cancel`, a `focus-within` layer that outranks `screen.back`: an
  unchanged form closes; a changed one asks `Discard the changes?` with `confirm()` (Discard, Keep
  editing), and Keep editing goes back with focus where it was. A cancel while a save runs does
  nothing.
- Tests: `tests/tui/tickets/ticket-form.test.tsx` through `mountTickets()`, against
  `hacopa ticket show --json` run in-process and outside changes from `runElsewhere()`;
  `tests/tui/state/ticket-form.test.ts` runs the pure parts and the actions without a renderer.

#### Dependency picker

- The form's Depends on field shows the picked tickets as `#id title`, separated by commas and cut
  to fit (`#N unknown ticket` for an id the state does not hold), or `none`. `enter`, `space` or a
  click on it opens the picker, unless a save is running or the form is not on top, read from the
  state when it runs, so a double click opens one picker.
- The picker (`src/tui/tickets/dependency-picker.tsx`): `pickDependencies(app, { editing, picked })`
  opens it with `askWith()`, a `dialog` screen over the form, and resolves to the picked ids, sorted,
  or undefined when cancelled. It is the kit's `Palette` over the state's tickets in rank order but
  the one being edited, titled `#N depends on (K picked)` (`Depends on` for a new ticket). A row is
  the mark (`checkboxOn`, `checkboxOff`), `#id`, the title and the status in its category's colour.
- The filter matches the id, then the title (`rankTickets()`, over `rankMatches`); a term written
  `#12` matches ids alone, so `#12 parser` is ticket 12 if its title holds `parser`. A query that is
  exactly an id, `12` or `#12`, puts that ticket first, ahead of ids that start with it.
- Keys: `up`, `down`, `pageup`, `pagedown` move the cursor while the field keeps focus; `tab`
  (`palette.toggle`) toggles the ticket under the cursor; `enter` confirms the picked set back to the
  field, whatever the cursor is on; `escape` cancels and leaves the field as it was. A picked id the
  picker does not list, as of a ticket deleted elsewhere, is not counted in the title and is dropped
  on confirm. A confirmed change is a change of the form, so `escape` on it
  asks.
- A ticket that would close a cycle is listed muted with the reason in place of the status:
  `depends on #1`, or `depends on #1 via #5 → #7` through others (`unavailableReason()`, from the
  cycle `checkDependencies` finds for that ticket). `tab` does not pick it; one picked already can be
  dropped. Which tickets those are does not depend on what is picked: they are the tickets that
  depend on the edited one (`dependentsOf()` in `src/core/dependencies.ts`), found once per tickets
  array when the picker draws (`blockedTickets()`); the reason is worked out only for the rows on
  screen. A new ticket has none.
- The pure parts are `src/tui/state/dependency-picker.ts`: `dependencyGraph` (kept per tickets
  array), `pickerTickets`, `blockedTickets`, `unavailableReason`, `cyclePath` and `rankTickets`.
- The service checks again on save: a `cycle`, `self-dependency` or `unknown-dependency` refusal
  shows under Depends on, the cycle's path included, and the form stays open with its values.
- Tests: `tests/tui/tickets/dependency-picker.test.tsx` through `mountTickets()`, against
  `hacopa ticket show --json` and outside changes from `runElsewhere()`;
  `tests/tui/state/dependency-picker.test.ts` the pure parts;
  `tests/tui/widgets/picker-field.test.tsx` the field widget; `tests/tui/shell/dialogs.test.tsx`
  covers `askWith()`; `dependency-picker-speed.test.tsx`
  times a filter keystroke on the 4,000-ticket fixture with 2,000 dependencies, key to frame, within
  30 ms, the median of 100 runs, each to a query that is not empty.

### The start page

- `src/tui/start/start-page.tsx`, the page `start` (layer `page:start`), is the only screen while no
  project is open after a lookup that found none. It reads `start` from the state: a `Form` with the
  name field, filled with the default name, and a `Create` button; then a `List` of the registered
  projects (titled `Projects`) and a `Link` button, or a line saying there are none.
- The page owns which part has focus: the form (first), the list, the button, or none, when the
  page's own box holds focus. `escape` in the form (`form.cancel`) moves to the list, or to none when
  there are no projects, so `q` and `ctrl+c` quit; in the name field they do not. `start.next-part`
  (`tab`) moves from the list to the button to the form; inside the form `tab` stays the form's. A
  click on a part focuses it.
- Enter in the field, `ctrl+s` or the button submits the form: `createProject()`, and a refusal shows
  under the field. `start.link` (`return` while the list has focus) and the `Link` button link the
  folder to the project under the cursor. One create or link runs at a time. Both commands reach the
  page through `START_PAGES` (`src/tui/start/commands.ts`), a `Controls` tied to the page's box.
- After either, the state opens the project and `showPage()` replaces the start page with its
  startup page.
- Once no field has focus, `app.settings` (`,`) pushes the settings page over the start page; its
  Project tab says no project is open, and `escape` goes back to the start page as it was.

### The settings screen

- `src/tui/settings/`: the page of the kind `settings` (layer `page:settings`, no header tab), which
  `app.settings` pushes over the page on show, so `escape` goes back to it. Two tabs, User and
  Project, each a `Form` of the fields `userFields()` and `projectFields()` in `fields.ts` give.
- User: theme, icons, your name, log level and the editing key family, whose label says it takes
  effect at the next start (`EditingKeysProvider` reads it once). Then the path of `settings.json`
  and a `Table` of every command with its id and keys from the registry (`bindingRows()`), as
  `keyBindings` takes them; a binding is changed by editing that file. `agentIntegration` is not
  shown.
- Project: the name, the startup page, the theme with "none" first, which clears the override, and
  the status new tickets start in; then the status list. With no project open the tab says so and
  has no fields.
- The status list (`status-list.tsx`): a `Table` of the statuses in order, each with its category's
  icon in its status colour and a `check` on the starting one. Its commands are a `focus-within`
  layer on the box around the table, `field:statuses`, below the table's row keys, and act on the
  status under the cursor. Add and rename open `askForm()`: a name, and for add a category of the
  three a new status can have; a refusal shows under the name and the dialog stays open, and a
  rename to the same name writes nothing. Move up and down swap a status with its neighbour, the
  cursor staying on it. When the status under the cursor goes, as after a refresh, the cursor
  moves to the row now in its place, as the table draws it. Remove asks with `confirm()` when no ticket of the open project is in the
  status, else with `choose()` among the other statuses, Backlog under the cursor; the notice then
  says how many tickets moved and where. The starting status is not removed: the notice says why,
  with no dialog. On Backlog, rename and remove do nothing and pass the key on; no command changes
  a category.
- Each field saves on its own through the app state: a select when an option is chosen, a text field
  on `enter` or when focus leaves it with a changed value, and before a click on a tab unmounts it.
  An empty "your name" clears it. A refused value stays in the field with the message under it, and
  nothing is written; the answer to a save is dropped when the field has changed since. The form's
  box is raised while it has focus, so an open select covers the bindings below it. There is no save button, and nothing about the screen is stored.
- Focus walks the page's parts in order, `tab` forward and `shift+tab` back, wrapping: the tab row,
  the form, then on the User tab the key bindings and on the Project tab the status list
  (`partsOf()`). The form hands focus on at its ends
  (`onPassFocus`) and is entered on its first or last field by direction; on the tab row and the
  table, `settings.next` (`tab`) and `settings.previous` (`shift+tab`) move it. `left` and `right`
  switch tabs on the tab row. `escape` goes back from anywhere, the form's included (`form.cancel`);
  a typed value not yet saved is dropped.
- Tests: `tests/tui/settings/settings-screen.test.tsx` and `status-editor.test.tsx`, through
  `mountApp()` with `followLook`; the status editor's tests check each write against
  `hacopa status list --json` run in-process on the same data folder.

### TUI tests

- A themed component mounts inside `withLook()` from `tests/tui/render.ts`, dark by default.
  `tests/tui/theme.test.tsx` walks a frame's cells: each background and each glyph's colour is a token
  of the theme.
- `tests/tui/render.ts`: `mountPerTest()` wraps `testRender()` with `exitOnCtrlC` and `autoFocus` off,
  as the app runs, and an
  in-memory clipboard (`memoryClipboard({ remote, failing })`: `createClipboard()` over a fake host
  and terminal, with the `AppClipboard` over them, what the host holds, how often it was read, a
  way to hold reads, and what the terminal was sent), and disposes every renderer after its test; `step()` runs a change in `act()`
  and draws a frame.
- `tests/tui/commands/harness.tsx`: `mountApp()` mounts the root frame with the keymap, the registry and
  the providers as `runTui()` wires them, with a `settings.json` of the test's own, host overrides
  (platform, command-key support), extra commands, a screen set, an app state of the test's own, a
  memory clipboard, the editing key family (mac unless given), `followLook` for a look that follows
  the app state as in the app (dark and fixed otherwise) and children; `ran` records quit and
  refresh, and `clipboard` is the clipboard the commands use. `tests/tui/editing/fields.tsx` mounts
  one focused field with a family; `settle()` lets a copy or paste finish.
- `tests/tui/shell/screens.tsx` holds test screens (a scrolled list with a cursor, a field, a page
  that fills the area, a dialog) and screen sets that draw `tickets` and `docs` with them, each with
  the app's `dialog`, `palette` and `help`. `tests/tui/shell/command-lists.tsx` mounts the app over a
  page whose list has focus and a page with commands of its own (`mountPages()`, or over
  `TREE_PAGES`, where a tree has focus), and the settings with focus on the status list
  (`mountStatusList()`) or the Theme select (`mountThemeSelect()`). It reads a bordered box's rows
  (`boxRows()`) and the keys of each command the palette or help on top lists (`listedKeys()`), and
  gives a `RunContext` for a test that runs a handler (`runContext()`). `palette-speed.test.tsx` times a filter keystroke with 500
  listed commands, key to frame, within 16 ms, the median of 100 runs, each to a query that is not
  empty.
  `footerOf()` reads the footer line from a frame. `tests/tui/tickets/tickets-footer.test.tsx` holds
  the Tickets page's footer in each view at 80 and 120 columns. A test that presses `esc` passes a `ManualClock`
  and advances it 20 ms.
- `tests/tui/pty.ts`: `runPty()` runs a program under a pty, records every byte with its time, and
  can answer the terminal queries as a Kitty-protocol terminal does; without the replies OpenTUI never
  pushes the Kitty protocol. It passes exactly the `env` it is given. An action runs once the output
  holds every text in its `after`; `session.outputLength()` marks where it ran, and `untilQuiet()` waits for the output to settle. `cellsWritten()`
  follows cursor moves and printed characters to tell which cells a stretch of output writes.
- `tests/tui/pty.test.ts` runs `src/main.ts` under a pty in `bun test`, each run with its own
  `HACOPA_HOME` inside the test run's, in a folder registered there to the project `demo` unless the
  test gives another. It waits for the word `hacopa` as the first frame: the first
  frame can arrive as changes to a blank one, so text with spaces is not one run of bytes. In a
  Kitty-protocol terminal it also waits for the protocol push (`\e[>5u`) before it sends a key or a
  signal.
