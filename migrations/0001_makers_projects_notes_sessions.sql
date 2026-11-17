-- Timestamps are milliseconds since the Unix epoch.

-- GitHub's numeric user id identifies a maker; the login can change, so each sign-in refreshes it.
CREATE TABLE makers (
  id TEXT PRIMARY KEY,
  github_user_id INTEGER NOT NULL UNIQUE,
  github_login TEXT NOT NULL,
  login_checked_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
