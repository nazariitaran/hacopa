---
name: hacopa
description: Track this repository's tickets and docs with the hacopa CLI. Use it whenever the user mentions hacopa or asks to track, list, create, pick up, start, finish or plan tickets, set statuses, tags or dependencies, or write, check or organise project pages and folders.
---

# hacopa

hacopa is a terminal project tracker. Use `hacopa` with `--json` on every call: success prints one
JSON document on stdout (object or array), and a write prints the result. Never touch `~/.hacopa`
(`$HACOPA_HOME`) directly, and never look for, create or commit hacopa files in the working tree.

## Finding the project

A call opens the project registered for the working directory, or the main checkout's project from
the root of a linked git worktree. A subfolder finds nothing. `--project <name>` works anywhere.

```sh
hacopa ticket list --json                 # exits 1, code: no-project
hacopa init --name demo --json
hacopa init --json                        # exits 1, code: project-exists
hacopa project list --json
```

`no-project` lists projects in `details.projects`. Use `hacopa init --link <name>` to attach an
existing project, or `hacopa init` (from a worktree root it registers the main checkout) to create.

## Tickets

A ticket is `{id, title, description, status, category, tags, assignee, dependsOn, created,
updated, etag}` (unset description or assignee is `null`). `--description -` reads stdin (one body
per call); descriptions render as markdown in the TUI (checkboxes read-only; CLI prints as written).

```sh
printf 'Accept --flag value and --flag=value.\nReject unknown flags.' | hacopa ticket create --title "Parse flags" --description - --tag cli --json
printf 'One page per command.' | hacopa ticket create --title "Write help" --description - --assignee ada --json
hacopa ticket create --title "Release" --depends-on 1,2 --json
hacopa ticket list --status "To do" --tag cli --assignee ada --json
printf 'One page per command, with examples.' | hacopa ticket update 2 --description - --add-tag docs --remove-tag cli --assignee "" --json
hacopa ticket move 3 --top --json
hacopa ticket show 99 --json    # exits 1, code: not-found
hacopa ticket show abc --json   # exits 2, code: usage
```

New tickets go last in the starting status. `ticket list` is in rank order, matching every filter
(`--status`, `--tag`, `--assignee`, `--category`: `backlog`, `unstarted`, `started`, `complete`).
Updates change named fields; `""` clears `--description`, `--assignee` or `--depends-on`. `ticket move` takes `--before`, `--after`, `--top` or `--bottom`.

## The working loop

List what is unstarted, pick a ticket whose `dependsOn` tickets are all `complete` (not enforced),
start it, do the work, finish it. Quote status names with spaces. Pass the loaded `etag` back:

```sh
hacopa ticket list --category unstarted --json
etag=$(hacopa ticket show 1 --json | jq -r .etag)
next=$(hacopa ticket update 1 --status "In progress" --if-etag "$etag" --json | jq -r .etag)
hacopa ticket update 1 --title "Parse every flag" --if-etag "$etag" --json  # exits 1, code: conflict
hacopa ticket update 1 --status Done --if-etag "$next" --json
```

Every edit gives the ticket a new etag; a move does not. `conflict` means the ticket changed since
you loaded it: show it again, check your change still makes sense, retry with the new etag.

## Dependencies

`--depends-on 1,2` (no spaces) replaces the whole set; `--add-dep <id>` and `--remove-dep <id>`
change one id and repeat. Depending on itself, on no ticket or in a cycle is `validation`:

```sh
hacopa ticket update 1 --depends-on 3 --json   # exits 1, code: validation, rule: cycle
hacopa ticket update 3 --add-dep 3 --json      # exits 1, code: validation, rule: self-dependency
hacopa ticket update 3 --add-dep 99 --json     # exits 1, code: validation, rule: unknown-dependency
hacopa ticket update 3 --remove-dep 2 --json
```

A refused cycle's `details.path` is the shortest one, from the ticket and back: `[1, 3, 1]` here.
Deleting a ticket takes it out of every `dependsOn` and lists those tickets in `changedTicketIds`.

## Statuses, tags, settings and logs

A new project has Backlog (fixed), To do (starting), In progress and Done; removing a status moves
its tickets to Backlog or `--move-to`. Tags come and go with tickets. `name` and `theme` are user
and project settings (`--scope user|project`; `""` resets one). `hacopa logs` prints the diagnostic log.

```sh
hacopa status list --json
hacopa status add Review --category started --json
hacopa status move Review --before Done --json
hacopa status rename Review "In review" --json
hacopa status default "To do" --json
hacopa status remove "In review" --move-to "In progress" --json
hacopa tag list --json
hacopa tag rename docs documentation --json
hacopa tag rename cli documentation --json      # exits 1, code: name-taken
hacopa tag delete documentation --json
hacopa ticket delete 2 --json
hacopa settings list --json
hacopa settings get startupPage --json
hacopa settings set startupPage docs --json
hacopa logs --level error --project demo --json
```

## Pages and folders

A page is `{id, name, folder, body, created, updated, etag}`, unique ignoring case; `folder` is a
path (`guides/setup`) or `null` at top level (`--folder ""`); `body` is `null` when empty and
omitted in `page list` (read it with `page show`). `--body -` reads stdin; `page update` replaces
the body. Writes and renames change `etag` (moves do not); renaming leaves links to the old name
pointing nowhere (`page check` finds them). Lists are in tree order; `folder delete` removes
everything inside. Run `hacopa syntax` (no project; `--json` gives `{text}`) for markdown, `[[...]]`
links and `:::`/`::` blocks; fences in JavaScript, TypeScript, TSX, Zig and markdown highlight in
the TUI, others show plain (CLI prints bodies as written). `page check` checks `--body -`, `<name>` or all pages; problems fail with `validation`, rule `page-problems`, `details.problems` (`[{page, line, rule, message}]`, `page` `null` on stdin).

```sh
hacopa folder create guides/setup --json
printf 'See [[Missing]].\n' | hacopa page check --body - --json  # exits 1, code: validation, rule: page-problems
printf '# Install\n\nSee [[Next]].\n' | hacopa page create Install --folder guides --body - --json
hacopa page list --folder guides --json
hacopa page check Install --json  # exits 1, code: validation, rule: page-problems
hacopa page create Next --folder guides/setup --json
hacopa page check --json
etag=$(hacopa page show install --json | jq -r .etag)
printf '# Install\n\nSee [[Next]] and run it.\n' | hacopa page update Install --body - --if-etag "$etag" --json
hacopa page rename Install Setup --json
hacopa page move Setup --folder guides/setup --json
hacopa syntax --json
hacopa folder rename guides/setup linux --json
hacopa folder move guides --folder guides/linux --json  # exits 1, code: validation, rule: folder-cycle
hacopa folder move guides/linux --folder "" --json
hacopa folder list --json
hacopa page delete Setup --json
hacopa folder delete linux --json
```

## Comments

Page comments are quote-anchored, resolvable threads; ticket comments are a chronological stream. `--body -` reads stdin; `--author` defaults to user setting `name` (`null` if unset).

```sh
printf '# Guide\n\nCheck the config.\n' | hacopa page create Guide --body - --json
printf 'Clarify the path.' | hacopa comment create Guide --quote "Check the config." --body - --author ada --json
hacopa comment list --page Guide --json
hacopa comment show 1 --json
printf 'Updated.' | hacopa comment reply 1 --body - --json
hacopa comment resolve 1 --json
hacopa comment reopen 1 --json
hacopa comment delete 1 --json
printf 'Needs tests.' | hacopa ticket comment add 1 --body - --author ada --json
hacopa ticket comment list 1 --json
hacopa ticket comment delete 1 --json
```

## Errors

Exit codes: 0 success, 1 error, 2 usage. Branch on `code`, never on the message. On failure stdout
is empty and stderr holds one object, `{"error": {"code", "message", "details"}}`.

| `code` | Exit | Meaning |
| --- | --- | --- |
| `usage` | 2 | unknown command or flag, missing or malformed argument; see `--help` |
| `no-project` | 1 | the working directory opens no project; `details.projects` lists them |
| `not-found` | 1 | the project, ticket, status, tag, setting, page or folder addressed does not exist |
| `name-taken` | 1 | a project, status, tag, page or folder name is already used |
| `project-exists` | 1 | `hacopa init` in a folder that already opens a project |
| `validation` | 1 | a rule refused the input; `details.rule` names it |
| `conflict` | 1 | the ticket or page changed since it was loaded; reload and retry |
| `schema-version` | 1 | another hacopa version made the database; tell the user |
| `unexpected` | 1 | anything else; the message names the log file; tell the user |
