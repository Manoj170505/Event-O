export const PRINT_FORMATS = ['qr', 'wristband', 'card'];
export const MAX_ARTWORK_LENGTH = 1_400_000;

export function defaultPrintTemplate(format = 'qr') {
  const base = { format, paper: 'A4', landscape: false, size: 30, margin: 10, gap: 4,
    labels: true, cutLines: false, autoRotate: true, itemWidth: 30, itemHeight: 36,
    qrX: 0, qrY: 0, artwork: '', artworkName: '', artworkWidth: 0, artworkHeight: 0, fit: 'contain',
    advancedLayout: false, marginTop: 10, marginBottom: 10, marginLeft: 10, marginRight: 10,
    gapX: 4, gapY: 4, centerSheet: true, paperWidth: 210, paperHeight: 297, cropMarks: false };
  if (format === 'wristband') return { ...base, itemWidth: 254, itemHeight: 25, size: 20,
    qrX: 220, qrY: 2.5, labels: false, cutLines: true };
  if (format === 'card') return { ...base, itemWidth: 85.6, itemHeight: 54, size: 25,
    qrX: 55, qrY: 20, cutLines: true };
  return base;
}

export function normalizePrintTemplate(input) {
  if (!input || typeof input !== 'object' || !PRINT_FORMATS.includes(input.format)) throw new Error('Choose QR only, wristband, or ID card.');
  const s = { ...defaultPrintTemplate(input.format), ...input };
  if (!['A4', 'A3', 'A5', 'Custom'].includes(s.paper)) throw new Error('Choose A4, A3, A5, or Custom paper.');
  for (const [key, min, max, label] of [
    ['size', 12, 150, 'QR size'], ['margin', 5, 40, 'Margins'], ['gap', 0, 30, 'Spacing'],
    ['itemWidth', 12, 420, 'Design width'], ['itemHeight', 12, 420, 'Design height'],
    ['qrX', 0, 420, 'QR left position'], ['qrY', 0, 420, 'QR top position'],
    ...['marginTop', 'marginBottom', 'marginLeft', 'marginRight'].map(key => [key, 0, 100, 'Edge margin']),
    ['gapX', 0, 30, 'Horizontal spacing'], ['gapY', 0, 30, 'Vertical spacing'],
    ['paperWidth', 50, 1000, 'Paper width'], ['paperHeight', 50, 1000, 'Paper height'],
  ]) {
    if (!Number.isFinite(s[key]) || s[key] < min || s[key] > max) throw new Error(`${label} must be between ${min} and ${max} mm.`);
    s[key] = Math.round(s[key] * 100) / 100;
  }
  for (const key of ['landscape', 'labels', 'cutLines', 'autoRotate', 'advancedLayout', 'centerSheet', 'cropMarks']) s[key] = s[key] === true;
  if (!['contain', 'cover'].includes(s.fit)) throw new Error('Choose fit or fill for the artwork.');
  const artwork = s.artwork || '';
  if (typeof artwork !== 'string' || artwork.length > MAX_ARTWORK_LENGTH) throw new Error('The artwork is too large. Choose a smaller image.');
  if (artwork) {
    const match = artwork.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) throw new Error('Use PNG, JPG, or WebP artwork.');
    let bytes;
    try { bytes = atob(match[2]); } catch { throw new Error('The artwork file is invalid.'); }
    const valid = match[1] === 'png' ? bytes.startsWith('\x89PNG\r\n\x1a\n')
      : match[1] === 'jpeg' ? bytes.startsWith('\xff\xd8\xff')
        : bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP';
    if (!valid) throw new Error('The artwork does not match its image format.');
  }
  if (s.format === 'qr') {
    s.itemWidth = s.size; s.itemHeight = s.size + (s.labels ? 6 : 0); s.qrX = 0; s.qrY = 0;
  } else if (s.qrX + s.size > s.itemWidth + 0.001 || s.qrY + s.size + (s.labels ? 6 : 0) > s.itemHeight + 0.001) {
    throw new Error('The QR and its number must fit inside the design. Move the QR or adjust the dimensions.');
  }
  return Object.fromEntries(Object.keys(defaultPrintTemplate(s.format)).map(key => {
    if (key === 'artworkName') return [key, String(s[key] || '').slice(0, 120)];
    if (key === 'artworkWidth' || key === 'artworkHeight') return [key, Number.isInteger(s[key]) && s[key] >= 0 && s[key] <= 20000 ? s[key] : 0];
    if (key === 'artwork') return [key, artwork];
    return [key, s[key]];
  }));
}

export function sheetLayout(settings) {
  const s = normalizePrintTemplate({ format: 'qr', ...settings });
  let [width, height] = { A3: [297, 420], A4: [210, 297], A5: [148, 210], Custom: [s.paperWidth, s.paperHeight] }[s.paper];
  if (s.landscape) [width, height] = [height, width];
  const top = s.advancedLayout ? s.marginTop : s.margin, bottom = s.advancedLayout ? s.marginBottom : s.margin;
  const left = s.advancedLayout ? s.marginLeft : s.margin, right = s.advancedLayout ? s.marginRight : s.margin;
  const gapX = s.advancedLayout ? s.gapX : s.gap, gapY = s.advancedLayout ? s.gapY : s.gap;
  const availableWidth = width - left - right, availableHeight = height - top - bottom;
  function arrangement(cellWidth, cellHeight, rotated) {
    const columns = Math.max(0, Math.floor((availableWidth + gapX + 1e-8) / (cellWidth + gapX)));
    const rows = Math.max(0, Math.floor((availableHeight + gapY + 1e-8) / (cellHeight + gapY)));
    const usedWidth = columns * cellWidth + Math.max(0, columns - 1) * gapX;
    const usedHeight = rows * cellHeight + Math.max(0, rows - 1) * gapY;
    return { width, height, columns, rows, perPage: columns * rows, cellWidth, cellHeight, rotated, gapX, gapY,
      originX: left + (s.centerSheet ? (availableWidth - usedWidth) / 2 : 0),
      originY: top + (s.centerSheet ? (availableHeight - usedHeight) / 2 : 0),
      utilization: Math.round(columns * rows * cellWidth * cellHeight / (width * height) * 1000) / 10 };
  }
  let best = arrangement(s.itemWidth, s.itemHeight, false);
  if (s.autoRotate && s.format !== 'qr') {
    const rotated = arrangement(s.itemHeight, s.itemWidth, true);
    if (rotated.perPage > best.perPage) best = rotated;
  }
  if (best.columns < 1 || best.rows < 1) throw new Error('The design does not fit on this sheet. Change the paper, orientation, margins, or enable automatic rotation.');
  return best;
}

// Compare uniform grids in both paper orientations. Resizing preserves the
// design proportions and QR placement; the readable number stays 6 mm high.
export function bestFitTemplate(settings, { resize = false, minQrSize = 12 } = {}) {
  const original = normalizePrintTemplate(settings);
  if (!Number.isFinite(minQrSize) || minQrSize < 12 || minQrSize > original.size) {
    throw new Error('Minimum QR size must be between 12 mm and the current QR size.');
  }
  let minimum = resize ? Math.max(minQrSize / original.size, 12 / original.itemWidth, 12 / original.itemHeight) : 1;
  if (resize && original.labels && original.format !== 'qr') {
    minimum = Math.max(minimum, 6 / (original.itemHeight - original.qrY - original.size));
  }
  minimum = Math.min(1, minimum);
  function candidate(scale, landscape) {
    const round = n => Math.round(n * 100) / 100;
    const s = { ...original, landscape, autoRotate: true, size: round(original.size * scale),
      itemWidth: round(original.itemWidth * scale), itemHeight: round(original.itemHeight * scale),
      qrX: round(original.qrX * scale), qrY: round(original.qrY * scale) };
    if (s.format !== 'qr') {
      s.itemWidth = Math.max(s.itemWidth, round(s.qrX + s.size));
      s.itemHeight = Math.max(s.itemHeight, round(s.qrY + s.size + (s.labels ? 6 : 0)));
    }
    try { return { settings: normalizePrintTemplate(s), layout: sheetLayout(s), scale }; }
    catch { return null; }
  }
  let best = null;
  for (const landscape of [original.landscape, !original.landscape]) {
    let result = candidate(minimum, landscape);
    if (!result) continue;
    if (resize) {
      const count = result.layout.perPage;
      let low = minimum, high = 1;
      // Keep the largest readable design that achieves the maximum count.
      for (let i = 0; i < 32; i++) {
        const mid = (low + high) / 2, trial = candidate(mid, landscape);
        if (trial && trial.layout.perPage >= count) { low = mid; result = trial; }
        else high = mid;
      }
    }
    if (!best || result.layout.perPage > best.layout.perPage ||
      (result.layout.perPage === best.layout.perPage && result.scale > best.scale)) best = result;
  }
  if (!best) throw new Error('No design fits within these margins and minimum QR size. Use larger paper or smaller margins.');
  return best;
}
