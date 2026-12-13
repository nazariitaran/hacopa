# hacopa

hacopa is a terminal project tracker. Use `hacopa` with `--json` on every call: success prints one
JSON document on stdout (object or array), and a write prints the result. Never touch `~/.hacopa`
(`$HACOPA_HOME`) directly, and never look for, create or commit hacopa files in the working tree.

## Topics

This is the core: tickets, the working loop, comments on tickets, the Inbox, search and errors.
Print a topic when the task needs it:

- `plans`: milestones, and plans, a set of tickets drawn as their dependency graph.
- `docs`: pages, folders, comment threads on pages, archiving and the page syntax.
- `admin`: statuses, tags, settings, and installing this skill for coding agents.

```sh
hacopa skill show plans --json | jq -r .topic
```

`--json` gives `{topic, text}`; without it the text prints alone.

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

## Addressing a thing

A command that changes or deletes a ticket, milestone, plan, page or folder takes its id; anything
else there is `usage` (exit 2, `details.argument: "id"`). Read the id from the create result or a
list. `show`, `open`, `export`, `plan trace` and `page check` take the id or the name, ignoring case: a
ticket's title, a page's path (`guides/Install`; a top-level page's path is its name), a plan's or
milestone's name. Digits are always an id; a name of digits only keeps its quotes inside single
ones (`'"2026"'`). A title two tickets share is `validation`, rule `ambiguous-title`, with
`details.ids`. A plan or milestone name no thing has is `not-found` with the names in
`details.plans` or `details.milestones`. Flags and arguments that name another thing
(`--milestone`, `--folder`, `--before`, a comment's page) take its name, a page's path for a page,
never an id; statuses and tags are always named.

## Tickets

A ticket is `{id, title, description, status, category, tags, assignee, milestone, dependsOn,
created, updated, etag}` (unset description, assignee or milestone is `null`). `--description -`
reads stdin (one body per call); descriptions render as markdown in the TUI (checkboxes read-only;
CLI prints as written).

```sh
printf 'Accept --flag value and --flag=value.\nReject unknown flags.' | hacopa ticket create --title "Parse flags" --description - --tag cli --json
printf 'One page per command.' | hacopa ticket create --title "Write help" --description - --assignee ada --json
hacopa ticket create --title "Release" --depends-on 1,2 --json
hacopa ticket list --status "To do" --tag cli --assignee ada --json
printf 'One page per command, with examples.' | hacopa ticket update 2 --description - --add-tag docs --remove-tag cli --assignee "" --json
hacopa ticket move 3 --top --json
hacopa ticket show 99 --json    # exits 1, code: not-found
hacopa ticket show "write help" --json
hacopa ticket show 1 --lines 2 --json
hacopa ticket show 1 --lines 3- --json  # exits 1, code: validation, rule: line-range
hacopa ticket export 1 --json
hacopa ticket update "Write help" --title "Write the help" --json  # exits 2, code: usage
```

New tickets go last in the starting status. `ticket list` is in rank order, matching every filter
(`--status`, `--tag`, `--assignee`, `--milestone`, `--category`: `backlog`, `unstarted`, `started`,
`complete`). `ticket export <ref> [--output <path>]` renders a ticket's metadata, description and
comments to portable GFM, transforming `:::` blocks, evaluating `::` blocks and resolving `[[...]]`
links (`--json` returns `{id, title, markdown}` plus `path` with `--output`; an unwritable output
path fails with `validation`, rule `output-path`). Updates change named fields; `""` clears `--description`, `--assignee`, `--milestone`
or `--depends-on`. `ticket move` takes `--before`, `--after`, `--top` or `--bottom`.
`show --lines <range>` on a ticket or page prints only those lines of its description or body,
numbered from 1: `40-80`, `40-` (to the end) or `40`; `--json` gives the same object with only
those lines in `description` or `body`, plus `lines: {from, to, total}`. A range past the end stops
at the last line; one that starts past it is `validation`, rule `line-range`, with `details.total`.

## The working loop

List what is unstarted, pick a ticket whose `dependsOn` tickets are all `complete` (not enforced),
start it, do the work, finish it. Quote status names with spaces. Pass the loaded `etag` back:

```sh
hacopa ticket list --category unstarted --json
etag=$(hacopa ticket show 1 --json | jq -r .etag)
next=$(hacopa ticket update 1 --status "In progress" --if-match "$etag" --json | jq -r .etag)
hacopa ticket update 1 --title "Parse every flag" --if-match "$etag" --json  # exits 1, code: conflict
hacopa ticket update 1 --status Done --if-match "$next" --json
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
Deleting a ticket takes it out of every `dependsOn` and lists those tickets in `changedTicketIds`;
a plan filter that names it keeps naming it (see the `plans` topic).

## Ticket comments

A ticket comment is `{id, ticketId, author, body, created}`; `ticket comment list` is oldest first,
`ticket comment delete` takes the comment's id alone (unique in the project), and `ticket show` adds
`commentCount`. Comments are not edited; delete and add again. Deleting a ticket removes its
comments. `--body -` reads stdin (kept as written, final newline included) and `--body <text>` takes
the text; a blank body is `validation`, rule `comment-body`. `--author` defaults to user setting
`name`; with neither, or `--author ""`, it is `null`. Pages carry threads of their own (see the
`docs` topic).

```sh
printf 'Needs a test for `--flag=value`.\n' | hacopa ticket comment add 1 --body - --json
hacopa ticket comment add 1 --body "Covered in the parser tests." --author ada --json
hacopa ticket comment list 1 --json
hacopa ticket show 1 --json | jq .commentCount
hacopa ticket comment delete 1 --json
```

## The Inbox

When you need the user, to ask a question, flag a decision, say you are blocked or hand over
something to look at, add `--inbox` to `ticket comment add`, or to `comment create` or `comment
reply` on a page's thread: the comment shows in the user's Inbox in the TUI. Never flag progress
notes; a noisy Inbox gets ignored. Sign every comment you write with `--author <your name>`: without
it the author is the user's `name` setting, and your comment reads as theirs. The command's result
keeps its shape.

Only the user marks an item read, by reading it in the TUI. `inbox list` lists items newest first,
unread unless `--status read` or `all`: `{id, author, body, about, read, created}`, `author` and
`body` the comment's, `read` a time or `null`, and `about` `{kind: "page-thread", threadId,
commentId, pageId, pageName}` or `{kind: "ticket-comment", ticketId, commentId}`. Check it before
asking again. The user answers in the thread or on the ticket, and nothing tells you: read it again
with `comment show` or `ticket comment list`. Deleting a comment deletes its item, and items on
archived pages are left out.

```sh
hacopa ticket comment add 1 --body "Keep --dry-run or rename it --plan?" --author Claude --inbox --json
hacopa inbox list --json | jq '[.[] | {id, kind: .about.kind}]'
hacopa inbox list --status read --json
hacopa inbox list --status new --json  # exits 1, code: validation, rule: unknown-inbox-status
```

## Searching

`hacopa search <words>` finds the lines of tickets (title and description), pages (path and body)
and ticket and page comments that hold any of the words, ignoring case; diacritics count (`cafe`
does not find `café`). Write the words without quotes; items holding every word come first. Each
result is `{kind, id, title, hits, matches: [{line, trail?, text}]}` with where it lives: a ticket's
`status`, a page's `folder`, a ticket comment's `ticket`, `ticketTitle` and `status` (no `title`), a
page comment's `thread`, `page`, `pagePath` and `resolved` (no `title`). `line` counts from 1 in
the body, as `--lines` does, and is `null` for a hit in a title; `trail` lists the headings above
it. A search shows 3 hits per item and 20 in all (`--per-item`, `--limit`): `total` counts every
item and hit, `cut` says per kind what was left out, `next.offset` is the `--offset` that reads
on, and `next.perItem` the `--per-item` that shows every hit of every item. `--paragraph` shows
the paragraph around each hit, with its `from` and `to` lines. Narrow with
`--in tickets|pages|comments`, `--folder <path>` (the pages there and below, with their threads)
or `--status <name>` (the tickets in it, with their comments); `--folder` and `--status` do not
mix, nor `--in tickets` with `--folder` or `--in pages` with `--status`. Archived pages and their
threads are left out unless `--include-archived`. No match is an empty `results`, not an error.
Read more around a hit with `ticket show <ref> --lines a-b` or `page show <ref> --lines a-b`, a
ticket's comments with `ticket comment list <ticket>`, a thread with `comment show <thread>`.

```sh
hacopa search flag --json
hacopa search flags command --in tickets --json | jq '{total, terms}'
hacopa search flag --per-item 1 --limit 1 --json | jq '{shown, cut, next}'
hacopa search flag --per-item 1 --limit 1 --offset 1 --json
hacopa search parser --in comments --paragraph --json
hacopa search help --status Done --json
hacopa search nothing-like-this --json
hacopa search flag --folder guides --status Done --json  # exits 2, code: usage
hacopa search " " --json  # exits 1, code: validation, rule: search-query
hacopa ticket show 1 --lines 1-2 --json
```

## Handing the user a view

After you create or change a ticket, page, plan or milestone, you can give the user a line to run
in a new terminal tab: it opens the TUI on that screen, and `escape` goes on to the project's
startup page. Put `--project <name>` in it, since the tab may open in another folder. Run it
yourself first: without a terminal it opens nothing and only checks that the thing exists,
returning `{kind, id, name}`. `page open`, `plan open` and `milestone open` work the same way.

It takes an id or a name, as `show` does (see "Addressing a thing"); write a name in double quotes.

```sh
hacopa ticket open 1 --project demo --json
hacopa ticket open "Parse flags" --project demo --json
hacopa ticket open 99 --project demo --json  # exits 1, code: not-found
```

Then tell the user, for example: open it with `hacopa ticket open "Parse flags" --project demo`.

## Help, version and logs

`hacopa help <command>` (or `h`) gives a command's or a group's arguments and flags, as `--help`
or `-h` after it does; with `--json`, `{command, summary, usage, args, flags, globalFlags}` for a
command and `{usage, commands, globalFlags}` for a group or `hacopa help` alone, where the `help`
command carries `alias` and the `--help` flag `short`. `hacopa version` prints the version, as
`--version` does. Neither needs a project. `hacopa logs` prints the diagnostic log, which an
`unexpected` error points to.

```sh
hacopa help ticket update --json | jq -r '.flags[].name'
hacopa help milestone --json | jq -r '.commands[].name'
hacopa h ticket list --json | jq -c '{usage}'
hacopa ticket list -h --json | jq -c '{usage}'
hacopa help nope --json                   # exits 2, code: usage
hacopa version --json
hacopa logs --level error --project demo --json
```

## Errors

Exit codes: 0 success, 1 error, 2 usage. Branch on `code`, never on the message. On failure stdout
is empty and stderr holds one object, `{"error": {"code", "message", "details"}}`.

| `code` | Exit | Meaning |
| --- | --- | --- |
| `usage` | 2 | unknown command or flag, missing or malformed argument; see `hacopa help <command>` |
| `no-project` | 1 | the working directory opens no project; `details.projects` lists them |
| `not-found` | 1 | the project, ticket, status, tag, milestone, plan, setting, page, folder, thread or comment addressed does not exist |
| `name-taken` | 1 | a project, status, tag, milestone, plan, page or folder name is already used |
| `project-exists` | 1 | `hacopa init` in a folder that already opens a project |
| `validation` | 1 | a rule refused the input; `details.rule` names it |
| `conflict` | 1 | the ticket, page, milestone or plan changed since it was loaded; reload and retry |
| `archived` | 1 | the page or folder is archived or in an archived folder: read or delete it, or unarchive it first |
| `schema-version` | 1 | another hacopa version made the database; tell the user |
| `unexpected` | 1 | anything else; the message names the log file; tell the user |
