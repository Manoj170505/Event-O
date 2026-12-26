import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { signedAwsFetch } from '../src/s3.js';
import { DDB_TABLES, DDB_BY_SQL, ddbItemToRow, rowToDdbItem } from './dynamodb-schema.mjs';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envPath)) process.loadEnvFile(envPath);

const REGION = process.env.AWS_REGION?.trim();
const ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID?.trim();
const SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY?.trim();

if (!REGION || !ACCESS_KEY_ID || !SECRET_ACCESS_KEY) {
  throw new Error('Missing AWS_REGION, AWS_ACCESS_KEY_ID, or AWS_SECRET_ACCESS_KEY in .env');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ddbCall(action, payload, retries = 8) {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const res = await signedAwsFetch({
      service: 'dynamodb',
      region: REGION,
      accessKeyId: ACCESS_KEY_ID,
      secretAccessKey: SECRET_ACCESS_KEY,
      host: `dynamodb.${REGION}.amazonaws.com`,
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
    let json;
    try { json = text ? JSON.parse(text) : {}; } catch { json = { message: text }; }
    if (res.ok) return json;
    const errType = (json.__type || '').split('#').pop();
    const retryable =
      res.status >= 500 ||
      errType === 'ProvisionedThroughputExceededException' ||
      errType === 'ThrottlingException' ||
      errType === 'RequestLimitExceeded' ||
      errType === 'LimitExceededException' ||
      errType === 'ResourceInUseException' && action === 'UpdateTable';
    if (retryable && attempt < retries) {
      await sleep(Math.min(10_000, 400 * 2 ** attempt));
      continue;
    }
    const err = new Error(`DynamoDB ${action} failed (${res.status} ${errType}): ${json.message || text.slice(0, 300)}`);
    err.ddbType = errType;
    throw err;
  }
}

async function scanAll(tableName) {
  const items = [];
  let lastKey;
  do {
    const payload = { TableName: tableName };
    if (lastKey) payload.ExclusiveStartKey = lastKey;
    const res = await ddbCall('Scan', payload);
    items.push(...(res.Items || []));
    lastKey = res.LastEvaluatedKey;
  } while (lastKey);
  return items;
}

async function batchWriteAll(tableName, items) {
  const chunks = [];
  for (let i = 0; i < items.length; i += 25) chunks.push(items.slice(i, i + 25));
  for (let i = 0; i < chunks.length; i += 4) {
    await Promise.all(chunks.slice(i, i + 4).map(async (chunk) => {
      let pending = chunk.map((Item) => ({ PutRequest: { Item } }));
      for (let attempt = 0; attempt < 8 && pending.length > 0; attempt += 1) {
        const res = await ddbCall('BatchWriteItem', { RequestItems: { [tableName]: pending } });
        pending = res.UnprocessedItems?.[tableName] || [];
        if (pending.length > 0) await sleep(200 * 2 ** attempt);
      }
      if (pending.length > 0) throw new Error(`Unprocessed items remain in ${tableName}`);
    }));
  }
}

async function cleanSparseKeys(spec) {
  if (!spec.sparseKeys?.length) return 0;
  const items = await scanAll(spec.ddb);
  const dirty = [];
  for (const item of items) {
    const needsClean = spec.sparseKeys.some((k) => k in item && (item[k].NULL || item[k].S === ''));
    if (needsClean) {
      const row = ddbItemToRow(item, spec);
      dirty.push(rowToDdbItem(row, spec));
    }
  }
  if (dirty.length > 0) {
    await batchWriteAll(spec.ddb, dirty);
  }
  return dirty.length;
}

async function waitForTableAndGsisActive(tableName) {
  for (let i = 0; i < 450; i += 1) {
    const desc = await ddbCall('DescribeTable', { TableName: tableName });
    const tableActive = desc.Table?.TableStatus === 'ACTIVE';
    const gsis = desc.Table?.GlobalSecondaryIndexes || [];
    const gsisActive = gsis.every((g) => g.IndexStatus === 'ACTIVE');
    if (tableActive && gsisActive) return desc.Table;
    await sleep(3000);
  }
  throw new Error(`Timed out waiting for ${tableName} and its GSIs to become ACTIVE`);
}

async function ensureTableAndGsis(spec) {
  let table;
  try {
    const desc = await ddbCall('DescribeTable', { TableName: spec.ddb });
    table = desc.Table;
  } catch (err) {
    if (err.ddbType !== 'ResourceNotFoundException') throw err;
    const keySchema = [{ AttributeName: spec.pk.name, KeyType: 'HASH' }];
    const attrDefs = new Map([[spec.pk.name, spec.pk.type]]);
    if (spec.sk) {
      keySchema.push({ AttributeName: spec.sk.name, KeyType: 'RANGE' });
      attrDefs.set(spec.sk.name, spec.sk.type);
    }
    const gsis = spec.gsis.map((g) => {
      attrDefs.set(g.pk.name, g.pk.type);
      const ks = [{ AttributeName: g.pk.name, KeyType: 'HASH' }];
      if (g.sk) {
        attrDefs.set(g.sk.name, g.sk.type);
        ks.push({ AttributeName: g.sk.name, KeyType: 'RANGE' });
      }
      return { IndexName: g.name, KeySchema: ks, Projection: { ProjectionType: 'ALL' } };
    });
    await ddbCall('CreateTable', {
      TableName: spec.ddb,
      KeySchema: keySchema,
      AttributeDefinitions: [...attrDefs.entries()].map(([AttributeName, AttributeType]) => ({ AttributeName, AttributeType })),
      BillingMode: 'PAY_PER_REQUEST',
      ...(gsis.length ? { GlobalSecondaryIndexes: gsis } : {}),
    });
    await waitForTableAndGsisActive(spec.ddb);
    console.log(`  Created table ${spec.ddb} with ${gsis.length} GSIs`);
    return;
  }

  // Table exists: clean sparse keys BEFORE adding GSIs
  const cleaned = await cleanSparseKeys(spec);
  if (cleaned > 0) console.log(`  Cleaned sparse GSI keys on ${cleaned} items in ${spec.ddb}`);

  table = await waitForTableAndGsisActive(spec.ddb);
  const existingGsis = new Set((table.GlobalSecondaryIndexes || []).map((g) => g.IndexName));
  const missing = spec.gsis.filter((g) => !existingGsis.has(g.name));
  if (!missing.length) {
    console.log(`  ${spec.ddb}: all ${spec.gsis.length} GSIs active`);
    return;
  }

  // DynamoDB allows creating one GSI at a time per existing table.
  for (const g of missing) {
    const attrDefs = [{ AttributeName: g.pk.name, AttributeType: g.pk.type }];
    const ks = [{ AttributeName: g.pk.name, KeyType: 'HASH' }];
    if (g.sk) {
      attrDefs.push({ AttributeName: g.sk.name, AttributeType: g.sk.type });
      ks.push({ AttributeName: g.sk.name, KeyType: 'RANGE' });
    }
    console.log(`  ${spec.ddb}: creating GSI ${g.name}...`);
    await ddbCall('UpdateTable', {
      TableName: spec.ddb,
      AttributeDefinitions: attrDefs,
      GlobalSecondaryIndexUpdates: [
        { Create: { IndexName: g.name, KeySchema: ks, Projection: { ProjectionType: 'ALL' } } },
      ],
    });
    await waitForTableAndGsisActive(spec.ddb);
    console.log(`  ${spec.ddb}: GSI ${g.name} ACTIVE`);
  }
}

async function seedLocksAndCounters() {
  console.log('\nSeeding atomic uniqueness locks and QR counters in eventflow_app_flags...');
  const lockItems = [];
  const addLock = (key, extra = {}) => {
    const item = { key: { S: key } };
    for (const [k, v] of Object.entries(extra)) {
      item[k] = typeof v === 'number' ? { N: String(v) } : { S: String(v) };
    }
    lockItems.push(item);
  };

  const [events, users, staff, regs, qrs, exAccounts, exhibitors, exVisits] = await Promise.all([
    scanAll(DDB_BY_SQL.events.ddb),
    scanAll(DDB_BY_SQL.eventflow_users.ddb),
    scanAll(DDB_BY_SQL.eventflow_staff.ddb),
    scanAll(DDB_BY_SQL.registrations.ddb),
    scanAll(DDB_BY_SQL.prebuilt_qrs.ddb),
    scanAll(DDB_BY_SQL.exhibitor_accounts.ddb),
    scanAll(DDB_BY_SQL.exhibitors.ddb),
    scanAll(DDB_BY_SQL.exhibitor_visits.ddb),
  ]);

  for (const item of events) {
    const r = ddbItemToRow(item, DDB_BY_SQL.events);
    if (r.slug) addLock(`lock#event_slug#${r.slug}`, { ref_id: r.id });
  }
  for (const item of users) {
    const r = ddbItemToRow(item, DDB_BY_SQL.eventflow_users);
    if (r.email) addLock(`lock#user_email#${r.email}`, { ref_id: r.id });
  }
  for (const item of staff) {
    const r = ddbItemToRow(item, DDB_BY_SQL.eventflow_staff);
    if (r.user_id) addLock(`lock#staff_user#${r.user_id}`, { ref_id: r.id });
  }
  for (const item of regs) {
    const r = ddbItemToRow(item, DDB_BY_SQL.registrations);
    if (r.phone_claim) addLock(`lock#reg_phone#${r.event_id}#${r.phone_claim}`, { ref_id: r.id });
    if (r.email_claim) addLock(`lock#reg_email#${r.event_id}#${r.email_claim}`, { ref_id: r.id });
  }
  const qrStats = new Map();
  for (const item of qrs) {
    const r = ddbItemToRow(item, DDB_BY_SQL.prebuilt_qrs);
    if (r.status === 'assigned' && r.visitor_id) {
      addLock(`lock#qr_visitor#${r.event_id}#${r.visitor_id}`, { ref_id: r.token });
    }
    const cur = qrStats.get(r.event_id) || { last: 0, total: 0 };
    cur.last = Math.max(cur.last, Number(r.number || 0));
    cur.total += 1;
    qrStats.set(r.event_id, cur);
  }
  for (const [eventId, stat] of qrStats.entries()) {
    addLock(`counter#qr#${eventId}`, { last: stat.last, total: stat.total });
  }
  for (const item of exAccounts) {
    const r = ddbItemToRow(item, DDB_BY_SQL.exhibitor_accounts);
    if (r.email) addLock(`lock#ex_email#${r.email}`, { ref_id: r.id });
    if (r.username) addLock(`lock#ex_user#${r.username}`, { ref_id: r.id });
  }
  for (const item of exhibitors) {
    const r = ddbItemToRow(item, DDB_BY_SQL.exhibitors);
    addLock(`lock#ex_app#${r.event_id}#${r.account_id}`, { ref_id: r.id });
  }
  for (const item of exVisits) {
    const r = ddbItemToRow(item, DDB_BY_SQL.exhibitor_visits);
    addLock(`lock#ex_visit#${r.exhibitor_id}#${r.visitor_id}#${r.visit_day}`, { ref_id: r.id });
  }

  // Deduplicate by key in case of any overlap
  const deduped = [...new Map(lockItems.map((i) => [i.key.S, i])).values()];
  if (deduped.length > 0) {
    await batchWriteAll(DDB_BY_SQL.app_flags.ddb, deduped);
  }
  console.log(`Seeded ${deduped.length} atomic lock/counter items into eventflow_app_flags.`);
}

console.log(`Ensuring all 22 EventFlow DynamoDB tables & 26 GSIs in ${REGION}...`);
// Run all tables in parallel (each table sequences its own GSIs internally)
await Promise.all(DDB_TABLES.map(ensureTableAndGsis));
await seedLocksAndCounters();
console.log('\nDynamoDB setup complete: all tables, GSIs, and locks are ACTIVE.');
