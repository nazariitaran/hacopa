---
name: hacopa
description: Track this repository's tickets and docs with the hacopa CLI. Use it whenever the user mentions hacopa or asks to track, list, create, pick up, start, finish or plan tickets, set statuses, tags, milestones or dependencies, write, check or organise project pages and folders, or comment on pages and tickets.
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
hacopa ticket show abc --json   # exits 2, code: usage
```

New tickets go last in the starting status. `ticket list` is in rank order, matching every filter
(`--status`, `--tag`, `--assignee`, `--milestone`, `--category`: `backlog`, `unstarted`, `started`,
`complete`). Updates change named fields; `""` clears `--description`, `--assignee`, `--milestone`
or `--depends-on`. `ticket move` takes `--before`, `--after`, `--top` or `--bottom`.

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

## Milestones

A milestone is `{id, name, date, position, tickets, complete, etag}`. The name is unique ignoring case,
not blank, with no control character, and kept as written (spaces included: `--milestone "Beta "`
does not find Beta). `date` is `YYYY-MM-DD` or `null` and orders nothing. `position` is the index in
the order from 0, renumbered by a move or a delete; a new milestone goes last, and `milestone list`
and `milestone move` (`--before` or `--after`) return the whole ordered list. `tickets` counts its
tickets, Backlog ones included, and `complete` those in a status of the `complete` category;
`milestone show` gives the record, `ticket list --milestone <name>` the tickets. A ticket is in one
milestone or none: `--milestone <name>` (ignoring case) on `ticket create`, `update` (`""` clears
it) and `list`. No flag lists the tickets in none: list them all and keep `milestone: null`. A
milestone named by a flag or as a move target that does not exist is `validation`, rule
`unknown-milestone`; one named as the command's argument is `not-found`; both carry
`details.milestones`.

```sh
hacopa milestone create Beta --date 2027-03-31 --json
hacopa milestone create Later --json
hacopa milestone create later --json                       # exits 1, code: name-taken
hacopa milestone create Gamma --date 2027-02-30 --json     # exits 1, code: validation, rule: milestone-date
hacopa milestone rename Later " " --json                   # exits 1, code: validation, rule: milestone-name
hacopa milestone move Later --before beta --json
hacopa milestone move Later --after later --json           # exits 1, code: validation, rule: same-milestone
hacopa ticket update 1 --milestone beta --json
hacopa ticket update 2 --milestone Nope --json             # exits 1, code: validation, rule: unknown-milestone
hacopa milestone move Later --after Nope --json            # exits 1, code: validation, rule: unknown-milestone
hacopa milestone show Nope --json                          # exits 1, code: not-found
hacopa ticket create --title "Release notes" --milestone Beta --json
hacopa ticket update 3 --milestone Later --json
hacopa ticket list --milestone beta --json
hacopa milestone show Beta --json | jq '{tickets, complete}'
hacopa milestone date Later 2027-04-30 --json
hacopa milestone date Beta "" --json
hacopa milestone list --json
```

A rename or a date change gives the milestone a new etag; a move does not. `milestone rename` and
`milestone date` take `--if-etag` as `ticket update` does: `conflict` means the milestone changed
since you loaded it. `milestone rename` returns `{milestone, previousName, changedTicketIds,
changedPlanIds}` and `milestone delete` `{deleted, changedTicketIds, changedPlanIds}`. Both change
the `milestone` of every ticket in the milestone: each gets a new etag and `updated`,
`changedTicketIds` lists them, and an update with an etag loaded before is `conflict`. A delete
clears the milestone from its tickets and changes nothing else. `::ticket-list`, `::ticket-table`
and `::progress` take `milestone=<name>` (see `hacopa syntax`).

```sh
etag=$(hacopa ticket show 1 --json | jq -r .etag)
loaded=$(hacopa milestone show Beta --json | jq -r .etag)
hacopa milestone date Beta 2027-05-31 --if-etag "$loaded" --json
hacopa milestone rename Beta "Beta 1" --if-etag "$loaded" --json  # exits 1, code: conflict
loaded=$(hacopa milestone show Beta --json | jq -r .etag)
hacopa milestone rename Beta "Beta 1" --if-etag "$loaded" --json | jq .changedTicketIds
hacopa ticket update 1 --title "Parse all flags" --if-etag "$etag" --json  # exits 1, code: conflict
hacopa milestone delete Later --json
hacopa ticket show 3 --json | jq .milestone
```

## Plans

A plan is `{id, name, lanes, include: {tickets, milestones}, exclude: {tickets, milestones},
tickets, complete, etag}`, a set of tickets drawn as a dependency graph. The first that applies
decides: an excluded id is out, an included id is in, an excluded milestone is out, an included
milestone is in; a plan that includes nothing holds every ticket. `--include` and `--exclude` take
ids as `--depends-on` does, `--include-milestone` and `--exclude-milestone` repeat; each flag
replaces its list and `""` clears it. `--lanes assignee` gives a lane per assignee, `none` (the
default) one lane. `plan show` adds `layout`: each node is `{ticket, lane, step, slot, readiness,
outside}`, `readiness` one of `done`, `in-progress`, `ready`, `blocked`, and `outside` marks a
ticket outside the plan that one in it depends on. `plan trace` gives `{origin, needs, unblocks}`.

```sh
hacopa plan create Release --include-milestone "Beta 1" --include 3 --json
hacopa plan create release --json                         # exits 1, code: name-taken
hacopa plan create Other --include 3 --exclude 3 --json   # exits 1, code: validation, rule: plan-overlap
hacopa plan create Other --include 99 --json              # exits 1, code: validation, rule: unknown-ticket
hacopa plan update Release --lanes assignee --exclude 4 --json
hacopa plan update Release --json                         # exits 2, code: usage
hacopa plan show Release --json | jq '[.layout.nodes[] | select(.readiness == "ready") | .ticket]'
hacopa plan trace Release 1 --json
hacopa plan trace Release 4 --json                        # exits 1, code: validation, rule: not-in-plan
hacopa plan list --json
loaded=$(hacopa plan show Release --json | jq -r .etag)
hacopa plan rename Release "Release 1" --if-etag "$loaded" --json
hacopa plan update "Release 1" --lanes none --if-etag "$loaded" --json  # exits 1, code: conflict
hacopa plan delete "Release 1" --json
```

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

Pages carry resolvable threads anchored to a quote; tickets carry a plain list of comments. A thread
is `{id, pageId, resolved, anchors, comments, created, updated}` (`comment list` and `comment show`
add `pageName`), an anchor `{segmentKey, start, end, quote, prefix, suffix, detached}`, a comment
`{id, threadId, author, body, created}`. `comment show`, `reply`, `resolve`, `reopen` and `delete`
take the thread's `id`, never a `comments[].id`; thread, thread comment and ticket comment ids are
three separate sequences. `comment create` and `reply` return the whole thread, and `delete`
returns `{deleted}`. `--body -` reads stdin (kept as written, final newline included) and
`--body <text>` takes the text; a blank body is `validation`, rule `comment-body`. `--author`
defaults to user setting `name` (`settings set name <x> --scope user`); with neither, or
`--author ""`, it is `null`.

`--quote` matches the drawn text, what the reader shows: no markdown marks (`**config**` is
`config`, `[[Setup]]` is `Setup`), a soft line break as one space, a hard one as a newline, case and
spaces exact. It stays within one block: a heading, a paragraph, a list item, a table cell or a code
line. Quote enough words to be unique. Failures are `validation` with these rules:

- `quote-ambiguous`: it appears more than once; `details.occurrences` lists
  `[{occurrence, line, prefix, quote, suffix}]` (`line` is where the block starts); pass
  `--occurrence <n>`, counted from 1.
- `quote-occurrence`: `--occurrence` is past `details.count`.
- `quote-not-found`: no match; `details.hint`, when there, is the drawn text to quote instead.
- `quote-cross-block`: the quote runs over two blocks; quote less.
- `comment-quote`: the quote is empty.

```sh
printf '# Guide\n\nCheck the **config** file, then check the config again.\n\n- Run [[Setup]]\n- Restart\n' | hacopa page create Guide --body - --json
hacopa comment create Guide --quote "config" --body "Which file?" --json  # exits 1, code: validation, rule: quote-ambiguous
hacopa comment create Guide --quote "config" --occurrence 3 --body "Which file?" --json  # exits 1, code: validation, rule: quote-occurrence
hacopa comment create Guide --quote "**config**" --body "Which file?" --json  # exits 1, code: validation, rule: quote-not-found
hacopa comment create Guide --quote "again. Run Setup" --body "Which file?" --json  # exits 1, code: validation, rule: quote-cross-block
hacopa comment create Guide --quote "config" --occurrence 1 --body "Which file?" --author ada --json
printf 'Say where `Setup` puts it.\n' | hacopa comment create Guide --quote "Run Setup" --body - --json
printf 'It is `~/.config/app.toml`.\n' | hacopa comment reply 1 --body - --json
hacopa comment resolve 1 --json
hacopa comment list --json
hacopa comment list --page Guide --status all --json
hacopa comment reopen 1 --json
```

`comment list` shows open threads unless `--status resolved` or `all`; with `--page` they come in
page order, detached last, otherwise the most recently updated first. A reply does not reopen a
resolved thread, and resolving twice changes nothing. A reply cannot be edited or deleted on its
own; `comment delete` removes the thread with its replies, and deleting a page removes its threads.

Every page write (`page update`, or an edit in the TUI) re-anchors the page's threads without
changing their `updated`. An anchor stays where it was if its quote is still there, else moves to
another place with the same text anywhere on the page, preferring the same surrounding words. Only
when the text is gone from the page is it `detached: true` (`detached` in text output), keeping its
quote but stale offsets; it attaches again if the text comes back. After an edit, check the
threads: read each detached one and reply, resolve or delete it. A thread made in the TUI over
several blocks has one anchor per block and is detached when all of them are.

```sh
etag=$(hacopa page show Guide --json | jq -r .etag)
printf '# Guide\n\nFirst, check the **config** file.\n\n- Restart\n' | hacopa page update Guide --body - --if-etag "$etag" --json
hacopa comment list --page Guide --json | jq '[.[] | select(all(.anchors[]; .detached)) | .id]'
hacopa comment delete 2 --json
hacopa comment show 2 --json  # exits 1, code: not-found
```

A ticket comment is `{id, ticketId, author, body, created}`; `ticket comment list` is oldest first,
`ticket comment delete` takes the comment's id alone (unique in the project), and `ticket show` adds
`commentCount`. Comments are not edited; delete and add again. Deleting a ticket removes its comments.

```sh
printf 'Needs a test for `--flag=value`.\n' | hacopa ticket comment add 1 --body - --json
hacopa ticket comment add 1 --body "Covered in the parser tests." --author ada --json
hacopa ticket comment list 1 --json
hacopa ticket show 1 --json | jq .commentCount
hacopa ticket comment delete 1 --json
```

## Errors

Exit codes: 0 success, 1 error, 2 usage. Branch on `code`, never on the message. On failure stdout
is empty and stderr holds one object, `{"error": {"code", "message", "details"}}`.

| `code` | Exit | Meaning |
| --- | --- | --- |
| `usage` | 2 | unknown command or flag, missing or malformed argument; see `--help` |
| `no-project` | 1 | the working directory opens no project; `details.projects` lists them |
| `not-found` | 1 | the project, ticket, status, tag, milestone, plan, setting, page, folder, thread or comment addressed does not exist |
| `name-taken` | 1 | a project, status, tag, milestone, plan, page or folder name is already used |
| `project-exists` | 1 | `hacopa init` in a folder that already opens a project |
| `validation` | 1 | a rule refused the input; `details.rule` names it |
| `conflict` | 1 | the ticket, page, milestone or plan changed since it was loaded; reload and retry |
| `schema-version` | 1 | another hacopa version made the database; tell the user |
| `unexpected` | 1 | anything else; the message names the log file; tell the user |
