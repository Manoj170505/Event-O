import { api, esc, fieldsHtml, mountScanner } from '/assets/exhibitor-ui.js';

const prefix = '/api/exhibitor';
const formatTime = value => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
const mailMessage = status => status === 'sent' ? 'The email provider accepted the message.' : status === 'queued' ? 'An email notification is queued.' : 'Email delivery is unavailable or failed. Ask the organizer to resend the setup link if needed.';

export async function renderExhibitor(root, slug, setup = false) {
  root.className = 'ex-app';
  let stopScanner = () => {};
  function shell(content, subtitle = 'Exhibitor portal', account = null) {
    stopScanner(); stopScanner = () => {};
    root.innerHTML = `<header class="ex-header"><a href="/exhibitor" class="ex-brand"><img src="/assets/eventflow.svg" alt="">EventFlow <span>Exhibitors</span></a>
      <nav>${account ? '<button data-home>Dashboard</button><button data-settings>Settings</button><button data-logout>Sign out</button>' : '<a href="/exhibitor">Exhibitor sign in</a><a href="/">Organizer sign in</a>'}</nav></header>
      <main class="ex-main"><p class="ex-eyebrow">${esc(subtitle)}</p>${content}</main>`;
  }
  function errorIn(form, error) { form.querySelector('[role=alert]').textContent = error.message; }
  if (slug) {
    shell('<p>Loading registration…</p>');
    try {
      const { event } = await api(`/api/public/${encodeURIComponent(slug)}/exhibitors`);
      document.title = `${event.name} — Exhibitor registration`;
      shell(`<div class="ex-intro"><h1>${esc(event.name)}</h1><p>${esc(event.venue)} · ${esc(event.startsOn || '')}${event.endsOn ? ' to ' + esc(event.endsOn) : ''}</p></div>
        <section class="ex-panel ex-registration"><h2>Apply for an exhibitor stall</h2><p>${event.approvalRequired ? 'The organizer will review your application and assign a stall.' : 'The organizer will assign your stall after registration.'} We will email a secure password setup link.</p>
        <form class="ex-form"><div class="ex-fields">${fieldsHtml(event.fields)}<label>Choose a username *<input name="username" pattern="[a-zA-Z0-9][a-zA-Z0-9_.-]{2,39}" minlength="3" maxlength="40" autocomplete="username" required></label></div>
        <p>Already an exhibitor at another event? Use the same account email and username.</p><p class="ex-notice">${esc(event.privacy)}</p>
        <label class="ex-check"><input name="applicationConsent" type="checkbox" required>I agree to the exhibitor privacy notice.</label>
        <p role="alert" class="ex-error"></p><button type="submit">Submit application</button></form></section>`, 'Exhibitor registration');
      const form = root.querySelector('form');
      form.onsubmit = async e => {
        e.preventDefault(); const button = form.querySelector('button'); button.disabled = true;
        try {
          const data = new FormData(form);
          const values = Object.fromEntries(event.fields.map(field => [field.key, field.type === 'checkbox' ? data.has(field.key) : String(data.get(field.key) || '')]));
          const result = await api(`/api/public/${encodeURIComponent(slug)}/exhibitors`, 'POST', { username: data.get('username'), values, consent: data.has('applicationConsent') });
          shell(`<section class="ex-panel"><h1>Application received</h1><p>Your application is ${esc(result.status)}.</p><p>${result.accountReady ? 'Sign in with your existing exhibitor password.' : 'Check your registration email for the single-use password setup link. No password is sent by email.'}</p><p>${mailMessage(result.emailStatus)}</p><a class="ex-button" href="/exhibitor">Open exhibitor portal</a></section>`, event.name);
        } catch (error) { errorIn(form, error); button.disabled = false; }
      };
    } catch (error) { shell(`<section class="ex-panel"><h1>Registration unavailable</h1><p>${esc(error.message)}</p></section>`); }
    return;
  }
  if (setup) {
    const token = location.hash.slice(1);
    history.replaceState(null, '', '/exhibitor/setup');
    shell(`<section class="ex-panel ex-auth"><h1>Set your exhibitor password</h1><p>This link can be used once. Choose a password of at least 8 characters.</p>
      <form class="ex-form"><label>New password<input name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label><label>Confirm password<input name="confirm" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label><p role="alert" class="ex-error"></p><button type="submit">Set password</button></form><p><a href="/exhibitor">Return to sign in or request a new link</a></p></section>`);
    const form = root.querySelector('form');
    form.onsubmit = async e => {
      e.preventDefault(); const data = new FormData(form), button = form.querySelector('button'); button.disabled = true;
      try {
        if (data.get('password') !== data.get('confirm')) throw new Error('The passwords do not match.');
        const result = await api(prefix + '/setup', 'POST', { token, password: data.get('password') });
        shell(`<section class="ex-panel ex-auth"><h1>Password saved</h1><p>${mailMessage(result.emailStatus)}</p><a class="ex-button" href="/exhibitor">Sign in</a></section>`);
      } catch (error) { errorIn(form, error); button.disabled = false; }
    };
    return;
  }

  function login(recovery = false) {
    shell(`<section class="ex-panel ex-auth"><h1>${recovery ? 'Get a password setup link' : 'Welcome to your exhibitor portal'}</h1>
      <form class="ex-form">${recovery ? '<label>Account email<input name="email" type="email" autocomplete="email" required></label>' : '<label>Username or email<input name="login" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" maxlength="128" required></label>'}
      <p role="alert" class="ex-error"></p><p role="status"></p><button type="submit">${recovery ? 'Email setup link' : 'Sign in'}</button></form>
      <button class="ex-link" data-switch>${recovery ? 'Back to sign in' : 'First sign-in or forgot password?'}</button></section>`);
    root.querySelector('[data-switch]').onclick = () => login(!recovery);
    const form = root.querySelector('form');
    form.onsubmit = async e => {
      e.preventDefault(); const button = form.querySelector('button'); button.disabled = true;
      try {
        const result = await api(prefix + (recovery ? '/recover' : '/login'), 'POST', Object.fromEntries(new FormData(form)));
        if (recovery) form.querySelector('[role=status]').textContent = result.message;
        else await loadPortal();
      } catch (error) { errorIn(form, error); }
      finally { button.disabled = false; }
    };
  }
  let account, events = [], selected = '', offset = 0, search = '', from = '', to = '', requestVersion = 0;
  function navigation() {
    root.querySelector('[data-home]').onclick = () => { offset = 0; search = ''; from = ''; to = ''; void showDashboard(); };
    root.querySelector('[data-settings]').onclick = settings;
    root.querySelector('[data-logout]').onclick = async () => { await api(prefix + '/logout', 'POST', {}); login(); };
  }
  async function loadPortal() {
    const data = await api(prefix + '/session');
    account = data.account;
    if (!account) return login();
    ({ events } = await api(prefix + '/events'));
    if (!events.some(e => e.id === selected)) selected = events[0]?.id || '';
    await showDashboard();
  }
  function settings() {
    requestVersion++;
    shell(`<section class="ex-panel ex-auth"><h1>Account settings</h1><p>${esc(account.username)} · ${esc(account.email)}</p><h2>Change password</h2>
      <form class="ex-form"><label>Current password<input name="currentPassword" type="password" autocomplete="current-password" maxlength="128" required></label>
      <label>New password<input name="newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label><label>Confirm new password<input name="confirm" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
      <p role="alert" class="ex-error"></p><p role="status"></p><button type="submit">Change password</button></form></section>`, 'Settings', account);
    navigation(); const form = root.querySelector('form');
    form.onsubmit = async e => {
      e.preventDefault(); const data = Object.fromEntries(new FormData(form)), button = form.querySelector('button'); button.disabled = true;
      try {
        if (data.newPassword !== data.confirm) throw new Error('The passwords do not match.');
        const result = await api(prefix + '/password', 'POST', data);
        form.reset(); form.querySelector('[role=status]').textContent = 'Password changed. ' + mailMessage(result.emailStatus);
        form.querySelector('[role=alert]').textContent = '';
      } catch (error) { errorIn(form, error); }
      finally { button.disabled = false; }
    };
  }
  async function showDashboard() {
    const version = ++requestVersion;
    shell('<p>Loading your event…</p>', 'Dashboard', account); navigation();
    if (!selected) { shell('<section class="ex-panel"><h1>No event applications</h1><p>Use an event’s exhibitor registration link to apply.</p></section>', 'Dashboard', account); navigation(); return; }
    try {
      const data = await api(`${prefix}/events/${selected}?${new URLSearchParams({ offset, q: search, from, to })}`);
      if (version !== requestVersion) return;
      const member = data.exhibitor;
      shell(`<div class="ex-title"><div><h1>${esc(member.businessName)}</h1><p>${esc(member.eventName)}</p></div><label>My events<select data-event>${events.map(e => `<option value="${e.id}" ${e.id === selected ? 'selected' : ''}>${esc(e.eventName)}</option>`).join('')}</select></label></div>
        <section class="ex-panel ex-profile"><div><small>Application</small><strong>${esc(member.status)}</strong></div><div><small>Stall</small><strong>${esc(member.stall || 'Awaiting assignment')}</strong></div><div><small>Rental dates</small><strong>${esc(member.startsOn || member.eventStartsOn || 'To be confirmed')} — ${esc(member.endsOn || member.eventEndsOn || '')}</strong></div><div><small>Contact</small><strong>${esc(member.contactName)}</strong><span>${esc(member.email)}</span></div></section>
        ${!member.enabled ? `<section class="ex-panel"><h2>${member.status === 'pending' ? 'Awaiting organizer approval' : 'Stall access unavailable'}</h2><p>Your account is ready. Scanning and visitor records are available when the organizer approves this assignment and enables exhibitors for the event.</p></section>` : `
        <div class="ex-metrics" data-metrics></div><div class="ex-dashboard-grid"><section class="ex-panel"><h2>Scan a stall visitor</h2><p>Visitors must first check in at the event entrance. A repeat scan on the same day does not add another visit.</p>
        <label class="ex-check ex-consent"><input type="checkbox" data-visit-consent>The visitor agrees to share their name and category${member.shareContacts ? ', email and mobile number' : ''} with our stall.</label><div data-scanner></div></section>
        <section class="ex-panel"><h2>Visitors to your stall</h2><form class="ex-inline" data-search><label>Find by name<input name="q" type="search" value="${esc(search)}"></label><label>From (IST)<input name="from" type="date" value="${esc(from)}"></label><label>To (IST)<input name="to" type="date" value="${esc(to)}"></label><button>Filter</button></form><button type="button" data-export>Download filtered CSV</button><div data-visits></div><p data-data-error class="ex-error" role="alert"></p></section></div>`}`, 'Dashboard', account);
      navigation();
      root.querySelector('[data-event]').onchange = e => { selected = e.target.value; search = ''; from = ''; to = ''; offset = 0; void showDashboard(); };
      if (!member.enabled) return;
      const refresh = async () => {
        const next = await api(`${prefix}/events/${selected}?${new URLSearchParams({ offset, q: search, from, to })}`);
        if (version !== requestVersion) return;
        if (!next.exhibitor.enabled) { await showDashboard(); return; }
        updateData(next);
      };
      function updateData(result) {
        root.querySelector('[data-metrics]').innerHTML = [['Unique visitors', result.stats.visitors], ['Total daily visits', result.stats.visits], ['Today', result.stats.today]].map(([label, value]) => `<section class="ex-panel"><span>${label}</span><strong>${value}</strong></section>`).join('');
        const panel = root.querySelector('[data-visits]');
        panel.innerHTML = `<div class="ex-table"><table><thead><tr><th>Visitor</th><th>Category</th><th>Contact shared</th><th>Visited</th></tr></thead><tbody>${result.visits.map(v => `<tr><td>${esc(v.name)}</td><td>${esc(v.category || '—')}</td><td>${esc([v.email, v.mobile].filter(Boolean).join(' · ') || 'Not shared')}</td><td>${esc(formatTime(v.visitedAt))}</td></tr>`).join('') || '<tr><td colspan="4">No recorded stall visits yet.</td></tr>'}</tbody></table></div><div class="ex-actions"><span>${result.total} visits</span><button data-prev ${!offset ? 'disabled' : ''}>Previous</button><button data-next ${offset + 50 >= result.total ? 'disabled' : ''}>Next</button><button data-refresh>Refresh</button></div>`;
        const reload = () => refresh().catch(error => { root.querySelector('[data-data-error]').textContent = error.message; });
        panel.querySelector('[data-prev]').onclick = () => { offset = Math.max(0, offset - 50); void reload(); };
        panel.querySelector('[data-next]').onclick = () => { offset += 50; void reload(); };
        panel.querySelector('[data-refresh]').onclick = reload;
      }
      root.querySelector('[data-export]').onclick = async e => {
        const button = e.currentTarget; button.disabled = true;
        try {
          const response = await fetch(prefix + '/events/' + selected + '/export?' + new URLSearchParams({ q: search, from, to }), { cache: 'no-store' });
          if (!response.ok) throw new Error((await response.json()).error || 'Export failed.');
          const url = URL.createObjectURL(await response.blob()), link = document.createElement('a');
          link.href = url; link.download = 'stall-visitors.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
        } catch (error) { if (version === requestVersion) root.querySelector('[data-data-error]').textContent = error.message; }
        finally { button.disabled = false; }
      };
      updateData(data);
      root.querySelector('[data-search]').onsubmit = e => { e.preventDefault(); const fields = new FormData(e.currentTarget); search = fields.get('q'); from = fields.get('from'); to = fields.get('to'); offset = 0; void refresh().catch(error => { root.querySelector('[data-data-error]').textContent = error.message; }); };
      stopScanner = mountScanner(root.querySelector('[data-scanner]'), async token => {
        const consent = root.querySelector('[data-visit-consent]');
        if (!consent.checked) throw new Error('Ask for the visitor’s agreement and tick the consent box first.');
        const result = await api(`${prefix}/events/${selected}/scan`, 'POST', { token, consent: true, shareContacts: member.shareContacts });
        consent.checked = false;
        await refresh();
        return `${result.visitor.name}: ${result.status === 'duplicate' ? 'already recorded today.' : 'stall visit recorded.'}`;
      });
    } catch (error) {
      if (version !== requestVersion) return;
      shell(`<section class="ex-panel"><h1>Unable to load your event</h1><p>${esc(error.message)}</p><button data-retry>Retry</button></section>`, 'Dashboard', account); navigation(); root.querySelector('[data-retry]').onclick = loadPortal;
    }
  }
  document.title = 'EventFlow — Exhibitor portal';
  shell('<p>Loading your account…</p>');
  try { await loadPortal(); } catch (error) { login(); root.querySelector('[role=alert]').textContent = error.message; }
}
