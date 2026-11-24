---
name: hacopa
description: Track this repository's tickets with the hacopa CLI. Use it whenever the user mentions hacopa or asks to track, list, create, pick up, start, finish or plan tickets or tasks for this project, or to set their statuses, tags or dependencies.
---

# hacopa

hacopa is a terminal project tracker. Use the `hacopa` command for the project's tickets and pages,
and pass `--json` on every call: success prints one JSON document on stdout (an object, or an array
for a list); a write prints the thing after the change. Every change goes through a command: never
read, edit or delete the files in hacopa's data folder (`~/.hacopa`, or `$HACOPA_HOME`). hacopa
writes no file in the working directory: never look for one, create one or commit one.

## Finding the project

A call opens the project registered for the working directory, or the main checkout's project from
the root of a linked git worktree. A subfolder finds nothing. `--project <name>` works anywhere.

```sh
hacopa ticket list --json                 # exits 1, code: no-project
hacopa init --name demo --json
hacopa init --json                        # exits 1, code: project-exists
hacopa project list --json
hacopa ticket list --project demo --json
```

`no-project` lists the projects' names in `details.projects`. If one is this repository's (another
checkout of it), `hacopa init --link <name>` makes this folder open it; otherwise run `hacopa init`
only when the user wants this folder tracked. From a worktree's root it registers the main checkout.

## Tickets

A ticket is `{id, title, description, status, category, tags, assignee, dependsOn, created,
updated, etag}`; an unset description or assignee is `null`. `--description -` reads the
description from stdin (one stdin body per call). A new ticket goes last, in the starting status.

```sh
printf 'Accept --flag value and --flag=value.\nReject unknown flags.' | hacopa ticket create --title "Parse flags" --description - --tag cli --json
printf 'One page per command.' | hacopa ticket create --title "Write help" --description - --assignee ada --json
hacopa ticket create --title "Release" --depends-on 1,2 --json
hacopa ticket list --status "To do" --tag cli --assignee ada --json
printf 'One page per command, with examples.' | hacopa ticket update 2 --description - --json
hacopa ticket update 2 --add-tag docs --remove-tag cli --assignee "" --json
hacopa ticket move 3 --top --json
hacopa ticket show 99 --json    # exits 1, code: not-found
hacopa ticket show abc --json   # exits 2, code: usage
```

`ticket list` is in rank order and keeps the tickets matching every filter: `--status`, `--tag`,
`--assignee`, `--category` (`backlog`, `unstarted`, `started`, `complete`). An update changes only
the fields it names; `""` clears `--description`, `--assignee` or `--depends-on`. `ticket move`
takes one of `--before <id>`, `--after <id>`, `--top`, `--bottom`.

## The working loop

List what is unstarted, pick a ticket whose `dependsOn` tickets are all `complete` (not enforced),
start it, do the work, finish it. Quote status names with spaces. Pass the loaded `etag` back:

```sh
hacopa ticket list --category unstarted --json
etag=$(hacopa ticket show 1 --json | jq -r .etag)
hacopa ticket update 1 --status "In progress" --if-etag "$etag" --json
hacopa ticket update 1 --title "Parse every flag" --if-etag "$etag" --json  # exits 1, code: conflict
etag=$(hacopa ticket show 1 --json | jq -r .etag)
hacopa ticket update 1 --status Done --if-etag "$etag" --json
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

A new project has Backlog (fixed), To do (the starting status), In progress and Done. Removing a
status moves its tickets to Backlog or `--move-to`. Tags come and go with their tickets. `name` and
`theme` are user and project settings and need `--scope user|project`; an empty value resets one.
`hacopa logs` prints hacopa's diagnostic log.

```sh
hacopa status list --json
hacopa status add Review --category started --json
hacopa status move Review --before Done --json
hacopa status rename Review "In review" --json
hacopa status default "To do" --json
hacopa status remove "In review" --move-to "In progress" --json
hacopa ticket update 3 --status Someday --json  # exits 1, code: validation, rule: unknown-status
hacopa tag list --json
hacopa tag rename docs documentation --json
hacopa tag rename cli documentation --json      # exits 1, code: name-taken
hacopa tag delete documentation --json
hacopa ticket delete 2 --json
hacopa settings list --json
hacopa settings get startupPage --json
hacopa settings set startupPage docs --json
hacopa logs --level error --json
```

## Pages and folders

A page is `{id, name, folder, body, created, updated, etag}`, named uniquely ignoring case; `folder`
is a path, as `guides/setup`, or `null` at the top level (`--folder ""`). `--body -` reads stdin;
`page update` replaces the whole body. A body write and a rename give a new etag, a move does not.
Lists are in tree order. Deleting a folder deletes everything in it.

```sh
hacopa folder create guides/setup --json
printf '# Install\n\nRun it.\n' | hacopa page create Install --folder guides --body - --json
hacopa page list --folder guides --json
etag=$(hacopa page show install --json | jq -r .etag)
printf '# Install\n\nRun it twice.\n' | hacopa page update Install --body - --if-etag "$etag" --json
hacopa page rename Install Setup --json
hacopa page move Setup --folder guides/setup --json
hacopa folder rename guides/setup linux --json
hacopa folder move guides --folder guides/linux --json  # exits 1, code: validation, rule: folder-cycle
hacopa folder move guides/linux --folder "" --json
hacopa folder list --json
hacopa page delete Setup --json
hacopa folder delete linux --json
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
