const drawings = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  scan: '<path d="M4 9V5a1 1 0 0 1 1-1h4m6 0h4a1 1 0 0 1 1 1v4m0 6v4a1 1 0 0 1-1 1h-4m-6 0H5a1 1 0 0 1-1-1v-4M3 12h18"/>',
  qr: '<rect x="3" y="3" width="6" height="6" rx=".7"/><rect x="15" y="3" width="6" height="6" rx=".7"/><rect x="3" y="15" width="6" height="6" rx=".7"/><path d="M12 3v6m0 3h3v3h3m3-3v3m-9-3v6h3v3m3 0h3v-3m-9 3h.01M6 6h.01M18 6h.01M6 18h.01"/>',
  search: '<circle cx="10.7" cy="10.7" r="6.2"/><path d="m15.5 15.5 4 4"/>',
  pin: '<path d="M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/>',
  camera: '<path d="M5 6.5h3l1.4-2h5.2l1.4 2h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="3.1"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.4"/><path d="m3 17 5-4 3 3 5-6 5 4"/>',
  shield: '<path d="M12 3c3 2 5 2.5 8 3v5c0 4.8-3.5 8.5-8 10-4.5-1.5-8-5.2-8-10V6c3-.5 5-1 8-3Z"/><path d="m8.5 12 2.2 2.2 4.8-4.8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.5v5.7l3.6 2.1"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m7.8 12 2.8 2.8 5.6-5.6"/>',
  alert: '<path d="M10.3 5.1 3.6 17a1.8 1.8 0 0 0 1.6 2.7h13.6a1.8 1.8 0 0 0 1.6-2.7L13.7 5.1a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 3.4h.01"/>',
  close: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
  edit: '<path d="m14 5 5 5M4 20l4.5-1 11-11a2.2 2.2 0 0 0 0-3.1l-.4-.4a2.2 2.2 0 0 0-3.1 0l-11 11L4 20Z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  door: '<path d="M3 21h18M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16m-5-9h1"/>',
};

const states = {
  needs_assignment: { name: 'Link a QR tag', icon: 'qr', mood: 'pending', summary: 'Visitor found. Scan an unused physical QR tag to link it and confirm attendance.' },
  verified: { name: 'Verified · Present', icon: 'check', mood: 'present', summary: 'Attendance recorded successfully.' },
  duplicate: { name: 'Already checked in', icon: 'clock', mood: 'duplicate', summary: 'This visitor already has a confirmed check-in for this entry period.' },
  invalid: { name: 'Invalid pass', icon: 'close', mood: 'invalid', summary: 'Check the code or find the registration by name, mobile number, or visitor ID.' },
  wrong_event: { name: 'Wrong event', icon: 'alert', mood: 'wrong_event', summary: 'This pass belongs to a different event.' },
  cancelled: { name: 'Cancelled registration', icon: 'close', mood: 'cancelled', summary: 'The registration is inactive. Ask an organizer to review it.' },
  pending: { name: 'Pending sync', icon: 'clock', mood: 'pending', summary: 'Saved on this device. This scan will sync automatically when the connection returns.' },
  error: { name: 'Check-in unavailable', icon: 'alert', mood: 'error', summary: 'Try again after checking the connection.' },
};

let scannerLibrary;

function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${drawings[name]}</svg>`;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function time(value, includeDate = false) {
  const instant = new Date(value);
  if (!value || Number.isNaN(instant.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    ...(includeDate ? { day: 'numeric', month: 'short' } : {}),
    hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
  }).format(instant);
}

async function request(path, options) {
  const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout?.(12000), ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const message = typeof data?.error === 'string' ? data.error : data?.error?.message || data?.message;
    const error = new Error(message || 'The check-in service is unavailable. Try again in a moment.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function queueToken(value) {
  if (/^EFQ-[\w-]{43}$/.test(value)) return value;
  return /^[\w-]{43}$/.test(value) ? value : value.match(/(?:^|\/)pass\/([\w-]{43})(?:[/?#]|$)/)?.[1];
}

function getDecoder() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!scannerLibrary) {
    scannerLibrary = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/assets/jsqr.js';
      script.onload = () => window.jsQR ? resolve(window.jsQR) : reject(new Error('The QR reader could not load.'));
      script.onerror = () => reject(new Error('The QR reader could not load.'));
      document.head.append(script);
    }).catch((error) => {
      scannerLibrary = undefined;
      throw error;
    });
  }
  return scannerLibrary;
}

function getScanCode(source, { width, height }, maxSide, decode, canvas, crop) {
  const sourceWidth = crop ? Math.min(width, crop) : width;
  const sourceHeight = crop ? Math.min(height, crop) : height;
  const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  canvas.width = Math.max(1, Math.floor(sourceWidth * scale));
  canvas.height = Math.max(1, Math.floor(sourceHeight * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(source, (width - sourceWidth) / 2, (height - sourceHeight) / 2, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  return decode(frame.data, frame.width, frame.height, { inversionAttempts: 'attemptBoth' })?.data;
}

function getSavedDesk(slug) {
  try {
    return localStorage.getItem(`eventflow-desk-${slug}`) || 'Main entrance';
  } catch {
    return 'Main entrance';
  }
}

function queueStorageKey(slug) {
  return `eventflow-queue-${slug}`;
}

function historyStorageKey(slug) {
  return `eventflow-history-${slug}`;
}

function loadSavedQueue(slug) {
  const map = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(queueStorageKey(slug)) || '[]');
    if (!Array.isArray(raw)) return map;
    for (const entry of raw.slice(0, 500)) {
      const token = queueToken(String(entry?.token || ''));
      const capturedAt = typeof entry?.capturedAt === 'string' && !Number.isNaN(Date.parse(entry.capturedAt))
        ? entry.capturedAt
        : null;
      const office = typeof entry?.office === 'string' && entry.office.trim() ? entry.office.trim().slice(0, 60) : 'Main entrance';
      if (token && capturedAt && !map.has(token)) {
        map.set(token, { office, capturedAt });
      }
    }
  } catch { /* Ignore malformed or unavailable storage */ }
  return map;
}

function persistQueue(slug, queued) {
  try {
    if (!queued.size) {
      localStorage.removeItem(queueStorageKey(slug));
      return;
    }
    const items = [...queued.entries()].slice(0, 500).map(([token, { office, capturedAt }]) => ({
      token,
      office,
      capturedAt,
    }));
    localStorage.setItem(queueStorageKey(slug), JSON.stringify(items));
  } catch { /* Storage quota or private mode fallback: keep in memory */ }
}

function loadSavedHistory(slug) {
  try {
    const raw = JSON.parse(localStorage.getItem(historyStorageKey(slug)) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item) => item && typeof item.checkedAt === 'string' && typeof item.office === 'string')
      .slice(0, 15);
  } catch {
    return [];
  }
}

function persistHistory(slug, entries) {
  try {
    const slim = entries.slice(0, 15).map(({ visitor, checkedAt, office }) => ({
      visitor: visitor ? { id: visitor.id, name: visitor.name } : null,
      checkedAt,
      office,
    }));
    localStorage.setItem(historyStorageKey(slug), JSON.stringify(slim));
  } catch { /* Ignore storage errors */ }
}

function shell(content, actor) {
  const navigation = actor?.role === 'desk'
    ? `<button type="button" class="efd-back" id="efd-signout" style="background:none;border:0">${icon('door')} Sign out</button>`
    : `<a class="efd-back" href="/">${icon('grid')} Admin dashboard</a>`;
  return `<div class="efd"><header class="efd-top"><div class="efd-top-inner">
    <a class="efd-brand" href="/"><img class="efd-brand-mark" src="/assets/eventflow.svg" alt="">EventFlow</a>
    ${navigation}
  </div></header><main class="efd-main">${content}</main></div>`;
}

function deskPage(event, actor, events = []) {
  const picker = events.length
    ? `<label class="efd-event-picker"><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Switch event</span><select class="efd-event-select" id="efd-event-picker" aria-label="Switch event">${events.map((item) => `<option value="${esc(item.slug)}"${item.slug === event.slug ? ' selected' : ''}>${esc(item.name)}</option>`).join('')}</select></label>`
    : '';
  return shell(`<div class="efd-heading"><div>
    <div class="efd-eyebrow">${icon('pin')} ${esc(event.name)}</div>
    <h1>Check-in desk</h1><p>Scan a visitor pass or look up a registration.</p>
  </div><div class="efd-heading-controls">${picker}<span class="efd-network" id="efd-network" role="status">Online</span></div></div>
  <div class="efd-content">
    <section class="efd-card" aria-label="Visitor check-in">
      <div class="efd-tabbar" role="tablist" aria-label="Check-in method">
        <button type="button" class="efd-tab" id="efd-scan-tab" role="tab" aria-selected="true" aria-controls="efd-scan-pane">${icon('scan')} Scan QR code</button>
        <button type="button" class="efd-tab" id="efd-find-tab" role="tab" aria-selected="false" aria-controls="efd-find-pane" tabindex="-1">${icon('search')} Find visitor</button>
      </div>
      <div class="efd-pane" id="efd-scan-pane" role="tabpanel" aria-labelledby="efd-scan-tab">
        <div class="efd-stage" id="efd-stage">
          <div class="efd-stage-off" id="efd-stage-off">
            <span class="efd-reticle" aria-hidden="true">${icon('qr')}</span>
            <strong>Scan a visitor pass</strong><p>Use the camera to scan the QR code on a digital or printed pass.</p>
            <button type="button" class="efd-button efd-camera-on" id="efd-start">${icon('camera')} Start camera</button>
          </div>
          <video id="efd-video" playsinline muted hidden aria-label="Camera view"></video>
          <div class="efd-reticle efd-reticle-live" id="efd-reticle-live" aria-hidden="true" hidden></div>
          <div class="efd-stage-active-actions" id="efd-active-actions" hidden><button type="button" class="efd-button" id="efd-stop">${icon('stop')} Stop camera</button></div>
        </div>
        <div class="efd-scan-tools"><button type="button" class="efd-button" id="efd-upload">${icon('image')} Upload QR image</button>
          <input type="file" id="efd-file" accept="image/*" hidden>
        </div>
        <p class="efd-feedback" role="status" id="efd-camera-feedback" hidden></p>
        <form class="efd-token-form" id="efd-token-form">
          <label for="efd-token">Pass code or link</label>
          <div class="efd-input-row"><input id="efd-token" name="pass" type="text" autocomplete="off" maxlength="2048" placeholder="Paste a pass code or link" required><button class="efd-button efd-primary" type="submit">Verify pass</button></div>
        </form>
      </div>
      <div class="efd-pane" id="efd-find-pane" role="tabpanel" aria-labelledby="efd-find-tab" hidden>
        <form class="efd-find-form" id="efd-find-form">
          <label for="efd-query">Search registrations</label>
          <div class="efd-input-row"><input id="efd-query" type="search" autocomplete="off" maxlength="120" minlength="2" placeholder="Name, mobile or visitor ID" required><button class="efd-button efd-primary" type="submit">${icon('search')} Search</button></div>
        </form>
        <div class="efd-find-list" id="efd-matches" aria-live="polite"></div>
      </div>
    </section>
    <div class="efd-side">
      <section class="efd-card efd-side-card" aria-labelledby="efd-result-title">
        <h2 class="efd-side-title" id="efd-result-title">${icon('shield')} Verification result</h2>
        <div class="efd-result" id="efd-result" aria-live="polite">
          <div class="efd-result-empty">${icon('scan')}<strong>Ready to verify</strong><p>The check-in status and visitor details appear here.</p></div>
        </div>
        <form id="efd-qr-assignment" class="efd-qr-assignment" hidden>
          <strong id="efd-qr-person"></strong><p>Scan the preprinted tag with the camera, upload its QR image, or paste its code below. Attendance is confirmed only after linking.</p>
          <label for="efd-qr-code">Prebuilt QR code</label><input id="efd-qr-code" autocomplete="off" placeholder="EFQ-…" required>
          <button class="efd-button efd-primary" type="submit">Link tag &amp; check in</button>
          <button class="efd-button" id="efd-qr-cancel" type="button">Cancel linking</button>
        </form>
        <div id="efd-qr-issued" hidden></div>
        <div class="efd-pending" id="efd-sync" hidden><p id="efd-sync-text"></p><button type="button" class="efd-button" id="efd-sync-button">Sync pending scans</button></div>
      </section>
      <section class="efd-card efd-side-card" aria-labelledby="efd-activity-title">
        <h2 class="efd-side-title" id="efd-activity-title">${icon('clock')} Desk activity</h2>
        <div class="efd-desk-info"><span id="efd-desk-name"></span><button type="button" class="efd-desk-edit" id="efd-desk-edit" aria-label="Change desk name">${icon('edit')}</button></div>
        <form class="efd-find-form" id="efd-desk-form" hidden>
          <label for="efd-desk-input">Desk name</label><div class="efd-input-row"><input id="efd-desk-input" type="text" maxlength="60" required><button type="submit" class="efd-button">Save</button></div>
        </form>
        <div id="efd-history"><p class="efd-list-empty">Verified scans from this session will appear here.</p></div>
      </section>
    </div>
  </div>`, actor);
}

function renderResult(container, status, visitor, checkedAt, message, attendanceDate) {
  const result = states[status] || states.error;
  const attendanceInstant = new Date(`${attendanceDate}T00:00:00+05:30`);
  const attendanceLabel = Number.isFinite(attendanceInstant.getTime()) ? new Intl.DateTimeFormat('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
  }).format(attendanceInstant) : '';
  const details = visitor ? [
    ['Visitor ID', visitor.id], ['Category', visitor.category], ['Mobile', visitor.mobile],
    ['WhatsApp', visitor.whatsapp], ['Email', visitor.email], ['Attendance day', attendanceLabel],
    ['Confirmed', time(checkedAt || visitor.checkedAt, true)],
  ].filter(([, value]) => value) : [];
  container.innerHTML = `<div class="efd-result-status" data-state="${result.mood}">${icon(result.icon)} ${result.name}</div>
    ${visitor?.name ? `<h3 class="efd-result-name">${esc(visitor.name)}</h3>` : ''}<p>${esc(message || result.summary)}</p>
    ${details.length ? `<dl>${details.map(([label, value]) => `<dt>${label}</dt><dd>${esc(value)}</dd>`).join('')}</dl>` : ''}`;
}

export async function renderDesk(root, slug, actor) {
  let event;
  let events = [];
  root.innerHTML = shell('<div class="efd-heading"><div><h1>Check-in desk</h1><p role="status">Getting the event ready…</p></div></div>', actor);
  try {
    const [eventsRes, eventRes] = await Promise.all([
      request('/api/events').catch(() => ({ events: [] })),
      slug ? request(`/api/events/${encodeURIComponent(slug)}`).catch((err) => ({ __error: err })) : Promise.resolve(null),
    ]);
    events = eventsRes?.events || [];
    if (eventRes && !eventRes.__error) {
      ({ event } = eventRes);
    } else if (!slug && events.length) {
      event = events[0];
      slug = event.slug;
      history.replaceState(history.state, '', `/desk/${encodeURIComponent(slug)}`);
    } else if (eventRes?.__error) {
      throw eventRes.__error;
    }
    if (!event) throw new Error('Choose an event from your dashboard to start check-in.');
    if (!events.some((item) => item.slug === event.slug)) events = [event, ...events];
  } catch (error) {
    const message = error.status === 401 || error.status === 403 ? 'Sign in from the dashboard with access to this event.' : error.message;
    root.innerHTML = shell(`<div class="efd-heading"><div><h1>Check-in desk</h1><p role="alert">${esc(message)}</p></div></div>`, actor);
    return;
  }
  const url = `/api/events/${encodeURIComponent(event.slug)}`;

  root.innerHTML = deskPage(event, actor, events);
  const select = (id) => root.querySelector(`#efd-${id}`);
  const network = select('network');
  const result = select('result');
  const video = select('video');
  const liveReticle = select('reticle-live');
  const canvas = document.createElement('canvas');
  const feedback = select('camera-feedback');
  const checkedHere = loadSavedHistory(slug);
  const queued = loadSavedQueue(slug);
  let desk = getSavedDesk(slug);
  let stream;
  let scanCycle;
  let cameraOperation = 0;
  let inFlight = false;
  let syncing = false;
  let lastToken;
  let emptyFrames = 0;
  let pendingVisitor = null;
  let issuedTag = null;
  select('qr-assignment').addEventListener('submit', e => {
    e.preventDefault();
    void verify({ token: select('qr-code').value.trim() });
  });
  select('qr-cancel').onclick = () => {
    pendingVisitor = null;
    select('qr-assignment').hidden = true;
    select('qr-code').value = '';
    lastToken = undefined;
    renderResult(result, 'pending', null, null, 'Linking cancelled. No new attendance was recorded. Scan another visitor pass.');
  };
  select('qr-issued').addEventListener('click', async e => {
    const button = e.target.closest('button');
    if (!button || !issuedTag) return;
    button.disabled = true;
    try {
      const { openQrPrint } = await import('/assets/qr.js');
      const tag = issuedTag;
      openQrPrint(event, [tag], jobId => request(`${url}/qrs/print`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tokens: [tag.token], jobId }),
      }));
    } catch (error) { showFeedback(error.message, true); }
    finally { button.disabled = false; }
  });

  select('desk-name').textContent = desk;
  select('event-picker')?.addEventListener('change', (changeEvent) => {
    const nextSlug = changeEvent.currentTarget.value;
    if (!nextSlug || nextSlug === event.slug) return;
    stopCamera();
    location.assign(`/desk/${encodeURIComponent(nextSlug)}`);
  });
  select('signout')?.addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' }).catch(() => {});
    location.replace('/');
  });

  function showFeedback(message, error = false) {
    feedback.textContent = message;
    feedback.hidden = !message;
    feedback.dataset.error = String(error);
  }

  function setCamera(active) {
    select('stage-off').hidden = active;
    select('reticle-live').hidden = !active;
    select('active-actions').hidden = !active;
    video.hidden = !active;
  }

  function stopCamera() {
    cameraOperation += 1;
    clearTimeout(scanCycle);
    for (const track of stream?.getTracks() || []) track.stop();
    stream = undefined;
    video.srcObject = null;
    lastToken = undefined;
    emptyFrames = 0;
    select('start').disabled = false;
    setCamera(false);
  }

  function refreshHistory() {
    if (checkedHere.length === 0) return;
    select('history').innerHTML = `<ul class="efd-history">${checkedHere.slice(0, 5).map(({ visitor, checkedAt, office }) => `<li><span><strong>${esc(visitor?.name || 'Visitor')}</strong><small>${esc(office)}</small></span><time datetime="${esc(checkedAt)}">${esc(time(checkedAt))}</time></li>`).join('')}</ul>`;
  }

  function refreshQueue() {
    select('sync').hidden = queued.size === 0;
    select('sync-button').disabled = !navigator.onLine || syncing;
    select('sync-text').textContent = `${queued.size} pending ${queued.size === 1 ? 'scan' : 'scans'} saved on this device. ${navigator.onLine ? 'Ready to sync.' : 'Will sync automatically when back online.'}`;
    if (queued.size) window.addEventListener('beforeunload', guardQueue);
    else window.removeEventListener('beforeunload', guardQueue);
  }

  function guardQueue(event) {
    if (!queued.size) return;
    event.preventDefault();
    event.returnValue = true;
  }

  function queueScan(code, office, capturedAt) {
    const token = queueToken(code);
    if (!token) {
      renderResult(result, 'invalid');
      return;
    }
    if (!queued.has(token)) {
      queued.set(token, { office, capturedAt });
      persistQueue(slug, queued);
    }
    renderResult(result, 'pending');
    refreshQueue();
    revealResult();
  }

  function updateNetwork() {
    network.toggleAttribute('data-offline', !navigator.onLine);
    network.textContent = navigator.onLine ? 'Online' : 'Offline';
    refreshQueue();
  }

  function revealResult() {
    if (window.innerWidth < 780) result.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }

  async function verify(payload, office = desk, fromQueue = false) {
    if (inFlight) return false;
    const linking = pendingVisitor;
    if (linking) {
      if (!/^EFQ-[\w-]{43}$/.test(payload.token || '')) {
        showFeedback('Scan an unused prebuilt QR tag for this visitor, or cancel linking first.', true);
        return false;
      }
      if (!navigator.onLine) {
        showFeedback('Reconnect before assigning this physical QR. The visitor has not been checked in.', true);
        return false;
      }
      payload = { visitorId: linking.id, assignQr: payload.token, ...(linking.capturedAt ? { capturedAt: linking.capturedAt } : {}) };
      office = linking.office;
    }
    const attemptedAt = new Date().toISOString();
    if (!navigator.onLine && payload.token) {
      queueScan(payload.token, office, attemptedAt);
      return false;
    }
    inFlight = true;
    result.setAttribute('aria-busy', 'true');
    const activeControls = root.querySelectorAll('#efd-token-form button:not(:disabled), #efd-find-form button:not(:disabled), #efd-matches button:not(:disabled)');
    for (const button of activeControls) button.disabled = true;
    try {
      const { status, visitor, checkedAt, attendanceDate, handtag } = await request(`${url}/check-in`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...payload, desk: office }),
      });
      if (status === 'needs_assignment') {
        pendingVisitor = { id: visitor.id, sourceToken: payload.token, capturedAt: payload.capturedAt, office };
        select('qr-person').textContent = `Assign tag to ${visitor.name} (${visitor.id})`;
        select('qr-assignment').hidden = false;
        select('qr-code').value = '';
        select('qr-issued').hidden = true;
        issuedTag = null;
        renderResult(result, status, visitor);
        revealResult();
        return false;
      }
      if (!Object.hasOwn(states, status) || status === 'pending' || status === 'error') {
        throw new Error('The server could not confirm the check-in.');
      }
      renderResult(result, status, visitor, checkedAt, null, attendanceDate);
      if (linking && ['verified', 'duplicate'].includes(status)) {
        if (linking.sourceToken) queued.delete(queueToken(linking.sourceToken));
        pendingVisitor = null;
        select('qr-assignment').hidden = true;
        select('qr-code').value = '';
        persistQueue(slug, queued);
      }
      issuedTag = ['verified', 'duplicate'].includes(status) ? handtag : null;
      select('qr-issued').hidden = !issuedTag;
      select('qr-issued').innerHTML = issuedTag ? `<p><strong>${esc(issuedTag.label)}</strong> linked to this visitor.</p><button type="button" class="efd-button">Print QR tag</button>` : '';
      if (status === 'verified') {
        checkedHere.unshift({ visitor, checkedAt: checkedAt || new Date().toISOString(), office });
        if (checkedHere.length > 15) checkedHere.length = 15;
        persistHistory(slug, checkedHere);
        refreshHistory();
      }
      if (payload.token) {
        queued.delete(queueToken(payload.token));
        persistQueue(slug, queued);
      }
      refreshQueue();
      if (!fromQueue) revealResult();
      return true;
    } catch (error) {
      if (!error.status && (error instanceof TypeError || error.name === 'TimeoutError') && payload.token) {
        queueScan(payload.token, office, attemptedAt);
      } else {
        renderResult(result, 'error', null, null, error.message);
        if (!fromQueue) revealResult();
      }
      return false;
    } finally {
      inFlight = false;
      result.setAttribute('aria-busy', 'false');
      for (const button of activeControls) button.disabled = false;
    }
  }

  async function syncPending() {
    if (syncing || inFlight || pendingVisitor || !navigator.onLine || queued.size === 0) return;
    syncing = true;
    refreshQueue();
    try {
      for (const [token, { office, capturedAt }] of [...queued.entries()]) {
        const done = await verify({ token, capturedAt }, office, true);
        if (!done) break;
      }
    } finally {
      syncing = false;
      refreshQueue();
    }
  }

  function announceNetwork(event) {
    if (!network.isConnected) return;
    updateNetwork();
    if (event.type === 'online') void syncPending();
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      showFeedback('Camera access is unavailable here. Upload a QR image or paste a pass code.', true);
      return;
    }
    const operation = ++cameraOperation;
    select('start').disabled = true;
    showFeedback('Opening the camera…');
    try {
      const decode = await getDecoder();
      if (operation !== cameraOperation) return;
      const nextStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
      if (operation !== cameraOperation || !video.isConnected) {
        for (const track of nextStream.getTracks()) track.stop();
        return;
      }
      stream = nextStream;
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (operation !== cameraOperation) return;
      setCamera(true);
      showFeedback('Hold the QR code inside the frame.');
      const scanFrame = () => {
        if (!video.isConnected) {
          stopCamera();
          return;
        }
        if (!stream || operation !== cameraOperation) return;
        if (!inFlight && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
          const width = video.videoWidth;
          const height = video.videoHeight;
          const displayScale = Math.max(video.clientWidth / width, video.clientHeight / height);
          const crop = liveReticle.clientWidth * 1.3 / displayScale;
          try {
            const token = getScanCode(video, { width, height }, 720, decode, canvas, crop);
            if (token) {
              emptyFrames = 0;
              if (token !== lastToken) {
                lastToken = token;
                void verify({ token });
              }
            } else if (++emptyFrames >= 6) {
              lastToken = undefined;
            }
          } catch {
            stopCamera();
            showFeedback('The camera feed could not be read. Restart the camera or upload a QR image.', true);
            return;
          }
        }
        scanCycle = setTimeout(scanFrame, 180);
      };
      scanFrame();
    } catch (error) {
      if (operation !== cameraOperation) return;
      stopCamera();
      const message = error.name === 'NotAllowedError' ? 'Camera permission is off. Allow it in your browser or upload a QR image.'
        : error.name === 'NotFoundError' ? 'A camera could not be found. Upload a QR image or enter the pass code.'
        : 'The camera could not start. Try again, upload a QR image, or enter the pass code.';
      showFeedback(message, true);
    }
  }

  function chooseTab(mode, focus = false) {
    const scan = mode === 'scan';
    for (const name of ['scan', 'find']) {
      const tab = select(`${name}-tab`);
      const active = name === mode;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      select(`${name}-pane`).hidden = !active;
      if (active && focus) tab.focus();
    }
    if (scan) return;
    stopCamera();
    showFeedback('');
  }

  select('scan-tab').addEventListener('click', () => chooseTab('scan'));
  select('find-tab').addEventListener('click', () => chooseTab('find'));
  root.querySelector('.efd-tabbar').addEventListener('keydown', (event) => {
    const choices = { ArrowLeft: 'scan', ArrowRight: 'find', Home: 'scan', End: 'find' };
    if (!Object.hasOwn(choices, event.key)) return;
    event.preventDefault();
    chooseTab(choices[event.key], true);
  });
  select('start').addEventListener('click', () => { void startCamera(); });
  select('stop').addEventListener('click', () => { stopCamera(); showFeedback(''); });
  select('upload').addEventListener('click', () => select('file').click());
  select('file').addEventListener('change', async (event) => {
    const [file] = event.currentTarget.files;
    event.currentTarget.value = '';
    if (!file) return;
    stopCamera();
    if (!file.type.startsWith('image/') || file.size > 15 * 1024 * 1024) {
      showFeedback('Choose an image under 15 MB.', true);
      return;
    }
    showFeedback('Reading the QR image…');
    const imageCanvas = document.createElement('canvas');
    const imageSource = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = imageSource;
      const [decode] = await Promise.all([getDecoder(), image.decode()]);
      const token = getScanCode(image, { width: image.naturalWidth, height: image.naturalHeight }, 1500, decode, imageCanvas);
      if (!token) {
        showFeedback('No QR code found. Try a clear image or paste the pass code.', true);
        return;
      }
      showFeedback('QR code read.');
      await verify({ token });
    } catch {
      showFeedback('This image could not be read. Try a PNG or JPEG image.', true);
    } finally {
      URL.revokeObjectURL(imageSource);
    }
  });

  select('token-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = select('token');
    const token = input.value.trim();
    if (token && await verify({ token })) input.value = '';
  });

  select('find-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const query = select('query').value.trim();
    if (query.length < 2) return;
    const list = select('matches');
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    list.innerHTML = '<p class="efd-helper">Searching registrations…</p>';
    try {
      const { visitors } = await request(`${url}/visitors?q=${encodeURIComponent(query)}`);
      if (!visitors?.length) {
        list.innerHTML = '<p class="efd-helper">No matching registrations found.</p>';
        return;
      }
      list.innerHTML = visitors.slice(0, 40).map((visitor) => {
        const label = visitor.status === 'cancelled' ? 'Cancelled' : 'Check in';
        return `<div class="efd-match"><span><strong>${esc(visitor.name)}</strong><small>${[visitor.id, visitor.mobile, visitor.category].filter(Boolean).map(esc).join(' · ')}</small></span><button type="button" class="efd-button" data-visitor="${esc(visitor.id)}" ${visitor.status === 'cancelled' ? 'disabled' : ''}>${label}</button></div>`;
      }).join('');
    } catch (error) {
      list.innerHTML = `<p class="efd-feedback" data-error="true">${esc(error.message)}</p>`;
    } finally {
      button.disabled = false;
    }
  });

  select('matches').addEventListener('click', (event) => {
    const visitorId = event.target.closest('[data-visitor]')?.dataset.visitor;
    if (visitorId) void verify({ visitorId });
  });

  select('desk-edit').addEventListener('click', () => {
    const form = select('desk-form');
    form.hidden = !form.hidden;
    if (form.hidden) return;
    select('desk-input').value = desk;
    select('desk-input').focus();
  });
  select('desk-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const value = select('desk-input').value.trim();
    if (!value) return;
    desk = value;
    select('desk-name').textContent = desk;
    select('desk-form').hidden = true;
    select('desk-edit').focus();
    try { localStorage.setItem(`eventflow-desk-${slug}`, desk); } catch { /* The desk name remains available for this session. */ }
  });
  select('sync-button').addEventListener('click', () => { void syncPending(); });
  window.addEventListener('online', announceNetwork);
  window.addEventListener('offline', announceNetwork);
  window.addEventListener('pagehide', stopCamera, { once: true });
  refreshHistory();
  updateNetwork();
  if (navigator.onLine && queued.size) void syncPending();
}
