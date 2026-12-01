CREATE TABLE app_flags (
  key TEXT PRIMARY KEY
);
--> statement-breakpoint

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'active', 'closed', 'inactive', 'archived')),
  starts_on TEXT,
  ends_on TEXT,
  settings TEXT NOT NULL CHECK (json_valid(settings)),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint

CREATE TABLE registrations (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  token TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  email TEXT NOT NULL,
  category TEXT NOT NULL,
  phone_claim TEXT,
  email_claim TEXT,
  form_values TEXT NOT NULL CHECK (json_valid(form_values)),
  consent_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (event_id, id),
  UNIQUE (event_id, phone_claim),
  UNIQUE (event_id, email_claim)
);
--> statement-breakpoint

CREATE INDEX registrations_event_created_idx ON registrations(event_id, created_at DESC);
CREATE INDEX registrations_event_name_idx ON registrations(event_id, name COLLATE NOCASE);
CREATE INDEX registrations_event_phone_idx ON registrations(event_id, mobile);
--> statement-breakpoint

CREATE TABLE attendance (
  event_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  attendance_day TEXT NOT NULL,
  event_day TEXT NOT NULL,
  attempt_id TEXT NOT NULL UNIQUE,
  checked_at TEXT NOT NULL,
  captured_at TEXT,
  actor_id TEXT NOT NULL,
  desk TEXT NOT NULL,
  PRIMARY KEY (event_id, visitor_id, attendance_day),
  FOREIGN KEY (event_id, visitor_id) REFERENCES registrations(event_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint

CREATE INDEX attendance_event_date_idx ON attendance(event_id, event_day, visitor_id);
--> statement-breakpoint

CREATE TABLE scan_logs (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  visitor_id TEXT,
  event_day TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('verified', 'duplicate', 'invalid', 'wrong_event', 'cancelled')),
  scanned_at TEXT NOT NULL,
  captured_at TEXT,
  actor_id TEXT NOT NULL,
  desk TEXT NOT NULL,
  FOREIGN KEY (event_id, visitor_id) REFERENCES registrations(event_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint

CREATE INDEX scan_logs_event_outcome_idx ON scan_logs(event_id, outcome, event_day);
--> statement-breakpoint

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  visitor_id TEXT,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (event_id, visitor_id) REFERENCES registrations(event_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint

CREATE TABLE request_quota (
  scope TEXT NOT NULL,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (scope, window)
);
--> statement-breakpoint

CREATE INDEX request_quota_window_idx ON request_quota(window);
