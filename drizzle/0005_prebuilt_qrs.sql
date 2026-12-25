CREATE TABLE prebuilt_qrs (
  token TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  batch_id TEXT NOT NULL,
  batch_index INTEGER NOT NULL,
  visitor_id TEXT,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'assigned', 'void')),
  assigned_at TEXT,
  assigned_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (event_id, number),
  UNIQUE (event_id, batch_id, batch_index),
  UNIQUE (event_id, visitor_id),
  FOREIGN KEY (event_id, visitor_id) REFERENCES registrations(event_id, id) ON DELETE RESTRICT,
  CHECK ((status = 'assigned' AND visitor_id IS NOT NULL) OR (status <> 'assigned' AND visitor_id IS NULL))
);
--> statement-breakpoint
CREATE INDEX prebuilt_qrs_event_status ON prebuilt_qrs(event_id, status, number);
--> statement-breakpoint
CREATE TABLE qr_print_jobs (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE qr_print_items (
  job_id TEXT NOT NULL REFERENCES qr_print_jobs(id) ON DELETE CASCADE,
  token TEXT NOT NULL REFERENCES prebuilt_qrs(token) ON DELETE CASCADE,
  PRIMARY KEY (job_id, token)
);
--> statement-breakpoint
CREATE INDEX qr_print_items_token ON qr_print_items(token);
