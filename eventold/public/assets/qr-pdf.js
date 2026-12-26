import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix, rectangle, clip, endPath, setFillingRgbColor, fill } from './vendor/pdf-lib.mjs';
import qrcode from './vendor/qrcode-generator.mjs';
import { normalizePrintTemplate, sheetLayout } from './qr-layout.js';

const mm = 72 / 25.4;
const black = rgb(0, 0, 0), white = rgb(1, 1, 1), grey = rgb(.45, .45, .45);

async function embedArtwork(pdf, data) {
  if (!data) return null;
  if (data.startsWith('data:image/jpeg')) return pdf.embedJpg(data);
  if (data.startsWith('data:image/png')) return pdf.embedPng(data);
  // The designer normally converts WebP to PNG on upload. Also support saved
  // templates received through the API without relying on PDF WebP support.
  const image = new Image(); image.src = data; await image.decode();
  const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
  canvas.getContext('2d').drawImage(image, 0, 0);
  return pdf.embedPng(canvas.toDataURL('image/png'));
}

export async function createPrintPdf(event, items, settings, { signal, onProgress } = {}) {
  signal?.throwIfAborted();
  if (!items.length) throw new Error('Select at least one QR to print.');
  const s = normalizePrintTemplate(settings), l = sheetLayout(s);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${event.name} — ${s.format} print sheets`);
  pdf.setCreator('EventFlow');
  const font = s.labels ? await pdf.embedFont(StandardFonts.Helvetica) : null;
  const art = s.format !== 'qr' ? await embedArtwork(pdf, s.artwork) : null;
  let page;
  for (let index = 0; index < items.length; index++) {
    signal?.throwIfAborted();
    const slot = index % l.perPage;
    if (!slot) page = pdf.addPage([l.width * mm, l.height * mm]);
    const left = l.originX + slot % l.columns * (l.cellWidth + l.gapX);
    const top = l.originY + Math.floor(slot / l.columns) * (l.cellHeight + l.gapY);
    // One local coordinate system per item, with rotation matching the preview.
    page.pushOperators(pushGraphicsState(), l.rotated
      ? concatTransformationMatrix(0, -mm, mm, 0, left * mm, (l.height - top) * mm)
      : concatTransformationMatrix(mm, 0, 0, mm, left * mm, (l.height - top - s.itemHeight) * mm));
    page.pushOperators(pushGraphicsState(), rectangle(0, 0, s.itemWidth, s.itemHeight), clip(), endPath());
    if (art) {
      const factor = Math[s.fit === 'cover' ? 'max' : 'min'](s.itemWidth / art.width, s.itemHeight / art.height);
      const width = art.width * factor, height = art.height * factor;
      page.drawImage(art, { x: (s.itemWidth - width) / 2, y: (s.itemHeight - height) / 2, width, height });
    }
    const qr = qrcode(0, 'M'); qr.addData(items[index].token, 'Byte'); qr.make();
    const count = qr.getModuleCount(), modules = [];
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) {
      if (!qr.isDark(y, x)) continue;
      const start = x;
      while (x + 1 < count && qr.isDark(y, x + 1)) x++;
      modules.push(rectangle(start + 4, count + 3 - y, x - start + 1, 1));
    }
    const labelHeight = s.labels ? 6 : 0;
    page.drawRectangle({ x: s.qrX, y: s.itemHeight - s.qrY - s.size - labelHeight,
      width: s.size, height: s.size + labelHeight, color: white });
    const unit = s.size / (count + 8);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(unit, 0, 0, unit, s.qrX, s.itemHeight - s.qrY - s.size),
      setFillingRgbColor(0, 0, 0), ...modules, fill(), popGraphicsState());
    if (s.labels) {
      const label = String(items[index].label || '').replace(/[^\x20-\x7e]/g, '?');
      const fontSize = Math.min(9 / mm, s.size / Math.max(.01, font.widthOfTextAtSize(label, 1)));
      page.drawText(label, { x: s.qrX + (s.size - font.widthOfTextAtSize(label, fontSize)) / 2,
        y: s.itemHeight - s.qrY - s.size - 4.2, size: fontSize, font, color: black });
    }
    page.pushOperators(popGraphicsState());
    if (s.cutLines) page.drawRectangle({ x: .075, y: .075, width: s.itemWidth - .15, height: s.itemHeight - .15,
      borderColor: grey, borderWidth: .15, borderDashArray: [.4, .4] });
    if (s.cropMarks) {
      const gx = Math.min(1.5, (l.rotated ? l.gapY : l.gapX) / 2), gy = Math.min(1.5, (l.rotated ? l.gapX : l.gapY) / 2);
      for (const x of [0, s.itemWidth]) for (const y of [0, s.itemHeight]) {
        const sx = x ? 1 : -1, sy = y ? 1 : -1;
        if (gx) page.drawLine({ start: { x: x + sx * .2, y }, end: { x: x + sx * (.2 + gx), y }, thickness: .1, color: grey });
        if (gy) page.drawLine({ start: { x, y: y + sy * .2 }, end: { x, y: y + sy * (.2 + gy) }, thickness: .1, color: grey });
      }
    }
    page.pushOperators(popGraphicsState());
    if (index % 25 === 24 || index === items.length - 1) {
      onProgress?.(index + 1);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }
  signal?.throwIfAborted();
  return { bytes: await pdf.save(), layout: l, pages: pdf.getPageCount() };
}
