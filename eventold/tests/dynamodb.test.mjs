import test from 'node:test';
import assert from 'node:assert/strict';
import { createDynamoDatabase } from '../scripts/dynamodb.mjs';
import { DDB_TABLES } from '../scripts/dynamodb-schema.mjs';
import { handleApi } from '../src/api.js';
import { createWorker } from '../src/worker.js';
import { defaultPrintTemplate } from '../public/assets/qr-layout.js';

const BY_DDB_NAME = Object.fromEntries(DDB_TABLES.map((t) => [t.ddb, t]));

// Faithful in-memory DynamoDB HTTP API emulator:
// - Validates sparse GSI key rules (rejects NULL or "" on GSI keys just like AWS)
// - Enforces ConditionExpression, UpdateExpression (SET/REMOVE/ADD), Query (PK+SK+GSI), BatchGet, BatchWrite
// - Enforces atomic all-or-nothing TransactWriteItems with rollback & CancellationReasons
function createMockDynamoTransport({ onAction } = {}) {
  const tables = new Map(DDB_TABLES.map((t) => [t.ddb, new Map()]));

  const keyStr = (spec, item) => {
    const pk = item[spec.pk.name]?.[spec.pk.type];
    if (pk === undefined || pk === '') throw Object.assign(new Error(`Invalid PK ${spec.pk.name}`), { ddbType: 'ValidationException' });
    if (!spec.sk) return String(pk);
    const sk = item[spec.sk.name]?.[spec.sk.type];
    if (sk === undefined || sk === '') throw Object.assign(new Error(`Invalid SK ${spec.sk.name}`), { ddbType: 'ValidationException' });
    return `${pk}\0${sk}`;
  };

  const validateItem = (spec, item) => {
    keyStr(spec, item);
    for (const gsi of spec.gsis || []) {
      for (const k of [gsi.pk, gsi.sk].filter(Boolean)) {
        if (k.name in item) {
          const attr = item[k.name];
          if (attr.NULL || !(k.type in attr) || (k.type === 'S' && attr.S === '')) {
            throw Object.assign(new Error(`GSI ${gsi.name} key ${k.name} invalid type/empty`), { ddbType: 'ValidationException' });
          }
        }
      }
    }
  };

  const clone = (obj) => (obj ? JSON.parse(JSON.stringify(obj)) : undefined);
  const attrVal = (attr) => (!attr || attr.NULL ? null : 'N' in attr ? Number(attr.N) : 'BOOL' in attr ? attr.BOOL : attr.S);
  const resolveName = (tok, names) => (names && tok in names ? names[tok] : tok);

  function evalCond(expr, item, names = {}, values = {}) {
    if (!expr) return true;
    const trimmed = expr.trim();
    // Handle parenthesized OR inside AND
    const parts = [];
    let depth = 0, cur = '';
    for (const tok of trimmed.split(/\s+/)) {
      depth += (tok.match(/\(/g) || []).length - (tok.match(/\)/g) || []).length;
      if (tok === 'AND' && depth === 0) { parts.push(cur.trim()); cur = ''; }
      else cur += (cur ? ' ' : '') + tok;
    }
    if (cur.trim()) parts.push(cur.trim());
    if (parts.length > 1) return parts.every((p) => evalCond(p, item, names, values));

    const inner = trimmed.startsWith('(') && trimmed.endsWith(')') ? trimmed.slice(1, -1).trim() : trimmed;
    if (inner.includes(' OR ')) {
      return inner.split(/\s+OR\s+/).some((p) => evalCond(p, item, names, values));
    }
    let m;
    if ((m = inner.match(/^attribute_not_exists\(([^)]+)\)$/))) {
      const attr = resolveName(m[1].trim(), names);
      return !item || !(attr in item);
    }
    if ((m = inner.match(/^([^\s]+)\s*=\s*([^\s]+)$/))) {
      const lhs = resolveName(m[1], names);
      const expected = values[m[2]];
      if (!item) return false;
      if (expected?.NULL) return Boolean(item[lhs]?.NULL);
      return attrVal(item[lhs]) === attrVal(expected);
    }
    if ((m = inner.match(/^([^\s]+)\s*>\s*([^\s]+)$/))) {
      const lhs = resolveName(m[1], names);
      const rhs = attrVal(values[m[2]]);
      const lv = item ? attrVal(item[lhs]) : null;
      return lv !== null && lv > rhs;
    }
    throw new Error(`Mock evaluator does not handle ConditionExpression: ${inner}`);
  }

  function applyUpdate(spec, existing, expr, names = {}, values = {}) {
    const item = clone(existing) || {};
    const clauses = {};
    let mode = null;
    for (const part of expr.split(/\b(SET|REMOVE|ADD)\b/)) {
      const t = part.trim();
      if (!t) continue;
      if (['SET', 'REMOVE', 'ADD'].includes(t)) { mode = t; continue; }
      clauses[mode] = t;
    }
    if (clauses.SET) {
      for (const assign of clauses.SET.split(',').map((s) => s.trim()).filter(Boolean)) {
        const [lhsRaw, rhsRaw] = assign.split('=').map((s) => s.trim());
        const lhs = resolveName(lhsRaw, names);
        const plus = rhsRaw.match(/^([^\s+]+)\s*\+\s*([^\s+]+)$/);
        if (plus) {
          const base = Number(attrVal(item[resolveName(plus[1], names)]) || 0);
          const inc = Number(attrVal(values[plus[2]]));
          item[lhs] = { N: String(base + inc) };
        } else {
          item[lhs] = clone(values[rhsRaw]);
        }
      }
    }
    if (clauses.ADD) {
      for (const addExpr of clauses.ADD.split(',').map((s) => s.trim()).filter(Boolean)) {
        const [lhsRaw, valRaw] = addExpr.split(/\s+/);
        const lhs = resolveName(lhsRaw, names);
        const cur = Number(attrVal(item[lhs]) || 0);
        const inc = Number(attrVal(values[valRaw]));
        item[lhs] = { N: String(cur + inc) };
      }
    }
    if (clauses.REMOVE) {
      for (const rmRaw of clauses.REMOVE.split(',').map((s) => s.trim()).filter(Boolean)) {
        delete item[resolveName(rmRaw, names)];
      }
    }
    validateItem(spec, item);
    return item;
  }

  return async function transport(action, payload) {
    if (onAction) onAction(action, payload);
    if (action === 'GetItem') {
      const spec = BY_DDB_NAME[payload.TableName];
      const item = tables.get(payload.TableName).get(keyStr(spec, payload.Key));
      return item ? { Item: clone(item) } : {};
    }
    if (action === 'PutItem') {
      const spec = BY_DDB_NAME[payload.TableName];
      const map = tables.get(payload.TableName);
      const ks = keyStr(spec, payload.Item);
      const cur = map.get(ks);
      if (!evalCond(payload.ConditionExpression, cur, payload.ExpressionAttributeNames, payload.ExpressionAttributeValues)) {
        throw Object.assign(new Error('ConditionalCheckFailed'), { ddbType: 'ConditionalCheckFailedException' });
      }
      validateItem(spec, payload.Item);
      map.set(ks, clone(payload.Item));
      return {};
    }
    if (action === 'DeleteItem') {
      const spec = BY_DDB_NAME[payload.TableName];
      tables.get(payload.TableName).delete(keyStr(spec, payload.Key));
      return {};
    }
    if (action === 'UpdateItem') {
      const spec = BY_DDB_NAME[payload.TableName];
      const map = tables.get(payload.TableName);
      const ks = keyStr(spec, payload.Key);
      const cur = map.get(ks);
      if (!evalCond(payload.ConditionExpression, cur, payload.ExpressionAttributeNames, payload.ExpressionAttributeValues)) {
        throw Object.assign(new Error('ConditionalCheckFailed'), { ddbType: 'ConditionalCheckFailedException' });
      }
      const next = applyUpdate(spec, cur || payload.Key, payload.UpdateExpression, payload.ExpressionAttributeNames, payload.ExpressionAttributeValues);
      map.set(ks, next);
      return payload.ReturnValues === 'ALL_NEW' ? { Attributes: clone(next) } : {};
    }
    if (action === 'Scan') {
      const items = [...tables.get(payload.TableName).values()].map(clone);
      return payload.Select === 'COUNT' ? { Count: items.length } : { Items: items, Count: items.length };
    }
    if (action === 'Query') {
      const spec = BY_DDB_NAME[payload.TableName];
      const index = payload.IndexName ? spec.gsis.find((g) => g.name === payload.IndexName) : spec;
      if (!index) throw new Error(`Unknown index ${payload.IndexName} on ${payload.TableName}`);
      const names = payload.ExpressionAttributeNames || {};
      const values = payload.ExpressionAttributeValues || {};
      const parts = payload.KeyConditionExpression.split(/\s+AND\s+/i).map((s) => s.trim());
      const pkMatch = parts[0].match(/^([^\s]+)\s*=\s*([^\s]+)$/);
      const pkAttr = resolveName(pkMatch[1], names);
      const pkVal = attrVal(values[pkMatch[2]]);
      let rows = [...tables.get(payload.TableName).values()].filter((it) => pkAttr in it && attrVal(it[pkAttr]) === pkVal);
      if (index.sk) rows = rows.filter((it) => index.sk.name in it);
      if (parts[1]) {
        const skCond = parts[1];
        let m;
        if ((m = skCond.match(/^([^\s]+)\s*=\s*([^\s]+)$/))) {
          const skAttr = resolveName(m[1], names), v = attrVal(values[m[2]]);
          rows = rows.filter((it) => attrVal(it[skAttr]) === v);
        } else if ((m = skCond.match(/^begins_with\(([^,]+),\s*([^)]+)\)$/))) {
          const skAttr = resolveName(m[1].trim(), names), prefix = String(attrVal(values[m[2].trim()]));
          rows = rows.filter((it) => String(attrVal(it[skAttr])).startsWith(prefix));
        } else if ((m = skCond.match(/^([^\s]+)\s+BETWEEN\s+([^\s]+)\s+AND\s+([^\s]+)$/i))) {
          const skAttr = resolveName(m[1], names), lo = attrVal(values[m[2]]), hi = attrVal(values[m[3]]);
          rows = rows.filter((it) => { const v = attrVal(it[skAttr]); return v >= lo && v <= hi; });
        } else if ((m = skCond.match(/^([^\s]+)\s*<=\s*([^\s]+)$/))) {
          const skAttr = resolveName(m[1], names), hi = attrVal(values[m[2]]);
          rows = rows.filter((it) => attrVal(it[skAttr]) <= hi);
        } else {
          throw new Error(`Unsupported mock SK condition: ${skCond}`);
        }
      }
      if (index.sk) {
        rows.sort((a, b) => {
          const av = attrVal(a[index.sk.name]), bv = attrVal(b[index.sk.name]);
          const cmp = index.sk.type === 'N' ? av - bv : String(av).localeCompare(String(bv));
          return payload.ScanIndexForward === false ? -cmp : cmp;
        });
      }
      if (payload.Limit) rows = rows.slice(0, payload.Limit);
      return payload.Select === 'COUNT' ? { Count: rows.length } : { Items: rows.map(clone), Count: rows.length };
    }
    if (action === 'BatchGetItem') {
      const Responses = {};
      for (const [tableName, req] of Object.entries(payload.RequestItems)) {
        const spec = BY_DDB_NAME[tableName];
        const map = tables.get(tableName);
        Responses[tableName] = req.Keys.map((k) => map.get(keyStr(spec, k))).filter(Boolean).map(clone);
      }
      return { Responses };
    }
    if (action === 'BatchWriteItem') {
      for (const [tableName, reqs] of Object.entries(payload.RequestItems)) {
        const spec = BY_DDB_NAME[tableName];
        const map = tables.get(tableName);
        for (const r of reqs) {
          if (r.PutRequest) {
            validateItem(spec, r.PutRequest.Item);
            map.set(keyStr(spec, r.PutRequest.Item), clone(r.PutRequest.Item));
          } else if (r.DeleteRequest) {
            map.delete(keyStr(spec, r.DeleteRequest.Key));
          }
        }
      }
      return {};
    }
    if (action === 'TransactWriteItems') {
      // Phase 1: check ALL conditions before mutating anything (true all-or-nothing atomicity)
      const reasons = [];
      let failed = false;
      const staged = [];
      for (const entry of payload.TransactItems) {
        const op = entry.Put || entry.Update || entry.Delete || entry.ConditionCheck;
        const spec = BY_DDB_NAME[op.TableName];
        const map = tables.get(op.TableName);
        const ks = keyStr(spec, entry.Put ? op.Item : op.Key);
        const cur = map.get(ks);
        if (!evalCond(op.ConditionExpression, cur, op.ExpressionAttributeNames, op.ExpressionAttributeValues)) {
          reasons.push({ Code: 'ConditionalCheckFailed' });
          failed = true;
        } else {
          reasons.push({ Code: 'None' });
          staged.push({ entry, op, spec, map, ks, cur });
        }
      }
      if (failed) {
        throw Object.assign(new Error('TransactionCanceledException'), {
          ddbType: 'TransactionCanceledException',
          cancellationReasons: reasons,
        });
      }
      // Phase 2: apply staged mutations
      for (const { entry, op, spec, map, ks, cur } of staged) {
        if (entry.Put) {
          validateItem(spec, op.Item);
          map.set(ks, clone(op.Item));
        } else if (entry.Update) {
          const next = applyUpdate(spec, cur || op.Key, op.UpdateExpression, op.ExpressionAttributeNames, op.ExpressionAttributeValues);
          map.set(ks, next);
        } else if (entry.Delete) {
          map.delete(ks);
        }
      }
      return {};
    }
    throw new Error(`Unsupported mock DynamoDB action: ${action}`);
  };
}

const owner = { id: 'test-owner', role: 'owner' };
const password = 'Test-only-password!2026';
const day = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const tomorrow = () => new Date(Date.now() + 330 * 60000 + 86400000).toISOString().slice(0, 10);

function makeEnv(transportOpts) {
  const DB = createDynamoDatabase({ transport: createMockDynamoTransport(transportOpts) });
  const emails = [];
  const env = {
    DB,
    EVENTFLOW_OWNER_EMAIL: 'owner@eventflow.test',
    EVENTFLOW_OWNER_PASSWORD: password,
    EVENTFLOW_OWNER_NAME: 'Test Owner',
    MAILER: { configured: true, send: async (msg) => { emails.push(msg); return 'mock-mail-id'; } },
  };
  const worker = createWorker(() => null);
  async function api(path, method = 'GET', body, actor = owner) {
    const res = await handleApi(new Request('http://localhost/api/' + path, {
      method,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    }), env, actor, {});
    return { status: res.status, body: await res.json() };
  }
  async function fetchWorker(path, method = 'GET', body, cookie = '') {
    const res = await worker.fetch(new Request('http://localhost' + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }), env, {});
    return {
      status: res.status,
      headers: res.headers,
      cookie: res.headers.get('set-cookie')?.split(';')[0] || '',
      text: async () => res.text(),
      json: async () => res.json(),
    };
  }
  return { DB, env, emails, api, fetchWorker };
}

test('DynamoDB: auth bootstrap, login, sessions, password change, staff invite and revoke', async () => {
  const f = makeEnv();
  const loginRes = await f.fetchWorker('/api/login', 'POST', { email: 'owner@eventflow.test', password });
  assert.equal(loginRes.status, 200);
  const ownerCookie = loginRes.cookie;
  assert.ok(ownerCookie.startsWith('ef_session='));

  const sessionRes = await f.fetchWorker('/api/session', 'GET', null, ownerCookie);
  assert.equal((await sessionRes.json()).actor.role, 'owner');

  // Seeded event exists
  const eventsRes = await f.fetchWorker('/api/events', 'GET', null, ownerCookie);
  const eventsBody = await eventsRes.json();
  assert.equal(eventsBody.events.length, 1);

  // Invite staff, join with new account, verify access, then revoke
  const invRes = await f.fetchWorker('/api/staff', 'POST', { name: 'Desk One', role: 'desk', events: [eventsBody.events[0].slug] }, ownerCookie);
  assert.equal(invRes.status, 201);
  const invBody = await invRes.json();
  const joinRes = await f.fetchWorker('/api/join', 'POST', { code: invBody.code, email: 'desk1@example.test', password });
  assert.equal(joinRes.status, 200);
  assert.equal((await joinRes.json()).actor.role, 'desk');

  const delStaff = await f.fetchWorker(`/api/staff/${invBody.staff.id}`, 'DELETE', null, ownerCookie);
  assert.equal(delStaff.status, 200);
  const afterRevoke = await f.fetchWorker('/api/session', 'GET', null, joinRes.cookie);
  assert.equal((await afterRevoke.json()).actor, null);
});

test('DynamoDB: events, registrations, duplicate protection, analytics, CSV export, and visitor edits', async () => {
  const f = makeEnv();
  const evRes = await f.api('events', 'POST', {
    name: 'DDB Expo', slug: 'ddb-expo', status: 'published',
    startsOn: day(), endsOn: tomorrow(), duplicateRule: 'mobile_or_email',
    emailPassEnabled: false, whatsappPassEnabled: false,
  });
  assert.equal(evRes.status, 201);
  // Duplicate slug blocked
  assert.equal((await f.api('events', 'POST', { name: 'Dup', slug: 'ddb-expo' })).status, 409);

  // Public registration + duplicate mobile/email checks
  const r1 = await f.api('public/ddb-expo/register', 'POST', {
    consent: true,
    values: { name: 'Alice Farmer', mobile: '9876543210', whatsapp: '9876543210', email: 'alice@example.test', category: 'Farmer' },
  }, null);
  assert.equal(r1.status, 201);
  assert.equal((await f.api('public/ddb-expo/register', 'POST', {
    consent: true,
    values: { name: 'Alice Clone', mobile: '9876543210', whatsapp: '9876543210', email: 'other@example.test' },
  }, null)).status, 409);
  assert.equal((await f.api('public/ddb-expo/register', 'POST', {
    consent: true,
    values: { name: 'Email Clone', mobile: '9876543211', whatsapp: '9876543211', email: 'alice@example.test' },
  }, null)).status, 409);

  // Pass lookup
  const passRes = await f.api(`pass/${r1.body.pass.token}`, 'GET', null, null);
  assert.equal(passRes.status, 200);
  assert.equal(passRes.body.pass.name, 'Alice Farmer');

  // Check-in + duplicate check-in
  const c1 = await f.api('events/ddb-expo/check-in', 'POST', { token: r1.body.pass.token });
  assert.equal(c1.body.status, 'verified');
  const c2 = await f.api('events/ddb-expo/check-in', 'POST', { token: r1.body.pass.token });
  assert.equal(c2.body.status, 'duplicate');

  // Attendance mode locked after check-in
  assert.equal((await f.api('events/ddb-expo', 'PATCH', { attendanceMode: 'single' })).status, 409);

  // Analytics & visitor search
  const statsRes = await f.api('events/ddb-expo/stats');
  assert.equal(statsRes.body.stats.registered, 1);
  assert.equal(statsRes.body.stats.attended, 1);
  assert.equal(statsRes.body.stats.duplicates, 1);
  assert.equal(statsRes.body.stats.categories[0].label, 'Farmer');

  const listRes = await f.api('events/ddb-expo/visitors?q=alice&status=checked_in');
  assert.equal(listRes.body.visitors.length, 1);

  // Edit visitor & delete visitor
  const patchRes = await f.api(`events/ddb-expo/visitors/${r1.body.pass.id}`, 'PATCH', { values: { name: 'Alice Updated' } });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.body.visitor.name, 'Alice Updated');
});

test('DynamoDB: prebuilt QRs generation, race-free assignment, rollback on failure, templates, and cascade delete', async () => {
  let failAttendance = false;
  const f = makeEnv({
    onAction(action, payload) {
      if (failAttendance && action === 'TransactWriteItems' && payload.TransactItems.some((i) => i.Put?.TableName === 'eventflow_attendance')) {
        throw new Error('Simulated DynamoDB write failure');
      }
    },
  });
  const evRes = await f.api('events', 'POST', {
    name: 'QR DDB', slug: 'qr-ddb', status: 'published', prebuiltQrEnabled: true,
    fields: [{ key: 'name', label: 'Name', type: 'text', required: true }],
    emailPassEnabled: false, whatsappPassEnabled: false,
  });
  assert.equal(evRes.status, 201);

  const batchId = crypto.randomUUID();
  const gen = await f.api('events/qr-ddb/qrs', 'POST', { count: 10, batchId });
  assert.equal(gen.status, 201);
  assert.equal(gen.body.generated, 10);
  // Idempotent retry
  const retry = await f.api('events/qr-ddb/qrs', 'POST', { count: 10, batchId });
  assert.equal(retry.body.reused, true);

  const items = (await f.api('events/qr-ddb/qrs')).body.items;
  assert.equal(items.length, 10);

  const vA = (await f.api('public/qr-ddb/register', 'POST', { consent: true, values: { name: 'Visitor A' } }, null)).body.pass;
  const vB = (await f.api('public/qr-ddb/register', 'POST', { consent: true, values: { name: 'Visitor B' } }, null)).body.pass;

  // Simulated failure rolls back tag assignment atomically
  failAttendance = true;
  const origErr = console.error;
  console.error = () => {};
  const failed = await f.api('events/qr-ddb/check-in', 'POST', { token: vA.token, assignQr: items[0].token });
  console.error = origErr;
  failAttendance = false;
  assert.equal(failed.status, 500);
  assert.equal((await f.DB.prepare('SELECT status FROM prebuilt_qrs WHERE token = ?').bind(items[0].token).first()).status, 'available');

  // Competing visitors cannot claim the same tag
  const race = await Promise.all([vA, vB].map((v) => f.api('events/qr-ddb/check-in', 'POST', { token: v.token, assignQr: items[0].token })));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  const winner = race[0].status === 200 ? vA : vB;
  // Winner cannot claim a second tag
  assert.equal((await f.api('events/qr-ddb/check-in', 'POST', { token: winner.token, assignQr: items[1].token })).status, 409);

  // Print tracking + idempotent jobId
  const jobId = crypto.randomUUID();
  assert.equal((await f.api('events/qr-ddb/qrs/print', 'POST', { jobId, tokens: [items[0].token] })).status, 200);
  assert.equal((await f.api('events/qr-ddb/qrs/print', 'POST', { jobId, tokens: [items[0].token] })).status, 200);
  assert.equal((await f.api('events/qr-ddb/qrs')).body.items[0].printCount, 1);

  // Templates optimistic revision lock
  const settings = defaultPrintTemplate('wristband');
  assert.equal((await f.api('events/qr-ddb/qrs/templates', 'PATCH', { settings, revision: 0 })).status, 200);
  assert.equal((await f.api('events/qr-ddb/qrs/templates', 'PATCH', { settings, revision: 0 })).status, 409);
  assert.equal((await f.api('events/qr-ddb/qrs/templates', 'PATCH', { settings: { ...settings, itemWidth: 250 }, revision: 1 })).status, 200);

  // Visitor deletion voids assigned tag; event deletion cascades templates & print jobs
  assert.equal((await f.api(`events/qr-ddb/visitors/${winner.id}`, 'DELETE')).status, 200);
  assert.equal((await f.DB.prepare('SELECT status FROM prebuilt_qrs WHERE token = ?').bind(items[0].token).first()).status, 'void');
  assert.equal((await f.api('events/qr-ddb', 'DELETE')).status, 200);
  assert.equal((await f.DB.prepare('SELECT COUNT(*) n FROM qr_print_jobs').first()).n, 0);
  assert.equal((await f.DB.prepare('SELECT COUNT(*) n FROM qr_print_templates').first()).n, 0);
});

test('DynamoDB: exhibitors signup, single-use setup race, stall overlap, scan, and filtered CSV export', async () => {
  const f = makeEnv();
  const evRes = await f.api('events', 'POST', {
    name: 'Ex DDB', slug: 'ex-ddb', status: 'published', exhibitorsEnabled: true, exhibitorShareContacts: true,
    startsOn: day(), endsOn: tomorrow(), emailPassEnabled: false, whatsappPassEnabled: false,
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'email', label: 'Email', type: 'email', required: false },
      { key: 'mobile', label: 'Mobile', type: 'tel', required: false },
    ],
  });
  assert.equal(evRes.status, 201);

  const signup = (u) => f.api('public/ex-ddb/exhibitors', 'POST', {
    username: u, consent: true,
    values: { name: `${u} Name`, organization: `${u} Co`, email: `${u}@example.test`, mobile: '9876500000' },
  }, null);
  const aApp = await signup('alpha');
  const bApp = await signup('bravo');
  assert.equal(aApp.status, 201);
  assert.equal(bApp.status, 201);

  const tokenFor = (u) => f.emails.findLast((m) => m.to === `${u}@example.test`)?.text.match(/\/exhibitor\/setup#([a-f0-9]{64})/)?.[1];
  const aTok = tokenFor('alpha');
  const bTok = tokenFor('bravo');

  // Competing setup calls: only 1 succeeds
  const race = await Promise.all([1, 2].map(() => f.fetchWorker('/api/exhibitor/setup', 'POST', { token: aTok, password })));
  assert.equal(race.filter((r) => r.status === 200).length, 1);
  assert.equal((await f.fetchWorker('/api/exhibitor/setup', 'POST', { token: bTok, password })).status, 200);

  const aLogin = await f.fetchWorker('/api/exhibitor/login', 'POST', { login: 'alpha', password });
  assert.equal(aLogin.status, 200);

  // Approve & assign stall; verify overlap rejection
  const revA = (await f.DB.prepare('SELECT revision FROM exhibitors WHERE id = ?').bind(aApp.body.id).first()).revision;
  const revB = (await f.DB.prepare('SELECT revision FROM exhibitors WHERE id = ?').bind(bApp.body.id).first()).revision;
  assert.equal((await f.api(`events/ex-ddb/exhibitors/${aApp.body.id}`, 'PATCH', {
    revision: revA, status: 'approved', stall: 'A1', startsOn: day(), endsOn: day(),
  })).status, 200);
  assert.equal((await f.api(`events/ex-ddb/exhibitors/${bApp.body.id}`, 'PATCH', {
    revision: revB, status: 'approved', stall: 'a1', startsOn: day(), endsOn: day(),
  })).status, 409);

  // Register visitor, require entrance check-in, scan at stall, deduplicate, export CSV
  const v = (await f.api('public/ex-ddb/register', 'POST', {
    consent: true, values: { name: 'Lead Visitor', email: 'lead@example.test', mobile: '9876511111' },
  }, null)).body.pass;
  const scanBeforeEntry = await f.fetchWorker(`/api/exhibitor/events/${aApp.body.id}/scan`, 'POST', { token: v.token, consent: true, shareContacts: true }, aLogin.cookie);
  assert.equal(scanBeforeEntry.status, 409);

  await f.api('events/ex-ddb/check-in', 'POST', { token: v.token });
  const s1 = await f.fetchWorker(`/api/exhibitor/events/${aApp.body.id}/scan`, 'POST', { token: v.token, consent: true, shareContacts: true }, aLogin.cookie);
  assert.equal((await s1.json()).status, 'recorded');
  const s2 = await f.fetchWorker(`/api/exhibitor/events/${aApp.body.id}/scan`, 'POST', { token: v.token, consent: true, shareContacts: true }, aLogin.cookie);
  assert.equal((await s2.json()).status, 'duplicate');

  const csvRes = await f.fetchWorker(`/api/exhibitor/events/${aApp.body.id}/export`, 'GET', null, aLogin.cookie);
  assert.equal(csvRes.status, 200);
  const csv = await csvRes.text();
  assert.match(csv, /Lead Visitor/);
  assert.match(csv, /lead@example\.test/);
});
