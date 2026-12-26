import { defaultPrintTemplate, normalizePrintTemplate, sheetLayout, bestFitTemplate, MAX_ARTWORK_LENGTH } from './qr-layout.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const round = value => Math.round(value * 100) / 100;
const names = { qr: 'QR only', wristband: 'Wristband', card: 'ID card' };

async function request(path, method = 'GET', body) {
  const response = await fetch(path, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The design could not be loaded.');
  return data;
}

export function renderPrintDocument(event, items, settings, svgs) {
  const s = normalizePrintTemplate(settings);
  const layout = sheetLayout(s);
  const { width, height, columns, perPage, cellWidth, cellHeight, rotated } = layout;
  const pageSize = s.paper === 'Custom' ? `${width}mm ${height}mm` : `${s.paper} ${s.landscape ? 'landscape' : 'portrait'}`;
  const artwork = s.format !== 'qr' && s.artwork;
  const defs = artwork ? `<svg width="0" height="0" aria-hidden="true" style="position:absolute"><defs><image id="ef-artwork" href="${esc(artwork)}" width="${s.itemWidth}" height="${s.itemHeight}" preserveAspectRatio="xMidYMid ${s.fit === 'cover' ? 'slice' : 'meet'}"/></defs></svg>` : '';
  const pages = [];
  for (let offset = 0; offset < items.length; offset += perPage) {
    pages.push(`<section class="sheet">${items.slice(offset, offset + perPage).map((item, i) => `<div class="cell" style="left:${round(layout.originX + (i % columns) * (cellWidth + layout.gapX))}mm;top:${round(layout.originY + Math.floor(i / columns) * (cellHeight + layout.gapY))}mm">${s.cropMarks ? `<svg class="crop" viewBox="-2 -2 ${cellWidth + 4} ${cellHeight + 4}" aria-hidden="true">${[0, cellWidth].flatMap(x => [0, cellHeight].map(y => `<path d="M${x + (x ? .2 : -.2)} ${y}h${(x ? 1 : -1) * Math.min(1.5, layout.gapX / 2)} M${x} ${y + (y ? .2 : -.2)}v${(y ? 1 : -1) * Math.min(1.5, layout.gapY / 2)}"/>`)).join('')}</svg>` : ''}<div class="design">
      ${artwork ? `<svg class="artwork" viewBox="0 0 ${s.itemWidth} ${s.itemHeight}" aria-hidden="true"><use href="#ef-artwork"/></svg>` : ''}
      <div class="qr-mark">${svgs[offset + i]}${s.labels ? `<span>${esc(item.label)}</span>` : ''}</div>
    </div></div>`).join('')}</section>`);
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(event.name)} ${names[s.format]}</title><style>
    @page{size:${pageSize};margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#e7ece9;font-family:Arial,sans-serif}
    .sheet{position:relative;width:${width}mm;height:${height}mm;background:white;margin:12px auto;break-after:page;overflow:hidden}
    .sheet:last-child{break-after:auto}.cell{position:absolute;width:${cellWidth}mm;height:${cellHeight}mm;break-inside:avoid}
    .crop{position:absolute;left:-2mm;top:-2mm;width:${cellWidth + 4}mm;height:${cellHeight + 4}mm;fill:none;stroke:#444;stroke-width:.1}
    .design{position:absolute;left:50%;top:50%;width:${s.itemWidth}mm;height:${s.itemHeight}mm;transform:translate(-50%,-50%)${rotated ? ' rotate(90deg)' : ''};overflow:hidden;background:white;${s.cutLines ? 'outline:.15mm dashed #777;outline-offset:-.15mm;' : ''}}
    .artwork{position:absolute;inset:0;width:100%;height:100%;overflow:hidden}.qr-mark{position:absolute;left:${s.qrX}mm;top:${s.qrY}mm;width:${s.size}mm;height:${s.size + (s.labels ? 6 : 0)}mm;background:white;text-align:center}
    .qr-mark>svg{display:block;width:${s.size}mm;height:${s.size}mm}.qr-mark>span{display:block;font-size:9pt;line-height:6mm;color:black;white-space:nowrap;overflow:hidden}
    @media print{html,body{background:white;width:${width}mm;print-color-adjust:exact;-webkit-print-color-adjust:exact}.sheet{margin:0;break-inside:avoid;page-break-inside:avoid}}
    </style></head><body>${defs}${pages.join('')}</body></html>`;
  return { html, layout, pages: pages.length };
}

async function readArtwork(file) {
  if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPG, or WebP image.');
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose an image smaller than 12 MB.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image(); image.src = url; await image.decode();
    if (!image.naturalWidth || image.naturalWidth * image.naturalHeight > 30_000_000) throw new Error('Choose an image with at most 30 million pixels.');
    let scale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    for (let attempt = 0; attempt < 10; attempt++) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const artwork = canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', .94);
      if (artwork.length <= MAX_ARTWORK_LENGTH) return { artwork, artworkName: file.name,
        artworkWidth: canvas.width, artworkHeight: canvas.height };
      scale *= .8;
    }
    throw new Error('This artwork is too complex to save. Try a smaller image or JPG.');
  } catch (error) {
    throw new Error(error.message || 'The image could not be read. Try another file.');
  } finally { URL.revokeObjectURL(url); }
}

export function openPrintDesigner(event, items, onPrint, { svgFor, canSave = false, archive = null } = {}) {
  if (!items.length) return;
  const priorFocus = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.className = 'ef-qr-print-dialog';
  dialog.innerHTML = `<div class="ef-qr-print-head"><div><h2>Design &amp; print</h2><p>${(archive?.total ?? items.length).toLocaleString()} codes · ${esc(event.name)}</p></div><button type="button" data-close aria-label="Close print designer">Close</button></div>
    <div class="ef-qr-template-bar"><label>Print format<select data-format><option value="qr">QR only</option><option value="wristband">Wristband</option><option value="card">ID card</option></select></label>
      ${canSave ? '<button type="button" data-save disabled>Save design for event</button>' : '<span>Saved event designs are available here.</span>'}
      <button type="button" data-reload>Reload saved designs</button><span data-template-status role="status">Loading saved designs…</span></div>
    <form class="ef-qr-designer-form">
      <fieldset class="ef-qr-art-controls"><legend>Design</legend><div class="ef-qr-print-options">
        <label>Width (mm)<input name="itemWidth" type="number" min="12" max="420" step="0.1" required></label>
        <label>Height (mm)<input name="itemHeight" type="number" min="12" max="420" step="0.1" required></label>
        <label>Artwork<input name="artworkFile" type="file" accept="image/png,image/jpeg,image/webp"></label>
        <label>Artwork fit<select name="fit"><option value="contain">Fit entire image</option><option value="cover">Fill design (crop)</option></select></label>
        <button type="button" data-remove-art>Remove artwork</button>
      </div><p data-artwork-info class="ef-qr-print-help"></p></fieldset>
      <fieldset><legend>QR placement</legend><div class="ef-qr-print-options">
        <label>QR size (mm)<input name="size" type="number" min="12" max="150" step="0.1" required></label>
        <label data-position>Left (mm)<input name="qrX" type="number" min="0" max="420" step="0.01" required></label>
        <label data-position>Top (mm)<input name="qrY" type="number" min="0" max="420" step="0.01" required></label>
        <label class="ef-qr-check"><input name="labels" type="checkbox"> Readable QR number</label>
      </div></fieldset>
      <div class="ef-qr-design-editor" hidden><p>Drag the QR onto your artwork, or focus it and use arrow keys (Shift moves 5 mm). Positions are measured from the top-left edge.</p>
        <div class="ef-qr-design-surface"><img alt="Uploaded design artwork" hidden><button type="button" class="ef-qr-anchor" aria-label="QR position. Use arrow keys to move within the design."></button></div>
      </div>
      <fieldset><legend>Sheet arrangement</legend><div class="ef-qr-print-options">
        <button type="button" data-best-fit="fixed">Best fit — keep size</button>
        <button type="button" data-best-fit="resize">Best fit — adjust size</button>
        <label>Minimum QR for auto-sizing (mm)<input data-min-qr type="number" min="12" max="150" step="0.1" value="12"></label>
        <button type="button" data-undo-fit disabled>Undo best fit</button>
        <label>Paper<select name="paper"><option>A4</option><option>A3</option><option>A5</option><option>Custom</option></select></label>
        <label data-custom-paper>Paper width (mm)<input name="paperWidth" type="number" min="50" max="1000" step="0.1"></label>
        <label data-custom-paper>Paper height (mm)<input name="paperHeight" type="number" min="50" max="1000" step="0.1"></label>
        <label>Orientation<select name="orientation"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
        <label>Margins (mm)<input name="margin" type="number" min="5" max="40" step="0.1" required></label>
        <label>Spacing (mm)<input name="gap" type="number" min="0" max="30" step="0.1" required></label>
        <label class="ef-qr-check"><input name="autoRotate" type="checkbox"> Rotate items for best fit</label>
        <label class="ef-qr-check"><input name="cutLines" type="checkbox"> Cutting guides</label>
        <label class="ef-qr-check"><input name="cropMarks" type="checkbox"> Corner crop marks</label>
        <label class="ef-qr-check"><input name="centerSheet" type="checkbox"> Center grid on sheet</label>
        <label class="ef-qr-check"><input name="advancedLayout" type="checkbox"> Separate edge margins and spacing</label>
        ${[['marginTop', 'Top margin'], ['marginBottom', 'Bottom margin'], ['marginLeft', 'Left margin'], ['marginRight', 'Right margin'], ['gapX', 'Horizontal gap'], ['gapY', 'Vertical gap']].map(([key, label]) => `<label data-advanced-layout>${label} (mm)<input name="${key}" type="number" min="0" max="${key.startsWith('gap') ? 30 : 100}" step="0.1"></label>`).join('')}
      </div><p class="ef-qr-print-help">Keep size compares paper orientation and item rotation at your entered dimensions. Adjust size also scales the design and QR down, keeping the largest size that achieves the highest count above your minimum QR size. Both respect your margins and spacing.</p></fieldset>
    </form>
    <label class="ef-qr-check"><input type="checkbox" data-test-sheet> Test sheet with sample QRs (cannot check in visitors)</label>
    <p data-summary role="status"></p><p data-printer-settings class="ef-qr-print-help"></p><p class="ef-qr-print-help">Print / Save PDF opens an exact-size PDF in a new tab. Use its Print or Download control. Each preview sheet becomes one PDF page, with the artwork embedded. Printer drivers can still scale the finished PDF; select Actual size.</p>
    ${archive ? `<p>Full export: <strong>${archive.total.toLocaleString()} codes</strong>. Preview shows the first ${items.length}; the ZIP includes the whole chosen batch. Keep this tab open until the download is ready.</p>
      <label>Approximate codes per PDF<select data-part-size><option>500</option><option selected>1000</option><option>2500</option><option>5000</option></select></label><p>Files split at full-sheet boundaries. The last file may have a partial sheet.</p><progress data-export-progress value="0" max="${archive.total}" hidden></progress><p data-export-status role="status"></p>` : ''}
    <iframe title="Print sheet preview" sandbox="allow-same-origin allow-modals"></iframe>
    <div class="ef-qr-print-actions"><span data-error role="alert"></span>${archive ? '<button type="button" data-archive disabled>Download full ZIP</button><button type="button" data-cancel-export hidden>Cancel export</button>' : ''}<button type="button" data-print disabled>Print / Save PDF</button></div>`;
  document.body.append(dialog); dialog.showModal();
  const form = dialog.querySelector('form');
  const formatInput = dialog.querySelector('[data-format]');
  const frame = dialog.querySelector('iframe');
  const printButton = dialog.querySelector('[data-print]');
  const testSheet = dialog.querySelector('[data-test-sheet]');
  const saveButton = dialog.querySelector('[data-save]');
  const error = dialog.querySelector('[data-error]');
  const status = dialog.querySelector('[data-template-status]');
  const surface = dialog.querySelector('.ef-qr-design-surface');
  const anchor = dialog.querySelector('.ef-qr-anchor');
  const background = surface.querySelector('img');
  const drafts = Object.fromEntries(Object.keys(names).map(key => [key, defaultPrintTemplate(key)]));
  const saved = new Map();
  const touched = new Set();
  const svgs = items.map(item => svgFor(item.token));
  const path = `/api/events/${encodeURIComponent(event.slug)}/qrs/templates`;
  let format = 'qr', ready = false, busy = false, loading = true, saving = false, uploading = false;
  let previewVersion = 0, debounce, drag = null, uploadVersion = 0, loadVersion = 0;
  const decodedArtwork = new Map();
  const current = () => drafts[format];
  const beforeFit = new Map();
  let exportController = null;
  const numericFields = ['size', 'itemWidth', 'itemHeight', 'qrX', 'qrY', 'margin', 'gap', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'gapX', 'gapY', 'paperWidth', 'paperHeight'];
  const booleanFields = ['labels', 'cutLines', 'autoRotate', 'cropMarks', 'centerSheet', 'advancedLayout'];
  function layoutControls() {
    for (const label of form.querySelectorAll('[data-advanced-layout]')) label.hidden = !current().advancedLayout;
    for (const label of form.querySelectorAll('[data-custom-paper]')) label.hidden = current().paper !== 'Custom';
    form.elements.margin.disabled = form.elements.gap.disabled = current().advancedLayout;
  }
  function buttons() {
    printButton.disabled = !ready || busy || uploading || loading;
    printButton.hidden = !!archive && !testSheet.checked;
    if (archive) dialog.querySelector('[data-archive]').disabled = !ready || busy || uploading || loading || testSheet.checked;
    if (saveButton) saveButton.disabled = loading || saving || uploading || busy;
    dialog.querySelector('[data-reload]').disabled = loading || saving || uploading || busy;
  }
  function readFields() {
    const s = current();
    for (const key of numericFields) s[key] = Number(form.elements[key].value);
    for (const key of booleanFields) s[key] = form.elements[key].checked;
    s.paper = form.elements.paper.value; s.landscape = form.elements.orientation.value === 'landscape'; s.fit = form.elements.fit.value;
    return s;
  }
  function writeFields() {
    const s = current(); formatInput.value = format;
    dialog.querySelector('[data-undo-fit]').disabled = !beforeFit.has(format);
    for (const key of numericFields) form.elements[key].value = s[key];
    for (const key of booleanFields) form.elements[key].checked = s[key];
    form.elements.paper.value = s.paper; form.elements.orientation.value = s.landscape ? 'landscape' : 'portrait'; form.elements.fit.value = s.fit;
    dialog.querySelector('.ef-qr-art-controls').hidden = format === 'qr';
    for (const label of dialog.querySelectorAll('[data-position]')) label.hidden = format === 'qr';
    dialog.querySelector('.ef-qr-design-editor').hidden = format === 'qr';
    form.elements.autoRotate.disabled = format === 'qr';
    layoutControls(); updateEditor(); preview();
  }
  function updateEditor() {
    const s = current();
    if (format === 'qr') return;
    if (![s.itemWidth, s.itemHeight, s.size, s.qrX, s.qrY].every(Number.isFinite) || s.itemWidth < 12 || s.itemHeight < 12) return;
    surface.style.aspectRatio = `${s.itemWidth} / ${s.itemHeight}`;
    background.hidden = !s.artwork;
    if (s.artwork && background.getAttribute('src') !== s.artwork) background.src = s.artwork;
    background.style.objectFit = s.fit;
    anchor.style.left = `${s.qrX / s.itemWidth * 100}%`; anchor.style.top = `${s.qrY / s.itemHeight * 100}%`;
    anchor.style.width = `${s.size / s.itemWidth * 100}%`;
    anchor.style.height = `${(s.size + (s.labels ? 6 : 0)) / s.itemHeight * 100}%`;
    anchor.innerHTML = svgs[0] + (s.labels ? `<span>${esc(items[0].label)}</span>` : '');
    anchor.querySelector('svg').style.height = `${s.size / (s.size + (s.labels ? 6 : 0)) * 100}%`;
    anchor.style.fontSize = `${surface.clientWidth / s.itemWidth * 3.175}px`;
    const info = dialog.querySelector('[data-artwork-info]');
    if (s.artwork && s.artworkWidth && s.artworkHeight) {
      const scale = Math[s.fit === 'cover' ? 'max' : 'min'](s.itemWidth / s.artworkWidth, s.itemHeight / s.artworkHeight);
      const dpi = Math.round(25.4 / scale);
      info.textContent = `${s.artworkName || 'Artwork'} · ${s.artworkWidth} × ${s.artworkHeight} px · about ${dpi} DPI at this size.${dpi < 150 ? ' A higher-resolution image will print more clearly.' : ''}`;
    } else info.textContent = 'PNG, JPG, or WebP up to 12 MB. Fit keeps the full image; Fill crops it to the design dimensions.';
  }
  function preview() {
    clearTimeout(debounce);
    const version = ++previewVersion;
    ready = false; buttons(); error.textContent = '';
    try {
      const testCount = testSheet.checked ? sheetLayout(current()).perPage : 0;
      const previewItems = testSheet.checked ? Array.from({ length: testCount }, (_, i) => ({ label: `SAMPLE-${i + 1}` })) : items;
      const previewSvgs = testSheet.checked ? previewItems.map(() => svgFor('SAMPLE-NOT-VALID-FOR-ENTRY')) : svgs;
      const output = renderPrintDocument(event, previewItems, current(), previewSvgs);
      const { columns, rows, perPage, rotated, utilization } = output.layout;
      dialog.querySelector('[data-summary]').textContent = `${names[format]} · ${columns} columns × ${rows} rows · ${perPage} per sheet · ${output.pages} sheet${output.pages === 1 ? '' : 's'}${rotated ? ' · Items rotated 90° for best fit' : ''}`;
      const artwork = current().format !== 'qr' ? current().artwork : '';
      dialog.querySelector('[data-summary]').textContent += ` · ${utilization}% of each full sheet used · ${previewItems.length % perPage || perPage} on final sheet${testSheet.checked ? ' · SAMPLE CODES ONLY' : ''}`;
      const actual = normalizePrintTemplate(current());
      dialog.querySelector('[data-printer-settings]').textContent = `In the print dialog choose ${actual.paper === 'Custom' ? `${output.layout.width} × ${output.layout.height} mm` : actual.paper}, ${actual.landscape ? 'Landscape' : 'Portrait'}, Margins: None, Scale: 100% / Actual size, Pages per sheet: 1, and turn off headers and footers. The sheet already includes your chosen margins.`;
      dialog.querySelector('[data-summary]').textContent += ` · Printed size: ${actual.itemWidth} × ${actual.itemHeight} mm · QR: ${actual.size} mm`;
      if (archive && !testSheet.checked) dialog.querySelector('[data-summary]').textContent = `Preview of first ${items.length} codes. Full batch: about ${Math.ceil(archive.total / perPage).toLocaleString()} sheets. ` + dialog.querySelector('[data-summary]').textContent;
      printButton.textContent = testSheet.checked ? 'Print test sheet / Save PDF' : 'Print / Save PDF';
      frame.onload = async () => {
        if (version !== previewVersion || !dialog.isConnected || frame.contentDocument?.querySelector('meta[name=ef-preview-version]')?.content !== String(version)) return;
        try {
          if (artwork) {
            if (!decodedArtwork.has(artwork)) {
              const image = new Image(); image.src = artwork;
              decodedArtwork.set(artwork, image.decode());
            }
            await decodedArtwork.get(artwork);
          }
          if (version === previewVersion && dialog.isConnected) { ready = true; buttons(); }
        } catch { error.textContent = 'The artwork could not be decoded. Remove it or upload a valid image before printing.'; }
      };
      frame.srcdoc = output.html.replace('<head>', `<head><meta name="ef-preview-version" content="${version}">`);
      frame.hidden = false;
    } catch (failure) {
      error.textContent = failure.message;
      dialog.querySelector('[data-summary]').textContent = 'Adjust the design to create a printable sheet.';
      frame.hidden = true;
    }
  }
  function edited() {
    touched.add(format); status.textContent = 'Unsaved design changes';
    readFields(); layoutControls(); updateEditor(); ready = false; ++previewVersion; buttons();
    clearTimeout(debounce); debounce = setTimeout(preview, 180);
  }
  async function loadTemplates(reload = false) {
    const version = ++loadVersion;
    loading = true; buttons();
    if (reload) { form.inert = true; formatInput.disabled = true; }
    try {
      const result = await request(path);
      if (version !== loadVersion || !dialog.isConnected) return;
      saved.clear();
      if (reload) for (const key of Object.keys(names)) drafts[key] = defaultPrintTemplate(key);
      for (const record of result.templates) {
        const settings = normalizePrintTemplate(record.settings);
        saved.set(record.format, { ...record, settings });
        if (reload || !touched.has(record.format)) drafts[record.format] = { ...settings };
      }
      if (reload) touched.clear();
      if (!touched.size && result.templates.length) format = result.templates[0].format;
      status.textContent = touched.size ? 'Saved designs loaded; your edits are kept.' : result.templates.length ? 'Saved event designs loaded.' : 'No saved designs yet.';
      writeFields();
    } catch (failure) { status.textContent = failure.message; }
    finally { if (version === loadVersion) { loading = false; form.inert = false; formatInput.disabled = false; buttons(); } }
  }
  formatInput.onchange = () => {
    readFields(); format = formatInput.value; uploadVersion++; uploading = false;
    form.elements.artworkFile.value = ''; status.textContent = touched.has(format) ? 'Unsaved design changes' : saved.has(format) ? 'Saved event design' : 'Default design';
    writeFields(); buttons();
  };
  form.onsubmit = e => e.preventDefault();
  for (const button of dialog.querySelectorAll('[data-best-fit]')) button.onclick = () => {
    try {
      const before = { ...readFields() };
      const resize = button.dataset.bestFit === 'resize';
      const result = bestFitTemplate(before, { resize, minQrSize: resize ? Number(dialog.querySelector('[data-min-qr]').value) : 12 });
      beforeFit.set(format, before); drafts[format] = result.settings;
      touched.add(format); status.textContent = 'Best fit applied. Review the printed dimensions before saving or printing.';
      writeFields();
    } catch (failure) { error.textContent = failure.message; }
  };
  dialog.querySelector('[data-undo-fit]').onclick = () => {
    if (!beforeFit.has(format)) return;
    drafts[format] = beforeFit.get(format); beforeFit.delete(format); touched.add(format);
    status.textContent = 'Previous dimensions restored.'; writeFields();
  };
  testSheet.onchange = preview;
  form.addEventListener('input', e => { if (e.target.name !== 'artworkFile') edited(); });
  form.elements.artworkFile.onchange = async () => {
    const file = form.elements.artworkFile.files[0];
    if (!file) return;
    const version = ++uploadVersion, targetFormat = format;
    uploading = true; buttons(); error.textContent = ''; status.textContent = 'Preparing artwork…';
    try {
      const artwork = await readArtwork(file);
      if (version !== uploadVersion || !dialog.isConnected) return;
      Object.assign(drafts[targetFormat], artwork); edited();
    } catch (failure) { if (version === uploadVersion) { error.textContent = failure.message; status.textContent = 'Artwork could not be loaded.'; } }
    finally { if (version === uploadVersion) { uploading = false; buttons(); } }
  };
  dialog.querySelector('[data-remove-art]').onclick = () => {
    uploadVersion++; uploading = false;
    Object.assign(current(), { artwork: '', artworkName: '', artworkWidth: 0, artworkHeight: 0 });
    form.elements.artworkFile.value = ''; edited();
  };
  function moveQr(x, y) {
    const s = current();
    s.qrX = round(Math.min(Math.max(0, s.itemWidth - s.size), Math.max(0, x)));
    s.qrY = round(Math.min(Math.max(0, s.itemHeight - s.size - (s.labels ? 6 : 0)), Math.max(0, y)));
    form.elements.qrX.value = s.qrX; form.elements.qrY.value = s.qrY; edited();
  }
  anchor.onpointerdown = e => {
    if (e.button !== 0) return;
    anchor.focus(); anchor.setPointerCapture(e.pointerId);
    const rect = surface.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, left: current().qrX, top: current().qrY, rect };
    e.preventDefault();
  };
  anchor.onpointermove = e => {
    if (!drag) return;
    moveQr(drag.left + (e.clientX - drag.x) / drag.rect.width * current().itemWidth,
      drag.top + (e.clientY - drag.y) / drag.rect.height * current().itemHeight);
  };
  anchor.onpointerup = anchor.onpointercancel = () => { drag = null; };
  anchor.onkeydown = e => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault(); const step = e.shiftKey ? 5 : 1;
    moveQr(current().qrX + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0),
      current().qrY + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0));
  };
  const observer = new ResizeObserver(updateEditor); observer.observe(surface);
  if (saveButton) saveButton.onclick = async () => {
    if (loading || uploading || saving) return;
    saving = true; buttons(); error.textContent = '';
    try {
      const settings = normalizePrintTemplate(readFields());
      sheetLayout(settings);
      const before = JSON.stringify(current());
      const result = await request(path, 'PATCH', { settings, revision: saved.get(format)?.revision || 0 });
      saved.set(result.template.format, result.template);
      if (JSON.stringify(drafts[settings.format]) === before) { drafts[settings.format] = { ...settings }; touched.delete(settings.format); }
      status.textContent = `${names[settings.format]} saved for this event and its check-in desks.`;
    } catch (failure) { error.textContent = failure.message; }
    finally { saving = false; buttons(); }
  };
  dialog.querySelector('[data-reload]').onclick = () => {
    if (!touched.size || confirm('Replace your unsaved edits with the saved event designs?')) void loadTemplates(true);
  };
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  if (archive) {
    const progress = dialog.querySelector('[data-export-progress]'), exportStatus = dialog.querySelector('[data-export-status]');
    dialog.querySelector('[data-cancel-export]').onclick = () => exportController?.abort();
    dialog.querySelector('[data-archive]').onclick = async () => {
      if (!ready || busy || uploading || loading || testSheet.checked) return;
      exportController = new AbortController(); busy = true; buttons(); error.textContent = '';
      const warnBeforeLeaving = e => { e.preventDefault(); e.returnValue = ''; };
      window.addEventListener('beforeunload', warnBeforeLeaving);
      form.inert = true; formatInput.disabled = true; testSheet.disabled = true;
      dialog.querySelector('[data-part-size]').disabled = true;
      dialog.querySelector('[data-cancel-export]').hidden = false; progress.hidden = false;
      dialog.querySelector('[data-zip-download]')?.remove();
      try {
        const { createBatchArchive } = await import('./qr-archive.js');
        const result = await createBatchArchive({ ...archive, event, settings: { ...current() }, signal: exportController.signal,
          targetPerFile: Number(dialog.querySelector('[data-part-size]').value),
          onProgress: update => { progress.max = Math.max(1, update.total); progress.value = update.processed;
            exportStatus.textContent = `${update.processed.toLocaleString()} / ${update.total.toLocaleString()} codes · ${update.message}`; } });
        exportController.signal.throwIfAborted();
        const url = URL.createObjectURL(result.blob), link = document.createElement('a');
        link.dataset.zipDownload = ''; link.href = url; link.download = `eventflow-${format}-full-batch.zip`;
        link.textContent = 'Download ZIP again'; dialog.querySelector('.ef-qr-print-actions').append(link); link.click();
        setTimeout(() => URL.revokeObjectURL(url), 600000);
        exportStatus.textContent = `Ready: ${result.count.toLocaleString()} codes in ${result.files} PDFs and a manifest, packaged in one ZIP.`;
        try { await archive.onComplete?.(); } catch { /* The download is ready even if inventory refresh fails. */ }
      } catch (failure) {
        if (failure.name === 'AbortError') exportStatus.textContent = 'Export cancelled. No ZIP downloaded. Already prepared parts may be recorded in print-request counts.';
        else { error.textContent = failure.message; exportStatus.textContent = 'Export stopped. Retry after resolving the error; existing QR codes are reused.'; }
      } finally {
        window.removeEventListener('beforeunload', warnBeforeLeaving);
        exportController = null; busy = false; form.inert = false; formatInput.disabled = false; testSheet.disabled = false;
        dialog.querySelector('[data-part-size]').disabled = false; dialog.querySelector('[data-cancel-export]').hidden = true; buttons();
      }
    };
  }
  printButton.onclick = async () => {
    if (!ready || busy || uploading || loading) return;
    const version = previewVersion;
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.opener = null;
      printWindow.document.title = 'Preparing EventFlow print sheets';
      printWindow.document.body.textContent = 'Preparing your exact-size PDF…';
    }
    busy = true; buttons(); error.textContent = '';
    try {
      const { createPrintPdf } = await import('./qr-pdf.js');
      const settings = normalizePrintTemplate(current());
      const printItems = testSheet.checked ? Array.from({ length: sheetLayout(settings).perPage }, (_, i) => ({
        label: `SAMPLE-${i + 1}`, token: 'SAMPLE-NOT-VALID-FOR-ENTRY' })) : items;
      const result = await createPrintPdf(event, printItems, settings);
      if (!dialog.isConnected || version !== previewVersion) throw new Error('The design changed. Review the new preview before printing.');
      if (!testSheet.checked) await onPrint?.(crypto.randomUUID());
      if (!dialog.isConnected || version !== previewVersion) throw new Error('The design changed. Review the new preview before printing.');
      const url = URL.createObjectURL(new Blob([result.bytes], { type: 'application/pdf' }));
      if (printWindow && !printWindow.closed) printWindow.location.replace(url);
      else {
        const link = document.createElement('a'); link.href = url; link.download = `eventflow-${settings.format}-print.pdf`; link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 600000);
      status.textContent = `${result.pages} exact-size PDF pages prepared. Print at Actual size using matching paper.`;
    } catch (failure) { printWindow?.close(); error.textContent = failure.message; }
    finally { busy = false; buttons(); }
  };
  dialog.addEventListener('close', () => {
    exportController?.abort();
    clearTimeout(debounce); observer.disconnect(); uploadVersion++; loadVersion++;
    dialog.remove(); priorFocus?.focus();
  }, { once: true });
  writeFields(); void loadTemplates();
}
