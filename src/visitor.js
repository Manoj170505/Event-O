import qrcode from './vendor/qrcode-generator.mjs';

const iconPaths = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 15h2m4 0h2"/>',
  location: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.3 3 3.5 6 3.5 9s-1.2 6-3.5 9c-2.3-3-3.5-6-3.5-9S9.7 6 12 3Z"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  ticket: '<path d="M4 6h16a1 1 0 0 1 1 1v2.5a2.5 2.5 0 0 0 0 5V17a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2.5a2.5 2.5 0 0 0 0-5V7a1 1 0 0 1 1-1Z"/><path d="M14 6v2m0 3v2m0 3v2"/>',
  phone: '<path d="m8 3 3 4-2 2c1 3 3 5 6 6l2-2 4 3-1 3a2 2 0 0 1-2 1C10 19 5 14 4 6a2 2 0 0 1 1-2l3-1Z"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v2"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  message: '<path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5 8 8 0 0 1-3.2-.6L4 20l1.6-4.3a7.5 7.5 0 1 1 14.4-4.2Z"/><path d="M9 12h.01M12 12h.01M15 12h.01"/>',
  print: '<path d="M7 8V3h10v5M7 17H4V9h16v8h-3"/><path d="M7 14h10v7H7zm9-3h1"/>',
};

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
});
const defaultPrivacy = 'The organizer uses your details to manage registration and verify your pass at the event.';
const privacyConsentField = '__visitor_privacy_consent';

const textEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => textEntities[character]);
}

function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${iconPaths[name]}</svg>`;
}

function webUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value, location.origin);
    if (url.username || url.password) return '';
    if (url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === location.origin)) return url.href;
  } catch {
    return '';
  }
  return '';
}

function imageUrl(value) {
  if (/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(value ?? '')) return value;
  return webUrl(value);
}

function dateLabel(value) {
  if (!value) return '';
  const localTime = /^\d{4}-\d{2}-\d{2}T\d\d:\d\d$/.test(value);
  const date = new Date(localTime ? `${value}:00+05:30` : value);
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}

function dateRange(event) {
  const start = dateLabel(event.startsOn);
  const end = dateLabel(event.endsOn);
  return start && end && start !== end ? `${start} – ${end}` : start || end;
}

function timeBoundary(value, endOfDay) {
  if (!value) return Number.NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return Date.parse(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00'}+05:30`);
  }
  if (/^\d{4}-\d{2}-\d{2}T\d\d:\d\d$/.test(value)) {
    return Date.parse(`${value}:${endOfDay ? '59.999' : '00'}+05:30`);
  }
  return Date.parse(value);
}

function registrationMessage(event) {
  const now = Date.now();
  if (timeBoundary(event.registrationOpens, false) > now) {
    const label = dateLabel(event.registrationOpens);
    return label ? `Visitor registration opens on ${label}.` : 'Visitor registration will open soon.';
  }
  if (['closed', 'inactive', 'archived', 'draft'].includes(event.status) || timeBoundary(event.registrationCloses, true) < now) {
    return 'Visitor registration for this event has closed.';
  }
  return '';
}

function themeColors(event) {
  const color = /^#[0-9a-f]{6}$/i.test(event.color ?? '') ? event.color : '#115435';
  const rgb = color.slice(1).match(/../g).map(hex => parseInt(hex, 16));
  const light = rgb.map(channel => {
    const value = channel / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  const luminance = light[0] * .2126 + light[1] * .7152 + light[2] * .0722;
  const base = [13, 41, 30];
  const dark = rgb.map((channel, index) => Math.round(channel * .36 + base[index] * .64).toString(16).padStart(2, '0'));
  return { brand: luminance <= .18 ? color : `#${dark.join('')}`, accent: color };
}

function setTheme(site, event) {
  const { brand, accent } = themeColors(event);
  site.style.setProperty('--visitor-brand', brand);
  site.style.setProperty('--visitor-accent', accent);
}

function topBar(event) {
  const home = webUrl(event.website);
  const logo = imageUrl(event.logo);
  return `<header class="visitor-top">
    <div class="visitor-top-brand">
      ${logo ? `<img src="${esc(logo)}" alt="${esc(event.name)}" referrerpolicy="no-referrer">` : topBarFallback(event)}
    </div>
    ${home ? `<a class="visitor-top-link" href="${esc(home)}" target="_blank" rel="noopener noreferrer">${icon('globe')} Event website</a>` : ''}
  </header>`;
}

function topBarFallback(event) {
  return `<span class="visitor-brand-mark">${icon('ticket')}</span><span>${esc(event.name)}</span>`;
}

function watchBrandImages(site, event) {
  site.querySelector('.visitor-top-brand img')?.addEventListener('error', eventError => {
    eventError.currentTarget.parentElement.innerHTML = topBarFallback(event);
  });
  site.querySelector('.visitor-hero-photo')?.addEventListener('error', eventError => {
    eventError.currentTarget.parentElement.classList.remove('has-photo');
    eventError.currentTarget.remove();
  });
  site.querySelector('.visitor-ticket-head img')?.addEventListener('error', eventError => eventError.currentTarget.remove());
}

function footer(event) {
  const phoneLinks = [event.phone, event.phone2].filter(Boolean).map(number =>
    `<a href="tel:${esc(String(number).replace(/[^\d+]/g, ''))}">${icon('phone')}${esc(number)}</a>`,
  );
  return `<footer class="visitor-footer">
    <span>Visitor registration · Powered by EventFlow</span>
    ${phoneLinks.length ? `<div><span>Organizer support</span>${phoneLinks.join('')}</div>` : ''}
  </footer>`;
}

function renderHero(event) {
  const photo = imageUrl(event.banner);
  const date = dateRange(event);
  const isExpo = event.id === 'genz-agri-expo-2027';
  const themeLine = isExpo ? 'Agriculture. Innovation. Sustainability.' : event.name;
  const headline = isExpo && event.tagline === 'Growing a better tomorrow.'
    ? 'Growing a <span class="visitor-emphasis">better tomorrow.</span>'
    : esc(event.tagline || event.name);
  const titleDiffers = Boolean(event.tagline && event.tagline !== event.name);
  const address = String(event.address || '');
  const venue = String(event.venue || '');
  const region = address.startsWith(`${venue}, `) ? address.slice(venue.length + 2) : address;
  return `<section class="visitor-editorial" aria-labelledby="visitor-hero-title">
    <div class="visitor-hero${photo ? ' has-photo' : ''}">
      ${photo ? `<img class="visitor-hero-photo" src="${esc(photo)}" alt="" referrerpolicy="no-referrer" fetchpriority="high">` : ''}
      ${isExpo || titleDiffers ? `<p class="visitor-kicker">${esc(themeLine)}</p>` : ''}
      <h1 id="visitor-hero-title">${headline}</h1>
      ${event.description ? `<p class="visitor-hero-description">${esc(event.description)}</p>` : ''}
    </div>
    ${date || venue || address ? `<dl class="visitor-details">
      ${date ? `<div>${icon('calendar')}<dt>Event dates</dt><dd>${esc(date)}</dd></div>` : ''}
      ${venue || address ? `<div>${icon('location')}<dt>Venue</dt><dd>${esc(venue || address)}</dd>
        ${venue && region && region !== venue ? `<dd class="visitor-venue-address">${esc(region)}</dd>` : ''}</div>` : ''}
    </dl>` : ''}
  </section>`;
}

const autocomplete = { name: 'name', mobile: 'tel', whatsapp: 'tel', email: 'email', organization: 'organization', city: 'address-level2', state: 'address-level1', country: 'country-name' };
const hints = { name: 'As you’d like it on your pass' };

function fieldOptions(field) {
  if (Array.isArray(field.options)) return field.options.map(option => typeof option === 'string' ? option : option.label);
  return typeof field.options === 'string' ? field.options.split(/\n|,/).map(option => option.trim()).filter(Boolean) : [];
}

function renderField(field, index) {
  const type = field.type;
  const id = `visitor-field-${index}`;
  const name = esc(field.key);
  const label = esc(field.label);
  const mark = field.required ? ' <span aria-hidden="true" class="visitor-required">*</span>' : '';
  const required = field.required ? ' required' : '';
  const hint = field.hint || (Object.hasOwn(hints, field.key) ? hints[field.key] : '');
  const description = hint ? ` aria-describedby="${id}-hint"` : '';
  const attributes = `id="${id}" name="${name}"${required}${description}`;
  const htmlType = { email: 'email', number: 'number', date: 'date', phone: 'tel', mobile: 'tel', whatsapp: 'tel', tel: 'tel' }[type] || 'text';
  const isPhone = htmlType === 'tel' || ['mobile', 'whatsapp'].includes(field.key);
  const choices = fieldOptions(field);
  const wide = field.key === 'name' || ['radio', 'checkbox', 'textarea'].includes(type) ? ' is-wide' : '';

  if (type === 'radio') {
    return `<fieldset class="visitor-field${wide}">
      <legend>${label}${mark}</legend>
      ${choices.map((choice, position) => `<label class="visitor-choice">
        <input type="radio" name="${name}" value="${esc(choice)}"${position === 0 ? required : ''}>${esc(choice)}
      </label>`).join('')}
    </fieldset>`;
  }
  if (type === 'checkbox') {
    return `<div class="visitor-field${wide}">
      <label class="visitor-choice"><input type="checkbox" ${attributes}> <span>${label}${mark}</span></label>
      ${hint ? `<p id="${id}-hint" class="visitor-hint">${esc(hint)}</p>` : ''}
    </div>`;
  }

  let control = '';
  if (type === 'select' || type === 'dropdown') {
    control = `<div class="visitor-select">
      <select class="visitor-control" ${attributes}><option value="">Select an option</option>
        ${choices.map(choice => `<option>${esc(choice)}</option>`).join('')}
      </select>${icon('chevron')}
    </div>`;
  } else if (type === 'textarea') {
    control = `<textarea class="visitor-control" ${attributes} rows="3" maxlength="${Number(field.maxLength) || 3000}"></textarea>`;
  } else {
    const inputType = isPhone ? 'tel' : htmlType;
    const lengthCap = isPhone ? 25 : inputType === 'email' ? 254 : 3000;
    const maxLength = ['number', 'date'].includes(inputType) ? '' : ` maxlength="${Math.min(Number(field.maxLength) || 320, lengthCap)}"`;
    const phoneOptions = isPhone ? ' inputmode="tel" placeholder="+91" pattern="[+0-9\\s\\(\\).\\-]{8,25}" title="Enter a valid phone number, with a country code if needed."' : '';
    const step = inputType === 'number' ? ' step="any"' : '';
    const fill = Object.hasOwn(autocomplete, field.key) ? ` autocomplete="${autocomplete[field.key]}"` : '';
    control = `<input class="visitor-control" ${attributes} type="${inputType}"${maxLength}${phoneOptions}${step}${fill}>`;
  }
  return `<div class="visitor-field${wide}"><label for="${id}">${label}${mark}</label>${control}
    ${hint ? `<p id="${id}-hint" class="visitor-hint">${esc(hint)}</p>` : ''}</div>`;
}

function renderForm(event) {
  const closed = registrationMessage(event);
  const privacy = typeof event.privacy === 'string' && event.privacy.trim() ? event.privacy : defaultPrivacy;
  return `<section class="visitor-form-card" id="visitor-registration" aria-labelledby="visitor-form-title">
    <header class="visitor-form-header">
      <p class="visitor-kicker">Visitor registration</p>
      <h2 id="visitor-form-title">${closed ? 'Registration status' : 'Get your visitor pass'}</h2>
      <p>${closed ? esc(closed) : 'Fill in your details to receive your QR pass for entry.'}</p>
    </header>
    ${closed ? '' : `<form class="visitor-form">
      <div class="visitor-fields">${event.fields.map(renderField).join('')}</div>
      <div class="visitor-consent">
        <label class="visitor-choice"><input type="checkbox" name="${privacyConsentField}" required aria-describedby="visitor-privacy">
          <span>I agree to the use of my details for this event. <span aria-hidden="true" class="visitor-required">*</span></span>
        </label>
        <span id="visitor-privacy" class="visitor-form-note visitor-privacy-text">${esc(privacy)}</span>
      </div>
      <p role="alert" class="visitor-error" hidden></p>
      <div class="visitor-form-end">
        <button class="visitor-button" type="submit">${icon('ticket')}<span>Generate visitor pass</span></button>
        ${/qr\b/i.test(privacy) ? '' : `<p class="visitor-form-note">${icon('lock')}<span>Your QR code contains a secure pass token.</span></p>`}
      </div>
    </form>`}
  </section>`;
}

async function callApi(url, options) {
  const response = await fetch(url, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Please try again in a moment.');
  return payload;
}

function setError(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

function renderMessage(site, title, message, backLink = '') {
  site.innerHTML = `<main class="visitor-message"><h1>${esc(title)}</h1><p>${esc(message)}</p>
    ${backLink ? `<a class="visitor-button" href="${esc(backLink)}">Try again</a>` : ''}
  </main>`;
}

function showRegistration(site, event) {
  setTheme(site, event);
  document.title = `Register · ${event.name}`;
  site.innerHTML = `${topBar(event)}
    <main class="visitor-main">${renderHero(event)}${renderForm(event)}</main>${footer(event)}`;
  watchBrandImages(site, event);
  const form = site.querySelector('form');
  if (!form) return;
  form.addEventListener('submit', async submit => {
    submit.preventDefault();
    const error = form.querySelector('.visitor-error');
    const button = form.querySelector('button[type="submit"]');
    const label = button.querySelector('span');
    setError(error, '');
    button.disabled = true;
    label.textContent = 'Generating your pass…';
    try {
      const input = new FormData(form);
      const values = Object.fromEntries(event.fields.map(field => [
        field.key, field.type === 'checkbox' ? input.has(field.key) : String(input.get(field.key) ?? '').trim(),
      ]));
      const { pass } = await callApi(`/api/public/${encodeURIComponent(event.slug)}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values, consent: input.has(privacyConsentField) }),
      });
      showPass(site, pass);
      history.replaceState(history.state, '', `/pass/${encodeURIComponent(pass.token)}`);
      window.scrollTo(0, 0);
      site.querySelector('#visitor-pass-title').focus({ preventScroll: true });
    } catch (failure) {
      setError(error, failure.message || 'We could not get your pass. Please try again.');
      button.disabled = false;
      label.textContent = 'Generate visitor pass';
    }
  });
}

function paintQr(context, qr, x, y, width) {
  const count = qr.getModuleCount();
  const module = Math.floor(width / (count + 8));
  const pad = Math.floor((width - count * module) / 2);
  context.fillStyle = '#fff';
  context.fillRect(x, y, width, width);
  context.fillStyle = '#0d1d14';
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (qr.isDark(row, column)) context.fillRect(x + pad + column * module, y + pad + row * module, module, module);
    }
  }
}

function passField(label, value) {
  return value ? `<div><dt class="visitor-ticket-label">${esc(label)}</dt><dd>${esc(value)}</dd></div>` : '';
}

function setupPassEmail(site, pass) {
  const panel = site.querySelector('.visitor-email-delivery');
  const message = panel.querySelector('[role="status"]');
  const retry = panel.querySelector('button');
  const error = site.querySelector('.visitor-error');
  const passApi = `/api/pass/${encodeURIComponent(pass.token)}`;
  let state;
  let canSend;

  function setDelivery(next, available) {
    state = next;
    canSend = available;
    const copy = {
      queued: 'Your pass email is being sent to the registration address.',
      sent: 'Your pass was emailed to the registration address.',
      failed: 'We couldn’t email your pass. You can still download it.',
      unavailable: canSend ? 'This pass hasn’t been emailed yet.' : 'Email delivery is unavailable for this pass.',
    }[state] || '';
    panel.dataset.state = state || '';
    if (message.textContent !== copy) message.textContent = copy;
    retry.textContent = state === 'failed' ? 'Retry email' : 'Email pass';
    retry.hidden = !canSend || state === 'queued' || state === 'sent';
    panel.hidden = !copy && retry.hidden;
  }

  async function checkQueued() {
    for (const delay of [1000, 2000, 4000, 8000, 15000, 20000, 25000, 22000]) {
      await new Promise(resolve => setTimeout(resolve, delay));
      if (!panel.isConnected || state !== 'queued') return;
      try {
        const { pass: current } = await callApi(passApi, { cache: 'no-store' });
        if (!panel.isConnected) return;
        setDelivery(current.emailStatus, current.delivery?.email);
        if (state !== 'queued') return;
      } catch {
        // Keep the last status when a request fails temporarily.
      }
    }
    if (panel.isConnected && state === 'queued') {
      message.textContent = 'Your pass email is still processing. You can download your pass now.';
    }
  }

  setDelivery(pass.emailStatus, pass.delivery?.email);
  if (state === 'queued') void checkQueued();

  retry.addEventListener('click', async () => {
    retry.disabled = true;
    setError(error, '');
    message.textContent = 'Requesting email delivery…';
    try {
      const { delivery } = await callApi(`${passApi}/deliver`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: 'email' }),
      });
      setDelivery(delivery.status, canSend);
      if (retry.hidden && document.activeElement === retry) message.focus({ preventScroll: true });
      if (state === 'queued') void checkQueued();
    } catch (failure) {
      setDelivery(state, canSend);
      setError(error, failure.message || 'We couldn’t request email delivery. Try again in a moment.');
    } finally {
      retry.disabled = false;
    }
  });
}

function showPass(site, pass) {
  const { event } = pass;
  setTheme(site, event);
  document.title = `Visitor pass · ${event.name}`;
  const logo = imageUrl(event.logo);
  const qr = qrcode(0, 'M');
  qr.addData(pass.token, 'Byte');
  qr.make();
  const qrWidth = (qr.getModuleCount() + 8) * 6;
  site.innerHTML = `${topBar(event)}<main class="visitor-pass-main">
    <header class="visitor-confirmation">
      <p class="visitor-kicker">Registration confirmed</p>
      <h1 id="visitor-pass-title" tabindex="-1">Your visitor pass is ready</h1>
      <p>Save a copy and show the QR code at the registration desk.</p>
    </header>
    <article class="visitor-pass" aria-label="Visitor pass for ${esc(event.name)}">
      <div class="visitor-ticket-details">
        <div class="visitor-ticket-head">
          ${logo ? `<img src="${esc(logo)}" alt="" referrerpolicy="no-referrer">` : ''}
          <span class="visitor-ticket-event">${esc(event.name)}</span>
        </div>
        <div class="visitor-ticket-person">
          <p class="visitor-ticket-label">Visitor</p>
          <p class="visitor-ticket-name">${esc(pass.name)}</p>
          <p class="visitor-ticket-id">${esc(pass.id)}</p>
        </div>
        <dl class="visitor-ticket-data">
          ${passField('Event dates', dateRange(event))}
          ${passField('Venue', event.venue || event.address)}
          ${passField('Category', pass.category)}
        </dl>
      </div>
      <div class="visitor-ticket-qr">
        <canvas width="${qrWidth}" height="${qrWidth}" role="img" aria-label="Visitor pass QR code"></canvas>
        <strong>Confirmed visitor</strong>
        <p>Scan at the registration desk</p>
      </div>
    </article>
    <div class="visitor-pass-actions">
      <button type="button" class="visitor-button" data-download-pass="pdf">${icon('download')} Download PDF</button>
      <button type="button" class="visitor-button is-secondary" data-download-pass="png">${icon('download')} Save image</button>
      <button type="button" class="visitor-button is-secondary" data-print-pass>${icon('print')} Print</button>
      ${pass.delivery?.whatsapp ? `<button type="button" class="visitor-button is-secondary" data-deliver-pass="whatsapp">${icon('message')} Send on WhatsApp</button>` : ''}
    </div>
    <div class="visitor-email-delivery" hidden>
      ${icon('mail')}
      <p role="status" tabindex="-1"></p>
      <button type="button" class="visitor-button is-secondary" hidden>Email pass</button>
    </div>
    <p role="status" class="visitor-pass-status" hidden></p>
    <p role="alert" class="visitor-error visitor-pass-error" hidden></p>
  </main>${footer(event)}`;
  watchBrandImages(site, event);
  setupPassEmail(site, pass);
  const canvas = site.querySelector('canvas');
  paintQr(canvas.getContext('2d'), qr, 0, 0, qrWidth);
  for (const button of site.querySelectorAll('[data-download-pass]')) {
    button.addEventListener('click', async () => {
      const error = site.querySelector('.visitor-error');
      setError(error, '');
      button.disabled = true;
      try {
        await downloadPass(pass, qr, logo, button.dataset.downloadPass);
      } catch {
        setError(error, 'The download was unavailable. You can still print your pass.');
      } finally {
        button.disabled = false;
      }
    });
  }
  site.querySelector('[data-print-pass]').addEventListener('click', () => window.print());
  const whatsapp = site.querySelector('[data-deliver-pass="whatsapp"]');
  if (whatsapp) {
    whatsapp.addEventListener('click', async () => {
      const status = site.querySelector('.visitor-pass-status');
      const error = site.querySelector('.visitor-error');
      setError(error, '');
      setError(status, '');
      whatsapp.disabled = true;
      try {
        const { delivery } = await callApi(`/api/pass/${encodeURIComponent(pass.token)}/deliver`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel: 'whatsapp' }),
        });
        setError(status, delivery?.status === 'sent' ? 'Pass sent to the registration WhatsApp number.' : 'WhatsApp delivery requested.');
      } catch (failure) {
        setError(error, failure.message || 'The pass could not be sent. Try again in a moment.');
      } finally {
        whatsapp.disabled = false;
      }
    });
  }
}

function drawLine(context, text, x, y, width, font) {
  context.font = font;
  context.fillText(String(text ?? ''), x, y, width);
}

function loadDownloadLogo(url) {
  if (!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const image = new Image();
    const timer = setTimeout(() => resolve(null), 2000);
    const finish = value => {
      clearTimeout(timer);
      resolve(value);
    };
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = url;
  });
}

async function drawPassImage(pass, qr, logoUrl) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 670;
  const ctx = canvas.getContext('2d');
  const logo = await loadDownloadLogo(logoUrl);
  const { event } = pass;
  const { brand } = themeColors(event);
  ctx.fillStyle = '#edf3e8';
  ctx.fillRect(0, 0, 1200, 670);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.roundRect(30, 30, 1140, 610, 30);
  ctx.fill();
  ctx.fillStyle = brand;
  if (logo?.naturalWidth && logo.naturalHeight) {
    const scale = Math.min(270 / logo.naturalWidth, 82 / logo.naturalHeight);
    ctx.drawImage(logo, 70, 62, logo.naturalWidth * scale, logo.naturalHeight * scale);
  }
  drawLine(ctx, event.name, 70, 178, 650, 'bold 31px system-ui');
  ctx.strokeStyle = '#ccd7cd';
  ctx.beginPath();
  ctx.moveTo(70, 206);
  ctx.lineTo(710, 206);
  ctx.stroke();
  drawLine(ctx, 'Visitor', 70, 246, 650, 'bold 19px system-ui');
  drawLine(ctx, pass.name, 70, 305, 650, 'bold 51px system-ui');
  drawLine(ctx, pass.id, 70, 347, 650, 'bold 23px system-ui');
  const details = [
    ['Event dates', dateRange(event)], ['Venue', event.venue || event.address], ['Category', pass.category],
  ].filter(([, value]) => value);
  details.forEach(([label, value], index) => {
    const y = 409 + index * 59;
    drawLine(ctx, label, 70, y, 650, 'bold 17px system-ui');
    drawLine(ctx, value, 70, y + 28, 650, '22px system-ui');
  });
  ctx.setLineDash([8, 7]);
  ctx.beginPath();
  ctx.moveTo(755, 31);
  ctx.lineTo(755, 638);
  ctx.stroke();
  ctx.setLineDash([]);
  paintQr(ctx, qr, 790, 137, 344);
  ctx.textAlign = 'center';
  drawLine(ctx, 'Confirmed visitor', 962, 500, 345, 'bold 23px system-ui');
  drawLine(ctx, 'Scan at the registration desk', 962, 535, 345, '18px system-ui');
  return canvas;
}

async function downloadPass(pass, qr, logoUrl, format) {
  const isPdf = format === 'pdf';
  let blob = null;
  if (isPdf && pass?.token) {
    try {
      const response = await fetch(`/api/pass/${encodeURIComponent(pass.token)}/pdf`, { cache: 'no-store' });
      if (response.ok) blob = await response.blob();
    } catch {
      blob = null;
    }
  }
  if (!blob) {
    const canvas = await drawPassImage(pass, qr, logoUrl);
    const type = isPdf ? 'image/jpeg' : 'image/png';
    blob = await new Promise(resolve => canvas.toBlob(resolve, type, .98));
    if (!blob) throw new Error('Could not create pass image.');
    if (isPdf) {
      const imageBytes = new Uint8Array(await blob.arrayBuffer());
      blob = makePdf(imageBytes, canvas.width, canvas.height);
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${pass.id}-visitor-pass.${format}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function makePdf(image, imageWidth, imageHeight) {
  const width = 600;
  const height = Math.round(width * imageHeight / imageWidth);
  const pageImage = `q\n${width} 0 0 ${height} 0 0 cm\n/PassImage Do\nQ\n`;
  const encoder = new TextEncoder();
  const chunks = [];
  const positions = [0];
  let length = 0;
  function append(part) {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  }
  function object(number, ...parts) {
    positions[number] = length;
    append(`${number} 0 obj\n`);
    parts.forEach(append);
    append('\nendobj\n');
  }
  append('%PDF-1.4\n');
  append(Uint8Array.of(37, 226, 227, 207, 211, 10));
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /PassImage 5 0 R >> >> /Contents 4 0 R >>`);
  object(4, `<< /Length ${pageImage.length} >>\nstream\n${pageImage}endstream`);
  object(5, `<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`, image, '\nendstream');
  const index = length;
  append(`xref\n0 ${positions.length}\n0000000000 65535 f \n`);
  positions.slice(1).forEach(position => append(`${String(position).padStart(10, '0')} 00000 n \n`));
  append(`trailer\n<< /Size ${positions.length} /Root 1 0 R >>\nstartxref\n${index}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

export async function renderVisitor(root, slug, token) {
  const site = document.createElement('div');
  site.className = 'visitor-site';
  root.replaceChildren(site);
  renderMessage(site, token ? 'Opening your pass' : 'Loading registration', 'Please wait a moment.');
  try {
    if (token) {
      const { pass } = await callApi(`/api/pass/${encodeURIComponent(token)}`);
      showPass(site, pass);
    } else {
      const { event } = await callApi(`/api/public/${encodeURIComponent(slug)}`);
      showRegistration(site, event);
    }
  } catch (failure) {
    renderMessage(site, token ? 'Pass unavailable' : 'Registration unavailable', failure.message, location.pathname);
  }
}
