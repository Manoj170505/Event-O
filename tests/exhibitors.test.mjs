import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../scripts/sqlite.mjs';
import { handleApi } from '../src/api.js';
import { createWorker } from '../src/worker.js';

const owner = { id: 'test-owner', role: 'owner' };
const password = 'Test-only-password!2026';
const day = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const tomorrow = () => new Date(Date.now() + 330 * 60000 + 86400000).toISOString().slice(0, 10);

test('filtered CSV exports enforce stall ownership, contact consent and spreadsheet-safe values', async t => {
  const f = await fixture(t), a = await f.ready('exporter'), b = await f.ready('other');
  await f.assign(a); await f.assign(b);
  await f.call(f.path, 'PATCH', { exhibitorShareContacts: true });
  const visitor = await f.visitor('Export Visitor');
  await f.portal('events/' + a.id + '/scan', 'POST', { token: visitor.token, consent: true, shareContacts: true }, a.cookie);
  f.DB.prepare('UPDATE registrations SET name = ? WHERE token = ?').bind('=FORMULA()', visitor.token).run();
  const exportCsv = (id = a.id, cookie = a.cookie, query = '') => f.worker.fetch(new Request('http://localhost/api/exhibitor/events/' + id + '/export' + query, { headers: { cookie } }), f.env, {});
  let response = await exportCsv();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/csv/);
  let csv = await response.text();
  assert.match(csv, /'=FORMULA\(\)/);
  assert.match(csv, /exportvisitor@example.test/);
  assert.doesNotMatch(csv, new RegExp(visitor.token));
  assert.equal((await exportCsv(b.id)).status, 404);
  assert.equal((await exportCsv(a.id, '')).status, 401);
  response = await exportCsv(a.id, a.cookie, '?from=' + tomorrow());
  assert.doesNotMatch(await response.text(), /FORMULA/);
  assert.equal((await exportCsv(a.id, a.cookie, '?from=2026-02-30')).status, 400);
  await f.call(f.path, 'PATCH', { exhibitorShareContacts: false });
  csv = await (await exportCsv()).text();
  assert.doesNotMatch(csv, /exportvisitor@example.test/);
  await f.assign(a, { status: 'suspended' });
  assert.equal((await exportCsv()).status, 403);
});
async function fixture(t) {
  const DB = await createDatabase(':memory:');
  t.after(() => DB.close());
  const emails = [];
  const env = { DB, MAILER: { configured: true, send: async message => { emails.push(message); return 'test-mail'; } } };
  const worker = createWorker(() => null);
  async function call(path, method = 'GET', body, actor = owner) {
    const response = await handleApi(new Request('http://localhost/api/' + path, { method,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }), env, actor, {});
    return { status: response.status, body: await response.json() };
  }
  async function portal(path, method = 'GET', body, cookie = '', extraHeaders = {}) {
    const response = await worker.fetch(new Request('http://localhost/api/exhibitor/' + path, { method,
      headers: { 'Content-Type': 'application/json', cookie, ...extraHeaders }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, {});
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0], headers: response.headers };
  }
  const created = await call('events', 'POST', { name: 'Exhibitor Test', slug: 'exhibitor-test', status: 'published',
    exhibitorsEnabled: true, startsOn: day(), endsOn: tomorrow(), emailPassEnabled: false, whatsappPassEnabled: false,
    fields: [{ key: 'name', label: 'Name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: false }, { key: 'mobile', label: 'Mobile', type: 'tel', required: false }] });
  assert.equal(created.status, 201);
  const event = created.body.event, path = 'events/' + event.slug;
  async function signup(username = 'first', slug = event.slug) {
    return call(`public/${slug}/exhibitors`, 'POST', { username, consent: true,
      values: { name: username + ' Contact', organization: username + ' Business', email: username + '@example.test', mobile: '9876500000' } }, null);
  }
  function setupToken(username) {
    const message = emails.findLast(m => m.to === username + '@example.test' && m.subject.includes('Set your'));
    return message?.text.match(/\/exhibitor\/setup#([a-f0-9]{64})/)?.[1];
  }
  async function ready(username = 'first') {
    const application = await signup(username);
    assert.equal(application.status, 201);
    const token = setupToken(username); assert.ok(token);
    assert.equal((await portal('setup', 'POST', { token, password })).status, 200);
    const login = await portal('login', 'POST', { login: username, password });
    assert.equal(login.status, 200);
    return { id: application.body.id, cookie: login.cookie, username };
  }
  async function assign(application, changes = {}) {
    const row = DB.prepare('SELECT revision FROM exhibitors WHERE id = ?').bind(application.id).first();
    return call(path + '/exhibitors/' + application.id, 'PATCH', { revision: row.revision, status: 'approved', stall: application.username + '-stall', startsOn: day(), endsOn: day(), ...changes });
  }
  async function visitor(name = 'Visitor', checkIn = true) {
    const result = await call(`public/${event.slug}/register`, 'POST', { consent: true, values: { name, email: name.replace(/\s/g, '') + '@example.test', mobile: '987651' + String(Math.floor(Math.random() * 10000)).padStart(4, '0') } }, null);
    assert.equal(result.status, 201);
    const pass = result.body.pass;
    if (checkIn) assert.equal((await call(path + '/check-in', 'POST', { token: pass.token })).body.status, 'verified');
    return pass;
  }
  return { DB, env, emails, call, portal, worker, event, path, signup, setupToken, ready, assign, visitor };
}

test('exhibitor signup respects event settings and core fields; setup tokens are single-use', async t => {
  const f = await fixture(t);
  await f.call(f.path, 'PATCH', { exhibitorsEnabled: false });
  assert.equal((await f.signup()).status, 404);
  await f.call(f.path, 'PATCH', { exhibitorsEnabled: true, exhibitorFields: [] });
  const fields = (await f.call('public/exhibitor-test/exhibitors', 'GET', null, null)).body.event.fields;
  for (const key of ['name', 'organization', 'email']) assert.ok(fields.find(field => field.key === key && field.required));
  const registered = await f.signup();
  assert.equal(registered.status, 201);
  assert.equal(registered.body.status, 'pending');
  assert.equal(registered.body.emailStatus, 'sent');
  assert.equal(registered.body.token, undefined);
  const token = f.setupToken('first');
  assert.ok(token);
  assert.notEqual(f.DB.prepare('SELECT token_hash FROM exhibitor_setup_tokens').first().token_hash, token);
  assert.equal((await f.portal('setup', 'POST', { token, password })).status, 200);
  assert.equal((await f.portal('setup', 'POST', { token, password })).status, 400);
  assert.equal((await f.signup()).status, 409);
  const login = await f.portal('login', 'POST', { login: 'FIRST', password });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  const dashboard = await f.portal('events/' + registered.body.id, 'GET', null, login.cookie);
  assert.equal(dashboard.body.exhibitor.status, 'pending');
  assert.equal(dashboard.body.stats, null);
  assert.equal((await f.portal('events/' + registered.body.id + '/scan', 'POST', { token: 'invalid', consent: true }, login.cookie)).status, 403);
});

test('exhibitor sessions are isolated from organizer access and other exhibitors', async t => {
  const f = await fixture(t), a = await f.ready('alpha'), b = await f.ready('bravo');
  await f.assign(a); await f.assign(b);
  assert.equal((await f.portal('events/' + b.id, 'GET', null, a.cookie)).status, 404);
  assert.equal((await f.portal('events/' + b.id + '/scan', 'POST', { token: 'invalid', consent: true }, a.cookie)).status, 404);
  const events = await f.portal('events', 'GET', null, a.cookie);
  assert.equal(events.body.events.length, 1); assert.equal(events.body.events[0].id, a.id);
  const response = await f.worker.fetch(new Request('http://localhost/api/events', { headers: { cookie: a.cookie } }), f.env, {});
  assert.equal(response.status, 401);
  assert.equal((await f.portal('events')).status, 401);
  assert.equal((await f.portal('login', 'POST', { login: 'alpha', password }, '', { Origin: 'https://other.example' })).status, 403);
  const manager = { id: 'unassigned-manager', role: 'event_admin', events: [] };
  assert.equal((await f.call(f.path + '/exhibitors', 'GET', null, manager)).status, 403);
  assert.equal((await f.call(f.path + '/exhibitors', 'GET', null, { ...manager, role: 'desk', events: [f.event.id] })).status, 403);
});

test('stall scans require entrance attendance and consent, deduplicate daily and respect contact consent', async t => {
  const f = await fixture(t), app = await f.ready(); await f.assign(app);
  const v = await f.visitor('Entrance pending', false);
  const scan = body => f.portal('events/' + app.id + '/scan', 'POST', body, app.cookie);
  assert.equal((await scan({ token: v.token, consent: true })).status, 409);
  await f.call(f.path + '/check-in', 'POST', { token: v.token });
  assert.equal((await scan({ token: v.token })).status, 400);
  assert.equal((await scan({ token: v.token, consent: true })).body.status, 'recorded');
  assert.equal((await scan({ token: v.token, consent: true })).body.status, 'duplicate');
  await f.call(f.path, 'PATCH', { exhibitorShareContacts: true });
  const w = await f.visitor('Contact shared');
  assert.equal((await scan({ token: w.token, consent: true, shareContacts: true })).status, 200);
  const x = await f.visitor('Consent from old screen');
  assert.equal((await scan({ token: x.token, consent: true, shareContacts: false })).status, 200);
  let dashboard = (await f.portal('events/' + app.id, 'GET', null, app.cookie)).body;
  assert.equal(dashboard.stats.visitors, 3); assert.equal(dashboard.stats.visits, 3); assert.equal(dashboard.stats.today, 3);
  assert.equal(dashboard.visits.find(r => r.name === v.name).email, undefined);
  assert.ok(dashboard.visits.find(r => r.name === w.name).email);
  assert.equal(dashboard.visits.find(r => r.name === x.name).email, undefined);
  assert.equal(f.DB.prepare('SELECT COUNT(*) n FROM attendance').first().n, 3);
  await f.call(f.path, 'PATCH', { exhibitorShareContacts: false });
  dashboard = (await f.portal('events/' + app.id, 'GET', null, app.cookie)).body;
  assert.ok(dashboard.visits.every(r => !Object.hasOwn(r, 'email') && !Object.hasOwn(r, 'mobile')));
  assert.ok(dashboard.visits.every(r => !Object.hasOwn(r, 'token')));
});

test('prebuilt tags resolve for stall visits; revoked or disabled access stops scans', async t => {
  const f = await fixture(t), app = await f.ready(); await f.assign(app);
  await f.call(f.path, 'PATCH', { prebuiltQrEnabled: true });
  await f.call(f.path + '/qrs', 'POST', { count: 1, batchId: crypto.randomUUID() });
  const tag = (await f.call(f.path + '/qrs')).body.items[0];
  const v = await f.visitor('Tagged visitor', false);
  await f.call(f.path + '/check-in', 'POST', { token: v.token, assignQr: tag.token });
  const scan = () => f.portal('events/' + app.id + '/scan', 'POST', { token: tag.token, consent: true }, app.cookie);
  assert.equal((await scan()).body.status, 'recorded');
  await f.assign(app, { status: 'suspended' });
  assert.equal((await scan()).status, 403);
  assert.equal((await f.portal('events/' + app.id, 'GET', null, app.cookie)).body.stats, null);
  await f.assign(app);
  await f.call(f.path, 'PATCH', { exhibitorsEnabled: false });
  assert.equal((await scan()).status, 403);
});

test('stall rentals cannot overlap, dates are validated and out-of-date scans are blocked', async t => {
  const f = await fixture(t), a = await f.ready('alpha'), b = await f.ready('bravo');
  assert.equal((await f.assign(a, { stall: 'A1' })).status, 200);
  assert.equal((await f.assign(b, { stall: 'a1' })).status, 409);
  assert.equal((await f.assign(b, { stall: 'A1', startsOn: tomorrow(), endsOn: tomorrow() })).status, 200);
  const visitor = await f.visitor();
  assert.equal((await f.portal('events/' + b.id + '/scan', 'POST', { token: visitor.token, consent: true }, b.cookie)).status, 409);
  assert.equal((await f.assign(b, { startsOn: tomorrow(), endsOn: '' })).status, 400);
  assert.equal((await f.assign(b, { startsOn: '2020-01-01', endsOn: '2020-01-01' })).status, 400);
});

test('password changes notify by email, preserve the current session and revoke other sessions', async t => {
  const f = await fixture(t), app = await f.ready();
  const other = await f.portal('login', 'POST', { login: 'first@example.test', password });
  const changed = await f.portal('password', 'POST', { currentPassword: password, newPassword: 'New-test-password!2026' }, app.cookie);
  assert.equal(changed.status, 200); assert.equal(changed.body.emailStatus, 'sent');
  assert.ok((await f.portal('session', 'GET', null, app.cookie)).body.account);
  assert.equal((await f.portal('session', 'GET', null, other.cookie)).body.account, null);
  assert.equal((await f.portal('login', 'POST', { login: 'first', password })).status, 401);
  assert.equal((await f.portal('login', 'POST', { login: 'first', password: 'New-test-password!2026' })).status, 200);
  const notice = f.emails.findLast(m => m.subject.includes('password was changed'));
  assert.ok(notice); assert.ok(!notice.text.includes('New-test-password!2026'));
});

test('expired and competing setup links cannot change the account twice; mail failure preserves registration', async t => {
  const f = await fixture(t);
  await f.signup('expired');
  f.DB.prepare("UPDATE exhibitor_setup_tokens SET expires_at = '2000-01-01T00:00:00.000Z'").run();
  assert.equal((await f.portal('setup', 'POST', { token: f.setupToken('expired'), password })).status, 400);
  await f.signup('race');
  const results = await Promise.all([1, 2].map(() => f.portal('setup', 'POST', { token: f.setupToken('race'), password })));
  assert.equal(results.filter(r => r.status === 200).length, 1);
  assert.ok(results.some(r => r.status === 409 || r.status === 400));
  f.env.MAILER.send = async () => { throw new Error('Test mail failure'); };
  const signup = await f.signup('mailfailure');
  assert.equal(signup.status, 201); assert.equal(signup.body.emailStatus, 'failed');
  assert.ok(f.DB.prepare('SELECT 1 FROM exhibitors WHERE id = ?').bind(signup.body.id).first());
});
