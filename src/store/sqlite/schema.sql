-- The project database: one file per project, holding that project only.
-- The schema keeps structure only. Rules about values (a status's category, an etag's format) are
-- checked in code.
-- Times are milliseconds since the Unix epoch, in UTC.
-- The version stamp is PRAGMA user_version, set by the code that applies this file.

-- The project's own id and name, so the registry can be rebuilt from the project folders, and its
-- settings. A missing setting has its default. No value is a path or specific to one machine.
CREATE TABLE setting (
  key   TEXT NOT NULL PRIMARY KEY,
  value TEXT NOT NULL
) STRICT, WITHOUT ROWID;

-- AUTOINCREMENT keeps a removed status's id from being given to a new one.
CREATE TABLE status (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL COLLATE NOCASE UNIQUE,
  category    TEXT NOT NULL,
  -- The order statuses are listed in, lowest first.
  position    INTEGER NOT NULL,
  -- 1 for Backlog, which cannot be renamed, removed or given another category.
  is_fixed    INTEGER NOT NULL DEFAULT 0,
  -- 1 for the status a new ticket starts in.
  is_starting INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE UNIQUE INDEX status_single_fixed ON status (is_fixed) WHERE is_fixed = 1;
CREATE UNIQUE INDEX status_single_starting ON status (is_starting) WHERE is_starting = 1;

-- AUTOINCREMENT keeps a deleted milestone's id from being given to a new one.
CREATE TABLE milestone (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name     TEXT NOT NULL COLLATE NOCASE UNIQUE,
  -- NULL when the milestone has none.
  description TEXT,
  -- The order milestones are listed in, lowest first.
  position INTEGER NOT NULL,
  -- A calendar day as YYYY-MM-DD; NULL when the milestone has none.
  date     TEXT,
  -- Changes with every rename, description and date change, so a stale write can be refused.
  etag     TEXT NOT NULL
) STRICT;

-- AUTOINCREMENT keeps a deleted ticket's id from being given to a new one.
CREATE TABLE ticket (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  description  TEXT,
  -- No cascade: removing a status moves its tickets to another status first.
  status_id    INTEGER NOT NULL REFERENCES status (id),
  assignee     TEXT,
  -- NULL when the ticket is in no milestone. No cascade: deleting a milestone clears it from its
  -- tickets first, each an edit.
  milestone_id INTEGER REFERENCES milestone (id),
  -- The order of tickets: a key compared byte by byte, so a move rewrites one row. Unique, because
  -- the order must be total and no key fits between two equal keys.
  rank         TEXT NOT NULL UNIQUE,
  created      INTEGER NOT NULL,
  updated      INTEGER NOT NULL,
  -- Changes with every edit of the ticket's fields, so a stale edit can be refused.
  etag         TEXT NOT NULL
) STRICT;

CREATE INDEX ticket_status ON ticket (status_id);
CREATE INDEX ticket_milestone ON ticket (milestone_id);

-- A tag is created on first use and deleted when no ticket uses it. A rename is one row.
CREATE TABLE tag (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE
) STRICT;

-- No cascade on tag_id: a tag is deleted only once no ticket uses it.
CREATE TABLE ticket_tag (
  ticket_id INTEGER NOT NULL REFERENCES ticket (id) ON DELETE CASCADE,
  tag_id    INTEGER NOT NULL REFERENCES tag (id),
  PRIMARY KEY (ticket_id, tag_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX ticket_tag_by_tag ON ticket_tag (tag_id, ticket_id);

-- One row per edge: ticket_id depends on depends_on_id. Deleting either ticket removes the edge.
CREATE TABLE ticket_dependency (
  ticket_id     INTEGER NOT NULL REFERENCES ticket (id) ON DELETE CASCADE,
  depends_on_id INTEGER NOT NULL REFERENCES ticket (id) ON DELETE CASCADE,
  PRIMARY KEY (ticket_id, depends_on_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX ticket_dependency_by_depends_on ON ticket_dependency (depends_on_id, ticket_id);

-- AUTOINCREMENT keeps a deleted folder's id from being given to a new one. Deleting a folder
-- deletes the folders below it, and their pages through page.folder_id.
CREATE TABLE folder (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  -- NULL at the top level.
  parent_id INTEGER REFERENCES folder (id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  -- 1 when the Docs tree shows the folder closed.
  collapsed INTEGER NOT NULL DEFAULT 0,
  -- 1 when archived. Archiving or unarchiving a folder writes every folder and page below it too.
  archived  INTEGER NOT NULL DEFAULT 0
) STRICT;

-- A name is unique among its siblings. A unique index counts NULLs as distinct, so the top level,
-- whose parent is NULL, is indexed as parent 0, which no folder id is.
CREATE UNIQUE INDEX folder_sibling_name ON folder (ifnull(parent_id, 0), name COLLATE NOCASE);
CREATE INDEX folder_parent ON folder (parent_id);

-- AUTOINCREMENT keeps a deleted page's id from being given to a new one.
CREATE TABLE page (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  -- NULL at the top level.
  folder_id INTEGER REFERENCES folder (id) ON DELETE CASCADE,
  -- Unique in the project, whichever folder holds the page, since a link names the page alone.
  name      TEXT NOT NULL COLLATE NOCASE UNIQUE,
  -- NULL when the page is empty.
  body      TEXT,
  created   INTEGER NOT NULL,
  updated   INTEGER NOT NULL,
  -- Changes with every body write and rename, so a stale write can be refused.
  etag      TEXT NOT NULL,
  -- 1 when archived.
  archived  INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE INDEX page_folder ON page (folder_id);

-- AUTOINCREMENT keeps a deleted thread's id from being given to a new one.
CREATE TABLE page_thread (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id  INTEGER NOT NULL REFERENCES page (id) ON DELETE CASCADE,
  resolved INTEGER NOT NULL DEFAULT 0,
  created  INTEGER NOT NULL,
  updated  INTEGER NOT NULL
) STRICT;

CREATE INDEX page_thread_page ON page_thread (page_id);

-- Ordered anchors of a page thread; position is 0 to n - 1.
CREATE TABLE page_thread_anchor (
  thread_id   INTEGER NOT NULL REFERENCES page_thread (id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  segment_key TEXT NOT NULL,
  start       INTEGER NOT NULL,
  end         INTEGER NOT NULL,
  quote       TEXT NOT NULL,
  prefix      TEXT NOT NULL,
  suffix      TEXT NOT NULL,
  detached    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (thread_id, position)
) STRICT, WITHOUT ROWID;

-- AUTOINCREMENT keeps a deleted page comment's id from being given to a new one.
CREATE TABLE page_comment (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL REFERENCES page_thread (id) ON DELETE CASCADE,
  author    TEXT,
  body      TEXT NOT NULL,
  created   INTEGER NOT NULL
) STRICT;

CREATE INDEX page_comment_thread ON page_comment (thread_id, id);

-- AUTOINCREMENT keeps a deleted ticket comment's id from being given to a new one.
CREATE TABLE ticket_comment (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES ticket (id) ON DELETE CASCADE,
  author    TEXT,
  body      TEXT NOT NULL,
  created   INTEGER NOT NULL
) STRICT;

CREATE INDEX ticket_comment_ticket ON ticket_comment (ticket_id, id);

-- AUTOINCREMENT keeps a deleted plan's id from being given to a new one.
CREATE TABLE plan (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  name  TEXT NOT NULL COLLATE NOCASE UNIQUE,
  -- NULL when the plan has none.
  description TEXT,
  -- The lane kind the plan's layout splits its tickets by.
  lanes TEXT NOT NULL,
  -- Changes with every write that changes what the plan shows, so a stale write can be refused.
  etag  TEXT NOT NULL
) STRICT;

-- A ticket in one of a plan's lists: included is 1 for the include list, 0 for the exclude list.
-- The key allows one row per plan and ticket, so no ticket is in both lists of a plan.
CREATE TABLE plan_ticket (
  plan_id   INTEGER NOT NULL REFERENCES plan (id) ON DELETE CASCADE,
  -- No cascade: deleting a ticket gives the plans that list it new etags and removes its rows
  -- first.
  ticket_id INTEGER NOT NULL REFERENCES ticket (id),
  included  INTEGER NOT NULL,
  PRIMARY KEY (plan_id, ticket_id)
) STRICT, WITHOUT ROWID;

-- Finds the plans that list a ticket, for a ticket delete and its foreign key check.
CREATE INDEX plan_ticket_by_ticket ON plan_ticket (ticket_id);

-- A milestone in one of a plan's lists, as plan_ticket holds a ticket. It holds the id, so a
-- rename shows in the plan.
CREATE TABLE plan_milestone (
  plan_id      INTEGER NOT NULL REFERENCES plan (id) ON DELETE CASCADE,
  -- No cascade: deleting a milestone gives the plans that list it new etags and removes its rows
  -- first.
  milestone_id INTEGER NOT NULL REFERENCES milestone (id),
  included     INTEGER NOT NULL,
  PRIMARY KEY (plan_id, milestone_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX plan_milestone_by_milestone ON plan_milestone (milestone_id);
