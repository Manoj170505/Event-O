import test from 'node:test';
import assert from 'node:assert/strict';
import { createZip, createBatchArchive } from '../public/assets/qr-archive.js';
import { defaultPrintTemplate, sheetLayout } from '../public/assets/qr-layout.js';

async function entries(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer()), view = new DataView(bytes.buffer), result = [];
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const length = view.getUint32(offset + 18, true), nameLength = view.getUint16(offset + 26, true);
    const name = new TextDecoder().decode(bytes.slice(offset + 30, offset + 30 + nameLength));
    result.push({ name, bytes: bytes.slice(offset + 30 + nameLength, offset + 30 + nameLength + length), crc: view.getUint32(offset + 14, true) });
    offset += 30 + nameLength + length;
  }
  assert.equal(view.getUint32(offset, true), 0x02014b50);
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(bytes.length - 12, true), result.length);
  return result;
}

test('ZIP entries preserve filenames, bytes and standard CRC values', async () => {
  const zip = createZip([{ name: 'example.txt', bytes: '123456789' }]);
  const [file] = await entries(zip);
  assert.equal(file.name, 'example.txt');
  assert.equal(file.crc, 0xcbf43926);
  assert.equal(new TextDecoder().decode(file.bytes), '123456789');
});

test('30,000-code archive splits on sheet boundaries with no duplicate or missing tokens', async () => {
  const all = Array.from({ length: 30000 }, (_, i) => ({ number: i + 1, label: `QR-${i + 1}`, token: `token-${i + 1}`, status: 'available' }));
  const settings = defaultPrintTemplate('wristband'), perPage = sheetLayout(settings).perPage;
  const rendered = [], recorded = [], jobIds = new Set(), sizes = [];
  const result = await createBatchArchive({ event: { name: 'Archive test' }, settings,
    loadPage: async ({ after }) => ({ items: all.slice(after, after + 500), through: 30000, total: 30000, next: after + 500 < 30000 ? after + 500 : null }),
    recordPrint: async (items, id) => { assert.ok(items.length <= 500); recorded.push(...items.map(item => item.token)); jobIds.add(id); },
    renderPdf: async (_event, items) => { rendered.push(...items.map(item => item.token)); sizes.push(items.length); return { bytes: new TextEncoder().encode(items.map(item => item.label).join('\n')) }; },
  });
  assert.equal(result.count, 30000);
  assert.deepEqual(rendered, all.map(item => item.token));
  assert.deepEqual(recorded, rendered);
  assert.equal(jobIds.size, 1);
  for (const size of sizes.slice(0, -1)) assert.equal(size % perPage, 0);
  const files = await entries(result.blob);
  assert.equal(files.length, result.files + 2);
  const manifest = new TextDecoder().decode(files.find(file => file.name === 'manifest.csv').bytes);
  assert.equal(manifest.split('\r\n').length, 30001);
});

test('cancelled exports stop before recording or downloading a ZIP', async () => {
  const controller = new AbortController(); let recorded = false;
  await assert.rejects(createBatchArchive({ event: { name: 'Cancel' }, settings: defaultPrintTemplate(), signal: controller.signal,
    loadPage: async () => { controller.abort(); return { items: [{ number: 1, token: 'test', label: 'QR-1' }], through: 1, total: 1, next: null }; },
    recordPrint: async () => { recorded = true; }, renderPdf: async () => ({ bytes: new Uint8Array() }),
  }), { name: 'AbortError' });
  assert.equal(recorded, false);
});
