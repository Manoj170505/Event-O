const icons = {
  logo: '<path d="M4 15c2.4-5 5-7.5 9-9-1.2 4-3.8 7-8.8 9.6M6.5 19c4.2-1.1 8.1-4.4 10.5-9.3M11 19c3.7-.7 6.3-2.3 8.4-5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 10h18m-13 5h2m4 0h2"/>',
  file: '<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10zm0 0v7h7M8 13h8m-8 4h6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.9M16 3.2a4 4 0 0 1 0 7.6"/><circle cx="9.5" cy="7" r="4"/>',
  scan: '<path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3M7 12h10"/>',
  chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16M8 16V9m5 7V5m5 11v-5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1-2.9 2.9-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5v.1h-4v-.1A1.6 1.6 0 0 0 9 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1-2.9-2.9.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3v-4h.1A1.6 1.6 0 0 0 4.6 9a1.6 1.6 0 0 0-.3-1.8l-.1-.1 2.9-2.9.1.1a1.6 1.6 0 0 0 1.8.3 1.6 1.6 0 0 0 1-1.5V3h4v.1A1.6 1.6 0 0 0 15 4.6a1.6 1.6 0 0 0 1.8-.3l.1-.1 2.9 2.9-.1.1a1.6 1.6 0 0 0-.3 1.8 1.6 1.6 0 0 0 1.5 1h.1v4h-.1a1.6 1.6 0 0 0-1.5 1Z"/>',
  shield: '<path d="M12 22s7-3.5 7-10V5l-7-3-7 3v7c0 6.5 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  map: '<path d="M20 10c0 5-8 10-8 10S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.4"/>',
  link: '<path d="m10 13 4-4m-6 7-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 2 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 0)"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  rate: '<path d="M5 19 19 5"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
  ticket: '<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4Zm11 0v2m0 2v2m0 2v2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  edit: '<path d="m13 6 5 5m-13 8 4.5-.8L20 7.7 16.3 4 5.8 14.5Z"/>',
  drag: '<path d="M8 5h.01M16 5h.01M8 12h.01M16 12h.01M8 19h.01M16 19h.01" stroke-width="4"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14M10 11v6m4-6v6"/>',
  signout: '<path d="M11 5H5v14h6m4-3 4-4-4-4m-5 4h9"/>'
};

const sections = {
  overview: ['Overview', 'grid'],
  events: ['All events', 'calendar'],
  forms: ['Registration forms', 'file'],
  visitors: ['Visitor database', 'users'],
  reports: ['Reports', 'chart'],
  qrs: ['Prebuilt QRs', 'scan'],
  exhibitors: ['Exhibitors', 'users'],
  staff: ['Staff access', 'shield'],
  settings: ['Event settings', 'settings']
};
const editableTypes = ['text', 'tel', 'email', 'number', 'select', 'radio', 'checkbox', 'textarea', 'date'];
const categories = ['Farmer', 'Agri business', 'Student / Researcher', 'Exhibitor', 'General visitor'];
const defaultFields = [
  { key: 'name', label: 'Full name', type: 'text', required: true },
  { key: 'mobile', label: 'Mobile number', type: 'tel', required: true },
  { key: 'whatsapp', label: 'WhatsApp number', type: 'tel', required: true },
  { key: 'email', label: 'Email address', type: 'email', required: true },
  { key: 'organization', label: 'Organization / company', type: 'text', required: false },
  { key: 'category', label: 'Visitor category', type: 'select', required: false, options: categories },
  { key: 'city', label: 'City / district', type: 'text', required: false }
];
const stateLabels = {
  draft: ['Draft', 'gray'],
  published: ['Registration open', ''],
  active: ['Registration open', ''],
  scheduled: ['Registration scheduled', 'gray'],
  closed: ['Registration closed', 'warn'],
  inactive: ['Inactive', 'gray'],
  archived: ['Archived', 'gray'],
  checked_in: ['Checked in', ''],
  attended: ['Checked in', ''],
  pending: ['Pending', 'warn'],
  cancelled: ['Cancelled', 'red']
};
const niceDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const time = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const count = new Intl.NumberFormat('en-IN');
const dayMs = 86400000;
const seedSlug = 'genz-agri-expo-2027';

const safe = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const icon = (name, size = 20) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name] ?? ''}</svg>`;
const endpoint = (slug, suffix = '') => `/api/events/${encodeURIComponent(slug)}${suffix}`;
const registerLink = event => `/register/${encodeURIComponent(event.slug)}`;
const deskLink = event => `/desk/${encodeURIComponent(event.slug)}`;
const eventName = event => event?.slug === seedSlug && event.name?.toUpperCase() === 'ERODE GENZ AGRI EXPO 2027' ? 'Erode GenZ Agri Expo 2027' : event?.name;
const validDate = value => value && Number.isFinite(new Date(value).valueOf());
const formatTime = value => validDate(value) ? time.format(new Date(value)) : '—';
const formatCount = value => Number.isFinite(Number(value)) && value != null ? count.format(value) : '—';

async function api(path, { body, ...options } = {}) {
  const result = await fetch(path, {
    ...options,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await result.json().catch(() => ({}));
  if (!result.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : data.message || `Request failed (${result.status}).`);
  }
  return data;
}

const initials = name => (String(name || '').trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase() || 'EF');

function badge(status) {
  const [label, color] = stateLabels[status] || [String(status || 'Pending').replaceAll('_', ' '), 'gray'];
  return `<span class="badge ${color ? `badge-${color}` : ''}">${safe(label)}</span>`;
}

function eventStatus(event) {
  const current = dateLocalValue(new Date().toISOString());
  if (['published', 'active'].includes(event.status)) {
    if (event.registrationCloses && dateLocalValue(event.registrationCloses) < current) return 'closed';
    if (event.registrationOpens && dateLocalValue(event.registrationOpens) > current) return 'scheduled';
  }
  return event.status;
}

function dates(event) {
  if (!validDate(event.startsOn)) return 'Dates to be added';
  const first = new Date(event.startsOn);
  if (!validDate(event.endsOn) || event.startsOn === event.endsOn) return niceDate.format(first);
  return `${first.getUTCFullYear() === new Date(event.endsOn).getUTCFullYear() ? shortDate.format(first) : niceDate.format(first)} – ${niceDate.format(new Date(event.endsOn))}`;
}

function button(label, symbol, attrs, style = '') {
  return `<button type="button" class="btn ${style}" ${attrs}>${symbol ? icon(symbol) : ''}${safe(label)}</button>`;
}
function linkButton(label, symbol, href, style = '', attrs = '') {
  return `<a class="btn ${style}" href="${safe(href)}" ${attrs}>${symbol ? icon(symbol) : ''}${safe(label)}</a>`;
}
function iconButton(label, symbol, attrs, style = '') {
  return `<button type="button" class="btn btn-icon ${style}" title="${safe(label)}" aria-label="${safe(label)}" ${attrs}>${icon(symbol)}</button>`;
}
function empty(symbol, title, message, action = '') {
  return `<div class="empty"><div class="empty-icon">${icon(symbol, 23)}</div><h3>${safe(title)}</h3><p>${safe(message)}</p>${action}</div>`;
}
function labeledInput(label, name, value, type = 'text', extra = '', wide = false) {
  return `<label class="field-label${wide ? ' wide' : ''}">${safe(label)}<input class="field" type="${type}" name="${name}" value="${safe(value)}" ${extra}></label>`;
}
function labeledArea(label, name, value, extra = '') {
  return `<label class="field-label wide">${safe(label)}<textarea class="field" name="${name}" ${extra}>${safe(value)}</textarea></label>`;
}
function optionValues(list, current) {
  return list.map(entry => {
    const [value, label] = Array.isArray(entry) ? entry : [entry, entry];
    return `<option value="${safe(value)}" ${value === current ? 'selected' : ''}>${safe(label)}</option>`;
  }).join('');
}

function title(name, detail, right = '') {
  return `<div class="page-title"><div><h1>${safe(name)}</h1><p>${safe(detail)}</p></div>${right}</div>`;
}

function registrationStatusBanner(event, canManage) {
  if (!event) return '';
  const status = eventStatus(event);
  if (event.status === 'draft') {
    return `<div class="status-banner" role="status"><div><strong>Draft mode — registration link is hidden</strong><p>Visitors opening the registration URL will see "Page not available" until you publish this event.</p></div>${canManage ? button('Publish now', 'check', `data-action="publish-event" data-id="${safe(event.slug)}"`, 'btn-primary') : ''}</div>`;
  }
  if (['inactive', 'archived'].includes(event.status)) {
    const label = event.status === 'archived' ? 'Archived' : 'Inactive';
    return `<div class="status-banner" role="status"><div><strong>${label} — registration link is disabled</strong><p>Public visitors cannot access registration while this event is ${label.toLowerCase()}.</p></div>${canManage ? button('Reopen registration', 'check', `data-action="publish-event" data-id="${safe(event.slug)}"`, 'btn-outline') : ''}</div>`;
  }
  if (status === 'closed') {
    const byStatus = event.status === 'closed';
    return `<div class="status-banner" role="status"><div><strong>Registration is closed</strong><p>Visitors opening the registration link will see a closed notice${byStatus ? '.' : ' because the closing time has passed.'}</p></div>${canManage ? (byStatus ? button('Reopen registration', 'check', `data-action="publish-event" data-id="${safe(event.slug)}"`, 'btn-outline') : button('Edit schedule', 'edit', 'data-action="edit"', 'btn-outline')) : ''}</div>`;
  }
  if (status === 'scheduled') {
    return `<div class="status-banner is-info" role="status"><div><strong>Registration scheduled</strong><p>Registration opens on ${safe(formatTime(event.registrationOpens))}. Visitors can view event details now, and the form will unlock automatically.</p></div>${canManage ? button('Edit schedule', 'edit', 'data-action="edit"', 'btn-outline') : ''}</div>`;
  }
  return '';
}

function eventHero(event, canManage = false) {
  let image = event.slug === seedSlug ? '/assets/expo-hero.webp' : '';
  try {
    const custom = new URL(event.banner, location.origin);
    if (event.banner && ['http:', 'https:', 'data:'].includes(custom.protocol) && !/['"()<>\\\n\r]/.test(event.banner)) image = event.banner;
  } catch {}
  const art = image ? `url('${safe(image)}')` : 'none';
  const hiddenPublic = ['draft', 'inactive', 'archived'].includes(event.status);
  return `<section class="event-hero" style="--event-art: ${art}">
    <div class="event-main">${badge(eventStatus(event))}
      <h2>${safe(eventName(event))}</h2>
      <div class="event-meta">
        <span>${icon('calendar')}${safe(dates(event))}</span>
        <span>${icon('map')}${safe(event.venue || 'Venue to be added')}</span>
      </div>
    </div>
    <div class="event-buttons">
      ${hiddenPublic && canManage
        ? button('Publish event', 'check', `data-action="publish-event" data-id="${safe(event.slug)}"`, 'btn-light')
        : `${linkButton('Registration page', 'file', registerLink(event), 'btn-light', 'target="_blank" rel="noopener"')}${iconButton('Copy registration link', 'link', 'data-action="copy-reg"', 'btn-outline')}`}
    </div>
  </section>`;
}

function metrics(stats) {
  const todayRegistrations = stats?.today ?? 0;
  const data = [
    ['Total registrations', formatCount(stats?.registered), stats ? `${formatCount(todayRegistrations)} today` : 'Registrations', 'users', ''],
    ['Checked in', formatCount(stats?.attended), 'Unique visitors attended', 'check', 'attended'],
    ['Pending', formatCount(stats?.pending), 'Awaiting check-in', 'clock', 'pending'],
    ['Attendance rate', stats ? `${Number(stats.rate || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })}%` : '—', 'Checked in / registered', 'rate', 'rate']
  ];
  return `<div class="metrics">${data.map(([label, value, note, symbol, color]) => `<section class="card metric">
    <div><p>${label}</p><strong>${value}</strong><small>${note}</small></div>
    <span class="metric-icon ${color}">${icon(symbol)}</span>
  </section>`).join('')}</div>`;
}

function series(event, stats, period) {
  const records = new Map((stats?.daily || []).map(row => [String(row.date).slice(0, 10), row]));
  let finish = Date.now();
  let days = Number(period);
  if (!days) {
    const first = Date.parse(String(event.startsOn).slice(0, 10));
    const last = Date.parse(String(event.endsOn).slice(0, 10));
    if (Number.isFinite(first) && Number.isFinite(last) && last >= first && last - first < 31 * dayMs) {
      finish = last;
      days = Math.floor((last - first) / dayMs) + 1;
    } else days = 7;
  }
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(finish - (days - 1 - index) * dayMs).toISOString().slice(0, 10);
    return { date, registered: 0, attended: 0, ...records.get(date) };
  });
}

function chart(event, stats, period, kind = 'attended') {
  const data = series(event, stats, period);
  const maximum = Math.max(4, ...data.map(row => Number(row[kind]) || 0));
  const top = Math.ceil(maximum / 4) * 4;
  const gap = 488 / data.length;
  const left = 43;
  const floor = 154;
  const height = 116;
  const labels = Array.from({ length: 5 }, (_, index) => {
    const y = floor - index * height / 4;
    return `<path d="M ${left} ${y} H 535" stroke="#e7eee6" stroke-dasharray="${index ? '4 4' : 'none'}"/>
    <text x="35" y="${y + 4}" text-anchor="end" fill="#5e7166" font-size="12">${formatCount(top * index / 4)}</text>`;
  }).join('');
  const points = data.map((row, index) => {
    const value = Number(row[kind]) || 0;
    const x = left + gap * (index + .5);
    const barHeight = value * height / top;
    const barWidth = Math.min(46, gap * .49);
    const showLabel = data.length < 8 || index % Math.ceil(data.length / 6) === 0 || index === data.length - 1;
    const label = shortDate.format(new Date(row.date));
    return `<g><title>${safe(label)} · ${formatCount(value)} ${kind === 'attended' ? 'check-ins' : 'registrations'}</title>
      ${value ? `<rect x="${x - barWidth / 2}" y="${floor - barHeight}" width="${barWidth}" height="${barHeight}" rx="3" fill="#478d64"/>` : `<circle cx="${x}" cy="${floor}" r="3.5" fill="#79af79"/>`}
      ${showLabel ? `<text x="${x}" y="176" text-anchor="middle" fill="#5e7166" font-size="12">${safe(label)}</text>` : ''}</g>`;
  }).join('');
  const label = kind === 'attended' ? 'Daily attendance' : 'Registration trends';
  const unit = kind === 'attended' ? 'Check-ins' : 'Registrations';
  return `<section class="card card-pad chart">
    <div class="card-head"><div><h2>${label}</h2><p>${kind === 'attended' ? 'Check-ins by day' : 'Registrations by day'}</p></div>
      <label><span class="sr-only">${label} date range</span><select data-chart-period="${kind}">${optionValues([['event','Event dates'], ['7','Last 7 days'], ['30','Last 30 days']], period)}</select></label>
    </div>
    <svg class="chart-svg" viewBox="0 15 546 174" role="img" aria-label="${safe(`${label}. ${data.map(row => `${shortDate.format(new Date(row.date))}: ${row[kind] ?? 0}`).join('; ')}`)}">${labels}${points}</svg>
    <div class="chart-note"><span class="chart-key">${unit}</span>${!data.some(row => Number(row[kind])) ? `<span>None in this date range</span>` : ''}</div>
  </section>`;
}

function quickAction(label, detail, symbol, attributes, href) {
  const Tag = href ? 'a' : 'button';
  return `<${Tag} class="quick-action" ${href ? `href="${safe(href)}"` : 'type="button"'} ${attributes}>
    <span class="action-icon">${icon(symbol)}</span>
    <span><b>${safe(label)}</b><small>${safe(detail)}</small></span>
    ${icon('chevron', 17)}
  </${Tag}>`;
}

function quickActions(event) {
  return `<section class="card card-pad">
    <div class="card-head"><div><h2>Quick actions</h2><p>Manage the visitor journey</p></div></div>
    <div class="quick-list">
      ${quickAction('Open check-in desk', 'Scan passes and mark attendance', 'scan', '', deskLink(event))}
      ${quickAction('Copy registration link', 'Share the visitor sign-up page', 'link', 'data-action="copy-reg"')}
      ${quickAction('Customize form', 'Edit visitor registration fields', 'file', '', '#forms')}
    </div>
  </section>`;
}

function visitorStatus(visitor) {
  return visitor.status === 'cancelled' ? 'cancelled' : visitor.checkedAt || ['present', 'attended', 'checked_in', 'checked-in'].includes(visitor.status) ? 'checked_in' : 'pending';
}

function visitorTable(event, visitors, loading, error, compact = false) {
  if (error) return empty('users', 'Unable to load visitors', error, button('Retry', '', 'data-action="reload-visitors"', 'btn-outline'));
  if (loading) return empty('users', 'Loading visitors', 'Fetching registration records.');
  if (!visitors.length) return empty('users', 'No visitors to show', compact ? 'Registrations will appear here as visitors sign up.' : 'Visitor records will appear when registrations match this view.', compact ? '' : button('Copy registration link', 'link', 'data-action="copy-reg"', 'btn-outline'));
  return `<div class="table-scroll"><table><thead><tr><th scope="col">Visitor</th><th scope="col">Category</th><th scope="col">Registered</th><th scope="col">Status</th>${compact ? '' : '<th scope="col">Check-in time</th>'}<th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${visitors.map(visitor => `<tr>
      <td><div class="name-cell"><span class="avatar">${safe(initials(visitor.name))}</span><div><b>${safe(visitor.name)}</b><small>${safe(visitor.id)}${visitor.mobile ? ` · ${safe(visitor.mobile)}` : ''}</small></div></div></td>
      <td>${safe(visitor.category || '—')}</td><td>${safe(formatTime(visitor.createdAt))}</td><td>${badge(visitorStatus(visitor))}</td>${compact ? '' : `<td>${safe(formatTime(visitor.checkedAt))}</td>`}
      <td><div style="display:flex;gap:6px;justify-content:flex-end;align-items:center">${button('Details', '', `data-action="visitor" data-id="${safe(visitor.id)}"`, 'btn-clear')}${button('Delete', 'trash', `data-action="delete-visitor" data-id="${safe(visitor.id)}"`, 'btn-danger')}</div></td></tr>`).join('')}
    </tbody></table></div>`;
}

function validLink(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function showEvents(events, canCreate) {
  if (!events.length) return `<div class="card">${empty('calendar', 'No events to show', canCreate ? 'Create a registration page and check-in desk for your expo.' : 'Your workspace organizer can assign you to an event.', canCreate ? button('New event', 'plus', 'data-action="create"', 'btn-primary') : '')}</div>`;
  return `<div class="event-list">${events.map(event => `<article class="card event-tile">
    ${badge(eventStatus(event))}<h2>${safe(eventName(event))}</h2>
    <p>${icon('calendar', 15)} ${safe(dates(event))}</p><p>${icon('map', 15)} ${safe(event.venue || 'Venue to be added')}</p>
    <div class="tile-actions">${button('Manage', '', `data-action="choose-event" data-id="${safe(event.slug)}"`, 'btn-primary')}
    ${event.status === 'draft' && canCreate
      ? button('Publish', 'check', `data-action="publish-event" data-id="${safe(event.slug)}"`, 'btn-outline')
      : linkButton('Registration', 'file', registerLink(event), 'btn-outline', 'target="_blank" rel="noopener"')}
    ${canCreate ? button('Delete', 'trash', `data-action="delete-event" data-id="${safe(event.slug)}"`, 'btn-danger') : ''}</div>
  </article>`).join('')}</div>`;
}

function eventEditor(event = {}) {
  const datesLabel = event.name ? 'Edit event' : 'Create event';
  const color = /^#[0-9a-f]{6}$/i.test(event.color || '') ? event.color : '#16583d';
  return `<form data-form="event" class="modal-panel">
    <div class="modal-head"><div><h2>${datesLabel}</h2><p>Set up event details and registration.</p></div>${iconButton('Close dialog', 'close', 'data-action="close-modal"', 'btn-clear')}</div>
    <div class="field-grid">
      ${labeledInput('Event name', 'name', event.name, 'text', 'required maxlength="120"', true)}
      ${labeledInput('Registration URL slug', 'slug', event.slug, 'text', event.name ? 'readonly' : 'maxlength="70" placeholder="Generated from event name"')}
      ${labeledInput('Tagline', 'tagline', event.tagline, 'text', 'maxlength="160"')}
      ${labeledInput('Start date', 'startsOn', event.startsOn, 'date', 'required')}
      ${labeledInput('End date', 'endsOn', event.endsOn, 'date', 'required')}
      ${labeledInput('Venue', 'venue', event.venue, 'text', 'required maxlength="160"')}
      ${labeledInput('Address', 'address', event.address, 'text', 'maxlength="200"')}
      ${labeledInput('Organizer website', 'website', event.website, 'url', 'placeholder="https://example.com"')}
      ${labeledInput('Theme color', 'color', color, 'color')}
      ${labeledInput('Primary contact', 'phone', event.phone, 'tel')}
      ${labeledInput('Secondary contact', 'phone2', event.phone2, 'tel')}
      ${labeledInput('Registration opens (IST)', 'registrationOpens', dateLocalValue(event.registrationOpens), 'datetime-local')}
      ${labeledInput('Registration closes (IST)', 'registrationCloses', dateLocalValue(event.registrationCloses), 'datetime-local')}
      <label class="field-label">Attendance mode<select class="field" name="attendanceMode">${optionValues([['single','Once per event'],['daily','Once per event day']], event.attendanceMode || 'single')}</select></label>
      <label class="field-label">Registration status<select class="field" name="status">${optionValues([['published','Open registration'],['draft','Draft (hidden)'],['active','Active'],['closed','Closed'],['inactive','Inactive'],['archived','Archived']], event.status || 'published')}</select></label>
      <label class="field-label wide">Duplicate registration rule<select class="field" name="duplicateRule">${optionValues([['mobile','Match mobile number'],['email','Match email address'],['mobile_or_email','Match mobile number or email address'],['none','Allow repeat registrations']], event.duplicateRule || 'mobile')}</select></label>
      ${labeledInput('Event logo URL', 'logo', event.logo?.startsWith('data:') ? '' : event.logo, 'text')}
      ${labeledInput('Upload logo', 'logoFile', '', 'file', 'accept="image/png,image/jpeg,image/webp"')}
      ${labeledInput('Event banner URL', 'banner', event.banner?.startsWith('data:') ? '' : event.banner, 'text')}
      ${labeledInput('Upload banner', 'bannerFile', '', 'file', 'accept="image/png,image/jpeg,image/webp"')}
      ${labeledArea('Event description', 'description', event.description, 'maxlength="3000"')}
    </div>
    <div role="alert" class="modal-status"></div>
    <div class="modal-actions">${button('Cancel', '', 'data-action="close-modal"', 'btn-outline')}<button class="btn btn-primary" type="submit">${event.name ? 'Save changes' : 'Create event'}</button></div>
  </form>`;
}

function formBuilder(event, fields) {
  return `<div class="form-builder">
    <form data-form="fields" class="card card-pad">
      <div class="card-head"><div><h2>Form fields</h2><p>Drag to reorder, or use the move buttons.</p></div></div>
      <div class="builder-list">
        ${fields.map((field, index) => {
          const typeOptions = [['text','Text'],['tel','Phone'],['email','Email'],['number','Number'],['select','Dropdown'],['radio','Radio choices'],['checkbox','Checkbox'],['textarea','Long text'],['date','Date']];
          const core = field.key === 'name';
          return `<div class="builder-row" data-row="${index}">
            <span class="builder-drag" draggable="true" aria-hidden="true" data-drag="${index}">${icon('drag', 17)}</span>
            <div class="field-grid">
              <label class="field-label">Label<input class="field" data-field="label" required maxlength="90" value="${safe(field.label)}"></label>
              <label class="field-label">Type<select class="field" data-field="type" ${core ? 'disabled' : ''}>${optionValues(typeOptions, field.type === 'phone' ? 'tel' : field.type)}</select></label>
              ${['select','radio'].includes(field.type) ? `<label class="field-label wide">Choices<input class="field" data-field="options" placeholder="Farmer, Student, Business" value="${safe((field.options || []).join(', '))}" required><small>Separate choices with commas.</small></label>` : ''}
              <label class="check-label wide"><input data-field="required" type="checkbox" ${field.required ? 'checked' : ''} ${core ? 'disabled' : ''}> Required</label>
            </div>
            <div class="builder-controls">
              ${iconButton('Move field up', 'up', `data-action="move-up" data-id="${index}" ${index ? '' : 'disabled'}`, 'btn-outline')}
              ${iconButton('Move field down', 'down', `data-action="move-down" data-id="${index}" ${index === fields.length - 1 ? 'disabled' : ''}`, 'btn-outline')}
              ${iconButton('Remove field', 'close', `data-action="remove-field" data-id="${index}" ${core ? 'disabled' : ''}`, 'btn-outline')}
            </div>
          </div>`;
        }).join('')}
      </div>
      <div class="toolbar">${button('Add field', 'plus', 'data-action="add-field"', 'btn-outline')}</div>
      ${labeledArea('Privacy notice', 'privacy', event.privacy || 'Your details are used to issue your pass and record event attendance.', 'maxlength="1500" required')}
      <div class="modal-status" role="alert"></div>
      <div class="modal-actions"><button type="submit" class="btn btn-primary">Save form</button></div>
    </form>
    <section class="card card-pad" style="align-self:start"><div class="card-head"><div><h2>Form preview</h2><p>Visitor view</p></div></div>
      <div class="builder-preview"></div>
    </section>
  </div>`;
}

function previewFields(fields, privacy) {
  return fields.map(field => {
    const label = `${safe(field.label || 'Untitled field')}${field.required ? ' *' : ''}`;
    if (field.type === 'checkbox') return `<label class="check-label"><input type="checkbox" disabled> ${label}</label>`;
    if (field.type === 'select') return `<label class="field-label">${label}<select class="field" disabled><option>Select a choice</option>${optionValues(field.options || [], '')}</select></label>`;
    if (field.type === 'radio') return `<label class="field-label">${label}</label>${(field.options || []).map(item => `<label class="check-label"><input type="radio" disabled> ${safe(item)}</label>`).join('')}`;
    if (field.type === 'textarea') return `<label class="field-label">${label}<textarea class="field" disabled></textarea></label>`;
    return `<label class="field-label">${label}<input class="field" type="${editableTypes.includes(field.type) ? field.type : 'text'}" disabled></label>`;
  }).join('') + `<p class="privacy-copy" style="margin-top:14px">${safe(privacy)}</p>`;
}

function staffTable(staff, loading, error) {
  if (error) return empty('shield', 'Unable to load staff', error);
  if (loading) return empty('shield', 'Loading staff', 'Fetching workspace access.');
  if (!staff.length) return empty('shield', 'No staff yet', 'Invite event managers and check-in desk staff when you’re ready.');
  return `<div class="table-scroll"><table><thead><tr><th>Name</th><th>Role</th><th>Event access</th><th>Invite status</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>${staff.map(person => `<tr>
    <td>${safe(person.name)}</td><td>${person.role === 'event_admin' ? 'Event administrator' : 'Desk staff'}</td><td>${safe(person.events?.join(', ') || '—')}</td>
    <td>${person.active ? (person.claimed ? badge('active').replace('Registration open', 'Active') : '<span class="badge badge-warn">Invite pending</span>') : '<span class="badge badge-gray">Revoked</span>'}</td>
    <td>${person.active ? button('Revoke', '', `data-action="revoke" data-id="${safe(person.id)}"`, 'btn-danger') : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

async function imageData(file, kind = 'asset', eventSlug = '') {
  if (!file || !file.size) return '';
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error('Choose a PNG, JPG, WebP, or GIF image.');
  }
  const form = new FormData();
  form.append('file', file);
  form.append('kind', kind);
  if (eventSlug) form.append('event', eventSlug);
  const uploaded = await fetch('/api/uploads', { method: 'POST', body: form });
  if (uploaded.ok) {
    const data = await uploaded.json();
    if (data?.url) return data.url;
  } else if (uploaded.status !== 503) {
    const data = await uploaded.json().catch(() => ({}));
    throw new Error(data.error || 'Could not upload this image.');
  }
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPG or WebP image.');
  if (file.size < 140000) return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Unable to read this image.'));
    reader.readAsDataURL(file);
  });
  const image = await createImageBitmap(file);
  const targetWidth = Math.min(image.width, 1300);
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = Math.max(1, Math.round(image.height * targetWidth / image.width));
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const result = canvas.toDataURL('image/webp', .8);
  if (result.length > 350000) throw new Error('This image is too large. Upload a smaller image or enter its URL.');
  return result;
}

function dateLocalValue(value) {
  if (!value) return '';
  if (!/[zZ]|[+-]\d\d:\d\d$/.test(value)) return value.slice(0, 16);
  if (!validDate(value)) return '';
  const local = new Date(new Date(value).valueOf() + 330 * 60000);
  return local.toISOString().slice(0, 16);
}

function roleName(role) {
  if (role === 'desk') return 'Registration desk';
  if (role === 'event_admin') return 'Event administrator';
  return 'Workspace owner';
}

function visitorFields(event, visitor) {
  const values = { name: visitor.name, mobile: visitor.mobile, whatsapp: visitor.whatsapp, email: visitor.email, category: visitor.category, ...visitor.values };
  return (event.fields || defaultFields).map(field => {
    const value = values[field.key];
    if (field.type === 'checkbox') return `<label class="check-label"><input name="${safe(field.key)}" type="checkbox" ${value === true ? 'checked' : ''} ${field.required ? 'required' : ''}> ${safe(field.label)}</label>`;
    if (['select', 'dropdown', 'radio'].includes(field.type)) return `<label class="field-label">${safe(field.label)}<select class="field" name="${safe(field.key)}" ${field.required ? 'required' : ''}><option value="">Select</option>${optionValues(field.options || [], value)}</select></label>`;
    if (field.type === 'textarea') return labeledArea(field.label, safe(field.key), value, field.required ? 'required' : '');
    const type = field.type === 'phone' ? 'tel' : [...editableTypes, 'date'].includes(field.type) ? field.type : 'text';
    return labeledInput(field.label, safe(field.key), value, type, field.required ? 'required' : '');
  }).join('');
}

function visitorEditor(event, visitor) {
  return `<form data-form="visitor" class="modal-panel">
    <div class="modal-head"><div><h2>${safe(visitor.name)}</h2><p>${safe(visitor.id)} · Registered ${safe(formatTime(visitor.createdAt))}</p></div>${iconButton('Close dialog', 'close', 'data-action="close-modal"', 'btn-clear')}</div>
    <div class="toolbar">${badge(visitorStatus(visitor))}${visitor.checkedAt ? `<span class="privacy-copy">Check-in ${safe(formatTime(visitor.checkedAt))}</span>` : ''}</div>
    <div class="field-grid">${visitorFields(event, visitor)}</div>
    <div class="modal-status" role="alert"></div>
    <div class="modal-actions">
      ${visitor.token ? linkButton('Open pass', 'ticket', `/pass/${encodeURIComponent(visitor.token)}`, 'btn-outline', 'target="_blank" rel="noopener"') : ''}
      ${visitorStatus(visitor) === 'cancelled' ? button('Restore registration', '', 'data-action="restore-visitor"', 'btn-outline') : button('Cancel registration', '', 'data-action="cancel-visitor"', 'btn-outline')}
      ${button('Delete permanently', 'trash', `data-action="delete-visitor" data-id="${safe(visitor.id)}"`, 'btn-danger')}
      <button type="submit" class="btn btn-primary">Save changes</button>
    </div>
  </form>`;
}

function staffEditor(events) {
  return `<form data-form="staff" class="modal-panel">
    <div class="modal-head"><div><h2>Invite staff</h2><p>Create a one-time invite and assign event access.</p></div>${iconButton('Close dialog', 'close', 'data-action="close-modal"', 'btn-clear')}</div>
    <div class="field-grid">
      ${labeledInput('Staff name', 'name', '', 'text', 'required maxlength="100"')}
      <label class="field-label">Role<select class="field" name="role"><option value="desk">Registration desk</option><option value="event_admin">Event administrator</option></select></label>
      <fieldset class="wide"><legend>Assigned events</legend>${events.map(event => `<label class="check-label"><input type="checkbox" name="events" value="${safe(event.slug)}"> ${safe(eventName(event))}</label>`).join('')}</fieldset>
    </div>
    <div class="modal-status" role="alert"></div>
    <div class="modal-actions">${button('Cancel', '', 'data-action="close-modal"', 'btn-outline')}<button type="submit" class="btn btn-primary">Create invite</button></div>
  </form>`;
}

export function renderAdmin(root, session) {
  const requestedView = location.hash.slice(1);
  const state = {
    actor: session?.actor ?? (session?.role ? session : null),
    view: sections[requestedView] ? requestedView : 'overview',
    events: [],
    slug: '',
    stats: null,
    fields: [],
    visitors: [],
    staff: [],
    modal: null,
    visitorSearch: { q: '', status: 'all', from: '', to: '' },
    reportDates: { from: '', to: '' },
    offset: 0,
    nextOffset: null,
    periods: { attended: 'event', registered: '30' },
    visitorsLoading: true,
    staffLoading: true,
    loading: true,
    menuOpen: false,
    error: '',
    visitorError: '',
    staffError: '',
    deliveryStatus: 'loading',
    deliveryInfo: null,
    storage: { status: 'loading', bucket: '', region: '', counts: null, backups: [] },
    storageBusy: false,
    last: ''
  };
  let contextVersion = 0;
  let visitorsVersion = 0;
  let toastTimeout;
  let dragRow;
  let focusAfterClose;

  const currentEvent = () => state.events.find(event => event.slug === state.slug);
  const owner = () => state.actor?.role === 'owner';
  const deskOnly = () => state.actor?.role === 'desk';
  const selectedView = () => deskOnly() ? 'events' : state.view === 'staff' && !owner() ? 'overview' : state.view;
  const displayName = () => state.actor?.name || state.actor?.displayName || (owner() ? 'Organizer' : 'Event staff');
  const eventPicker = () => state.events.length && !deskOnly() ? `<label class="event-selector"><span class="sr-only">Select event</span>
    <select data-event-picker>${optionValues(state.events.map(event => [event.slug, eventName(event)]), state.slug)}</select>
  </label>` : '';

  function sideLink(view) {
    const [label, symbol] = sections[view];
    return `<a class="side-link" href="#${view}" ${selectedView() === view ? 'aria-current="page"' : ''}>${icon(symbol)}${label}</a>`;
  }

  function sidebar(event) {
    return `<aside class="sidebar" aria-label="Workspace">
      <a class="brand" href="#overview"><span class="brand-icon">${icon('logo')}</span>EventFlow</a>
      <div class="nav-title">Workspace</div>
      <nav class="side-nav">
        ${deskOnly() ? sideLink('events') : ['overview','events','forms','visitors','reports','qrs','exhibitors'].map(sideLink).join('')}
        ${event ? `<a class="side-link" href="${safe(deskLink(event))}">${icon('scan')}QR check-in desk</a>` : ''}
      </nav>
      ${!deskOnly() ? `<div class="nav-title">Management</div><nav class="side-nav">${sideLink('settings')}${owner() ? sideLink('staff') : ''}</nav>` : ''}
      <div class="side-bottom">
        <button type="button" class="side-link" data-action="signout" style="width:100%;border:0;background:none;text-align:left">${icon('signout')}Sign out</button>
        <div class="side-profile"><span class="avatar">${safe(initials(displayName()))}</span><div><b>${safe(displayName())}</b><small>${safe(roleName(state.actor?.role))}</small></div></div>
      </div>
    </aside>`;
  }

  function dashboard(event) {
    if (!event) return title('Event overview', 'Manage visitor registration and attendance.') + `<div class="card">${empty('calendar', 'No events yet', 'Create an event to start collecting registrations.', owner() ? button('Create event', 'plus', 'data-action="create"', 'btn-primary') : '')}</div>`;
    return title('Event overview', 'Manage registrations, visitor passes and check-ins.', eventPicker()) +
      eventHero(event, !deskOnly()) + registrationStatusBanner(event, !deskOnly()) + metrics(state.stats) + `<div class="dashboard-grid">${chart(event, state.stats, state.periods.attended)}${quickActions(event)}</div>
        <section class="card tables">
          <div class="card-head"><div><h2>Recent registrations</h2><p>Latest visitors for this event</p></div>${linkButton('View all visitors', '', '#visitors', 'btn-outline')}</div>
          ${visitorTable(event, state.visitors.slice(0, 5), state.visitorsLoading, state.visitorError, true)}
        </section>`;
  }

  function eventsPage() {
    if (!deskOnly()) {
      return title('All events', `${state.events.length} ${state.events.length === 1 ? 'event' : 'events'} in your workspace`) + showEvents(state.events, owner());
    }
    return title('Your check-in desks', 'Choose an assigned event to scan passes and record attendance.') +
      (state.events.length ? `<div class="event-list">${state.events.map(event => `<article class="card event-tile">${badge(eventStatus(event))}
        <h2>${safe(eventName(event))}</h2><p>${icon('calendar', 15)} ${safe(dates(event))}</p>
        <div class="tile-actions">${linkButton('Open check-in desk', 'scan', deskLink(event), 'btn-primary')}</div>
      </article>`).join('')}</div>` : `<div class="card">${empty('scan', 'No assigned events', 'Your organizer can assign you to a check-in desk.')}</div>`);
  }

  function visitorsPage(event) {
    const { q, status, from, to } = state.visitorSearch;
    const csvParams = new URLSearchParams(Object.entries(state.visitorSearch).filter(([, value]) => value));
    const csv = endpoint(event.slug, `/report.csv?${csvParams}`);
    return title('Visitor database', eventName(event), eventPicker()) +
      `<section class="card plain-panel">
        <form data-form="search" class="toolbar" style="margin-bottom:0">
          <label class="query">${icon('search')}<span class="sr-only">Find visitors</span><input name="q" placeholder="Name, mobile or visitor ID" value="${safe(q)}"></label>
          <label><span class="sr-only">Visitor status</span><select name="status">${optionValues([['all','All statuses'], ['pending','Pending'], ['checked_in','Checked in'], ['cancelled','Cancelled']], status)}</select></label>
          <label><span class="sr-only">Registration date from</span><input name="from" type="date" value="${safe(from)}" title="Registration date from"></label>
          <label><span class="sr-only">Registration date to</span><input name="to" type="date" value="${safe(to)}" title="Registration date to"></label>
          <button type="submit" class="btn btn-primary">Filter</button>
          ${linkButton('Export CSV', 'download', csv, 'btn-outline')}
        </form>
      </section>
      <section class="card tables">
        <div class="card-head"><div><h2>Registrations</h2><p>Open a visitor record to update details or reprint a pass.</p></div></div>
        ${visitorTable(event, state.visitors, state.visitorsLoading, state.visitorError)}
        ${state.offset || state.nextOffset != null ? `<div class="toolbar" style="justify-content:end;margin:12px;">
          ${button('Previous page', '', `data-action="visitors-prev" ${state.offset ? '' : 'disabled'}`, 'btn-outline')}
          ${button('Next page', '', `data-action="visitors-next" ${state.nextOffset == null ? 'disabled' : ''}`, 'btn-outline')}
        </div>` : ''}
      </section>`;
  }

  function reportsPage(event) {
    const { from, to } = state.reportDates;
    const params = new URLSearchParams(Object.entries(state.reportDates).filter(([, value]) => value));
    const csv = endpoint(event.slug, `/report.csv?${params}`);
    const groups = state.stats?.categories || [];
    const categoryMax = Math.max(1, ...groups.map(group => group.count));
    return title('Reports', eventName(event), eventPicker()) +
      `<section class="card plain-panel">
        <form data-form="report-dates" class="toolbar" style="margin-bottom:0">
          <label class="field-label">From<input type="date" name="from" value="${safe(from)}"></label>
          <label class="field-label">To<input type="date" name="to" value="${safe(to)}"></label>
          <button type="submit" class="btn btn-primary" style="align-self:end">Apply range</button>
          ${linkButton('Export CSV', 'download', csv, 'btn-outline', 'style="align-self:end"')}
        </form>
      </section>` +
      metrics(state.stats) +
      `<div class="report-grid">${chart(event, state.stats, state.periods.registered, 'registered')}
        <section class="card card-pad"><div class="card-head"><div><h2>Visitor categories</h2><p>Registrations by category</p></div></div>
          ${groups.length ? `<div class="bar-list">${groups.map(group => `<div class="bar-item"><b><span>${safe(group.label || 'No category')}</span><span>${formatCount(group.count)}</span></b>
            <progress value="${Number(group.count) || 0}" max="${categoryMax}" aria-label="${safe(group.label || 'No category')}"></progress></div>`).join('')}</div>` : empty('chart', 'No categories yet', 'Category counts appear as visitors register.')}`
          + `</section>${chart(event, state.stats, state.periods.attended, 'attended')}
        <section class="card card-pad"><div class="card-head"><div><h2>Duplicate scans</h2><p>Attempts to reuse a checked-in pass</p></div><div class="action-icon">${icon('scan')}</div></div>
          <strong style="font-size:30px">${formatCount(state.stats?.duplicates)}</strong>
        </section>
      </div>`;
  }

  function deliveryStatusBadge() {
    const details = {
      loading: ['Checking configuration', 'gray'],
      configured: ['Ready to send', ''],
      missing_password: ['App password needed', 'warn'],
      smtp_error: ['SMTP connection failed', 'danger'],
      unset: ['Setup required', 'warn'],
      unavailable: ['Status unavailable', 'gray']
    };
    const [label, tone] = details[state.deliveryStatus] || details.unavailable;
    return `<span class="badge ${tone ? `badge-${tone}` : ''}">${label}</span>`;
  }

  function passEmailBody() {
    const info = state.deliveryInfo;
    const whatsappRow = info?.whatsappConfigured
      ? `<div><dt>WhatsApp provider</dt><dd>${info.whatsappProvider === 'wamosy' ? `Wamosy (Template #${safe(info.whatsappTemplateId || '76')})` : `Meta Cloud API (${safe(info.whatsappTemplateId || '')})`}</dd></div>`
      : `<div><dt>WhatsApp provider</dt><dd>Not configured</dd></div>`;
    if (info?.provider === 'nodemailer') {
      return `<dl class="kv">
        <div><dt>Email provider</dt><dd>Nodemailer (${safe(info.host || 'SMTP')}:${safe(info.port || 465)})</dd></div>
        <div><dt>Sender email</dt><dd><code>${safe(info.from)}</code></dd></div>
        <div><dt>SMTP status</dt><dd>${info.missingPassword ? 'Add <code>SMTP_PASS</code> (16-character Google App Password) in <code>.env</code>' : info.verified ? 'Connected &amp; verified (pooled)' : safe(info.error || 'Unable to verify SMTP login')}</dd></div>
        ${whatsappRow}
      </dl>`;
    }
    if (info?.provider === 'resend') {
      return `<dl class="kv">
        <div><dt>Email provider</dt><dd>Resend</dd></div>
        <div><dt>Sender email</dt><dd><code>${safe(info.from)}</code></dd></div>
        ${whatsappRow}
      </dl>`;
    }
    return `<dl class="kv"><div><dt>Email provider</dt><dd>Not configured</dd></div>${whatsappRow}</dl>`;
  }

  function passEmailSettings(event) {
    if (!owner() && !event) return '';
    const enabled = event ? event.emailPassEnabled !== false : true;
    const whatsappEnabled = event ? event.whatsappPassEnabled !== false : true;
    const defaultGreeting = 'Hi {name},\n\nThank you for registering for {event}. Your registration is confirmed!\n\nVisitor ID: {id}\nDates: {dates}\nVenue: {venue}\n\nYour printable QR visitor pass is attached as a PDF. Please show the QR code at the registration desk.';
    const greeting = event?.emailGreeting || defaultGreeting;
    const formBlock = event ? `<form data-form="email-settings" class="email-settings-form">
      <label class="toggle-row">
        <div>
          <strong>Send PDF visitor pass by email</strong>
          <small data-email-toggle-note>${enabled ? 'Enabled — emails the PDF visitor pass automatically on registration.' : 'Disabled — no pass email is sent; visitors download or print from the page.'}</small>
        </div>
        <span class="toggle-switch">
          <input type="checkbox" name="emailPassEnabled" ${enabled ? 'checked' : ''} data-email-toggle>
          <span class="toggle-track" aria-hidden="true"></span>
        </span>
      </label>
      <label class="toggle-row">
        <div>
          <strong>Send QR visitor pass on WhatsApp</strong>
          <small data-whatsapp-toggle-note>${whatsappEnabled ? 'Enabled — sends the WhatsApp template with visitor name, registration ID, event dates, and QR header image on registration.' : 'Disabled — no WhatsApp message is sent on registration.'}</small>
        </div>
        <span class="toggle-switch">
          <input type="checkbox" name="whatsappPassEnabled" ${whatsappEnabled ? 'checked' : ''} data-whatsapp-toggle>
          <span class="toggle-track" aria-hidden="true"></span>
        </span>
      </label>
      <label class="field-label">
        <span>Email greeting message</span>
        <textarea class="field" name="emailGreeting" rows="6" maxlength="3000" required>${safe(greeting)}</textarea>
      </label>
      <p class="privacy-copy" style="margin:0">Placeholders: <code>{name}</code>, <code>{event}</code>, <code>{id}</code>, <code>{dates}</code>, <code>{venue}</code>, <code>{link}</code>. Only the PDF visitor pass is attached to emails.</p>
      <div class="modal-status" role="alert"></div>
      <div style="display:flex;justify-content:flex-end"><button type="submit" class="btn btn-primary">Save delivery settings</button></div>
    </form>` : '';

    return `<section class="card plain-panel">
      <div class="card-head"><div><h2>Visitor pass delivery (Email &amp; WhatsApp)</h2><p>Control email and WhatsApp pass delivery for this event and customize your email greeting.</p></div>
        ${owner() ? `<span data-delivery-status role="status">${deliveryStatusBadge()}</span>` : ''}
      </div>
      ${owner() ? `<div data-delivery-body>${passEmailBody()}</div>` : ''}
      ${formBlock}
    </section>`;
  }

  function storageStatusBadge() {
    const details = {
      loading: ['Checking bucket', 'gray'],
      connected: ['Connected to AWS S3', ''],
      error: ['Connection failed', 'danger'],
      unset: ['Not configured', 'warn'],
      unavailable: ['Status unavailable', 'gray']
    };
    const [label, tone] = details[state.storage.status] || details.unavailable;
    return `<span class="badge ${tone ? `badge-${tone}` : ''}">${label}</span>`;
  }

  function storageSettingsBody() {
    const { status, bucket, region, counts, backups } = state.storage;
    if (status === 'connected') {
      const latest = backups?.[0];
      return `<dl class="kv">
        <div><dt>S3 Bucket</dt><dd><code>${safe(bucket)}</code></dd></div>
        <div><dt>AWS Region</dt><dd>${safe(region)}</dd></div>
        <div><dt>Stored media &amp; passes</dt><dd>${counts ? `${counts.uploads} uploads · ${counts.passes} PDF passes` : '—'}</dd></div>
        <div><dt>Database backups</dt><dd>${latest ? `${counts.backups} saved · latest ${safe(formatTime(latest.lastModified))}` : 'No backups yet'}</dd></div>
      </dl>
      <div style="margin-top:14px">${button(state.storageBusy ? 'Backing up…' : 'Backup database to S3', 'download', `data-action="s3-backup" ${state.storageBusy ? 'disabled' : ''}`, 'btn-outline')}</div>`;
    }
    return `<p class="privacy-copy delivery-help">Set <code>AWS_REGION</code>, <code>AWS_ACCESS_KEY_ID</code>, <code>AWS_SECRET_ACCESS_KEY</code>, and <code>AWS_S3_BUCKET</code> to store event media, PDF passes, and database backups in AWS S3.</p>`;
  }

  function storageSettings() {
    if (!owner()) return '';
    return `<section class="card plain-panel" data-storage-panel>
      <div class="card-head"><div><h2>AWS S3 cloud storage</h2><p>Stores uploaded event logos/banners, archived visitor pass PDFs, and database snapshots.</p></div>
        <span data-storage-status role="status">${storageStatusBadge()}</span>
      </div>
      <div data-storage-body>${storageSettingsBody()}</div>
    </section>`;
  }

  function accountSecuritySettings() {
    if (!state.actor?.localAuth) return '';
    return `<section class="card plain-panel">
      <div class="card-head"><div><h2>Account password</h2><p>Signed in as <code>${safe(state.actor.email)}</code>.</p></div></div>
      <form data-form="password" class="email-settings-form" style="margin-top:0;padding-top:0;border-top:0">
        <div class="field-grid">
          <label class="field-label">Current password<input class="field" type="password" name="currentPassword" autocomplete="current-password" required></label>
          <label class="field-label">New password<input class="field" type="password" name="newPassword" autocomplete="new-password" minlength="8" maxlength="128" required placeholder="At least 8 characters"></label>
        </div>
        <div class="modal-status" role="alert"></div>
        <div style="display:flex;justify-content:flex-end"><button type="submit" class="btn btn-outline">Update password</button></div>
      </form>
    </section>`;
  }

  function settingsPage(event) {
    const heading = title('Event settings', event ? eventName(event) : 'Manage registration settings for your workspace.', eventPicker());
    if (!event) return heading + passEmailSettings() + storageSettings() + accountSecuritySettings();
    return heading +
      `<section class="card plain-panel">
        <div class="card-head"><div><h2>Event details and branding</h2><p>Update the public event page, pass and check-in settings.</p></div>${button('Edit event', 'edit', 'data-action="edit"', 'btn-primary')}</div>
        <dl class="kv">
          <div><dt>Event name</dt><dd>${safe(eventName(event))}</dd></div>
          <div><dt>Dates</dt><dd>${safe(dates(event))}</dd></div>
          <div><dt>Venue</dt><dd>${safe(event.venue || '—')}</dd></div>
          <div><dt>Registration</dt><dd>${badge(eventStatus(event))}</dd></div>
          <div><dt>Attendance mode</dt><dd>${event.attendanceMode === 'daily' ? 'Once per event day' : 'Once per event'}</dd></div>
          <div><dt>Organizer website</dt><dd>${validLink(event.website) ? `<a href="${safe(event.website)}" target="_blank" rel="noopener">${safe(event.website)}</a>` : '—'}</dd></div>
        </dl>
      </section>
      <section class="card plain-panel">
        <div class="card-head"><div><h2>Registration link</h2><p>Share this page to collect registrations for this event.</p></div>${button('Copy link', 'link', 'data-action="copy-reg"', 'btn-outline')}</div>
        ${registrationStatusBanner(event, !deskOnly())}
        <input class="field" readonly aria-label="Registration URL" value="${safe(new URL(registerLink(event), location.origin))}">
      </section>` + passEmailSettings(event) + storageSettings() + accountSecuritySettings();
  }

  function staffPage() {
    return title('Staff access', 'Assign event administrators and check-in desk staff.', button('Invite staff', 'plus', `data-action="invite" ${state.events.length ? '' : 'disabled'}`, 'btn-primary')) +
      `<section class="card tables"><div class="card-head"><div><h2>Workspace staff</h2><p>Staff can access the events assigned to them.</p></div></div>${staffTable(state.staff, state.staffLoading, state.staffError)}</section>`;
  }

  function showPage(event) {
    if (state.loading) return title('Event overview', 'Loading workspace…') + `<section class="card">${empty('calendar', 'Loading events', 'Fetching your event workspace.')}</section>`;
    if (state.error && !event) return `<div class="card">${empty('calendar', 'Unable to load events', state.error, button('Retry', '', 'data-action="reload-events"', 'btn-primary'))}</div>`;
    const view = selectedView();
    if (view === 'events') return eventsPage();
    if (view === 'staff') return staffPage();
    if (view === 'settings' && (event || owner())) return settingsPage(event);
    if (!event || view === 'overview') return dashboard(event);
    if (view === 'visitors') return visitorsPage(event);
    if (view === 'reports') return reportsPage(event);
    if (view === 'qrs') return title('Prebuilt QRs', eventName(event), eventPicker()) + '<div data-qr-inventory></div>';
    if (view === 'exhibitors') return title('Exhibitors', eventName(event), eventPicker()) + '<div data-exhibitor-admin></div>';
    return title('Registration forms', eventName(event), eventPicker()) + formBuilder(event, state.fields);
  }

  function render() {
    const event = currentEvent();
    root.classList.add('ef-admin');
    root.innerHTML = `<div class="shell${state.menuOpen ? ' menu-open' : ''}">
      ${sidebar(event)}
      <button type="button" class="menu-overlay" data-action="toggle-menu" aria-label="Close navigation"></button>
      <div class="workspace">
        <header class="topbar">
          <div class="crumbs">${iconButton('Open navigation', 'menu', `data-action="toggle-menu" aria-expanded="${state.menuOpen}"`, 'mobile-toggle btn-clear')}
            <span class="crumb-prefix">Workspace</span><span class="crumb-prefix">${icon('chevron', 13)}</span><strong>${sections[selectedView()][0]}</strong>
          </div>
          <div class="top-actions">
            ${event ? linkButton('QR check-in desk', 'scan', deskLink(event), 'btn-outline desk-top') : ''}
            ${owner() ? button('New event', 'plus', 'data-action="create"', 'btn-primary') : ''}
          </div>
        </header>
        <main class="content" id="main-content">${state.error && event ? `<p class="notice" role="alert">${safe(state.error)}</p>` : ''}${showPage(event)}</main>
      </div>
    </div><dialog class="modal"></dialog><div class="toast" role="status" hidden></div>`;
    syncPreview();
  }

  function notify(message) {
    const toast = root.querySelector('.toast');
    if (!toast) return;
    clearTimeout(toastTimeout);
    toast.textContent = message;
    toast.hidden = false;
    toastTimeout = setTimeout(() => { toast.hidden = true; }, 3800);
  }

  function showDialog(kind, markup, value) {
    const dialog = root.querySelector('dialog');
    focusAfterClose = document.activeElement;
    state.modal = { kind, value };
    dialog.innerHTML = markup;
    dialog.showModal();
    dialog.addEventListener('close', () => {
      state.modal = null;
      focusAfterClose?.focus();
    }, { once: true });
  }

  function closeDialog() {
    root.querySelector('dialog')?.close();
    state.modal = null;
  }

  function setEvent(event) {
    const index = state.events.findIndex(item => item.slug === event.slug);
    if (index < 0) state.events.push(event);
    else state.events[index] = event;
  }

  function syncPreview() {
    const preview = root.querySelector('.builder-preview');
    const privacy = root.querySelector('[name=privacy]');
    if (preview && privacy) preview.innerHTML = previewFields(state.fields, privacy.value);
  }

  function selectEvent(slug) {
    state.slug = slug;
    state.offset = 0;
    state.visitorSearch = { q: '', status: 'all', from: '', to: '' };
    state.reportDates = { from: '', to: '' };
    state.stats = null;
    state.visitors = [];
    state.visitorsLoading = true;
    state.visitorError = '';
    state.fields = structuredClone(currentEvent()?.fields || defaultFields).map(field => ({
      ...field,
      type: ({ phone: 'tel', dropdown: 'select' })[field.type] || field.type
    }));
    try { localStorage.setItem('eventflow-event', slug); } catch {}
  }

  async function loadEvents() {
    state.loading = true;
    state.error = '';
    render();
    try {
      const [eventsData, sessionData] = await Promise.all([
        api('/api/events'),
        state.actor ? Promise.resolve(null) : api('/api/session')
      ]);
      state.actor = sessionData?.actor || state.actor;
      state.events = eventsData.events || [];
      let previous = '';
      try { previous = localStorage.getItem('eventflow-event'); } catch {}
      const matching = state.events.find(event => event.slug === previous);
      selectEvent(matching?.slug || state.events[0]?.slug || '');
    } catch (error) {
      state.error = error.message;
    } finally {
      state.loading = false;
      render();
    }
    if (!state.error) await loadView();
  }

  async function loadVisitors({ quiet = false } = {}) {
    const event = currentEvent();
    if (!event) return;
    const view = selectedView();
    const version = ++visitorsVersion;
    const page = view === 'overview' ? { limit: 5 } : { ...state.visitorSearch, limit: 30, offset: state.offset };
    const query = new URLSearchParams(Object.entries(page).filter(([, value]) => value !== ''));
    if (!quiet) {
      state.visitorsLoading = true;
      state.visitorError = '';
      render();
    }
    const before = JSON.stringify(state.visitors);
    try {
      const result = await api(endpoint(event.slug, `/visitors?${query}`));
      if (version !== visitorsVersion || state.slug !== event.slug || selectedView() !== view) return;
      state.visitors = result.visitors || [];
      state.nextOffset = result.nextOffset ?? null;
      state.visitorError = '';
    } catch (error) {
      if (version !== visitorsVersion || state.slug !== event.slug || selectedView() !== view) return;
      if (!quiet) state.visitorError = error.message;
    }
    state.visitorsLoading = false;
    if (!state.modal && (!quiet || JSON.stringify(state.visitors) !== before)) render();
  }

  async function loadStats({ quiet = false } = {}) {
    const event = currentEvent();
    if (!event) return;
    const view = selectedView();
    const version = ++contextVersion;
    const params = new URLSearchParams(Object.entries(view === 'reports' ? state.reportDates : {}).filter(([, value]) => value));
    try {
      const { stats } = await api(endpoint(event.slug, `/stats?${params}`));
      if (version !== contextVersion || state.slug !== event.slug || selectedView() !== view) return;
      const changed = JSON.stringify(stats) !== JSON.stringify(state.stats);
      state.stats = stats;
      state.error = '';
      if (!state.modal && (changed || !quiet)) render();
    } catch (error) {
      if (!quiet && version === contextVersion && state.slug === event.slug && selectedView() === view) {
        state.error = error.message;
        if (!state.modal) render();
      }
    }
  }

  async function loadStaff() {
    state.staffLoading = true;
    state.staffError = '';
    render();
    try {
      const data = await api('/api/staff');
      state.staff = data.staff || [];
    } catch (error) {
      state.staffError = error.message;
    }
    state.staffLoading = false;
    if (!state.modal) render();
  }

  async function loadDeliveryStatus() {
    try {
      const data = await api('/api/delivery/status', { cache: 'no-store' });
      state.deliveryInfo = data;
      if (data.missingPassword) state.deliveryStatus = 'missing_password';
      else if (!data.emailConfigured) state.deliveryStatus = 'unset';
      else if (data.provider === 'nodemailer' && !data.verified) state.deliveryStatus = 'smtp_error';
      else state.deliveryStatus = 'configured';
    } catch {
      state.deliveryInfo = null;
      state.deliveryStatus = 'unavailable';
    }
    const slot = root.querySelector('[data-delivery-status]');
    const body = root.querySelector('[data-delivery-body]');
    if (slot) slot.innerHTML = deliveryStatusBadge();
    if (body) body.innerHTML = passEmailBody();
  }

  async function loadStorageStatus() {
    try {
      const data = await api('/api/storage/status', { cache: 'no-store' });
      state.storage = {
        status: !data.configured ? 'unset' : data.connected ? 'connected' : 'error',
        bucket: data.bucket || '',
        region: data.region || '',
        counts: data.counts || null,
        backups: data.backups || []
      };
    } catch {
      state.storage = { status: 'unavailable', bucket: '', region: '', counts: null, backups: [] };
    }
    const badgeSlot = root.querySelector('[data-storage-status]');
    const bodySlot = root.querySelector('[data-storage-body]');
    if (badgeSlot) badgeSlot.innerHTML = storageStatusBadge();
    if (bodySlot) bodySlot.innerHTML = storageSettingsBody();
  }

  async function loadView() {
    const view = selectedView();
    if (view === 'exhibitors' && currentEvent()) {
      const slot = root.querySelector('[data-exhibitor-admin]'), event = currentEvent();
      const { mountExhibitorAdmin } = await import('/assets/exhibitor-admin.js');
      if (slot?.isConnected) await mountExhibitorAdmin(slot, event, setEvent);
    }
    if (view === 'qrs' && currentEvent()) {
      const slot = root.querySelector('[data-qr-inventory]');
      const event = currentEvent();
      const { mountQrInventory } = await import('/assets/qr.js');
      if (slot?.isConnected) await mountQrInventory(slot, event, setEvent);
    }
    if (view === 'overview') await Promise.all([loadStats(), loadVisitors()]);
    if (view === 'visitors') await loadVisitors();
    if (view === 'reports') await loadStats();
    if (view === 'staff') await loadStaff();
    if (view === 'settings' && owner()) await Promise.all([loadDeliveryStatus(), loadStorageStatus()]);
  }

  function setView() {
    if (state.modal) closeDialog();
    const view = location.hash.slice(1);
    state.view = sections[view] ? view : 'overview';
    state.menuOpen = false;
    state.error = '';
    state.visitorsLoading = ['visitors', 'overview'].includes(state.view);
    if (['reports', 'overview'].includes(state.view)) state.stats = null;
    state.offset = 0;
    state.nextOffset = null;
    render();
    window.scrollTo({ top: 0 });
    void loadView();
  }

  async function copy(value, success) {
    try {
      await navigator.clipboard.writeText(value);
      notify(success);
    } catch {
      window.prompt('Copy this link', value);
    }
  }

  function chooseField(direction, index) {
    const next = index + direction;
    if (!state.fields[next]) return;
    const [field] = state.fields.splice(index, 1);
    state.fields.splice(next, 0, field);
    render();
    root.querySelector(`[data-row="${next}"] [data-action="${direction < 0 ? 'move-up' : 'move-down'}"]`)?.focus();
  }

  async function updateVisitorStatus(visitor, status) {
    if (status === 'cancelled' && !window.confirm(`Cancel the registration for ${visitor.name}?`)) return;
    const dialog = root.querySelector('dialog');
    try {
      await api(endpoint(state.slug, `/visitors/${encodeURIComponent(visitor.id)}`), { method: 'PATCH', body: { status } });
      closeDialog();
      await loadView();
      notify(status === 'cancelled' ? 'Registration cancelled.' : 'Registration restored.');
    } catch (error) {
      dialog.querySelector('.modal-status').textContent = error.message;
    }
  }

  async function deleteVisitor(visitor) {
    if (!visitor) return;
    if (!window.confirm(`Permanently delete ${visitor.name} (${visitor.id}) and all check-in records from the database? This cannot be undone.`)) return;
    const dialog = root.querySelector('dialog');
    try {
      await api(endpoint(state.slug, `/visitors/${encodeURIComponent(visitor.id)}`), { method: 'DELETE' });
      if (state.modal) closeDialog();
      await Promise.all([loadStats(), loadVisitors()]);
      notify(`${visitor.name} deleted from database.`);
    } catch (error) {
      const statusSlot = dialog?.querySelector('.modal-status');
      if (statusSlot) statusSlot.textContent = error.message;
      else notify(error.message);
    }
  }

  async function deleteEvent(targetEvent) {
    if (!targetEvent) return;
    if (!window.confirm(`Permanently delete "${eventName(targetEvent)}" and all of its visitors, attendance records, and scan logs from the database? This cannot be undone.`)) return;
    try {
      await api(endpoint(targetEvent.slug), { method: 'DELETE' });
      state.events = state.events.filter(item => item.slug !== targetEvent.slug);
      if (state.slug === targetEvent.slug) {
        const fallback = state.events[0]?.slug || '';
        state.slug = fallback;
        if (fallback) selectEvent(fallback);
        else {
          state.fields = [];
          state.stats = null;
          state.visitors = [];
        }
      }
      render();
      notify(`${eventName(targetEvent)} deleted from database.`);
    } catch (error) {
      notify(error.message);
    }
  }

  async function onClick(event) {
    const clicked = event.target.closest('[data-action]');
    if (!clicked) return;
    const { action, id } = clicked.dataset;
    const activeEvent = currentEvent();
    if (action === 'toggle-menu') {
      state.menuOpen = !state.menuOpen;
      root.querySelector('.shell')?.classList.toggle('menu-open', state.menuOpen);
      root.querySelector('.mobile-toggle')?.setAttribute('aria-expanded', String(state.menuOpen));
      if (state.menuOpen) root.querySelector('.sidebar a')?.focus();
      else root.querySelector('.mobile-toggle')?.focus();
    }
    if (action === 'signout') {
      await fetch('/api/logout', { method: 'POST' }).catch(() => {});
      location.replace('/');
      return;
    }
    if (action === 'create') showDialog('create', eventEditor());
    if (action === 'edit') showDialog('edit', eventEditor(activeEvent), activeEvent);
    if (action === 'close-modal') closeDialog();
    if (action === 'copy-reg' && activeEvent) void copy(new URL(registerLink(activeEvent), location.origin).href, 'Registration link copied.');
    if (action === 'copy-invite') void copy(state.modal?.value, 'Invite link copied.');
    if (action === 'choose-event') {
      selectEvent(id);
      location.hash = 'overview';
      if (selectedView() === 'overview') { render(); void loadView(); }
    }
    if (action === 'publish-event' && !deskOnly()) {
      const targetEvent = state.events.find(item => item.slug === id);
      if (targetEvent) {
        try {
          const { event: updated } = await api(endpoint(targetEvent.slug), { method: 'PATCH', body: { status: 'published' } });
          setEvent(updated);
          render();
          notify(`${eventName(updated)} is now live for registration.`);
        } catch (error) { notify(error.message); }
      }
    }
    if (action === 'delete-event' && owner()) {
      const targetEvent = state.events.find(item => item.slug === id);
      if (targetEvent) void deleteEvent(targetEvent);
    }
    if (action === 'reload-events') void loadEvents();
    if (action === 'reload-visitors') void loadVisitors();
    if (action === 'visitors-prev' || action === 'visitors-next') {
      state.offset = action === 'visitors-next' ? state.nextOffset : Math.max(0, state.offset - 30);
      void loadVisitors();
    }
    if (action === 'visitor') {
      const visitor = state.visitors.find(item => String(item.id) === id);
      if (visitor) showDialog('visitor', visitorEditor(activeEvent, visitor), visitor);
    }
    if (['cancel-visitor', 'restore-visitor'].includes(action) && state.modal?.value) {
      void updateVisitorStatus(state.modal.value, action === 'cancel-visitor' ? 'cancelled' : 'active');
    }
    if (action === 'delete-visitor') {
      const visitor = state.visitors.find(item => String(item.id) === id) || state.modal?.value;
      if (visitor) void deleteVisitor(visitor);
    }
    if (action === 'add-field') {
      state.fields.push({ key: `field_${crypto.randomUUID().slice(0,8)}`, label: 'New question', type: 'text', required: false });
      render();
      root.querySelector('.builder-row:last-child [data-field=label]')?.select();
    }
    if (action === 'remove-field') {
      state.fields.splice(Number(id), 1);
      render();
    }
    if (action === 'move-up' || action === 'move-down') chooseField(action === 'move-up' ? -1 : 1, Number(id));
    if (action === 'invite' && owner()) showDialog('staff', staffEditor(state.events));
    if (action === 'revoke' && owner() && window.confirm('Revoke this invitation and workspace access?')) {
      try {
        await api(`/api/staff/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadStaff();
        notify('Staff access revoked.');
      } catch (error) { notify(error.message); }
    }
    if (action === 's3-backup' && owner() && !state.storageBusy) {
      state.storageBusy = true;
      const bodySlot = root.querySelector('[data-storage-body]');
      if (bodySlot) bodySlot.innerHTML = storageSettingsBody();
      try {
        const result = await api('/api/storage/backup', { method: 'POST', body: {} });
        await loadStorageStatus();
        notify(`Saved snapshot to ${result.bucket} (${result.counts.events} events, ${result.counts.registrations} registrations).`);
      } catch (error) {
        notify(error.message);
      } finally {
        state.storageBusy = false;
        const slot = root.querySelector('[data-storage-body]');
        if (slot) slot.innerHTML = storageSettingsBody();
      }
    }
  }

  function rememberField(target) {
    const row = target.closest('[data-row]');
    const setting = target.dataset.field;
    const field = row && state.fields[Number(row.dataset.row)];
    if (!field || !setting) return;
    if (setting === 'required') field.required = target.checked;
    else if (setting === 'options') field.options = target.value.split(',').map(option => option.trim()).filter(Boolean);
    else field[setting] = target.value;
  }

  function onInput(event) {
    const target = event.target;
    if (target.dataset.field && !['type','required'].includes(target.dataset.field)) {
      rememberField(target);
      syncPreview();
    }
    if (target.name === 'privacy') {
      currentEvent().privacy = target.value;
      syncPreview();
    }
  }

  function onChange(event) {
    const target = event.target;
    if (target.hasAttribute('data-event-picker')) {
      selectEvent(target.value);
      render();
      void loadView();
    }
    if (target.hasAttribute('data-email-toggle')) {
      const note = root.querySelector('[data-email-toggle-note]');
      if (note) {
        note.textContent = target.checked
          ? 'Enabled — emails the PDF visitor pass automatically on registration.'
          : 'Disabled — no pass email is sent; visitors download or print from the page.';
      }
    }
    if (target.hasAttribute('data-whatsapp-toggle')) {
      const note = root.querySelector('[data-whatsapp-toggle-note]');
      if (note) {
        note.textContent = target.checked
          ? 'Enabled — sends the WhatsApp template with visitor name, registration ID, event dates, and QR header image on registration.'
          : 'Disabled — no WhatsApp message is sent on registration.';
      }
    }
    if (target.hasAttribute('data-chart-period')) {
      state.periods[target.dataset.chartPeriod] = target.value;
      render();
    }
    if (target.dataset.field) {
      rememberField(target);
      if (target.dataset.field === 'type') {
        const index = target.closest('[data-row]').dataset.row;
        render();
        root.querySelector(`[data-row="${index}"] [data-field=type]`)?.focus();
      } else syncPreview();
    }
  }

  async function onSubmit(event) {
    const form = event.target;
    const kind = form.dataset.form;
    if (!kind) return;
    event.preventDefault();
    const formData = new FormData(form);
    const raw = Object.fromEntries(formData);
    if (kind === 'search' || kind === 'report-dates') {
      if (raw.from && raw.to && raw.from > raw.to) return notify('Choose an end date after the start date.');
      if (kind === 'search') {
        state.visitorSearch = raw;
        state.offset = 0;
        await loadVisitors();
      } else {
        state.reportDates = raw;
        await loadStats();
      }
      return;
    }

    const submit = form.querySelector('button[type=submit]');
    const status = form.querySelector('.modal-status');
    submit.disabled = true;
    if (status) status.textContent = '';
    try {
      if (kind === 'event') {
        const old = state.modal?.value;
        const body = Object.fromEntries(Object.entries(raw).filter(([, value]) => typeof value === 'string'));
        if (body.startsOn > body.endsOn) throw new Error('Choose an end date on or after the start date.');
        if (body.registrationOpens && body.registrationCloses && body.registrationOpens >= body.registrationCloses) throw new Error('Registration must close after it opens.');
        if (!body.slug) delete body.slug;
        const uploadSlug = old?.slug || body.slug || body.name || '';
        body.logo = await imageData(raw.logoFile, 'logo', uploadSlug) || body.logo || (old?.logo?.startsWith('data:') ? old.logo : '');
        body.banner = await imageData(raw.bannerFile, 'banner', uploadSlug) || body.banner || (old?.banner?.startsWith('data:') ? old.banner : '');
        if (!old) body.fields = defaultFields;
        const result = await api(old ? endpoint(old.slug) : '/api/events', { method: old ? 'PATCH' : 'POST', body });
        setEvent(result.event);
        closeDialog();
        if (!old) {
          selectEvent(result.event.slug);
          location.hash = 'overview';
          state.view = 'overview';
          await loadView();
        }
        render();
        notify(old ? 'Event updated.' : 'Event created.');
      }
      if (kind === 'fields') {
        const fields = state.fields.map(field => ({ ...field, label: field.label.trim(), options: ['select','radio'].includes(field.type) ? field.options : undefined }));
        if (fields.some(field => !field.label || (['select','radio'].includes(field.type) && !field.options?.length))) throw new Error('Give every field a label and add choices for selection fields.');
        const { event } = await api(endpoint(state.slug), { method: 'PATCH', body: { fields, privacy: raw.privacy } });
        setEvent(event);
        state.fields = structuredClone(event.fields || fields);
        render();
        notify('Registration form saved.');
      }
      if (kind === 'email-settings') {
        const emailPassEnabled = formData.has('emailPassEnabled');
        const whatsappPassEnabled = formData.has('whatsappPassEnabled');
        const emailGreeting = String(raw.emailGreeting || '').trim();
        if (!emailGreeting) throw new Error('Enter a greeting message for the email.');
        const { event } = await api(endpoint(state.slug), { method: 'PATCH', body: { emailPassEnabled, whatsappPassEnabled, emailGreeting } });
        setEvent(event);
        render();
        notify('Pass delivery settings saved.');
      }
      if (kind === 'password') {
        await api('/api/password', {
          method: 'POST',
          body: { currentPassword: raw.currentPassword, newPassword: raw.newPassword },
        });
        form.reset();
        notify('Password updated.');
      }
      if (kind === 'visitor') {
        const visitor = state.modal.value;
        const values = {};
        for (const field of currentEvent().fields || defaultFields) values[field.key] = field.type === 'checkbox' ? formData.has(field.key) : raw[field.key] ?? '';
        await api(endpoint(state.slug, `/visitors/${encodeURIComponent(visitor.id)}`), { method: 'PATCH', body: { values } });
        closeDialog();
        await loadView();
        notify('Visitor updated.');
      }
      if (kind === 'staff') {
        const body = { name: raw.name, role: raw.role, events: formData.getAll('events') };
        if (!body.events.length) throw new Error('Assign at least one event.');
        const { code } = await api('/api/staff', { method: 'POST', body });
        const url = new URL(`/join?code=${encodeURIComponent(code)}`, location.origin).href;
        closeDialog();
        await loadStaff();
        showDialog('invite', `<div class="modal-panel">
          <div class="modal-head"><div><h2>Invite ready</h2><p>Share this one-time link with ${safe(raw.name)}.</p></div>${iconButton('Close dialog', 'close', 'data-action="close-modal"', 'btn-clear')}</div>
          <input readonly class="field" value="${safe(url)}" aria-label="Staff invite URL">
          <div class="modal-actions">${button('Copy invite link', 'link', 'data-action="copy-invite"', 'btn-primary')}</div>
          </div>`, url);
      }
    } catch (error) {
      if (status) status.textContent = error.message;
      else notify(error.message);
    } finally {
      submit.disabled = false;
    }
  }

  function onDragStart(event) {
    const handle = event.target.closest('[data-drag]');
    if (!handle) return;
    dragRow = Number(handle.dataset.drag);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(dragRow));
    handle.closest('.builder-row').classList.add('dragging');
  }

  function onDragOver(event) {
    const row = event.target.closest('[data-row]');
    if (dragRow == null || !row) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    root.querySelector('.drag-over')?.classList.remove('drag-over');
    row.classList.add('drag-over');
  }

  function onDragEnd() {
    dragRow = undefined;
    root.querySelector('.dragging')?.classList.remove('dragging');
    root.querySelector('.drag-over')?.classList.remove('drag-over');
  }

  function onDrop(event) {
    const row = event.target.closest('[data-row]');
    if (dragRow == null || !row) return;
    event.preventDefault();
    const from = dragRow;
    const to = Number(row.dataset.row);
    onDragEnd();
    if (from === to) return;
    const [field] = state.fields.splice(from, 1);
    state.fields.splice(to, 0, field);
    render();
  }

  const listeners = {
    click: onClick,
    input: onInput,
    change: onChange,
    submit: onSubmit,
    dragstart: onDragStart,
    dragover: onDragOver,
    dragend: onDragEnd,
    drop: onDrop,
    keydown: event => {
      if (event.key === 'Escape' && state.menuOpen && !state.modal) {
        state.menuOpen = false;
        root.querySelector('.shell')?.classList.remove('menu-open');
        root.querySelector('.mobile-toggle')?.setAttribute('aria-expanded', 'false');
        root.querySelector('.mobile-toggle')?.focus();
      }
    }
  };
  for (const [type, listener] of Object.entries(listeners)) root.addEventListener(type, listener);
  window.addEventListener('hashchange', setView);
  const poll = setInterval(() => {
    if (document.hidden || state.modal || state.loading || !root.isConnected) return;
    if (selectedView() === 'overview') {
      void loadStats({ quiet: true });
      void loadVisitors({ quiet: true });
    }
    if (selectedView() === 'reports') void loadStats({ quiet: true });
  }, 12000);
  void loadEvents();
  return () => {
    clearInterval(poll);
    clearTimeout(toastTimeout);
    window.removeEventListener('hashchange', setView);
    for (const [type, listener] of Object.entries(listeners)) root.removeEventListener(type, listener);
  };
}
