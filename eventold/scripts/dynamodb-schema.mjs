// Single source of truth for all 22 EventFlow DynamoDB tables, keys, GSIs,
// sparse-key omission rules, and SQLite column defaults.

export const DDB_TABLES = [
  {
    sql: '_local_migrations',
    ddb: 'eventflow_local_migrations',
    pk: { name: 'name', type: 'S' },
    gsis: [],
    sparseKeys: [],
    defaults: {},
  },
  {
    sql: 'app_flags',
    ddb: 'eventflow_app_flags',
    pk: { name: 'key', type: 'S' },
    gsis: [],
    sparseKeys: [],
    defaults: {},
  },
  {
    sql: 'events',
    ddb: 'eventflow_events',
    pk: { name: 'id', type: 'S' },
    gsis: [{ name: 'slug-index', pk: { name: 'slug', type: 'S' } }],
    sparseKeys: [],
    defaults: { starts_on: null, ends_on: null, revision: 1 },
  },
  {
    sql: 'registrations',
    ddb: 'eventflow_registrations',
    pk: { name: 'id', type: 'S' },
    gsis: [
      { name: 'token-index', pk: { name: 'token', type: 'S' } },
      { name: 'event_id-created_at-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'created_at', type: 'S' } },
      { name: 'event_id-mobile-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'mobile', type: 'S' } },
      { name: 'event_id-email-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'email', type: 'S' } },
    ],
    sparseKeys: ['mobile', 'email'],
    defaults: {
      mobile: '',
      whatsapp: '',
      email: '',
      category: '',
      phone_claim: null,
      email_claim: null,
      status: 'active',
      revision: 1,
    },
  },
  {
    sql: 'attendance',
    ddb: 'eventflow_attendance',
    pk: { name: 'event_id', type: 'S' },
    sk: { name: 'visitor_attendance_key', type: 'S', derive: (r) => `${r.visitor_id}#${r.attendance_day}` },
    gsis: [{ name: 'attempt_id-index', pk: { name: 'attempt_id', type: 'S' } }],
    sparseKeys: [],
    defaults: { captured_at: null },
  },
  {
    sql: 'scan_logs',
    ddb: 'eventflow_scan_logs',
    pk: { name: 'id', type: 'S' },
    gsis: [{ name: 'event_id-scanned_at-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'scanned_at', type: 'S' } }],
    sparseKeys: [],
    defaults: { visitor_id: null, captured_at: null },
  },
  {
    sql: 'audit_logs',
    ddb: 'eventflow_audit_logs',
    pk: { name: 'id', type: 'S' },
    gsis: [{ name: 'event_id-created_at-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'created_at', type: 'S' } }],
    sparseKeys: [],
    defaults: { visitor_id: null },
  },
  {
    sql: 'request_quota',
    ddb: 'eventflow_request_quota',
    pk: { name: 'scope', type: 'S' },
    sk: { name: 'window', type: 'N' },
    gsis: [],
    sparseKeys: [],
    defaults: { count: 0 },
  },
  {
    sql: 'eventflow_staff',
    ddb: 'eventflow_staff',
    pk: { name: 'id', type: 'S' },
    gsis: [
      { name: 'user_id-index', pk: { name: 'user_id', type: 'S' } },
      { name: 'invite_hash-index', pk: { name: 'invite_hash', type: 'S' } },
    ],
    sparseKeys: ['user_id', 'invite_hash'],
    defaults: { invite_hash: null, invite_expires_at: null, user_id: null, active: 1, claimed_at: null, revoked_at: null },
  },
  {
    sql: 'notification_logs',
    ddb: 'eventflow_notification_logs',
    pk: { name: 'id', type: 'S' },
    gsis: [{ name: 'event_id-visitor_id-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'visitor_id', type: 'S' } }],
    sparseKeys: [],
    defaults: { completed_at: null, provider_message_id: null },
  },
  {
    sql: 'eventflow_users',
    ddb: 'eventflow_users',
    pk: { name: 'id', type: 'S' },
    gsis: [{ name: 'email-index', pk: { name: 'email', type: 'S' } }],
    sparseKeys: [],
    defaults: { role: 'staff' },
  },
  {
    sql: 'eventflow_sessions',
    ddb: 'eventflow_sessions',
    pk: { name: 'token_hash', type: 'S' },
    gsis: [{ name: 'user_id-index', pk: { name: 'user_id', type: 'S' } }],
    sparseKeys: [],
    defaults: {},
  },
  {
    sql: 'prebuilt_qrs',
    ddb: 'eventflow_prebuilt_qrs',
    pk: { name: 'token', type: 'S' },
    gsis: [
      { name: 'event_id-number-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'number', type: 'N' } },
      { name: 'event_id-batch_id-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'batch_id', type: 'S' } },
      { name: 'event_id-visitor_id-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'visitor_id', type: 'S' } },
    ],
    sparseKeys: ['visitor_id'],
    defaults: { visitor_id: null, status: 'available', assigned_at: null, assigned_by: null },
  },
  {
    sql: 'qr_print_jobs',
    ddb: 'eventflow_qr_print_jobs',
    pk: { name: 'id', type: 'S' },
    gsis: [{ name: 'event_id-created_at-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'created_at', type: 'S' } }],
    sparseKeys: [],
    defaults: {},
  },
  {
    sql: 'qr_print_items',
    ddb: 'eventflow_qr_print_items',
    pk: { name: 'job_id', type: 'S' },
    sk: { name: 'token', type: 'S' },
    gsis: [{ name: 'token-index', pk: { name: 'token', type: 'S' } }],
    sparseKeys: [],
    defaults: {},
  },
  {
    sql: 'qr_print_templates',
    ddb: 'eventflow_qr_print_templates',
    pk: { name: 'event_id', type: 'S' },
    sk: { name: 'format', type: 'S' },
    gsis: [],
    sparseKeys: [],
    defaults: { revision: 1 },
  },
  {
    sql: 'exhibitor_accounts',
    ddb: 'eventflow_exhibitor_accounts',
    pk: { name: 'id', type: 'S' },
    gsis: [
      { name: 'email-index', pk: { name: 'email', type: 'S' } },
      { name: 'username-index', pk: { name: 'username', type: 'S' } },
    ],
    sparseKeys: [],
    defaults: { password_hash: null, email_verified_at: null },
  },
  {
    sql: 'exhibitors',
    ddb: 'eventflow_exhibitors',
    pk: { name: 'id', type: 'S' },
    gsis: [
      { name: 'event_id-created_at-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'created_at', type: 'S' } },
      { name: 'account_id-created_at-index', pk: { name: 'account_id', type: 'S' }, sk: { name: 'created_at', type: 'S' } },
    ],
    sparseKeys: [],
    defaults: { stall: '', starts_on: '', ends_on: '', revision: 1 },
  },
  {
    sql: 'exhibitor_sessions',
    ddb: 'eventflow_exhibitor_sessions',
    pk: { name: 'token_hash', type: 'S' },
    gsis: [{ name: 'account_id-index', pk: { name: 'account_id', type: 'S' } }],
    sparseKeys: [],
    defaults: {},
  },
  {
    sql: 'exhibitor_setup_tokens',
    ddb: 'eventflow_exhibitor_setup_tokens',
    pk: { name: 'token_hash', type: 'S' },
    gsis: [{ name: 'account_id-created_at-index', pk: { name: 'account_id', type: 'S' }, sk: { name: 'created_at', type: 'S' } }],
    sparseKeys: [],
    defaults: { used_at: null, claim_id: null },
  },
  {
    sql: 'exhibitor_emails',
    ddb: 'eventflow_exhibitor_emails',
    pk: { name: 'id', type: 'S' },
    gsis: [{ name: 'account_id-created_at-index', pk: { name: 'account_id', type: 'S' }, sk: { name: 'created_at', type: 'S' } }],
    sparseKeys: [],
    defaults: { completed_at: null },
  },
  {
    sql: 'exhibitor_visits',
    ddb: 'eventflow_exhibitor_visits',
    pk: { name: 'id', type: 'S' },
    gsis: [
      { name: 'exhibitor_id-created_at-index', pk: { name: 'exhibitor_id', type: 'S' }, sk: { name: 'created_at', type: 'S' } },
      { name: 'event_id-created_at-index', pk: { name: 'event_id', type: 'S' }, sk: { name: 'created_at', type: 'S' } },
    ],
    sparseKeys: [],
    defaults: { share_contacts: 0 },
  },
];

export const DDB_BY_SQL = Object.fromEntries(DDB_TABLES.map((t) => [t.sql, t]));

export function toDdbAttr(val) {
  if (val === null || val === undefined) return { NULL: true };
  if (typeof val === 'number') return { N: String(val) };
  if (typeof val === 'boolean') return { BOOL: val };
  return { S: String(val) };
}

export function fromDdbAttr(attr) {
  if (!attr || attr.NULL) return null;
  if ('S' in attr) return attr.S;
  if ('N' in attr) return Number(attr.N);
  if ('BOOL' in attr) return Boolean(attr.BOOL);
  return null;
}

export function rowToDdbItem(row, spec) {
  const item = {};
  const sparseSet = new Set(spec.sparseKeys || []);
  for (const [k, v] of Object.entries(row)) {
    if (sparseSet.has(k) && (v === null || v === undefined || v === '')) continue;
    item[k] = toDdbAttr(v);
  }
  if (spec.sk?.derive) {
    item[spec.sk.name] = { [spec.sk.type]: String(spec.sk.derive(row)) };
  }
  if (row[spec.pk.name] !== undefined && row[spec.pk.name] !== null) {
    item[spec.pk.name] = { [spec.pk.type]: String(row[spec.pk.name]) };
  }
  if (spec.sk && !spec.sk.derive && row[spec.sk.name] !== undefined && row[spec.sk.name] !== null) {
    item[spec.sk.name] = { [spec.sk.type]: String(row[spec.sk.name]) };
  }
  return item;
}

export function ddbItemToRow(item, spec) {
  if (!item) return null;
  const row = { ...(spec?.defaults || {}) };
  for (const [k, attr] of Object.entries(item)) {
    if (k === 'visitor_attendance_key' && spec?.sql === 'attendance') continue;
    row[k] = fromDdbAttr(attr);
  }
  return row;
}
