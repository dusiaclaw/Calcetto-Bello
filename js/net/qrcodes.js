// QR helpers: drawQR (global qrcode from vendor/qrcode.js) and camera scanning.
let active = null; // { stream, video, timer, stopped, deviceId }

// Camera setup tuned for reading a QR code off another phone's screen:
// ask for continuous autofocus and a high resolution, and zoom in a little where supported so the
// phone can be held further away (most phone cameras cannot focus closer than ~10-15 cm).
const HIRES = { width: { ideal: 1920 }, height: { ideal: 1080 } };
async function openStream(deviceId) {
  const gum = (video) => navigator.mediaDevices.getUserMedia({ video, audio: false });
  const pick = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } };
  try { return await gum({ ...pick, ...HIRES, advanced: [{ focusMode: 'continuous' }] }); }
  catch (e) {
    if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw e;
    return gum(pick);
  }
}
async function tuneTrack(track) {
  if (!track || !track.getCapabilities) return;
  let caps = {};
  try { caps = track.getCapabilities() || {}; } catch (_) { return; }
  const adv = {};
  if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) adv.focusMode = 'continuous';
  if (caps.zoom && caps.zoom.max > 1) adv.zoom = Math.min(caps.zoom.max, Math.max(caps.zoom.min || 1, 2));
  if (Object.keys(adv).length) { try { await track.applyConstraints({ advanced: [adv] }); } catch (_) {} }
}
const videoTrack = () => active && active.stream && active.stream.getVideoTracks()[0];

// Tap-to-refocus: trigger a single autofocus pass (where supported), then go back to continuous.
export async function refocus() {
  const t = videoTrack(); if (!t || !t.getCapabilities) return false;
  let modes = [];
  try { modes = t.getCapabilities().focusMode || []; } catch (_) { return false; }
  try {
    if (modes.includes('single-shot')) {
      await t.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] });
      setTimeout(() => { if (modes.includes('continuous')) t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}); }, 800);
      return true;
    }
    if (modes.includes('continuous')) { await t.applyConstraints({ advanced: [{ focusMode: 'manual' }] }).catch(() => {}); await t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); return true; }
  } catch (_) {}
  return false;
}

// Cycle through the cameras (useful when the browser picked an ultra-wide lens that cannot focus close).
export async function switchCamera() {
  const a = active; if (!a || !a.video) return false;
  let cams = [];
  try { cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch (_) {}
  if (cams.length < 2) return false;
  const cur = (videoTrack() && videoTrack().getSettings && videoTrack().getSettings().deviceId) || a.deviceId;
  const i = cams.findIndex((c) => c.deviceId === cur);
  const next = cams[(i + 1) % cams.length].deviceId;
  if (a.stream) a.stream.getTracks().forEach((t) => t.stop());
  try {
    a.stream = await openStream(next);
  } catch (_) { return false; }
  if (a.stopped || active !== a) { a.stream.getTracks().forEach((t) => t.stop()); return false; }
  a.deviceId = next;
  a.video.srcObject = a.stream;
  try { await a.video.play(); } catch (_) {}
  await tuneTrack(videoTrack());
  return true;
}
export async function cameraCount() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length; } catch (_) { return 0; }
}

export function drawQR(canvas, text) {
  const qr = window.qrcode(0, 'L');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  const total = n + quiet * 2;
  const scale = Math.max(1, Math.ceil(600 / total)); // crisp, CSS sizes it
  canvas.width = canvas.height = total * scale;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
    }
  }
  canvas.style.imageRendering = 'pixelated';
  return n;
}

function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../../vendor/jsQR.js', import.meta.url).href;
    s.onload = () => (window.jsQR ? resolve(window.jsQR) : reject(new Error('jsQR missing')));
    s.onerror = () => reject(new Error('Could not load the QR decoder.'));
    document.head.appendChild(s);
  });
}

export function stopScan() {
  const a = active;
  active = null;
  if (!a) return;
  a.stopped = true;
  clearTimeout(a.timer);
  if (a.stream) a.stream.getTracks().forEach((t) => t.stop());
  if (a.video) {
    a.video.srcObject = null;
    a.video.remove();
  }
}

export async function scanQR(container) {
  stopScan();
  const a = { stream: null, video: null, timer: 0, stopped: false };
  active = a;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    active = null;
    throw new Error('Camera not available. Use HTTPS and a browser with camera support.');
  }
  try {
    a.stream = await openStream(null);
  } catch (e) {
    active = null;
    const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    throw new Error(
      denied
        ? 'Camera permission was denied. Allow camera access and try again.'
        : 'Could not open the camera (' + ((e && e.name) || 'error') + ').'
    );
  }
  if (a.stopped) { a.stream.getTracks().forEach((t) => t.stop()); throw new Error('Scan cancelled.'); }

  const video = document.createElement('video');
  video.setAttribute('playsinline', '');
  video.muted = true;
  video.autoplay = true;
  video.srcObject = a.stream;
  a.video = video;
  container.appendChild(video);
  try { await video.play(); } catch (e) { /* autoplay retry below */ }
  await tuneTrack(videoTrack());

  let detector = null;
  if ('BarcodeDetector' in window) {
    try { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { detector = null; }
  }
  let jsQR = null;
  if (!detector) {
    try { jsQR = await loadJsQR(); } catch (e) { stopScan(); throw e; }
  }
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d', { willReadFrequently: true });

  return new Promise((resolve, reject) => {
    const tick = async () => {
      if (a.stopped) { reject(new Error('Scan cancelled.')); return; }
      let text = null;
      try {
        if (video.readyState >= 2 && video.videoWidth) {
          if (detector) {
            const codes = await detector.detect(video);
            if (codes && codes.length) text = codes[0].rawValue;
          } else {
            // alternate: whole frame scaled down, then the centre at full resolution (dense codes need detail)
            const w = video.videoWidth, h = video.videoHeight;
            a.pass = (a.pass || 0) + 1;
            let sx = 0, sy = 0, sw = w, sh = h;
            if (a.pass % 2 === 0) { sw = Math.round(w * 0.6); sh = Math.round(h * 0.6); sx = (w - sw) >> 1; sy = (h - sh) >> 1; }
            const k = Math.min(1, 1000 / Math.max(sw, sh));
            cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
            ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
            const img = ctx.getImageData(0, 0, cv.width, cv.height);
            const res = jsQR(img.data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
            if (res && res.data) text = res.data;
          }
        }
      } catch (e) { /* keep scanning */ }
      if (a.stopped) { reject(new Error('Scan cancelled.')); return; }
      if (text) { stopScan(); resolve(text); return; }
      a.timer = setTimeout(tick, 120);
    };
    tick();
  });
}
