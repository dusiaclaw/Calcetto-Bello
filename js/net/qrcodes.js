// QR helpers: drawQR (global qrcode from vendor/qrcode.js) and camera scanning.
let active = null; // { stream, video, timer, stopped }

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
    a.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false,
    });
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
            const w = video.videoWidth, h = video.videoHeight;
            const k = Math.min(1, 800 / Math.max(w, h));
            cv.width = Math.round(w * k); cv.height = Math.round(h * k);
            ctx.drawImage(video, 0, 0, cv.width, cv.height);
            const img = ctx.getImageData(0, 0, cv.width, cv.height);
            const res = jsQR(img.data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
            if (res && res.data) text = res.data;
          }
        }
      } catch (e) { /* keep scanning */ }
      if (a.stopped) { reject(new Error('Scan cancelled.')); return; }
      if (text) { stopScan(); resolve(text); return; }
      a.timer = setTimeout(tick, 150);
    };
    tick();
  });
}
