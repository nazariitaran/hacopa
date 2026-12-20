# Storage

Storage invariants, concurrency rules, and migration mechanics. See [`architecture.md`](./architecture.md)
for the `ProjectHandle` / `Store` boundary.

## Database and data folder

- Each project lives in `projects/<id>/project.db` inside the data folder (`~/.hacopa` or
  `HACOPA_HOME`), alongside `registry.json`, `registry.lock`, `settings.json`, `update-check.json`,
  and `logs/`.
  `project.db` holds no paths or machine-specific state; project metadata and settings live in the
  `setting` table (`SETTING` in `src/store/sqlite/database.ts`).
- `src/store/sqlite/schema.sql` keeps structure only (types, `NOT NULL`, keys, foreign keys, unique
  indexes). Value rules live in `src/core/`, never in `CHECK` constraints.
- Services talk only to the async `Store` interface (`src/store/store.ts`, enforced by
  `tests/store/store-types.ts`). New methods go on `Store`, in `SqliteStore`, and in the shared
  contract suite `tests/store/contract/` (`runStoreContract`); SQLite-specific tests live in
  `tests/store/sqlite/`.
- `registry.json`, `settings.json`, `update-check.json`, and pre-migration database backups are written via
  `writeFileAtomically` (`src/store/atomic-file.ts`: temp file in same directory, then rename).
- Every path inside the data folder is built through `src/store/paths.ts`, which rejects traversal
  outside it. Registry mutations hold a POSIX lock on `registry.lock` (`lockRegistry()` in
  `src/store/registry.ts`) from first read through write.
- Directory lookup falls back to a linked git worktree's main checkout via `src/store/worktree.ts`,
  reading `.git` and `commondir` directly without spawning `git`.

## Writes and concurrency

- Every write runs inside `writeTransaction` (`src/store/sqlite/database.ts`) using `BEGIN IMMEDIATE`
  (a read-then-write transaction without it hits `SQLITE_BUSY` under concurrent writers). Under the
  write lock it verifies `PRAGMA user_version` first — throwing `schema-version` without writing if
  another hacopa upgraded the file. Only initial database creation (stamp `0`) skips that check.
- Opening a database checks the version stamp before any write (leaving refused files untouched),
  switches to WAL, migrates older versions, and enables `PRAGMA foreign_keys = ON`. Open retries on
  `SQLITE_BUSY` because concurrent processes enabling WAL on a fresh database fail outside the busy
  timeout.
- Fresh databases set `auto_vacuum = INCREMENTAL` before entering WAL (which writes page 1 and fixes
  the mode). Each `writeTransaction` keeps 256 free pages and reclaims at most 2,048, avoiding stalls
  after large deletes. This mode is not part of `schema.sql` or `SCHEMA_VERSION`.
- Any write that addresses a named entity (status, milestone, folder, move target) resolves that name
  inside its own write transaction — never from an earlier read — so concurrent renames cannot
  redirect it.
- Timestamps are stored as integer milliseconds supplied by the service layer; `TicketRecord` exposes
  them as UTC ISO 8601 strings.

## Names

- All entity names and assignee filters match case-insensitively in code via `sameName` / `foldName`
  and sort via `compareNames` (`src/core/names.ts`). SQLite's `NOCASE` folds ASCII only, so `NOCASE`
  unique indexes are a backstop, never the authoritative match.
- Because `foldName` can fold non-ASCII characters into ASCII (e.g., Kelvin sign `K` → `k`), any SQL
  query narrowed with `NOCASE` must also scan non-ASCII rows (`pageNamed` in
  `src/store/sqlite/page-names.ts`).
- Names, titles, and assignees reject blank strings and control characters (`checkName`). Empty
  optional text (descriptions, assignees, page bodies, comment authors) is stored as `NULL`.

## Entity storage invariants

- **Tickets, tags, and dependencies**:
  - `AUTOINCREMENT` on `ticket` prevents reusing deleted ids.
  - Every field change rotates `etag` (`newEtag`) and advances `updated` monotonically (at least
    `previous + 1 ms`), including indirect edits from removing a status, renaming/deleting a tag or
    milestone, or deleting a dependency target. Updates enforce optimistic concurrency inside SQL
    (`WHERE id = ? AND etag = ?`; 0 rows → `conflict`).
  - Reordering (`moveTicket`) updates only `rank` and leaves `etag`/`updated` untouched so reorders
    never conflict with edits. When a rank exceeds `MAX_RANK_LENGTH`, all ranks rebalance via
    `evenRanks()` in the same transaction using an intermediate non-rank placeholder pass because
    `rank` is unique row by row.
  - Unused tags are pruned inside the same transaction via `deleteUnusedTags`.
  - `addBlocks`/`removeBlocks` edit the named blocked tickets (rotating their etags, not the subject's)
    and validate against the resulting graph (`checkBlocks`). `checkDependencies` walks the graph
    lazily inside the write transaction, batch-loading on long walks, and reports the shortest cycle.
- **Milestones**: `AUTOINCREMENT` ids, dense `position` (`0..n-1`) renumbered on move/delete.
  Optimistic `etag` check runs in `UPDATE` even on no-op writes. Renaming edits every ticket in the
  milestone; deleting clears `ticket.milestone_id` (no FK cascade) and edits those tickets in the same
  transaction. Progress counts (`progressOf`) are computed on read, never stored.
- **Plans**: `AUTOINCREMENT` ids. Filters parse before opening a transaction (`validation`, rule
  `plan-filter`); references are verified in-transaction (`checkFilterReferences`) unless already
  present in the replaced filter so stale plans remain editable. Milestone and tag renames rewrite
  matching filter terms via `renameInPlanFilters` (`src/store/sqlite/plan-links.ts`) and rotate
  affected plan etags (`changedPlanIds`). Caller `etag` is checked before DB-dependent validation so
  stale writes always return `conflict`. Counts and `missing` are computed in code over a single
  ticket scan per read (`foldName`).
- **Pages and folders**:
  - Separate namespaces; folder uniqueness uses an index on `ifnull(parent_id, 0)` because SQLite
    treats `NULL`s as distinct in unique indexes.
  - Folder writes load the entire `FolderTree` (`src/core/entities/folder.ts`) inside the write
    transaction so path resolution and cycle checks see one consistent snapshot. Folder deletion
    reads doomed rows in-transaction before cascading via `ON DELETE CASCADE`.
  - Archiving/unarchiving a folder updates its entire subtree via recursive CTE so `archived` is
    always self-contained. Unarchiving a page inside an archived folder moves it to top level
    (archived folders never hold live rows). Archiving does not touch `etag` or `updated`. Archived
    rows allow only reads and deletes (other writes fail with `archived`) while keeping their names
    reserved (`name-taken` notes `archived`).
  - `folder.collapsed` is TUI-only tree state stored on the folder row so it cannot outlive the
    folder (`listCollapsedFolders` / `setFoldersCollapsed`); CLI and `FolderRecord` omit it.
- **Comments and inbox**:
  - `page_thread`, `page_comment`, and `ticket_comment` use `AUTOINCREMENT` and `ON DELETE CASCADE`;
    `page_thread_anchor` is `WITHOUT ROWID`.
  - `writePageBody` (`src/service/pages.ts`) uses a two-phase re-anchor: on the first attempt it
    checks the etag and throws with existing threads before writing, so pages without threads finish
    in one transaction without loading `src/core/markdown/`. When threads exist, the service parses
    and re-anchors outside the write lock (`reanchorAhead`), then writes under the lock only if the
    threads/anchors are unchanged (otherwise re-anchoring in-transaction). Re-anchoring never updates
    `page_thread.updated`.
  - `inbox_item` enforces XOR between `page_comment_id` and `ticket_comment_id` in code
    (`checkInboxTarget()`), with `UNIQUE` + `ON DELETE CASCADE` on both. `markInboxItems` preserves
    the first `read` timestamp and never advances `page_thread.updated`.

## Search rows

- `visitSearchRows` streams ticket, page, and comment text via synchronous `iterate()` inside one read
  transaction so memory holds one row at a time. Never use `.all()` over body text here, and never
  use an async iterator (it would hold the SQLite transaction open across awaits).

## Schema version and migrations

- `PRAGMA user_version` tracks the database version against `SCHEMA_VERSION` (`BASELINE_VERSION` +
  `MIGRATIONS.length` in `src/store/sqlite/database.ts` and `migrations.ts`). Any edit to `schema.sql`
  must add a matching migration step in the same commit. Released steps and
  `tests/fixtures/databases/` fixtures never change (`RELEASED` in `migrations.test.ts` compares every
  upgraded fixture's columns, keys, indexes, `STRICT`/`WITHOUT ROWID`/`AUTOINCREMENT` options, and
  triggers against a fresh DB; `RELEASED_DATABASES` in `scripts/smoke-binary.ts` tests them in the
  compiled binary).
- Opening an older database migrates under the write lock in one transaction (re-checking the stamp
  under the lock so concurrent opens migrate once): first writes a standalone rollback-journal backup
  (`project-v<version>-<time>.db`), then applies each step with foreign keys off, stamps each version,
  and runs `foreign_key_check` plus a check that no foreign key references a missing table. Failures
  roll back cleanly and throw `unexpected` (wrapping the step error as `cause`); the backup is kept
  on both success and failure.
- **Manual restore**: stop all hacopa processes, delete `project.db-wal` and `project.db-shm`, then
  copy the backup over `project.db`. Leaving `-wal` beside a restored file causes SQLite to replay
  stale frames and corrupt the database.
- Migration steps run inside a transaction (no `VACUUM`, `foreign_keys`, or `journal_mode` changes).
  Table rebuilds must go through `rebuildTable()` (`src/store/sqlite/rebuild.ts`): it preserves
  `sqlite_sequence` (preventing deleted-id reuse), recreates indexes/triggers, and avoids Bun SQLite's
  `legacy_alter_table` pitfall where renaming `<table>_new` corrupts self-referential foreign keys.
- Databases newer than `SCHEMA_VERSION` fail with `schema-version`; databases below baseline fail with
  a recreate message. Mid-session upgrades by another process are caught by `checkProjectSchema()`
  (`src/service/projects.ts`) and `stampChecked()` wrapping every `SqliteStore` method.
