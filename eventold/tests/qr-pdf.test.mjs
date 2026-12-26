import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import { createPrintPdf } from '../public/assets/qr-pdf.js';
import { defaultPrintTemplate, sheetLayout } from '../public/assets/qr-layout.js';

test('print PDF preserves preview page size, item counts and artwork across complete and partial sheets', async () => {
  const artwork = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  for (const format of ['qr', 'wristband', 'card']) for (const landscape of [false, true]) {
    const settings = { ...defaultPrintTemplate(format), paper: 'A3', landscape, artwork, cropMarks: true };
    const layout = sheetLayout(settings);
    const items = Array.from({ length: layout.perPage + 1 }, (_, i) => ({ token: `SAMPLE-PRINT-${i}`, label: `SAMPLE-${i}` }));
    const result = await createPrintPdf({ name: 'Print regression' }, items, settings);
    const pdf = await PDFDocument.load(result.bytes);
    assert.equal(pdf.getPageCount(), 2);
    assert.deepEqual(result.layout, layout);
    for (const page of pdf.getPages()) {
      assert.ok(Math.abs(page.getWidth() - layout.width * 72 / 25.4) < 1e-6);
      assert.ok(Math.abs(page.getHeight() - layout.height * 72 / 25.4) < 1e-6);
      assert.equal(page.getRotation().angle, 0, 'rotation is applied to items, not page metadata');
    }
    const images = pdf.context.enumerateIndirectObjects().filter(([, value]) => value.dict?.get(PDFName.of('Subtype')) === PDFName.of('Image'));
    assert.equal(images.length, format === 'qr' ? 0 : 1, 'artwork is embedded once for all pages');
  }
});
