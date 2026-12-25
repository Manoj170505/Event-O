CREATE TABLE qr_print_templates (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  format TEXT NOT NULL CHECK (format IN ('qr', 'wristband', 'card')),
  settings TEXT NOT NULL CHECK (json_valid(settings)),
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (event_id, format)
);
