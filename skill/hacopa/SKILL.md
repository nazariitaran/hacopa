---
name: hacopa
description: Track this repository's tickets with the hacopa CLI. Use it whenever the user mentions hacopa or asks to track, list, create, pick up, start, finish or plan tickets or tasks for this project, or to set their statuses, tags or dependencies.
---

# hacopa

hacopa is a terminal project tracker. Use the `hacopa` command for the project's tickets, and pass
`--json` on every call: success prints one JSON document on stdout (an object, or an array for a
list); a write prints the thing after the change.

Two rules:

- Never read, edit or delete the files in hacopa's data folder (`~/.hacopa`, or `$HACOPA_HOME`).
  Every change goes through a command.
- Expect nothing in the working directory: hacopa writes no file there. Never look for one, create
  one or commit one.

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

`no-project` lists the existing projects' names in `details.projects`. If one of them is this
repository's (another checkout of it), `hacopa init --link <name>` makes this folder open it.
Otherwise run `hacopa init` only when the user wants this folder tracked. `hacopa init` in the root
of a linked git worktree registers the main checkout, so every worktree opens the same project.

## Tickets

A ticket is `{id, title, description, status, category, tags, assignee, dependsOn, created,
updated, etag}`; an unset description or assignee is `null`. `--description -` reads the
description from stdin (one stdin body per call). A new ticket goes last, in the starting status.

```sh
printf 'Accept --flag value and --flag=value.\nReject unknown flags.' | hacopa ticket create --title "Parse flags" --description - --tag cli --json
printf 'One page per command.' | hacopa ticket create --title "Write help" --description - --assignee ada --json
hacopa ticket create --title "Release" --depends-on 1,2 --json
hacopa ticket show 3 --json
hacopa ticket list --status Todo --tag cli --assignee ada --json
printf 'One page per command, with examples.' | hacopa ticket update 2 --description - --json
hacopa ticket update 2 --add-tag docs --remove-tag cli --assignee "" --json
hacopa ticket move 3 --top --json
```

`ticket list` is in rank order and keeps the tickets matching every filter: `--status`, `--tag`,
`--assignee`, `--category` (`backlog`, `unstarted`, `started`, `complete`). An update changes only
the fields it names; `""` clears `--description`, `--assignee` or `--depends-on`. `ticket move`
takes one of `--before <id>`, `--after <id>`, `--top`, `--bottom`.

## The working loop

List what is unstarted, pick a ticket whose `dependsOn` tickets are all `complete` (hacopa does not
enforce this), start it, do the work, finish it. A status is named by its name; quote names with
spaces. Pass the `etag` of the ticket you loaded with `--if-etag`:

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

`--depends-on` takes ticket ids separated by commas, no spaces (`1,2`), and replaces the whole set;
`--add-dep <id>` and `--remove-dep <id>` change one id and repeat. A ticket depending on itself, on
an id that is no ticket, or making a cycle is refused as `validation`, named by `details.rule`:

```sh
hacopa ticket update 1 --depends-on 3 --json   # exits 1, code: validation, rule: cycle
hacopa ticket update 3 --add-dep 3 --json      # exits 1, code: validation, rule: self-dependency
hacopa ticket update 3 --add-dep 99 --json     # exits 1, code: validation, rule: unknown-dependency
hacopa ticket update 3 --remove-dep 2 --json
```

A refused cycle's `details.path` is the shortest cycle, from the ticket and back: `[1, 3, 1]` here,
since 3 depends on 1. Deleting a ticket takes it out of every `dependsOn`; the result lists the
tickets that changed in `changedTicketIds`.

## Statuses and tags

A new project has Backlog (fixed), Todo (the starting status), In progress, Done and Won't do.
Removing a status moves its tickets to Backlog or `--move-to`. Tags come and go with their tickets.

```sh
hacopa status list --json
hacopa status add Review --category started --json
hacopa status move Review --before Done --json
hacopa status rename Review "In review" --json
hacopa status default Todo --json
hacopa status remove "In review" --move-to "In progress" --json
hacopa ticket update 3 --status Someday --json  # exits 1, code: validation, rule: unknown-status
hacopa tag list --json
hacopa tag rename docs documentation --json
hacopa tag rename cli documentation --json      # exits 1, code: name-taken
hacopa tag delete documentation --json
hacopa ticket delete 2 --json
```

## Settings and logs

`name` and `theme` are both user and project settings and need `--scope user|project`. An empty
value puts a setting back to its default. `hacopa logs` prints hacopa's diagnostic log.

```sh
hacopa settings list --json
hacopa settings get startupPage --json
hacopa settings set startupPage docs --json
hacopa logs --level error --json
```

## Errors

Exit codes: 0 success, 1 error, 2 usage. Branch on `code`, never on the message. On failure stdout
is empty and stderr holds one object:

```json
{"error": {"code": "not-found", "message": "ticket 99 does not exist", "details": {"id": 99}}}
```

```sh
hacopa ticket show 99 --json    # exits 1, code: not-found
hacopa ticket show abc --json   # exits 2, code: usage
```

| `code` | Exit | Meaning |
| --- | --- | --- |
| `usage` | 2 | unknown command or flag, missing or malformed argument; see `--help` |
| `no-project` | 1 | the working directory opens no project; `details.projects` lists them |
| `not-found` | 1 | the project, ticket, status, tag or setting addressed does not exist |
| `name-taken` | 1 | a project, status or tag name is already used |
| `project-exists` | 1 | `hacopa init` in a folder that already opens a project |
| `validation` | 1 | a rule refused the input; `details.rule` names it |
| `conflict` | 1 | the ticket changed since it was loaded; reload and retry |
| `schema-version` | 1 | another hacopa version made the database; tell the user |
| `unexpected` | 1 | anything else; the message names the log file; tell the user |
