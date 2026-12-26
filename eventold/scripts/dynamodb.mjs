import { signedAwsFetch } from '../src/s3.js';
import { DDB_BY_SQL, ddbItemToRow, rowToDdbItem, toDdbAttr } from './dynamodb-schema.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const istDate = (iso) => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 10);
const normSql = (sql) => String(sql || '').replace(/\s+/g, ' ').trim();
const okResult = (results = [], changes = 0) => ({ success: true, results, meta: { changes, last_row_id: null } });

function createHttpTransport({ region, accessKeyId, secretAccessKey }) {
  return async function ddbCall(action, payload, retries = 6) {
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const res = await signedAwsFetch({
        service: 'dynamodb',
        region,
        accessKeyId,
        secretAccessKey,
        host: `dynamodb.${region}.amazonaws.com`,
        method: 'POST',
        path: '/',
        headers: {
          'content-type': 'application/x-amz-json-1.0',
          'x-amz-target': `DynamoDB_20120810.${action}`,
        },
        body: JSON.stringify(payload),
        timeoutMs: 30_000,
      });
      const text = await res.text();
      let data;
      try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text }; }
      if (res.ok) return data;
      const errType = (data.__type || '').split('#').pop();
      const retryable =
        res.status >= 500 ||
        errType === 'ProvisionedThroughputExceededException' ||
        errType === 'ThrottlingException' ||
        errType === 'RequestLimitExceeded' ||
        errType === 'InternalServerError';
      if (retryable && attempt < retries) {
        await sleep(Math.min(4000, 150 * 2 ** attempt));
        continue;
      }
      const err = new Error(`DynamoDB ${action} failed (${res.status} ${errType}): ${data.message || text.slice(0, 300)}`);
      err.ddbType = errType;
      err.cancellationReasons = data.CancellationReasons || null;
      throw err;
    }
  };
}

export function createDynamoDatabase({ region, accessKeyId, secretAccessKey, transport } = {}) {
  const call = transport || createHttpTransport({
    region: region?.trim(),
    accessKeyId: accessKeyId?.trim(),
    secretAccessKey: secretAccessKey?.trim(),
  });

  const tbl = (sqlName) => DDB_BY_SQL[sqlName].ddb;
  const specOf = (sqlName) => DDB_BY_SQL[sqlName];

  function makeKey(sqlName, keyObj) {
    const spec = specOf(sqlName);
    const key = { [spec.pk.name]: { [spec.pk.type]: String(keyObj[spec.pk.name]) } };
    if (spec.sk) {
      const val = spec.sk.derive && !(spec.sk.name in keyObj) ? spec.sk.derive(keyObj) : keyObj[spec.sk.name];
      key[spec.sk.name] = { [spec.sk.type]: String(val) };
    }
    return key;
  }

  async function getRow(sqlName, keyObj) {
    const res = await call('GetItem', { TableName: tbl(sqlName), Key: makeKey(sqlName, keyObj), ConsistentRead: true });
    return ddbItemToRow(res.Item, specOf(sqlName));
  }

  async function putRow(sqlName, row, condition) {
    const payload = { TableName: tbl(sqlName), Item: rowToDdbItem(row, specOf(sqlName)) };
    if (condition) Object.assign(payload, condition);
    await call('PutItem', payload);
  }

  async function deleteRow(sqlName, keyObj) {
    await call('DeleteItem', { TableName: tbl(sqlName), Key: makeKey(sqlName, keyObj) });
  }

  async function queryRows(sqlName, { index, keyExpr, names, values, forward = true, limit, filterExpr, select } = {}) {
    const spec = specOf(sqlName);
    const rows = [];
    let count = 0;
    let lastKey;
    do {
      const payload = {
        TableName: spec.ddb,
        KeyConditionExpression: keyExpr,
        ExpressionAttributeValues: values,
        ScanIndexForward: forward,
      };
      if (index) payload.IndexName = index;
      else payload.ConsistentRead = true;
      if (names) payload.ExpressionAttributeNames = names;
      if (filterExpr) payload.FilterExpression = filterExpr;
      if (select) payload.Select = select;
      if (limit && !filterExpr) payload.Limit = limit - rows.length;
      if (lastKey) payload.ExclusiveStartKey = lastKey;
      const res = await call('Query', payload);
      if (select === 'COUNT') {
        count += res.Count || 0;
      } else {
        for (const item of res.Items || []) {
          rows.push(ddbItemToRow(item, spec));
          if (limit && rows.length >= limit) return rows;
        }
      }
      lastKey = res.LastEvaluatedKey;
    } while (lastKey);
    return select === 'COUNT' ? count : rows;
  }

  async function scanRows(sqlName) {
    const spec = specOf(sqlName);
    const rows = [];
    let lastKey;
    do {
      const payload = { TableName: spec.ddb };
      if (lastKey) payload.ExclusiveStartKey = lastKey;
      const res = await call('Scan', payload);
      for (const item of res.Items || []) rows.push(ddbItemToRow(item, spec));
      lastKey = res.LastEvaluatedKey;
    } while (lastKey);
    return rows;
  }

  async function batchGetRows(sqlName, keyObjs) {
    if (!keyObjs.length) return [];
    const spec = specOf(sqlName);
    const dedup = new Map();
    for (const k of keyObjs) {
      const ddbKey = makeKey(sqlName, k);
      dedup.set(JSON.stringify(ddbKey), ddbKey);
    }
    const keys = [...dedup.values()];
    const out = [];
    for (let i = 0; i < keys.length; i += 100) {
      let pending = keys.slice(i, i + 100);
      for (let attempt = 0; attempt < 6 && pending.length > 0; attempt += 1) {
        const res = await call('BatchGetItem', {
          RequestItems: { [spec.ddb]: { Keys: pending, ConsistentRead: true } },
        });
        for (const item of res.Responses?.[spec.ddb] || []) out.push(ddbItemToRow(item, spec));
        pending = res.UnprocessedKeys?.[spec.ddb]?.Keys || [];
        if (pending.length > 0) await sleep(120 * 2 ** attempt);
      }
    }
    return out;
  }

  async function batchWrite(sqlName, requests, concurrency = 16) {
    if (!requests.length) return;
    const tableName = tbl(sqlName);
    const chunks = [];
    for (let i = 0; i < requests.length; i += 25) chunks.push(requests.slice(i, i + 25));
    for (let i = 0; i < chunks.length; i += concurrency) {
      await Promise.all(chunks.slice(i, i + concurrency).map(async (chunk) => {
        let pending = chunk;
        for (let attempt = 0; attempt < 8 && pending.length > 0; attempt += 1) {
          const res = await call('BatchWriteItem', { RequestItems: { [tableName]: pending } });
          pending = res.UnprocessedItems?.[tableName] || [];
          if (pending.length > 0) await sleep(150 * 2 ** attempt);
        }
        if (pending.length > 0) throw new Error(`Unprocessed items in ${tableName}`);
      }));
    }
  }

  async function batchPutRows(sqlName, rows) {
    const spec = specOf(sqlName);
    await batchWrite(sqlName, rows.map((r) => ({ PutRequest: { Item: rowToDdbItem(r, spec) } })));
  }

  async function batchDeleteRows(sqlName, rows) {
    await batchWrite(sqlName, rows.map((r) => ({ DeleteRequest: { Key: makeKey(sqlName, r) } })));
  }

  function lockPut(key, refId = '') {
    const item = { key: { S: key } };
    if (refId) item.ref_id = { S: String(refId) };
    return {
      Put: {
        TableName: tbl('app_flags'),
        Item: item,
        ConditionExpression: 'attribute_not_exists(#k)',
        ExpressionAttributeNames: { '#k': 'key' },
      },
    };
  }

  function lockDelete(key) {
    return { Delete: { TableName: tbl('app_flags'), Key: { key: { S: key } } } };
  }

  async function transact(items) {
    return call('TransactWriteItems', { TransactItems: items });
  }

  // Helper: fetch event's attendance map <visitor_id, max checked_at>
  async function attendanceMapForEvent(eventId) {
    const rows = await queryRows('attendance', {
      keyExpr: 'event_id = :e',
      values: { ':e': { S: eventId } },
    });
    const map = new Map();
    for (const a of rows) {
      const prev = map.get(a.visitor_id);
      if (!prev || a.checked_at > prev) map.set(a.visitor_id, a.checked_at);
    }
    return map;
  }

  // Filter registrations for listVisitors / exportVisitors
  function filterVisitorsFromSql(sql, args, regs, attMap) {
    let idx = 1; // args[0] is event_id
    let q = null;
    let qPhone = null;
    if (sql.includes('instr(lower(r.name), lower(?)) > 0')) {
      q = String(args[idx] || '').toLowerCase();
      qPhone = String(args[idx + 3] || '');
      idx += 5;
    }
    let statusMode = 'all';
    if (sql.includes("r.status = 'cancelled'")) statusMode = 'cancelled';
    else if (sql.includes('NOT EXISTS (SELECT 1 FROM attendance a')) statusMode = 'pending';
    else if (sql.includes('EXISTS (SELECT 1 FROM attendance a')) statusMode = 'checked_in';

    let fromDate = null;
    let toDate = null;
    if (sql.includes("date(r.created_at, '+330 minutes') >= ?")) {
      fromDate = args[idx];
      idx += 1;
    }
    if (sql.includes("date(r.created_at, '+330 minutes') <= ?")) {
      toDate = args[idx];
      idx += 1;
    }
    const limit = args[idx];
    const offset = args[idx + 1];

    const filtered = [];
    for (const r of regs) {
      if (q) {
        const hit =
          String(r.name || '').toLowerCase().includes(q) ||
          String(r.id || '').toLowerCase().includes(q) ||
          String(r.email || '').toLowerCase().includes(q) ||
          String(r.mobile || '').includes(qPhone) ||
          String(r.whatsapp || '').includes(qPhone);
        if (!hit) continue;
      }
      const checkedAt = attMap.get(r.id) || null;
      if (statusMode === 'cancelled' && r.status !== 'cancelled') continue;
      if (statusMode === 'pending' && (r.status !== 'active' || checkedAt)) continue;
      if (statusMode === 'checked_in' && (r.status !== 'active' || !checkedAt)) continue;
      if (fromDate || toDate) {
        const d = istDate(r.created_at);
        if (fromDate && d < fromDate) continue;
        if (toDate && d > toDate) continue;
      }
      filtered.push({ ...r, checked_at: checkedAt });
    }
    const asc = sql.includes('ORDER BY r.created_at ASC');
    filtered.sort((a, b) => {
      const cmp = a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
      return asc ? cmp : -cmp;
    });
    return filtered.slice(offset, offset + limit);
  }

  // ==================== SINGLE STATEMENT EXECUTOR ====================
  async function execSingle(rawSql, a) {
    const sql = normSql(rawSql);

    // --- app_flags ---
    if (sql === 'SELECT 1 FROM app_flags WHERE key = ?') {
      const row = await getRow('app_flags', { key: a[0] });
      return okResult(row ? [{ 1: 1 }] : []);
    }
    if (sql === 'INSERT OR IGNORE INTO app_flags (key) VALUES (?)') {
      try {
        await putRow('app_flags', { key: a[0] }, {
          ConditionExpression: 'attribute_not_exists(#k)',
          ExpressionAttributeNames: { '#k': 'key' },
        });
        return okResult([], 1);
      } catch (err) {
        if (err.ddbType === 'ConditionalCheckFailedException') return okResult([], 0);
        throw err;
      }
    }

    // --- events ---
    if (sql === 'SELECT * FROM events WHERE slug = ? OR id = ? ORDER BY slug = ? DESC LIMIT 1') {
      const bySlug = await queryRows('events', {
        index: 'slug-index',
        keyExpr: 'slug = :s',
        values: { ':s': { S: String(a[0]) } },
        limit: 1,
      });
      if (bySlug.length) return okResult([bySlug[0]]);
      const byId = await getRow('events', { id: a[1] });
      return okResult(byId ? [byId] : []);
    }
    if (sql === 'SELECT * FROM events ORDER BY created_at ASC') {
      const rows = await scanRows('events');
      rows.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
      return okResult(rows);
    }
    if (sql === 'SELECT id, slug FROM events') {
      const rows = await scanRows('events');
      return okResult(rows.map((e) => ({ id: e.id, slug: e.slug })));
    }
    if (sql.startsWith('SELECT id, slug FROM events WHERE slug IN (')) {
      const set = new Set(a);
      const rows = await scanRows('events');
      return okResult(rows.filter((e) => set.has(e.slug)).map((e) => ({ id: e.id, slug: e.slug })));
    }
    if (sql === 'SELECT revision FROM events WHERE id = ?') {
      const row = await getRow('events', { id: a[0] });
      return okResult(row ? [{ revision: row.revision }] : []);
    }

    // --- auth: eventflow_sessions & eventflow_users & eventflow_staff ---
    if (sql === 'SELECT u.id, u.email, u.name, u.role FROM eventflow_sessions s JOIN eventflow_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?') {
      const s = await getRow('eventflow_sessions', { token_hash: a[0] });
      if (!s || !(s.expires_at > a[1])) return okResult([]);
      const u = await getRow('eventflow_users', { id: s.user_id });
      return okResult(u ? [{ id: u.id, email: u.email, name: u.name, role: u.role }] : []);
    }
    if (sql === 'SELECT id, name, role, events FROM eventflow_staff WHERE user_id = ? AND active = 1') {
      const rows = await queryRows('eventflow_staff', {
        index: 'user_id-index',
        keyExpr: 'user_id = :u',
        values: { ':u': { S: String(a[0]) } },
      });
      const hit = rows.find((r) => r.active === 1);
      return okResult(hit ? [{ id: hit.id, name: hit.name, role: hit.role, events: hit.events }] : []);
    }
    if (sql === 'DELETE FROM eventflow_sessions WHERE expires_at <= ?') {
      const rows = (await scanRows('eventflow_sessions')).filter((s) => s.expires_at <= a[0]);
      await batchDeleteRows('eventflow_sessions', rows);
      return okResult([], rows.length);
    }
    if (sql === 'INSERT INTO eventflow_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)') {
      await putRow('eventflow_sessions', { token_hash: a[0], user_id: a[1], expires_at: a[2], created_at: a[3] });
      return okResult([], 1);
    }
    if (sql === 'DELETE FROM eventflow_sessions WHERE token_hash = ?') {
      await deleteRow('eventflow_sessions', { token_hash: a[0] });
      return okResult([], 1);
    }
    if (sql === 'DELETE FROM eventflow_sessions WHERE user_id = ?') {
      const rows = await queryRows('eventflow_sessions', {
        index: 'user_id-index',
        keyExpr: 'user_id = :u',
        values: { ':u': { S: String(a[0]) } },
      });
      await batchDeleteRows('eventflow_sessions', rows);
      return okResult([], rows.length);
    }
    if (sql === 'DELETE FROM eventflow_sessions WHERE user_id = ? AND token_hash != ?') {
      const rows = (await queryRows('eventflow_sessions', {
        index: 'user_id-index',
        keyExpr: 'user_id = :u',
        values: { ':u': { S: String(a[0]) } },
      })).filter((s) => s.token_hash !== a[1]);
      await batchDeleteRows('eventflow_sessions', rows);
      return okResult([], rows.length);
    }
    if (sql === 'SELECT * FROM eventflow_users WHERE email = ?') {
      const rows = await queryRows('eventflow_users', {
        index: 'email-index',
        keyExpr: 'email = :e',
        values: { ':e': { S: String(a[0]) } },
        limit: 1,
      });
      return okResult(rows);
    }
    if (sql === 'SELECT * FROM eventflow_users WHERE id = ?') {
      const row = await getRow('eventflow_users', { id: a[0] });
      return okResult(row ? [row] : []);
    }
    if (sql === "INSERT OR IGNORE INTO eventflow_users (id, email, name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, 'owner', ?, ?)") {
      const user = { id: a[0], email: a[1], name: a[2], password_hash: a[3], role: 'owner', created_at: a[4], updated_at: a[5] };
      try {
        await transact([
          lockPut(`lock#user_email#${user.email}`, user.id),
          {
            Put: {
              TableName: tbl('eventflow_users'),
              Item: rowToDdbItem(user, specOf('eventflow_users')),
              ConditionExpression: 'attribute_not_exists(id)',
            },
          },
        ]);
        return okResult([], 1);
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') return okResult([], 0);
        throw err;
      }
    }
    if (sql === 'UPDATE eventflow_users SET password_hash = ?, updated_at = ? WHERE id = ?') {
      await call('UpdateItem', {
        TableName: tbl('eventflow_users'),
        Key: { id: { S: String(a[2]) } },
        UpdateExpression: 'SET password_hash = :p, updated_at = :u',
        ExpressionAttributeValues: { ':p': { S: String(a[0]) }, ':u': { S: String(a[1]) } },
      });
      return okResult([], 1);
    }
    if (sql === 'DELETE FROM eventflow_users WHERE id = ?') {
      const u = await getRow('eventflow_users', { id: a[0] });
      if (!u) return okResult([], 0);
      await transact([
        { Delete: { TableName: tbl('eventflow_users'), Key: { id: { S: u.id } } } },
        lockDelete(`lock#user_email#${u.email}`),
      ]);
      return okResult([], 1);
    }
    if (sql === 'SELECT id, name FROM eventflow_staff WHERE invite_hash = ? AND invite_expires_at > ? AND active = 1 AND user_id IS NULL') {
      const rows = await queryRows('eventflow_staff', {
        index: 'invite_hash-index',
        keyExpr: 'invite_hash = :h',
        values: { ':h': { S: String(a[0]) } },
      });
      const hit = rows.find((r) => r.invite_expires_at > a[1] && r.active === 1 && !r.user_id);
      return okResult(hit ? [{ id: hit.id, name: hit.name }] : []);
    }
    if (sql === 'UPDATE eventflow_staff SET user_id = ?, invite_hash = NULL, claimed_at = ? WHERE invite_hash = ? AND invite_expires_at > ? AND active = 1 AND user_id IS NULL') {
      const rows = await queryRows('eventflow_staff', {
        index: 'invite_hash-index',
        keyExpr: 'invite_hash = :h',
        values: { ':h': { S: String(a[2]) } },
      });
      const hit = rows.find((r) => r.invite_expires_at > a[3] && r.active === 1 && !r.user_id);
      if (!hit) return okResult([], 0);
      try {
        await transact([
          lockPut(`lock#staff_user#${a[0]}`, hit.id),
          {
            Update: {
              TableName: tbl('eventflow_staff'),
              Key: { id: { S: hit.id } },
              UpdateExpression: 'SET user_id = :u, claimed_at = :c REMOVE invite_hash',
              ConditionExpression: 'invite_hash = :h AND invite_expires_at > :now AND active = :one AND attribute_not_exists(user_id)',
              ExpressionAttributeValues: {
                ':u': { S: String(a[0]) },
                ':c': { S: String(a[1]) },
                ':h': { S: String(a[2]) },
                ':now': { S: String(a[3]) },
                ':one': { N: '1' },
              },
            },
          },
        ]);
        return okResult([], 1);
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') {
          if (err.cancellationReasons?.[0]?.Code === 'ConditionalCheckFailed') {
            throw new Error('UNIQUE constraint failed: eventflow_staff.user_id');
          }
          return okResult([], 0);
        }
        throw err;
      }
    }
    if (sql === 'SELECT * FROM eventflow_staff ORDER BY created_at DESC LIMIT 500') {
      const rows = await scanRows('eventflow_staff');
      rows.sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
      return okResult(rows.slice(0, 500));
    }
    if (sql === 'SELECT id, events FROM eventflow_staff') {
      const rows = await scanRows('eventflow_staff');
      return okResult(rows.map((r) => ({ id: r.id, events: r.events })));
    }
    if (sql === 'UPDATE eventflow_staff SET events = ? WHERE id = ?') {
      await call('UpdateItem', {
        TableName: tbl('eventflow_staff'),
        Key: { id: { S: String(a[1]) } },
        UpdateExpression: 'SET events = :e',
        ExpressionAttributeValues: { ':e': { S: String(a[0]) } },
      });
      return okResult([], 1);
    }
    if (sql === 'INSERT INTO eventflow_staff (id, name, role, events, invite_hash, invite_expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)') {
      await putRow('eventflow_staff', {
        id: a[0], name: a[1], role: a[2], events: a[3],
        invite_hash: a[4], invite_expires_at: a[5], user_id: null,
        active: 1, created_at: a[6], claimed_at: null, revoked_at: null,
      });
      return okResult([], 1);
    }
    if (sql === 'SELECT user_id FROM eventflow_staff WHERE id = ? AND active = 1') {
      const row = await getRow('eventflow_staff', { id: a[0] });
      return okResult(row && row.active === 1 ? [{ user_id: row.user_id }] : []);
    }
    if (sql === 'UPDATE eventflow_staff SET active = 0, invite_hash = NULL, user_id = NULL, revoked_at = ? WHERE id = ? AND active = 1') {
      const row = await getRow('eventflow_staff', { id: a[1] });
      if (!row || row.active !== 1) return okResult([], 0);
      const txItems = [
        {
          Update: {
            TableName: tbl('eventflow_staff'),
            Key: { id: { S: row.id } },
            UpdateExpression: 'SET active = :zero, revoked_at = :r REMOVE invite_hash, user_id',
            ConditionExpression: 'active = :one',
            ExpressionAttributeValues: { ':zero': { N: '0' }, ':one': { N: '1' }, ':r': { S: String(a[0]) } },
          },
        },
      ];
      if (row.user_id) txItems.push(lockDelete(`lock#staff_user#${row.user_id}`));
      try {
        await transact(txItems);
        return okResult([], 1);
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') return okResult([], 0);
        throw err;
      }
    }

    // --- request_quota ---
    if (sql === 'SELECT count FROM request_quota WHERE scope = ? AND window = ?') {
      const row = await getRow('request_quota', { scope: a[0], window: a[1] });
      return okResult(row ? [{ count: row.count }] : []);
    }
    if (
      sql === 'INSERT INTO request_quota (scope, window, count) VALUES (?, ?, 1) ON CONFLICT (scope, window) DO UPDATE SET count = count + 1' ||
      sql === 'INSERT INTO request_quota (scope, window, count) VALUES (?, ?, 1) ON CONFLICT (scope, window) DO UPDATE SET count = count + 1 RETURNING count'
    ) {
      const res = await call('UpdateItem', {
        TableName: tbl('request_quota'),
        Key: { scope: { S: String(a[0]) }, window: { N: String(a[1]) } },
        UpdateExpression: 'ADD #c :one',
        ExpressionAttributeNames: { '#c': 'count' },
        ExpressionAttributeValues: { ':one': { N: '1' } },
        ReturnValues: 'ALL_NEW',
      });
      const count = Number(res.Attributes?.count?.N || 1);
      return okResult([{ count }], 1);
    }
    if (sql === 'INSERT INTO request_quota (scope, window, count) VALUES (?, ?, ?) ON CONFLICT (scope, window) DO UPDATE SET count = MAX(excluded.count, request_quota.count + ?) RETURNING count') {
      const [scope, win, nowVal, gapMs] = a;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const cur = await getRow('request_quota', { scope, window: win });
        if (!cur) {
          try {
            await putRow('request_quota', { scope, window: win, count: nowVal }, {
              ConditionExpression: 'attribute_not_exists(scope)',
            });
            return okResult([{ count: nowVal }], 1);
          } catch (err) {
            if (err.ddbType === 'ConditionalCheckFailedException') continue;
            throw err;
          }
        }
        const nextVal = Math.max(nowVal, cur.count + gapMs);
        try {
          await call('UpdateItem', {
            TableName: tbl('request_quota'),
            Key: { scope: { S: String(scope) }, window: { N: String(win) } },
            UpdateExpression: 'SET #c = :next',
            ConditionExpression: '#c = :prev',
            ExpressionAttributeNames: { '#c': 'count' },
            ExpressionAttributeValues: { ':next': { N: String(nextVal) }, ':prev': { N: String(cur.count) } },
          });
          return okResult([{ count: nextVal }], 1);
        } catch (err) {
          if (err.ddbType === 'ConditionalCheckFailedException') continue;
          throw err;
        }
      }
      throw new Error('WhatsApp pacing contention');
    }
    if (sql === 'DELETE FROM request_quota WHERE window > 0 AND window < ?') {
      // Lightweight non-blocking housekeeping: skip full table scan in serverless mode.
      return okResult([], 0);
    }

    // --- registrations ---
    if (sql.startsWith('INSERT INTO registrations (id, event_id, token,')) {
      return executeRegistrationInsert(a, null);
    }
    if (sql.includes('FROM registrations r WHERE r.event_id = ? AND r.id = ?')) {
      const r = await getRow('registrations', { id: a[1] });
      if (!r || r.event_id !== a[0]) return okResult([]);
      const atts = await queryRows('attendance', {
        keyExpr: 'event_id = :e AND begins_with(visitor_attendance_key, :p)',
        values: { ':e': { S: a[0] }, ':p': { S: `${r.id}#` } },
      });
      let maxChecked = null;
      for (const att of atts) if (!maxChecked || att.checked_at > maxChecked) maxChecked = att.checked_at;
      return okResult([{ ...r, checked_at: maxChecked }]);
    }
    if (sql.includes('FROM registrations r WHERE r.event_id = ?') && sql.includes('LIMIT ? OFFSET ?')) {
      const [regs, attMap] = await Promise.all([
        queryRows('registrations', {
          index: 'event_id-created_at-index',
          keyExpr: 'event_id = :e',
          values: { ':e': { S: a[0] } },
        }),
        attendanceMapForEvent(a[0]),
      ]);
      return okResult(filterVisitorsFromSql(sql, a, regs, attMap));
    }
    if (sql === 'SELECT * FROM registrations WHERE token = ?' || sql === 'SELECT id, event_id FROM registrations WHERE token = ?') {
      const rows = await queryRows('registrations', {
        index: 'token-index',
        keyExpr: '#t = :t',
        names: { '#t': 'token' },
        values: { ':t': { S: String(a[0]) } },
        limit: 1,
      });
      return okResult(rows);
    }
    if (sql === "SELECT * FROM registrations WHERE token = ? AND event_id = ? AND status = 'active'") {
      const rows = await queryRows('registrations', {
        index: 'token-index',
        keyExpr: '#t = :t',
        names: { '#t': 'token' },
        values: { ':t': { S: String(a[0]) } },
        limit: 1,
      });
      const hit = rows.find((r) => r.event_id === a[1] && r.status === 'active');
      return okResult(hit ? [hit] : []);
    }
    if (
      sql === 'SELECT id, event_id FROM registrations WHERE id = ?' ||
      sql === 'SELECT status, email, whatsapp FROM registrations WHERE id = ?' ||
      sql === 'SELECT status, whatsapp FROM registrations WHERE id = ?'
    ) {
      const row = await getRow('registrations', { id: a[0] });
      return okResult(row ? [row] : []);
    }
    if (sql === 'UPDATE registrations SET name = ? WHERE token = ?') {
      const rows = await queryRows('registrations', {
        index: 'token-index',
        keyExpr: '#t = :t',
        names: { '#t': 'token' },
        values: { ':t': { S: String(a[1]) } },
        limit: 1,
      });
      if (!rows.length) return okResult([], 0);
      await call('UpdateItem', {
        TableName: tbl('registrations'),
        Key: { id: { S: rows[0].id } },
        UpdateExpression: 'SET #n = :n',
        ExpressionAttributeNames: { '#n': 'name' },
        ExpressionAttributeValues: { ':n': { S: String(a[0]) } },
      });
      return okResult([], 1);
    }

    // --- attendance & scan_logs ---
    if (sql === 'SELECT 1 FROM attendance WHERE event_id = ? LIMIT 1') {
      const rows = await queryRows('attendance', {
        keyExpr: 'event_id = :e',
        values: { ':e': { S: String(a[0]) } },
        limit: 1,
      });
      return okResult(rows.length ? [{ 1: 1 }] : []);
    }
    if (sql === 'SELECT COUNT(*) n FROM attendance') {
      const rows = await scanRows('attendance');
      return okResult([{ n: rows.length }]);
    }
    if (sql === 'INSERT INTO scan_logs (id, event_id, visitor_id, event_day, outcome, scanned_at, captured_at, actor_id, desk) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)') {
      await putRow('scan_logs', {
        id: a[0], event_id: a[1], visitor_id: a[2], event_day: a[3],
        outcome: a[4], scanned_at: a[5], captured_at: a[6], actor_id: a[7], desk: a[8],
      });
      return okResult([], 1);
    }

    // --- notification_logs ---
    if (sql === "SELECT status, created_at FROM notification_logs WHERE event_id = ? AND visitor_id = ? AND channel = ? ORDER BY status = 'sent' DESC, created_at DESC, rowid DESC LIMIT 1") {
      const rows = (await queryRows('notification_logs', {
        index: 'event_id-visitor_id-index',
        keyExpr: 'event_id = :e AND visitor_id = :v',
        values: { ':e': { S: a[0] }, ':v': { S: a[1] } },
      })).filter((r) => r.channel === a[2]);
      rows.sort((x, y) => {
        const sDiff = (y.status === 'sent' ? 1 : 0) - (x.status === 'sent' ? 1 : 0);
        return sDiff || String(y.created_at).localeCompare(String(x.created_at));
      });
      return okResult(rows.length ? [{ status: rows[0].status, created_at: rows[0].created_at }] : []);
    }
    if (sql.startsWith("INSERT INTO notification_logs (id, event_id, visitor_id, channel, status, created_at) SELECT ?, ?, ?, ?, 'processing', ?")) {
      const [id, eventId, visitorId, channel, now, regId, , , , , , , stale] = a;
      const reg = await getRow('registrations', { id: regId });
      if (!reg || reg.status !== 'active') return okResult([]);
      const prior = (await queryRows('notification_logs', {
        index: 'event_id-visitor_id-index',
        keyExpr: 'event_id = :e AND visitor_id = :v',
        values: { ':e': { S: eventId }, ':v': { S: visitorId } },
      })).filter((r) => r.channel === channel);
      if (prior.length >= 3) return okResult([]);
      if (prior.some((r) => r.status === 'sent' || (r.status === 'processing' && r.created_at > stale))) return okResult([]);
      await putRow('notification_logs', {
        id, event_id: eventId, visitor_id: visitorId, channel, status: 'processing',
        created_at: now, completed_at: null, provider_message_id: null,
      });
      return okResult([{ id }], 1);
    }
    if (sql === 'UPDATE notification_logs SET status = ?, completed_at = ?, provider_message_id = ? WHERE id = ?') {
      await call('UpdateItem', {
        TableName: tbl('notification_logs'),
        Key: { id: { S: String(a[3]) } },
        UpdateExpression: 'SET #s = :s, completed_at = :c, provider_message_id = :p',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: {
          ':s': { S: String(a[0]) },
          ':c': toDdbAttr(a[1]),
          ':p': toDdbAttr(a[2]),
        },
      });
      return okResult([], 1);
    }

    // --- prebuilt_qrs & qr_print_templates & qr_print_jobs ---
    if (sql === 'SELECT * FROM prebuilt_qrs WHERE token = ?' || sql === 'SELECT status FROM prebuilt_qrs WHERE token = ?') {
      const row = await getRow('prebuilt_qrs', { token: a[0] });
      return okResult(row ? [row] : []);
    }
    if (sql === "SELECT * FROM prebuilt_qrs WHERE event_id = ? AND visitor_id = ? AND status = 'assigned'") {
      const rows = await queryRows('prebuilt_qrs', {
        index: 'event_id-visitor_id-index',
        keyExpr: 'event_id = :e AND visitor_id = :v',
        values: { ':e': { S: a[0] }, ':v': { S: a[1] } },
      });
      const hit = rows.find((r) => r.status === 'assigned');
      return okResult(hit ? [hit] : []);
    }
    if (sql === "SELECT r.* FROM prebuilt_qrs q JOIN registrations r ON r.id = q.visitor_id WHERE q.token = ? AND q.status = 'assigned' AND q.event_id = ? AND r.status = 'active'") {
      const q = await getRow('prebuilt_qrs', { token: a[0] });
      if (!q || q.status !== 'assigned' || q.event_id !== a[1] || !q.visitor_id) return okResult([]);
      const r = await getRow('registrations', { id: q.visitor_id });
      return okResult(r && r.status === 'active' ? [r] : []);
    }
    if (sql.startsWith('SELECT batch_id AS id, MIN(number) AS first, MAX(number) AS last,')) {
      const rows = await queryRows('prebuilt_qrs', {
        index: 'event_id-number-index',
        keyExpr: 'event_id = :e',
        values: { ':e': { S: a[0] } },
      });
      const byBatch = new Map();
      for (const r of rows) {
        let b = byBatch.get(r.batch_id);
        if (!b) {
          b = { id: r.batch_id, first: r.number, last: r.number, count: 0, printable: 0, createdAt: r.created_at };
          byBatch.set(r.batch_id, b);
        }
        if (r.number < b.first) b.first = r.number;
        if (r.number > b.last) b.last = r.number;
        b.count += 1;
        if (r.status !== 'void') b.printable += 1;
        if (r.created_at < b.createdAt) b.createdAt = r.created_at;
      }
      const list = [...byBatch.values()].sort((x, y) => y.first - x.first);
      return okResult(list);
    }
    if (sql === "SELECT COALESCE(MAX(number), 0) AS n FROM prebuilt_qrs WHERE event_id = ? AND (? = '' OR batch_id = ?)") {
      const [eventId, batch] = a;
      if (!batch) {
        const top = await queryRows('prebuilt_qrs', {
          index: 'event_id-number-index',
          keyExpr: 'event_id = :e',
          values: { ':e': { S: eventId } },
          forward: false,
          limit: 1,
        });
        return okResult([{ n: top[0]?.number || 0 }]);
      }
      const rows = await queryRows('prebuilt_qrs', {
        index: 'event_id-batch_id-index',
        keyExpr: 'event_id = :e AND batch_id = :b',
        values: { ':e': { S: eventId }, ':b': { S: batch } },
      });
      let max = 0;
      for (const r of rows) if (r.number > max) max = r.number;
      return okResult([{ n: max }]);
    }
    if (sql === "SELECT * FROM prebuilt_qrs WHERE event_id = ? AND number BETWEEN ? AND ? AND status <> 'void' ORDER BY number") {
      const rows = await queryRows('prebuilt_qrs', {
        index: 'event_id-number-index',
        keyExpr: 'event_id = :e AND #n BETWEEN :lo AND :hi',
        names: { '#n': 'number' },
        values: { ':e': { S: a[0] }, ':lo': { N: String(a[1]) }, ':hi': { N: String(a[2]) } },
      });
      return okResult(rows.filter((r) => r.status !== 'void'));
    }
    if (sql === 'SELECT COUNT(*) AS count FROM prebuilt_qrs WHERE event_id = ? AND batch_id = ?') {
      const count = await queryRows('prebuilt_qrs', {
        index: 'event_id-batch_id-index',
        keyExpr: 'event_id = :e AND batch_id = :b',
        values: { ':e': { S: a[0] }, ':b': { S: a[1] } },
        select: 'COUNT',
      });
      return okResult([{ count }]);
    }
    if (sql.startsWith('WITH base AS MATERIALIZED') && sql.includes('INSERT OR IGNORE INTO prebuilt_qrs')) {
      const [eventId, , batchId, createdAt, tokensJson, count] = a;
      const tokens = JSON.parse(tokensJson);
      const batchLockKey = `lock#qr_batch#${eventId}#${batchId}`;
      const counterKey = `counter#qr#${eventId}`;

      // Atomically claim batchId + reserve contiguous range [startNumber..endNumber] within 100,000 limit
      let startNumber;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const existingLock = await getRow('app_flags', { key: batchLockKey });
        if (existingLock) return okResult([], 0);
        const counter = await getRow('app_flags', { key: counterKey });
        const curLast = Number(counter?.last || 0);
        const curTotal = Number(counter?.total || 0);
        if (curTotal + count > 100_000) return okResult([], 0);
        const nextLast = curLast + count;
        const nextTotal = curTotal + count;
        const counterOp = counter
          ? {
              Update: {
                TableName: tbl('app_flags'),
                Key: { key: { S: counterKey } },
                UpdateExpression: 'SET #l = :nl, #t = :nt',
                ConditionExpression: '#l = :cl AND #t = :ct',
                ExpressionAttributeNames: { '#l': 'last', '#t': 'total' },
                ExpressionAttributeValues: {
                  ':nl': { N: String(nextLast) },
                  ':nt': { N: String(nextTotal) },
                  ':cl': { N: String(curLast) },
                  ':ct': { N: String(curTotal) },
                },
              },
            }
          : {
              Put: {
                TableName: tbl('app_flags'),
                Item: { key: { S: counterKey }, last: { N: String(nextLast) }, total: { N: String(nextTotal) } },
                ConditionExpression: 'attribute_not_exists(#k)',
                ExpressionAttributeNames: { '#k': 'key' },
              },
            };
        try {
          await transact([lockPut(batchLockKey, String(count)), counterOp]);
          startNumber = curLast + 1;
          break;
        } catch (err) {
          if (err.ddbType === 'TransactionCanceledException') {
            if (err.cancellationReasons?.[0]?.Code === 'ConditionalCheckFailed') return okResult([], 0);
            continue;
          }
          throw err;
        }
      }
      if (!startNumber) return okResult([], 0);
      const rows = tokens.map((token, idx) => ({
        token,
        event_id: eventId,
        number: startNumber + idx,
        batch_id: batchId,
        batch_index: idx,
        visitor_id: null,
        status: 'available',
        assigned_at: null,
        assigned_by: null,
        created_at: createdAt,
      }));
      await batchPutRows('prebuilt_qrs', rows);
      return okResult([], rows.length);
    }
    if (sql === "SELECT q.* FROM prebuilt_qrs q JOIN json_each(?) j ON j.value = q.token WHERE q.event_id = ? AND q.status <> 'void' ORDER BY q.number") {
      const tokens = JSON.parse(a[0]);
      const rows = (await batchGetRows('prebuilt_qrs', tokens.map((token) => ({ token }))))
        .filter((r) => r.event_id === a[1] && r.status !== 'void')
        .sort((x, y) => x.number - y.number);
      return okResult(rows);
    }
    if (sql === "UPDATE prebuilt_qrs SET status = 'void' WHERE event_id = ? AND token = ? AND status = 'available'") {
      try {
        await call('UpdateItem', {
          TableName: tbl('prebuilt_qrs'),
          Key: { token: { S: String(a[1]) } },
          UpdateExpression: 'SET #s = :void',
          ConditionExpression: 'event_id = :e AND #s = :avail',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: { ':void': { S: 'void' }, ':e': { S: String(a[0]) }, ':avail': { S: 'available' } },
        });
        return okResult([], 1);
      } catch (err) {
        if (err.ddbType === 'ConditionalCheckFailedException') return okResult([], 0);
        throw err;
      }
    }
    if (sql === 'SELECT format, settings, revision, updated_at FROM qr_print_templates WHERE event_id = ? ORDER BY updated_at DESC') {
      const rows = await queryRows('qr_print_templates', {
        keyExpr: 'event_id = :e',
        values: { ':e': { S: String(a[0]) } },
      });
      rows.sort((x, y) => String(y.updated_at).localeCompare(String(x.updated_at)));
      return okResult(rows);
    }
    if (sql === 'INSERT OR IGNORE INTO qr_print_templates (event_id, format, settings, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)') {
      try {
        await putRow('qr_print_templates', {
          event_id: a[0], format: a[1], settings: a[2], revision: 1, updated_at: a[3], updated_by: a[4],
        }, { ConditionExpression: 'attribute_not_exists(format)' });
        return okResult([], 1);
      } catch (err) {
        if (err.ddbType === 'ConditionalCheckFailedException') return okResult([], 0);
        throw err;
      }
    }
    if (sql === 'UPDATE qr_print_templates SET settings = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE event_id = ? AND format = ? AND revision = ?') {
      try {
        await call('UpdateItem', {
          TableName: tbl('qr_print_templates'),
          Key: { event_id: { S: String(a[3]) }, format: { S: String(a[4]) } },
          UpdateExpression: 'SET settings = :s, revision = revision + :one, updated_at = :u, updated_by = :b',
          ConditionExpression: 'revision = :rev',
          ExpressionAttributeValues: {
            ':s': { S: String(a[0]) },
            ':one': { N: '1' },
            ':u': { S: String(a[1]) },
            ':b': { S: String(a[2]) },
            ':rev': { N: String(a[5]) },
          },
        });
        return okResult([], 1);
      } catch (err) {
        if (err.ddbType === 'ConditionalCheckFailedException') return okResult([], 0);
        throw err;
      }
    }

    // --- exhibitors ---
    if (sql === 'SELECT a.* FROM exhibitor_accounts a JOIN exhibitor_sessions s ON s.account_id = a.id WHERE s.token_hash = ? AND s.expires_at > ?') {
      const s = await getRow('exhibitor_sessions', { token_hash: a[0] });
      if (!s || !(s.expires_at > a[1])) return okResult([]);
      const acc = await getRow('exhibitor_accounts', { id: s.account_id });
      return okResult(acc ? [acc] : []);
    }
    if (sql === 'INSERT INTO exhibitor_emails (id, account_id, kind, status, created_at) VALUES (?, ?, ?, ?, ?)') {
      await putRow('exhibitor_emails', {
        id: a[0], account_id: a[1], kind: a[2], status: a[3], created_at: a[4], completed_at: null,
      });
      return okResult([], 1);
    }
    if (sql === 'UPDATE exhibitor_emails SET status = ?, completed_at = ? WHERE id = ?') {
      await call('UpdateItem', {
        TableName: tbl('exhibitor_emails'),
        Key: { id: { S: String(a[2]) } },
        UpdateExpression: 'SET #s = :s, completed_at = :c',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ':s': { S: String(a[0]) }, ':c': toDdbAttr(a[1]) },
      });
      return okResult([], 1);
    }
    if (sql === 'SELECT created_at FROM exhibitor_setup_tokens WHERE account_id = ? ORDER BY created_at DESC LIMIT 1') {
      const rows = await queryRows('exhibitor_setup_tokens', {
        index: 'account_id-created_at-index',
        keyExpr: 'account_id = :a',
        values: { ':a': { S: String(a[0]) } },
        forward: false,
        limit: 1,
      });
      return okResult(rows.length ? [{ created_at: rows[0].created_at }] : []);
    }
    if (sql === "SELECT status FROM exhibitor_emails WHERE account_id = ? AND kind = 'setup' ORDER BY created_at DESC LIMIT 1") {
      const rows = await queryRows('exhibitor_emails', {
        index: 'account_id-created_at-index',
        keyExpr: 'account_id = :a',
        values: { ':a': { S: String(a[0]) } },
        forward: false,
      });
      const hit = rows.find((r) => r.kind === 'setup');
      return okResult(hit ? [{ status: hit.status }] : []);
    }
    if (sql === 'INSERT INTO exhibitor_setup_tokens (token_hash, account_id, expires_at, created_at) VALUES (?, ?, ?, ?)') {
      await putRow('exhibitor_setup_tokens', {
        token_hash: a[0], account_id: a[1], expires_at: a[2], used_at: null, claim_id: null, created_at: a[3],
      });
      return okResult([], 1);
    }
    if (sql === 'SELECT * FROM exhibitor_accounts WHERE email = ? OR username = ?' || sql === 'SELECT * FROM exhibitor_accounts WHERE username = ? OR email = ?') {
      const isEmailFirst = sql.includes('WHERE email = ?');
      const email = isEmailFirst ? a[0] : a[1];
      const username = isEmailFirst ? a[1] : a[0];
      const [byEmail, byUser] = await Promise.all([
        queryRows('exhibitor_accounts', { index: 'email-index', keyExpr: 'email = :e', values: { ':e': { S: String(email) } } }),
        queryRows('exhibitor_accounts', { index: 'username-index', keyExpr: 'username = :u', values: { ':u': { S: String(username) } } }),
      ]);
      const dedup = new Map();
      for (const r of [...byEmail, ...byUser]) dedup.set(r.id, r);
      return okResult([...dedup.values()]);
    }
    if (sql === 'SELECT * FROM exhibitor_accounts WHERE email = ?') {
      const rows = await queryRows('exhibitor_accounts', {
        index: 'email-index',
        keyExpr: 'email = :e',
        values: { ':e': { S: String(a[0]) } },
        limit: 1,
      });
      return okResult(rows);
    }
    if (sql === 'SELECT * FROM exhibitor_accounts WHERE id = ?') {
      const row = await getRow('exhibitor_accounts', { id: a[0] });
      return okResult(row ? [row] : []);
    }
    if (sql === 'SELECT x.*, a.email, a.username, a.password_hash, a.email_verified_at FROM exhibitors x JOIN exhibitor_accounts a ON a.id = x.account_id WHERE x.id = ? AND x.event_id = ?') {
      const x = await getRow('exhibitors', { id: a[0] });
      if (!x || x.event_id !== a[1]) return okResult([]);
      const acc = await getRow('exhibitor_accounts', { id: x.account_id });
      if (!acc) return okResult([]);
      return okResult([{
        ...x, email: acc.email, username: acc.username, password_hash: acc.password_hash, email_verified_at: acc.email_verified_at,
      }]);
    }
    if (sql.startsWith('UPDATE exhibitors SET status = ?, stall = ?, starts_on = ?, ends_on = ?, revision = revision + 1, updated_at = ?')) {
      const [status, stall, starts, ends, now, id, eventId, revision] = a;
      if (status === 'approved' && stall) {
        const others = await queryRows('exhibitors', {
          index: 'event_id-created_at-index',
          keyExpr: 'event_id = :e',
          values: { ':e': { S: eventId } },
        });
        const reqEnd = ends || '9999-12-31';
        const reqStart = starts || '0000-01-01';
        const conflict = others.some((o) =>
          o.id !== id &&
          o.status === 'approved' &&
          String(o.stall || '').toLowerCase() === stall.toLowerCase() &&
          (o.starts_on || '0000-01-01') <= reqEnd &&
          (o.ends_on || '9999-12-31') >= reqStart
        );
        if (conflict) return okResult([], 0);
      }
      try {
        await call('UpdateItem', {
          TableName: tbl('exhibitors'),
          Key: { id: { S: String(id) } },
          UpdateExpression: 'SET #s = :s, stall = :st, starts_on = :so, ends_on = :eo, revision = revision + :one, updated_at = :u',
          ConditionExpression: 'event_id = :e AND revision = :rev',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: {
            ':s': { S: status },
            ':st': { S: stall },
            ':so': { S: starts },
            ':eo': { S: ends },
            ':one': { N: '1' },
            ':u': { S: now },
            ':e': { S: eventId },
            ':rev': { N: String(revision) },
          },
        });
        return okResult([], 1);
      } catch (err) {
        if (err.ddbType === 'ConditionalCheckFailedException') return okResult([], 0);
        throw err;
      }
    }
    if (sql.includes('FROM exhibitors x JOIN events e ON e.id = x.event_id JOIN exhibitor_accounts a ON a.id = x.account_id WHERE x.id = ? AND x.account_id = ?')) {
      const x = await getRow('exhibitors', { id: a[0] });
      if (!x || x.account_id !== a[1]) return okResult([]);
      const [e, acc] = await Promise.all([
        getRow('events', { id: x.event_id }),
        getRow('exhibitor_accounts', { id: x.account_id }),
      ]);
      if (!e || !acc) return okResult([]);
      return okResult([{
        ...x,
        email: acc.email, username: acc.username, email_verified_at: acc.email_verified_at, password_hash: acc.password_hash,
        event_name: e.name, slug: e.slug, event_status: e.status, event_start: e.starts_on, event_end: e.ends_on, event_settings: e.settings,
      }]);
    }
    if (sql.includes('FROM exhibitors x JOIN events e ON e.id = x.event_id JOIN exhibitor_accounts a ON a.id = x.account_id WHERE x.account_id = ? ORDER BY x.created_at DESC')) {
      const [xs, acc] = await Promise.all([
        queryRows('exhibitors', {
          index: 'account_id-created_at-index',
          keyExpr: 'account_id = :a',
          values: { ':a': { S: String(a[0]) } },
          forward: false,
        }),
        getRow('exhibitor_accounts', { id: a[0] }),
      ]);
      if (!xs.length || !acc) return okResult([]);
      const events = await batchGetRows('events', xs.map((x) => ({ id: x.event_id })));
      const evMap = new Map(events.map((e) => [e.id, e]));
      const out = [];
      for (const x of xs) {
        const e = evMap.get(x.event_id);
        if (!e) continue;
        out.push({
          ...x,
          email: acc.email, username: acc.username, email_verified_at: acc.email_verified_at, password_hash: acc.password_hash,
          event_name: e.name, slug: e.slug, event_status: e.status, event_start: e.starts_on, event_end: e.ends_on, event_settings: e.settings,
        });
      }
      return okResult(out);
    }
    if (sql.startsWith('INSERT INTO exhibitor_visits (id, event_id, exhibitor_id, visitor_id, visit_day, consent_at, share_contacts, created_at) SELECT')) {
      const [id, day, now, shareReq, , exhibitorId, accountId, visitorId] = a;
      const x = await getRow('exhibitors', { id: exhibitorId });
      if (!x || x.account_id !== accountId || x.status !== 'approved' || !x.stall) return okResult([], 0);
      const [e, r] = await Promise.all([
        getRow('events', { id: x.event_id }),
        getRow('registrations', { id: visitorId }),
      ]);
      if (!e || !r || r.event_id !== e.id || r.status !== 'active') return okResult([], 0);
      const settings = JSON.parse(e.settings);
      if (settings.exhibitorsEnabled !== true || ['inactive', 'archived'].includes(e.status)) return okResult([], 0);
      const start = x.starts_on || e.starts_on || '';
      const end = x.ends_on || e.ends_on || '';
      if ((start && start > day) || (end && end < day)) return okResult([], 0);
      const attDay = settings.attendanceMode === 'daily' ? day : '*';
      const att = await getRow('attendance', { event_id: e.id, visitor_attendance_key: `${r.id}#${attDay}` });
      if (!att) return okResult([], 0);
      const shareContacts = settings.exhibitorShareContacts === true && shareReq === 1 ? 1 : 0;
      const visit = {
        id, event_id: e.id, exhibitor_id: x.id, visitor_id: r.id,
        visit_day: day, consent_at: now, share_contacts: shareContacts, created_at: now,
      };
      try {
        await transact([
          lockPut(`lock#ex_visit#${x.id}#${r.id}#${day}`, id),
          {
            Put: {
              TableName: tbl('exhibitor_visits'),
              Item: rowToDdbItem(visit, specOf('exhibitor_visits')),
              ConditionExpression: 'attribute_not_exists(id)',
            },
          },
        ]);
        return okResult([], 1);
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') return okResult([], 0);
        throw err;
      }
    }
    if (sql === 'SELECT 1 FROM exhibitor_visits WHERE exhibitor_id = ? AND visitor_id = ? AND visit_day = ?') {
      const lock = await getRow('app_flags', { key: `lock#ex_visit#${a[0]}#${a[1]}#${a[2]}` });
      if (lock) return okResult([{ 1: 1 }]);
      const visits = await queryRows('exhibitor_visits', {
        index: 'exhibitor_id-created_at-index',
        keyExpr: 'exhibitor_id = :x',
        values: { ':x': { S: a[0] } },
      });
      return okResult(visits.some((v) => v.visitor_id === a[1] && v.visit_day === a[2]) ? [{ 1: 1 }] : []);
    }
    if (sql === 'DELETE FROM exhibitor_sessions WHERE expires_at <= ?') {
      const rows = (await scanRows('exhibitor_sessions')).filter((s) => s.expires_at <= a[0]);
      await batchDeleteRows('exhibitor_sessions', rows);
      return okResult([], rows.length);
    }
    if (sql === 'INSERT INTO exhibitor_sessions (token_hash, account_id, expires_at, created_at) VALUES (?, ?, ?, ?)') {
      await putRow('exhibitor_sessions', { token_hash: a[0], account_id: a[1], expires_at: a[2], created_at: a[3] });
      return okResult([], 1);
    }
    if (sql === 'DELETE FROM exhibitor_sessions WHERE token_hash = ?') {
      await deleteRow('exhibitor_sessions', { token_hash: a[0] });
      return okResult([], 1);
    }
    if (sql === 'SELECT * FROM exhibitor_setup_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?') {
      const row = await getRow('exhibitor_setup_tokens', { token_hash: a[0] });
      return okResult(row && !row.used_at && row.expires_at > a[1] ? [row] : []);
    }

    // --- Backup scans & test helper queries ---
    if (sql === 'SELECT * FROM registrations ORDER BY created_at ASC') {
      const rows = await scanRows('registrations');
      rows.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
      return okResult(rows);
    }
    if (sql === 'SELECT * FROM attendance ORDER BY checked_at ASC') {
      const rows = await scanRows('attendance');
      rows.sort((x, y) => String(x.checked_at).localeCompare(String(y.checked_at)));
      return okResult(rows);
    }
    if (sql === 'SELECT * FROM scan_logs ORDER BY scanned_at ASC') {
      const rows = await scanRows('scan_logs');
      rows.sort((x, y) => String(x.scanned_at).localeCompare(String(y.scanned_at)));
      return okResult(rows);
    }
    if (sql === 'SELECT * FROM audit_logs ORDER BY created_at ASC') {
      const rows = await scanRows('audit_logs');
      rows.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
      return okResult(rows);
    }
    if (sql === 'SELECT * FROM eventflow_staff ORDER BY created_at ASC') {
      const rows = await scanRows('eventflow_staff');
      rows.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
      return okResult(rows);
    }
    if (sql === 'SELECT * FROM notification_logs ORDER BY created_at ASC') {
      const rows = await scanRows('notification_logs');
      rows.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
      return okResult(rows);
    }
    if (sql === 'SELECT * FROM prebuilt_qrs ORDER BY event_id, number') {
      const rows = await scanRows('prebuilt_qrs');
      rows.sort((x, y) => String(x.event_id).localeCompare(String(y.event_id)) || x.number - y.number);
      return okResult(rows);
    }
    if (sql === 'SELECT * FROM qr_print_jobs ORDER BY created_at ASC') {
      const rows = await scanRows('qr_print_jobs');
      rows.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
      return okResult(rows);
    }
    if (
      sql === 'SELECT * FROM qr_print_items' ||
      sql === 'SELECT * FROM qr_print_templates' ||
      sql === 'SELECT * FROM exhibitor_accounts' ||
      sql === 'SELECT * FROM exhibitors' ||
      sql === 'SELECT * FROM exhibitor_visits' ||
      sql === 'SELECT * FROM exhibitor_emails'
    ) {
      const tName = sql.replace('SELECT * FROM ', '');
      return okResult(await scanRows(tName));
    }

    // --- Test helper queries (used directly in tests/prebuilt-qrs.test.mjs & tests/exhibitors.test.mjs) ---
    if (sql === 'SELECT COUNT(*) n, COUNT(DISTINCT token) distinct_tokens, MAX(number) last FROM prebuilt_qrs') {
      const rows = await scanRows('prebuilt_qrs');
      let last = 0;
      const tokens = new Set();
      for (const r of rows) { tokens.add(r.token); if (r.number > last) last = r.number; }
      return okResult([{ n: rows.length, distinct_tokens: tokens.size, last }]);
    }
    if (sql === 'SELECT COUNT(*) n FROM prebuilt_qrs') {
      return okResult([{ n: (await scanRows('prebuilt_qrs')).length }]);
    }
    if (sql === "SELECT COUNT(*) n FROM prebuilt_qrs WHERE status = 'assigned'") {
      return okResult([{ n: (await scanRows('prebuilt_qrs')).filter((r) => r.status === 'assigned').length }]);
    }
    if (sql === 'SELECT token FROM prebuilt_qrs WHERE number = 501') {
      const hit = (await scanRows('prebuilt_qrs')).find((r) => r.number === 501);
      return okResult(hit ? [{ token: hit.token }] : []);
    }
    if (sql === 'SELECT COUNT(*) n FROM qr_print_jobs') {
      return okResult([{ n: (await scanRows('qr_print_jobs')).length }]);
    }
    if (sql === 'SELECT COUNT(*) n FROM qr_print_templates') {
      return okResult([{ n: (await scanRows('qr_print_templates')).length }]);
    }
    if (sql === 'SELECT revision FROM exhibitors WHERE id = ?') {
      const row = await getRow('exhibitors', { id: a[0] });
      return okResult(row ? [{ revision: row.revision }] : []);
    }
    if (sql === 'SELECT 1 FROM exhibitors WHERE id = ?') {
      const row = await getRow('exhibitors', { id: a[0] });
      return okResult(row ? [{ 1: 1 }] : []);
    }
    if (sql === 'SELECT token_hash FROM exhibitor_setup_tokens') {
      const rows = await scanRows('exhibitor_setup_tokens');
      return okResult(rows.map((r) => ({ token_hash: r.token_hash })));
    }
    if (sql === "UPDATE exhibitor_setup_tokens SET expires_at = '2000-01-01T00:00:00.000Z'") {
      const rows = await scanRows('exhibitor_setup_tokens');
      await batchPutRows('exhibitor_setup_tokens', rows.map((r) => ({ ...r, expires_at: '2000-01-01T00:00:00.000Z' })));
      return okResult([], rows.length);
    }

    throw new Error(`Unsupported DynamoDB SQL statement: ${sql}`);
  }

  // ==================== REGISTRATION INSERT HELPER ====================
  async function executeRegistrationInsert(a, auditArgs) {
    const [
      id, eventId, token, name, mobile, whatsapp, email, category,
      phoneClaim, emailClaim, formValues, consentAt, createdAt, updatedAt,
      , expectedRev, , checkMobile, , checkEmail,
    ] = a;

    const ev = await getRow('events', { id: eventId });
    if (!ev || ev.revision !== expectedRev) return okResult([], 0);

    // Check duplicate mobile/email via O(1) sparse GSIs (covers records without claims too)
    if (checkMobile) {
      const dupM = await queryRows('registrations', {
        index: 'event_id-mobile-index',
        keyExpr: 'event_id = :e AND mobile = :m',
        values: { ':e': { S: eventId }, ':m': { S: checkMobile } },
        limit: 1,
      });
      if (dupM.length) return okResult([], 0);
    }
    if (checkEmail) {
      const dupE = await queryRows('registrations', {
        index: 'event_id-email-index',
        keyExpr: 'event_id = :e AND email = :em',
        values: { ':e': { S: eventId }, ':em': { S: checkEmail } },
        limit: 1,
      });
      if (dupE.length) return okResult([], 0);
    }

    const reg = {
      id, event_id: eventId, token, name, mobile, whatsapp, email, category,
      phone_claim: phoneClaim, email_claim: emailClaim, form_values: formValues,
      consent_at: consentAt, status: 'active', revision: 1, created_at: createdAt, updated_at: updatedAt,
    };
    const txItems = [
      {
        ConditionCheck: {
          TableName: tbl('events'),
          Key: { id: { S: eventId } },
          ConditionExpression: 'revision = :rev',
          ExpressionAttributeValues: { ':rev': { N: String(expectedRev) } },
        },
      },
      {
        Put: {
          TableName: tbl('registrations'),
          Item: rowToDdbItem(reg, specOf('registrations')),
          ConditionExpression: 'attribute_not_exists(id)',
        },
      },
    ];
    let phoneLockIdx = -1;
    let emailLockIdx = -1;
    if (phoneClaim) {
      phoneLockIdx = txItems.length;
      txItems.push(lockPut(`lock#reg_phone#${eventId}#${phoneClaim}`, id));
    }
    if (emailClaim) {
      emailLockIdx = txItems.length;
      txItems.push(lockPut(`lock#reg_email#${eventId}#${emailClaim}`, id));
    }
    if (auditArgs) {
      txItems.push({
        Put: {
          TableName: tbl('audit_logs'),
          Item: rowToDdbItem({
            id: auditArgs[0], event_id: eventId, visitor_id: id,
            actor_id: auditArgs[1], action: auditArgs[2], created_at: auditArgs[3],
          }, specOf('audit_logs')),
        },
      });
    }
    try {
      await transact(txItems);
      return okResult([], 1);
    } catch (err) {
      if (err.ddbType === 'TransactionCanceledException') {
        const reasons = err.cancellationReasons || [];
        if (reasons[0]?.Code === 'ConditionalCheckFailed') return okResult([], 0);
        if (
          (phoneLockIdx >= 0 && reasons[phoneLockIdx]?.Code === 'ConditionalCheckFailed') ||
          (emailLockIdx >= 0 && reasons[emailLockIdx]?.Code === 'ConditionalCheckFailed')
        ) {
          throw new Error('UNIQUE constraint failed: registrations');
        }
        return okResult([], 0);
      }
      throw err;
    }
  }

  // ==================== BATCH EXECUTOR ====================
  async function execBatch(statements) {
    if (!statements.length) return [];
    const sqls = statements.map((s) => normSql(s.query));
    const args = statements.map((s) => s.inputs);

    // 1. seedFirstEvent batch
    if (sqls.length === 2 && sqls[0].startsWith('INSERT OR IGNORE INTO events') && sqls[1] === 'INSERT OR IGNORE INTO app_flags (key) VALUES (?)') {
      const [id, slug, name, status, startsOn, endsOn, settings, createdAt, updatedAt, flagKey] = args[0];
      const existingFlag = await getRow('app_flags', { key: flagKey });
      if (existingFlag) return [okResult([], 0), okResult([], 0)];
      const ev = {
        id, slug, name, status, starts_on: startsOn, ends_on: endsOn,
        settings, revision: 1, created_at: createdAt, updated_at: updatedAt,
      };
      try {
        await transact([
          lockPut(`lock#event_slug#${slug}`, id),
          {
            Put: {
              TableName: tbl('events'),
              Item: rowToDdbItem(ev, specOf('events')),
              ConditionExpression: 'attribute_not_exists(id)',
            },
          },
          {
            Put: {
              TableName: tbl('app_flags'),
              Item: { key: { S: flagKey } },
              ConditionExpression: 'attribute_not_exists(#k)',
              ExpressionAttributeNames: { '#k': 'key' },
            },
          },
        ]);
        return [okResult([], 1), okResult([], 1)];
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') {
          await execSingle(sqls[1], args[1]);
          return [okResult([], 0), okResult([], 0)];
        }
        throw err;
      }
    }

    // 2. createEvent batch
    if (sqls.length === 2 && sqls[0].startsWith('INSERT INTO events (id, slug, name,') && sqls[1].startsWith('INSERT INTO audit_logs')) {
      const [id, slug, name, status, startsOn, endsOn, settings, createdAt, updatedAt] = args[0];
      const ev = {
        id, slug, name, status, starts_on: startsOn, ends_on: endsOn,
        settings, revision: 1, created_at: createdAt, updated_at: updatedAt,
      };
      const audit = {
        id: args[1][0], event_id: args[1][1], visitor_id: args[1][2],
        actor_id: args[1][3], action: args[1][4], created_at: args[1][5],
      };
      try {
        await transact([
          lockPut(`lock#event_slug#${slug}`, id),
          {
            Put: {
              TableName: tbl('events'),
              Item: rowToDdbItem(ev, specOf('events')),
              ConditionExpression: 'attribute_not_exists(id)',
            },
          },
          { Put: { TableName: tbl('audit_logs'), Item: rowToDdbItem(audit, specOf('audit_logs')) } },
        ]);
        return [okResult([], 1), okResult([], 1)];
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') {
          throw new Error('UNIQUE constraint failed: events.slug');
        }
        throw err;
      }
    }

    // 3. editEvent batch
    if (sqls.length === 2 && sqls[0].startsWith('UPDATE events SET slug = ?, name = ?,')) {
      const [slug, name, status, startsOn, endsOn, settings, updatedAt, id, revision, modeChanged] = args[0];
      const before = await getRow('events', { id });
      if (!before || before.revision !== revision) return [okResult([], 0), okResult([], 0)];
      if (modeChanged === 1) {
        const att = await queryRows('attendance', { keyExpr: 'event_id = :e', values: { ':e': { S: id } }, limit: 1 });
        if (att.length) return [okResult([], 0), okResult([], 0)];
      }
      const slugChanged = before.slug !== slug;
      const txItems = [
        {
          Update: {
            TableName: tbl('events'),
            Key: { id: { S: id } },
            UpdateExpression: 'SET slug = :sl, #n = :n, #s = :s, starts_on = :so, ends_on = :eo, settings = :st, revision = revision + :one, updated_at = :u',
            ConditionExpression: 'revision = :rev',
            ExpressionAttributeNames: { '#n': 'name', '#s': 'status' },
            ExpressionAttributeValues: {
              ':sl': { S: slug }, ':n': { S: name }, ':s': { S: status },
              ':so': toDdbAttr(startsOn), ':eo': toDdbAttr(endsOn), ':st': { S: settings },
              ':one': { N: '1' }, ':u': { S: updatedAt }, ':rev': { N: String(revision) },
            },
          },
        },
        {
          Put: {
            TableName: tbl('audit_logs'),
            Item: rowToDdbItem({
              id: args[1][0], event_id: id, visitor_id: null,
              actor_id: args[1][1], action: args[1][2], created_at: args[1][3],
            }, specOf('audit_logs')),
          },
        },
      ];
      let slugLockIdx = -1;
      if (slugChanged) {
        slugLockIdx = txItems.length;
        txItems.push(lockPut(`lock#event_slug#${slug}`, id));
        txItems.push(lockDelete(`lock#event_slug#${before.slug}`));
      }
      try {
        await transact(txItems);
        return [okResult([], 1), okResult([], 1)];
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') {
          if (slugLockIdx >= 0 && err.cancellationReasons?.[slugLockIdx]?.Code === 'ConditionalCheckFailed') {
            throw new Error('UNIQUE constraint failed: events.slug');
          }
          return [okResult([], 0), okResult([], 0)];
        }
        throw err;
      }
    }

    // 4. register visitor with actor audit batch
    if (sqls.length === 2 && sqls[0].startsWith('INSERT INTO registrations (id, event_id, token,') && sqls[1].startsWith('INSERT INTO audit_logs')) {
      const res = await executeRegistrationInsert(args[0], args[1]);
      return [res, okResult([], res.meta.changes)];
    }

    // 5. changeVisitor batch
    if (sqls.length === 2 && sqls[0].startsWith('UPDATE registrations SET status = ?, name = ?,')) {
      const [
        status, name, mobile, whatsapp, email, category, formValues,
        phoneClaim, emailClaim, now, eventId, id, revision, , , checkMobile, , checkEmail,
      ] = args[0];
      const before = await getRow('registrations', { id });
      if (!before || before.event_id !== eventId || before.revision !== revision) return [okResult([], 0), okResult([], 0)];

      if (checkMobile) {
        const dupM = await queryRows('registrations', {
          index: 'event_id-mobile-index',
          keyExpr: 'event_id = :e AND mobile = :m',
          values: { ':e': { S: eventId }, ':m': { S: checkMobile } },
        });
        if (dupM.some((r) => r.id !== id)) return [okResult([], 0), okResult([], 0)];
      }
      if (checkEmail) {
        const dupE = await queryRows('registrations', {
          index: 'event_id-email-index',
          keyExpr: 'event_id = :e AND email = :em',
          values: { ':e': { S: eventId }, ':em': { S: checkEmail } },
        });
        if (dupE.some((r) => r.id !== id)) return [okResult([], 0), okResult([], 0)];
      }

      const nextRow = {
        ...before,
        status, name, mobile, whatsapp, email, category,
        form_values: formValues, phone_claim: phoneClaim, email_claim: emailClaim,
        updated_at: now, revision: before.revision + 1,
      };
      const txItems = [
        {
          Put: {
            TableName: tbl('registrations'),
            Item: rowToDdbItem(nextRow, specOf('registrations')),
            ConditionExpression: 'event_id = :e AND revision = :rev',
            ExpressionAttributeValues: { ':e': { S: eventId }, ':rev': { N: String(revision) } },
          },
        },
        {
          Put: {
            TableName: tbl('audit_logs'),
            Item: rowToDdbItem({
              id: args[1][0], event_id: eventId, visitor_id: id,
              actor_id: args[1][1], action: args[1][2], created_at: args[1][3],
            }, specOf('audit_logs')),
          },
        },
      ];
      const lockIndices = [];
      if (before.phone_claim !== phoneClaim) {
        if (before.phone_claim) txItems.push(lockDelete(`lock#reg_phone#${eventId}#${before.phone_claim}`));
        if (phoneClaim) { lockIndices.push(txItems.length); txItems.push(lockPut(`lock#reg_phone#${eventId}#${phoneClaim}`, id)); }
      }
      if (before.email_claim !== emailClaim) {
        if (before.email_claim) txItems.push(lockDelete(`lock#reg_email#${eventId}#${before.email_claim}`));
        if (emailClaim) { lockIndices.push(txItems.length); txItems.push(lockPut(`lock#reg_email#${eventId}#${emailClaim}`, id)); }
      }
      try {
        await transact(txItems);
        return [okResult([], 1), okResult([], 1)];
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') {
          if (lockIndices.some((i) => err.cancellationReasons?.[i]?.Code === 'ConditionalCheckFailed')) {
            throw new Error('UNIQUE constraint failed: registrations');
          }
          return [okResult([], 0), okResult([], 0)];
        }
        throw err;
      }
    }

    // 6. deleteEventRecord batch (with full CASCADE parity for qr_print_jobs, qr_print_items, qr_print_templates, exhibitors, exhibitor_visits, locks)
    if (sqls.some((s) => s === 'DELETE FROM events WHERE id = ?')) {
      const eventId = args[sqls.indexOf('DELETE FROM events WHERE id = ?')][0];
      const ev = await getRow('events', { id: eventId });

      const [qrs, notifs, atts, scans, audits, regs, printJobs, printTemplates, exhibitors, exVisits] = await Promise.all([
        queryRows('prebuilt_qrs', { index: 'event_id-number-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('notification_logs', { index: 'event_id-visitor_id-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('attendance', { keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('scan_logs', { index: 'event_id-scanned_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('audit_logs', { index: 'event_id-created_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('registrations', { index: 'event_id-created_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('qr_print_jobs', { index: 'event_id-created_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('qr_print_templates', { keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('exhibitors', { index: 'event_id-created_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('exhibitor_visits', { index: 'event_id-created_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
      ]);

      const printItems = [];
      for (const job of printJobs) {
        const items = await queryRows('qr_print_items', { keyExpr: 'job_id = :j', values: { ':j': { S: job.id } } });
        printItems.push(...items);
      }

      const locksToDelete = [{ key: `counter#qr#${eventId}` }];
      if (ev?.slug) locksToDelete.push({ key: `lock#event_slug#${ev.slug}` });
      for (const r of regs) {
        if (r.phone_claim) locksToDelete.push({ key: `lock#reg_phone#${eventId}#${r.phone_claim}` });
        if (r.email_claim) locksToDelete.push({ key: `lock#reg_email#${eventId}#${r.email_claim}` });
      }
      const qrBatches = new Set();
      for (const q of qrs) {
        qrBatches.add(q.batch_id);
        if (q.visitor_id) locksToDelete.push({ key: `lock#qr_visitor#${eventId}#${q.visitor_id}` });
      }
      for (const b of qrBatches) locksToDelete.push({ key: `lock#qr_batch#${eventId}#${b}` });
      for (const x of exhibitors) locksToDelete.push({ key: `lock#ex_app#${eventId}#${x.account_id}` });
      for (const v of exVisits) locksToDelete.push({ key: `lock#ex_visit#${v.exhibitor_id}#${v.visitor_id}#${v.visit_day}` });

      // Apply any staff updates included in the batch
      const staffStmts = statements.filter((s) => normSql(s.query) === 'UPDATE eventflow_staff SET events = ? WHERE id = ?');
      await Promise.all([
        batchDeleteRows('prebuilt_qrs', qrs),
        batchDeleteRows('notification_logs', notifs),
        batchDeleteRows('attendance', atts),
        batchDeleteRows('scan_logs', scans),
        batchDeleteRows('audit_logs', audits),
        batchDeleteRows('registrations', regs),
        batchDeleteRows('qr_print_items', printItems),
        batchDeleteRows('qr_print_jobs', printJobs),
        batchDeleteRows('qr_print_templates', printTemplates),
        batchDeleteRows('exhibitors', exhibitors),
        batchDeleteRows('exhibitor_visits', exVisits),
        batchDeleteRows('app_flags', locksToDelete),
        ...staffStmts.map((s) => execSingle(s.query, s.inputs)),
        deleteRow('events', { id: eventId }),
      ]);
      return statements.map(() => okResult([], 1));
    }

    // 7. deleteVisitorRecord batch
    if (sqls.some((s) => s === 'DELETE FROM registrations WHERE event_id = ? AND id = ?')) {
      const delIdx = sqls.indexOf('DELETE FROM registrations WHERE event_id = ? AND id = ?');
      const [eventId, visitorId] = args[delIdx];
      const auditArgs = args[sqls.length - 1];
      const reg = await getRow('registrations', { id: visitorId });

      const [assignedQrs, notifs, atts, scans, audits, exVisits] = await Promise.all([
        queryRows('prebuilt_qrs', { index: 'event_id-visitor_id-index', keyExpr: 'event_id = :e AND visitor_id = :v', values: { ':e': { S: eventId }, ':v': { S: visitorId } } }),
        queryRows('notification_logs', { index: 'event_id-visitor_id-index', keyExpr: 'event_id = :e AND visitor_id = :v', values: { ':e': { S: eventId }, ':v': { S: visitorId } } }),
        queryRows('attendance', { keyExpr: 'event_id = :e AND begins_with(visitor_attendance_key, :p)', values: { ':e': { S: eventId }, ':p': { S: `${visitorId}#` } } }),
        queryRows('scan_logs', { index: 'event_id-scanned_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('audit_logs', { index: 'event_id-created_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('exhibitor_visits', { index: 'event_id-created_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
      ]);

      const visitorScans = scans.filter((s) => s.visitor_id === visitorId);
      const visitorAudits = audits.filter((s) => s.visitor_id === visitorId);
      const visitorExVisits = exVisits.filter((v) => v.visitor_id === visitorId);

      // Void assigned QR tags (removes sparse visitor_id)
      const voidedQrs = assignedQrs.map((q) => ({ ...q, visitor_id: null, status: 'void' }));
      const locksToDelete = [{ key: `lock#qr_visitor#${eventId}#${visitorId}` }];
      if (reg?.phone_claim) locksToDelete.push({ key: `lock#reg_phone#${eventId}#${reg.phone_claim}` });
      if (reg?.email_claim) locksToDelete.push({ key: `lock#reg_email#${eventId}#${reg.email_claim}` });
      for (const v of visitorExVisits) locksToDelete.push({ key: `lock#ex_visit#${v.exhibitor_id}#${v.visitor_id}#${v.visit_day}` });

      await Promise.all([
        batchPutRows('prebuilt_qrs', voidedQrs),
        batchDeleteRows('notification_logs', notifs),
        batchDeleteRows('attendance', atts),
        batchDeleteRows('scan_logs', visitorScans),
        batchDeleteRows('audit_logs', visitorAudits),
        batchDeleteRows('exhibitor_visits', visitorExVisits),
        batchDeleteRows('app_flags', locksToDelete),
        deleteRow('registrations', { id: visitorId }),
        putRow('audit_logs', {
          id: auditArgs[0], event_id: auditArgs[1], visitor_id: null,
          actor_id: auditArgs[2], action: 'visitor_deleted', created_at: auditArgs[3],
        }),
      ]);
      return statements.map(() => okResult([], 1));
    }

    // 8. checkIn atomic batch (3 statements without tag assignment, 4 statements with tag assignment)
    if (sqls.some((s) => s.startsWith('INSERT INTO attendance (event_id, visitor_id, attendance_day,'))) {
      const hasAssign = sqls[0].startsWith("UPDATE prebuilt_qrs SET visitor_id = ?, status = 'assigned'");
      const attIdx = hasAssign ? 1 : 0;
      const logIdx = attIdx + 1;
      const [day, eventDay, attemptId, now, capturedAt, actorId, desk, visitorId, eventId, expectedTag] = args[attIdx];

      const [ev, reg] = await Promise.all([
        getRow('events', { id: eventId }),
        getRow('registrations', { id: visitorId }),
      ]);
      const emptyReturn = () => {
        const out = [];
        if (hasAssign) out.push(okResult([], 0));
        out.push(okResult([], 0), okResult([]), okResult([]));
        return out;
      };
      if (!ev || !reg || reg.event_id !== eventId) return emptyReturn();
      const settings = JSON.parse(ev.settings);
      const prebuiltOn = settings.prebuiltQrEnabled === true;
      const attendanceDay = settings.attendanceMode === 'daily' ? day : '*';
      const activeOk = reg.status === 'active' && !['inactive', 'archived'].includes(ev.status);

      // Verify tag condition if not assigning a new tag
      if (!hasAssign) {
        if (prebuiltOn || expectedTag !== '') {
          const assigned = await queryRows('prebuilt_qrs', {
            index: 'event_id-visitor_id-index',
            keyExpr: 'event_id = :e AND visitor_id = :v',
            values: { ':e': { S: eventId }, ':v': { S: visitorId } },
          });
          if (!assigned.some((q) => q.status === 'assigned' && q.token === expectedTag)) {
            return emptyReturn();
          }
        }
      } else {
        if (!activeOk || !prebuiltOn) return emptyReturn();
      }

      if (!activeOk) {
        // Cancelled visitor/event (when no tag assignment needed)
        await putRow('scan_logs', {
          id: attemptId, event_id: eventId, visitor_id: visitorId, event_day: eventDay,
          outcome: 'cancelled', scanned_at: now, captured_at: capturedAt, actor_id: actorId, desk,
        });
        const out = [];
        if (hasAssign) out.push(okResult([], 0));
        out.push(okResult([], 0), okResult([{ outcome: 'cancelled' }], 1), okResult([{ ...reg, checked_at: null }]));
        return out;
      }

      const attKey = `${visitorId}#${attendanceDay}`;
      const attRow = {
        event_id: eventId, visitor_id: visitorId, attendance_day: attendanceDay,
        event_day: eventDay, attempt_id: attemptId, checked_at: now,
        captured_at: capturedAt, actor_id: actorId, desk,
      };
      const verifiedLog = {
        id: attemptId, event_id: eventId, visitor_id: visitorId, event_day: eventDay,
        outcome: 'verified', scanned_at: now, captured_at: capturedAt, actor_id: actorId, desk,
      };

      const txItems = [];
      let assignIdx = -1;
      let qrLockIdx = -1;
      if (hasAssign) {
        const [, , , requestedTag] = args[0];
        assignIdx = txItems.length;
        txItems.push({
          Update: {
            TableName: tbl('prebuilt_qrs'),
            Key: { token: { S: requestedTag } },
            UpdateExpression: 'SET visitor_id = :v, #s = :ass, assigned_at = :at, assigned_by = :by',
            ConditionExpression: 'event_id = :e AND #s = :avail',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: {
              ':v': { S: visitorId },
              ':ass': { S: 'assigned' },
              ':at': { S: now },
              ':by': { S: actorId },
              ':e': { S: eventId },
              ':avail': { S: 'available' },
            },
          },
        });
        qrLockIdx = txItems.length;
        txItems.push(lockPut(`lock#qr_visitor#${eventId}#${visitorId}`, requestedTag));
      }
      const attTxIdx = txItems.length;
      txItems.push({
        Put: {
          TableName: tbl('attendance'),
          Item: rowToDdbItem(attRow, specOf('attendance')),
          ConditionExpression: 'attribute_not_exists(event_id)',
        },
      });
      txItems.push({
        Put: {
          TableName: tbl('scan_logs'),
          Item: rowToDdbItem(verifiedLog, specOf('scan_logs')),
        },
      });

      try {
        await transact(txItems);
        const out = [];
        if (hasAssign) out.push(okResult([], 1));
        out.push(okResult([], 1), okResult([{ outcome: 'verified' }], 1), okResult([{ ...reg, checked_at: now }]));
        return out;
      } catch (err) {
        if (err.ddbType !== 'TransactionCanceledException') throw err;
        const reasons = err.cancellationReasons || [];
        // If tag assignment failed (tag unavailable/void/foreign OR visitor already has a tag)
        if (
          (assignIdx >= 0 && reasons[assignIdx]?.Code === 'ConditionalCheckFailed') ||
          (qrLockIdx >= 0 && reasons[qrLockIdx]?.Code === 'ConditionalCheckFailed')
        ) {
          return emptyReturn();
        }
        // If attendance already existed for this day -> duplicate scan!
        if (reasons[attTxIdx]?.Code === 'ConditionalCheckFailed') {
          if (hasAssign) {
            // Assign tag wasn't needed or visitor already checked in; try assigning tag only if still valid
            const assignTx = txItems.slice(0, 2);
            try { await transact(assignTx); } catch { return emptyReturn(); }
          }
          await putRow('scan_logs', {
            id: attemptId, event_id: eventId, visitor_id: visitorId, event_day: eventDay,
            outcome: 'duplicate', scanned_at: now, captured_at: capturedAt, actor_id: actorId, desk,
          });
          const existingAtt = await getRow('attendance', { event_id: eventId, visitor_attendance_key: attKey });
          const out = [];
          if (hasAssign) out.push(okResult([], 1));
          out.push(
            okResult([], 0),
            okResult([{ outcome: 'duplicate' }], 1),
            okResult([{ ...reg, checked_at: existingAtt?.checked_at || null }]),
          );
          return out;
        }
        throw err;
      }
    }

    // 9. analyzeEvent batch (5 analytics queries)
    if (sqls.length === 5 && sqls[0].startsWith('SELECT COUNT(*) AS registered,')) {
      const [from, to, eventId] = args[0];
      const todayStr = args[4][1];
      const [regs, atts, scans] = await Promise.all([
        queryRows('registrations', { index: 'event_id-created_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('attendance', { keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
        queryRows('scan_logs', { index: 'event_id-scanned_at-index', keyExpr: 'event_id = :e', values: { ':e': { S: eventId } } }),
      ]);

      const activeRegs = regs.filter((r) => r.status === 'active');
      const activeRegIds = new Set(activeRegs.map((r) => r.id));

      const attendedInRange = new Set();
      const dailyAtt = new Map();
      for (const a of atts) {
        if (!activeRegIds.has(a.visitor_id)) continue;
        if (a.event_day >= from && a.event_day <= to) {
          attendedInRange.add(a.visitor_id);
          if (!dailyAtt.has(a.event_day)) dailyAtt.set(a.event_day, new Set());
          dailyAtt.get(a.event_day).add(a.visitor_id);
        }
      }

      let registered = 0;
      let attended = 0;
      let todayCount = 0;
      const dailyReg = new Map();
      const catCounts = new Map();

      for (const r of activeRegs) {
        const d = istDate(r.created_at);
        if (from === '0000-01-01' || d <= to) {
          registered += 1;
          if (attendedInRange.has(r.id)) attended += 1;
        }
        if (d >= from && d <= to) {
          dailyReg.set(d, (dailyReg.get(d) || 0) + 1);
          const label = r.category || 'Uncategorized';
          catCounts.set(label, (catCounts.get(label) || 0) + 1);
        }
        if (d === todayStr) todayCount += 1;
      }

      const allDates = new Set([...dailyReg.keys(), ...dailyAtt.keys()]);
      const daily = [...allDates].sort().map((date) => ({
        date,
        registered: dailyReg.get(date) || 0,
        attended: dailyAtt.get(date)?.size || 0,
      }));
      const categories = [...catCounts.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((x, y) => y.count - x.count || x.label.localeCompare(y.label));
      const dupCount = scans.filter((s) => s.outcome === 'duplicate' && s.event_day >= from && s.event_day <= to).length;

      return [
        okResult([{ registered, attended }]),
        okResult(daily),
        okResult(categories),
        okResult([{ count: dupCount }]),
        okResult([{ count: todayCount }]),
      ];
    }

    // 10. prebuilt-qrs export batch (2 queries)
    if (sqls.length === 2 && sqls[0].startsWith('SELECT token, number, status FROM prebuilt_qrs')) {
      const [eventId, batch, , after, through] = args[0];
      let rows;
      if (!batch) {
        rows = await queryRows('prebuilt_qrs', {
          index: 'event_id-number-index',
          keyExpr: 'event_id = :e AND #n <= :th',
          names: { '#n': 'number' },
          values: { ':e': { S: eventId }, ':th': { N: String(through) } },
        });
      } else {
        rows = (await queryRows('prebuilt_qrs', {
          index: 'event_id-batch_id-index',
          keyExpr: 'event_id = :e AND batch_id = :b',
          values: { ':e': { S: eventId }, ':b': { S: batch } },
        })).filter((r) => r.number <= through).sort((x, y) => x.number - y.number);
      }
      const nonVoid = rows.filter((r) => r.status !== 'void');
      const page = nonVoid.filter((r) => r.number > after).slice(0, 500)
        .map((r) => ({ token: r.token, number: r.number, status: r.status }));
      return [okResult(page), okResult([{ n: nonVoid.length }])];
    }

    // 11. prebuilt-qrs inventory GET batch (3 queries)
    if (sqls.length === 3 && sqls[0] === 'SELECT status, COUNT(*) AS count FROM prebuilt_qrs WHERE event_id = ? GROUP BY status') {
      const [eventId, statusFilter, , query] = args[1];
      const offset = args[2][args[2].length - 1];
      const allQrs = await queryRows('prebuilt_qrs', {
        index: 'event_id-number-index',
        keyExpr: 'event_id = :e',
        values: { ':e': { S: eventId } },
      });

      const statusCounts = new Map();
      for (const q of allQrs) statusCounts.set(q.status, (statusCounts.get(q.status) || 0) + 1);

      let filtered = statusFilter ? allQrs.filter((q) => q.status === statusFilter) : allQrs;
      const visitorNameMap = new Map();
      if (query) {
        const assignedIds = [...new Set(filtered.map((q) => q.visitor_id).filter(Boolean))];
        const regs = await batchGetRows('registrations', assignedIds.map((id) => ({ id })));
        for (const r of regs) visitorNameMap.set(r.id, r.name);
        const qUp = query.toUpperCase();
        const qLow = query.toLowerCase();
        filtered = filtered.filter((q) => {
          const label = `QR-${String(q.number).padStart(5, '0')}`;
          const vName = (visitorNameMap.get(q.visitor_id) || '').toLowerCase();
          return label.includes(qUp) || vName.includes(qLow);
        });
      }

      const page = filtered.slice(offset, offset + 50);
      if (!query) {
        const pageVisIds = [...new Set(page.map((q) => q.visitor_id).filter(Boolean))];
        const regs = await batchGetRows('registrations', pageVisIds.map((id) => ({ id })));
        for (const r of regs) visitorNameMap.set(r.id, r.name);
      }
      const printCounts = await Promise.all(page.map((q) =>
        queryRows('qr_print_items', {
          index: 'token-index',
          keyExpr: '#t = :t',
          names: { '#t': 'token' },
          values: { ':t': { S: q.token } },
          select: 'COUNT',
        })
      ));
      const enriched = page.map((q, i) => ({
        ...q,
        visitor_name: visitorNameMap.get(q.visitor_id) || null,
        print_count: printCounts[i],
      }));
      return [
        okResult([...statusCounts.entries()].map(([status, count]) => ({ status, count }))),
        okResult([{ count: filtered.length }]),
        okResult(enriched),
      ];
    }

    // 12. prebuilt-qrs print batch (2 queries)
    if (sqls.length === 2 && sqls[0].startsWith('INSERT OR IGNORE INTO qr_print_jobs')) {
      const [jobId, eventId, actorId, createdAt] = args[0];
      const tokens = JSON.parse(args[1][1]);
      try {
        await putRow('qr_print_jobs', { id: jobId, event_id: eventId, actor_id: actorId, created_at: createdAt }, {
          ConditionExpression: 'attribute_not_exists(id)',
        });
      } catch (err) {
        if (err.ddbType !== 'ConditionalCheckFailedException') throw err;
      }
      const job = await getRow('qr_print_jobs', { id: jobId });
      if (!job || job.event_id !== eventId || job.actor_id !== actorId) {
        return [okResult([], 0), okResult([], 0)];
      }
      const qrs = (await batchGetRows('prebuilt_qrs', tokens.map((token) => ({ token }))))
        .filter((q) => q.event_id === eventId && q.status !== 'void');
      await batchPutRows('qr_print_items', qrs.map((q) => ({ job_id: jobId, token: q.token })));
      return [okResult([], 1), okResult([], qrs.length)];
    }

    // 13. registerExhibitor batch (2 queries)
    if (sqls.length === 2 && sqls[0].startsWith('INSERT OR IGNORE INTO exhibitor_accounts') && sqls[1].startsWith('INSERT INTO exhibitors')) {
      const [candAccId, accEmail, username, now] = args[0];
      const [exId, bizName, contactName, mobile, formValues, consentAt, status, , , , , eventId, expectedRev] = args[1];

      const ev = await getRow('events', { id: eventId });
      if (!ev || ev.revision !== expectedRev || JSON.parse(ev.settings).exhibitorsEnabled !== true) {
        return [okResult([], 0), okResult([], 0)];
      }

      const [byEmail, byUser] = await Promise.all([
        queryRows('exhibitor_accounts', { index: 'email-index', keyExpr: 'email = :e', values: { ':e': { S: accEmail } } }),
        queryRows('exhibitor_accounts', { index: 'username-index', keyExpr: 'username = :u', values: { ':u': { S: username } } }),
      ]);
      const existing = [...byEmail, ...byUser];
      if (existing.some((a) => a.email !== accEmail || a.username !== username)) {
        return [okResult([], 0), okResult([], 0)];
      }

      const isNew = existing.length === 0;
      const actualAccId = isNew ? candAccId : existing[0].id;
      const exRow = {
        id: exId, event_id: eventId, account_id: actualAccId,
        business_name: bizName, contact_name: contactName, mobile,
        form_values: formValues, consent_at: consentAt, status,
        stall: '', starts_on: '', ends_on: '', revision: 1, created_at: now, updated_at: now,
      };
      const txItems = [
        {
          ConditionCheck: {
            TableName: tbl('events'),
            Key: { id: { S: eventId } },
            ConditionExpression: 'revision = :rev',
            ExpressionAttributeValues: { ':rev': { N: String(expectedRev) } },
          },
        },
      ];
      let appLockIdx = -1;
      if (isNew) {
        txItems.push(
          lockPut(`lock#ex_email#${accEmail}`, actualAccId),
          lockPut(`lock#ex_user#${username}`, actualAccId),
          {
            Put: {
              TableName: tbl('exhibitor_accounts'),
              Item: rowToDdbItem({
                id: actualAccId, email: accEmail, username, password_hash: null,
                email_verified_at: null, created_at: now, updated_at: now,
              }, specOf('exhibitor_accounts')),
              ConditionExpression: 'attribute_not_exists(id)',
            },
          },
        );
      }
      appLockIdx = txItems.length;
      txItems.push(
        lockPut(`lock#ex_app#${eventId}#${actualAccId}`, exId),
        {
          Put: {
            TableName: tbl('exhibitors'),
            Item: rowToDdbItem(exRow, specOf('exhibitors')),
            ConditionExpression: 'attribute_not_exists(id)',
          },
        },
      );
      try {
        await transact(txItems);
        return [okResult([], isNew ? 1 : 0), okResult([], 1)];
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') {
          if (err.cancellationReasons?.[0]?.Code === 'ConditionalCheckFailed') return [okResult([], 0), okResult([], 0)];
          if (err.cancellationReasons?.[appLockIdx]?.Code === 'ConditionalCheckFailed') {
            throw new Error('UNIQUE constraint failed: exhibitors.event_id, exhibitors.account_id');
          }
          throw new Error('UNIQUE constraint failed: exhibitor_accounts');
        }
        throw err;
      }
    }

    // 14. manageExhibitors GET batch (2 queries)
    if (sqls.length === 2 && sqls[0].includes('FROM exhibitors x JOIN exhibitor_accounts a ON a.id = x.account_id WHERE')) {
      const [eventId, statusFilter, , search, , offset] = args[0];
      const xs = await queryRows('exhibitors', {
        index: 'event_id-created_at-index',
        keyExpr: 'event_id = :e',
        values: { ':e': { S: eventId } },
        forward: false,
      });
      const accs = await batchGetRows('exhibitor_accounts', xs.map((x) => ({ id: x.account_id })));
      const accMap = new Map(accs.map((a) => [a.id, a]));
      const q = (search || '').toLowerCase();
      const joined = [];
      for (const x of xs) {
        const acc = accMap.get(x.account_id);
        if (!acc) continue;
        if (statusFilter && x.status !== statusFilter) continue;
        if (q && !`${x.business_name} ${x.contact_name} ${acc.email}`.toLowerCase().includes(q)) continue;
        joined.push({ ...x, email: acc.email, username: acc.username, password_hash: acc.password_hash, email_verified_at: acc.email_verified_at });
      }
      joined.sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)) || String(x.id).localeCompare(String(y.id)));
      const page = joined.slice(offset, offset + 50);
      const emailStatuses = await Promise.all(page.map((p) =>
        queryRows('exhibitor_emails', {
          index: 'account_id-created_at-index',
          keyExpr: 'account_id = :a',
          values: { ':a': { S: p.account_id } },
          forward: false,
          limit: 1,
        })
      ));
      const enriched = page.map((p, i) => ({ ...p, email_status: emailStatuses[i][0]?.status || null }));
      return [okResult(enriched), okResult([{ n: joined.length }])];
    }

    // 15. exhibitor dashboard batch (3 queries)
    if (sqls.length === 3 && sqls[0].startsWith('SELECT COUNT(*) visits, COUNT(DISTINCT visitor_id) visitors,')) {
      const [todayStr, exhibitorId] = args[0];
      const [, search, , from, , to, , limit, offset] = args[1];
      const visits = await queryRows('exhibitor_visits', {
        index: 'exhibitor_id-created_at-index',
        keyExpr: 'exhibitor_id = :x',
        values: { ':x': { S: exhibitorId } },
        forward: false,
      });
      const distinctVisitors = new Set();
      let todayVisits = 0;
      for (const v of visits) {
        distinctVisitors.add(v.visitor_id);
        if (v.visit_day === todayStr) todayVisits += 1;
      }
      const regs = await batchGetRows('registrations', visits.map((v) => ({ id: v.visitor_id })));
      const regMap = new Map(regs.map((r) => [r.id, r]));
      const q = (search || '').toLowerCase();
      const matched = [];
      for (const v of visits) {
        const r = regMap.get(v.visitor_id);
        if (!r) continue;
        if (q && !String(r.name || '').toLowerCase().includes(q)) continue;
        if (from && v.visit_day < from) continue;
        if (to && v.visit_day > to) continue;
        matched.push({
          id: v.id, created_at: v.created_at, visit_day: v.visit_day, share_contacts: v.share_contacts,
          name: r.name, category: r.category, email: r.email, mobile: r.mobile,
        });
      }
      matched.sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)) || String(x.id).localeCompare(String(y.id)));
      return [
        okResult([{ visits: visits.length, visitors: distinctVisitors.size, today: todayVisits }]),
        okResult(matched.slice(offset, offset + limit)),
        okResult([{ n: matched.length }]),
      ];
    }

    // 16. exhibitor setup batch (4 statements — atomic token claim)
    if (sqls.length === 4 && sqls[0].startsWith('UPDATE exhibitor_setup_tokens SET used_at = ?, claim_id = ?')) {
      const [now, claim, tokenHash] = args[0];
      const [passHash, , , accountId] = args[1];
      const acc = await getRow('exhibitor_accounts', { id: accountId });
      if (!acc) return [okResult([], 0), okResult([], 0), okResult([], 0), okResult([], 0)];
      const verifiedAt = acc.email_verified_at || now;
      try {
        await transact([
          {
            Update: {
              TableName: tbl('exhibitor_setup_tokens'),
              Key: { token_hash: { S: tokenHash } },
              UpdateExpression: 'SET used_at = :now, claim_id = :claim',
              ConditionExpression: '(attribute_not_exists(used_at) OR used_at = :null) AND expires_at > :now',
              ExpressionAttributeValues: { ':now': { S: now }, ':claim': { S: claim }, ':null': { NULL: true } },
            },
          },
          {
            Update: {
              TableName: tbl('exhibitor_accounts'),
              Key: { id: { S: accountId } },
              UpdateExpression: 'SET password_hash = :ph, email_verified_at = :v, updated_at = :now',
              ExpressionAttributeValues: { ':ph': { S: passHash }, ':v': { S: verifiedAt }, ':now': { S: now } },
            },
          },
        ]);
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') {
          return [okResult([], 0), okResult([], 0), okResult([], 0), okResult([], 0)];
        }
        throw err;
      }
      // Clean up active exhibitor sessions and invalidate any other unused setup tokens
      const [sessions, otherTokens] = await Promise.all([
        queryRows('exhibitor_sessions', { index: 'account_id-index', keyExpr: 'account_id = :a', values: { ':a': { S: accountId } } }),
        queryRows('exhibitor_setup_tokens', { index: 'account_id-created_at-index', keyExpr: 'account_id = :a', values: { ':a': { S: accountId } } }),
      ]);
      const unusedOthers = otherTokens.filter((t) => !t.used_at && t.token_hash !== tokenHash);
      await Promise.all([
        batchDeleteRows('exhibitor_sessions', sessions),
        batchPutRows('exhibitor_setup_tokens', unusedOthers.map((t) => ({ ...t, used_at: now }))),
      ]);
      return [okResult([], 1), okResult([], 1), okResult([], sessions.length), okResult([], unusedOthers.length)];
    }

    // 17. exhibitor password change batch (2 statements)
    if (sqls.length === 2 && sqls[0] === 'UPDATE exhibitor_accounts SET password_hash = ?, updated_at = ? WHERE id = ? AND password_hash = ?') {
      const [newHash, now, accountId, oldHash] = args[0];
      const [, currentTokenHash] = args[1];
      try {
        await call('UpdateItem', {
          TableName: tbl('exhibitor_accounts'),
          Key: { id: { S: accountId } },
          UpdateExpression: 'SET password_hash = :nh, updated_at = :u',
          ConditionExpression: 'password_hash = :oh',
          ExpressionAttributeValues: { ':nh': { S: newHash }, ':u': { S: now }, ':oh': { S: oldHash } },
        });
      } catch (err) {
        if (err.ddbType === 'ConditionalCheckFailedException') return [okResult([], 0), okResult([], 0)];
        throw err;
      }
      const sessions = (await queryRows('exhibitor_sessions', {
        index: 'account_id-index',
        keyExpr: 'account_id = :a',
        values: { ':a': { S: accountId } },
      })).filter((s) => s.token_hash !== currentTokenHash);
      await batchDeleteRows('exhibitor_sessions', sessions);
      return [okResult([], 1), okResult([], sessions.length)];
    }

    // 18. auth join batch (create local staff user + claim staff invite)
    if (sqls.length === 2 && sqls[0].startsWith('INSERT INTO eventflow_users') && sqls[1].startsWith('UPDATE eventflow_staff SET user_id = ?')) {
      const [userId, email, name, passHash, createdAt, updatedAt] = args[0];
      const [, claimedAt, staffId, inviteHash, now] = args[1];
      const user = { id: userId, email, name, password_hash: passHash, role: 'staff', created_at: createdAt, updated_at: updatedAt };
      try {
        await transact([
          lockPut(`lock#user_email#${email}`, userId),
          lockPut(`lock#staff_user#${userId}`, staffId),
          {
            Put: {
              TableName: tbl('eventflow_users'),
              Item: rowToDdbItem(user, specOf('eventflow_users')),
              ConditionExpression: 'attribute_not_exists(id)',
            },
          },
          {
            Update: {
              TableName: tbl('eventflow_staff'),
              Key: { id: { S: staffId } },
              UpdateExpression: 'SET user_id = :u, claimed_at = :c REMOVE invite_hash',
              ConditionExpression: 'invite_hash = :h AND invite_expires_at > :now AND active = :one AND attribute_not_exists(user_id)',
              ExpressionAttributeValues: {
                ':u': { S: userId }, ':c': { S: claimedAt }, ':h': { S: inviteHash }, ':now': { S: now }, ':one': { N: '1' },
              },
            },
          },
        ]);
        return [okResult([], 1), okResult([], 1)];
      } catch (err) {
        if (err.ddbType === 'TransactionCanceledException') {
          const r = err.cancellationReasons || [];
          if (r[0]?.Code === 'ConditionalCheckFailed' || r[1]?.Code === 'ConditionalCheckFailed' || r[2]?.Code === 'ConditionalCheckFailed') {
            throw new Error('UNIQUE constraint failed: eventflow_users.email');
          }
          return [okResult([], 0), okResult([], 0)];
        }
        throw err;
      }
    }

    // 19. Generic independent batch (e.g. session create, staff GET + events, backup 15 scans, password change + session cleanup)
    const results = [];
    for (const stmt of statements) {
      results.push(await execSingle(stmt.query, stmt.inputs));
    }
    return results;
  }

  function prepare(query) {
    const bind = (...inputs) => ({
      async first(column) {
        const res = await execSingle(query, inputs);
        const row = res.results[0] ?? null;
        return column ? (row?.[column] ?? null) : row;
      },
      async all() {
        return execSingle(query, inputs);
      },
      async run() {
        return execSingle(query, inputs);
      },
      get query() { return query; },
      get inputs() { return inputs; },
    });
    return Object.assign(bind(), { bind });
  }

  return {
    prepare,
    batch: execBatch,
    close() {},
  };
}
