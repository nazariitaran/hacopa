---
name: hacopa
description: Track this repository's tickets and docs with the hacopa CLI. Use it whenever the user mentions hacopa or asks to track, list, create, pick up, start, finish or plan tickets, set statuses, tags, milestones or dependencies, write, check, export or organise project pages and folders, or comment on pages and tickets, flagging comments for the user's Inbox.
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
a plan filter that names it keeps naming it (see Plans).

## Milestones

A milestone is `{id, name, description, date, position, tickets, complete, etag}`. The name is
unique ignoring case, not blank, with no control character, and kept as written (spaces included:
`--milestone "Beta "` does not find Beta). `date` is `YYYY-MM-DD` or `null` and orders nothing. `position` is the index in
the order from 0, renumbered by a move or a delete; a new milestone goes last, and `milestone list`
and `milestone move` (`--before` or `--after`) return the whole ordered list. `tickets` counts its
tickets, Backlog ones included, and `complete` those in a status of the `complete` category;
`milestone show` gives the record, `ticket list --milestone <name>` the tickets. A ticket is in one
milestone or none: `--milestone <name>` (ignoring case) on `ticket create`, `update` (`""` clears
it) and `list`. No flag lists the tickets in none: list them all and keep `milestone: null`. A
milestone named by a flag or as a move target that does not exist is `validation`, rule
`unknown-milestone`, with `details.milestones`; one the command addresses is `not-found`.
`description` is markdown or `null`: `--description` on `milestone create`, then
`milestone describe <id> <text>`, where `-` reads stdin and `""` clears it.

```sh
hacopa milestone create Beta --date 2027-03-31 --description "The **public** beta." --json
hacopa milestone create Later --json
hacopa milestone create later --json                       # exits 1, code: name-taken
hacopa milestone create Gamma --date 2027-02-30 --json     # exits 1, code: validation, rule: milestone-date
hacopa milestone rename 2 " " --json                       # exits 1, code: validation, rule: milestone-name
hacopa milestone rename Later Soon --json                  # exits 2, code: usage
hacopa milestone move 2 --before beta --json
hacopa milestone move 2 --after later --json               # exits 1, code: validation, rule: same-milestone
hacopa ticket update 1 --milestone beta --json
hacopa ticket update 2 --milestone Nope --json             # exits 1, code: validation, rule: unknown-milestone
hacopa milestone move 2 --after Nope --json                # exits 1, code: validation, rule: unknown-milestone
hacopa milestone show Nope --json                          # exits 1, code: not-found
hacopa milestone show 9 --json                             # exits 1, code: not-found
hacopa ticket create --title "Release notes" --milestone Beta --json
hacopa ticket update 3 --milestone Later --json
hacopa ticket list --milestone beta --json
hacopa milestone show Beta --json | jq '{tickets, complete}'
hacopa milestone date 2 2027-04-30 --json
hacopa milestone date 1 "" --json
printf '# Goal\n\nShip the beta.\n' | hacopa milestone describe 1 - --json | jq -e '.description == "# Goal\n\nShip the beta.\n"'
hacopa milestone describe 2 "" --json | jq -e '.description == null'
hacopa milestone list --json
```

A rename, a description or a date change gives the milestone a new etag; a move does not.
`milestone rename`, `milestone describe` and `milestone date` take `--if-match` as `ticket update` does: `conflict` means the milestone changed
since you loaded it. `milestone rename` returns `{milestone, previousName, changedTicketIds,
changedPlanIds}` and `milestone delete` `{deleted, changedTicketIds}`. Both change the `milestone`
of every ticket in the milestone: each gets a new etag and `updated`, `changedTicketIds` lists them,
and an update with an etag loaded before is `conflict`. A delete clears the milestone from its
tickets; a rename also rewrites the plan filters that name it, listed in `changedPlanIds` (see
Plans). `::ticket-list`, `::ticket-table` and `::progress` take
`milestone=<name>` (see `hacopa syntax`).

```sh
etag=$(hacopa ticket show 1 --json | jq -r .etag)
loaded=$(hacopa milestone show Beta --json | jq -r .etag)
hacopa milestone date 1 2027-05-31 --if-match "$loaded" --json
hacopa milestone rename 1 "Beta 1" --if-match "$loaded" --json  # exits 1, code: conflict
loaded=$(hacopa milestone show 1 --json | jq -r .etag)
hacopa milestone rename 1 "Beta 1" --if-match "$loaded" --json | jq .changedTicketIds
hacopa ticket update 1 --title "Parse all flags" --if-match "$etag" --json  # exits 1, code: conflict
hacopa milestone delete 2 --json
hacopa ticket show 3 --json | jq .milestone
```

## Plans

A plan is `{id, name, description, lanes, filter, missing, tickets, complete, etag}`: a saved set of
tickets drawn as their dependency graph. `filter` is the query that picks its tickets, as written,
or `null` for every ticket; `tickets` counts what it holds, `complete` those in a `complete` status.
A filter compares the fields `milestone`, `title`, `id`, `tag` and `assignee` with `=`, `!=`,
`in (…)` and `not in (…)`, joined by `and` and `or`, with parentheses to group; `and` binds tighter
than `or`, and keywords ignore case. Names and titles are in double quotes (`\"` and `\\` escape) and
match ignoring case; ids are bare numbers. `none` is the empty value: `milestone = none`,
`assignee = none`, `tag = none` (no tags). `!=` is plain negation, so `milestone != "Beta"` holds
the tickets in no milestone too. `tag` is a set: `=` has it, `!=` lacks it, `in` has any, `not in`
none. Statuses filter nothing. A filter that does not parse, or names an `id`, `title` or
`milestone` the project lacks, is `validation` with the rule `plan-filter` and `details.line` and
`details.column` (and `field` for a missing one, with `value` unless it is a title); a `tag` or `assignee` need not exist.
`--filter` on `plan create` and `plan update` sets it, `""` clears it. A name follows the milestone
name rules (rule `plan-name`); `plan list` sorts by name ignoring case. `--lanes assignee` gives a
lane per assignee, `--lanes none` (the default) one lane. `description` is markdown or `null`, set
with `--description` on `plan create` and `plan update` (`-` reads stdin, `""` clears it).

```sh
hacopa milestone create Launch --json
hacopa ticket update 4 --depends-on 2 --json
hacopa ticket create --title "Write docs" --milestone Launch --assignee ada --depends-on 4 --json
hacopa ticket create --title "Ship" --milestone Launch --depends-on 3,5 --json
hacopa ticket create --title "Announce" --milestone Launch --depends-on 6 --json
hacopa plan create Rollout --filter 'milestone = "launch" and id != 7 or id = 3' --json
hacopa plan create All --json | jq .tickets
hacopa plan create rollout --json                                   # exits 1, code: name-taken
hacopa plan create " " --json                                       # exits 1, code: validation, rule: plan-name
hacopa plan create Other --filter 'status = "Done"' --json          # exits 1, code: validation, rule: plan-filter
hacopa plan create Other --filter 'id in (3, 99)' --json            # exits 1, code: validation, rule: plan-filter
hacopa plan create Other --filter 'milestone = "Nope"' --json       # exits 1, code: validation, rule: plan-filter
hacopa plan create Untagged --filter 'tag = none and assignee != "ada"' --json | jq .tickets
hacopa plan update 1 --lanes assignee --json
hacopa plan update 1 --description "Launch, minus the announcement." --json | jq .description
hacopa plan update 1 --json                                         # exits 2, code: usage
```

Rollout holds 5 and 6 (Launch without 7) and 3 (no milestone). `plan show` adds `layout`: `{lanes, steps, nodes, problems}`, `steps` the
number of steps (columns). `lanes` is `[{key, name}]` in order: assignees ignoring case, then
`{key: "assignee", name: null}` for none; with lanes off, one `{key: null, name: null}`. A node is
`{ticket, lane, step, slot, readiness, outside}`: `ticket` the id, `lane` an index into `lanes`,
`step` the 0-based column (one past the deepest step of what it waits for; the text grid labels
columns from "step 1"), `slot` its 0-based place in rank order within its lane and step. `readiness`
comes from the status category: `complete` is `done`, `started` is `in-progress`, any other is
`blocked` while a ticket it depends on is not complete, else `ready`. `problems`
(`[{rule, ticket}]`, `cycle` or `unknown-dependency`) is normally empty. Without `--json`, the
layout prints as a text grid to show the user.

`outside: true` marks an outside card: a ticket not in the plan that one in it depends on directly,
in step 0 of its own lane. Its `readiness` is its own state over its own dependencies: unless it is
`done`, it still blocks the ticket that waits for it, `ready` included. Those dependencies are not
drawn, nor anything further upstream, nor an outside ticket that waits for one in the plan. To pick
work from a plan, take a `ready` node that is not outside and run the working loop on it; a ready
outside card is work the plan waits for. Here 3 is ready; outside cards 1 (`done`) and 4 (`blocked`,
on 2, which is not drawn).

```sh
hacopa plan show Rollout --json | jq -c .layout.lanes
hacopa plan show Rollout --json | jq '[.layout.nodes[] | select(.readiness == "ready" and (.outside | not)) | .ticket]'
hacopa plan show Rollout --json | jq -c '.layout.nodes[] | select(.outside) | {ticket, readiness}'
hacopa plan trace Rollout 6 --json
hacopa plan trace Rollout 4 --json
hacopa plan trace Rollout 2 --json                         # exits 1, code: validation, rule: not-in-plan
hacopa plan trace Rollout 99 --json                        # exits 1, code: not-found
```

`plan trace` gives `{origin, needs, unblocks}`, ticket ids in layout order: every ticket the origin
waits for and every one that waits for it, directly or not, through the plan's edges. It stops at
outside cards: 6 needs `[5, 1, 4, 3]`, 4 needs `[]` and unblocks `[5, 6]`. A ticket the layout does
not draw is `not-in-plan`; an id no ticket has is `not-found`.

A plan's etag works as a ticket's: every write that changes what its record shows gives it a new
one. `plan update` and `plan rename` take `--if-match`; on `conflict`, show the plan again, check
your change still makes sense, retry with the new etag. Writes address a plan by id, so a rename
elsewhere does not lose it; a show by the old name is `not-found`. `milestone rename` and
`tag rename` rewrite the filters that name the old name, give those plans a new etag and list them
in `changedPlanIds`. `ticket delete` and `milestone delete` change no plan: the filter keeps naming
what is gone, and `missing` lists it (`[{field, value}]`, `field` one of `id`, `title`,
`milestone`), as does `plan show` without `--json`. A new filter may keep naming what the one it
replaces named. A status change gives no new etag: the counts are not part of the record. Below,
Rollout ends holding only 3.

```sh
hacopa ticket delete 7 --json | jq -c .changedTicketIds
loaded=$(hacopa plan show Rollout --json | jq -r .etag)
hacopa plan update 1 --description "Launch first." --json | jq .description
hacopa plan update 1 --lanes none --if-match "$loaded" --json  # exits 1, code: conflict
hacopa milestone rename 3 "Launch 1" --json | jq -c .changedPlanIds
hacopa plan show Rollout --json | jq .filter
hacopa milestone delete 3 --json | jq -c .changedTicketIds
hacopa plan show Rollout --json | jq -c '[.tickets, .missing]'
hacopa plan update 1 --filter 'milestone = "Launch 1" or id = 3' --json | jq .tickets
```

The block `::plan name=<plan>` draws a plan in a page (see `hacopa syntax`); the name matches
ignoring case, and a plan rename leaves blocks with the old name unknown. `page check` reports a
`::plan` with no `name` as `missing-attribute` and an unknown plan as `unknown-plan`. `plan rename`
returns `{plan, previousName}` and `plan delete` `{deleted}`, the plan as it was; its tickets stay.

```sh
printf '::plan name=rollout\n' | hacopa page check --body - --json
printf '::plan\n\n::plan name=Nope\n' | hacopa page check --body - --json  # exits 1, code: validation, rule: page-problems
hacopa plan rename 1 "Rollout 1" --json | jq -c '{name: .plan.name, previousName}'
hacopa plan show Rollout --json                           # exits 1, code: not-found
hacopa plan update 1 --lanes assignee --json
hacopa plan list --json
hacopa plan delete 2 --json | jq .deleted.name
```

## Statuses, tags, settings and logs

A new project has Backlog (fixed), To do (starting), In progress and Done; removing a status moves
its tickets to Backlog or `--move-to`. Tags come and go with tickets. `name` and `theme` are user
and project settings (`--scope user|project`; `""` resets one). The project setting
`hideDoneAfterDays` (whole days) hides older Done tickets in the TUI only; `ticket list` still lists
them. `hacopa logs` prints the diagnostic log.

```sh
hacopa status list --json
hacopa status add Review --category started --json
hacopa status move Review --before Done --json
hacopa status rename Review "In review" --json
hacopa status default "To do" --json
hacopa status remove "In review" --move-to "In progress" --json
hacopa tag list --json
hacopa tag rename docs documentation --json | jq -c .changedPlanIds
hacopa tag rename cli documentation --json      # exits 1, code: name-taken
hacopa tag delete documentation --json
hacopa ticket delete 2 --json
hacopa settings list --json
hacopa settings get startupPage --json
hacopa settings set startupPage docs --json
hacopa settings set hideDoneAfterDays 30 --json
hacopa logs --level error --project demo --json
```

## Pages and folders

A page is `{id, name, folder, body, created, updated, etag, archived}`, unique ignoring case; `folder` is a
path (`guides/setup`) or `null` at top level (`--folder ""`); `body` is `null` when empty and
omitted in `page list` (read it with `page show`). `--body -` reads stdin; `page update` replaces
the body. Writes and renames change `etag` (moves do not). A `[[...]]` page link names the page's
path ignoring case (`[[guides/setup/Next]]`; a top-level page's path is its name), never a name
alone; renaming or moving a page or folder leaves links to the old path pointing nowhere (`page
check` finds them and names the path of a page with the link's last name). Lists are in tree
order; `folder delete` removes everything inside. Run `hacopa syntax` (no project; `--json` gives `{text}`) for markdown, `[[...]]`
links and `:::`/`::` blocks; fences in JavaScript, TypeScript, TSX, Zig, markdown, Shell, Python,
JSON, CSS, HTML, XML, C#, Java, Lua, PHP, SQL and unified diffs highlight in the TUI, others show plain (CLI prints
bodies as written). Mermaid flowchart, state, C4, sequence, ER and mind map fences are drawn in the TUI and checked by `page check`. `page check` checks `--body -`, `<ref>` or all pages; problems fail with `validation`, rule `page-problems`, `details.problems` (`[{page, line, rule, message}]`, `page` `null` on stdin). `page export <ref> [--output <path>]` exports a page to portable GFM, transforming `:::` blocks, evaluating `::` blocks (`::plan` becomes a Mermaid `flowchart LR`) and resolving `[[...]]` links (`--json` returns `{id, name, folder, markdown}` plus `path` with `--output`).

```sh
hacopa folder create guides/setup --json
printf 'See [[Missing]].\n' | hacopa page check --body - --json  # exits 1, code: validation, rule: page-problems
printf '```mermaid\nflowchart TD\n  A --> B\n```\n' | hacopa page check --body - --json
printf '```mermaid\nflowchart TD\n  A ?? B\n```\n' | hacopa page check --body - --json  # exits 1, code: validation, rule: page-problems
printf '# Install\n\nSee [[guides/setup/Next]].\n' | hacopa page create Install --folder guides --body - --json
hacopa page show guides/install --lines 3 --json
hacopa page list --folder guides --json
hacopa page check guides/install --json  # exits 1, code: validation, rule: page-problems
hacopa page show Install --json  # exits 1, code: not-found
hacopa page create Next --folder guides/setup --json
hacopa page check --json
printf 'See [[Next]].\n' | hacopa page check --body - --json  # exits 1, code: validation, rule: page-problems
etag=$(hacopa page show guides/install --json | jq -r .etag)
printf '# Install\n\nSee [[guides/setup/Next]] and run it.\n' | hacopa page update 1 --body - --if-match "$etag" --json
hacopa page export guides/install --json
hacopa page rename 1 Setup --json
hacopa page move 1 --folder guides/setup --json
hacopa syntax --json
hacopa folder rename 2 linux --json
hacopa folder move 1 --folder guides/linux --json  # exits 1, code: validation, rule: folder-cycle
hacopa folder move 2 --folder "" --json
hacopa folder list --json
hacopa page delete 1 --json
hacopa folder delete 2 --json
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
printf '# Guide\n\nFirst, check the **config** file.\n\n- Restart\n' | hacopa page update 3 --body - --if-match "$etag" --json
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

## The Inbox

When you need the user, to ask a question, flag a decision, say you are blocked or hand over
something to look at, add `--inbox` to `comment create`, `comment reply` or `ticket comment add`:
the comment shows in the user's Inbox in the TUI. Never flag progress notes; a noisy Inbox gets
ignored. Sign every comment you write with `--author <your name>`: without it the author is the
user's `name` setting, and your comment reads as theirs. The command's result keeps its shape.

Only the user marks an item read, by reading it in the TUI. `inbox list` lists items newest first,
unread unless `--status read` or `all`: `{id, author, body, about, read, created}`, `author` and
`body` the comment's, `read` a time or `null`, and `about` `{kind: "page-thread", threadId,
commentId, pageId, pageName}` or `{kind: "ticket-comment", ticketId, commentId}`. Check it before
asking again. The user answers in the thread or on the ticket, and nothing tells you: read it again
with `comment show` or `ticket comment list`. Deleting a comment deletes its item, and items on
archived pages are left out.

```sh
hacopa ticket comment add 1 --body "Keep --dry-run or rename it --plan?" --author Claude --inbox --json
printf 'Is `~/.config/app.toml` the only place it reads?\n' | hacopa comment reply 1 --body - --author Claude --inbox --json
hacopa inbox list --json | jq '[.[] | {id, kind: .about.kind}]'
hacopa inbox list --status read --json
hacopa inbox list --status new --json  # exits 1, code: validation, rule: unknown-inbox-status
```

## Archiving

`page archive <id>` archives a page alone. `folder archive <id>` archives a folder with every folder
and page below it, and `folder unarchive <id>` brings them all back; both return `{folder, folders,
pages}`, the folder and the paths and names that went with it. Pages and folders carry `archived`.
An archived page or folder can be read (`show`, `export`, `open`, `page check <ref>`, `comment list
--page`, `comment show`) and deleted, and nothing else: an edit, rename or move, a create or move into
an archived folder, and any comment write on an archived page are `archived`. A page unarchived alone
out of an archived folder moves to the top level (`folder: null`). A folder in an archived folder
comes back only with that folder: unarchiving it alone is `archived`, with `details.path` naming the
folder. `page list`, `folder list`, `page check` over every page and `comment list` leave archived
pages and folders, and their threads, out unless `--include-archived`; `folder list` then counts
only live pages. An archived page or folder keeps its name, so a new one with it is `name-taken`
with `details.archived: true`. Links to an archived page still resolve. Archiving changes no `etag`
or `updated`.

```sh
hacopa folder create archive/2025 --json
printf '# Retro\n\nShip smaller.\n' | hacopa page create Retro --folder archive/2025 --body - --json
hacopa comment create archive/2025/Retro --quote "Ship smaller." --body "Agreed" --json
hacopa folder archive 3 --json
hacopa page list --json
hacopa page list --include-archived --json
hacopa folder list --include-archived --json
hacopa page show archive/2025/Retro --json
hacopa comment list --include-archived --json
hacopa comment reply 3 --body "One more" --json  # exits 1, code: archived
hacopa page update 4 --body "Rewritten" --json  # exits 1, code: archived
hacopa page create retro --json  # exits 1, code: name-taken
hacopa page unarchive 4 --json | jq .folder
hacopa folder unarchive 3 --json
hacopa page archive 4 --json
hacopa page check --include-archived --json
hacopa folder delete 3 --json
```

## Handing the user a view

After you create or change a ticket, page, plan or milestone, you can give the user a line to run
in a new terminal tab: it opens the TUI on that screen, and `escape` goes on to the project's
startup page. Put `--project <name>` in it, since the tab may open in another folder. Run it
yourself first: without a terminal it opens nothing and only checks that the thing exists,
returning `{kind, id, name}`.

It takes an id or a name, as `show` does (see "Addressing a thing"); write a name in double quotes.

```sh
hacopa ticket open 1 --project demo --json
hacopa ticket open "Parse flags" --project demo --json
hacopa page open "Guide" --project demo --json
hacopa page create Notes --folder guides --json
hacopa page open "guides/notes" --project demo --json
hacopa page open "Notes" --project demo --json  # exits 1, code: not-found
hacopa plan open "Rollout 1" --project demo --json
hacopa milestone open "Beta 1" --project demo --json
hacopa milestone open 1 --project demo --json
hacopa page open "Nope" --project demo --json  # exits 1, code: not-found
```

Then tell the user, for example: open it with `hacopa page open "guides/Notes" --project demo`.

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
Read more around a hit with `page show <ref> --lines a-b` or `ticket show <ref> --lines a-b`, a
thread with `comment show <thread>`, a ticket's comments with `ticket comment list <ticket>`.

```sh
hacopa folder create ports --json
printf '# Ports\n\n## Linux\nShip a deb for Linux.\nAnd an rpm.\n\n## Windows\nLater.\n' | hacopa page create Ports --folder ports --body - --json
hacopa search linux --json
hacopa search linux windows --in pages --json | jq '{total, terms}'
hacopa search linux --folder ports --paragraph --json
hacopa search linux --per-item 1 --limit 1 --json | jq '{shown, cut, next}'
hacopa search linux --per-item 1 --limit 1 --offset 1 --json
hacopa search linux --in comments --json
hacopa search help --status Done --include-archived --json
hacopa search nothing-like-this --json
hacopa search linux --folder ports --status Done --json  # exits 2, code: usage
hacopa search " " --json  # exits 1, code: validation, rule: search-query
hacopa page show ports/ports --lines 3-5 --json
```

## Help and version

`hacopa help <command>` (or `h`) gives a command's or a group's arguments and flags, as `--help`
or `-h` after it does; with `--json`, `{command, summary, usage, args, flags, globalFlags}` for a
command and `{usage, commands, globalFlags}` for a group or `hacopa help` alone, where the `help`
command carries `alias` and the `--help` flag `short`. `hacopa version` prints the version, as
`--version` does. Neither needs a project.

```sh
hacopa help ticket update --json | jq -r '.flags[].name'
hacopa help milestone --json | jq -r '.commands[].name'
hacopa h ticket list --json | jq -c '{usage}'
hacopa ticket list -h --json | jq -c '{usage}'
hacopa help nope --json                   # exits 2, code: usage
hacopa version --json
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
