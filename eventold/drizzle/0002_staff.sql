CREATE TABLE IF NOT EXISTS eventflow_staff (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('event_admin', 'desk')),
  events TEXT NOT NULL,
  invite_hash TEXT UNIQUE,
  invite_expires_at TEXT,
  user_id TEXT UNIQUE,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  claimed_at TEXT,
  revoked_at TEXT
);
