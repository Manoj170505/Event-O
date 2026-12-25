export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export async function api(path, method = 'GET', body) {
  const response = await fetch(path, { method, cache: 'no-store', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}
export function fieldsHtml(fields) {
  return fields.map(field => {
    const name = esc(field.key), label = esc(field.label), required = field.required ? ' required' : '';
    const suffix = field.required ? ' *' : '';
    if (field.type === 'checkbox') return `<label class="ex-check"><input type="checkbox" name="${name}"${required}>${label}${suffix}</label>`;
    const options = (field.options || []).map(option => `<option value="${esc(option)}">${esc(option)}</option>`).join('');
    if (['select', 'dropdown', 'radio'].includes(field.type)) return `<label>${label}${suffix}<select name="${name}"${required}><option value="">Choose…</option>${options}</select></label>`;
    if (field.type === 'textarea') return `<label>${label}${suffix}<textarea name="${name}" maxlength="${field.maxLength || 3000}"${required}></textarea></label>`;
    const type = ['email', 'number', 'date', 'tel'].includes(field.type) ? field.type : field.type === 'phone' ? 'tel' : 'text';
    return `<label>${label}${suffix}<input name="${name}" type="${type}" maxlength="${field.maxLength || 320}"${required}></label>`;
  }).join('');
}

let decoderPromise;
function decoder() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!decoderPromise) decoderPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script'); script.src = '/assets/jsqr.js';
    script.onload = () => window.jsQR ? resolve(window.jsQR) : reject(new Error('The QR scanner could not load.'));
    script.onerror = () => reject(new Error('The QR scanner could not load.'));
    document.head.append(script);
  }).catch(error => { decoderPromise = null; throw error; });
  return decoderPromise;
}

export function mountScanner(root, onCode) {
  root.innerHTML = `<video playsinline muted hidden aria-label="Visitor QR camera"></video>
    <div class="ex-actions"><button type="button" data-camera>Start camera</button><button type="button" data-stop>Stop camera</button>
    <label class="ex-file">Upload QR image<input type="file" accept="image/png,image/jpeg,image/webp" data-image></label></div>
    <form class="ex-inline"><label>Pass code or link<input name="token" autocomplete="off" maxlength="2048" required placeholder="Scan or paste a visitor pass or EFQ tag"></label><button type="submit">Record visit</button></form>
    <p data-scanner-status role="status"></p>`;
  const video = root.querySelector('video'), status = root.querySelector('[data-scanner-status]');
  const canvas = document.createElement('canvas');
  let stream, timer, operation = 0, busy = false, last = '', emptyFrames = 0, disposed = false;
  function stop() {
    operation++; clearTimeout(timer);
    for (const track of stream?.getTracks() || []) track.stop();
    stream = null; video.srcObject = null; video.hidden = true; last = '';
  }
  async function submit(code) {
    if (busy || disposed) return;
    busy = true; status.textContent = 'Checking visitor…';
    try { status.textContent = await onCode(code); }
    catch (error) { status.textContent = error.message; }
    finally { busy = false; }
  }
  function decodeFrame(image, width, height, decode) {
    const scale = Math.min(1, 1000 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    return decode(frame.data, frame.width, frame.height, { inversionAttempts: 'attemptBoth' })?.data;
  }
  root.querySelector('[data-camera]').onclick = async () => {
    stop(); const op = operation;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable. Upload an image or paste the code.');
      const decode = await decoder();
      if (op !== operation || disposed || !root.isConnected) return;
      const next = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
      if (op !== operation || disposed) { next.getTracks().forEach(track => track.stop()); return; }
      stream = next; video.srcObject = stream; video.hidden = false; await video.play();
      if (op !== operation || disposed) return;
      status.textContent = 'Ask for consent, then hold the visitor QR in view.';
      const frame = () => {
        if (op !== operation) return;
        if (disposed || !root.isConnected) return stop();
        try {
          if (!busy && video.readyState >= 2) {
            const code = decodeFrame(video, video.videoWidth, video.videoHeight, decode);
            if (code) { emptyFrames = 0; if (code !== last) { last = code; void submit(code); } }
            else if (++emptyFrames > 5) last = '';
          }
          timer = setTimeout(frame, 200);
        } catch { stop(); status.textContent = 'The camera feed could not be read. Restart it or use an image.'; }
      };
      frame();
    } catch (error) { if (op !== operation || disposed) return; stop(); status.textContent = error.name === 'NotAllowedError' ? 'Camera permission was denied. Use an image or paste a code.' : error.message; }
  };
  root.querySelector('[data-stop]').onclick = stop;
  root.querySelector('form').onsubmit = e => { e.preventDefault(); void submit(new FormData(e.currentTarget).get('token').trim()); };
  root.querySelector('[data-image]').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    if (file.size > 10 * 1024 * 1024) { status.textContent = 'Choose an image under 10 MB.'; return; }
    const url = URL.createObjectURL(file);
    try {
      const image = new Image(); image.src = url; await image.decode();
      const code = decodeFrame(image, image.naturalWidth, image.naturalHeight, await decoder());
      if (!code) throw new Error('No QR code was found in this image.');
      await submit(code);
    } catch (error) { status.textContent = error.message; }
    finally { URL.revokeObjectURL(url); e.target.value = ''; }
  };
  window.addEventListener('pagehide', stop);
  return () => { disposed = true; stop(); window.removeEventListener('pagehide', stop); };
}
