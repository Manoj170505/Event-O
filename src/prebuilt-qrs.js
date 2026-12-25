import { normalizePrintTemplate, sheetLayout } from '../public/assets/qr-layout.js';

export class QrError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const qrToken = value => /^EFQ-[\w-]{43}$/.test(String(value || '').trim()) ? String(value).trim() : '';
export const qrLabel = number => `QR-${String(number).padStart(5, '0')}`;
export const qrRecord = row => row ? {
  token: row.token, number: row.number, label: qrLabel(row.number), status: row.status,
  visitorId: row.visitor_id, visitorName: row.visitor_name || null,
  assignedAt: row.assigned_at, createdAt: row.created_at, printCount: row.print_count || 0,
} : null;

export async function handleQrInventory(request, db, event, actor, action, readBody) {
  const params = new URL(request.url).searchParams;
  if (action === 'batches' && request.method === 'GET') {
    if (!['owner', 'manager'].includes(actor.role)) throw new QrError(403, 'Only event managers can export QR batches.');
    const rows = await db.prepare(`SELECT batch_id AS id, MIN(number) AS first, MAX(number) AS last,
      COUNT(*) AS count, SUM(CASE WHEN status <> 'void' THEN 1 ELSE 0 END) AS printable, MIN(created_at) AS createdAt
      FROM prebuilt_qrs WHERE event_id = ? GROUP BY batch_id ORDER BY MIN(number) DESC`).bind(event.id).all();
    return Response.json({ batches: rows.results }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (action === 'export' && request.method === 'GET') {
    if (!['owner', 'manager'].includes(actor.role)) throw new QrError(403, 'Only event managers can export QR batches.');
    const batch = params.get('batch') || '', after = Number(params.get('after') || 0);
    if ((batch && !/^[a-f0-9-]{36}$/.test(batch)) || !Number.isInteger(after) || after < 0 || after > 100000) throw new QrError(400, 'Invalid export cursor or batch.');
    const maximum = await db.prepare(`SELECT COALESCE(MAX(number), 0) AS n FROM prebuilt_qrs WHERE event_id = ? AND (? = '' OR batch_id = ?)`)
      .bind(event.id, batch, batch).first();
    const through = params.has('through') ? Number(params.get('through')) : maximum.n;
    if (!Number.isInteger(through) || through < 0 || through > 100000 || through < after) throw new QrError(400, 'Invalid export boundary.');
    const [rows, total] = await db.batch([
      db.prepare(`SELECT token, number, status FROM prebuilt_qrs WHERE event_id = ? AND (? = '' OR batch_id = ?)
        AND number > ? AND number <= ? AND status <> 'void' ORDER BY number LIMIT 500`).bind(event.id, batch, batch, after, through),
      db.prepare(`SELECT COUNT(*) AS n FROM prebuilt_qrs WHERE event_id = ? AND (? = '' OR batch_id = ?) AND number <= ? AND status <> 'void'`).bind(event.id, batch, batch, through),
    ]);
    const items = rows.results.map(row => ({ token: row.token, number: row.number, label: qrLabel(row.number), status: row.status }));
    return Response.json({ items, through, total: total.results[0].n,
      next: items.length === 500 && items.at(-1).number < through ? items.at(-1).number : null }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (action === 'templates' && request.method === 'GET') {
    const rows = await db.prepare('SELECT format, settings, revision, updated_at FROM qr_print_templates WHERE event_id = ? ORDER BY updated_at DESC').bind(event.id).all();
    return Response.json({ templates: rows.results.map(row => ({ format: row.format, settings: JSON.parse(row.settings), revision: row.revision, updatedAt: row.updated_at })) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (action === 'templates' && request.method === 'PATCH') {
    const body = await readBody(request);
    let settings;
    try { settings = normalizePrintTemplate(body.settings); sheetLayout(settings); } catch (error) { throw new QrError(400, error.message); }
    if (!Number.isInteger(body.revision) || body.revision < 0) throw new QrError(400, 'A template revision is required. Reload the saved design.');
    const now = new Date().toISOString();
    const result = body.revision === 0
      ? await db.prepare(`INSERT OR IGNORE INTO qr_print_templates (event_id, format, settings, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)`)
        .bind(event.id, settings.format, JSON.stringify(settings), now, actor.id).run()
      : await db.prepare(`UPDATE qr_print_templates SET settings = ?, revision = revision + 1, updated_at = ?, updated_by = ?
          WHERE event_id = ? AND format = ? AND revision = ?`)
        .bind(JSON.stringify(settings), now, actor.id, event.id, settings.format, body.revision).run();
    if (!result.meta.changes) throw new QrError(409, 'This design was saved by another staff member. Reload saved designs before saving again.');
    return Response.json({ template: { format: settings.format, settings, revision: body.revision + 1, updatedAt: now } }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (action === 'selection' && request.method === 'GET') {
    const from = Number(params.get('from'));
    const to = Number(params.get('to'));
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to - from >= 500) throw new QrError(400, 'Choose a range of up to 500 QR numbers.');
    const rows = await db.prepare("SELECT * FROM prebuilt_qrs WHERE event_id = ? AND number BETWEEN ? AND ? AND status <> 'void' ORDER BY number").bind(event.id, from, to).all();
    return Response.json({ items: rows.results.map(qrRecord) });
  }
  if (!action && request.method === 'GET') {
    const offset = Math.max(0, Math.trunc(Number(params.get('offset'))) || 0);
    const status = params.get('status') || '';
    const query = (params.get('q') || '').trim().slice(0, 100);
    const where = `q.event_id = ? AND (? = '' OR q.status = ?) AND
      (? = '' OR instr('QR-' || printf('%05d', q.number), upper(?)) > 0 OR instr(lower(r.name), lower(?)) > 0)`;
    const args = [event.id, status, status, query, query, query];
    const [counts, total, rows] = await db.batch([
      db.prepare('SELECT status, COUNT(*) AS count FROM prebuilt_qrs WHERE event_id = ? GROUP BY status').bind(event.id),
      db.prepare(`SELECT COUNT(*) AS count FROM prebuilt_qrs q LEFT JOIN registrations r ON r.id = q.visitor_id WHERE ${where}`).bind(...args),
      db.prepare(`SELECT q.*, r.name AS visitor_name,
        (SELECT COUNT(*) FROM qr_print_items p WHERE p.token = q.token) AS print_count
        FROM prebuilt_qrs q LEFT JOIN registrations r ON r.id = q.visitor_id
        WHERE ${where} ORDER BY q.number LIMIT 50 OFFSET ?`).bind(...args, offset),
    ]);
    return Response.json({ counts: Object.fromEntries(counts.results.map(r => [r.status, r.count])),
      total: total.results[0].count, items: rows.results.map(qrRecord), offset });
  }
  if (!action && request.method === 'POST') {
    if (!event.prebuiltQrEnabled) throw new QrError(409, 'Enable prebuilt QRs for this event first.');
    const body = await readBody(request);
    const count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > 30000) throw new QrError(400, 'Generate between 1 and 30,000 QRs at a time.');
    if (!/^[a-f0-9-]{36}$/.test(body.batchId || '')) throw new QrError(400, 'A valid generation batch ID is required.');
    const existing = await db.prepare('SELECT COUNT(*) AS count FROM prebuilt_qrs WHERE event_id = ? AND batch_id = ?').bind(event.id, body.batchId).first();
    if (existing.count) return Response.json({ generated: existing.count, reused: true });
    const tokens = Array.from({ length: count }, () => 'EFQ-' + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    const result = await db.prepare(`WITH base AS MATERIALIZED (
      SELECT COALESCE(MAX(number), 0) AS last, COUNT(*) AS total FROM prebuilt_qrs WHERE event_id = ?
    ) INSERT OR IGNORE INTO prebuilt_qrs (token, event_id, number, batch_id, batch_index, created_at)
      SELECT j.value, ?, base.last + CAST(j.key AS INTEGER) + 1, ?, CAST(j.key AS INTEGER), ?
      FROM json_each(?) j CROSS JOIN base WHERE base.total + ? <= 100000`)
      .bind(event.id, event.id, body.batchId, new Date().toISOString(), JSON.stringify(tokens), count).run();
    if (!result.meta.changes) {
      const retry = await db.prepare('SELECT COUNT(*) AS count FROM prebuilt_qrs WHERE event_id = ? AND batch_id = ?').bind(event.id, body.batchId).first();
      if (retry.count) return Response.json({ generated: retry.count, reused: true });
      throw new QrError(409, 'This event can hold up to 100,000 QR codes.');
    }
    return Response.json({ generated: result.meta.changes }, { status: 201 });
  }
  if (action === 'print' && request.method === 'POST') {
    const body = await readBody(request);
    const tokens = [...new Set(Array.isArray(body.tokens) ? body.tokens : [])];
    if (!tokens.length || tokens.length > 500 || tokens.some(t => !qrToken(t))) throw new QrError(400, 'Select between 1 and 500 valid QR codes.');
    if (!/^[a-f0-9-]{36}$/.test(body.jobId || '')) throw new QrError(400, 'A valid print job ID is required.');
    const rows = await db.prepare(`SELECT q.* FROM prebuilt_qrs q JOIN json_each(?) j ON j.value = q.token
      WHERE q.event_id = ? AND q.status <> 'void' ORDER BY q.number`).bind(JSON.stringify(tokens), event.id).all();
    if (rows.results.length !== tokens.length) throw new QrError(409, 'Some selected codes are void or belong to another event. Refresh the inventory.');
    if (actor.role === 'desk' && rows.results.some(row => row.status !== 'assigned')) throw new QrError(403, 'Desk staff can only reprint assigned QR tags.');
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO qr_print_jobs (id, event_id, actor_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(body.jobId, event.id, actor.id, new Date().toISOString()),
      db.prepare(`INSERT OR IGNORE INTO qr_print_items (job_id, token)
        SELECT ?, q.token FROM prebuilt_qrs q JOIN json_each(?) j ON j.value = q.token
        WHERE q.event_id = ? AND q.status <> 'void' AND EXISTS (SELECT 1 FROM qr_print_jobs WHERE id = ? AND event_id = ? AND actor_id = ?)`)
        .bind(body.jobId, JSON.stringify(tokens), event.id, body.jobId, event.id, actor.id),
    ]);
    return Response.json({ items: rows.results.map(qrRecord) });
  }
  if (action && request.method === 'PATCH') {
    if (!qrToken(action)) throw new QrError(400, 'Invalid QR code.');
    const result = await db.prepare("UPDATE prebuilt_qrs SET status = 'void' WHERE event_id = ? AND token = ? AND status = 'available'").bind(event.id, action).run();
    if (!result.meta.changes) throw new QrError(409, 'Only unassigned codes can be voided.');
    return Response.json({ ok: true });
  }
  throw new QrError(404, 'QR inventory endpoint not found.');
}
