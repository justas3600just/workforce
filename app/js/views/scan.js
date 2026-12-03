import { db } from '../api.js';
import { html, render, icon, time, dayLabel, duration, sheet, toast, friendlyError, platform, isStandalone } from '../ui.js';
import {
  cameraSupport, cameraPermissionState, startCamera, stopCamera, createDetector, scanLoop,
  parseWorkplaceCode, torchSupported, setTorch, CameraError,
} from '../qr-scan.js';

const ERRORS = {
  invalid_code: ['QR kodas negalioja', 'Šis kodas nepriklauso jokiai aktyviai darbo vietai arba buvo pakeistas. Kreipkitės į savo vadovą.'],
  not_approved: ['Paskyra nepatvirtinta', 'Registruoti darbo laiką galėsite, kai administratorius patvirtins jūsų paskyrą.'],
  not_authenticated: ['Reikia prisijungti', 'Prisijunkite iš naujo ir pakartokite.'],
  location_denied: ['Reikia vietos leidimo', 'Ši darbo vieta tikrina, ar esate objekte. Leiskite programėlei nustatyti vietą ir bandykite dar kartą.'],
  location_failed: ['Nepavyko nustatyti vietos', 'Išeikite į atvirą vietą arba įjunkite GPS ir bandykite dar kartą.'],
  offline: ['Nėra interneto ryšio', 'Registracija galima tik prisijungus prie interneto. Telefone duomenys nesaugomi, todėl prisijunkite prie Wi-Fi ar mobiliųjų duomenų ir nuskaitykite kodą dar kartą.'],
};

function deniedHelp() {
  if (platform.iOS) {
    return isStandalone()
      ? html`<li><div>Atidarykite <span class="ui-label">Nustatymai</span> <span class="ui-label-en">(Settings)</span>.</div></li>
        <li><div>Pasirinkite <span class="ui-label">Safari → Kamera</span> <span class="ui-label-en">(Safari → Camera)</span>.</div></li>
        <li><div>Pažymėkite <span class="ui-label">Klausti</span> arba <span class="ui-label">Leisti</span> <span class="ui-label-en">(Ask / Allow)</span>.</div></li>
        <li><div>Uždarykite WORKFORCE ir atidarykite iš naujo.</div></li>`
      : html`<li><div>Adreso juostoje bakstelėkite <span class="ui-label">aA</span> (arba ⋯).</div></li>
        <li><div>Pasirinkite <span class="ui-label">Svetainės nustatymai</span> <span class="ui-label-en">(Website Settings)</span>.</div></li>
        <li><div>Prie <span class="ui-label">Kamera</span> pasirinkite <span class="ui-label">Leisti</span> <span class="ui-label-en">(Camera → Allow)</span>.</div></li>
        <li><div>Grįžkite ir paspauskite „Bandyti dar kartą“.</div></li>`;
  }
  if (platform.android) {
    return html`<li><div>Atidarykite <span class="ui-label">Chrome → ⋮ → Nustatymai → Svetainės nustatymai → Kamera</span> <span class="ui-label-en">(Site settings → Camera)</span>.</div></li>
      <li><div>Sąraše „Užblokuota“ raskite šią svetainę ir pasirinkite <span class="ui-label">Leisti</span>.</div></li>
      <li><div>Jei kamera neveikia visai: <span class="ui-label">Telefono nustatymai → Programos → Chrome → Leidimai → Kamera → Leisti</span>.</div></li>
      <li><div>Grįžkite ir paspauskite „Bandyti dar kartą“.</div></li>`;
  }
  return html`<li><div>Adreso juostoje spustelėkite spynos arba kameros piktogramą.</div></li>
    <li><div>Prie <span class="ui-label">Kamera</span> pasirinkite <span class="ui-label">Leisti</span>.</div></li>
    <li><div>Paspauskite „Bandyti dar kartą“.</div></li>`;
}

export async function scan({ main, root, profile, query, navigate }) {
  let stream = null;
  let stopLoop = null;
  let overlay = null;
  let disposed = false;

  const closeOverlay = () => {
    stopLoop?.(); stopLoop = null;
    stopCamera(stream, overlay?.querySelector('video')); stream = null;
    overlay?.remove(); overlay = null;
  };
  const cleanup = () => { disposed = true; closeOverlay(); document.querySelectorAll('.confirm').forEach((n) => n.remove()); };

  // Jei vartotojas paslepia programėlę — kamera išjungiama
  const onHide = () => { if (document.visibilityState === 'hidden' && stream) { closeOverlay(); intro(); } };
  document.addEventListener('visibilitychange', onHide);

  function panel(content) { render(main, content); }

  function manualEntry() {
    sheet(html`
      <h2>Darbo vietos kodas</h2>
      <p class="subtle sheet-text">Įveskite 8 simbolių kodą, nurodytą po QR kodu (pvz. K7PM-Q2XD).</p>
      <form class="stack" novalidate>
        <div class="field"><label for="mcode">Kodas</label>
          <input class="input num" id="mcode" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="9" placeholder="XXXX-XXXX" required></div>
        <div class="form-error" hidden></div>
        <button class="btn primary block" type="submit">Registruoti</button>
        <button class="btn secondary block" type="button" data-close>Atšaukti</button>
      </form>`, {
      label: 'Darbo vietos kodas',
      onMount(box, close) {
        const input = box.querySelector('input');
        input.addEventListener('input', () => {
          let v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
          if (v.length > 4) v = `${v.slice(0, 4)}-${v.slice(4)}`;
          input.value = v;
        });
        box.querySelector('form').addEventListener('submit', (e) => {
          e.preventDefault();
          const code = parseWorkplaceCode(input.value);
          if (!code) {
            const err = box.querySelector('.form-error');
            err.textContent = 'Kodą sudaro 8 raidės ir skaitmenys.';
            err.hidden = false;
            return;
          }
          close();
          closeOverlay();
          submit(code);
        });
      },
    });
  }

  function intro(state) {
    const support = cameraSupport();
    if (support !== 'ok') {
      panel(html`<div class="permission">
        <div class="art">${icon('cameraOff')}</div>
        <h2>Kamera nepasiekiama</h2>
        <p>${support === 'insecure' ? 'Kamera veikia tik saugiu (https) ryšiu.' : 'Ši naršyklė neleidžia naudoti kameros. Atidarykite WORKFORCE per Safari (iPhone) arba Chrome (Android), arba įveskite kodą ranka.'}</p>
        <div class="stack">
          <button class="btn primary block" type="button" data-manual>${icon('keyboard')}Įvesti kodą ranka</button>
          <a class="btn secondary block" href="/idiegti" data-link>Kaip įdiegti programėlę</a>
        </div></div>`);
      main.querySelector('[data-manual]').addEventListener('click', manualEntry);
      return;
    }
    if (state === 'denied') {
      panel(html`<div class="permission">
        <div class="art">${icon('cameraOff')}</div>
        <h2>Kamera užblokuota</h2>
        <p>Anksčiau neleidote naudoti kameros. Įjunkite leidimą — tai užtruks kelias sekundes.</p>
        <ol class="steps">${deniedHelp()}</ol>
        <div class="stack">
          <button class="btn primary block" type="button" data-start>${icon('refresh')}Bandyti dar kartą</button>
          <button class="btn secondary block" type="button" data-manual>${icon('keyboard')}Įvesti kodą ranka</button>
        </div></div>`);
    } else {
      panel(html`<div class="permission">
        <div class="art">${icon('camera')}</div>
        <h2>Nuskaitykite QR kodą</h2>
        <p>Kamera naudojama tik QR kodui nuskaityti. Vaizdas niekur nesiunčiamas ir nesaugomas.</p>
        <div class="stack">
          <button class="btn primary block" type="button" data-start>${icon('camera')}Įjungti kamerą</button>
          <button class="btn secondary block" type="button" data-manual>${icon('keyboard')}Įvesti kodą ranka</button>
        </div>
        <p class="subtle small section-title">Kai naršyklė paklaus, pasirinkite <b>Leisti</b>.</p>
      </div>`);
    }
    main.querySelector('[data-start]').addEventListener('click', openScanner);
    main.querySelector('[data-manual]').addEventListener('click', manualEntry);
  }

  async function openScanner() {
    if (!navigator.onLine) { showError('offline'); return; }
    overlay = document.createElement('div');
    overlay.className = 'scanner';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'QR kodo skeneris');
    render(overlay, html`
      <video muted playsinline autoplay aria-hidden="true"></video>
      <div class="frame" aria-hidden="true"><div class="scanline"></div></div>
      <div class="top">
        <button class="icon-btn" type="button" data-cancel aria-label="Uždaryti">${icon('close')}</button>
        <h2>QR registracija</h2>
        <button class="icon-btn" type="button" data-torch aria-label="Žibintuvėlis" aria-pressed="false" hidden>${icon('flash')}</button>
      </div>
      <div class="bottom">
        <p class="hint" data-hint>Nukreipkite kamerą į QR kodą</p>
        <button class="btn secondary block" type="button" data-manual>${icon('keyboard')}Įvesti kodą ranka</button>
      </div>
      <div class="busy" data-busy><div><div class="spinner"></div>Įjungiama kamera…</div></div>`);
    root.appendChild(overlay);
    const video = overlay.querySelector('video');
    const busy = overlay.querySelector('[data-busy]');
    overlay.querySelector('[data-cancel]').addEventListener('click', () => { closeOverlay(); intro(); });
    overlay.querySelector('[data-manual]').addEventListener('click', manualEntry);

    try {
      stream = await startCamera(video);
      if (disposed || !overlay) { stopCamera(stream); return; }
    } catch (e) {
      closeOverlay();
      if (e instanceof CameraError && e.kind === 'denied') { intro('denied'); return; }
      const msg = e.kind === 'no_camera' ? 'Šiame įrenginyje nerasta kameros.' : e.kind === 'busy' ? 'Kamerą naudoja kita programa. Uždarykite ją ir bandykite dar kartą.' : 'Nepavyko įjungti kameros.';
      toast(msg, { tone: 'bad' });
      intro();
      return;
    }

    const detector = await createDetector();
    if (!overlay) return;
    busy.hidden = true;
    if (!detector) {
      overlay.querySelector('[data-hint]').textContent = 'Ši naršyklė neatpažįsta QR kodų. Įveskite kodą ranka arba nuskaitykite QR telefono kameros programėle.';
      overlay.querySelector('.scanline')?.remove();
      return;
    }
    if (torchSupported(stream)) {
      const t = overlay.querySelector('[data-torch]');
      t.hidden = false;
      t.addEventListener('click', async () => {
        const on = t.getAttribute('aria-pressed') !== 'true';
        try { await setTorch(stream, on); t.setAttribute('aria-pressed', String(on)); } catch { /* */ }
      });
    }
    const onResult = (value) => {
      navigator.vibrate?.(60);
      const code = parseWorkplaceCode(value);
      if (!code) {
        toast('Tai ne WORKFORCE darbo vietos QR kodas.', { tone: 'bad' });
        stopLoop = null;
        setTimeout(() => { if (overlay) stopLoop = scanLoop(video, detector, onResult); }, 1500);
        return;
      }
      closeOverlay();
      submit(code);
    };
    stopLoop = scanLoop(video, detector, onResult);
  }

  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) { reject(new Error('location_failed')); return; }
      navigator.geolocation.getCurrentPosition(
        (p) => resolve(p.coords),
        (err) => reject(new Error(err.code === 1 ? 'location_denied' : 'location_failed')),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
      );
    });
  }

  async function submit(code, coords) {
    if (!navigator.onLine) { showError('offline'); return; }
    panel(html`<div class="empty"><div class="spinner dark"></div><strong>${coords ? 'Tikrinama vieta…' : 'Registruojama…'}</strong></div>`);
    let res;
    try {
      res = await db.rpc('register_attendance', {
        p_code: code,
        p_lat: coords?.latitude ?? null,
        p_lng: coords?.longitude ?? null,
        p_accuracy: coords?.accuracy ?? null,
      });
    } catch (e) {
      if (disposed) return;
      if (e.code === 'offline' || e.code === 'network') { showError('offline'); return; }
      showError(null, friendlyError(e));
      return;
    }
    if (disposed) return;
    if (res.ok) { confirmation(res); return; }
    if (res.error === 'location_required') {
      panel(html`<div class="permission">
        <div class="art">${icon('pin')}</div>
        <h2>Patvirtinkite vietą</h2>
        <p>Objektas „${res.workplace}“ tikrina, ar esate darbo vietoje. Vieta naudojama tik šiai registracijai.</p>
        <button class="btn primary block" type="button" data-loc>${icon('pin')}Nustatyti vietą</button>
      </div>`);
      main.querySelector('[data-loc]').addEventListener('click', async () => {
        try {
          const c = await getPosition();
          submit(code, c);
        } catch (e) { showError(e.message); }
      });
      return;
    }
    if (res.error === 'outside_area') {
      showError(null, `Esate maždaug ${res.distance_m} m nuo objekto „${res.workplace}“. Registracija galima tik darbo vietoje.`, 'Per toli nuo objekto');
      return;
    }
    showError(res.error);
  }

  function showError(kind, text, title) {
    const [t, b] = ERRORS[kind] || [title || 'Registracija nepavyko', text || 'Bandykite dar kartą.'];
    panel(html`<div class="permission">
      <div class="art">${icon(kind === 'offline' ? 'wifiOff' : 'alert')}</div>
      <h2>${title || t}</h2>
      <p>${text || b}</p>
      <div class="stack">
        <button class="btn primary block" type="button" data-again>${icon('qr')}Nuskaityti dar kartą</button>
        <a class="btn secondary block" href="/" data-link>Grįžti į pradžią</a>
      </div></div>`);
    main.querySelector('[data-again]').addEventListener('click', () => start(true));
  }

  function confirmation(r) {
    const isIn = r.kind === 'check_in';
    const box = document.createElement('div');
    box.className = `confirm ${r.duplicate ? 'dup' : isIn ? '' : 'out'}`;
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-live', 'assertive');
    render(box, html`
      <div class="mark">${icon(isIn ? 'check' : 'logout')}</div>
      <h2>${r.duplicate ? 'Jau užregistruota' : isIn ? 'Atvykimas užregistruotas' : 'Išvykimas užregistruotas'}</h2>
      <div class="clock num">${time(r.created_at)}</div>
      <div class="place">${r.workplace}</div>
      <div class="date">${dayLabel(r.created_at)}</div>
      ${r.duplicate ? html`<div class="worked">Šis nuskaitymas jau įrašytas prieš kelias minutes — pakartotinai neregistruojama.</div>` : ''}
      ${!isIn && r.worked_minutes != null && !r.duplicate ? html`<div class="worked">Išdirbta šioje pamainoje<b class="num">${duration(r.worked_minutes)}</b></div>` : ''}
      ${r.approval_status === 'pending' ? html`<div class="pending-note">${icon('clock')}<span>Išsiųsta projekto vadovui patvirtinti. Gausite pranešimą, jei įrašas bus atmestas.</span></div>` : ''}
      ${r.approval_status === 'approved' && !r.duplicate ? html`<div class="pending-note ok">${icon('check')}<span>Patvirtinta</span></div>` : ''}
      <div class="actions">
        <button class="btn primary block" type="button" data-home>Gerai</button>
        <button class="btn ghost block" type="button" data-history>Darbo istorija</button>
      </div>`);
    document.getElementById('toasts')?.replaceChildren();
    root.appendChild(box);
    navigator.vibrate?.(isIn ? [40, 60, 40] : 120);
    box.querySelector('[data-home]').focus();
    box.querySelector('[data-home]').addEventListener('click', () => { box.remove(); navigate('/', { replace: true }); });
    box.querySelector('[data-history]').addEventListener('click', () => { box.remove(); navigate('/istorija', { replace: true }); });
  }

  async function start(userGesture = false) {
    if (profile.status !== 'approved') { showError('not_approved'); return; }
    if (!navigator.onLine) { showError('offline'); return; }
    if (cameraSupport() !== 'ok') { intro(); return; }
    const state = await cameraPermissionState();
    if (disposed) return;
    if (state === 'denied') { intro('denied'); return; }
    if (state === 'granted' || userGesture) { intro(); openScanner(); return; }
    intro('prompt'); // leidimo dar neprašyta — pirmiausia paaiškiname
  }

  // QR nuoroda iš telefono kameros arba spartusis klavišas su kodu
  const preset = query.get('code');
  if (preset) {
    history.replaceState(null, '', '/qr');
    const code = parseWorkplaceCode(preset);
    if (code && profile.status === 'approved') submit(code);
    else if (!code) showError('invalid_code');
    else showError('not_approved');
  } else {
    await start();
  }

  return () => { cleanup(); document.removeEventListener('visibilitychange', onHide); };
}
