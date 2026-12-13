# hacopa: milestones and plans

The core (`hacopa skill show`) holds what this topic builds on: addressing, tickets, etags and
errors.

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

## Handing the user a plan or milestone

`plan open` and `milestone open` hand the user a view as `ticket open` does (see the core).

```sh
hacopa plan open "Rollout 1" --project demo --json
hacopa milestone open "Beta 1" --project demo --json
hacopa milestone open 1 --project demo --json
```
