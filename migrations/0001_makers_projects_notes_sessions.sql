-- Timestamps are milliseconds since the Unix epoch.

-- GitHub's numeric user id identifies a maker; the login can change, so each sign-in refreshes it.
-- A link names a maker by login, so `github_login` is empty once GitHub reports that login for another account.
CREATE TABLE makers (
  id TEXT PRIMARY KEY,
  github_user_id INTEGER NOT NULL UNIQUE,
  github_login TEXT,
  login_checked_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- GitHub reads logins without regard to case, so one login in any spelling names one maker.
CREATE UNIQUE INDEX makers_login ON makers (lower(github_login));

-- A project is what a sender thanks its maker for; `suspended` is the operator's stop.
-- A maker chooses the slug, and two makers may choose the same one.
-- The pair (id, maker_id) is unique so that a note can name both and can't name a maker other than the project's.
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  maker_id TEXT NOT NULL REFERENCES makers(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('accepting', 'suspended')),
  created_at INTEGER NOT NULL,
  UNIQUE (id, maker_id),
  UNIQUE (maker_id, slug)
);

CREATE INDEX projects_maker ON projects (maker_id, created_at);

-- A note holds nothing about its sender beyond the text and the name the sender chose to type.
-- `submission` is the value its form carried, so a repeated post stays one note.
-- Erasing empties `text` and sets `erased_at`; the row stays while the project's hourly cap still counts it, and the daily cleanup removes it afterwards.
-- `screening` holds what a decision model found; a flagged note still reaches its maker, folded.
CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  maker_id TEXT NOT NULL,
  text TEXT NOT NULL,
  sender_name TEXT,
  submission TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  erased_at INTEGER,
  screening TEXT NOT NULL DEFAULT 'unscreened' CHECK (screening IN ('unscreened', 'clean', 'flagged')),
  FOREIGN KEY (project_id, maker_id) REFERENCES projects(id, maker_id) ON DELETE CASCADE
);

CREATE INDEX notes_by_project ON notes (project_id, created_at DESC, id DESC);

-- The cookie carries a random id, and `id_hash` holds only its SHA-256 digest.
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  maker_id TEXT NOT NULL REFERENCES makers(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX sessions_maker ON sessions (maker_id);
