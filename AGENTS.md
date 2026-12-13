# hacopa

A terminal project tracker: a CLI for people and agents, and a TUI. The maintainers track its work
in hacopa itself; the hacopa skill (`src/core/skill/`) says how an agent uses the CLI. The CLI
(`--json`, bodies on stdin, stable error codes) is the agents' interface; there is no MCP server.

`AGENTS.md` holds only what an agent would break without being told: the stack, the commands, the
layer rules and the hard invariants. How a feature looks and behaves is the code's and its tests'
job: do not write prose for what a test pins or what the code says (a screen's layout, colours or
keys, a widget's options, a function's steps). The files of `docs/` below hold only rules, gotchas
and mechanics that neither shows; add to one only when a mistake would be easy and costly.

## Stack

- Bun 1.4.4, run straight from the TypeScript source.
- TypeScript in strict mode, type-checked with `tsc`.
- OpenTUI 0.9.9 (`@opentui/core`, `@opentui/react`, `@opentui/keymap`) with React for the TUI.
- SQLite through `bun:sqlite`.
- Biome for lint and format. `bun test` for tests.

## Commands

| Command | What it does |
| --- | --- |
| `bun install --frozen-lockfile` | install exactly what `bun.lock` lists |
| `bun run check` | the pin check, lint, the type check, the tests, the speed budgets, then the CLI startup bench; must pass before every merge |
| `bun run check-pins` | `scripts/check-pins.ts`, for the root and for `site/`: exact versions, no trusted dependencies, Bun 1.4.4, no `ws` or `react-devtools-core` |
| `bun run lint` | `biome check .`; `bunx biome check --write .` applies the fixes |
| `bun run typecheck` | `tsc --noEmit` |
| `bun run test` | `bun test` over `tests/` on 6 workers |
| `bun run bench` | `scripts/bench.ts [part of a path]`: the speed budgets in `bench/`, each file alone in its own `bun test`, one after another; a file that fails runs once more and fails only if it fails again |
| `bun run bench-cli` | `scripts/bench-cli.ts [rounds] [--binary <path>]`: the CLI startup budget, in `docs/cli.md`; with `--binary`, of a built binary against baselines compiled the same way |
| `bun scripts/build-release.ts <out-folder>` | builds the release files into an empty folder: the macOS and Linux (glibc) binaries for arm64 and x64, the macOS ones signed ad hoc, each packed with the LICENSE as `hacopa-<os>-<arch>.tar.gz`, and `SHA256SUMS` for the four archives; installs the four targets' OpenTUI packages into `node_modules` first; fails unless a binary bundles React's production build and, on its own platform, prints the `package.json` version; no musl or Windows build; macOS only; outside `bun run check` |
| `bun scripts/render-formula.ts <version> <SHA256SUMS> [--base-url <url>]` | prints `Formula/hacopa.rb` for the tap `nazariitaran/homebrew-tap`: per-CPU archive URLs of the release's tag for macOS and Linux with their SHA-256 from `SHA256SUMS`, macOS 13 or later on macOS only, the caveats and a `brew test`; `--base-url` replaces the release's download folder, as a local `file://` tap needs; refuses a `SHA256SUMS` missing any of the four archives |
| `bun scripts/smoke-binary.ts <binary>` | proves a built binary works, in a temporary data folder and working folder; compiled with `bun build --compile`, it runs where Bun is absent, holding the `package.json` version it was built with: `--version` against that version, the CLI from `init` through tickets, pages, `page check`, `syntax`, `project list` and `logs`, no `.env` or `bunfig.toml` preload read from the working folder, a copy of each `tests/fixtures/databases/` file opened at this build's schema version and a newer one refused with `schema-version`, OpenTUI's library unpacked into a fresh `TMPDIR`, and the TUI drawing a ticket and quitting on ctrl+c under a pty; exits 1 naming the first step that fails; outside `bun run check` |
| `cd site && bun install --frozen-lockfile && bun --bun run build` | builds the docs site into `site/dist`: generates its colours and the CLI reference from this checkout, runs Astro, then fails on a link to a page, file or anchor the site lacks; `bun --bun run dev` serves it with reload; outside `bun run check` |
| `bun link` | puts `hacopa` in `~/.bun/bin`, running from this checkout; that folder has to be on `PATH` |
| `bun src/main.ts` | runs hacopa from this checkout; with no command, or only `--project <name>`, in a terminal, it opens the TUI |
| `bun scripts/fuzz-markdown.ts [rounds]` | the full differential fuzz of the markdown parser against commonmark.js and micromark, `rounds` CommonMark pages per seed (100,000 by default); exits 1 on a difference the deviation list does not explain; outside `bun run check` |
| `bun scripts/gen-entities.ts` | writes `src/core/markdown/entities.ts` from the HTML5 entity list commonmark.js depends on; a test checks the file is current |
| `bun scripts/dev-reload.ts dump <file> [--project <name>]` | writes a project's settings, statuses, tags, milestones, tickets, order, dependencies, plans, folders, pages, comments and inbox items to a JSON file of mode `0600` |
| `bun scripts/dev-reload.ts load <file> [--name <name>]` | creates the project from a dump of this build's format with the same ids, ranks, etags and times, in the data folder `HACOPA_HOME` names; registers no folder; refuses a name or project id the data folder has, and a dump that breaks the status, milestone, id, rank, etag, dependency, plan, folder, page, comment or inbox item rules |
| `bun scripts/bench-tui-start.ts [runs] [docs-code]` | time to the TUI's first frame under a pty, in a folder that opens a project, against the one-line OpenTUI app; with `docs-code` the project starts on the Docs page, whose first page holds a TypeScript block, and the time to that block is shown too; outside `bun run check` |
| `bun scripts/bench-search.ts <dump> [runs]` | the median time and peak resident memory of fresh `hacopa search --json` processes for a rare word, a common word and two words, at 1x, 10x and 100x a project dumped with `dev-reload.ts dump`, beside a bare SQL and JavaScript scan of the same database; builds the copies in a temporary data folder and has no budget; outside `bun run check` |
| `bun scripts/site-shots.tsx [shot...]` | retakes the screenshots of the site's Pages and blocks section into `assets/site/`, all or those named, from a sample project in a temporary data folder; needs macOS, Google Chrome and FiraCode Nerd Font Mono; outside `bun run check` |
| `bun scripts/readme-shots.tsx` | retakes the README's and the site's screens of the app into `assets/readme/`, from a sample project in a temporary data folder; needs what `site-shots.tsx` needs and `jq`; outside `bun run check` |
| `bun scripts/screen-stack-demo.tsx` | the shell frame over demo screens, in a temporary data folder: `p` pushes a page, `o` an overlay, `escape` closes the top one, `q` quits |
| `bun scripts/try-fields.tsx [mac\|pc]` | a screen for trying the editing keys and the clipboard by hand; uses the real system clipboard |
| `bun scripts/widget-gallery.tsx [theme] [nerd-font\|unicode]` | the widget kit with sample data in a theme, for checking by hand: `tab` moves focus, a click focuses a widget, `p` shows the markdown reader's pages in turn and back, `q` or `ctrl+c` quits; inside the form and the dialog `tab` moves between their parts and `escape` leaves them; it reads and writes no file, and the form's text fields copy and paste through the system clipboard |

While working, run only the affected test files (`bun test <files>`). Run `bun run check` once,
before handing the work over.

## Dependencies

- Every version in `package.json` is exact, and `bun.lock` is committed.
- `trustedDependencies` stays empty, so no dependency runs an install script.
- `devDependencies` serve tests and scripts only, such as the reference markdown parsers; no file in
  `src/` imports one. The architecture test checks it.
- `bunfig.toml` turns off peer installs: `@opentui/react` lists `ws` and `react-devtools-core` as
  peers for React DevTools, which opens a WebSocket. A peer that hacopa needs is added to
  `package.json` by name.

## Layers

| Folder | Holds | May import |
| --- | --- | --- |
| `src/core` | pure domain: ids, statuses, tickets, dependencies, rank, validation, escape stripping, errors, themes as data, match ranking, the markdown parser | nothing outside `core`; no file, database, network or OpenTUI module |
| `src/log` | the diagnostic logger | `core` |
| `src/store` | the async provider interface, the SQLite provider, the registry, settings files, paths | `core` |
| `src/service` | every mutation; the only caller of `store` | `core`, `store`, `log` |
| `src/cli` | argument parsing, commands, output | `core`, `service`, `log` |
| `src/tui` | the TUI | `core`, `service`, `log`, `@opentui/*`, `react` |

- Only `src/tui` imports `@opentui/*` or `react`. `src/main.ts` reaches `src/tui` only through
  `import()`, so the CLI never loads OpenTUI.
- `tests/architecture.test.ts` checks the imports in `src/` against these rules, type-only imports
  included, with fixture trees in `tests/fixtures/architecture/` that break each rule; a new import
  rule goes there. It also checks that only `src/tui` reads a `HACOPA_TEST_` variable, that
  `useKeyboard` appears only in `src/tui/commands/` and `src/tui/widgets/`, and that text is drawn
  only inside `src/tui/widgets/` (no `<text>`, `<span>` or other text element, no `content` prop
  elsewhere).
- Only `src/service/` touches a project's `Store`. Other layers hold a `ProjectHandle` (id, name,
  `close()`) and pass it to service functions, which get the store with `storeOf()` from
  `src/service/handle.ts`. No file outside `src/service/` imports that module, and no service file
  re-exports `src/store/store.ts` or the SQLite provider.
- No code in `src/` uses `eval`, `new Function`, `fetch`, `WebSocket`, `Bun.serve` or `Bun.connect`.
  Biome enforces it.
- `src/tui/state/` imports no `@opentui/*`, no `react` and no other `src/tui` file, and starts no
  timer or file watcher; it reaches files only through service. The architecture test checks it.
- No colour literal in `src/` outside `src/core/themes/` (no `#rrggbb` string, `rgb(`/`hsl(`, colour
  parser call or OpenTUI colour name on `fg`, `bg` or a `*Color` prop). The architecture test checks
  it.

## Other folders

- `tests/` mirrors `src/`, plus `tests/scripts/`, `tests/skill/` and `tests/fixtures/`. A test there
  holds no time budget: one that guards against quadratic work uses an input large enough to run
  past the test's timeout.
- `bench/` holds the speed budgets, as `bun test` files outside the test root that `bunfig.toml`
  sets, so `bun run test` skips them. Each budget is a median, measured by the helpers of
  `bench/budget.ts`. A missed budget is fixed in the code: every budget, here, in the CLI startup
  bench and in `scripts/bench-tui-start.ts`, changes only with the maintainers' agreement.
- `scripts/` holds development scripts.
- `src/core/skill/` is the hand-written hacopa skill: `SKILL.md`, the stub `hacopa skill install`
  writes, which sends an agent to `hacopa skill show`; `core.md`, what that prints; and a file per
  topic (`plans.md`, `docs.md`, `admin.md`) that `hacopa skill show <topic>` prints. The binary
  embeds them. `.claude/skills/hacopa` links to the folder, so sessions in this repository load the
  stub. `tests/skill/skill.test.ts` runs the lines of the `sh` blocks of the core and the topics, in
  that order, under one `bash`, against one fresh project in an empty working folder: a line exits
  0 unless a trailing `# exits <n>[, code: <code>][, rule: <rule>]` states otherwise. It also checks
  that every shipped command runs in an example and every error code is a row of the core's table
  with its exit code, so a new command or code changes the skill, and that each file stays under
  30,000 characters, past which an agent's shell cuts the output.
- `site/` is the docs site (Astro Starlight), with its own `package.json` and `bun.lock` and the
  same pin rules; the root install does not include it. Its colours (`src/theme/`) and CLI reference
  (`src/content/docs/cli/`) are generated at build time and gitignored. Lint and the type check
  cover its scripts; the tests do not, and `bun run check` does not build it.
  `.github/workflows/site.yml` deploys it to GitHub Pages and is commented out.

## Data folder

- hacopa keeps its data in `~/.hacopa`. The environment variable `HACOPA_HOME` replaces it.
- Tests and development never touch the real `~/.hacopa`. `tests/preload.ts` runs before every test
  run: it sets `HACOPA_HOME` to a new temporary folder and fails the run if the data folder is the
  real one.
- The coding agents' skills folders are under `HOME` (`agentHome()` in
  `src/store/agent-skill-files.ts`), which `HACOPA_HOME` does not move. The preload sets `HOME` to a
  temporary folder too, and an environment given without `HOME` falls back to the process's, so no
  test writes into the real `~/.claude` or `~/.agents`. A script that starts the TUI sets its own
  `HOME`, or the TUI asks about the skill when it finds an agent there.


## Invariants

- Storage: every write goes through `writeTransaction` (`BEGIN IMMEDIATE`). A write that names a
  thing (a status, a move target) looks it up inside its own transaction. Names match with
  `sameName` and `foldName` from `src/core/names.ts`, never with SQLite's `NOCASE`. The schema keeps
  structure only; value rules live in `src/core`. A change to `schema.sql` comes with the step in
  `MIGRATIONS` (`src/store/sqlite/migrations.ts`) that makes it to an existing database, which
  raises `SCHEMA_VERSION`. A released step and a file in `tests/fixtures/databases/` never change.
- A write that changes a ticket's fields gives it a new etag, and an update checks the etag in the
  `UPDATE` itself. A reorder changes neither the etag nor `updated`.
- CLI: a handler never writes to stdout or stderr; it returns `{ value, text? }` or throws a
  `HacopaError`. Add your own `COMMANDS` entries and change no one else's. A new command or error
  code changes the skill in `src/core/skill/`, which its test checks.
- Logging: a log field is a number, a boolean, `null` or a typed id, never a string, and no error
  message is ever logged.
- TUI: every action is a command in `APP_COMMANDS`, and a command id never changes. Key handlers
  read the app state when they run, never from a React closure. Stored content reaches the screen
  only through the widget kit. Nothing about the interface is written to disk but the Docs tree's
  closed folders, a column of each folder's row. Viewing writes nothing but an inbox item's read
  time, when its comment is shown. Nothing refreshes on its own: no polling, timer or file watcher.
- Syntax highlighting: all fenced code highlighting uses the built-in pure TypeScript tokenizers in
  `src/core/syntax-highlight.ts` (no worker, no WASM, no disk cache). hacopa never installs
  `web-tree-sitter`, never creates a `TreeSitterClient`, never calls `getTreeSitterClient()`,
  `addFiletypeParser()` or `addDefaultParsers()`, and never draws OpenTUI's `<code>`: without a
  client it makes OpenTUI's default Tree-sitter client, which writes to `~/.local/share/opentui`.
- After an OpenTUI bump, recheck the rows of `docs/opentui-notes.md`, as its top says.

## Where to read more

Read the file before you change the area. Its sections refer to each other by name.

| Area | File |
| --- | --- |
| CLI commands, flags, output, project lookup, the logger, the startup budget | `docs/cli.md` |
| Database, schema version and migrations, ids, etags, rank, tags, dependencies, the data folder and the registry | `docs/storage.md` |
| User and project settings, themes, icons | `docs/settings-and-themes.md` |
| What OpenTUI 0.9.9 does and how hacopa runs it | `docs/opentui.md`, `docs/opentui-notes.md` |
| TUI start-up and exit, commands and layers, widget kit rules, editing keys and clipboard, app state, the shell and screen stack, the Tickets page, the Docs page, the Inbox, the Milestones page, the Plans page, the plan view, the diagram view, the reader | `docs/tui.md` |
| Writing TUI tests: renderers, keys, the pty, the harnesses | `docs/tui-tests.md` |
| The markdown the parser reads, its output, problems and deviations from the specs | `docs/markdown-subset.md` |
| Mermaid diagrams: the fence index, problems and notes, the limits and why | `docs/diagrams.md` |
| The docs site: running it, what the build generates, writing pages, deploying | `docs/site.md` |
