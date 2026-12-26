import qrcode from '/assets/vendor/qrcode-generator.mjs';
import { openPrintDesigner } from '/assets/qr-designer.js';
export { sheetLayout } from '/assets/qr-layout.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function api(path, method = 'GET', body) {
  const response = await fetch(path, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}

export function svgFor(token) {
  const qr = qrcode(0, 'M');
  qr.addData(token, 'Byte');
  qr.make();
  const count = qr.getModuleCount();
  const paths = [];
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) paths.push(`M${col + 4},${row + 4}h1v1h-1z`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${count + 8} ${count + 8}" role="img" aria-label="QR code" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${paths.join('')}" fill="black"/></svg>`;
}

export function openQrPrint(event, items, onPrint, options = {}) {
  return openPrintDesigner(event, items, onPrint, { ...options, svgFor });
}

export async function mountQrInventory(root, initialEvent, onUpdated) {
  let event = initialEvent;
  let offset = 0;
  let filter = '';
  let query = '';
  let data = { items: [], counts: {}, total: 0 };
  let batches = [];
  let exportBatch = '';
  let busy = false;
  let message = '';
  let error = '';
  let generation;
  let version = 0;
  const selected = new Map();
  const path = `/api/events/${encodeURIComponent(event.slug)}`;
  function render() {
    if (!root.isConnected) return;
    const counts = data.counts;
    root.innerHTML = `<section class="card card-pad ef-qr-settings">
      <form data-qr-form="toggle"><label class="toggle-row"><span><strong>Enable prebuilt QRs</strong><small>Link a physical QR tag before confirming a visitor’s first check-in. Assigned tags remain usable when disabled.</small></span><input name="enabled" type="checkbox" ${event.prebuiltQrEnabled ? 'checked' : ''}></label><button class="btn btn-primary" type="submit" ${busy ? 'disabled' : ''}>Save setting</button></form>
      <form data-qr-form="generate"><label class="field-label">Number of QRs<input name="count" type="number" min="1" max="30000" value="${generation?.count || 30000}" required ${busy ? 'disabled' : ''}></label><button class="btn btn-primary" type="submit" ${busy || !event.prebuiltQrEnabled ? 'disabled' : ''}>${generation ? 'Retry generation' : 'Generate QRs'}</button><small>Up to 30,000 per batch. Generated codes contain no visitor details.</small></form>
    </section><p class="ef-qr-feedback" role="status">${escape(message)}</p><p class="ef-qr-error" role="alert">${escape(error)}</p>
    <div class="ef-qr-counts"><span><b>${counts.available || 0}</b> Available</span><span><b>${counts.assigned || 0}</b> Assigned</span><span><b>${counts.void || 0}</b> Void</span></div>
    <section class="card card-pad">
      <form class="toolbar" data-qr-form="filter"><input name="q" aria-label="Find QR or visitor" placeholder="QR number or visitor name" value="${escape(query)}"><select name="status" aria-label="QR status">${[['', 'All statuses'], ['available', 'Available'], ['assigned', 'Assigned'], ['void', 'Void']].map(([v, label]) => `<option value="${v}" ${v === filter ? 'selected' : ''}>${label}</option>`).join('')}</select><button class="btn btn-outline" ${busy ? 'disabled' : ''}>Filter</button></form>
      <div class="toolbar"><button type="button" class="btn btn-outline" data-qr-action="page" ${busy ? 'disabled' : ''}>Select this page</button><button type="button" class="btn btn-outline" data-qr-action="clear">Clear selection</button><button type="button" class="btn btn-primary" data-qr-action="print" ${!selected.size || busy ? 'disabled' : ''}>Print selected (${selected.size})</button></div>
      <div class="toolbar"><label>Full export <select data-export-batch ${busy ? 'disabled' : ''}><option value="">All generation batches</option>${batches.map(batch => `<option value="${escape(batch.id)}" ${exportBatch === batch.id ? 'selected' : ''}>QR-${batch.first} to QR-${batch.last} (${batch.printable} printable)</option>`).join('')}</select></label><button type="button" class="btn btn-primary" data-qr-action="archive" ${busy || !batches.some(b => b.printable) ? 'disabled' : ''}>Download full batch ZIP</button><small>Exports all non-void codes in the chosen batch, independently of table filters or selection.</small></div>
      <form class="toolbar" data-qr-form="range"><label>From QR number <input name="from" type="number" min="1" value="1" required></label><label>To <input name="to" type="number" min="1" value="500" required></label><button class="btn btn-outline" ${busy ? 'disabled' : ''}>Select range</button><small>Print in batches of up to 500 codes.</small></form>
      <div class="ef-qr-table"><table><thead><tr><th>Select</th><th>QR number</th><th>Status</th><th>Visitor</th><th>Print requests</th><th></th></tr></thead><tbody>
      ${data.items.map(item => `<tr><td><input type="checkbox" aria-label="Select ${item.label}" data-qr-select="${item.token}" ${selected.has(item.token) ? 'checked' : ''} ${item.status === 'void' || busy ? 'disabled' : ''}></td><td>${item.label}</td><td>${escape(item.status)}</td><td>${escape(item.visitorName || 'Unassigned')}</td><td>${item.printCount}</td><td>${item.status === 'available' ? `<button class="btn btn-clear" type="button" data-qr-void="${item.token}" ${busy ? 'disabled' : ''}>Void</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6">No QR codes found. Enable this feature and generate your first batch.</td></tr>'}
      </tbody></table></div><div class="toolbar"><span>${data.total} matching codes · Page ${Math.floor(offset / 50) + 1}</span><button class="btn btn-outline" type="button" data-qr-action="prev" ${!offset || busy ? 'disabled' : ''}>Previous</button><button class="btn btn-outline" type="button" data-qr-action="next" ${offset + 50 >= data.total || busy ? 'disabled' : ''}>Next</button></div>
      <p>Print requests record opening the print dialog, not successful physical printing. Void codes cannot be assigned or printed.</p>
    </section>`;
  }
  async function load() {
    const requestVersion = ++version;
    const [result, batchResult] = await Promise.all([api(`${path}/qrs?${new URLSearchParams({ offset, status: filter, q: query })}`), api(`${path}/qrs/batches`)]);
    if (requestVersion === version) { data = result; batches = batchResult.batches; }
  }
  async function work(task) {
    if (busy) return;
    busy = true; error = ''; render();
    try { await task(); } catch (failure) { error = failure.message; }
    finally { busy = false; render(); }
  }
  root.addEventListener('submit', e => {
    const form = e.target.closest('[data-qr-form]');
    if (!form) return;
    e.preventDefault();
    const values = new FormData(form);
    void work(async () => {
      if (form.dataset.qrForm === 'toggle') {
        const result = await api(path, 'PATCH', { prebuiltQrEnabled: values.has('enabled') });
        event = result.event; onUpdated(event); message = 'QR setting saved.';
      }
      if (form.dataset.qrForm === 'generate') {
        const count = Number(values.get('count'));
        if (!generation || generation.count !== count) generation = { count, batchId: crypto.randomUUID() };
        message = `Generating ${count.toLocaleString()} unique codes…`; render();
        const result = await api(`${path}/qrs`, 'POST', generation);
        generation = null; message = `${result.generated.toLocaleString()} QR codes ready.`; await load();
      }
      if (form.dataset.qrForm === 'filter') { query = values.get('q'); filter = values.get('status'); offset = 0; await load(); }
      if (form.dataset.qrForm === 'range') {
        const result = await api(`${path}/qrs/selection?${new URLSearchParams({ from: values.get('from'), to: values.get('to') })}`);
        selected.clear(); for (const item of result.items) selected.set(item.token, item);
        message = `${selected.size} non-void codes selected.`;
      }
    });
  });
  root.addEventListener('change', e => {
    if (e.target.matches('[data-export-batch]')) { exportBatch = e.target.value; return; }
    const token = e.target.dataset.qrSelect;
    if (!token) return;
    if (e.target.checked && selected.size < 500) selected.set(token, data.items.find(item => item.token === token));
    else { selected.delete(token); if (e.target.checked) error = 'Select up to 500 codes per print job.'; }
    render();
  });
  root.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button || busy) return;
    const action = button.dataset.qrAction;
    if (action === 'clear') { selected.clear(); render(); }
    if (action === 'page') { for (const item of data.items) if (item.status !== 'void' && selected.size < 500) selected.set(item.token, item); render(); }
    if (action === 'prev' || action === 'next') void work(async () => { offset = Math.max(0, offset + (action === 'next' ? 50 : -50)); await load(); });
    if (action === 'print') {
      const items = [...selected.values()].sort((a, b) => a.number - b.number);
      openQrPrint(event, items, async jobId => {
        await api(`${path}/qrs/print`, 'POST', { tokens: items.map(item => item.token), jobId });
        await load(); render();
      }, { canSave: true });
    }
    if (action === 'archive') void work(async () => {
      const batch = exportBatch;
      const initial = await api(`${path}/qrs/export?${new URLSearchParams({ batch })}`);
      if (!initial.items.length) throw new Error('This batch has no printable QR codes.');
      openQrPrint(event, initial.items.slice(0, 50), null, { canSave: true, archive: {
        total: initial.total,
        loadPage: async ({ after, signal }) => {
          const response = await fetch(`${path}/qrs/export?${new URLSearchParams({ batch, after, through: initial.through })}`, { cache: 'no-store', signal });
          const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Could not load export codes.'); return result;
        },
        recordPrint: async (items, jobId, signal) => {
          const response = await fetch(`${path}/qrs/print`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId, tokens: items.map(item => item.token) }) });
          if (!response.ok) throw new Error((await response.json()).error || 'Could not record the print export.');
        },
        onComplete: async () => { await load(); render(); },
      } });
    });
    if (button.dataset.qrVoid && confirm('Void this unassigned QR? It will no longer be usable.')) {
      const token = button.dataset.qrVoid;
      void work(async () => { await api(`${path}/qrs/${encodeURIComponent(token)}`, 'PATCH', {}); selected.delete(token); await load(); message = 'QR voided.'; });
    }
  });
  render();
  await work(load);
}
