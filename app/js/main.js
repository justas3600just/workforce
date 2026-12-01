// WORKFORCE — įėjimo taškas: maršrutai, apsauga, išdėstymas.
import { auth, getSession, onAuthChange, db, userId, configured } from './api.js';
import { html, render, icon, toast, friendlyError, $ } from './ui.js';
import { registerSW, resubscribeIfEnabled, setBadge, detachPushOnLogout } from './pwa.js';
import { store, refreshUnread } from './store.js';

const app = document.getElementById('app');

const EMP_NAV = [
  { path: '/', label: 'Pagrindinis', icon: 'home' },
  { path: '/qr', label: 'QR registracija', icon: 'qr' },
  { path: '/istorija', label: 'Darbo istorija', icon: 'history' },
  { path: '/dokumentai', label: 'Dokumentai', icon: 'docs' },
  { path: '/profilis', label: 'Profilis', icon: 'user' },
];
const ADMIN_NAV = [
  { path: '/admin', label: 'Apžvalga', icon: 'dashboard' },
  { path: '/admin/darbuotojai', label: 'Darbuotojai', icon: 'team' },
  { path: '/admin/dokumentai', label: 'Dokumentai', icon: 'docs' },
  { path: '/admin/lankomumas', label: 'Lankomumas', icon: 'history' },
  { path: '/admin/objektai', label: 'Objektai', icon: 'pin' },
];

// access: public | guest (tik neprisijungę) | user | approved | admin
const ROUTES = [
  { re: /^\/prisijungti$/, access: 'guest', load: () => import('./views/auth.js').then((m) => m.login) },
  { re: /^\/registracija$/, access: 'guest', load: () => import('./views/auth.js').then((m) => m.register) },
  { re: /^\/slaptazodis$/, access: 'guest', load: () => import('./views/auth.js').then((m) => m.forgot) },
  { re: /^\/naujas-slaptazodis$/, access: 'user', bare: true, load: () => import('./views/auth.js').then((m) => m.newPassword) },
  { re: /^\/idiegti$/, access: 'public', nav: 'auto', title: 'Įdiegti programėlę', load: () => import('./views/install.js').then((m) => m.install) },
  { re: /^\/$/, access: 'user', nav: 'employee', title: 'Pagrindinis', load: () => import('./views/home.js').then((m) => m.home) },
  { re: /^\/qr$/, access: 'user', nav: 'employee', title: 'QR registracija', load: () => import('./views/scan.js').then((m) => m.scan) },
  { re: /^\/istorija$/, access: 'user', nav: 'employee', title: 'Darbo istorija', load: () => import('./views/history.js').then((m) => m.history) },
  { re: /^\/dokumentai$/, access: 'user', nav: 'employee', title: 'Dokumentai', load: () => import('./views/documents.js').then((m) => m.documents) },
  { re: /^\/profilis$/, access: 'user', nav: 'auto', title: 'Profilis', load: () => import('./views/profile.js').then((m) => m.profile) },
  { re: /^\/pranesimai$/, access: 'user', nav: 'auto', title: 'Pranešimai', back: true, load: () => import('./views/profile.js').then((m) => m.notifications) },
  { re: /^\/admin$/, access: 'admin', nav: 'admin', title: 'Apžvalga', load: () => import('./views/admin.js').then((m) => m.dashboard) },
  { re: /^\/admin\/darbuotojai$/, access: 'admin', nav: 'admin', title: 'Darbuotojai', load: () => import('./views/admin.js').then((m) => m.people) },
  { re: /^\/admin\/dokumentai$/, access: 'admin', nav: 'admin', title: 'Dokumentų peržiūra', load: () => import('./views/admin.js').then((m) => m.reviewDocs) },
  { re: /^\/admin\/lankomumas$/, access: 'admin', nav: 'admin', title: 'Lankomumas', load: () => import('./views/admin.js').then((m) => m.attendance) },
  { re: /^\/admin\/objektai$/, access: 'admin', nav: 'admin', title: 'Objektai ir QR kodai', load: () => import('./views/admin.js').then((m) => m.workplaces) },
];

let renderSeq = 0;
let cleanup = null;

export function navigate(to, { replace = false } = {}) {
  const url = new URL(to, location.origin);
  if (url.origin !== location.origin) { location.href = to; return; }
  const target = url.pathname + url.search;
  if (replace) history.replaceState(null, '', target);
  else if (target !== location.pathname + location.search) history.pushState(null, '', target);
  route();
}

async function ensureProfile(force = false) {
  if (!getSession()) { store.profile = null; return null; }
  if (store.profile && !force && store.profile.id === userId()) return store.profile;
  store.profile = await db.one('profiles', `id=eq.${userId()}&select=*`);
  return store.profile;
}

function homeFor(p) { return p?.role === 'admin' && p.status === 'approved' ? '/admin' : '/'; }

async function route() {
  const seq = ++renderSeq;
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const query = new URLSearchParams(location.search);

  // QR kodo nuoroda (nuskaityta telefono kamera): /q/<žetonas>
  const qm = path.match(/^\/q\/([A-Za-z0-9_-]{6,128})$/);
  if (qm) { navigate(`/qr?code=${encodeURIComponent(qm[1])}`, { replace: true }); return; }

  const r = ROUTES.find((x) => x.re.test(path));
  if (!r) { navigate('/', { replace: true }); return; }

  if (!configured) { renderMessage('Programėlė nesukonfigūruota', 'Administratorius turi nurodyti Supabase nustatymus (SUPABASE_URL ir SUPABASE_ANON_KEY) Vercel projekte.'); return; }

  const session = getSession();
  if (r.access !== 'public' && r.access !== 'guest' && !session) {
    const next = path === '/' ? '' : `?next=${encodeURIComponent(path + location.search)}`;
    navigate(`/prisijungti${next}`, { replace: true });
    return;
  }

  let profile = null;
  if (session) {
    try {
      profile = await ensureProfile();
    } catch (e) {
      if (seq !== renderSeq) return;
      if (e.status === 401) { await auth.signOut(); navigate('/prisijungti', { replace: true }); return; }
      if (r.access !== 'public') { renderOffline(e); return; }
    }
    if (seq !== renderSeq) return;
    if (session && !profile && r.access !== 'public' && r.access !== 'guest') {
      renderMessage('Profilis nerastas', 'Jūsų paskyrai nesukurtas profilis. Susisiekite su administratoriumi.', true);
      return;
    }
  }

  if (r.access === 'guest' && session && profile) { navigate(query.get('next') || homeFor(profile), { replace: true }); return; }
  if (profile && (profile.status === 'rejected' || profile.status === 'disabled') && r.access !== 'public') {
    renderMessage(profile.status === 'rejected' ? 'Paskyra nepatvirtinta' : 'Paskyra išjungta',
      'Prisijungti negalite. Jei manote, kad tai klaida, susisiekite su savo vadovu ar administratoriumi.', true);
    return;
  }
  const isAdmin = profile?.role === 'admin' && profile?.status === 'approved';
  if (r.access === 'admin' && !isAdmin) { navigate('/', { replace: true }); return; }
  if (r.nav === 'employee' && isAdmin) { navigate('/admin', { replace: true }); return; }

  const navKind = r.nav === 'auto' ? (profile ? (isAdmin ? 'admin' : 'employee') : null) : r.nav;
  const view = await r.load();
  if (seq !== renderSeq) return;

  if (!r.nav) {
    // Pilno ekrano vaizdai (prisijungimas ir pan.)
    cleanup = await view({ root: app, query, navigate, profile, logout, refreshProfile: () => ensureProfile(true) });
    return;
  }

  renderFrame({ title: r.title, navKind, path, back: r.back, publicPage: r.access === 'public' && !session });
  const main = $('#main');
  try {
    cleanup = await view({
      main, root: app, query, navigate, profile, isAdmin, logout,
      setTitle: (t) => { const h = $('#page-title'); if (h) h.textContent = t; },
      refreshProfile: () => ensureProfile(true),
    });
  } catch (e) {
    if (seq !== renderSeq) return;
    console.error(e);
    render(main, html`<div class="notice bad">${icon('alert')}<div class="notice-body"><strong>Nepavyko įkelti</strong><p>${friendlyError(e)}</p><div class="notice-actions"><button class="btn small secondary" data-retry>Bandyti dar kartą</button></div></div></div>`);
    main.querySelector('[data-retry]')?.addEventListener('click', () => route());
  }
  if (session) refreshUnread().then(updateBell).catch(() => {});
}

function updateBell() {
  const b = $('#bell-count');
  if (!b) return;
  b.hidden = !store.unread;
  b.textContent = store.unread > 9 ? '9+' : String(store.unread);
  setBadge(store.unread);
}

function renderFrame({ title, navKind, path, back, publicPage }) {
  const items = navKind === 'admin' ? ADMIN_NAV : EMP_NAV;
  const active = (p) => (p === '/' || p === '/admin' ? path === p : path === p || path.startsWith(`${p}/`));
  render(app, html`
    <div class="offline-bar" id="offline-bar" hidden>Nėra interneto ryšio. Registracija ir duomenys nepasiekiami.</div>
    <header class="topbar">
      ${back || publicPage ? html`<button class="icon-btn back" type="button" data-back aria-label="Atgal">${icon('back')}</button>` : ''}
      <h1 id="page-title">${title}</h1>
      ${!publicPage ? html`
        <a class="icon-btn" href="/pranesimai" data-link aria-label="Pranešimai">${icon('bell')}<span class="badge-dot" id="bell-count" hidden></span></a>
        ${navKind === 'admin' ? html`<a class="icon-btn" href="/profilis" data-link aria-label="Profilis">${icon('user')}</a>` : ''}` : ''}
    </header>
    <main class="main ${navKind ? '' : 'no-nav'}" id="main" tabindex="-1"><div class="empty"><div class="spinner dark"></div></div></main>
    ${navKind ? html`<nav class="bottom-nav ${navKind === 'admin' ? 'admin' : ''}" aria-label="${navKind === 'admin' ? 'Administravimo meniu' : 'Pagrindinis meniu'}">
      ${items.map((it) => html`<a href="${it.path}" data-link ${active(it.path) ? html`aria-current="page"` : ''}><span class="ico">${icon(it.icon)}</span>${it.label}</a>`)}
    </nav>` : ''}`);
  app.classList.toggle('has-nav', Boolean(navKind));
  updateBell();
  updateOnline();
}

function renderMessage(title, body, withLogout = false) {
  render(app, html`<div class="auth"><div class="inner">
    <div class="brand"><img src="/icons/icon-192.png" alt=""><span>WORKFORCE</span></div>
    <h2>${title}</h2><p class="lead-text">${body}</p>
    ${withLogout ? html`<button class="btn primary block" data-logout type="button">${icon('logout')}Atsijungti</button>` : ''}
  </div></div>`);
  app.classList.remove('has-nav');
  app.querySelector('[data-logout]')?.addEventListener('click', logout);
}

function renderOffline(e) {
  render(app, html`<div class="auth"><div class="inner">
    <div class="brand"><img src="/icons/icon-192.png" alt=""><span>WORKFORCE</span></div>
    <h2>${navigator.onLine ? 'Nepavyko prisijungti' : 'Nėra interneto ryšio'}</h2>
    <p class="lead-text">${navigator.onLine ? friendlyError(e) : 'Darbo laiko registracijai ir duomenims reikia interneto. Įjunkite mobiliuosius duomenis arba Wi-Fi.'}</p>
    <button class="btn primary block" type="button" data-retry>${icon('refresh')}Bandyti dar kartą</button>
  </div></div>`);
  app.classList.remove('has-nav');
  app.querySelector('[data-retry]').addEventListener('click', () => route());
}

export async function logout() {
  await detachPushOnLogout();
  await auth.signOut();
  store.reset();
  navigate('/prisijungti', { replace: true });
}

function updateOnline() {
  const bar = $('#offline-bar');
  if (bar) bar.hidden = navigator.onLine;
}
window.addEventListener('online', () => { updateOnline(); toast('Ryšys atkurtas.'); });
window.addEventListener('offline', updateOnline);

// Nuorodų perėmimas (SPA)
document.addEventListener('click', (e) => {
  const back = e.target.closest('[data-back]');
  if (back) {
    e.preventDefault();
    if (history.length > 1 && document.referrer.startsWith(location.origin)) history.back();
    else navigate(getSession() ? '/' : '/prisijungti');
    return;
  }
  const a = e.target.closest('a[data-link]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  navigate(a.getAttribute('href'));
});
window.addEventListener('popstate', route);
window.addEventListener('wf:refresh-unread', () => refreshUnread().then(updateBell).catch(() => {}));

onAuthChange((s) => {
  if (!s && store.profile) { store.reset(); navigate('/prisijungti', { replace: true }); }
});

// ---------- Paleidimas ----------
(async function boot() {
  registerSW((url) => navigate(url));
  try {
    const type = await auth.consumeUrlFragment();
    if (type === 'recovery') { history.replaceState(null, '', '/naujas-slaptazodis'); }
    else if (type === 'signup' || type === 'magiclink') toast('El. paštas patvirtintas.');
  } catch (e) {
    toast(friendlyError(e), { tone: 'bad' });
  }
  await route();
  if (getSession()) resubscribeIfEnabled();
})();
