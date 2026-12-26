const encoder = new TextEncoder();

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(data) {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  return hex(await crypto.subtle.digest('SHA-256', bytes));
}

async function hmac(key, data) {
  const keyBytes = typeof key === 'string' ? encoder.encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const dataBytes = typeof data === 'string' ? encoder.encode(data) : data;
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, dataBytes));
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function encodeS3Path(key) {
  if (!key) return '/';
  return '/' + key.split('/').map(encodeRfc3986).join('/');
}

function canonicalQueryString(params) {
  if (!params || typeof params !== 'object') return '';
  return Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(String(v))])
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

export function s3Config(env) {
  const region = env?.AWS_REGION?.trim();
  const accessKeyId = env?.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env?.AWS_SECRET_ACCESS_KEY?.trim();
  const bucket = env?.AWS_S3_BUCKET?.trim();
  if (!region || !accessKeyId || !secretAccessKey || !bucket) return null;
  return { region, accessKeyId, secretAccessKey, bucket };
}

export async function signedAwsFetch({
  service,
  region,
  accessKeyId,
  secretAccessKey,
  host,
  method = 'GET',
  path = '/',
  query = {},
  body = null,
  headers = {},
  timeoutMs = 15_000,
}) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const bodyBytes = body == null
    ? new Uint8Array(0)
    : typeof body === 'string'
      ? encoder.encode(body)
      : body instanceof Uint8Array
        ? body
        : new Uint8Array(body);

  const payloadHash = await sha256Hex(bodyBytes);
  const allHeaders = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined && v !== null && v !== '') {
      allHeaders[k.toLowerCase()] = String(v).trim();
    }
  }

  const sortedKeys = Object.keys(allHeaders).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${allHeaders[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const queryString = canonicalQueryString(query);
  const canonicalRequest = [method, path, queryString, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256Hex(canonicalRequest)].join('\n');

  const kDate = await hmac('AWS4' + secretAccessKey, dateStamp);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, service);
  const kSigning = await hmac(kService, 'aws4_request');
  const signature = hex(await hmac(kSigning, stringToSign));

  const requestHeaders = { ...allHeaders };
  delete requestHeaders.host;
  requestHeaders.authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const url = `https://${host}${path}${queryString ? '?' + queryString : ''}`;
  return fetch(url, {
    method,
    headers: requestHeaders,
    body: method === 'GET' || method === 'HEAD' ? undefined : bodyBytes,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

function bucketHost(config) {
  return `${config.bucket}.s3.${config.region}.amazonaws.com`;
}

export async function getCallerIdentity({ region, accessKeyId, secretAccessKey }) {
  const res = await signedAwsFetch({
    service: 'sts',
    region,
    accessKeyId,
    secretAccessKey,
    host: `sts.${region}.amazonaws.com`,
    method: 'GET',
    path: '/',
    query: { Action: 'GetCallerIdentity', Version: '2011-06-15' },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`STS error (${res.status}): ${text.slice(0, 300)}`);
  const account = text.match(/<Account>([^<]+)<\/Account>/)?.[1] || '';
  const arn = text.match(/<Arn>([^<]+)<\/Arn>/)?.[1] || '';
  return { account, arn };
}

export async function listBuckets({ region, accessKeyId, secretAccessKey }) {
  const res = await signedAwsFetch({
    service: 's3',
    region,
    accessKeyId,
    secretAccessKey,
    host: `s3.${region}.amazonaws.com`,
    method: 'GET',
    path: '/',
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`S3 ListBuckets error (${res.status}): ${text.slice(0, 300)}`);
  return [...text.matchAll(/<Name>([^<]+)<\/Name>/g)].map((m) => m[1]);
}

export async function createBucket(config) {
  const body = config.region === 'us-east-1'
    ? null
    : `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${config.region}</LocationConstraint></CreateBucketConfiguration>`;
  const res = await signedAwsFetch({
    service: 's3',
    ...config,
    host: bucketHost(config),
    method: 'PUT',
    path: '/',
    body,
    headers: body ? { 'content-type': 'application/xml' } : {},
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`S3 CreateBucket error (${res.status}): ${text.slice(0, 400)}`);
  return { bucket: config.bucket, region: config.region };
}

export async function headBucket(config) {
  const res = await signedAwsFetch({
    service: 's3',
    ...config,
    host: bucketHost(config),
    method: 'HEAD',
    path: '/',
    timeoutMs: 8_000,
  });
  return res.ok;
}

export async function putObject(config, key, body, contentType = 'application/octet-stream') {
  const res = await signedAwsFetch({
    service: 's3',
    ...config,
    host: bucketHost(config),
    method: 'PUT',
    path: encodeS3Path(key),
    body,
    headers: { 'content-type': contentType },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`S3 PutObject error (${res.status}): ${text.slice(0, 300)}`);
  }
  return {
    key,
    etag: res.headers.get('etag')?.replace(/"/g, '') || null,
    url: `https://${bucketHost(config)}${encodeS3Path(key)}`,
  };
}

export async function getObject(config, key) {
  const res = await signedAwsFetch({
    service: 's3',
    ...config,
    host: bucketHost(config),
    method: 'GET',
    path: encodeS3Path(key),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`S3 GetObject error (${res.status}): ${text.slice(0, 300)}`);
  }
  return {
    contentType: res.headers.get('content-type') || 'application/octet-stream',
    etag: res.headers.get('etag') || null,
    body: res.body,
  };
}

export async function deleteObject(config, key) {
  const res = await signedAwsFetch({
    service: 's3',
    ...config,
    host: bucketHost(config),
    method: 'DELETE',
    path: encodeS3Path(key),
  });
  if (!res.ok && res.status !== 404) {
    const text = await res.text().catch(() => '');
    throw new Error(`S3 DeleteObject error (${res.status}): ${text.slice(0, 300)}`);
  }
  return true;
}

export async function presignGetObject(config, key, expiresSeconds = 86_400) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const host = bucketHost(config);
  const path = encodeS3Path(key);
  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const query = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(Math.min(604_800, Math.max(60, Math.trunc(expiresSeconds)))),
    'X-Amz-SignedHeaders': 'host',
  };
  const queryString = canonicalQueryString(query);
  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = ['GET', path, queryString, canonicalHeaders, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256Hex(canonicalRequest)].join('\n');
  const kDate = await hmac('AWS4' + config.secretAccessKey, dateStamp);
  const kRegion = await hmac(kDate, config.region);
  const kService = await hmac(kRegion, 's3');
  const kSigning = await hmac(kService, 'aws4_request');
  const signature = hex(await hmac(kSigning, stringToSign));
  return `https://${host}${path}?${queryString}&X-Amz-Signature=${signature}`;
}

export async function listObjects(config, prefix = '', maxKeys = 50) {
  const res = await signedAwsFetch({
    service: 's3',
    ...config,
    host: bucketHost(config),
    method: 'GET',
    path: '/',
    query: { 'list-type': '2', prefix, 'max-keys': String(maxKeys) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`S3 ListObjects error (${res.status}): ${text.slice(0, 300)}`);
  const items = [];
  for (const match of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const block = match[1];
    const key = block.match(/<Key>([^<]+)<\/Key>/)?.[1];
    const size = Number(block.match(/<Size>([^<]+)<\/Size>/)?.[1] || 0);
    const lastModified = block.match(/<LastModified>([^<]+)<\/LastModified>/)?.[1] || '';
    if (key) items.push({ key, size, lastModified });
  }
  return items;
}
