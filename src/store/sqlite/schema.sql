-- The project database: one file per project, holding that project only.
-- Times are milliseconds since the Unix epoch, in UTC.
-- The version stamp is PRAGMA user_version, set by the code that applies this file.

-- The project's own record. The database holds exactly one row, so the registry can be rebuilt
-- from the project folders. No column holds a path or anything else specific to one machine.
CREATE TABLE project (
  single_row         INTEGER PRIMARY KEY DEFAULT 1 CHECK (single_row = 1),
  id                 TEXT NOT NULL,
  name               TEXT NOT NULL CHECK (name <> ''),
  startup_page       TEXT NOT NULL DEFAULT 'board' CHECK (startup_page IN ('board', 'docs')),
  -- Null means the user's theme applies.
  theme              TEXT,
  -- The status a new ticket starts in. The reference stops that status being removed.
  starting_status_id INTEGER REFERENCES status (id)
) STRICT;

-- AUTOINCREMENT keeps a removed status's id from being given to a new one.
CREATE TABLE status (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name     TEXT NOT NULL COLLATE NOCASE CHECK (name <> ''),
  category TEXT NOT NULL CHECK (category IN ('backlog', 'unstarted', 'started', 'complete')),
  -- The order statuses are listed in, lowest first.
  position INTEGER NOT NULL,
  -- 1 for Backlog, which cannot be renamed, removed or given another category.
  fixed    INTEGER NOT NULL DEFAULT 0 CHECK (fixed IN (0, 1)),
  CHECK (fixed = 0 OR category = 'backlog')
) STRICT;

CREATE UNIQUE INDEX status_name ON status (name);
CREATE UNIQUE INDEX status_single_fixed ON status (fixed) WHERE fixed = 1;

-- AUTOINCREMENT keeps a deleted ticket's id from being given to a new one.
CREATE TABLE ticket (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL CHECK (title <> ''),
  description TEXT NOT NULL DEFAULT '',
  -- No cascade: removing a status moves its tickets to another status first.
  status_id   INTEGER NOT NULL REFERENCES status (id),
  assignee    TEXT,
  -- The order of tickets: a key compared byte by byte, so a move rewrites one row.
  rank        TEXT NOT NULL UNIQUE,
  created     INTEGER NOT NULL,
  updated     INTEGER NOT NULL,
  -- Changes with every edit of the ticket's fields, so a stale edit can be refused.
  etag        TEXT NOT NULL CHECK (length(etag) = 6 AND etag NOT GLOB '*[^A-Za-z0-9]*')
) STRICT;

CREATE INDEX ticket_status ON ticket (status_id);

-- A ticket's tags, one row per tag. A ticket holds a tag once, whatever its case.
CREATE TABLE ticket_tag (
  ticket_id INTEGER NOT NULL REFERENCES ticket (id) ON DELETE CASCADE,
  tag       TEXT NOT NULL COLLATE NOCASE CHECK (tag <> ''),
  PRIMARY KEY (ticket_id, tag)
) STRICT, WITHOUT ROWID;

CREATE INDEX ticket_tag_by_tag ON ticket_tag (tag, ticket_id);

-- One row per edge: ticket_id depends on depends_on_id. Deleting either ticket removes the edge.
CREATE TABLE ticket_dependency (
  ticket_id     INTEGER NOT NULL REFERENCES ticket (id) ON DELETE CASCADE,
  depends_on_id INTEGER NOT NULL REFERENCES ticket (id) ON DELETE CASCADE,
  PRIMARY KEY (ticket_id, depends_on_id),
  CHECK (ticket_id <> depends_on_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX ticket_dependency_by_depends_on ON ticket_dependency (depends_on_id, ticket_id);
