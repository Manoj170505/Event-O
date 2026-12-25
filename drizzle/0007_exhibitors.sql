CREATE TABLE exhibitor_accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  email_verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE exhibitors (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES exhibitor_accounts(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  form_values TEXT NOT NULL CHECK (json_valid(form_values)),
  consent_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
  stall TEXT NOT NULL DEFAULT '',
  starts_on TEXT NOT NULL DEFAULT '',
  ends_on TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (event_id, account_id),
  UNIQUE (event_id, id)
);
--> statement-breakpoint
CREATE INDEX exhibitors_event_status ON exhibitors(event_id, status, created_at);
--> statement-breakpoint
CREATE TABLE exhibitor_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES exhibitor_accounts(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX exhibitor_sessions_account ON exhibitor_sessions(account_id);
--> statement-breakpoint
CREATE TABLE exhibitor_setup_tokens (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES exhibitor_accounts(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  claim_id TEXT,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX exhibitor_setup_account ON exhibitor_setup_tokens(account_id, created_at);
--> statement-breakpoint
CREATE TABLE exhibitor_emails (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES exhibitor_accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed', 'unavailable')),
  created_at TEXT NOT NULL,
  completed_at TEXT
);
--> statement-breakpoint
CREATE INDEX exhibitor_emails_account ON exhibitor_emails(account_id, created_at);
--> statement-breakpoint
CREATE TABLE exhibitor_visits (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  exhibitor_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  visit_day TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  share_contacts INTEGER NOT NULL DEFAULT 0 CHECK (share_contacts IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (exhibitor_id, visitor_id, visit_day),
  FOREIGN KEY (event_id, exhibitor_id) REFERENCES exhibitors(event_id, id) ON DELETE CASCADE,
  FOREIGN KEY (event_id, visitor_id) REFERENCES registrations(event_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX exhibitor_visits_listing ON exhibitor_visits(exhibitor_id, created_at DESC);
