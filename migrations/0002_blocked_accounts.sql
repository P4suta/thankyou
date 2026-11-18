-- A GitHub account that the operator stopped from using the service.
-- The row names the account and no maker, so it stays when the maker's row goes and a deleted account can't start over.
CREATE TABLE blocked_accounts (
  github_user_id INTEGER PRIMARY KEY,
  created_at INTEGER NOT NULL
);
