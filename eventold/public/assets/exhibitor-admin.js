import { api, esc, fieldsHtml } from './exhibitor-ui.js';

const types = ['text', 'tel', 'email', 'number', 'select', 'radio', 'checkbox', 'textarea', 'date'];
const locked = ['name', 'organization', 'email'];
export async function mountExhibitorAdmin(root, initialEvent, onUpdated) {
  let event = initialEvent, fields = structuredClone(event.exhibitorFields), offset = 0, query = '', filter = '', rows = [], total = 0;
  let busy = false, notice = '', error = '', selected = '', editorOpen = false;
  let privacy = event.exhibitorPrivacy;
  const endpoint = `/api/events/${encodeURIComponent(event.slug)}`;
  const publicLink = new URL('/exhibit/' + encodeURIComponent(event.slug), location.origin).href;
  function render() {
    if (!root.isConnected) return;
    const record = rows.find(r => r.id === selected);
    root.classList.add('ex-admin');
    root.innerHTML = `<section class="card card-pad"><h2>Exhibitor access</h2><form data-ex-form="settings" class="ex-form">
      <label class="ex-check"><input type="checkbox" name="enabled" ${event.exhibitorsEnabled ? 'checked' : ''}>Enable exhibitors for this event</label>
      <label class="ex-check"><input type="checkbox" name="approval" ${event.exhibitorApprovalRequired ? 'checked' : ''}>Require organizer approval for new applications</label>
      <label class="ex-check"><input type="checkbox" name="contacts" ${event.exhibitorShareContacts ? 'checked' : ''}>Allow exhibitors to collect email and mobile details with visitor consent</label>
      <p>Exhibitors only see visitors scanned at their own stall. Contact sharing is off by default. Changing approval settings affects new applications.</p>
      <button class="btn btn-primary" ${busy ? 'disabled' : ''}>Save settings</button></form>
      <div class="ex-links"><label>Exhibitor registration link<input readonly value="${esc(publicLink)}"></label><button type="button" class="btn btn-outline" data-ex-action="copy">Copy link</button><a href="${esc(publicLink)}" target="_blank" rel="noopener">Preview registration</a><a href="/exhibitor" target="_blank" rel="noopener">Exhibitor sign in</a></div>
    </section><p class="ex-success" role="status">${esc(notice)}</p><p class="ex-error" role="alert">${esc(error)}</p>
    <details class="card card-pad" data-ex-builder ${editorOpen ? 'open' : ''}><summary><strong>Edit exhibitor registration form</strong></summary>
      <p>Contact name, business name and account email are required. Username and consent are included automatically.</p><form data-ex-form="fields">
      <div class="ex-builder">${fields.map((field, index) => `<div class="ex-builder-row" data-ex-row="${index}">
        <label>Label<input data-ex-field="label" value="${esc(field.label)}" maxlength="100" required></label>
        <label>Type<select data-ex-field="type" ${locked.includes(field.key) ? 'disabled' : ''}>${types.map(type => `<option value="${type}" ${type === field.type ? 'selected' : ''}>${type}</option>`).join('')}</select></label>
        <label class="ex-check"><input data-ex-field="required" type="checkbox" ${field.required ? 'checked' : ''} ${locked.includes(field.key) ? 'disabled' : ''}>Required</label>
        <label>Choices (one per line)<textarea data-ex-field="options" ${!['select', 'radio', 'dropdown'].includes(field.type) ? 'disabled' : ''}>${esc((field.options || []).join('\n'))}</textarea></label>
        <div class="ex-actions"><button class="btn btn-outline" type="button" data-ex-up="${index}" ${!index ? 'disabled' : ''} aria-label="Move ${esc(field.label)} up">↑</button><button class="btn btn-outline" type="button" data-ex-down="${index}" ${index === fields.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(field.label)} down">↓</button><button class="btn btn-outline" type="button" data-ex-remove="${index}" ${locked.includes(field.key) ? 'disabled' : ''}>Remove</button></div>
      </div>`).join('')}</div><button class="btn btn-outline" type="button" data-ex-action="add" ${fields.length >= 40 ? 'disabled' : ''}>Add field</button>
      <label class="ex-privacy">Privacy notice<textarea name="exhibitorPrivacy" maxlength="3000" required>${esc(privacy)}</textarea></label>
      <div class="ex-actions"><button class="btn btn-primary" ${busy ? 'disabled' : ''}>Save registration form</button><button class="btn btn-outline" type="button" data-ex-action="preview">Preview fields</button></div><div data-ex-preview></div></form></details>
    <section class="card card-pad"><h2>Applications and stalls</h2><form class="ex-inline" data-ex-form="search"><label>Find exhibitor<input name="q" value="${esc(query)}" placeholder="Business, contact or email"></label><label>Status<select name="status">${['', 'pending', 'approved', 'rejected', 'suspended'].map(value => `<option value="${value}" ${value === filter ? 'selected' : ''}>${value || 'All'}</option>`).join('')}</select></label><button class="btn btn-outline" ${busy ? 'disabled' : ''}>Search</button></form>
      <div class="ex-table"><table><thead><tr><th>Business</th><th>Contact</th><th>Status</th><th>Stall</th><th>Account / email</th><th></th></tr></thead><tbody>${rows.map(row => `<tr><td>${esc(row.businessName)}</td><td>${esc(row.contactName)}<br>${esc(row.email)}</td><td>${esc(row.status)}</td><td>${esc(row.stall || 'Unassigned')}</td><td>${row.accountReady ? 'Ready' : 'Setup needed'}<br><small>${esc(row.emailStatus || 'No email sent')}</small></td><td><button class="btn btn-outline" type="button" data-ex-open="${row.id}">Manage</button></td></tr>`).join('') || '<tr><td colspan="6">No exhibitor applications found.</td></tr>'}</tbody></table></div>
      <div class="ex-actions"><span>${total} applications</span><button class="btn btn-outline" type="button" data-ex-action="prev" ${offset === 0 || busy ? 'disabled' : ''}>Previous</button><button class="btn btn-outline" type="button" data-ex-action="next" ${offset + 50 >= total || busy ? 'disabled' : ''}>Next</button><button class="btn btn-outline" type="button" data-ex-action="refresh" ${busy ? 'disabled' : ''}>Refresh</button></div>
    </section>
    ${record ? `<section class="card card-pad"><h2>${esc(record.businessName)}</h2><p>${esc(record.username)} · ${esc(record.email)} · ${record.emailVerified ? 'Email verified' : 'Email not verified yet'}</p>
      <div class="ex-record-fields">${Object.entries(record.values).map(([key, value]) => `<div><strong>${esc(event.exhibitorFields.find(f => f.key === key)?.label || key)}</strong><span>${esc(typeof value === 'boolean' ? value ? 'Yes' : 'No' : value)}</span></div>`).join('')}</div>
      <form data-ex-form="assignment" class="ex-form"><div class="ex-fields"><label>Status<select name="status">${['pending', 'approved', 'rejected', 'suspended'].map(value => `<option ${record.status === value ? 'selected' : ''}>${value}</option>`).join('')}</select></label><label>Stall number / name<input name="stall" value="${esc(record.stall)}" maxlength="80"></label><label>Rental from<input name="startsOn" type="date" value="${esc(record.startsOn)}"></label><label>Rental through<input name="endsOn" type="date" value="${esc(record.endsOn)}"></label></div>
      <p>Leave both dates empty to use the event dates. A stall assignment is required before scanning. Approved rentals cannot overlap for the same stall.</p>
      <button class="btn btn-primary" ${busy ? 'disabled' : ''}>Save assignment</button></form><button type="button" class="btn btn-outline" data-ex-action="invite" ${busy ? 'disabled' : ''}>Resend ${record.accountReady ? 'portal email' : 'password setup email'}</button></section>` : ''}`;
    root.querySelector('[data-ex-builder]').ontoggle = e => { editorOpen = e.target.open; };
  }
  async function load() {
    const data = await api(`${endpoint}/exhibitors?${new URLSearchParams({ offset, q: query, status: filter })}`);
    rows = data.exhibitors; total = data.total;
  }
  async function work(task) {
    if (busy) return; busy = true; error = ''; render();
    try { await task(); } catch (failure) { error = failure.message; }
    finally { busy = false; render(); }
  }
  root.addEventListener('input', e => {
    if (e.target.name === 'exhibitorPrivacy') privacy = e.target.value;
    const key = e.target.dataset.exField, row = e.target.closest('[data-ex-row]');
    if (!key || !row) return;
    const field = fields[Number(row.dataset.exRow)];
    field[key] = key === 'required' ? e.target.checked : key === 'options' ? e.target.value.split('\n').map(v => v.trim()).filter(Boolean) : e.target.value;
    if (key === 'type') render();
  });
  root.addEventListener('submit', e => {
    const form = e.target.closest('[data-ex-form]'); if (!form) return;
    e.preventDefault(); const values = Object.fromEntries(new FormData(form));
    void work(async () => {
      const kind = form.dataset.exForm;
      if (kind === 'settings' || kind === 'fields') {
        const body = kind === 'settings'
          ? { exhibitorsEnabled: 'enabled' in values, exhibitorApprovalRequired: 'approval' in values, exhibitorShareContacts: 'contacts' in values }
          : { exhibitorFields: fields, exhibitorPrivacy: privacy };
        const result = await api(endpoint, 'PATCH', body); event = result.event; onUpdated(event);
        if (kind === 'fields') { fields = structuredClone(event.exhibitorFields); privacy = event.exhibitorPrivacy; }
        notice = kind === 'fields' ? 'Exhibitor form saved.' : 'Exhibitor settings saved.';
      }
      if (kind === 'search') { query = values.q; filter = values.status; offset = 0; selected = ''; await load(); }
      if (kind === 'assignment') {
        const record = rows.find(row => row.id === selected);
        const result = await api(`${endpoint}/exhibitors/${selected}`, 'PATCH', { ...values, revision: record.revision });
        notice = 'Assignment saved.' + (result.emailStatus ? ` Status email: ${result.emailStatus}.` : ''); await load();
      }
    });
  });
  root.addEventListener('click', e => {
    const button = e.target.closest('button'); if (!button || busy) return;
    if (button.dataset.exOpen) { selected = button.dataset.exOpen; render(); return; }
    for (const [key, direction] of [['exUp', -1], ['exDown', 1]]) if (button.dataset[key] !== undefined) {
      const index = Number(button.dataset[key]); if (fields[index + direction]) [fields[index], fields[index + direction]] = [fields[index + direction], fields[index]]; render(); return;
    }
    if (button.dataset.exRemove !== undefined) { fields.splice(Number(button.dataset.exRemove), 1); render(); return; }
    const action = button.dataset.exAction;
    if (action === 'add') { fields.push({ key: 'field_' + crypto.randomUUID().slice(0, 8), label: 'New question', type: 'text', required: false, options: [] }); render(); }
    if (action === 'preview') root.querySelector('[data-ex-preview]').innerHTML = `<fieldset disabled class="ex-fields ex-form-preview"><legend>Field preview</legend>${fieldsHtml(fields)}</fieldset>`;
    if (action === 'copy') void navigator.clipboard.writeText(publicLink).then(() => { notice = 'Registration link copied.'; render(); }).catch(() => { error = 'Copy the registration link from the field above.'; render(); });
    if (['prev', 'next', 'refresh', 'invite'].includes(action)) void work(async () => {
      if (action === 'prev') offset = Math.max(0, offset - 50);
      if (action === 'next') offset += 50;
      if (action === 'invite') { const result = await api(`${endpoint}/exhibitors/${selected}/invite`, 'POST', {}); notice = `Email status: ${result.emailStatus}.`; }
      await load();
    });
  });
  render(); await work(load);
}
