# CLI and logging

Sections refer to each other by name; they may be in a sibling file of `docs/`.

## Logging

- `src/log/logger.ts` is the diagnostic logger, at most 150 lines with no library. The entry point
  creates it with the log folder (`logFolder()`), the front end, the level and an optional mirror
  that receives each line too.
- One file per UTC day, `YYYY-MM-DD.jsonl`, mode `0600`, in a folder of mode `0700`. Each line is one
  JSON object written with one synchronous append: `time`, `level`, `pid`, `front`, `project` (an id,
  or `null`), `event`, then the event's fields.
- A field holds a number, a boolean, `null`, an `ErrorCode`, a `CommandName` (from `commandName()`),
  a `ProjectId` or a `SignalName`. A plain string does not type-check, so content and argument values
  cannot reach the log through a field. Free text enters only through `logError()` (an error's
  stack) and `logConsole()` (captured `console.*` output). `logError()` writes an error's name and
  stack frames (`redactedStack()`), never its message, which can hold a name, a path or an argument
  value, followed by its `cause`'s the same way (`errorTrace()`); a `HacopaError` adds its `code`
  and the numbers among its details (`numberDetails()`), such as the step a failed migration
  stopped at.
- A line that cannot be written is dropped; no log call throws.
- A write that takes the day's file to 25 MiB renames it `YYYY-MM-DD.1.jsonl`, replacing the one
  moved aside before, and prunes the folder; the next line starts a new file. So a day keeps at most
  50 MiB, its newest lines.
- `prune()` keeps the last 14 days, today included, then deletes the oldest days while the folder is
  over 50 MiB, never today's files. It does work only if this process created a day's file. The
  caller runs it after its output is written.
- The level comes from the environment variable `HACOPA_LOG_LEVEL` (`error`, `warn`, `info` or
  `debug`; info when unset or empty), in the CLI and the TUI; no setting holds it. Any other value is
  a `validation` error with the rule `log-level`: it fails a CLI command, and the TUI does not start.
- In the CLI, `runCli` creates one logger per call with the front end `cli`. `logLevel()` in
  `src/cli/run.ts` is the one place the level is chosen: `HACOPA_LOG_LEVEL`, or debug with
  `--debug`, which also mirrors each line to stderr. The variable and the settings file are checked
  only for a call that runs a command, so `--version` and help skip them.
- Every call ends with one info line `cli.call`. An `unexpected` failure writes `cli.unexpected` with
  the stack, and the error points to today's file.
- `hacopa logs [--level <level>] [--project <name>]` prints the kept lines through `core/sanitize`.

## CLI

- `src/main.ts` hands the command line to `runProcess` in `src/cli/run.ts`. `runCli` runs one call
  against an injected `CliIo` (stdout, stderr, stdin, working directory, environment, flush), and
  every call starts and ends there. It writes the call's log line, flushes the output, then prunes
  the log.
- `cli` reaches the data folder and the registry only through `service`.
- A command is a `CommandSpec` in `COMMANDS` in `src/cli/commands.ts`: its path (`ticket create`), a
  summary, its arguments, its flags and a `run` handler. Help is generated from the specs. Add your
  own entries and change no one else's.
- `run` loads its module with `import()`, so a call loads only the command it runs and
  `hacopa --version` stays cheap.
- A command that works on a project sets `needsProject: true` in its spec, or a function of the
  call's arguments and flags when only some calls need one. The runner calls it after the spec's
  `check` and before the project opens, so it may throw a usage or validation error. The runner then
  resolves the project before stdin is read, sets it on the call's logger (`setProject`), opens it,
  and closes it after the handler returns or throws. The handler gets the `ProjectHandle` from
  `call.resolvedProject()` and calls service functions with it; only service touches the store. No
  project fails the call with `no-project`.
- A spec's optional `check` gets the call's arguments and flags after the generic argument and flag
  checks and before `needsProject`, project lookup and stdin, so a malformed argument is `usage` even
  where no project opens. A body flag still holds `-` there.
- Project lookup, in `resolveProject` in `src/service/projects.ts`: `--project <name>` (ignoring
  case), then the working directory with symlinks resolved, matched exactly against the registered
  folders, then the main checkout when the working directory is the root of a linked git worktree. A
  subfolder finds nothing. `src/store/worktree.ts` reads the worktree's `.git` file and `commondir`
  and starts no `git` process.
- `hacopa init` holds the registry lock from its first check to the registry write, and writes the
  registry entry last: a project folder that the registry does not name is a leftover of a crash,
  and nothing opens it.
- Flags are `boolean`, `string` or `strings` (repeatable). A string flag takes the next token
  whatever it starts with, and `--` ends the flags. A flag or an argument marked `body` reads all
  of stdin when given `-`; one body per call. The global flags `--project`, `--json`, `--debug`,
  `--help` and `--version` stand anywhere on the line, and a command's flags cannot reuse their
  names. Only a global flag has a one-letter form: `-h` for `--help`.
- `help [<command>...]` and `version` are not `COMMANDS` entries: `parseLine` reads a leading
  `help` (or its alias `h`) as `--help` over the words after it and a leading `version` as
  `--version`, so they print the same and skip the same checks. They live in `BUILT_IN_COMMANDS` in
  `src/cli/registry.ts`, which help lists first, and no registered command may start with a
  built-in's name or alias.
- A command with `hidden: true` runs and answers `help <command>`, but help's lists leave it out,
  so the site's CLI reference, built from `help --json`, does too. The skill test runs every other
  command in an example and refuses a hidden one.
- A handler never writes to stdout or stderr. It returns `{ value, text? }`. With `--json` the runner
  prints `value` as one JSON document, with every control character escaped. Otherwise it prints
  `text` (or the value as indented JSON) through `core/sanitize`.
- A handler fails by throwing a `HacopaError`. stdout stays empty and stderr gets
  `{"error":{"code","message","details"}}` with `--json`, or one `hacopa: <message>` line. Any other
  error becomes `unexpected` and its message is not printed; its stack goes to the log. The exit code
  comes from `exitCodeOf`.
- A malformed argument (an `<id>` that is not a positive whole number, for one) is `usage`, and the
  message does not echo it. A status, tag, milestone, plan, page or folder that a command addresses and
  that does not exist is `not-found`; a status, milestone or folder named by a flag, and an unknown
  dependency or move target, is `validation`. A page name or folder path no page or folder could
  have is one that does not exist, not a rule broken; only a new name is checked against the name
  rules, in the spec's `check`, so a bad one fails before the project opens or stdin is read.
- `page list`, `page-folder list`, `page check` over every page, `page-comment list` and `search` leave
  archived pages, folders and their threads out unless `--include-archived`. A lookup by path
  (`refCandidates`, `pageIdAt`) and the pages `page check` resolves links against include the
  archived ones, so a read of one archived page works and a link to one is not broken.
- `--lines` on `page show` and `ticket show` numbers the body's lines with `bodyLines()` in
  `src/core/body-lines.ts`, which search uses too, so a line a search reports is the line `--lines`
  shows. A malformed range is `usage` in the spec's `check`; a range past the end is clamped, and a
  start past the end is `validation`, rule `line-range`, once the item is read.
- `--inbox` on `page-comment create`, `page-comment reply` and `ticket comment add` flags the comment in the
  same write, and the result keeps its shape. The CLI only lists items (`inbox list`): marking one
  read or unread is the user's, in the TUI, so no command does it.
- Each command has concise JSON and human-readable output checks in its test file, using semantic
  assertions rather than repeated full-record snapshots or raw JSON key-order snapshots. Each
  command's error table covers its command-specific error paths (`tests/cli/project-calls.ts` holds
  what they share), asserting `code` and `details` rather than exact English error prose; generic
  parser syntax errors, `no-project` and `schema-version` are tested centrally in
  `tests/cli/args.test.ts` and `tests/cli/run.test.ts`.
- Tests run calls in-process with `run()` from `tests/cli/harness.ts`, which registers test-only
  commands, and takes `home` to run against a data folder of the test's own and `cwd` for the
  working directory. A test-only command never takes a shipped command's name.
  `tests/workspace.ts` makes data folders, work folders and git repositories with a linked worktree.

## Plan commands

- `src/cli/plans.ts` only parses flags and formats output. Membership, the layout, the trace and the
  text grid come from `src/core/plan/` over what `getPlan` returns, so `plan trace` and the TUI's
  picture agree, and no plan command loads OpenTUI (`tests/cli/import-closure.test.ts`).
- `--lanes` outside `LANE_CHOICES` is `usage` in the spec's `check`. `--filter` goes to the store as
  written, which parses it, so a filter that does not parse is `validation` with the rule
  `plan-filter`, not `usage`. A flag left out is left out of the `PlanChange`; `--filter ""` clears
  the filter.
- `plan update` with no change flag is `usage`; `--if-match` alone is not a change.
- `plan trace` lays the plan out and traces it. An id the layout does not draw is `not-in-plan`,
  unless no ticket has that id: then it is `not-found`, as `ticket show` reports it. The plan is
  read first, so a missing plan is reported before a missing ticket.

## Search

- `search` is the only importer of `src/cli/search.ts`, which reaches `src/service/search.ts` and
  `src/core/search.ts`; no other command loads them (`tests/cli/import-closure.test.ts`). Its
  `check` imports the same module, so a malformed call fails before the project opens.
- The query is a `rest` argument (`ArgSpec.rest`): the words after the command path, flags taken
  out, joined with one space; after `--` a word may start with a dash. Only the last argument may
  be `rest`, and not a body.
- In `check`: `--per-item` and `--limit` take a whole number from 1, `--offset` from 0, `--in` one
  of its kinds; `--folder` with `--status`, `--in tickets` with `--folder` and `--in pages` with
  `--status` are `usage` with `details.flags` naming both. A blank query is `validation`, rule
  `search-query`, from the service; an unknown folder or status fails in the store, as `page list`
  and `ticket list` do.
- Rows reach the matcher one at a time through `visitSearchRows` (see "Search rows" in
  `docs/storage.md`); lines are numbered by `bodyLines()`, as `--lines` numbers them.

## Addressing

- A command that changes or deletes a ticket, milestone, plan, page or folder takes its id; the
  spec's `check` refuses anything else as `usage` with `details.argument: "id"`, so a name fails
  before the project opens. The store and the services address milestones and plans by id too.
- A read (`show`, `open`, `export`, `plan trace`, `page check`) takes a `<ref>`: `openTarget()` and
  `resolveOpenTarget()` in `src/core/open-target.ts` read it, through `refId()` in
  `src/cli/refs.ts`. Digits are an id; anything else is a name, which for a ticket is its title and
  for a page its path. The shell drops the quotes a name is written in, so they cannot tell an id
  from a name; `"…"` kept inside the argument forces a name.
- A flag or argument that names a milestone, folder, status or page (`--milestone`, `--folder`,
  `status move --before`, a comment's page) takes its name, never an id: a milestone named after a
  year would read as one. A flag that names a ticket (`--depends-on`, `--add-dep`, `ticket move
  --before`) takes its id. A page is named by its path there too (`pageIdAt()` in
  `src/cli/refs.ts`). Statuses and tags have only names.
- An error message names ids and the things hacopa defines, never content: the refusal of a title
  or a quote never repeats it.

## Open commands

- `ticket open`, `page open`, `plan open` and `milestone open` run in the TUI when stdout is a
  terminal (see "Start-up and exit" in `docs/tui.md`). Without one, the CLI runs them: they check
  the target exists and print `{kind, id, name}`, so an agent can test a line before handing it to
  the user. Both paths take the same line and resolve it with the same functions (see
  "Addressing"), so a new open command goes in `OPEN_COMMANDS` in `src/cli/tui-line.ts`, in
  `COMMANDS` and in `OpenKind`.

## Skill commands

- `skill show [topic]` prints a file of `src/core/skill/` as it is, embedded with a text import in
  `src/cli/skill.ts`, so no other command loads them. It also rewrites each installed stub that
  differs from this build's `SKILL.md` (`refreshAgentSkills()`), which is how a release that changes
  the stub reaches the agents: they run it every session that uses hacopa. A failed rewrite is
  logged and fails nothing. A stub removed by hand is not written again.
- The places come from `AGENT_TARGETS` in `src/core/agent-skill.ts`, each agent's documented user
  folder. A new agent is an entry there, a row of the site's table in
  `getting-started/working-with-agents.md`, and nothing else.
- `skill install` and `skill remove` go through `setAgentSkills()` in
  `src/service/agent-skills.ts`, as the TUI does: it writes or removes the stubs, then stores the
  ids in the user setting `agentSkills`. A folder that refuses (`skill-folder`), or one that cannot
  be read, stops it, and the setting then names what was done; a refusal that changed nothing leaves
  the setting as it was, so an unset one still makes the TUI ask. A place already installed is
  written again only when the call names it, so a stub removed by hand stays removed. hacopa writes
  into a folder only when it is missing, empty, or holds a plain-file `SKILL.md` with `STUB_MARK`,
  and removes only such a `SKILL.md`, then the folder if it is empty; a link is never followed.
- `settings set agentSkills` is refused (rule `agent-skills`), reset included, since the files would
  no longer match the setting.
- `init`'s text ends with a line pointing at `hacopa skill install` until `agentSkills` is set; its
  JSON is unchanged.

## CLI startup budget

- `scripts/bench-cli.ts` times fresh `bun` processes on a 4,000-ticket fixture, its tickets spread
  over 20 milestones, holding a 10 KB bench page: an empty script, a bare script that prints the
  tickets from plain SQL, a bare script that checks the page from plain SQL with `core`,
  `hacopa --version`, `hacopa ticket list --json`, `hacopa page show --json` and
  `hacopa page check --json`. `--version` must stay within 15 ms of the empty script's median,
  `ticket list --json` within 20 ms of the bare list, `page check --json` within 20 ms of the bare
  check and within 10 ms of `page show --json`. A missed budget is measured again; the bench fails
  only when both runs miss.
- `--binary <path>` holds a built binary to the same budgets. Its baselines are compiled with the
  release's flags (`BUILD_FLAGS` in `scripts/build-release.ts`), so both sides pay the same runtime
  start-up; a compiled script starts faster than `bun` running its source.
- When it fails, something entered the CLI's import graph: remove it, or load it with `import()`
  where it is used. The budgets change only with the maintainers' agreement.
- The markdown parser, `src/core/markdown/`, stays out of that graph: only `page check`, `page
  export`, `ticket export`, `page-comment create` (and `page update` on a page that already has threads)
  load it, with `import()`. `tests/cli/import-closure.test.ts` records the modules each call loads:
  those commands load the parser, while one call per handler module and every other command of
  `src/cli/pages.ts` and `src/cli/comments.ts` load none. A new `import()` of the parser in another
  handler module puts that module's commands in the test.
- The diagram parsers, `src/core/diagram/` past `fences.ts`, stay out of `page check`'s graph
  unless a page it checks has a mermaid fence, as `mermaidFences()` finds them on the parsed page:
  then `page check` loads `checkDiagram` with `import()` and passes it to `checkPage()`, and
  otherwise passes `null`. The import-closure test lists the modules each case loads; no other
  command loads any of `src/core/diagram/`.
