CREATE TABLE notification_logs (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  status TEXT NOT NULL CHECK (status IN ('processing', 'sent', 'failed')),
  created_at TEXT NOT NULL,
  completed_at TEXT,
  provider_message_id TEXT,
  FOREIGN KEY (event_id, visitor_id) REFERENCES registrations(event_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint

CREATE INDEX notifications_visitor_channel_idx ON notification_logs(event_id, visitor_id, channel);
