import { createPassAttachment, createQrPngBytes, passDates } from './email-pass.js';
import { deleteObject, getObject, headBucket, listObjects, presignGetObject, putObject, s3Config } from './s3.js';
import { DEFAULT_FIELDS, DEFAULT_EXHIBITOR_FIELDS, EVENT_DEFAULTS, seedDatabase } from './schema.js';
import { ExhibitorError, registerExhibitor, manageExhibitors } from './exhibitors.js';
import { handleQrInventory, QrError, qrToken, qrRecord } from './prebuilt-qrs.js';

const CODES = ['draft', 'published', 'active', 'closed', 'inactive', 'archived'];
const PUBLIC_STATUSES = ['published', 'active', 'closed'];
const DESK_ROLES = ['desk', 'staff', 'scanner', 'registration_desk', 'registration_desk_staff', 'desk_staff'];
const GLOBAL_ROLES = ['owner', 'super_admin', 'superadmin'];
const FIELD_TYPES = [
  'text', 'tel', 'phone', 'email', 'number', 'select', 'dropdown', 'radio', 'checkbox', 'textarea', 'date',
];
const TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;
const MAX_JSON_BYTES = 1_800_000;
const DELIVERY_LEASE_MS = 180_000;
const WHATSAPP_DELAY_MS = 5000;
const WHATSAPP_PACING_SCOPE = 'whatsapp:pacing';
const WHATSAPP_PACING_WINDOW = 0;
let localWhatsAppNextAt = 0;

class ApiError extends Error {
  constructor(status, message, code = 'invalid_request') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

async function readBody(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_JSON_BYTES) {
    throw new ApiError(413, 'This request is too large.', 'body_too_large');
  }
  const text = await request.text();
  if (text.length > MAX_JSON_BYTES || new TextEncoder().encode(text).length > MAX_JSON_BYTES) {
    throw new ApiError(413, 'This request is too large.', 'body_too_large');
  }
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new ApiError(400, 'Send a valid JSON object.');
  }
}

function roleOf(actor) {
  return String(actor?.role || '').toLowerCase().replace(/[ -]/g, '_');
}

function isDesk(actor) {
  return DESK_ROLES.includes(roleOf(actor));
}

function isGlobal(actor) {
  const role = roleOf(actor);
  return GLOBAL_ROLES.includes(role) || (role === 'admin' && actor.events == null);
}

function canAccess(actor, event) {
  if (isGlobal(actor)) return true;
  return Array.isArray(actor?.events) && actor.events.some((assignment) =>
    [event.id, event.slug].includes(assignment) ||
    [event.id, event.slug].includes(assignment?.id) ||
    event.slug === assignment?.slug);
}

function requireActor(actor) {
  if (!actor?.id) throw new ApiError(401, 'Sign in to continue.', 'sign_in_required');
}

function requireManager(actor) {
  if (isDesk(actor)) throw new ApiError(403, 'Event management access is required.', 'forbidden');
}

function requireGlobal(actor) {
  if (!isGlobal(actor)) throw new ApiError(403, 'Platform administrator access is required.', 'forbidden');
}

function shortText(value, limit = 200) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function slugText(value) {
  return shortText(value, 140).toLowerCase()
    .normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 70).replace(/-$/g, '');
}

function dateValue(value, label) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(400, `Enter a valid ${label} date.`);
  }
  const time = Date.parse(value);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new ApiError(400, `Enter a valid ${label} date.`);
  }
  return value;
}

function localDatetime(value, label) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') throw new ApiError(400, `Enter a valid ${label}.`);
  if (value.length === 10) {
    const day = dateValue(value, label);
    return `${day}T${label === 'registration closing time' ? '23:59' : '00:00'}`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    dateValue(value.slice(0, 10), label);
    const time = Date.parse(`${value}:00+05:30`);
    if (!Number.isNaN(time) && indiaDateTime(time) === value) return value;
  }
  const time = /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(time)) throw new ApiError(400, `Enter a valid ${label}.`);
  return indiaDateTime(time);
}

function indiaDateTime(time) {
  return new Date(time + 330 * 60_000).toISOString().slice(0, 16);
}

function normalizeUrl(value, label, allowImage = false) {
  const url = shortText(value, allowImage ? 700_001 : 2048);
  if (!url) return '';
  if (allowImage) {
    if (url.length > 700_000) throw new ApiError(413, `${label} must be under 500 KB.`);
    if (/^\/(?!\/)[a-z0-9_/.\-%]+$/i.test(url)) return url;
    if (/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(url)) return url;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error();
    return parsed.href;
  } catch {
    throw new ApiError(400, `Enter a valid HTTPS URL for ${label.toLowerCase()}.`);
  }
}

function normalizeFields(fields) {
  if (!Array.isArray(fields) || fields.length > 40) {
    throw new ApiError(400, 'Add up to 40 registration fields.');
  }
  const usedKeys = new Set();
  const form = fields.map((field) => {
    if (typeof field !== 'object' || field == null) {
      throw new ApiError(400, 'Every field needs a name and a type.');
    }
    const key = shortText(field.key, 45);
    const label = shortText(field.label, 100);
    const type = shortText(field.type, 15);
    if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(key) || usedKeys.has(key) ||
      ['constructor', 'prototype', '__proto__'].includes(key) || !label || !FIELD_TYPES.includes(type)) {
      throw new ApiError(400, 'Every field needs a unique key, a label, and a supported type.');
    }
    usedKeys.add(key);
    const options = Array.isArray(field.options)
      ? [...new Set(field.options.map((option) => shortText(option, 100)).filter(Boolean))].slice(0, 40)
      : [];
    if (['select', 'dropdown', 'radio'].includes(type) && options.length === 0) {
      throw new ApiError(400, `Add at least one option to ${label}.`);
    }
    const fieldSettings = { key, label, type, required: Boolean(field.required), options };
    if (Number.isInteger(field.maxLength) && field.maxLength >= 1 && field.maxLength <= 3000) {
      fieldSettings.maxLength = field.maxLength;
    }
    if (key === 'name') {
      fieldSettings.type = 'text';
      fieldSettings.required = true;
    }
    return fieldSettings;
  });
  if (!usedKeys.has('name')) form.unshift(DEFAULT_FIELDS[0]);
  return form;
}

function normalizeEvent(body, previous) {
  const candidate = { ...EVENT_DEFAULTS, status: 'draft', ...previous, ...body };
  const name = shortText(candidate.name, 120);
  if (name.length < 2) throw new ApiError(400, 'Enter an event name.');
  const slug = slugText(candidate.slug || name);
  if (slug.length < 2) throw new ApiError(400, 'Enter a registration link slug.');
  const startsOn = dateValue(candidate.startsOn, 'start');
  const endsOn = dateValue(candidate.endsOn, 'end');
  if (startsOn && endsOn && startsOn > endsOn) {
    throw new ApiError(400, 'The event end date must follow its start date.');
  }
  const status = { planned: 'draft', live: 'published', disabled: 'inactive', completed: 'closed' }[candidate.status] ??
    candidate.status;
  if (!CODES.includes(status)) throw new ApiError(400, 'Select a valid event status.');
  const attendanceMode = { 'multi-day': 'daily', multi_day: 'daily', 'single-entry': 'single', single_entry: 'single' }[
    candidate.attendanceMode
  ] ?? candidate.attendanceMode;
  if (!['daily', 'single'].includes(attendanceMode)) {
    throw new ApiError(400, 'Select daily or single-entry attendance.');
  }
  const registrationOpens = localDatetime(candidate.registrationOpens, 'registration opening time');
  const registrationCloses = localDatetime(candidate.registrationCloses, 'registration closing time');
  if (registrationOpens && registrationCloses && registrationOpens > registrationCloses) {
    throw new ApiError(400, 'Registration closing time must follow opening time.');
  }
  const color = /^#[\da-f]{6}$/i.test(candidate.color) ? candidate.color : EVENT_DEFAULTS.color;
  const duplicateRule = candidate.duplicateRule;
  if (!['mobile', 'email', 'mobile_or_email', 'none'].includes(duplicateRule)) {
    throw new ApiError(400, 'Choose a supported duplicate registration rule.');
  }
  const exhibitorFields = normalizeFields(candidate.exhibitorFields);
  if (exhibitorFields.some(field => ['username', 'password', 'consent'].includes(field.key))) throw new ApiError(400, 'Username, password and consent are reserved exhibitor fields.');
  for (const key of ['name', 'organization', 'email']) {
    let field = exhibitorFields.find(field => field.key === key);
    if (!field) { field = { ...DEFAULT_EXHIBITOR_FIELDS.find(field => field.key === key) }; exhibitorFields.push(field); }
    field.required = true; field.type = key === 'email' ? 'email' : 'text';
  }
  return {
    id: previous?.id ?? crypto.randomUUID(),
    slug,
    name,
    status,
    startsOn,
    endsOn,
    settings: {
      prebuiltQrEnabled: candidate.prebuiltQrEnabled === true,
      exhibitorsEnabled: candidate.exhibitorsEnabled === true,
      exhibitorApprovalRequired: candidate.exhibitorApprovalRequired !== false,
      exhibitorShareContacts: candidate.exhibitorShareContacts === true,
      exhibitorFields,
      exhibitorPrivacy: shortText(candidate.exhibitorPrivacy, 3000) || EVENT_DEFAULTS.exhibitorPrivacy,
      tagline: shortText(candidate.tagline, 180),
      description: shortText(candidate.description, 3000),
      venue: shortText(candidate.venue, 180),
      address: shortText(candidate.address, 250),
      website: normalizeUrl(candidate.website, 'Website'),
      phone: shortText(candidate.phone, 40),
      phone2: shortText(candidate.phone2, 40),
      logo: normalizeUrl(candidate.logo, 'Logo', true),
      banner: normalizeUrl(candidate.banner, 'Banner', true),
      color,
      attendanceMode,
      fields: normalizeFields(candidate.fields),
      privacy: shortText(candidate.privacy, 3000) || EVENT_DEFAULTS.privacy,
      registrationOpens,
      registrationCloses,
      duplicateRule,
      emailPassEnabled: candidate.emailPassEnabled !== false,
      whatsappPassEnabled: candidate.whatsappPassEnabled !== false,
      emailGreeting: shortText(candidate.emailGreeting, 3000) || EVENT_DEFAULTS.emailGreeting,
    },
  };
}

function eventFromRow(row) {
  return {
    ...EVENT_DEFAULTS,
    ...JSON.parse(row.settings),
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status,
    startsOn: row.starts_on ?? '',
    endsOn: row.ends_on ?? '',
  };
}

async function eventRow(db, slug) {
  const row = await db.prepare('SELECT * FROM events WHERE slug = ? OR id = ? ORDER BY slug = ? DESC LIMIT 1')
    .bind(slug, slug, slug).first();
  if (!row) throw new ApiError(404, 'Event not found.', 'event_not_found');
  return row;
}

function eventAudit(db, eventId, actor, action, visitorId = null) {
  return db.prepare(`
    INSERT INTO audit_logs (id, event_id, visitor_id, actor_id, action, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), eventId, visitorId, String(actor.id), action, new Date().toISOString());
}

async function createEvent(db, body, actor) {
  const event = normalizeEvent(body);
  const now = new Date().toISOString();
  const { id, slug, name, status, startsOn, endsOn, settings } = event;
  try {
    await db.batch([
      db.prepare(`
        INSERT INTO events (id, slug, name, status, starts_on, ends_on, settings, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(id, slug, name, status, startsOn || null, endsOn || null, JSON.stringify(settings), now, now),
      eventAudit(db, id, actor, 'event_created'),
    ]);
  } catch (error) {
    if (isUniqueError(error)) throw new ApiError(409, 'That registration link is already in use.', 'slug_taken');
    throw error;
  }
  return json({ event: { ...settings, id, slug, name, status, startsOn, endsOn } }, 201);
}

async function editEvent(db, before, row, body, actor, env, ctx) {
  const { id, slug, name, status, startsOn, endsOn, settings } = normalizeEvent(body, before);
  const now = new Date().toISOString();
  const modeChanged = settings.attendanceMode !== before.attendanceMode;
  const revisionChange = crypto.randomUUID();
  let result;
  try {
    result = await db.batch([
      db.prepare(`
        UPDATE events SET slug = ?, name = ?, status = ?, starts_on = ?, ends_on = ?,
          settings = ?, revision = revision + 1, updated_at = ?
        WHERE id = ? AND revision = ?
          AND (? = 0 OR NOT EXISTS (SELECT 1 FROM attendance WHERE event_id = ?))
      `).bind(slug, name, status, startsOn || null, endsOn || null, JSON.stringify(settings), now, id, row.revision,
        modeChanged ? 1 : 0, id),
      db.prepare(`
        INSERT INTO audit_logs (id, event_id, visitor_id, actor_id, action, created_at)
        SELECT ?, id, NULL, ?, ?, ? FROM events WHERE id = ? AND changes() = 1
      `).bind(revisionChange, String(actor.id), status === 'archived' ? 'event_archived' : 'event_updated', now, id),
    ]);
  } catch (error) {
    if (isUniqueError(error)) throw new ApiError(409, 'That registration link is already in use.', 'slug_taken');
    throw error;
  }
  if (!result[0].meta.changes) {
    const attendance = modeChanged && await db.prepare('SELECT 1 FROM attendance WHERE event_id = ? LIMIT 1')
      .bind(id).first();
    throw new ApiError(409, attendance
      ? 'Attendance mode is locked after the first check-in.'
      : 'The event was updated in another session. Refresh and try again.', 'update_conflict');
  }
  const cfg = s3Config(env);
  if (cfg) {
    const staleKeys = new Set();
    const oldLogoKey = mediaKeyFromUrl(before.logo);
    if (oldLogoKey && before.logo !== settings.logo) staleKeys.add(oldLogoKey);
    const oldBannerKey = mediaKeyFromUrl(before.banner);
    if (oldBannerKey && before.banner !== settings.banner) staleKeys.add(oldBannerKey);
    const passBrandingChanged = before.name !== name
      || before.startsOn !== startsOn
      || before.endsOn !== endsOn
      || before.venue !== settings.venue
      || before.address !== settings.address
      || before.logo !== settings.logo
      || before.color !== settings.color;
    const cleanup = (async () => {
      if (passBrandingChanged) {
        const folder = slugText(slug || id) || 'event';
        const cachedPasses = await listObjects(cfg, `passes/${folder}/`, 500);
        for (const item of cachedPasses) staleKeys.add(item.key);
      }
      await Promise.all([...staleKeys].map((key) => deleteObject(cfg, key).catch(() => {})));
    })().catch(() => {});
    if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(cleanup);
  }
  return json({ event: { ...settings, id, slug, name, status, startsOn, endsOn } });
}

function isUniqueError(error) {
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE|SQLITE_CONSTRAINT_PRIMARYKEY/i.test(String(error));
}

function normalizePhone(value, label) {
  if (!/^[+()\s.\d-]+$/.test(value)) throw new ApiError(400, `Enter a valid ${label}.`, 'invalid_phone');
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10 && !value.startsWith('+')) digits = '91' + digits;
  if (!/^[1-9]\d{7,14}$/.test(digits)) throw new ApiError(400, `Enter a valid ${label}.`, 'invalid_phone');
  return '+' + digits;
}

function validateValues(fields, submitted) {
  if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) {
    throw new ApiError(400, 'Complete the registration form.');
  }
  const values = Object.create(null);
  for (const field of fields) {
    const { key, label, type, required, options } = field;
    const source = Object.hasOwn(submitted, key) ? submitted[key] : undefined;
    if (type === 'checkbox') {
      const checked = [true, 'true', 'on', 'yes', '1', 1].includes(source);
      if (required && !checked) throw new ApiError(400, `${label} is required.`, 'field_required');
      values[key] = checked;
      continue;
    }
    const value = typeof source === 'string' || typeof source === 'number' ? String(source).trim() : '';
    if (required && !value) throw new ApiError(400, `${label} is required.`, 'field_required');
    if (!value) continue;
    const maxLength = field.maxLength ?? (type === 'textarea' ? 3000 : 320);
    if (value.length > maxLength) throw new ApiError(400, `${label} is too long.`);
    if (type === 'email' || key === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || value.length > 254) {
        throw new ApiError(400, `Enter a valid ${label}.`, 'invalid_email');
      }
      values[key] = value.toLowerCase();
    } else if (['tel', 'phone'].includes(type) || ['mobile', 'whatsapp'].includes(key)) {
      values[key] = normalizePhone(value, label);
    } else if (['select', 'dropdown', 'radio'].includes(type)) {
      if (!options.includes(value)) throw new ApiError(400, `Select a valid option for ${label}.`);
      values[key] = value;
    } else if (type === 'number') {
      if (!Number.isFinite(Number(value))) throw new ApiError(400, `Enter a valid number for ${label}.`);
      values[key] = value;
    } else {
      values[key] = type === 'date' ? dateValue(value, label) : value;
    }
  }
  return values;
}

function randomToken() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function registrationId(event) {
  const prefix = event.slug === 'genz-agri-expo-2027' ? 'GENZ-2027' : event.slug.slice(0, 18).toUpperCase();
  const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) =>
    byte.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${prefix}-${code}`;
}

function publicEvent(event) {
  const { duplicateRule, ...safe } = event;
  return safe;
}

function createPass(row, event, env, emailStatus) {
  return {
    id: row.id,
    token: row.token,
    name: row.name,
    category: row.category,
    event: publicEvent(event),
    createdAt: row.created_at,
    delivery: deliveryAvailability(row, env, event),
    emailStatus,
  };
}

function assertRegistrationOpen(event) {
  const current = indiaDateTime(Date.now());
  if (!['published', 'active'].includes(event.status) ||
    (event.registrationCloses && current > event.registrationCloses)) {
    throw new ApiError(409, 'Registration is closed for this event.', 'registration_closed');
  }
  if (event.registrationOpens && current < event.registrationOpens) {
    throw new ApiError(409, 'Registration for this event has not opened yet.', 'registration_not_open');
  }
}

async function limitRegistration(db, request, event) {
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip) return;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(`${event.id}:${ip}`)));
  const scope = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const window = Math.floor(Date.now() / 60_000);
  const result = await db.prepare(`
    INSERT INTO request_quota (scope, window, count) VALUES (?, ?, 1)
    ON CONFLICT (scope, window) DO UPDATE SET count = count + 1
    RETURNING count
  `).bind(scope, window).first();
  if (Math.random() < 0.012) {
    await db.prepare('DELETE FROM request_quota WHERE window > 0 AND window < ?').bind(window - 120).run();
  }
  if (result.count > 90) {
    throw new ApiError(429, 'Too many registration attempts. Try again in one minute.', 'rate_limited');
  }
}

async function register(request, db, body, event, { row, actor, env, ctx }) {
  if (body.consent !== true) {
    throw new ApiError(400, 'Accept the privacy notice to register.', 'consent_required');
  }
  const values = validateValues(event.fields, body.values);
  const allowDuplicate = Boolean(actor && body.allowDuplicate === true);
  const mobile = values.mobile || '';
  const email = values.email || '';
  const mobileClaim = !allowDuplicate && ['mobile', 'mobile_or_email'].includes(event.duplicateRule) ? mobile || null : null;
  const emailClaim = !allowDuplicate && ['email', 'mobile_or_email'].includes(event.duplicateRule) ? email || null : null;
  const registration = {
    id: registrationId(event),
    token: randomToken(),
    name: values.name,
    category: values.category || '',
    email,
    whatsapp: values.whatsapp || '',
    created_at: new Date().toISOString(),
  };
  const insert = db.prepare(`
    INSERT INTO registrations (id, event_id, token, name, mobile, whatsapp, email, category,
      phone_claim, email_claim, form_values, consent_at, created_at, updated_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM events WHERE id = ? AND revision = ?)
      AND NOT EXISTS (
        SELECT 1 FROM registrations WHERE event_id = ?
        AND ((? IS NOT NULL AND mobile = ?) OR (? IS NOT NULL AND email = ?))
      )
  `).bind(registration.id, event.id, registration.token, registration.name, mobile, values.whatsapp || '',
    email, registration.category, mobileClaim, emailClaim, JSON.stringify(values), registration.created_at,
    registration.created_at, registration.created_at, event.id, row.revision, event.id, mobileClaim, mobileClaim,
    emailClaim, emailClaim);
  let result;
  try {
    if (actor) {
      [result] = await db.batch([
        insert,
        db.prepare(`
          INSERT INTO audit_logs (id, event_id, visitor_id, actor_id, action, created_at)
          SELECT ?, event_id, id, ?, ?, ? FROM registrations WHERE id = ? AND changes() = 1
        `).bind(crypto.randomUUID(), String(actor.id), allowDuplicate ? 'duplicate_override' : 'visitor_added',
          registration.created_at, registration.id),
      ]);
    } else {
      result = await insert.run();
    }
  } catch (error) {
    if (isUniqueError(error)) throw new ApiError(409, 'An existing registration uses these details for this event.',
      'duplicate_registration');
    throw error;
  }
  if (!result.meta.changes) {
    const latest = await db.prepare('SELECT revision FROM events WHERE id = ?').bind(event.id).first();
    if (latest.revision !== row.revision) {
      throw new ApiError(409, 'The registration form changed. Refresh and try again.', 'form_updated');
    }
    throw new ApiError(409, 'An existing registration uses these details for this event.', 'duplicate_registration');
  }
  const emailStatus = await queueRegistrationEmail(request, db, event, registration, env, ctx);
  queueRegistrationWhatsApp(request, db, event, registration, env, ctx);
  queuePassArchive(registration, event, env, ctx);
  return json({ pass: createPass(registration, event, env, emailStatus) }, 201);
}

function visitorFromRow(row, actor) {
  return {
    id: row.id,
    ...(isDesk(actor) ? {} : { token: row.token }),
    name: row.name,
    mobile: row.mobile,
    whatsapp: row.whatsapp,
    email: row.email,
    category: row.category,
    createdAt: row.created_at,
    checkedAt: row.checked_at ?? null,
    status: row.status === 'cancelled' ? 'cancelled' : row.checked_at ? 'checked_in' : 'pending',
    values: isDesk(actor) ? {} : JSON.parse(row.form_values),
  };
}

const visitorColumns = `r.*, (
  SELECT MAX(a.checked_at) FROM attendance a WHERE a.event_id = r.event_id AND a.visitor_id = r.id
) AS checked_at`;

async function visitorRow(db, eventId, visitorId) {
  const row = await db.prepare(`
    SELECT ${visitorColumns} FROM registrations r WHERE r.event_id = ? AND r.id = ?
  `).bind(eventId, visitorId).first();
  if (!row) throw new ApiError(404, 'Visitor not found.', 'visitor_not_found');
  return row;
}

function visitorFilter(event, params) {
  const status = params.get('status') || 'all';
  const query = shortText(params.get('q'), 100);
  const phone = /^[+()\s.\d-]+$/.test(query) ? query.replace(/\D/g, '') : '';
  const from = dateValue(params.get('from'), 'filter start');
  const to = dateValue(params.get('to'), 'filter end');
  const filters = ['r.event_id = ?'];
  const bindings = [event.id];
  if (query) {
    filters.push(`(instr(lower(r.name), lower(?)) > 0 OR instr(lower(r.id), lower(?)) > 0
      OR instr(lower(r.email), lower(?)) > 0 OR instr(r.mobile, ?) > 0 OR instr(r.whatsapp, ?) > 0)`);
    bindings.push(query, query, query, phone || query, phone || query);
  }
  if (status === 'cancelled') {
    filters.push("r.status = 'cancelled'");
  } else if (['pending', 'checked_in', 'checked-in', 'attended', 'present'].includes(status)) {
    filters.push("r.status = 'active'");
    const condition = status === 'pending' ? 'NOT EXISTS' : 'EXISTS';
    filters.push(`${condition} (SELECT 1 FROM attendance a WHERE a.event_id = r.event_id AND a.visitor_id = r.id)`);
  }
  if (from) {
    filters.push("date(r.created_at, '+330 minutes') >= ?");
    bindings.push(from);
  }
  if (to) {
    filters.push("date(r.created_at, '+330 minutes') <= ?");
    bindings.push(to);
  }
  return { sql: filters.join(' AND '), bindings };
}

async function listVisitors(db, event, params, actor) {
  const { sql, bindings } = visitorFilter(event, params);
  const maximum = isDesk(actor) ? 50 : 1000;
  const limit = Math.min(maximum, Math.max(1, Math.trunc(Number(params.get('limit'))) || maximum));
  const offset = Math.max(0, Math.trunc(Number(params.get('offset'))) || 0);
  if (isDesk(actor) && !shortText(params.get('q'), 100)) return json({ visitors: [], nextOffset: null });
  const result = await db.prepare(`
    SELECT ${visitorColumns} FROM registrations r WHERE ${sql}
    ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?
  `).bind(...bindings, limit + 1, offset).all();
  const visitors = result.results.slice(0, limit).map((row) => visitorFromRow(row, actor));
  return json({ visitors, nextOffset: result.results.length > limit ? offset + limit : null });
}

async function changeVisitor(db, event, id, body, actor, env, ctx) {
  const before = await visitorRow(db, event.id, id);
  const status = { confirmed: 'active', registered: 'active', pending: 'active', canceled: 'cancelled' }[
    body.status
  ] ?? (body.status || before.status);
  if (!['active', 'cancelled'].includes(status)) throw new ApiError(400, 'Select a valid visitor status.');
  const previousValues = JSON.parse(before.form_values);
  const values = body.values
    ? { ...previousValues, ...validateValues(event.fields, { ...previousValues, ...body.values }) }
    : previousValues;
  if (body.values) {
    for (const field of event.fields) {
      if (Object.hasOwn(body.values, field.key) && body.values[field.key] === '') delete values[field.key];
    }
  }
  const mobile = values.mobile || '';
  const email = values.email || '';
  const changedMobile = mobile !== before.mobile;
  const changedEmail = email !== before.email;
  const phoneClaim = changedMobile
    ? (['mobile', 'mobile_or_email'].includes(event.duplicateRule) ? mobile || null : null)
    : before.phone_claim;
  const emailClaim = changedEmail
    ? (['email', 'mobile_or_email'].includes(event.duplicateRule) ? email || null : null)
    : before.email_claim;
  const checkedMobile = changedMobile ? phoneClaim : null;
  const checkedEmail = changedEmail ? emailClaim : null;
  const now = new Date().toISOString();
  const action = status !== before.status ? (status === 'cancelled' ? 'visitor_cancelled' : 'visitor_restored') : 'visitor_updated';
  let result;
  try {
    [result] = await db.batch([
      db.prepare(`
        UPDATE registrations SET status = ?, name = ?, mobile = ?, whatsapp = ?, email = ?,
          category = ?, form_values = ?, phone_claim = ?, email_claim = ?, updated_at = ?, revision = revision + 1
        WHERE event_id = ? AND id = ? AND revision = ?
          AND NOT EXISTS (SELECT 1 FROM registrations WHERE event_id = ? AND id <> ?
            AND ((? IS NOT NULL AND mobile = ?) OR (? IS NOT NULL AND email = ?)))
      `).bind(status, values.name || before.name, mobile, values.whatsapp || '', email, values.category || '',
        JSON.stringify(values), phoneClaim, emailClaim, now, event.id, id, before.revision, event.id, id,
        checkedMobile, checkedMobile, checkedEmail, checkedEmail),
      db.prepare(`
        INSERT INTO audit_logs (id, event_id, visitor_id, actor_id, action, created_at)
        SELECT ?, event_id, id, ?, ?, ? FROM registrations WHERE event_id = ? AND id = ? AND changes() = 1
      `).bind(crypto.randomUUID(), String(actor.id), action, now, event.id, id),
    ]);
  } catch (error) {
    if (!isUniqueError(error)) throw error;
  }
  if (!result?.meta.changes) {
    const current = await visitorRow(db, event.id, id);
    if (current.revision !== before.revision) {
      throw new ApiError(409, 'The visitor was updated in another session. Refresh and try again.', 'update_conflict');
    }
    throw new ApiError(409, 'An existing registration uses these details for this event.', 'duplicate_registration');
  }
  const updated = await visitorRow(db, event.id, id);
  const cfg = s3Config(env);
  if (cfg) {
    const purge = deleteObject(cfg, passPdfKey(updated, event)).catch(() => {});
    if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(purge);
  }
  return json({ visitor: visitorFromRow(updated, actor) });
}

async function deleteEventRecord(db, event, env, ctx) {
  const staffRows = await db.prepare('SELECT id, events FROM eventflow_staff').all();
  const staffUpdates = [];
  for (const person of staffRows.results || []) {
    let assigned;
    try { assigned = JSON.parse(person.events); } catch { continue; }
    if (Array.isArray(assigned) && assigned.includes(event.id)) {
      const next = assigned.filter((item) => item !== event.id);
      staffUpdates.push(
        db.prepare('UPDATE eventflow_staff SET events = ? WHERE id = ?').bind(JSON.stringify(next), person.id),
      );
    }
  }
  await db.batch([
    db.prepare('DELETE FROM prebuilt_qrs WHERE event_id = ?').bind(event.id),
    db.prepare('DELETE FROM notification_logs WHERE event_id = ?').bind(event.id),
    db.prepare('DELETE FROM attendance WHERE event_id = ?').bind(event.id),
    db.prepare('DELETE FROM scan_logs WHERE event_id = ?').bind(event.id),
    db.prepare('DELETE FROM audit_logs WHERE event_id = ?').bind(event.id),
    db.prepare('DELETE FROM registrations WHERE event_id = ?').bind(event.id),
    ...staffUpdates,
    db.prepare('DELETE FROM events WHERE id = ?').bind(event.id),
  ]);
  const cfg = s3Config(env);
  if (cfg) {
    const folder = slugText(event.slug || event.id) || 'event';
    const cleanup = (async () => {
      const [uploads, passes, qrs] = await Promise.all([
        listObjects(cfg, `uploads/${folder}/`, 200),
        listObjects(cfg, `passes/${folder}/`, 500),
        listObjects(cfg, `qr/${folder}/`, 500),
      ]);
      const keys = new Set([...uploads, ...passes, ...qrs].map((item) => item.key));
      const logoKey = mediaKeyFromUrl(event.logo);
      const bannerKey = mediaKeyFromUrl(event.banner);
      if (logoKey) keys.add(logoKey);
      if (bannerKey) keys.add(bannerKey);
      await Promise.all([...keys].map((key) => deleteObject(cfg, key).catch(() => {})));
    })().catch(() => {});
    if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(cleanup);
  }
  return json({ ok: true, deletedId: event.id, deletedSlug: event.slug });
}

async function deleteVisitorRecord(db, event, id, actor, env, ctx) {
  const existing = await visitorRow(db, event.id, id);
  const now = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE prebuilt_qrs SET visitor_id = NULL, status = 'void' WHERE event_id = ? AND visitor_id = ?").bind(event.id, existing.id),
    db.prepare('DELETE FROM notification_logs WHERE event_id = ? AND visitor_id = ?').bind(event.id, existing.id),
    db.prepare('DELETE FROM attendance WHERE event_id = ? AND visitor_id = ?').bind(event.id, existing.id),
    db.prepare('DELETE FROM scan_logs WHERE event_id = ? AND visitor_id = ?').bind(event.id, existing.id),
    db.prepare('DELETE FROM audit_logs WHERE event_id = ? AND visitor_id = ?').bind(event.id, existing.id),
    db.prepare('DELETE FROM registrations WHERE event_id = ? AND id = ?').bind(event.id, existing.id),
    db.prepare(`
      INSERT INTO audit_logs (id, event_id, visitor_id, actor_id, action, created_at)
      VALUES (?, ?, NULL, ?, 'visitor_deleted', ?)
    `).bind(crypto.randomUUID(), event.id, actor.id, now),
  ]);
  const cfg = s3Config(env);
  if (cfg) {
    const cleanup = Promise.all([
      deleteObject(cfg, passPdfKey(existing, event)).catch(() => {}),
      deleteObject(cfg, passQrKey(existing, event)).catch(() => {}),
    ]);
    if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(cleanup);
  }
  return json({ ok: true, deletedId: existing.id });
}

function tokenFromInput(input) {
  const value = shortText(input, 1500);
  if (TOKEN_REGEX.test(value)) return value;
  const match = value.match(/(?:^|\/)pass\/([\w-]{43})(?:[/?#]|$)/);
  return match?.[1] || '';
}

function scanLog(db, { id, eventId, visitorId, day, outcome, now, capturedAt, actorId, desk }) {
  return db.prepare(`
    INSERT INTO scan_logs (id, event_id, visitor_id, event_day, outcome, scanned_at, captured_at, actor_id, desk)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, eventId, visitorId, day, outcome, now, capturedAt, actorId, desk);
}

async function checkIn(db, event, body, actor) {
  const time = Date.now();
  const currentDay = indiaDateTime(time).slice(0, 10);
  const capturedTime = typeof body.capturedAt === 'string' ? Date.parse(body.capturedAt) : NaN;
  const capturedDay = Number.isFinite(capturedTime) ? indiaDateTime(capturedTime).slice(0, 10) : '';
  const allowedCapture = capturedTime <= time && time - capturedTime <= 86_400_000 &&
    (capturedDay === currentDay || (
      event.startsOn && event.endsOn && capturedDay >= event.startsOn && capturedDay <= event.endsOn
    ));
  const attempt = {
    id: crypto.randomUUID(),
    eventId: event.id,
    visitorId: null,
    day: allowedCapture ? capturedDay : currentDay,
    now: new Date(time).toISOString(),
    capturedAt: allowedCapture ? new Date(capturedTime).toISOString() : null,
    actorId: String(actor.id),
    desk: shortText(body.desk, 100) || 'Main desk',
  };
  const visitorId = shortText(body.visitorId, 100) || shortText(body.id, 100);
  const token = tokenFromInput(body.token || body.code);
  const tagInput = qrToken(body.token || body.code);
  let visitor;
  if (tagInput) {
    const tag = await db.prepare('SELECT * FROM prebuilt_qrs WHERE token = ?').bind(tagInput).first();
    if (tag && tag.event_id !== event.id) return json({ status: 'wrong_event', visitor: null });
    if (!tag || tag.status !== 'assigned') return json({ status: 'invalid', visitor: null });
    visitor = { id: tag.visitor_id, event_id: tag.event_id };
  } else if (token) {
    visitor = await db.prepare('SELECT id, event_id FROM registrations WHERE token = ?').bind(token).first();
  } else if (visitorId) {
    visitor = await db.prepare('SELECT id, event_id FROM registrations WHERE id = ?').bind(visitorId).first();
  }
  if (!visitor || visitor.event_id !== event.id) {
    const status = visitor ? 'wrong_event' : 'invalid';
    await scanLog(db, { ...attempt, outcome: status }).run();
    return json({ status, visitor: null, checkedAt: null });
  }

  const { id, eventId, day, now, capturedAt, actorId, desk } = attempt;
  const currentVisitor = await visitorRow(db, event.id, visitor.id);
  if (currentVisitor.status === 'cancelled' || ['inactive', 'archived'].includes(event.status)) {
    return json({ status: 'cancelled', visitor: visitorFromRow(currentVisitor, actor) });
  }
  const assigned = await db.prepare("SELECT * FROM prebuilt_qrs WHERE event_id = ? AND visitor_id = ? AND status = 'assigned'").bind(event.id, visitor.id).first();
  const requestedTag = qrToken(body.assignQr);
  if (body.assignQr && !requestedTag) throw new ApiError(400, 'Scan a valid prebuilt QR code.');
  if (assigned && requestedTag && assigned.token !== requestedTag) throw new ApiError(409, 'This visitor already has a different QR. Use their existing tag.');
  if (!event.prebuiltQrEnabled && requestedTag && !assigned) throw new ApiError(409, 'Prebuilt QR assignment is disabled for this event.');
  if (event.prebuiltQrEnabled && !assigned && !requestedTag) {
    return json({ status: 'needs_assignment', visitor: visitorFromRow(currentVisitor, actor), checkedAt: null });
  }
  const expectedTag = assigned?.token || requestedTag || '';
  const assignments = requestedTag && !assigned ? [db.prepare(`
    UPDATE prebuilt_qrs SET visitor_id = ?, status = 'assigned', assigned_at = ?, assigned_by = ?
    WHERE token = ? AND event_id = ? AND status = 'available'
      AND NOT EXISTS (SELECT 1 FROM prebuilt_qrs WHERE event_id = ? AND visitor_id = ?)
      AND EXISTS (SELECT 1 FROM registrations r JOIN events e ON e.id = r.event_id
        WHERE r.id = ? AND r.event_id = ? AND r.status = 'active' AND e.status NOT IN ('inactive', 'archived')
        AND json_extract(e.settings, '$.prebuiltQrEnabled') = 1)
  `).bind(visitor.id, now, actorId, requestedTag, eventId, eventId, visitor.id, visitor.id, eventId)] : [];
  const results = await db.batch([
    ...assignments,
    db.prepare(`
      INSERT INTO attendance (event_id, visitor_id, attendance_day, event_day, attempt_id, checked_at, captured_at, actor_id, desk)
      SELECT r.event_id, r.id, CASE json_extract(e.settings, '$.attendanceMode') WHEN 'daily' THEN ? ELSE '*' END,
        ?, ?, ?, ?, ?, ?
      FROM registrations r JOIN events e ON e.id = r.event_id
      WHERE r.id = ? AND r.event_id = ? AND r.status = 'active' AND e.status NOT IN ('inactive', 'archived')
        AND ((COALESCE(json_extract(e.settings, '$.prebuiltQrEnabled'), 0) = 0 AND ? = '') OR EXISTS (
          SELECT 1 FROM prebuilt_qrs q WHERE q.event_id = r.event_id AND q.visitor_id = r.id AND q.status = 'assigned' AND q.token = ?))
      ON CONFLICT (event_id, visitor_id, attendance_day) DO NOTHING
    `).bind(day, day, id, now, capturedAt, actorId, desk, visitor.id, eventId, expectedTag, expectedTag),
    db.prepare(`
      INSERT INTO scan_logs (id, event_id, visitor_id, event_day, outcome, scanned_at, captured_at, actor_id, desk)
      SELECT ?, r.event_id, r.id, ?, CASE
        WHEN EXISTS (SELECT 1 FROM attendance WHERE attempt_id = ?) THEN 'verified'
        WHEN r.status = 'cancelled' OR e.status IN ('inactive', 'archived') THEN 'cancelled'
        ELSE 'duplicate' END, ?, ?, ?, ?
      FROM registrations r JOIN events e ON e.id = r.event_id WHERE r.id = ? AND r.event_id = ?
        AND ((COALESCE(json_extract(e.settings, '$.prebuiltQrEnabled'), 0) = 0 AND ? = '') OR EXISTS (
          SELECT 1 FROM prebuilt_qrs q WHERE q.event_id = r.event_id AND q.visitor_id = r.id AND q.status = 'assigned' AND q.token = ?))
      RETURNING outcome
    `).bind(id, day, id, now, capturedAt, actorId, desk, visitor.id, eventId, expectedTag, expectedTag),
    db.prepare(`
      SELECT r.*, a.checked_at
      FROM registrations r JOIN events e ON e.id = r.event_id
      LEFT JOIN attendance a ON a.event_id = r.event_id AND a.visitor_id = r.id
        AND a.attendance_day = CASE json_extract(e.settings, '$.attendanceMode') WHEN 'daily' THEN ? ELSE '*' END
      WHERE r.id = ? AND r.event_id = ?
    `).bind(day, visitor.id, eventId),
  ]);
  const [inserted, logged, loaded] = results.slice(assignments.length);
  if (!logged.results.length) throw new ApiError(409, 'The QR is unavailable or the event changed. Refresh and scan the visitor pass again.');
  const handtag = await db.prepare("SELECT * FROM prebuilt_qrs WHERE event_id = ? AND visitor_id = ? AND status = 'assigned'").bind(eventId, visitor.id).first();
  const status = logged.results[0]?.outcome ?? (inserted.meta.changes ? 'verified' : 'invalid');
  const row = loaded.results[0];
  return json({
    status,
    handtag: qrRecord(handtag),
    visitor: row ? visitorFromRow(row, actor) : null,
    checkedAt: ['verified', 'duplicate'].includes(status) ? row?.checked_at ?? null : null,
    attendanceDate: ['verified', 'duplicate'].includes(status) ? day : null,
  });
}

async function analyzeEvent(db, event, params) {
  const from = dateValue(params.get('from'), 'filter start') || '0000-01-01';
  const to = dateValue(params.get('to'), 'filter end') || '9999-12-31';
  if (from > to) throw new ApiError(400, 'The filter end date must follow its start date.');
  const id = event.id;
  const [totals, daily, categories, duplicates, newToday] = await db.batch([
    db.prepare(`
      SELECT COUNT(*) AS registered,
        COUNT(CASE WHEN EXISTS (SELECT 1 FROM attendance a WHERE a.event_id = r.event_id
          AND a.visitor_id = r.id AND a.event_day BETWEEN ? AND ?) THEN 1 END) AS attended
      FROM registrations r
      WHERE r.event_id = ? AND r.status = 'active' AND
        (? = '0000-01-01' OR date(r.created_at, '+330 minutes') <= ?)
    `).bind(from, to, id, from, to),
    db.prepare(`
      SELECT date, SUM(registered) AS registered, SUM(attended) AS attended FROM (
        SELECT date(created_at, '+330 minutes') AS date, COUNT(*) AS registered, 0 AS attended
        FROM registrations WHERE event_id = ? AND status = 'active'
          AND date(created_at, '+330 minutes') BETWEEN ? AND ? GROUP BY date
        UNION ALL
        SELECT a.event_day AS date, 0 AS registered, COUNT(DISTINCT a.visitor_id) AS attended
        FROM attendance a JOIN registrations r ON a.event_id = r.event_id AND a.visitor_id = r.id
        WHERE a.event_id = ? AND r.status = 'active' AND a.event_day BETWEEN ? AND ? GROUP BY a.event_day
      ) GROUP BY date ORDER BY date
    `).bind(id, from, to, id, from, to),
    db.prepare(`
      SELECT COALESCE(NULLIF(category, ''), 'Uncategorized') label, COUNT(*) AS count
      FROM registrations WHERE event_id = ? AND status = 'active'
        AND date(created_at, '+330 minutes') BETWEEN ? AND ?
      GROUP BY label ORDER BY count DESC, label ASC
    `).bind(id, from, to),
    db.prepare(`
      SELECT COUNT(*) AS count FROM scan_logs
      WHERE event_id = ? AND outcome = 'duplicate' AND event_day BETWEEN ? AND ?
    `).bind(id, from, to),
    db.prepare(`
      SELECT COUNT(*) AS count FROM registrations WHERE event_id = ? AND status = 'active'
        AND date(created_at, '+330 minutes') = ?
    `).bind(id, indiaDateTime(Date.now()).slice(0, 10)),
  ]);

  const { registered, attended } = totals.results[0];
  const dailyRows = new Map(daily.results.map((entry) => [entry.date, entry]));
  if (event.startsOn && event.endsOn) {
    const start = Date.parse(event.startsOn);
    const end = Date.parse(event.endsOn);
    if (end - start <= 32 * 86_400_000) {
      for (let time = start; time <= end; time += 86_400_000) {
        const date = new Date(time).toISOString().slice(0, 10);
        if (date >= from && date <= to && !dailyRows.has(date)) {
          dailyRows.set(date, { date, registered: 0, attended: 0 });
        }
      }
    }
  }
  return {
    registered,
    attended,
    pending: registered - attended,
    rate: registered ? Math.round(attended / registered * 1000) / 10 : 0,
    duplicates: duplicates.results[0].count,
    today: newToday.results[0].count,
    daily: [...dailyRows.values()].sort((a, b) => a.date.localeCompare(b.date)),
    categories: categories.results,
  };
}

function csvCell(value) {
  let content = String(value ?? '');
  if (/^[\u0000-\u0020]*[=+\-@]/.test(content)) content = "'" + content;
  return `"${content.replace(/"/g, '""')}"`;
}

function exportVisitors(db, event, params, actor) {
  const { sql, bindings } = visitorFilter(event, params);
  const customFields = event.fields.filter((field) => !['name', 'mobile', 'whatsapp', 'email', 'category'].includes(field.key));
  const headers = ['Visitor ID', 'Full name', 'Mobile', 'WhatsApp', 'Email', 'Visitor category',
    'Registered at (UTC)', 'Last checked in (UTC)', 'Status', ...customFields.map((field) => field.label)];
  const chunkSize = 250;
  let offset = 0;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('\uFEFF' + headers.map(csvCell).join(',') + '\r\n'));
    },
    async pull(controller) {
      const result = await db.prepare(`
        SELECT ${visitorColumns} FROM registrations r WHERE ${sql}
        ORDER BY r.created_at ASC, r.id ASC LIMIT ? OFFSET ?
      `).bind(...bindings, chunkSize, offset).all();
      const records = result.results.map((row) => {
        const visitor = visitorFromRow(row, actor);
        const standard = [visitor.id, visitor.name, visitor.mobile, visitor.whatsapp, visitor.email,
          visitor.category, visitor.createdAt, visitor.checkedAt, visitor.status];
        return [...standard, ...customFields.map((field) => visitor.values[field.key])].map(csvCell).join(',');
      });
      if (records.length) controller.enqueue(encoder.encode(records.join('\r\n') + '\r\n'));
      offset += result.results.length;
      if (result.results.length < chunkSize) controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/csv;charset=UTF-8',
      'Content-Disposition': `attachment; filename="${event.slug}-visitors.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}

async function handlePublicApi(request, db, segments, env, ctx) {
  const [kind, key, action] = segments;
  const method = request.method;
  if (kind === 'public' && key && action === 'exhibitors') {
    const row = await eventRow(db, key), event = eventFromRow(row);
    if (row.slug !== key || !PUBLIC_STATUSES.includes(event.status) || !event.exhibitorsEnabled) throw new ApiError(404, 'Exhibitor registration is not available for this event.');
    if (method === 'GET') return json({ event: { id: event.id, slug: event.slug, name: event.name, status: event.status, venue: event.venue,
      startsOn: event.startsOn, endsOn: event.endsOn, fields: event.exhibitorFields, privacy: event.exhibitorPrivacy, approvalRequired: event.exhibitorApprovalRequired } });
    if (method === 'POST') {
      assertRegistrationOpen(event);
      return registerExhibitor(request, env, event, row, await readBody(request), validateValues, ctx);
    }
  }
  if (kind === 'public' && key && !action && method === 'GET') {
    const row = await eventRow(db, key);
    const event = eventFromRow(row);
    if (row.slug !== key || !PUBLIC_STATUSES.includes(event.status)) {
      throw new ApiError(404, 'This registration page is not available.', 'event_not_found');
    }
    return json({ event: publicEvent(event) });
  }
  if (kind === 'public' && key && action === 'register' && method === 'POST') {
    const row = await eventRow(db, key);
    const event = eventFromRow(row);
    if (row.slug !== key || !PUBLIC_STATUSES.includes(event.status)) {
      throw new ApiError(404, 'This registration page is not available.', 'event_not_found');
    }
    assertRegistrationOpen(event);
    await limitRegistration(db, request, event);
    return register(request, db, await readBody(request), event, { row, env, ctx });
  }
  if (kind === 'pass' && key && !action && method === 'GET') {
    const { registration, event } = await passRecord(db, key);
    const emailStatus = await passEmailStatus(db, event, registration, env);
    return json({ pass: createPass(registration, event, env, emailStatus) });
  }
  if (kind === 'pass' && key && action === 'deliver' && method === 'POST') {
    const { registration, event } = await passRecord(db, key);
    return deliverPass(request, db, event, registration, env);
  }
  if (kind === 'pass' && key && action === 'pdf' && method === 'GET') {
    const { registration, event } = await passRecord(db, key);
    return servePassPdf(registration, event, env);
  }
  if (kind === 'pass' && key && action === 'qr.png' && method === 'GET') {
    const { registration, event } = await passRecord(db, key);
    return servePassQrPng(registration, event, env);
  }
  throw new ApiError(404, 'This API route does not exist.', 'not_found');
}

async function passRecord(db, token) {
  const registration = TOKEN_REGEX.test(token) && await db.prepare('SELECT * FROM registrations WHERE token = ?')
    .bind(token).first();
  if (!registration) throw new ApiError(404, 'Visitor pass not found.', 'pass_not_found');
  if (registration.status === 'cancelled') throw new ApiError(410, 'This visitor pass was cancelled.', 'pass_cancelled');
  const event = eventFromRow(await eventRow(db, registration.event_id));
  return { registration, event };
}

async function handleEventApi(request, db, segments, params, actor, env, ctx) {
  const [, key, route, subkey, extra] = segments;
  const method = request.method;
  requireActor(actor);
  if (!key) {
    if (method === 'POST') {
      requireGlobal(actor);
      return createEvent(db, await readBody(request), actor);
    }
    if (method === 'GET') {
      const result = await db.prepare('SELECT * FROM events ORDER BY created_at ASC').all();
      const events = result.results.map(eventFromRow).filter((event) => canAccess(actor, event));
      return json({ events });
    }
  }
  const row = await eventRow(db, key);
  const event = eventFromRow(row);
  if (!canAccess(actor, event)) throw new ApiError(403, 'Access to this event is required.', 'forbidden');
  if (route === 'exhibitors' && segments.length <= 5) {
    requireManager(actor);
    return manageExhibitors(request, env, event, actor, subkey, extra, { readBody, dateValue }, ctx);
  }
  if (route === 'qrs' && !extra) {
    if (!(subkey === 'print' && request.method === 'POST') && !(subkey === 'templates' && request.method === 'GET')) requireManager(actor);
    return handleQrInventory(request, db, event, actor, subkey, readBody);
  }
  if (!route && method === 'GET') return json({ event, stats: await analyzeEvent(db, event, params) });
  if (!route && method === 'PATCH') {
    requireManager(actor);
    return editEvent(db, event, row, await readBody(request), actor, env, ctx);
  }
  if (!route && method === 'DELETE') {
    requireGlobal(actor);
    return deleteEventRecord(db, event, env, ctx);
  }
  if (route === 'stats' && !subkey && method === 'GET') {
    requireManager(actor);
    return json({ stats: await analyzeEvent(db, event, params) });
  }
  if (route === 'visitors' && !subkey && method === 'GET') return listVisitors(db, event, params, actor);
  if (route === 'visitors' && !subkey && method === 'POST') {
    requireManager(actor);
    return register(request, db, await readBody(request), event, { row, actor, env, ctx });
  }
  if (route === 'visitors' && subkey && !extra && method === 'GET') {
    requireManager(actor);
    return json({ visitor: visitorFromRow(await visitorRow(db, event.id, subkey), actor) });
  }
  if (route === 'visitors' && subkey && !extra && method === 'PATCH') {
    requireManager(actor);
    return changeVisitor(db, event, subkey, await readBody(request), actor, env, ctx);
  }
  if (route === 'visitors' && subkey && !extra && method === 'DELETE') {
    requireManager(actor);
    return deleteVisitorRecord(db, event, subkey, actor, env, ctx);
  }
  if (route === 'check-in' && !subkey && method === 'POST') {
    return checkIn(db, event, await readBody(request), actor);
  }
  if (route === 'report.csv' && !subkey && method === 'GET') {
    requireManager(actor);
    return exportVisitors(db, event, params, actor);
  }
  throw new ApiError(404, 'This API route does not exist.', 'not_found');
}

export async function handleApi(request, env, actor, ctx) {
  try {
    const url = new URL(request.url);
    const [prefix, ...segments] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (prefix !== 'api') return json({ error: 'This API route does not exist.', code: 'not_found' }, 404);
    const db = env.DB;
    if (!db) throw new ApiError(503, 'Event storage is unavailable.', 'storage_unavailable');
    await seedDatabase(db);
    if (segments[0] === 'events') return await handleEventApi(request, db, segments, url.searchParams, actor, env, ctx);
    if (segments[0] === 'uploads') return await handleUploadApi(request, actor, env);
    if (segments[0] === 'media') return await handleMediaApi(request, segments, env);
    if (segments[0] === 'storage') return await handleStorageApi(request, db, segments, actor, env);
    if (segments.length > 3) throw new ApiError(404, 'This API route does not exist.', 'not_found');
    return await handlePublicApi(request, db, segments, env, ctx);
  } catch (error) {
    if (error instanceof ExhibitorError) return json({ error: error.message }, error.status);
    if (error instanceof QrError) return json({ error: error.message }, error.status);
    if (error instanceof ApiError) return json({ error: error.message, code: error.code }, error.status);
    if (error instanceof URIError) return json({ error: 'The link is invalid.', code: 'invalid_link' }, 400);
    console.error('EventFlow API failure:', error.message);
    return json({ error: 'Something went wrong. Try again in a moment.', code: 'server_error' }, 500);
  }
}

function emailBackend(env) {
  if (env?.MAILER?.configured && typeof env.MAILER.send === 'function') return 'nodemailer';
  if (env?.RESEND_API_KEY?.trim() && env?.EMAIL_FROM?.trim()) return 'resend';
  return null;
}

function whatsappBackend(env) {
  if (env?.WAMOSY_API_KEY?.trim()) return 'wamosy';
  if (env?.WHATSAPP_TOKEN?.trim() && env?.WHATSAPP_PHONE_ID?.trim() && env?.WHATSAPP_TEMPLATE?.trim()) return 'meta';
  return null;
}

function deliveryAvailability(registration, env, event) {
  return {
    email: Boolean(registration.email && emailBackend(env) && event?.emailPassEnabled !== false),
    whatsapp: Boolean(registration.whatsapp && whatsappBackend(env) && event?.whatsappPassEnabled !== false),
  };
}

async function passEmailStatus(db, event, registration, env) {
  if (!deliveryAvailability(registration, env, event).email) return 'unavailable';
  try {
    return await deliveryStatus(db, event.id, registration.id, 'email');
  } catch {
    return 'failed';
  }
}

async function queueRegistrationEmail(request, db, event, registration, env, ctx) {
  if (!deliveryAvailability(registration, env, event).email) return 'unavailable';
  try {
    const claim = await claimDelivery(db, event.id, registration.id, 'email');
    if (!claim) return passEmailStatus(db, event, registration, env);
    const work = dispatchDelivery(request, db, event, registration, 'email', claim, env).catch(() => 'failed');
    if (typeof ctx?.waitUntil === 'function') {
      ctx.waitUntil(work);
      return 'queued';
    }
    return await work;
  } catch {
    return 'failed';
  }
}

function queueRegistrationWhatsApp(request, db, event, registration, env, ctx) {
  if (!deliveryAvailability(registration, env, event).whatsapp) return;
  const work = (async () => {
    const claim = await claimDelivery(db, event.id, registration.id, 'whatsapp');
    if (!claim) return;
    await dispatchDelivery(request, db, event, registration, 'whatsapp', claim, env);
  })().catch((error) => {
    console.warn('WhatsApp pass dispatch skipped:', error?.message || error?.name);
  });
  if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(work);
}

async function deliverPass(request, db, event, registration, env) {
  const { channel } = await readBody(request);
  if (!['email', 'whatsapp'].includes(channel)) throw new ApiError(400, 'Select an available delivery channel.');
  if (!deliveryAvailability(registration, env, event)[channel]) {
    throw new ApiError(503, 'This delivery channel is unavailable. Download or print your pass here.', 'delivery_unavailable');
  }

  const claim = await claimDelivery(db, event.id, registration.id, channel);
  if (!claim) {
    const status = await deliveryStatus(db, event.id, registration.id, channel);
    if (status === 'sent' || (channel === 'email' && status === 'queued')) {
      return json({ delivery: { channel, status } });
    }
    throw new ApiError(409, 'A delivery is pending or the retry limit was reached. You can download your pass here.',
      'delivery_limit');
  }

  const status = await dispatchDelivery(request, db, event, registration, channel, claim, env);
  if (status !== 'sent') {
    throw new ApiError(502, 'The provider could not accept this delivery. Try again or download your pass here.',
      'delivery_failed');
  }
  return json({ delivery: { channel, status } });
}

async function deliveryStatus(db, eventId, registrationId, channel) {
  const prior = await db.prepare(`
    SELECT status, created_at FROM notification_logs WHERE event_id = ? AND visitor_id = ? AND channel = ?
    ORDER BY status = 'sent' DESC, created_at DESC, rowid DESC LIMIT 1
  `).bind(eventId, registrationId, channel).first();
  if (prior?.status === 'sent') return 'sent';
  if (prior?.status === 'processing' && Date.now() - Date.parse(prior.created_at) < DELIVERY_LEASE_MS) return 'queued';
  return 'failed';
}

async function claimDelivery(db, eventId, registrationId, channel) {
  const now = new Date().toISOString();
  const stale = new Date(Date.now() - DELIVERY_LEASE_MS).toISOString();
  return db.prepare(`
    INSERT INTO notification_logs (id, event_id, visitor_id, channel, status, created_at)
    SELECT ?, ?, ?, ?, 'processing', ?
    WHERE EXISTS (SELECT 1 FROM registrations WHERE id = ? AND status = 'active')
      AND (
        SELECT COUNT(*) FROM notification_logs WHERE event_id = ? AND visitor_id = ? AND channel = ?
      ) < 3
      AND NOT EXISTS (
        SELECT 1 FROM notification_logs WHERE event_id = ? AND visitor_id = ? AND channel = ?
          AND (status = 'sent' OR (status = 'processing' AND created_at > ?))
      )
    RETURNING id
  `).bind(crypto.randomUUID(), eventId, registrationId, channel, now, registrationId,
    eventId, registrationId, channel, eventId, registrationId, channel, stale).first('id');
}

async function dispatchDelivery(request, db, event, registration, channel, claim, env) {
  const passUrl = new URL('/pass/' + registration.token, request.url).href;
  let providerId;
  try {
    const current = await db.prepare('SELECT status, email, whatsapp FROM registrations WHERE id = ?')
      .bind(registration.id).first();
    if (current?.status !== 'active' || current[channel] !== registration[channel]) {
      throw new Error('Delivery contact changed.');
    }
    if (channel === 'email') {
      await limitRecipient(db, registration.email);
      providerId = await sendPassEmail(registration, event, passUrl, env);
    } else {
      await waitForWhatsAppSlot(db, env);
      const stillActive = await db.prepare('SELECT status, whatsapp FROM registrations WHERE id = ?')
        .bind(registration.id).first();
      if (stillActive?.status !== 'active' || stillActive.whatsapp !== registration.whatsapp) {
        throw new Error('Delivery contact changed.');
      }
      providerId = await sendPassWhatsApp(registration, event, passUrl, env);
    }
  } catch (error) {
    console.warn(`Pass ${channel} delivery failed:`, error?.message || error?.name || 'unknown error');
    await completeDelivery(db, claim, 'failed', null);
    return 'failed';
  }
  await completeDelivery(db, claim, 'sent', providerId);
  return 'sent';
}

async function completeDelivery(db, id, status, providerId) {
  await db.prepare(`
    UPDATE notification_logs SET status = ?, completed_at = ?, provider_message_id = ? WHERE id = ?
  `).bind(status, new Date().toISOString(), providerId, id).run();
}

async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function limitRecipient(db, address) {
  const scope = await digest('pass-email:' + address);
  const window = Math.floor(Date.now() / 600_000) * 10;
  const result = await db.prepare(`
    INSERT INTO request_quota (scope, window, count) VALUES (?, ?, 1)
    ON CONFLICT (scope, window) DO UPDATE SET count = count + 1
    RETURNING count
  `).bind(scope, window).first();
  if (result.count > 6) throw new Error('Delivery recipient limit reached.');
}

function renderEmailGreeting(template, registration, event, passUrl) {
  const source = shortText(template, 3000) || EVENT_DEFAULTS.emailGreeting;
  const location = [event.venue, event.address].filter((value, index, all) =>
    value && (index === 0 ? !all[1]?.startsWith(value) : true)).join(' · ');
  const values = {
    name: registration.name || '',
    event: event.name || '',
    id: registration.id || '',
    dates: passDates(event) || '',
    venue: location || '',
    link: passUrl || '',
  };
  return source
    .replace(/\{(name|event|id|dates|venue|link)\}/gi, (_, key) => values[key.toLowerCase()] ?? '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeEmailHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function renderEmailGreetingHtml(text, event) {
  const brandHex = /^#[a-f0-9]{6}$/i.test(event?.color || '') ? event.color : '#115435';
  const paragraphs = text
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p style="margin:0 0 14px 0;line-height:1.6;color:#183126;">${escapeEmailHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:20px 12px;background-color:#f6f8f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;color:#183126;">
  <div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e0e8de;border-radius:12px;padding:28px 28px 20px 28px;">
    <div style="font-size:16px;font-weight:700;color:${brandHex};padding-bottom:14px;margin-bottom:18px;border-bottom:1px solid #e6ece5;">${escapeEmailHtml(event.name)}</div>
    ${paragraphs}
    <p style="margin:22px 0 0 0;padding-top:14px;border-top:1px solid #eef2ec;font-size:12px;color:#53645a;line-height:1.5;">You received this transactional confirmation because you registered for ${escapeEmailHtml(event.name)}.</p>
  </div>
</body>
</html>`;
}

async function sendPassEmail(registration, event, passUrl, env) {
  const cleanEvent = event.name.replace(/[\r\n]/g, ' ').trim();
  const subject = `${cleanEvent} — Registration Confirmed (${registration.id})`;
  let attachment;
  try {
    attachment = await createPassAttachment(registration, event, env);
  } catch (error) {
    console.warn('Pass PDF unavailable:', error.name);
  }
  const text = renderEmailGreeting(event.emailGreeting, registration, event, passUrl);
  const html = renderEmailGreetingHtml(text, event);

  if (emailBackend(env) === 'nodemailer') {
    const messageId = await env.MAILER.send({
      to: registration.email,
      subject,
      text,
      html,
      attachment,
    });
    return shortText(messageId, 200) || null;
  }

  const parameters = {
    from: env.EMAIL_FROM,
    to: [registration.email],
    subject,
    text,
    html,
    ...(attachment ? { attachments: [attachment] } : {}),
  };
  // Keep retries for the same registration and address idempotent even if a delivery log was not updated.
  const key = await digest(registration.id + '\0' + registration.email);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.RESEND_API_KEY,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'eventflow-pass-' + key,
    },
    body: JSON.stringify(parameters),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Email delivery was rejected.');
  return shortText((await response.json()).id, 200) || null;
}

function passQrKey(registration, event) {
  const folder = slugText(event.slug || event.id) || 'event';
  return `qr/${folder}/${registration.id}.png`;
}

async function ensurePassQrUrl(registration, event, passUrl, env) {
  const cfg = s3Config(env);
  if (cfg) {
    const key = passQrKey(registration, event);
    const bytes = await createQrPngBytes(registration.token);
    await putObject(cfg, key, bytes, 'image/png');
    return presignGetObject(cfg, key, 86_400);
  }
  return new URL('/api/pass/' + encodeURIComponent(registration.token) + '/qr.png', passUrl).href;
}

async function servePassQrPng(registration, event, env) {
  const cfg = s3Config(env);
  if (cfg) {
    try {
      const existing = await getObject(cfg, passQrKey(registration, event));
      if (existing) {
        return new Response(existing.body, {
          headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' },
        });
      }
    } catch { /* Generate fresh below */ }
  }
  const bytes = await createQrPngBytes(registration.token);
  if (cfg) putObject(cfg, passQrKey(registration, event), bytes, 'image/png').catch(() => {});
  return new Response(bytes, {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' },
  });
}

async function waitForWhatsAppSlot(db, env) {
  const configured = Number(env?.WHATSAPP_DELAY_MS);
  const gapMs = Number.isFinite(configured) && configured >= 0 ? configured : WHATSAPP_DELAY_MS;
  if (!gapMs) return;
  let sendAt;
  const now = Date.now();
  if (db) {
    try {
      const scheduled = await db.prepare(`
        INSERT INTO request_quota (scope, window, count)
        VALUES (?, ?, ?)
        ON CONFLICT (scope, window) DO UPDATE SET count = MAX(excluded.count, request_quota.count + ?)
        RETURNING count
      `).bind(WHATSAPP_PACING_SCOPE, WHATSAPP_PACING_WINDOW, now, gapMs).first('count');
      if (Number.isFinite(scheduled)) {
        sendAt = scheduled;
        localWhatsAppNextAt = Math.max(localWhatsAppNextAt, scheduled + gapMs);
      }
    } catch (error) {
      console.warn('WhatsApp pacing reservation failed, using local timer:', error?.message || error?.name);
    }
  }
  if (!Number.isFinite(sendAt)) {
    const fallbackNow = Date.now();
    sendAt = Math.max(fallbackNow, localWhatsAppNextAt);
    localWhatsAppNextAt = sendAt + gapMs;
  }
  const waitMs = sendAt - Date.now();
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
}

async function sendPassWhatsApp(registration, event, passUrl, env) {
  if (whatsappBackend(env) === 'wamosy') {
    const apiKey = env.WAMOSY_API_KEY.trim();
    const rawTemplateId = String(env.WAMOSY_TEMPLATE_ID || '76').trim();
    const templateId = /^\d+$/.test(rawTemplateId) ? Number(rawTemplateId) : rawTemplateId;
    const headerImageUrl = await ensurePassQrUrl(registration, event, passUrl, env);
    const eventDates = passDates(event) || 'TBA';
    const payload = {
      template_id: templateId,
      recipient_phone: registration.whatsapp.replace(/\D/g, ''),
      recipient_name: registration.name,
      params_json: JSON.stringify([registration.name, registration.id, eventDates]),
      header_image_url: headerImageUrl,
    };
    const response = await fetch(`https://wamosy.com/a${encodeURIComponent(apiKey)}/sent-message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12_000),
    });
    const rawText = await response.text().catch(() => '');
    let result = null;
    try {
      result = rawText ? JSON.parse(rawText) : null;
    } catch {
      result = null;
    }
    const rejected = !response.ok
      || result?.response === 'error'
      || result?.status === 'failed'
      || result?.status === 'error'
      || Boolean(result?.error)
      || (result && Object.hasOwn(result, 'message_id') && !result.message_id);
    if (rejected) {
      console.warn('Wamosy WhatsApp delivery rejected:', response.status, rawText.slice(0, 300));
      throw new Error(shortText(result?.message || result?.error, 200) || 'WhatsApp delivery was rejected.');
    }
    return shortText(String(result?.message_id || result?.id || result?.data?.id || 'wamosy-sent'), 200) || null;
  }

  const phoneId = String(env.WHATSAPP_PHONE_ID);
  const version = env.WHATSAPP_API_VERSION || 'v23.0';
  if (!/^\d+$/.test(phoneId) || !/^v\d+\.\d+$/.test(version)) throw new Error('WhatsApp configuration is invalid.');
  const parameters = {
    messaging_product: 'whatsapp',
    to: registration.whatsapp.replace(/\D/g, ''),
    type: 'template',
    template: {
      name: env.WHATSAPP_TEMPLATE,
      language: { code: env.WHATSAPP_TEMPLATE_LANGUAGE || 'en' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: passUrl }] }],
    },
  };
  const response = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.WHATSAPP_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(parameters),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('WhatsApp delivery was rejected.');
  const result = await response.json();
  return shortText(result.messages?.[0]?.id, 200) || null;
}

const IMAGE_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MEDIA_KEY_REGEX = /^uploads\/[a-z0-9][a-z0-9/_-]{1,180}\.(?:png|jpe?g|webp|gif)$/i;

function mediaKeyFromUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('/api/media/')) return null;
  const key = url.slice('/api/media/'.length);
  return key && !key.includes('..') && MEDIA_KEY_REGEX.test(key) ? key : null;
}

function decodeBase64(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function passPdfKey(registration, event) {
  const folder = slugText(event.slug || event.id) || 'event';
  return `passes/${folder}/${registration.id}-ticket-v2.pdf`;
}

async function archivePassPdf(registration, event, env) {
  const cfg = s3Config(env);
  if (!cfg) return null;
  const attachment = await createPassAttachment(registration, event, env);
  const bytes = decodeBase64(attachment.content);
  const key = passPdfKey(registration, event);
  await putObject(cfg, key, bytes, 'application/pdf');
  return { key, filename: attachment.filename, bytes };
}

function queuePassArchive(registration, event, env, ctx) {
  if (!s3Config(env)) return;
  const work = archivePassPdf(registration, event, env).catch((error) => {
    console.warn('S3 pass archive skipped:', error?.message || error?.name);
  });
  if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(work);
}

async function servePassPdf(registration, event, env) {
  const filename = `${registration.id}-visitor-pass.pdf`;
  const cfg = s3Config(env);
  if (cfg) {
    try {
      const existing = await getObject(cfg, passPdfKey(registration, event));
      if (existing) {
        return new Response(existing.body, {
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Cache-Control': 'private, max-age=300',
          },
        });
      }
    } catch (error) {
      console.warn('S3 pass lookup failed:', error?.message || error?.name);
    }
  }
  const attachment = await createPassAttachment(registration, event, env);
  const bytes = decodeBase64(attachment.content);
  if (cfg) {
    putObject(cfg, passPdfKey(registration, event), bytes, 'application/pdf').catch(() => {});
  }
  return new Response(bytes, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, max-age=300',
    },
  });
}

async function handleUploadApi(request, actor, env) {
  requireActor(actor);
  requireManager(actor);
  if (request.method !== 'POST') throw new ApiError(405, 'Method not allowed.', 'method_not_allowed');
  const cfg = s3Config(env);
  if (!cfg) throw new ApiError(503, 'AWS S3 storage is not configured.', 'storage_not_configured');

  const form = await request.formData().catch(() => {
    throw new ApiError(400, 'Upload the image using multipart form data.');
  });
  const file = form.get('file');
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
    throw new ApiError(400, 'Choose an image file to upload.');
  }
  const ext = IMAGE_EXTENSIONS[file.type];
  if (!ext) throw new ApiError(400, 'Choose a PNG, JPG, WebP, or GIF image.');
  if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(413, 'Image uploads must be 5 MB or smaller.');

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new ApiError(400, 'Choose a valid image file up to 5 MB.');
  }
  const kind = slugText(String(form.get('kind') || 'asset')) || 'asset';
  const eventFolder = slugText(String(form.get('event') || '')) || 'general';
  const key = `uploads/${eventFolder}/${kind}-${crypto.randomUUID()}.${ext}`;
  const uploaded = await putObject(cfg, key, bytes, file.type);
  return json({
    key: uploaded.key,
    url: '/api/media/' + uploaded.key,
    bucket: cfg.bucket,
    region: cfg.region,
    size: bytes.byteLength,
    contentType: file.type,
  }, 201);
}

async function handleMediaApi(request, segments, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    throw new ApiError(405, 'Method not allowed.', 'method_not_allowed');
  }
  const key = segments.slice(1).join('/');
  if (!key || key.includes('..') || !MEDIA_KEY_REGEX.test(key)) {
    throw new ApiError(404, 'Media asset not found.', 'media_not_found');
  }
  const cfg = s3Config(env);
  if (!cfg) throw new ApiError(404, 'Media asset not found.', 'media_not_found');
  const object = await getObject(cfg, key);
  if (!object) throw new ApiError(404, 'Media asset not found.', 'media_not_found');
  const contentType = IMAGE_EXTENSIONS[object.contentType] ? object.contentType : 'application/octet-stream';
  return new Response(request.method === 'HEAD' ? null : object.body, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=86400',
      ...(object.etag ? { ETag: object.etag } : {}),
    },
  });
}

async function handleStorageApi(request, db, segments, actor, env) {
  requireActor(actor);
  requireGlobal(actor);
  const action = segments[1];
  const cfg = s3Config(env);
  if (action === 'status' && request.method === 'GET') {
    if (!cfg) return json({ configured: false, connected: false, bucket: null, region: null, backups: [], counts: null });
    let connected = false;
    let backups = [];
    let uploadsCount = 0;
    let passesCount = 0;
    try {
      connected = await headBucket(cfg);
      if (connected) {
        const [backupItems, uploadItems, passItems] = await Promise.all([
          listObjects(cfg, 'backups/', 20),
          listObjects(cfg, 'uploads/', 100),
          listObjects(cfg, 'passes/', 100),
        ]);
        backups = backupItems
          .filter((item) => item.key !== 'backups/latest.json')
          .sort((a, b) => b.lastModified.localeCompare(a.lastModified))
          .slice(0, 10);
        uploadsCount = uploadItems.length;
        passesCount = passItems.length;
      }
    } catch {
      connected = false;
    }
    return json({
      configured: true,
      connected,
      bucket: cfg.bucket,
      region: cfg.region,
      counts: { uploads: uploadsCount, passes: passesCount, backups: backups.length },
      backups,
    });
  }
  if (action === 'backup' && request.method === 'POST') {
    if (!cfg) throw new ApiError(503, 'AWS S3 storage is not configured.', 'storage_not_configured');
    const [events, registrations, attendance, scanLogs, auditLogs, staff, notifications, qrs, printJobs, printItems, printTemplates, exhibitorAccounts, exhibitors, exhibitorVisits, exhibitorEmails] = await db.batch([
      db.prepare('SELECT * FROM events ORDER BY created_at ASC'),
      db.prepare('SELECT * FROM registrations ORDER BY created_at ASC'),
      db.prepare('SELECT * FROM attendance ORDER BY checked_at ASC'),
      db.prepare('SELECT * FROM scan_logs ORDER BY scanned_at ASC'),
      db.prepare('SELECT * FROM audit_logs ORDER BY created_at ASC'),
      db.prepare('SELECT * FROM eventflow_staff ORDER BY created_at ASC'),
      db.prepare('SELECT * FROM notification_logs ORDER BY created_at ASC'),
      db.prepare('SELECT * FROM prebuilt_qrs ORDER BY event_id, number'),
      db.prepare('SELECT * FROM qr_print_jobs ORDER BY created_at ASC'),
      db.prepare('SELECT * FROM qr_print_items'),
      db.prepare('SELECT * FROM qr_print_templates'),
      db.prepare('SELECT * FROM exhibitor_accounts'),
      db.prepare('SELECT * FROM exhibitors'),
      db.prepare('SELECT * FROM exhibitor_visits'),
      db.prepare('SELECT * FROM exhibitor_emails'),
    ]);
    const createdAt = new Date().toISOString();
    const snapshot = {
      version: 1,
      createdAt,
      counts: {
        events: events.results.length,
        registrations: registrations.results.length,
        attendance: attendance.results.length,
        scanLogs: scanLogs.results.length,
        auditLogs: auditLogs.results.length,
        staff: staff.results.length,
        notifications: notifications.results.length,
        prebuiltQrs: qrs.results.length,
        qrPrintJobs: printJobs.results.length,
        qrPrintTemplates: printTemplates.results.length,
        exhibitors: exhibitors.results.length,
        exhibitorVisits: exhibitorVisits.results.length,
      },
      tables: {
        events: events.results,
        registrations: registrations.results,
        attendance: attendance.results,
        scan_logs: scanLogs.results,
        audit_logs: auditLogs.results,
        eventflow_staff: staff.results,
        notification_logs: notifications.results,
        prebuilt_qrs: qrs.results,
        qr_print_jobs: printJobs.results,
        qr_print_items: printItems.results,
        qr_print_templates: printTemplates.results,
        exhibitor_accounts: exhibitorAccounts.results,
        exhibitors: exhibitors.results,
        exhibitor_visits: exhibitorVisits.results,
        exhibitor_emails: exhibitorEmails.results,
      },
    };
    const payload = JSON.stringify(snapshot, null, 2);
    const stamp = createdAt.replace(/[:.]/g, '-');
    const key = `backups/eventflow-backup-${stamp}.json`;
    await Promise.all([
      putObject(cfg, key, payload, 'application/json'),
      putObject(cfg, 'backups/latest.json', payload, 'application/json'),
    ]);
    return json({
      ok: true,
      key,
      bucket: cfg.bucket,
      region: cfg.region,
      createdAt,
      counts: snapshot.counts,
    }, 201);
  }
  throw new ApiError(404, 'Storage endpoint not found.', 'not_found');
}
