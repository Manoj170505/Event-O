import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { defaultPrintTemplate, normalizePrintTemplate, sheetLayout, bestFitTemplate } from '../public/assets/qr-layout.js';
import { renderPrintDocument } from '../public/assets/qr-designer.js';

test('centered asymmetric sheets preserve margins and independent spacing, including rotated bands', () => {
  const reference = sheetLayout({ ...defaultPrintTemplate('wristband'), itemWidth: 200, itemHeight: 20,
    size: 16.1, qrX: 177, qrY: 1.95, paper: 'A3', landscape: true, margin: 5, gap: 2 });
  assert.equal(reference.columns, 2);
  assert.equal(reference.rows, 13);
  assert.equal(reference.perPage, 26, 'matches teammate A3 wristband layout');
  assert.equal(reference.originX, 9);
  assert.equal(reference.originY, 6.5);
  for (const format of ['qr', 'wristband', 'card']) for (const paper of ['A3', 'A4', 'Custom']) {
    const s = { ...defaultPrintTemplate(format), paper, paperWidth: 330, paperHeight: 450,
      advancedLayout: true, marginLeft: 7, marginRight: 19, marginTop: 11, marginBottom: 23, gapX: 3, gapY: 7 };
    const l = sheetLayout(s), usedW = l.columns * l.cellWidth + (l.columns - 1) * l.gapX,
      usedH = l.rows * l.cellHeight + (l.rows - 1) * l.gapY;
    assert.ok(l.originX >= s.marginLeft && l.originY >= s.marginTop);
    assert.ok(l.originX + usedW <= l.width - s.marginRight + 1e-8);
    assert.ok(l.originY + usedH <= l.height - s.marginBottom + 1e-8);
    assert.ok(Math.abs((l.originX - s.marginLeft) - (l.width - s.marginRight - l.originX - usedW)) < 1e-8);
    assert.ok(Math.abs((l.originY - s.marginTop) - (l.height - s.marginBottom - l.originY - usedH)) < 1e-8);
    const items = Array.from({ length: l.perPage + 1 }, () => ({ label: 'Example' }));
    const result = renderPrintDocument({ name: 'Example' }, items, { ...s, cropMarks: true }, items.map(() => '<svg/>'));
    assert.equal(result.pages, 2);
    const firstPosition = `left:${Math.round(l.originX * 100) / 100}mm;top:${Math.round(l.originY * 100) / 100}mm`;
    assert.equal(result.html.split(firstPosition).length - 1, 2, 'partial final sheet keeps registration alignment');
    assert.match(result.html, /class="crop"/);
  }
  assert.equal(sheetLayout({ paper: 'A5' }).width, 148);
  assert.equal(sheetLayout({ centerSheet: false }).originX, 10);
  assert.throws(() => sheetLayout({ advancedLayout: true, marginLeft: 100, marginRight: 100 }), /does not fit/);
  assert.throws(() => sheetLayout({ paper: 'Custom', paperWidth: NaN }), /Paper width/);
});

test('best fit keeps fixed dimensions or scales to maximum capacity above the QR minimum', () => {
  for (const format of ['qr', 'wristband', 'card']) {
    const original = defaultPrintTemplate(format);
    const fixed = bestFitTemplate(original);
    assert.equal(fixed.settings.size, original.size);
    if (format !== 'qr') {
      assert.equal(fixed.settings.itemWidth, original.itemWidth);
      assert.equal(fixed.settings.itemHeight, original.itemHeight);
    }
    const expected = Math.max(...[false, true].map(landscape => sheetLayout({ ...original, landscape, autoRotate: true }).perPage));
    assert.equal(fixed.layout.perPage, expected);
    const resized = bestFitTemplate(original, { resize: true, minQrSize: 12 });
    assert.ok(resized.layout.perPage >= fixed.layout.perPage);
    assert.ok(resized.settings.size >= 12 && resized.settings.size <= original.size);
    assert.ok(resized.settings.qrX + resized.settings.size <= resized.settings.itemWidth + .001);
    assert.ok(resized.settings.qrY + resized.settings.size + (original.labels ? 6 : 0) <= resized.settings.itemHeight + .001);
    assert.equal(resized.settings.margin, original.margin);
    assert.equal(resized.settings.gap, original.gap);
    assert.equal(resized.settings.paper, original.paper);
  }
  const s = { ...defaultPrintTemplate('qr'), labels: false, size: 30 };
  const resized = bestFitTemplate(s, { resize: true, minQrSize: 20 });
  assert.equal(resized.layout.perPage, Math.max(...[false, true].map(landscape => sheetLayout({ ...s, size: 20, landscape }).perPage)));
  assert.ok(resized.settings.size > 20, 'uses spare space to retain the largest QR at maximum count');
  assert.throws(() => bestFitTemplate(s, { resize: true, minQrSize: 31 }), /Minimum QR/);
  assert.throws(() => bestFitTemplate({ ...s, advancedLayout: true, marginLeft: 100, marginRight: 100, marginTop: 100, marginBottom: 100 }), /No design fits/);
});

const source = (await readFile(new URL('../src/qr.js', import.meta.url), 'utf8'))
  .replace(/'\/assets\/([^']+)'/g, (_, file) => JSON.stringify(new URL('../public/assets/' + file, import.meta.url).href));
const { svgFor } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('A4 and A3 layouts fit inside physical margins in both orientations', () => {
  for (const paper of ['A4', 'A3']) for (const landscape of [true, false]) for (const size of [20, 30, 50, 100, 150]) {
    const s = { paper, landscape, size, margin: 10, gap: 4, labels: true };
    const layout = sheetLayout(s);
    assert.ok(layout.columns * size + (layout.columns - 1) * s.gap <= layout.width - 2 * s.margin);
    assert.ok(layout.rows * layout.cellHeight + (layout.rows - 1) * s.gap <= layout.height - 2 * s.margin);
    assert.equal(layout.perPage, layout.columns * layout.rows);
  }
  assert.throws(() => sheetLayout({ paper: 'A4', size: 150, margin: 40, gap: 4, labels: true }), /does not fit/);
  assert.throws(() => sheetLayout({ paper: 'A4', size: 5, margin: 10, gap: 4 }), /QR size/);
});

test('printed SVG has a four-module quiet zone and decodes with the existing desk scanner', async () => {
  const context = { module: { exports: {} }, exports: {} };
  vm.runInNewContext(await readFile(new URL('../public/assets/jsqr.js', import.meta.url), 'utf8'), context);
  const decode = context.module.exports;
  const token = 'EFQ-' + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const svg = svgFor(token);
  const modules = Number(svg.match(/viewBox="0 0 (\d+)/)[1]);
  const scale = 5;
  const width = modules * scale;
  const rgba = new Uint8ClampedArray(width * width * 4).fill(255);
  const blocks = [...svg.matchAll(/M(\d+),(\d+)h1v1h-1z/g)];
  assert.ok(blocks.length > 0);
  for (const [, xString, yString] of blocks) {
    const x = Number(xString), y = Number(yString);
    assert.ok(x >= 4 && y >= 4 && x < modules - 4 && y < modules - 4);
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const i = ((y * scale + dy) * width + x * scale + dx) * 4;
      rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
    }
  }
  assert.equal(decode(rgba, width, width).data, token);
});

test('wristbands rotate to fit A4; card sizes and positioning remain exact', () => {
  const band = defaultPrintTemplate('wristband');
  const layout = sheetLayout(band);
  assert.equal(layout.rotated, true);
  assert.equal(layout.cellWidth, 25);
  assert.equal(layout.cellHeight, 254);
  assert.equal(layout.perPage, 6);
  assert.throws(() => sheetLayout({ ...band, autoRotate: false }), /does not fit/);
  const landscape = sheetLayout({ ...band, landscape: true });
  assert.equal(landscape.rotated, false);
  assert.equal(landscape.perPage, 6);
  const card = normalizePrintTemplate(defaultPrintTemplate('card'));
  assert.equal(card.itemWidth, 85.6);
  assert.equal(card.itemHeight, 54);
  assert.equal(card.qrX, 55);
  assert.throws(() => normalizePrintTemplate({ ...card, qrX: 70 }), /must fit/);
  assert.throws(() => normalizePrintTemplate({ ...band, labels: true }), /must fit/);
  assert.throws(() => normalizePrintTemplate({ ...card, size: NaN }), /QR size/);
  assert.throws(() => normalizePrintTemplate({ ...card, artwork: 'https://example.com/tracking.png' }), /PNG, JPG, or WebP/);
});

test('artwork is embedded once as a printable image and sheets preserve card dimensions', () => {
  const artwork = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const settings = { ...defaultPrintTemplate('card'), artwork, fit: 'cover' };
  const items = Array.from({ length: 27 }, (_, i) => ({ label: `QR-${i + 1}` }));
  const svgs = items.map(() => svgFor('EFQ-' + 'a'.repeat(43)));
  const output = renderPrintDocument({ name: '<script>alert(1)</script>' }, items, settings, svgs);
  assert.equal(output.html.split(artwork).length - 1, 1);
  assert.equal((output.html.match(/<use href="#ef-artwork"/g) || []).length, 27);
  assert.equal((output.html.match(/class="sheet"/g) || []).length, Math.ceil(27 / output.layout.perPage));
  assert.match(output.html, /width:85\.6mm;height:54mm/);
  assert.match(output.html, /preserveAspectRatio="xMidYMid slice"/);
  assert.match(output.html, /&lt;script&gt;/);
  assert.doesNotMatch(output.html, /<script>/);
  assert.doesNotMatch(output.html, /background-image:/);
});
