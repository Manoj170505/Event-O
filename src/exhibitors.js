import { hashCode, hashPassword, verifyPassword, json } from './auth.js';

export class ExhibitorError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const text = (value, limit = 200) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const nowIso = () => new Date().toISOString();
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
const COOKIE = 'ef_exhibitor_session';

async function bodyOf(request) {
  const raw = await request.text();
  if (raw.length > 16000) throw new ExhibitorError(413, 'This request is too large.');
  try { const body = JSON.parse(raw); if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(); return body; }
  catch { throw new ExhibitorError(400, 'Send a valid JSON object.'); }
}

async function quota(db, key, limit, minutes = 10) {
  const scope = await hashCode('exhibitor:' + key);
  const window = Math.floor(Date.now() / (minutes * 60000));
  const row = await db.prepare(`INSERT INTO request_quota (scope, window, count) VALUES (?, ?, 1)
    ON CONFLICT (scope, window) DO UPDATE SET count = count + 1 RETURNING count`).bind(scope, window).first();
  if (row.count > limit) throw new ExhibitorError(429, 'Too many attempts. Please try again later.');
}
const clientIp = request => request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
const cookie = (request, token, age = 604800) => `${COOKIE}=${token}; Path=/api/exhibitor; HttpOnly; SameSite=Lax; Max-Age=${age}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;

async function session(request, db) {
  const value = request.headers.get('cookie')?.split(';').map(p => p.trim()).find(p => p.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  if (!/^[a-f0-9]{64}$/.test(value || '')) return null;
  const tokenHash = await hashCode(value);
  const account = await db.prepare(`SELECT a.* FROM exhibitor_accounts a JOIN exhibitor_sessions s ON s.account_id = a.id
    WHERE s.token_hash = ? AND s.expires_at > ?`).bind(tokenHash, nowIso()).first();
  return account ? { ...account, tokenHash } : null;
}

function emailAvailable(env) {
  return Boolean(env.MAILER?.configured || (env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim()));
}
async function email(env, account, kind, subject, message, ctx) {
  const id = crypto.randomUUID();
  const available = emailAvailable(env);
  await env.DB.prepare('INSERT INTO exhibitor_emails (id, account_id, kind, status, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, account.id, kind, available ? 'queued' : 'unavailable', nowIso()).run();
  if (!available) return 'unavailable';
  const work = (async () => {
    let status = 'sent';
    try {
      if (env.MAILER?.configured) await env.MAILER.send({ to: account.email, subject, text: message });
      else {
        const response = await fetch('https://api.resend.com/emails', { method: 'POST',
          headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': 'exhibitor-' + id },
          body: JSON.stringify({ from: env.EMAIL_FROM, to: [account.email], subject, text: message }), signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error('Email rejected');
      }
    } catch { status = 'failed'; }
    await env.DB.prepare('UPDATE exhibitor_emails SET status = ?, completed_at = ? WHERE id = ?').bind(status, nowIso(), id).run();
    return status;
  })();
  if (typeof ctx?.waitUntil === 'function') { ctx.waitUntil(work.catch(() => {})); return 'queued'; }
  return work;
}

async function setupEmail(request, env, account, ctx) {
  const recent = await env.DB.prepare('SELECT created_at FROM exhibitor_setup_tokens WHERE account_id = ? ORDER BY created_at DESC LIMIT 1').bind(account.id).first();
  if (recent && Date.now() - Date.parse(recent.created_at) < 60000) {
    const last = await env.DB.prepare("SELECT status FROM exhibitor_emails WHERE account_id = ? AND kind = 'setup' ORDER BY created_at DESC LIMIT 1").bind(account.id).first();
    return last?.status || 'queued';
  }
  if (!emailAvailable(env)) return email(env, account, 'setup', '', '', ctx);
  const token = random();
  await env.DB.prepare('INSERT INTO exhibitor_setup_tokens (token_hash, account_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(await hashCode(token), account.id, new Date(Date.now() + 86400000).toISOString(), nowIso()).run();
  const url = new URL('/exhibitor/setup', request.url); url.hash = token;
  return email(env, account, 'setup', 'Set your EventFlow exhibitor password',
    `Hello ${account.username},\n\nSet or reset your exhibitor password using this single-use link, valid for 24 hours:\n${url.href}\n\nYour username: ${account.username}\nIf you did not request this, you can ignore this email.`, ctx);
}

function profile(row) {
  return { id: row.id, eventId: row.event_id, accountId: row.account_id, businessName: row.business_name,
    contactName: row.contact_name, email: row.email, username: row.username, mobile: row.mobile,
    status: row.status, stall: row.stall, startsOn: row.starts_on, endsOn: row.ends_on,
    values: JSON.parse(row.form_values), revision: row.revision, createdAt: row.created_at,
    emailVerified: Boolean(row.email_verified_at), accountReady: Boolean(row.password_hash), emailStatus: row.email_status || null };
}

export async function registerExhibitor(request, env, event, row, body, validateValues, ctx) {
  await quota(env.DB, 'registration:' + clientIp(request), 20);
  if (body.consent !== true) throw new ExhibitorError(400, 'Accept the exhibitor privacy notice.');
  const values = validateValues(event.exhibitorFields, body.values);
  const username = text(body.username, 80).toLowerCase();
  if (!/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(username)) throw new ExhibitorError(400, 'Use a username of 3–40 letters, numbers, dots, underscores or hyphens.');
  const existing = await env.DB.prepare('SELECT * FROM exhibitor_accounts WHERE email = ? OR username = ?').bind(values.email, username).all();
  if (existing.results.some(a => a.email !== values.email || a.username !== username)) throw new ExhibitorError(409, 'This email or username is already in use. Use your existing exhibitor account details.');
  const account = existing.results[0] || { id: crypto.randomUUID(), email: values.email, username, password_hash: null };
  const id = crypto.randomUUID(), now = nowIso();
  const status = event.exhibitorApprovalRequired ? 'pending' : 'approved';
  try {
    const results = await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO exhibitor_accounts (id, email, username, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .bind(account.id, account.email, username, now, now),
      env.DB.prepare(`INSERT INTO exhibitors (id, event_id, account_id, business_name, contact_name, mobile, form_values, consent_at, status, created_at, updated_at)
        SELECT ?, e.id, a.id, ?, ?, ?, ?, ?, ?, ?, ? FROM events e JOIN exhibitor_accounts a ON a.email = ? AND a.username = ?
        WHERE e.id = ? AND e.revision = ? AND json_extract(e.settings, '$.exhibitorsEnabled') = 1`)
        .bind(id, values.organization, values.name, values.mobile || '', JSON.stringify(values), now, status, now, now,
          account.email, username, event.id, row.revision),
    ]);
    if (!results[1].meta.changes) throw new ExhibitorError(409, 'The form changed. Refresh and try again.');
  } catch (error) {
    if (/UNIQUE/i.test(String(error))) throw new ExhibitorError(409, 'An exhibitor application already exists for this account and event. Sign in to view it.');
    throw error;
  }
  const actual = await env.DB.prepare('SELECT * FROM exhibitor_accounts WHERE email = ?').bind(account.email).first();
  const emailStatus = actual.password_hash
    ? await email(env, actual, 'application', 'Exhibitor application received', `Your application for ${event.name} was received. Status: ${status}.\nSign in at ${new URL('/exhibitor', request.url).href}`, ctx)
    : await setupEmail(request, env, actual, ctx);
  return json({ id, status, emailStatus, accountReady: Boolean(actual.password_hash) }, 201);
}

export async function manageExhibitors(request, env, event, actor, id, action, helpers, ctx) {
  const db = env.DB, params = new URL(request.url).searchParams;
  if (!id && request.method === 'GET') {
    const offset = Math.max(0, Math.trunc(Number(params.get('offset'))) || 0);
    const search = text(params.get('q'), 100), status = text(params.get('status'), 20);
    const where = `x.event_id = ? AND (? = '' OR x.status = ?) AND (? = '' OR instr(lower(x.business_name || ' ' || x.contact_name || ' ' || a.email), lower(?)) > 0)`;
    const args = [event.id, status, status, search, search];
    const [rows, total] = await db.batch([
      db.prepare(`SELECT x.*, a.email, a.username, a.password_hash, a.email_verified_at,
        (SELECT status FROM exhibitor_emails m WHERE m.account_id = a.id ORDER BY created_at DESC, rowid DESC LIMIT 1) AS email_status
        FROM exhibitors x JOIN exhibitor_accounts a ON a.id = x.account_id WHERE ${where} ORDER BY x.created_at DESC, x.id LIMIT 50 OFFSET ?`).bind(...args, offset),
      db.prepare(`SELECT COUNT(*) n FROM exhibitors x JOIN exhibitor_accounts a ON a.id = x.account_id WHERE ${where}`).bind(...args),
    ]);
    return json({ exhibitors: rows.results.map(profile), total: total.results[0].n, offset });
  }
  const existing = id && await db.prepare('SELECT x.*, a.email, a.username, a.password_hash, a.email_verified_at FROM exhibitors x JOIN exhibitor_accounts a ON a.id = x.account_id WHERE x.id = ? AND x.event_id = ?').bind(id, event.id).first();
  if (!existing) throw new ExhibitorError(404, 'Exhibitor not found.');
  const account = { id: existing.account_id, email: existing.email, username: existing.username };
  if (action === 'invite' && request.method === 'POST') {
    await quota(db, 'invite:' + actor.id + ':' + id, 6);
    const emailStatus = !existing.password_hash
      ? await setupEmail(request, env, account, ctx)
      : await email(env, account, 'portal', 'Your EventFlow exhibitor portal', `Your exhibitor application for ${event.name} is ${existing.status}.\nUsername: ${account.username}\nSign in: ${new URL('/exhibitor', request.url).href}`, ctx);
    return json({ emailStatus });
  }
  if (!action && request.method === 'PATCH') {
    const body = await helpers.readBody(request);
    if (body.revision !== existing.revision) throw new ExhibitorError(409, 'This exhibitor was updated. Refresh and try again.');
    const status = body.status || existing.status;
    if (!['pending', 'approved', 'rejected', 'suspended'].includes(status)) throw new ExhibitorError(400, 'Choose a valid application status.');
    const stall = text(body.stall ?? existing.stall, 80);
    const starts = helpers.dateValue(body.startsOn ?? existing.starts_on, 'rental start');
    const ends = helpers.dateValue(body.endsOn ?? existing.ends_on, 'rental end');
    if (Boolean(starts) !== Boolean(ends) || (starts && starts > ends)) throw new ExhibitorError(400, 'Enter both rental dates, with the end on or after the start.');
    if ((starts && event.startsOn && starts < event.startsOn) || (ends && event.endsOn && ends > event.endsOn)) throw new ExhibitorError(400, 'Rental dates must be within the event dates.');
    const now = nowIso();
    const result = await db.prepare(`UPDATE exhibitors SET status = ?, stall = ?, starts_on = ?, ends_on = ?, revision = revision + 1, updated_at = ?
      WHERE id = ? AND event_id = ? AND revision = ? AND NOT EXISTS (
        SELECT 1 FROM exhibitors other WHERE other.event_id = ? AND other.id <> ? AND other.status = 'approved' AND ? = 'approved'
        AND ? <> '' AND lower(other.stall) = lower(?)
        AND COALESCE(NULLIF(other.starts_on, ''), '0000-01-01') <= ? AND COALESCE(NULLIF(other.ends_on, ''), '9999-12-31') >= ?)`)
      .bind(status, stall, starts, ends, now, id, event.id, body.revision, event.id, id, status, stall, stall, ends || '9999-12-31', starts || '0000-01-01').run();
    if (!result.meta.changes) throw new ExhibitorError(409, 'The stall is already assigned for those dates, or the record changed. Refresh and try again.');
    const emailStatus = status !== existing.status
      ? await email(env, account, 'status', 'Exhibitor application updated', `Your application for ${event.name} is now ${status}.\nStall: ${stall || 'Not assigned'}\nRental dates: ${starts || event.startsOn || 'To be confirmed'} to ${ends || event.endsOn || 'To be confirmed'}\nPortal: ${new URL('/exhibitor', request.url).href}`, ctx)
      : null;
    return json({ ok: true, emailStatus });
  }
  throw new ExhibitorError(404, 'Exhibitor endpoint not found.');
}

async function membership(db, id, account) {
  const row = await db.prepare(`SELECT x.*, a.email, a.username, a.email_verified_at, a.password_hash,
    e.name AS event_name, e.slug, e.status AS event_status, e.starts_on AS event_start, e.ends_on AS event_end, e.settings AS event_settings
    FROM exhibitors x JOIN events e ON e.id = x.event_id JOIN exhibitor_accounts a ON a.id = x.account_id
    WHERE x.id = ? AND x.account_id = ?`).bind(id, account.id).first();
  if (!row) throw new ExhibitorError(404, 'Exhibitor assignment not found.');
  return row;
}
function enabled(row) {
  const settings = JSON.parse(row.event_settings);
  return row.status === 'approved' && settings.exhibitorsEnabled === true && !['inactive', 'archived'].includes(row.event_status);
}
function memberInfo(row) {
  const settings = JSON.parse(row.event_settings);
  return { ...profile(row), eventName: row.event_name, eventSlug: row.slug, enabled: enabled(row),
    eventStartsOn: row.event_start, eventEndsOn: row.event_end, shareContacts: settings.exhibitorShareContacts === true };
}
async function dashboard(db, member, params, exporting = false) {
  const offset = exporting ? 0 : Math.max(0, Math.trunc(Number(params.get('offset'))) || 0);
  const search = text(params.get('q'), 100);
  const from = params.get('from') || '', to = params.get('to') || '';
  for (const value of [from, to]) if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) throw new ExhibitorError(400, 'Enter valid visit dates.');
  if (from && to && from > to) throw new ExhibitorError(400, 'The start date must be before the end date.');
  const condition = `v.exhibitor_id = ? AND (? = '' OR instr(lower(r.name), lower(?)) > 0) AND (? = '' OR v.visit_day >= ?) AND (? = '' OR v.visit_day <= ?)`;
  const bindings = [member.id, search, search, from, from, to, to];
  const share = JSON.parse(member.event_settings).exhibitorShareContacts === true;
  const [stats, rows, total] = await db.batch([
    db.prepare(`SELECT COUNT(*) visits, COUNT(DISTINCT visitor_id) visitors, COUNT(CASE WHEN visit_day = ? THEN 1 END) today
      FROM exhibitor_visits WHERE exhibitor_id = ?`).bind(today(), member.id),
    db.prepare(`SELECT v.id, v.created_at, v.visit_day, v.share_contacts, r.name, r.category, r.email, r.mobile
      FROM exhibitor_visits v JOIN registrations r ON r.id = v.visitor_id WHERE ${condition}
      ORDER BY v.created_at DESC, v.id LIMIT ? OFFSET ?`).bind(...bindings, exporting ? 100001 : 50, offset),
    db.prepare(`SELECT COUNT(*) n FROM exhibitor_visits v JOIN registrations r ON r.id = v.visitor_id
      WHERE ${condition}`).bind(...bindings),
  ]);
  return { stats: stats.results[0], visits: rows.results.map(r => ({ id: r.id, name: r.name, category: r.category,
    visitedAt: r.created_at, day: r.visit_day, ...(share && r.share_contacts ? { email: r.email, mobile: r.mobile } : {}) })), total: total.results[0].n, offset };
}

async function scanVisitor(db, member, account, body) {
  if (!enabled(member)) throw new ExhibitorError(403, 'This exhibitor assignment is not active.');
  if (!member.stall) throw new ExhibitorError(409, 'Ask the organizer to assign your stall before scanning visitors.');
  if (body.consent !== true) throw new ExhibitorError(400, 'Ask for the visitor’s agreement before recording a stall visit.');
  const day = today();
  const start = member.starts_on || member.event_start, end = member.ends_on || member.event_end;
  if ((start && day < start) || (end && day > end)) throw new ExhibitorError(409, 'Scanning is available only during your event or rental dates.');
  const raw = text(body.token, 1500);
  const tag = /^EFQ-[\w-]{43}$/.test(raw) ? raw : '';
  const pass = /^[\w-]{43}$/.test(raw) ? raw : raw.match(/(?:^|\/)pass\/([\w-]{43})(?:[/?#]|$)/)?.[1];
  const visitor = tag
    ? await db.prepare("SELECT r.* FROM prebuilt_qrs q JOIN registrations r ON r.id = q.visitor_id WHERE q.token = ? AND q.status = 'assigned' AND q.event_id = ? AND r.status = 'active'").bind(tag, member.event_id).first()
    : pass && await db.prepare("SELECT * FROM registrations WHERE token = ? AND event_id = ? AND status = 'active'").bind(pass, member.event_id).first();
  if (!visitor) throw new ExhibitorError(404, 'This is not an active visitor pass for your event.');
  const id = crypto.randomUUID(), now = nowIso();
  const result = await db.prepare(`INSERT INTO exhibitor_visits (id, event_id, exhibitor_id, visitor_id, visit_day, consent_at, share_contacts, created_at)
    SELECT ?, x.event_id, x.id, r.id, ?, ?, CASE WHEN json_extract(e.settings, '$.exhibitorShareContacts') = 1 AND ? = 1 THEN 1 ELSE 0 END, ?
    FROM exhibitors x JOIN events e ON e.id = x.event_id JOIN registrations r ON r.event_id = e.id
    WHERE x.id = ? AND x.account_id = ? AND x.status = 'approved' AND x.stall <> '' AND r.id = ? AND r.status = 'active'
      AND json_extract(e.settings, '$.exhibitorsEnabled') = 1 AND e.status NOT IN ('inactive', 'archived')
      AND (COALESCE(NULLIF(x.starts_on, ''), e.starts_on, '') = '' OR COALESCE(NULLIF(x.starts_on, ''), e.starts_on) <= ?)
      AND (COALESCE(NULLIF(x.ends_on, ''), e.ends_on, '') = '' OR COALESCE(NULLIF(x.ends_on, ''), e.ends_on) >= ?)
      AND EXISTS (SELECT 1 FROM attendance a WHERE a.event_id = r.event_id AND a.visitor_id = r.id
        AND a.attendance_day = CASE json_extract(e.settings, '$.attendanceMode') WHEN 'daily' THEN ? ELSE '*' END)
    ON CONFLICT (exhibitor_id, visitor_id, visit_day) DO NOTHING`)
    .bind(id, day, now, body.shareContacts === true ? 1 : 0, now, member.id, account.id, visitor.id, day, day, day).run();
  if (!result.meta.changes) {
    const prior = await db.prepare('SELECT 1 FROM exhibitor_visits WHERE exhibitor_id = ? AND visitor_id = ? AND visit_day = ?').bind(member.id, visitor.id, day).first();
    if (!prior) throw new ExhibitorError(409, 'Visitor must check in at the event entrance first, or your stall assignment changed.');
  }
  return json({ status: result.meta.changes ? 'recorded' : 'duplicate', visitor: { name: visitor.name, category: visitor.category } });
}

export async function handleExhibitorPortal(request, env, ctx) {
  try {
    const db = env.DB, url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean).slice(2);
    const [route, id, action] = parts;
    if (parts.length > 3) throw new ExhibitorError(404, 'Endpoint not found.');
    if (route !== 'events' && parts.length !== 1) throw new ExhibitorError(404, 'Endpoint not found.');
    const account = await session(request, db);
    if (route === 'session' && request.method === 'GET') return json({ account: account ? { id: account.id, email: account.email, username: account.username } : null });
    if (route === 'login' && request.method === 'POST') {
      const body = await bodyOf(request), login = text(body.login, 254).toLowerCase();
      const password = typeof body.password === 'string' ? body.password : '';
      await quota(db, 'login:' + clientIp(request) + ':' + login, 12);
      if (!login || password.length < 1 || password.length > 128) throw new ExhibitorError(400, 'Enter your username or email and password.');
      const user = await db.prepare('SELECT * FROM exhibitor_accounts WHERE username = ? OR email = ?').bind(login, login).first();
      if (!user?.password_hash || !user.email_verified_at || !(await verifyPassword(password, user.password_hash))) throw new ExhibitorError(401, 'Invalid credentials. Use the email setup link if this is your first sign-in.');
      const token = random(), now = nowIso();
      await db.batch([
        db.prepare('DELETE FROM exhibitor_sessions WHERE expires_at <= ?').bind(now),
        db.prepare('INSERT INTO exhibitor_sessions (token_hash, account_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
          .bind(await hashCode(token), user.id, new Date(Date.now() + 604800000).toISOString(), now),
      ]);
      return json({ ok: true }, 200, { 'Set-Cookie': cookie(request, token) });
    }
    if (route === 'logout' && request.method === 'POST') {
      if (account) await db.prepare('DELETE FROM exhibitor_sessions WHERE token_hash = ?').bind(account.tokenHash).run();
      return json({ ok: true }, 200, { 'Set-Cookie': cookie(request, '', 0) });
    }
    if (route === 'recover' && request.method === 'POST') {
      const body = await bodyOf(request), address = text(body.email, 254).toLowerCase();
      await quota(db, 'recover:' + clientIp(request), 6);
      const user = await db.prepare('SELECT * FROM exhibitor_accounts WHERE email = ?').bind(address).first();
      if (user) await setupEmail(request, env, user, ctx);
      return json({ ok: true, message: 'If that email has an exhibitor account, a setup link will be sent. You can also ask the organizer to resend it.' });
    }
    if (route === 'setup' && request.method === 'POST') {
      const body = await bodyOf(request);
      await quota(db, 'setup:' + clientIp(request), 15);
      if (!/^[a-f0-9]{64}$/.test(body.token || '') || typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128) throw new ExhibitorError(400, 'Use the complete setup link and a password of 8–128 characters.');
      const tokenHash = await hashCode(body.token), now = nowIso();
      const token = await db.prepare('SELECT * FROM exhibitor_setup_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?').bind(tokenHash, now).first();
      if (!token) throw new ExhibitorError(400, 'This link has expired or was already used. Request a new one.');
      const passHash = await hashPassword(body.password), claim = crypto.randomUUID();
      const results = await db.batch([
        db.prepare('UPDATE exhibitor_setup_tokens SET used_at = ?, claim_id = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?').bind(now, claim, tokenHash, now),
        db.prepare(`UPDATE exhibitor_accounts SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?), updated_at = ?
          WHERE id = ? AND EXISTS (SELECT 1 FROM exhibitor_setup_tokens WHERE token_hash = ? AND claim_id = ?)`)
          .bind(passHash, now, now, token.account_id, tokenHash, claim),
        db.prepare('DELETE FROM exhibitor_sessions WHERE account_id = ? AND EXISTS (SELECT 1 FROM exhibitor_setup_tokens WHERE token_hash = ? AND claim_id = ?)').bind(token.account_id, tokenHash, claim),
        db.prepare(`UPDATE exhibitor_setup_tokens SET used_at = ? WHERE account_id = ? AND used_at IS NULL
          AND EXISTS (SELECT 1 FROM exhibitor_setup_tokens WHERE token_hash = ? AND claim_id = ?)`)
          .bind(now, token.account_id, tokenHash, claim),
      ]);
      if (!results[0].meta.changes) throw new ExhibitorError(409, 'This link was already used. Sign in or request a new link.');
      const user = await db.prepare('SELECT * FROM exhibitor_accounts WHERE id = ?').bind(token.account_id).first();
      const emailStatus = await email(env, user, 'password_changed', 'Your exhibitor password was updated', 'Your EventFlow exhibitor password was set or reset. If this was not you, reset it immediately from the exhibitor portal. Your password is never included in email.', ctx);
      return json({ ok: true, emailStatus });
    }
    if (!account) throw new ExhibitorError(401, 'Sign in to your exhibitor portal.');
    if (route === 'password' && request.method === 'POST') {
      const body = await bodyOf(request);
      await quota(db, 'password:' + account.id, 12);
      if (typeof body.currentPassword !== 'string' || body.currentPassword.length > 128 || typeof body.newPassword !== 'string' || body.newPassword.length < 8 || body.newPassword.length > 128) throw new ExhibitorError(400, 'Enter your current password and a new password of 8–128 characters.');
      if (!(await verifyPassword(body.currentPassword, account.password_hash))) throw new ExhibitorError(400, 'Current password is incorrect.');
      const results = await db.batch([
        db.prepare('UPDATE exhibitor_accounts SET password_hash = ?, updated_at = ? WHERE id = ? AND password_hash = ?')
          .bind(await hashPassword(body.newPassword), nowIso(), account.id, account.password_hash),
        db.prepare('DELETE FROM exhibitor_sessions WHERE account_id = ? AND token_hash <> ? AND changes() = 1').bind(account.id, account.tokenHash),
      ]);
      if (!results[0].meta.changes) throw new ExhibitorError(409, 'Your password changed in another session. Sign in again.');
      const emailStatus = await email(env, account, 'password_changed', 'Your exhibitor password was changed', 'Your EventFlow exhibitor password was changed. Other sessions have been signed out. If this was not you, reset your password immediately. Your password is never included in email.', ctx);
      return json({ ok: true, emailStatus });
    }
    if (route === 'events' && !id && request.method === 'GET') {
      const rows = await db.prepare(`SELECT x.*, a.email, a.username, a.email_verified_at, a.password_hash,
        e.name AS event_name, e.slug, e.status AS event_status, e.starts_on AS event_start, e.ends_on AS event_end, e.settings AS event_settings
        FROM exhibitors x JOIN events e ON e.id = x.event_id JOIN exhibitor_accounts a ON a.id = x.account_id
        WHERE x.account_id = ? ORDER BY x.created_at DESC`).bind(account.id).all();
      return json({ events: rows.results.map(memberInfo) });
    }
    if (route === 'events' && id) {
      const member = await membership(db, id, account);
      if (action === 'export' && request.method === 'GET') {
        if (!enabled(member)) throw new ExhibitorError(403, 'This exhibitor assignment is not active.');
        await quota(db, 'export:' + account.id, 10);
        const report = await dashboard(db, member, url.searchParams, true);
        if (report.total > 100000) throw new ExhibitorError(400, 'Choose a smaller date range to export up to 100,000 visits.');
        const cell = value => {
          let str = String(value ?? '');
          if (/^[\s]*[=+@-]/.test(str) || /^[\t\r\n]/.test(str)) str = "'" + str;
          return '"' + str.replace(/"/g, '""') + '"';
        };
        const rows = [['Visitor', 'Category', 'Email', 'Mobile', 'Visit date (IST)', 'Recorded at (UTC)'],
          ...report.visits.map(v => [v.name, v.category, v.email, v.mobile, v.day, v.visitedAt])];
        return new Response('\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n'), { headers: {
          'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="stall-visitors.csv"', 'Cache-Control': 'no-store' } });
      }
      if (!action && request.method === 'GET') return json({ exhibitor: memberInfo(member), ...(enabled(member) ? await dashboard(db, member, url.searchParams) : { stats: null, visits: [], total: 0, offset: 0 }) });
      if (action === 'scan' && request.method === 'POST') {
        await quota(db, 'scan:' + account.id, 300, 1);
        return await scanVisitor(db, member, account, await bodyOf(request));
      }
    }
    throw new ExhibitorError(404, 'Exhibitor endpoint not found.');
  } catch (error) {
    if (error instanceof ExhibitorError) return json({ error: error.message }, error.status);
    console.error('Exhibitor request failed:', error?.name);
    return json({ error: 'The exhibitor service could not complete this request. Try again.' }, 500);
  }
}
