// Kameros valdymas ir QR atpažinimas.
// 1) BarcodeDetector (Android Chrome, macOS, ChromeOS) — greitas, vietinis.
// 2) jsQR atsarginis variantas (iPhone Safari, Firefox) — įkeliamas tik prireikus iš /vendor/jsqr.js.
// 3) Jei nė vienas neveikia — rankinis kodo įvedimas.

export function cameraSupport() {
  if (!window.isSecureContext) return 'insecure';
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') return 'unsupported';
  return 'ok';
}

/** 'granted' | 'denied' | 'prompt' | 'unknown' — nekviečia leidimo lango */
export async function cameraPermissionState() {
  try {
    if (!navigator.permissions?.query) return 'unknown';
    const s = await navigator.permissions.query({ name: 'camera' });
    return s.state;
  } catch {
    return 'unknown';
  }
}

export class CameraError extends Error {
  constructor(kind, cause) { super(kind); this.kind = kind; this.cause = cause; }
}

export async function startCamera(video) {
  const tries = [
    { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
    { video: true, audio: false },
  ];
  let lastErr;
  for (const c of tries) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(c);
      video.setAttribute('playsinline', ''); // iOS: be viso ekrano grotuvo
      video.muted = true;
      video.srcObject = stream;
      await video.play().catch(() => {});
      return stream;
    } catch (e) {
      lastErr = e;
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') break;
    }
  }
  const n = lastErr?.name;
  if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') throw new CameraError('denied', lastErr);
  if (n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'DevicesNotFoundError') throw new CameraError('no_camera', lastErr);
  if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') throw new CameraError('busy', lastErr);
  throw new CameraError('unknown', lastErr);
}

export function stopCamera(stream, video) {
  stream?.getTracks().forEach((t) => t.stop());
  if (video) video.srcObject = null;
}

export function torchSupported(stream) {
  const track = stream?.getVideoTracks()[0];
  try { return Boolean(track?.getCapabilities?.().torch); } catch { return false; }
}
export async function setTorch(stream, on) {
  const track = stream?.getVideoTracks()[0];
  await track?.applyConstraints({ advanced: [{ torch: on }] });
}

let jsqrPromise = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!jsqrPromise) {
    jsqrPromise = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = '/vendor/jsqr.js';
      s.async = true;
      s.onload = () => resolve(window.jsQR || null);
      s.onerror = () => { jsqrPromise = null; resolve(null); };
      document.head.appendChild(s);
    });
  }
  return jsqrPromise;
}

/** Grąžina { kind, detect(video) => Promise<string|null> } arba null, jei atpažinimas nepalaikomas. */
export async function createDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (formats.includes('qr_code')) {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        return {
          kind: 'native',
          async detect(video) {
            const codes = await det.detect(video);
            return codes[0]?.rawValue || null;
          },
        };
      }
    } catch { /* pereinama prie jsQR */ }
  }
  const jsQR = await loadJsQR();
  if (!jsQR) return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return {
    kind: 'jsqr',
    async detect(video) {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) return null;
      // Analizuojamas centrinis kvadratas, sumažintas iki ≤ 640 px (greičiau telefone)
      const side = Math.min(vw, vh);
      const scale = Math.min(1, 640 / side);
      const size = Math.round(side * scale);
      canvas.width = size; canvas.height = size;
      ctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, size, size);
      const img = ctx.getImageData(0, 0, size, size);
      const r = jsQR(img.data, size, size, { inversionAttempts: 'attemptBoth' });
      return r?.data || null;
    },
  };
}

/** Nuskaitymo ciklas; grąžina stop() funkciją. */
export function scanLoop(video, detector, onResult, interval = 180) {
  let stopped = false;
  let busy = false;
  const tick = async () => {
    if (stopped) return;
    if (!busy && video.readyState >= 2) {
      busy = true;
      try {
        const v = await detector.detect(video);
        if (v && !stopped) { stopped = true; onResult(v); return; }
      } catch { /* kadras praleidžiamas */ }
      busy = false;
    }
    setTimeout(() => requestAnimationFrame(tick), interval);
  };
  requestAnimationFrame(tick);
  return () => { stopped = true; };
}

/**
 * Atpažįsta WORKFORCE darbo vietos kodą.
 * Priimama: https://<domenas>/q/<žetonas>, pats žetonas (hex) arba 8 simbolių kodas (pvz. ABCD-EF23).
 */
export function parseWorkplaceCode(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    const m = u.pathname.match(/^\/q\/([A-Za-z0-9_-]{6,128})\/?$/);
    return m ? m[1] : null;
  } catch { /* ne URL */ }
  const plain = t.replace(/\s+/g, '');
  if (/^[A-Fa-f0-9]{32,128}$/.test(plain)) return plain.toLowerCase();
  if (/^[A-Za-z2-9]{4}-?[A-Za-z2-9]{4}$/.test(plain)) return plain.replace('-', '').toUpperCase();
  return null;
}
