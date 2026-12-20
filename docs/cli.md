# CLI and logging

CLI invariants, addressing rules, diagnostic logging, and startup budgets. See
[`architecture.md`](./architecture.md) for the full CLI request lifecycle and entrypoint routing.

## Logging

- `src/log/logger.ts` is the diagnostic logger with zero external libraries. Entry points construct it
  with `logFolder()`, front end (`cli` or `tui`), level, and optional `mirror` callback.
- One file per UTC day (`YYYY-MM-DD.jsonl`, mode `0600` in a `0700` folder), written via synchronous
  append. Every line starts with `time`, `level`, `pid`, `front`, `project` (`ProjectId | null`), and
  `event`.
- **Privacy contract**: structured `FieldValue` permits only `number`, `boolean`, `null`, `ErrorCode`,
  `CommandName` (`commandName()`), `ProjectId`, or `SignalName` — plain strings do not type-check,
  preventing user content or argument values from leaking into fields. Free text enters only through
  `logError()` and `logConsole()`. `logError()` records `redactedStack()` / `errorTrace()` (error name
  and stack frames, never `.message`) plus `code` and numeric details (`numberDetails()`) for a
  `HacopaError`.
- Logging never throws; unwritable lines are dropped.
- **Rotation and pruning**: when a write pushes today's file to 25 MiB, it renames to
  `YYYY-MM-DD.1.jsonl` (overwriting any previous `.1` file) and prunes, capping a day at 50 MiB.
  `prune()` keeps 14 days (including today) and deletes oldest non-today files while over 50 MiB; it
  runs only if this process created today's file, called after stdout/stderr flush.
- Level comes solely from `HACOPA_LOG_LEVEL` (`error`, `warn`, `info`, `debug`; default `info`; no
  setting holds it). Invalid values fail with `validation` (`rule: "log-level"`) in both CLI and TUI.
  In the CLI, `--debug` forces `debug` and mirrors lines to stderr (`logLevel()` in
  `src/cli/logging.ts`).
  `--version` and help skip reading settings and `HACOPA_LOG_LEVEL`.
- Every CLI call ends with `cli.call`; an `unexpected` failure logs `cli.unexpected` with its trace
  and points the user to today's log file. `hacopa logs` passes output through `core/sanitize`.

## Command specs and runner contract

- Commands live in `COMMANDS` (`src/cli/commands/index.ts`) as `CommandSpec` entries, a file per
  command group; help and the site's CLI reference (`help --json`) are generated from them.
  `BUILT_IN_COMMANDS` (`help`/`h`, `version` in `src/cli/registry.ts`) are rewritten by `parseLine`
  and cannot be shadowed. `hidden: true` omits a command from help listings, the site reference, and
  the skill test (which runs every non-hidden command).
- Every file in `src/cli/commands/` loads on every call, so none imports a module of
  `src/cli/handlers/` statically: `check`, `needsProject` and `run` load it with `import()`.
- `spec.check` runs after generic argument/flag parsing and before `needsProject`, project lookup, and
  stdin (`-` is still literal in `check`), so syntax errors report `usage` without opening a project.
- A handler never spells its own command: a usage error takes the `commandPath` of its call, which the
  runner fills in from the spec.
- `needsProject` (`true` or predicate) causes the runner to resolve and open the `ProjectHandle`,
  attach `project.id` to the logger, and close the handle in `finally`. Missing project → `no-project`.
- Global flags (`--project`, `--json`, `--debug`, `--help`/`-h`, `--version`) work anywhere before
  `--` and cannot be reused by commands; `-h` is the only single-letter flag. At most one `body` flag
  or argument per call may pass `-` to read stdin. Only the final argument may be `rest`
  (`ArgSpec.rest`, never `body`).
- Handlers never write to stdout or stderr; they return `{ value, text? }` (JSON escapes all control
  characters; text passes through `core/sanitize`) or throw `HacopaError` (`{"error":…}` with `--json`
  or `hacopa: <message>` on stderr; non-`HacopaError` becomes `unexpected`).
- `hacopa init` holds `registry.lock` from its first check through writing the registry entry last, so
  a crash leaves no openable orphan project.
- Tests invoke `runCli` in-process with an injected `CliIo` via `run()` (`tests/cli/harness.ts`) and
  isolated workspaces (`tests/workspace.ts`), using semantic assertions and `code`/`details` error
  checks rather than brittle snapshots or English message matching. Parser syntax errors, `no-project`,
  and `schema-version` are tested centrally in `tests/cli/args.test.ts` and `tests/cli/run.test.ts`;
  `tests/cli/project-calls.ts` covers shared command errors.

## Addressing and error classification

- Mutating or deleting commands (`ticket`, `milestone`, `plan`, `page`, `page-folder`) take numeric
  ids; non-id values fail in `spec.check` with `usage` (`details.argument: "id"`).
- Read/open commands (`show`, `open`, `export`, `plan trace`, `page check`) take `<ref>`, resolved via
  `openTarget()` / `resolveOpenTarget()` (`src/core/open-target.ts`) and `refId()` (`src/cli/refs.ts`):
  digits mean an id, anything else means a title (ticket) or path (page). To force a name lookup for
  an all-digit name, keep double quotes inside the argument (e.g. `'"2026"'`); quotes around non-id
  strings remain part of the name. Duplicate ticket titles throw `validation` (`rule: "ambiguous-title"`,
  `details.ids`).
- Flags naming a milestone, folder, status, or page always take names/paths (`pageIdAt()`), never ids
  (so numeric names like years remain unambiguous); flags naming tickets (`--depends-on`, `--before`,
  etc.) take ids.
- Path lookups (`refCandidates`, `pageIdAt`) and `page check` link resolution include archived pages,
  so reading an archived page or linking to one works even though list/search commands omit archived
  rows by default.
- Malformed arguments are `usage` (never echoing input). A missing addressed entity is `not-found`; a
  missing status/milestone/folder flag, unknown dependency, or invalid move target is `validation`.
  Syntactically invalid lookup names fail as `not-found` — name rules apply only when creating/renaming
  (in `spec.check`). Error messages never echo user content.

## Open, plan, search, and skill boundaries

- **Open commands**: `OPEN_COMMANDS` (`ticket`, `page`, `plan`, `milestone open` in
  `src/cli/tui-line.ts`) launch the TUI on a TTY; without a TTY, the CLI validates the target and
  prints `{ kind, id, name }`. New open commands must be added to `OPEN_COMMANDS`, `COMMANDS`, and
  `OpenKind`.
- **Plan commands**: `src/cli/handlers/plans.ts` delegates layout and tracing to `src/core/plan/`
  over `getPlan` (no OpenTUI). On `plan trace`, the plan is loaded first; an id absent from the
  laid-out plan throws `validation` with `details.rule: "not-in-plan"`, unless no ticket has that id
  (`not-found`).
- **Search**: `search` is the sole importer of `src/cli/handlers/search.ts` →
  `src/service/search.ts` → `src/core/search.ts`, streaming via `visitSearchRows` and numbering lines
  with `bodyLines()` (matching `--lines`).
- **Skill commands**: `skill show [topic]` embeds `src/core/skill/*.md` via text imports confined to
  `src/cli/handlers/skill.ts` and opportunistically updates already-installed stubs via
  `refreshAgentSkills()` (failures are logged and non-fatal; manually removed stubs are not
  recreated). Targets live in `AGENT_TARGETS` (`src/core/agent-skill.ts`; adding an agent also adds
  a row to `site/src/content/docs/getting-started/working-with-agents.md`). `setAgentSkills()`
  (`src/service/agent-skills.ts`) refuses symlinks (`skill-folder`) and writes only into missing,
  empty, or `STUB_MARK`-tagged `SKILL.md` directories, removing empty directories on uninstall; a
  mid-run refusal saves what succeeded, while a refusal with zero changes leaves `agentSkills`
  untouched so an unset setting still prompts in the TUI. `settings set agentSkills` is refused
  (`rule: "agent-skills"`). `init` text hints `hacopa skill install` until `agentSkills` is set.

## CLI startup budget and dynamic-import closures

- `scripts/bench-cli.ts` times fresh processes on a 4,000-ticket / 20-milestone / 10 KB-page fixture
  (retried once on miss; budgets change only with maintainer agreement):
  - `hacopa --version`: within **15 ms** of an empty script's median.
  - `hacopa ticket list --json`: within **25 ms** of bare SQL listing.
  - `hacopa page check --json`: within **20 ms** of bare SQL + `core` check and within **10 ms** of
    `hacopa page show --json`.
  - `--binary <path>` enforces the same budgets against baselines compiled with `BUILD_FLAGS`
    (`scripts/build-release.ts`).
- Dynamic `import()` in the specs keeps unused modules off the startup path.
  `tests/cli/import-closure.test.ts` enforces:
  - `--version` loads no module of `src/cli/handlers/`, and a command only its own.
  - The parser in `src/core/markdown/` loads only for `page check`, `page export`, `ticket export`,
    `page-comment create`, and `page update` on pages that have threads.
  - `src/core/markdown/diagram/` past `fences.ts` loads only for `page check` when `mermaidFences()`
    finds a mermaid fence (`checkDiagram` is dynamically imported; otherwise `null` is passed to
    `checkPage()`).
  - `src/core/drawing/text.ts` loads only with the diagram parsers and for plan commands;
    `src/core/drawing/picture.ts` never loads in the CLI.
  - `src/core/markdown/syntax/` never loads in the CLI.
  - `src/cli/handlers/search.ts` loads only for `search`; no plan command loads OpenTUI.
