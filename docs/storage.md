# Storage

Sections refer to each other by name; they may be in a sibling file of `docs/`.

## Database

- Each project has one SQLite database, `projects/<id>/project.db` in the data folder. Its schema is
  `src/store/sqlite/schema.sql`, applied in one transaction when the project is created. The database
  holds no path and nothing else specific to one machine.
- No table holds exactly one row; value rules live in code, not in CHECK constraints. The schema keeps
  structure only: types, NOT NULL, keys, foreign keys and unique indexes. The rules (a status's
  category, an etag's format, a non-empty name) are in `src/core`.
- The project's own id and name and its settings are rows of the `setting` table, under the keys in
  `SETTING` in `src/store/sqlite/database.ts`. A key with no row has its default.
- Services reach a project through the `Store` interface in `src/store/store.ts`;
  `src/store/sqlite/` is the provider behind it. Every method returns a promise
  (`tests/store/store-types.ts` fails the type check otherwise).
- To add a `Store` method: add it to the interface, implement it in `SqliteStore`, and add its cases
  to the contract suite in `tests/store/contract/` (`runStoreContract`), which every provider runs.
  Tests of the SQLite provider alone go in `tests/store/sqlite/`.
- `registry.json`, `settings.json` and a migration's copy of a database are written with
  `writeFileAtomically` in `src/store/atomic-file.ts`: a temporary file in the same folder, then a
  rename.

## The data folder

- It holds `registry.json`, `settings.json`, the `logs/` folder and `projects/<id>/`, each project's
  folder with its `project.db`. A registry write holds `registry.lock` (`lockRegistry()` in
  `src/store/registry.ts`) from its first read to the write.
- Every path in it comes from a builder in `src/store/paths.ts`, which refuses one that leaves it.
  A migration's copy and `registry.lock` are named next to a path that went through that check.

## Writes and concurrency

- Every write goes through `writeTransaction` in `src/store/sqlite/database.ts`, which starts with
  `BEGIN IMMEDIATE`. A transaction that reads and then writes without it fails with `SQLITE_BUSY`
  when other processes write at the same time. Under that lock it checks the version stamp first, so
  a write after another hacopa changed the file fails with `schema-version` and writes nothing. Only
  the creation of a database, whose stamp is 0 until that transaction sets it, skips the check.
- Opening checks the version before anything writes, so a refused database is left unchanged. Then
  it turns on WAL, migrates an older database ("Schema version") and turns on foreign keys. The open
  is retried on `SQLITE_BUSY`, because several processes switching a brand-new file to WAL at once
  get it, and the busy timeout does not cover that.
- A new database gets `auto_vacuum = INCREMENTAL` before the switch to WAL, which writes the first
  page and so fixes the mode. `writeTransaction` ends by keeping 256 free pages for later writes and
  giving the rest back, at most 2,048 a write, so one large delete does not stall its write; the next writes
  reclaim the rest. The mode is not in `schema.sql` and not part of `SCHEMA_VERSION`: a database
  without it works the same and keeps its free pages.
- A write that names a thing (a status, a move target) looks the name up inside its own write
  transaction, never from an earlier read, so a rename by another process cannot redirect it.
- The store keeps times as milliseconds; a `TicketRecord` holds them as ISO 8601 in UTC. A service
  passes the write's time to the store.

## Names

- Names (projects, statuses, tags, milestones, plans, pages, folders) and the assignee filter ignore
  case.
  Every such match is made in code with `sameName` and `foldName` in `src/core/names.ts`, and tags,
  plans, pages and folders sort with `compareNames`. SQLite's `NOCASE` folds only ASCII letters, so
  the `NOCASE` unique indexes are a backstop, never the match.
- SQL may narrow the rows a name lookup reads, and `sameName` decides among them. `NOCASE` finds
  only ASCII names, and `foldName` can take a name outside ASCII to an ASCII one (the Kelvin sign
  to `k`), so a lookup that `NOCASE` narrows also reads every name outside ASCII
  (`pageNamed` in `src/store/sqlite/page-names.ts`).
- Names, ticket titles and assignees are not blank and hold no control character (`checkName`). An
  empty description (of a ticket, a milestone or a plan) or assignee is stored as NULL.

## Tickets

- A write that changes a ticket's fields gives it a new etag (`newEtag` in `src/core/ticket.ts`) and
  sets `updated` to the write's time, or a millisecond after its last value when that is later, so it
  changes on every edit. That includes a status change made by removing the status, a tag rename or
  delete, a milestone rename or delete, and the loss of a dependency when the ticket it named is
  deleted.
- A ticket update checks the etag in the `UPDATE` itself (`WHERE id = ? AND etag = ?`): the etag the
  caller loaded when it passes one, else the one read in the transaction. No changed row is
  `conflict`.
- Ticket ids come from `AUTOINCREMENT`, so a deleted ticket's id is never given again.
- A new ticket's rank is `rankAfter()` of the largest rank (`src/core/rank.ts`), read in its write
  transaction. Every ticket list is ordered by rank, and no record holds the rank.
- `moveTicket` reads the neighbours' ranks in its write transaction and writes only the moved
  ticket's rank, `rankBetween()` of the two. The etag and `updated` stay, so a reorder never
  conflicts with an edit. A ticket already in its place writes nothing. A rank longer than
  `MAX_RANK_LENGTH` rewrites every rank with `evenRanks()` in the same transaction, each row first
  set to a value no rank can be, since the rank is unique row by row.
- A tag is a row of `tag`, created on first use, named ignoring case with its first spelling kept. A
  write that takes a tag off a ticket or deletes a ticket calls `deleteUnusedTags` in the same
  transaction, so no tag outlives its last ticket. `renameTag` and `deleteTag` are an edit of every
  ticket that has the tag (new etag and `updated`), so a stale edit cannot write the old name back.
- Dependencies are rows of `ticket_dependency`, one per edge from a ticket to a ticket it depends on.
  A change is an edit of that ticket only. `addBlocks` and `removeBlocks` write the same rows from
  the other end, so they edit the tickets they name (new etag and `updated`) and not the one the
  write is of; they are changes, not a whole list, so a dependency made elsewhere stays, and
  `checkBlocks` refuses them (`self-block`, `unknown-blocked`, `blocks-cycle`) against the graph as
  the whole write leaves it. `checkDependencies` in `src/core/dependencies.ts` checks the new set
  against the whole graph, read inside the write transaction one ticket at a time as the check
  reaches it, until a long walk reads the rest in one query, and refuses the ticket itself, an id
  that is no ticket and a cycle (`details.rule` `self-dependency`,
  `unknown-dependency`, `cycle`). A cycle's `details.path` is the shortest one, from the ticket along
  what each ticket depends on and back: `[2, 1, 2]`.

## Milestones

- A milestone is a row of `milestone` (`AUTOINCREMENT`, so a deleted id is never given again). Its
  `position` is 0 to n - 1: a new one takes the next position, read in its write transaction, and a
  move or a delete renumbers them all, as statuses are. Its date is `YYYY-MM-DD` text or NULL,
  checked by `storedMilestoneDate` in `src/core/milestone.ts`; it orders nothing.
- A ticket's milestone is `ticket.milestone_id`, NULL for none. A ticket write that names a
  milestone, and a ticket list filtered by one, looks the name up in its own transaction; an unknown
  name is `validation` with the rule `unknown-milestone`.
- A ticket shows its milestone's name, so a rename (`updateMilestone` with a new name) is an edit of
  every ticket in it (new etag and `updated`), as `renameTag` is. `deleteMilestone` clears
  `milestone_id` on its tickets with the same edit, in the same transaction, before it deletes the
  row; the foreign key has no cascade, so a delete that skipped them fails. A date or description
  change or a move touches no ticket.
- A milestone's etag works as a ticket's: `createMilestone` gives one, and `updateMilestone`, the
  one write of the name, the description and the date, gives a new one in the `UPDATE` that checks the etag the
  caller loaded (`WHERE id = ? AND etag = ?`), else the one read in the transaction; no changed row
  is `conflict`. A write that leaves every field as stored writes nothing but still checks the
  caller's etag. A move, a ticket write and a write to another milestone leave it.
- The `tickets` and `complete` counts are read with the milestones, through `progressOf` in `core`;
  nothing stores them.

## Plans

- A plan is a row of `plan` (`AUTOINCREMENT`, so a deleted id is never given again). Its `lanes` is
  a lane kind's name, checked by `checkPlanLanes` in `src/core/plan/record.ts`. Its `filter` is the
  query as the user wrote it, or `NULL` for none, which holds every ticket; a blank one is stored
  as `NULL` (`storedFilter`). The language, its parser, its evaluator and the rewrites are in
  `src/core/plan/filter.ts`. A stored filter always parses: a write parses it before it opens its
  transaction, and one that does not is `validation` with the rule `plan-filter`, `line` and
  `column`.
- The filter names tickets, titles, milestones, tags and assignees by value, with no link rows, so
  a ticket or milestone delete leaves every plan as it is. A record's `missing` lists the ids,
  titles and milestones its filter names that the project lacks, worked out on each read; tags and
  assignees are never missing. A write that gives a filter looks up, in its own transaction, every
  id, title and milestone it names (`checkFilterReferences`): one the project lacks is refused,
  with `field` and, but for a title, which is ticket content, `value`, unless the filter it replaces named it too, so a plan whose filter
  names something deleted since can still be edited.
- A milestone rename and a tag rename call `renameInPlanFilters` in `src/store/sqlite/plan-links.ts`
  in their transaction: every filter value of that field that names the old name, ignoring case, is
  replaced by the new name, quoted, and the rest of the text stays as written. Each plan changed
  gets a new etag, and the rename lists them in `changedPlanIds`.
- A plan's etag works as a milestone's: `createPlan` gives one, and `updatePlan`, the one write of
  the name, the description, the lanes and the filter, gives a new one in the `UPDATE` that checks
  the etag the caller loaded (`WHERE id = ? AND etag = ?`), else the one read in the transaction.
  The caller's etag is checked before every rule that reads the database (a taken name, a filter
  naming what the project lacks), so a stale write is always `conflict`. A write that leaves the
  plan as stored writes nothing but still checks the caller's etag; a filter is the same when its
  text is.
- The etag follows what the record shows, not the counts: a ticket's status change, a ticket edit,
  a move, a delete, and a milestone date change or move leave it.
- The `tickets` and `complete` counts and `missing` are worked out in the same transaction as the
  plans; nothing stores them. Listing plans reads every ticket once, its fields folded once, and
  tests each plan's filter on them in code: SQL cannot fold names as `foldName` does. `getPlan`
  reads every ticket once and returns what `planInput` keeps of them, so the plan, its tickets and
  its outside cards are of one moment.

## Pages and folders

- A page's name is unique in the project and a folder's among its siblings, both ignoring case, and
  each follows the name rules of `checkPageLikeName` in `src/core/page.ts`, the length counted in
  code points. Pages and folders are separate namespaces. The unique index on `folder` is on
  `ifnull(parent_id, 0)`, because a unique index counts NULLs as distinct and would let two
  top-level folders share a name.
- A folder is addressed by its path, the names from the top level down joined by `/`, or by its id;
  `""` is the top level, valid only as the place a page or a folder goes to. `FolderTree` in
  `src/core/folder.ts` resolves paths, gives tree order and refuses a move into a folder's own
  subtree. A write that names a folder reads the whole tree in its own write transaction, so the
  lookup and the cycle check see one moment.
- The tree sorts by name ignoring case; nothing stores an order. In each folder its folders come
  first, then its pages.
- A body write and a rename give the page a new etag and set `updated` as a ticket edit does; the body
  write checks the etag in the `UPDATE`. A move writes `folder_id` alone, and moving or renaming a
  folder touches no page row. An empty body is stored as NULL.
- Deleting a folder deletes the folders and pages below it through `ON DELETE CASCADE`. The delete
  reads what will go, in the same transaction, to return it.
- `page.archived` and `folder.archived` are 1 for an archived row. Archiving or unarchiving a folder
  writes the flag on it and on every folder and page below it in one transaction (a recursive CTE),
  so the column always says what the row is and no reader works it out from the folders above.
  Archiving a page writes it alone; unarchiving a page in an archived folder also moves it to the
  top level, so an archived folder holds only archived rows. A live folder may hold archived pages.
  Archiving touches no etag or `updated`, as a move does not.
- An archived row can be read and deleted and nothing else. Every other write checks the flag in its
  own transaction and fails with `archived`: a body write, rename or move of an archived page or
  folder, a create or move into an archived folder, and a comment thread's create, reply, resolve,
  reopen or delete on an archived page. Unarchiving a folder whose own folder is archived fails the
  same way, naming that folder. Archived rows keep their names, so a `name-taken` they cause says
  `archived` in its message and details.
- `listFolders`, `listPages`, `readAllPages` and `listPageThreads` without a page leave archived rows
  out unless asked; a folder's page count then counts only live pages. Lookups by id, name or path
  see every row, so a link to an archived page resolves.
- `folder.collapsed` is 1 when the TUI's Docs tree shows the folder closed. It is interface state,
  kept on the folder's row so it cannot outlive the folder; `FolderRecord` and the CLI leave it out,
  and `listCollapsedFolders()` and `setFoldersCollapsed()` read and write it.

## Comments

- Page threads live in `page_thread`, their ordered anchors in `page_thread_anchor` (`position` 0 to
  n - 1, `WITHOUT ROWID`), and their messages in `page_comment`. Ticket comments live in
  `ticket_comment`. All three id-bearing tables use `AUTOINCREMENT`, so deleted ids are never
  reused, and `ON DELETE CASCADE` removes threads and comments when their page, folder, thread or
  ticket is deleted.
- `author` is nullable; an empty string is stored as NULL. `listPageThreads` orders by `created ASC,
  id ASC`, and `listTicketComments` orders by `id ASC`.
- `writePageBody` in `src/service/pages.ts` passes a callback that throws on its first attempt, so
  a page with no threads is written in one transaction with no extra reads and `src/core/markdown/`
  is never loaded. The store checks the etag and re-anchors before it writes the body: a conflict
  fails before the callback runs, and the throw, carrying the threads read, ends the transaction
  before any write. The service then parses the body and re-anchors those threads outside the write
  lock (`reanchorAhead`) and writes again. Under the lock the store reads the threads afresh; the
  anchors worked out ahead are stored only for the same threads with the same anchors, and
  otherwise the threads read are re-anchored in that transaction. Unchanged threads are not
  rewritten, and `page_thread.updated` is not touched by re-anchoring.
- `inbox_item` flags one comment for the user: exactly one of `page_comment_id` and
  `ticket_comment_id` is set, a rule `checkInboxTarget()` in `src/core/inbox.ts` checks on read, not
  the schema. Both are `UNIQUE` and cascade, so deleting a comment, thread, ticket or page deletes
  its items. An item holds no author or body: `listInboxItems` reads the comment's. The item is
  inserted in the comment's own write transaction, and its id is the only one an item is addressed
  by, since page and ticket comment ids are separate sequences.
- `read` is a time or NULL. `markInboxItems` changes only the items it turns over, so a read item
  keeps its first read time, and marking takes no thread's `updated` forward. Items on archived
  pages are left out of the list, as their threads are; marking them is not refused.

## Search rows

- `visitSearchRows` reads the text of tickets, pages and comments with `iterate()` inside one read
  transaction and hands each row to a synchronous visitor, so memory holds one row, not the
  project. Never `.all()` over text here, and never an async iterator: it would hold the
  transaction open across awaits.

## Schema version

- The version stamp is `PRAGMA user_version`, and the code's copy is `SCHEMA_VERSION` in
  `src/store/sqlite/database.ts`: `BASELINE_VERSION`, the first release's schema, raised by each
  step of `MIGRATIONS` in `src/store/sqlite/migrations.ts`. `schema.sql` is the current schema,
  which a new database gets whole.
- A change to `schema.sql` adds the step that makes the same change to an existing database, one
  version up, in the same commit. Released databases reach every user's machine through upgrades, so
  a step is never edited once released; a mistake is fixed by another step.
- `tests/fixtures/databases/` holds a database from every released version, made by that release
  with rows in every table, and `RELEASED` in `tests/store/sqlite/migrations.test.ts` lists them.
  The test opens each and compares the result with a fresh database's columns, keys, indexes, table
  options (`STRICT`, `WITHOUT ROWID`, `AUTOINCREMENT`) and triggers, so a change to `schema.sql`
  without its step fails. A release that raises the version adds its file and row, and the file's
  import to `RELEASED_DATABASES` in `scripts/smoke-binary.ts`, which opens each with the built
  binary (a test checks the list against the folder); a file there never changes.
- Opening an older database migrates it under the write lock, in one transaction: a copy of the
  file first, next to it (`project-v<version>-<time>.db`, rollback-journal mode, so it opens alone),
  then each later step with foreign keys off, each followed by its stamp, `foreign_key_check` and
  a check that no foreign key names a missing table (`foreign_key_check` passes such a key while no
  row uses it). A failure rolls every step back and keeps the copy, and fails with `unexpected`,
  naming the step and the copy, whatever the step threw; the step's error is its `cause`, whose
  stack the log keeps. The copy is kept after a success too. Processes that open the database at
  once migrate it once: each reads the stamp again under the lock.
- A copy is put back by hand, with every hacopa process stopped: remove `project.db-wal` and
  `project.db-shm`, then copy the file over `project.db`. SQLite replays a `-wal` left beside a
  restored file into it, which corrupts it. The site's Data and privacy page tells users the same;
  hacopa has no restore command.
- A step runs inside that transaction, so it cannot change `foreign_keys` or `journal_mode` or run
  `VACUUM`. A table rebuild goes through `rebuildTable()` in `src/store/sqlite/rebuild.ts`, never
  hand-written SQL. Its `CREATE TABLE` names the table, and any reference to itself, by the table's
  own name. It keeps the table's `sqlite_sequence` value, which dropping the old table would lower
  to the highest remaining id, so a deleted id is still never given again, and it creates the
  table's indexes and triggers again unless the step gives their replacements. Bun's SQLite has
  `legacy_alter_table` on, so a hand-written rename of a `<table>_new` leaves a reference to itself
  naming `<table>_new`.
- A database newer than `SCHEMA_VERSION` is refused with `schema-version` and a message to upgrade
  hacopa; one stamped below the baseline (0 is a file whose creation has not committed) with a
  message to recreate the project.
- `checkProjectSchema()` in `src/service/schema.ts` reads the open connection's stamp and fails with
  `schema-version` when another hacopa has changed it. It reads nothing else.
- A store call that fails with an SQLite error reads the stamp again and fails with
  `schema-version` when it is not this hacopa's (`stampChecked()` in
  `src/store/sqlite/sqlite-store.ts`, around every method of the store the provider returns), so
  a read that meets a table or column a newer hacopa changed after the open is reported as that.
  With the stamp unchanged, the SQLite error stays as it is.
