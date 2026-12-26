import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { signedAwsFetch } from '../src/s3.js';
import { DDB_TABLES as TABLES, rowToDdbItem as rowToItem } from './dynamodb-schema.mjs';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envPath)) process.loadEnvFile(envPath);

const REGION = process.env.AWS_REGION?.trim();
const ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID?.trim();
const SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY?.trim();
const TURSO_URL = process.env.TURSO_DATABASE_URL?.trim();
const TURSO_TOKEN = process.env.TURSO_AUTH_TOKEN?.trim();

if (!REGION || !ACCESS_KEY_ID || !SECRET_ACCESS_KEY) {
  throw new Error('Missing AWS_REGION, AWS_ACCESS_KEY_ID, or AWS_SECRET_ACCESS_KEY in .env');
}
if (!TURSO_URL || !TURSO_TOKEN) {
  throw new Error('Missing TURSO_DATABASE_URL or TURSO_AUTH_TOKEN in .env');
}

const TURSO_ENDPOINT = TURSO_URL.replace(/^libsql:\/\//i, 'https://').replace(/\/+$/, '') + '/v2/pipeline';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// STRICTLY READ-ONLY Turso query helper — refuses anything other than SELECT.
async function tursoSelect(sql, args = []) {
  if (!/^\s*SELECT\b/i.test(sql)) {
    throw new Error(`Refusing non-SELECT query against live Turso DB: ${sql}`);
  }
  const tursoArgs = args.map((v) =>
    typeof v === 'number'
      ? Number.isInteger(v)
        ? { type: 'integer', value: String(v) }
        : { type: 'float', value: v }
      : { type: 'text', value: String(v) }
  );
  const res = await fetch(TURSO_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TURSO_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      requests: [
        { type: 'execute', stmt: { sql, args: tursoArgs } },
        { type: 'close' },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Turso HTTP ${res.status}: ${text.slice(0, 300)}`);
  const data = JSON.parse(text);
  const entry = data.results?.[0];
  if (!entry || entry.type === 'error') {
    throw new Error(entry?.error?.message || 'Turso SELECT failed');
  }
  const result = entry.response?.result || {};
  const cols = (result.cols || []).map((c) => c.name);
  return (result.rows || []).map((row) => {
    const obj = {};
    for (let i = 0; i < cols.length; i += 1) {
      const cell = row[i];
      if (!cell || cell.type === 'null') obj[cols[i]] = null;
      else if (cell.type === 'integer' || cell.type === 'float') obj[cols[i]] = Number(cell.value);
      else obj[cols[i]] = cell.value ?? null;
    }
    return obj;
  });
}

async function ddbCall(action, payload, retries = 6) {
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
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { message: text };
    }
    if (res.ok) return json;
    const errType = (json.__type || '').split('#').pop();
    const retryable =
      res.status >= 500 ||
      errType === 'ProvisionedThroughputExceededException' ||
      errType === 'ThrottlingException' ||
      errType === 'RequestLimitExceeded' ||
      errType === 'InternalServerError';
    if (retryable && attempt < retries) {
      await sleep(250 * 2 ** attempt);
      continue;
    }
    const err = new Error(`DynamoDB ${action} failed (${res.status} ${errType}): ${json.message || text.slice(0, 300)}`);
    err.ddbType = errType;
    throw err;
  }
}

async function ensureTable(spec) {
  try {
    const desc = await ddbCall('DescribeTable', { TableName: spec.ddb });
    if (desc.Table?.TableStatus === 'ACTIVE') return 'existing';
  } catch (err) {
    if (err.ddbType !== 'ResourceNotFoundException') throw err;
  }

  const keySchema = [{ AttributeName: spec.pk.name, KeyType: 'HASH' }];
  const attrDefs = [{ AttributeName: spec.pk.name, AttributeType: spec.pk.type }];
  if (spec.sk) {
    keySchema.push({ AttributeName: spec.sk.name, KeyType: 'RANGE' });
    attrDefs.push({ AttributeName: spec.sk.name, AttributeType: spec.sk.type });
  }

  try {
    await ddbCall('CreateTable', {
      TableName: spec.ddb,
      KeySchema: keySchema,
      AttributeDefinitions: attrDefs,
      BillingMode: 'PAY_PER_REQUEST',
    });
  } catch (err) {
    if (err.ddbType !== 'ResourceInUseException') throw err;
  }

  // Wait until ACTIVE
  for (let i = 0; i < 60; i += 1) {
    const desc = await ddbCall('DescribeTable', { TableName: spec.ddb });
    if (desc.Table?.TableStatus === 'ACTIVE') return 'created';
    await sleep(1500);
  }
  throw new Error(`Timed out waiting for table ${spec.ddb} to become ACTIVE`);
}

async function fetchAllTursoRows(tableName) {
  const [{ cnt }] = await tursoSelect(`SELECT COUNT(*) AS cnt FROM "${tableName}"`);
  const rows = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const chunk = await tursoSelect(`SELECT * FROM "${tableName}" ORDER BY rowid ASC LIMIT ? OFFSET ?`, [pageSize, offset]);
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return { expectedCount: cnt, rows };
}

async function batchWriteAll(tableName, items) {
  const chunkSize = 25;
  const concurrency = 4;
  let written = 0;

  const chunks = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }

  async function writeChunk(chunk) {
    let pending = chunk.map((item) => ({ PutRequest: { Item: item } }));
    for (let attempt = 0; attempt < 8 && pending.length > 0; attempt += 1) {
      const res = await ddbCall('BatchWriteItem', { RequestItems: { [tableName]: pending } });
      const unprocessed = res.UnprocessedItems?.[tableName] || [];
      written += pending.length - unprocessed.length;
      pending = unprocessed;
      if (pending.length > 0) await sleep(200 * 2 ** attempt);
    }
    if (pending.length > 0) {
      throw new Error(`Failed to write ${pending.length} items to ${tableName} after retries`);
    }
  }

  for (let i = 0; i < chunks.length; i += concurrency) {
    await Promise.all(chunks.slice(i, i + concurrency).map(writeChunk));
  }
  return written;
}

async function countDdbTable(tableName) {
  let total = 0;
  let lastKey;
  do {
    const payload = { TableName: tableName, Select: 'COUNT' };
    if (lastKey) payload.ExclusiveStartKey = lastKey;
    const res = await ddbCall('Scan', payload);
    total += res.Count || 0;
    lastKey = res.LastEvaluatedKey;
  } while (lastKey);
  return total;
}

console.log(`Starting READ-ONLY Turso -> DynamoDB (${REGION}) copy for ${TABLES.length} tables...`);

// Step 1: Create all 22 tables (in parallel batches of 6 so table provisioning is fast)
for (let i = 0; i < TABLES.length; i += 6) {
  const batch = TABLES.slice(i, i + 6);
  const statuses = await Promise.all(batch.map(async (t) => ({ name: t.ddb, status: await ensureTable(t) })));
  for (const s of statuses) console.log(`  Table ${s.name}: ${s.status}`);
}

// Step 2: Copy every table and verify counts
const summary = [];
let totalTurso = 0;
let totalDdb = 0;

for (const spec of TABLES) {
  const { expectedCount, rows } = await fetchAllTursoRows(spec.sql);
  const items = rows.map((r) => rowToItem(r, spec));

  // Safety check for DynamoDB 400 KB item size limit
  for (let i = 0; i < items.length; i += 1) {
    const bytes = Buffer.byteLength(JSON.stringify(items[i]), 'utf8');
    if (bytes > 380_000) {
      console.warn(`  WARNING: Large item in ${spec.sql} (~${bytes} bytes)`);
    }
  }

  const written = items.length > 0 ? await batchWriteAll(spec.ddb, items) : 0;
  const ddbCount = await countDdbTable(spec.ddb);
  totalTurso += rows.length;
  totalDdb += ddbCount;
  const match = rows.length === ddbCount && ddbCount >= expectedCount;
  summary.push({ sql: spec.sql, ddb: spec.ddb, turso: rows.length, written, ddbCount, match });
  console.log(`  ${spec.sql} -> ${spec.ddb}: turso=${rows.length}, written=${written}, ddb=${ddbCount} ${match ? 'OK' : 'MISMATCH!'}`);
}

console.log('\n=== FINAL VERIFICATION ===');
console.log(`Total Turso rows:    ${totalTurso}`);
console.log(`Total DynamoDB rows: ${totalDdb}`);
const mismatches = summary.filter((s) => !s.match);
if (mismatches.length > 0) {
  console.error('MISMATCHES:', mismatches);
  process.exit(1);
}
console.log('ALL 22 TABLES MATCHED 100%. Live Turso DB was accessed strictly READ-ONLY.');
