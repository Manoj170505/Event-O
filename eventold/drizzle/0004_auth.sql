CREATE TABLE IF NOT EXISTS eventflow_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('owner', 'staff')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS eventflow_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES eventflow_users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS eventflow_sessions_user_idx ON eventflow_sessions(user_id);
CREATE INDEX IF NOT EXISTS eventflow_sessions_expires_idx ON eventflow_sessions(expires_at);
