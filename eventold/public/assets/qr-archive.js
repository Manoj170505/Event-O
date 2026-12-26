import { sheetLayout, normalizePrintTemplate } from './qr-layout.js';

const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let value = i;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

// PDFs are already compressed. ZIP's stored method avoids another full copy
// of a large archive while retaining compatibility with ordinary ZIP readers.
export function createZip(files) {
  const parts = [], central = [];
  let offset = 0, centralSize = 0;
  if (files.length > 65535) throw new Error('Too many archive files.');
  for (const file of files) {
    const name = encoder.encode(file.name), bytes = file.bytes instanceof Uint8Array ? file.bytes : encoder.encode(file.bytes);
    if (!/^[a-zA-Z0-9_.-]+$/.test(file.name)) throw new Error('Invalid archive filename.');
    const crc = crc32(bytes), header = new Uint8Array(30), h = new DataView(header.buffer);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true);
    h.setUint16(12, 33, true); h.setUint32(14, crc, true); h.setUint32(18, bytes.length, true);
    h.setUint32(22, bytes.length, true); h.setUint16(26, name.length, true);
    const entry = new Uint8Array(46), e = new DataView(entry.buffer);
    e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x800, true);
    e.setUint16(14, 33, true); e.setUint32(16, crc, true); e.setUint32(20, bytes.length, true);
    e.setUint32(24, bytes.length, true); e.setUint16(28, name.length, true); e.setUint32(42, offset, true);
    parts.push(header, name, bytes); central.push(entry, name);
    offset += header.length + name.length + bytes.length; centralSize += entry.length + name.length;
    if (offset + centralSize > 512 * 1024 * 1024) throw new Error('Archive exceeds 512 MB. Export individual generation batches instead.');
  }
  const end = new Uint8Array(22), e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, centralSize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

export async function createBatchArchive({ event, settings, loadPage, recordPrint, signal,
  onProgress = () => {}, targetPerFile = 1000, renderPdf }) {
  const normalized = normalizePrintTemplate(settings), layout = sheetLayout(normalized);
  if (!Number.isInteger(targetPerFile) || targetPerFile < 500 || targetPerFile > 5000) throw new Error('Choose 500–5,000 codes per PDF.');
  const perFile = Math.max(layout.perPage, Math.floor(targetPerFile / layout.perPage) * layout.perPage);
  const createPdf = renderPdf || (await import('./qr-pdf.js')).createPrintPdf;
  const files = [], manifest = ['QR number,Status,PDF file,Page in PDF'];
  let pending = [], cursor = 0, through, processed = 0, total = 0, byteCount = 0, fileNumber = 0;
  const jobId = crypto.randomUUID();
  const check = () => signal?.throwIfAborted();
  async function flush(items) {
    check();
    const name = `part-${String(++fileNumber).padStart(3, '0')}-${items[0].label}-to-${items.at(-1).label}.pdf`;
    onProgress({ processed, total, file: fileNumber, message: `Preparing ${name}` });
    const result = await createPdf(event, items, normalized, { signal,
      onProgress: count => onProgress({ processed: processed + count, total, file: fileNumber, message: `Preparing ${name}` }) });
    check();
    byteCount += result.bytes.length;
    if (byteCount > 500 * 1024 * 1024) throw new Error('Archive is too large for one download. Export individual generation batches instead.');
    for (let start = 0; start < items.length; start += 500) {
      check(); await recordPrint(items.slice(start, start + 500), jobId, signal);
    }
    files.push({ name, bytes: result.bytes });
    items.forEach((item, i) => manifest.push(`${item.label},${item.status},${name},${Math.floor(i / layout.perPage) + 1}`));
    processed += items.length;
  }
  do {
    check();
    const page = await loadPage({ after: cursor, through, signal });
    if (through === undefined) { through = page.through; total = page.total; }
    for (const item of page.items) {
      if (item.number <= cursor || item.number > through) throw new Error('Inventory changed unexpectedly. Restart the export.');
      cursor = item.number; pending.push(item);
    }
    while (pending.length >= perFile) await flush(pending.splice(0, perFile));
    if (page.next === null) break;
    if (!page.items.length || page.next !== cursor) throw new Error('Invalid export page. Restart the export.');
  } while (true);
  if (pending.length) await flush(pending);
  check();
  if (!processed) throw new Error('There are no printable codes in this batch.');
  files.push({ name: 'manifest.csv', bytes: '\uFEFF' + manifest.join('\r\n') });
  files.push({ name: 'README.txt', bytes: `${event.name}\r\n${processed} existing QR codes in ${fileNumber} PDFs.\r\nPaper: ${layout.width} x ${layout.height} mm. Print at Actual size / 100%.\r\nEach PDF ends on a sheet boundary, except the final partial sheet.\r\nVoided codes are omitted. No new QR codes were generated. Reprinting produces duplicates of existing physical tags.\r\nPrint counts record files prepared, not successful download or physical printing.\r\n` });
  onProgress({ processed, total: processed, file: fileNumber, message: 'Packing ZIP download…' });
  return { blob: createZip(files), count: processed, files: fileNumber };
}
