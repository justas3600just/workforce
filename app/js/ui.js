// UI pagalbinės funkcijos: saugus HTML šablonas, ikonos, pranešimai, lapai, formatai.

class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const val = (v) => {
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(val).join('');
  if (v === null || v === undefined || v === false) return '';
  return esc(v);
};
/** Šablonas, kuris automatiškai išvalo (escape) visas reikšmes. */
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += val(v) + strings[i + 1]; });
  return new Safe(out);
}
export const raw = (s) => new Safe(s);
export function render(el, content) { el.innerHTML = val(content); }
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// ---------- Ikonos (24x24, linijinės) ----------
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
  qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2zM16 16h2v2h-2z" fill="currentColor" stroke="none"/>',
  history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  docs: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
  bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  cameraOff: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><path d="M3 3l18 18"/>',
  flash: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  keyboard: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h1M11 10h1M15 10h1M7 14h10"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  share: '<path d="M12 3v12M7.5 7.5 12 3l4.5 4.5"/><path d="M6 11H5v10h14V11h-1"/>',
  plusSquare: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
  dots: '<circle cx="12" cy="5" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="19" r="1.5" fill="currentColor"/>',
  install: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M12 7v7M9 11l3 3 3-3M10 18.5h4"/>',
  dashboard: '<path d="M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z"/>',
  team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-5.5 6.5-5.5s6.5 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2.1.6 3.5 2.3 3.5 5.2"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  print: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  wifiOff: '<path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M14.5 10.4A10 10 0 0 1 19 13M2 9.5a14 14 0 0 1 4.5-2.8M11 5.5a14 14 0 0 1 11 4"/><circle cx="12" cy="20" r="1" fill="currentColor"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  approve: '<path d="m3 12.5 4 4L15 8.5"/><path d="m11 16.5 1 0 9-9"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
};
export const icon = (name, cls = '') =>
  raw(`<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] || ''}</svg>`);

// ---------- Toast ----------
export function toast(message, { tone = '', action, onAction, timeout = 3800 } = {}) {
  const wrap = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.innerHTML = val(html`<span>${message}</span>${action ? html`<button type="button">${action}</button>` : ''}`);
  if (action) el.querySelector('button').addEventListener('click', () => { el.remove(); onAction?.(); });
  wrap.replaceChildren(el);
  if (timeout) setTimeout(() => el.remove(), timeout);
  return el;
}

// ---------- Apatinis lapas ----------
export function sheet(content, { onMount, onClose, label = 'Langas' } = {}) {
  const back = document.createElement('div');
  back.className = 'sheet-backdrop';
  back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}"></div>`;
  const box = back.firstElementChild;
  render(box, content);
  const prevFocus = document.activeElement;
  const close = () => {
    if (!back.isConnected) return;
    back.remove();
    document.removeEventListener('keydown', onKey);
    prevFocus?.focus?.();
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  box.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  const first = box.querySelector('input, select, textarea, button:not([data-close])');
  if (first && !matchMedia('(pointer: coarse)').matches) first.focus();
  onMount?.(box, close);
  return close;
}

export function confirmSheet({ title, body, confirm = 'Patvirtinti', tone = 'primary' }) {
  return new Promise((resolve) => {
    let ok = false;
    sheet(html`
      <h2>${title}</h2>
      ${body ? html`<p class="subtle sheet-text">${body}</p>` : ''}
      <div class="stack">
        <button type="button" class="btn block ${tone}" data-ok>${confirm}</button>
        <button type="button" class="btn block secondary" data-close>Atšaukti</button>
      </div>`, {
      label: title,
      onClose: () => resolve(ok),
      onMount(box, close) {
        box.querySelector('[data-ok]').addEventListener('click', () => { ok = true; close(); });
      },
    });
  });
}

// ---------- Formatai (Europe/Vilnius) ----------
const TZ = 'Europe/Vilnius';
const fmt = (opts) => new Intl.DateTimeFormat('lt-LT', { timeZone: TZ, ...opts });
const fTime = fmt({ hour: '2-digit', minute: '2-digit', hour12: false });
const fWeek = fmt({ weekday: 'long' });
const fMD = fmt({ month: 'long', day: 'numeric' });
const fDate = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' });
const fDateTime = fmt({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const fMonthName = fmt({ month: 'long' });
const fYear = fmt({ year: 'numeric' });
const fShortDay = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
export const time = (d) => fTime.format(new Date(d));
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
export const dayLabel = (d) => `${cap(fWeek.format(new Date(d)))}, ${fMD.format(new Date(d))}`;
export const shortDay = (d) => fShortDay.format(new Date(d));
export const date = (d) => fDate.format(new Date(d));
export const dateTime = (d) => fDateTime.format(new Date(d));
export const monthLabel = (d) => `${cap(fMonthName.format(new Date(d)))} ${fYear.format(new Date(d))}`;
/** Vietinė data (YYYY-MM-DD) Vilniaus laiku */
export const localDayKey = (d) => {
  const p = Object.fromEntries(fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
const fParts = fmt({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
function tzOffset(t) {
  const p = Object.fromEntries(fParts.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - t;
}
/** Vilniaus vietinis laikas (YYYY-MM-DD, HH:MM) -> ISO (UTC), teisingai per vasaros/žiemos laiko kaitą */
export function vilniusLocalToISO(dayKey, hm = '00:00') {
  const [y, m, d] = dayKey.split('-').map(Number);
  const [hh, mm] = hm.split(':').map(Number);
  const t0 = Date.UTC(y, m - 1, d, hh, mm);
  let t = t0 - tzOffset(t0);
  t = t0 - tzOffset(t);
  return new Date(t).toISOString();
}
export const vilniusMidnight = (dayKey) => vilniusLocalToISO(dayKey, '00:00');
export function duration(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min.`;
  return r ? `${h} val. ${r} min.` : `${h} val.`;
}
export const hhmm = (minutes) => {
  const m = Math.max(0, Math.round(minutes));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};
/** YYYY-MM-DD + n dienų */
export function addDays(dayKey, n) {
  const t = new Date(`${dayKey}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
/** Savaitės pirmadienis (YYYY-MM-DD) */
export const mondayOf = (dayKey) => addDays(dayKey, -((new Date(`${dayKey}T12:00:00Z`).getUTCDay() + 6) % 7));
const WD = ['Pirmadienis', 'Antradienis', 'Trečiadienis', 'Ketvirtadienis', 'Penktadienis', 'Šeštadienis', 'Sekmadienis'];
const WD_SHORT = ['Pr', 'An', 'Tr', 'Kt', 'Pn', 'Š', 'S'];
const wdIndex = (dayKey) => (new Date(`${dayKey}T12:00:00Z`).getUTCDay() + 6) % 7;
export const weekdayName = (dayKey) => WD[wdIndex(dayKey)];
export const weekdayShort = (dayKey) => WD_SHORT[wdIndex(dayKey)];
export const isWeekend = (dayKey) => wdIndex(dayKey) >= 5;
/** Dienos pavadinimas be savaitės dienos: „gruodžio 1 d.“ */
export const monthDay = (dayKey) => fMD.format(new Date(`${dayKey}T12:00:00Z`));
/** ISO savaitės numeris */
export function isoWeek(dayKey) {
  const t = new Date(`${dayKey}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 3 - ((t.getUTCDay() + 6) % 7));
  const firstThu = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t - firstThu) / 864e5 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
}
/** „Gruodžio 1–7 d.“ arba „Lapkričio 24 – gruodžio 1 d.“ */
export function weekLabel(monday) {
  const sun = addDays(monday, 6);
  const a = fMD.format(new Date(`${monday}T12:00:00Z`));
  const b = fMD.format(new Date(`${sun}T12:00:00Z`));
  const sameMonth = monday.slice(5, 7) === sun.slice(5, 7);
  return cap(sameMonth ? `${a.replace(/\s*d\.$/, '')}–${sun.slice(8).replace(/^0/, '')} d.` : `${a} – ${b}`);
}
/** Tiksli trukmė: „8 val. 05 min.“ (lentelėms – lygiuoti stulpeliai) */
export function hm(minutes) {
  const m = Math.max(0, Math.round(minutes || 0));
  return `${Math.floor(m / 60)} val. ${String(m % 60).padStart(2, '0')} min.`;
}

export const fileSize = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
export const greeting = () => {
  const h = Number(fmt({ hour: '2-digit', hour12: false }).format(new Date()));
  if (h < 11) return 'Labas rytas';
  if (h < 18) return 'Laba diena';
  return 'Labas vakaras';
};
export const firstName = (full) => (full || '').trim().split(/\s+/)[0] || '';
export const initials = (full) => (full || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

// ---------- Platforma ----------
export const platform = (() => {
  const ua = navigator.userAgent;
  const iOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const mac = !iOS && /Macintosh|Mac OS X/.test(ua);
  const windows = /Windows/.test(ua);
  const inApp = /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|MicroMessenger|Snapchat|TikTok/i.test(ua);
  const safari = /Safari/.test(ua) && !/Chrome|CriOS|FxiOS|EdgiOS|OPiOS|Chromium|Edg\//.test(ua);
  const edge = /Edg\//.test(ua) || /EdgiOS|EdgA/.test(ua);
  const chrome = /Chrome|CriOS/.test(ua) && !edge && !/OPR|SamsungBrowser/.test(ua);
  const samsung = /SamsungBrowser/.test(ua);
  const firefox = /Firefox|FxiOS/.test(ua);
  return { iOS, android, mac, windows, inApp, safari, chrome, edge, samsung, firefox };
})();
export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: minimal-ui)').matches ||
  matchMedia('(display-mode: window-controls-overlay)').matches || navigator.standalone === true;

export function friendlyError(e) {
  if (!e) return 'Įvyko klaida.';
  if (e.code === 'offline' || e.code === 'network') return e.message;
  const m = String(e.message || '');
  if (/Invalid login credentials/i.test(m)) return 'Neteisingas el. paštas arba slaptažodis.';
  if (/Email not confirmed/i.test(m)) return 'El. paštas dar nepatvirtintas. Paspauskite nuorodą laiške.';
  if (/already registered|already exists/i.test(m)) return 'Toks el. paštas jau užregistruotas. Prisijunkite.';
  if (/Password should be at least/i.test(m)) return 'Slaptažodis per trumpas (bent 8 simboliai).';
  if (/rate limit|too many/i.test(m)) return 'Per daug bandymų. Palaukite kelias minutes.';
  if (/Savo lankomumo/i.test(m)) return 'Savo lankomumo įrašų tvirtinti ar keisti negalite – tai daro administratorius.';
  if (e.status === 403 || e.code === '42501') return 'Neturite teisės atlikti šio veiksmo.';
  if (e.status >= 500) return 'Serverio klaida. Bandykite dar kartą vėliau.';
  return m || 'Įvyko klaida.';
}
