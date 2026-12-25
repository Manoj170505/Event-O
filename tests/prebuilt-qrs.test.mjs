import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../scripts/sqlite.mjs';
import { handleApi } from '../src/api.js';
import { defaultPrintTemplate } from '../public/assets/qr-layout.js';

const owner = { id: 'test-owner', role: 'owner' };
async function fixture(t) {
  const DB = await createDatabase(':memory:');
  t.after(() => DB.close());
  const env = { DB };
  async function call(path, method = 'GET', body, actor = owner) {
    const response = await handleApi(new Request('http://localhost/api/' + path, { method,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }), env, actor, {});
    return { status: response.status, body: await response.json() };
  }
  const create = await call('events', 'POST', { name: 'QR Test', slug: 'qr-test', status: 'published',
    prebuiltQrEnabled: true, fields: [{ key: 'name', label: 'Name', type: 'text', required: true }], emailPassEnabled: false, whatsappPassEnabled: false });
  assert.equal(create.status, 201);
  const event = create.body.event;
  const path = 'events/' + event.slug;
  async function visitor(name = 'Test Visitor') {
    const response = await call(`public/${event.slug}/register`, 'POST', { consent: true, values: { name } }, null);
    assert.equal(response.status, 201);
    return response.body.pass;
  }
  async function generate(count = 3, batchId = crypto.randomUUID()) {
    const response = await call(path + '/qrs', 'POST', { count, batchId });
    assert.equal(response.status, 201);
    return (await call(path + '/qrs')).body.items;
  }
  return { DB, call, event, path, visitor, generate };
}

test('30,000 unique codes, contiguous numbering, pagination and idempotent generation', async t => {
  const f = await fixture(t);
  const batchId = crypto.randomUUID();
  const result = await f.call(f.path + '/qrs', 'POST', { count: 30000, batchId });
  assert.equal(result.status, 201);
  assert.equal(result.body.generated, 30000);
  const row = f.DB.prepare('SELECT COUNT(*) n, COUNT(DISTINCT token) distinct_tokens, MAX(number) last FROM prebuilt_qrs').first();
  assert.deepEqual({ ...row }, { n: 30000, distinct_tokens: 30000, last: 30000 });
  const retry = await f.call(f.path + '/qrs', 'POST', { count: 30000, batchId });
  assert.equal(retry.body.reused, true);
  assert.equal(f.DB.prepare('SELECT COUNT(*) n FROM prebuilt_qrs').first().n, 30000);
  const page = await f.call(f.path + '/qrs?offset=29950');
  assert.equal(page.body.items.length, 50);
  assert.equal(page.body.items[49].label, 'QR-30000');
  assert.equal((await f.call(f.path + '/qrs/selection?from=1&to=501')).status, 400);
  let after = 0, through, all = [];
  do {
    const page = await f.call(f.path + '/qrs/export?' + new URLSearchParams({ batch: batchId, after, ...(through === undefined ? {} : { through }) }));
    assert.equal(page.status, 200); through = page.body.through;
    all.push(...page.body.items);
    after = page.body.next;
  } while (after !== null);
  assert.equal(all.length, 30000);
  assert.equal(new Set(all.map(item => item.token)).size, 30000);
  assert.equal(all.at(-1).number, 30000);
});

test('batch export excludes voids, freezes the upper boundary and preserves event permissions', async t => {
  const f = await fixture(t), batch = crypto.randomUUID();
  await f.generate(501, batch);
  const initial = await f.call(f.path + '/qrs/export');
  assert.equal(initial.body.items.length, 500);
  assert.equal(initial.body.through, 501);
  const last = f.DB.prepare('SELECT token FROM prebuilt_qrs WHERE number = 501').first();
  await f.call(f.path + '/qrs/' + last.token, 'PATCH', {});
  await f.generate(2);
  const tail = await f.call(f.path + '/qrs/export?after=500&through=501');
  assert.equal(tail.body.items.length, 0);
  assert.equal(tail.body.next, null);
  assert.equal((await f.call(f.path + '/qrs/batches')).body.batches.length, 2);
  assert.equal((await f.call(f.path + '/qrs/export?batch=' + batch)).body.total, 500);
  assert.equal((await f.call(f.path + '/qrs/export?after=-1')).status, 400);
  assert.equal((await f.call(f.path + '/qrs/export?batch=' + crypto.randomUUID())).body.total, 0);
  assert.equal((await f.call(f.path + '/qrs/export', 'GET', null, { id: 'other', role: 'manager', eventIds: [] })).status, 403);
  assert.equal((await f.call(f.path + '/qrs/export', 'GET', null, { id: 'desk', role: 'desk', eventIds: [f.event.id] })).status, 403);
});

test('assignment and attendance, repeated scans, print tracking and tag reuse', async t => {
  const f = await fixture(t);
  const [tag] = await f.generate();
  const visitor = await f.visitor();
  const initial = await f.call(f.path + '/check-in', 'POST', { token: visitor.token });
  assert.equal(initial.body.status, 'needs_assignment');
  assert.equal(f.DB.prepare('SELECT COUNT(*) n FROM attendance').first().n, 0);
  const result = await f.call(f.path + '/check-in', 'POST', { token: visitor.token, assignQr: tag.token });
  assert.equal(result.body.status, 'verified');
  assert.equal(result.body.handtag.token, tag.token);
  assert.equal((await f.call(f.path + '/check-in', 'POST', { token: tag.token })).body.status, 'duplicate');
  assert.equal((await f.call(f.path + '/check-in', 'POST', { token: visitor.token })).body.handtag.token, tag.token);
  const job = { jobId: crypto.randomUUID(), tokens: [tag.token] };
  assert.equal((await f.call(f.path + '/qrs/print', 'POST', job)).status, 200);
  assert.equal((await f.call(f.path + '/qrs/print', 'POST', job)).status, 200);
  assert.equal((await f.call(f.path + '/qrs')).body.items[0].printCount, 1);
  assert.equal(f.DB.prepare('SELECT COUNT(*) n FROM attendance').first().n, 1);
});

test('competing visitors cannot claim the same tag; one visitor cannot claim two tags', async t => {
  const f = await fixture(t);
  const [one, two] = await f.generate();
  const a = await f.visitor('Visitor A');
  const b = await f.visitor('Visitor B');
  const results = await Promise.all([a, b].map(v => f.call(f.path + '/check-in', 'POST', { token: v.token, assignQr: one.token })));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(f.DB.prepare('SELECT COUNT(*) n FROM attendance').first().n, 1);
  const winner = results[0].status === 200 ? a : b;
  assert.equal((await f.call(f.path + '/check-in', 'POST', { token: winner.token, assignQr: two.token })).status, 409);
  assert.equal(f.DB.prepare("SELECT COUNT(*) n FROM prebuilt_qrs WHERE status = 'assigned'").first().n, 1);
});

test('void, foreign-event, cancelled visitor, disabled feature and staff permissions', async t => {
  const f = await fixture(t);
  const [one, two] = await f.generate();
  const v = await f.visitor();
  assert.equal((await f.call(f.path + '/qrs/' + one.token, 'PATCH', {})).status, 200);
  assert.equal((await f.call(f.path + '/check-in', 'POST', { token: v.token, assignQr: one.token })).status, 409);
  const other = await f.call('events', 'POST', { name: 'Another event', slug: 'another', prebuiltQrEnabled: true });
  await f.call('events/another/qrs', 'POST', { count: 1, batchId: crypto.randomUUID() });
  const foreign = (await f.call('events/another/qrs')).body.items[0];
  assert.equal((await f.call(f.path + '/check-in', 'POST', { token: v.token, assignQr: foreign.token })).status, 409);
  assert.equal((await f.call(f.path + '/check-in', 'POST', { token: foreign.token })).body.status, 'wrong_event');
  const desk = { id: 'desk-test', role: 'desk', events: [f.event.id] };
  assert.equal((await f.call(f.path + '/qrs', 'GET', null, desk)).status, 403);
  assert.equal((await f.call('events/another/qrs', 'GET', null, { ...desk, role: 'event_admin' })).status, 403);
  assert.equal((await f.call(f.path + '/qrs/print', 'POST', { jobId: crypto.randomUUID(), tokens: [two.token] }, desk)).status, 403);
  await f.call(f.path + '/visitors/' + v.id, 'PATCH', { status: 'cancelled' });
  assert.equal((await f.call(f.path + '/check-in', 'POST', { token: v.token, assignQr: two.token })).body.status, 'cancelled');
  assert.equal(f.DB.prepare('SELECT COUNT(*) n FROM attendance').first().n, 0);
  await f.call(f.path + '/visitors/' + v.id, 'PATCH', { status: 'active' });
  await f.call(f.path, 'PATCH', { prebuiltQrEnabled: false });
  assert.equal((await f.call(f.path + '/qrs', 'POST', { count: 1, batchId: crypto.randomUUID() })).status, 409);
  assert.equal((await f.call(f.path + '/check-in', 'POST', { token: v.token })).body.status, 'verified');
  assert.equal(other.status, 201);
});

test('visitor deletion voids assigned tags; event deletion removes inventory and print jobs', async t => {
  const f = await fixture(t);
  const [tag] = await f.generate();
  const v = await f.visitor();
  await f.call(f.path + '/check-in', 'POST', { token: v.token, assignQr: tag.token });
  await f.call(f.path + '/qrs/print', 'POST', { jobId: crypto.randomUUID(), tokens: [tag.token] });
  assert.equal((await f.call(f.path + '/visitors/' + v.id, 'DELETE')).status, 200);
  const row = f.DB.prepare('SELECT * FROM prebuilt_qrs WHERE token = ?').bind(tag.token).first();
  assert.equal(row.status, 'void');
  assert.equal(row.visitor_id, null);
  assert.equal((await f.call(f.path, 'DELETE')).status, 200);
  assert.equal(f.DB.prepare('SELECT COUNT(*) n FROM qr_print_jobs').first().n, 0);
});

test('failed attendance write rolls back the tag assignment', async t => {
  const f = await fixture(t);
  const [tag] = await f.generate();
  const v = await f.visitor();
  f.DB.prepare("CREATE TRIGGER fail_attendance BEFORE INSERT ON attendance BEGIN SELECT RAISE(ABORT, 'simulated storage failure'); END").run();
  const originalError = console.error;
  t.after(() => { console.error = originalError; });
  console.error = () => {};
  const result = await f.call(f.path + '/check-in', 'POST', { token: v.token, assignQr: tag.token });
  assert.equal(result.status, 500);
  assert.equal(f.DB.prepare('SELECT status FROM prebuilt_qrs WHERE token = ?').bind(tag.token).first().status, 'available');
  assert.equal(f.DB.prepare('SELECT COUNT(*) n FROM attendance').first().n, 0);
});

test('daily attendance uses the same assigned tag across days; disabled feature preserves assigned tags', async t => {
  const f = await fixture(t);
  const [tag] = await f.generate();
  const v = await f.visitor();
  const yesterday = new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString();
  const day = new Date(Date.parse(yesterday) + 330 * 60000).toISOString().slice(0, 10);
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  await f.call(f.path, 'PATCH', { startsOn: day, endsOn: today });
  assert.equal((await f.call(f.path + '/check-in', 'POST', { token: v.token, assignQr: tag.token, capturedAt: yesterday })).body.status, 'verified');
  await f.call(f.path, 'PATCH', { prebuiltQrEnabled: false });
  const next = await f.call(f.path + '/check-in', 'POST', { token: tag.token });
  assert.equal(next.body.status, day === today ? 'duplicate' : 'verified');
  assert.equal(next.body.handtag.token, tag.token);
  assert.equal(f.DB.prepare("SELECT COUNT(*) n FROM prebuilt_qrs WHERE status = 'assigned'").first().n, 1);
});

test('event print templates persist independently, enforce access and prevent stale overwrites', async t => {
  const f = await fixture(t);
  const path = f.path + '/qrs/templates';
  assert.deepEqual((await f.call(path)).body.templates, []);
  const settings = defaultPrintTemplate('wristband');
  const created = await f.call(path, 'PATCH', { settings, revision: 0 });
  assert.equal(created.status, 200);
  assert.equal(created.body.template.revision, 1);
  assert.equal((await f.call(path, 'PATCH', { settings, revision: 0 })).status, 409);
  const next = await f.call(path, 'PATCH', { settings: { ...settings, itemWidth: 250 }, revision: 1 });
  assert.equal(next.body.template.revision, 2);
  assert.equal((await f.call(path, 'PATCH', { settings, revision: 1 })).status, 409);
  assert.equal((await f.call(path, 'PATCH', { settings: defaultPrintTemplate('card'), revision: 0 })).status, 200);
  const records = (await f.call(path)).body.templates;
  assert.equal(records.length, 2);
  assert.equal(records.find(t => t.format === 'wristband').settings.itemWidth, 250);
  const desk = { id: 'desk-template-test', role: 'desk', events: [f.event.id] };
  assert.equal((await f.call(path, 'GET', null, desk)).status, 200);
  assert.equal((await f.call(path, 'PATCH', { settings, revision: 2 }, desk)).status, 403);
  assert.equal((await f.call(path, 'GET', null, { ...desk, role: 'event_admin', events: [] })).status, 403);
  assert.equal((await f.call(path, 'PATCH', { settings: { ...settings, qrX: 1000 }, revision: 2 })).status, 400);
  assert.equal((await f.call(path, 'PATCH', { settings: { ...settings, artwork: 'data:text/html;base64,PHNjcmlwdD4=' }, revision: 2 })).status, 400);
  assert.equal((await f.call(f.path, 'DELETE')).status, 200);
  assert.equal(f.DB.prepare('SELECT COUNT(*) n FROM qr_print_templates').first().n, 0);
});
