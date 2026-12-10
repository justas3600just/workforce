// WORKFORCE — įėjimo taškas: maršrutai, apsauga, išdėstymas.
import { auth, getSession, onAuthChange, db, userId, configured } from './api.js';
import { html, render, icon, toast, friendlyError, $ } from './ui.js';
import { registerSW, resubscribeIfEnabled, setBadge, detachPushOnLogout } from './pwa.js';
import { store, refreshUnread, refreshPendingApprovals } from './store.js';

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
  { path: '/admin/tvirtinti', label: 'Tvirtinti', icon: 'approve', badge: 'approvals' },
  { path: '/admin/savaite', label: 'Savaitė', icon: 'calendar' },
  { path: '/admin/darbuotojai', label: 'Darbuotojai', icon: 'team' },
  { path: '/admin/dokumentai', label: 'Dokumentai', icon: 'docs' },
];
// Projekto vadovas: tvirtina lankomumą ir pats registruojasi darbo vietoje
const MANAGER_NAV = [
  { path: '/admin/tvirtinti', label: 'Tvirtinti', icon: 'approve', badge: 'approvals' },
  { path: '/admin/savaite', label: 'Savaitė', icon: 'calendar' },
  { path: '/admin/objektai', label: 'Objekto QR', icon: 'pin' },
  { path: '/qr', label: 'Registruotis', icon: 'qr' },
  { path: '/istorija', label: 'Mano laikas', icon: 'history' },
];

// access: public | guest (tik neprisijungę) | user | manager (vadovas ar adminas) | admin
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
  { re: /^\/admin\/tvirtinti$/, access: 'manager', nav: 'admin', title: 'Lankomumo tvirtinimas', load: () => import('./views/approvals.js').then((m) => m.approvals) },
  { re: /^\/admin\/savaite$/, access: 'manager', nav: 'admin', wide: true, title: 'Savaitės žiniaraštis', load: () => import('./views/timesheet.js').then((m) => m.timesheet) },
  { re: /^\/admin\/darbuotojai$/, access: 'admin', nav: 'admin', title: 'Darbuotojai', load: () => import('./views/admin.js').then((m) => m.people) },
  { re: /^\/admin\/dokumentai$/, access: 'admin', nav: 'admin', title: 'Dokumentų peržiūra', load: () => import('./views/admin.js').then((m) => m.reviewDocs) },
  { re: /^\/admin\/lankomumas$/, access: 'manager', nav: 'admin', title: 'Dienos lankomumas', back: true, load: () => import('./views/admin.js').then((m) => m.attendance) },
  { re: /^\/admin\/objektai$/, access: 'manager', nav: 'admin', title: 'Objektai ir QR kodai', load: () => import('./views/admin.js').then((m) => m.workplaces) },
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

function homeFor(p) {
  if (p?.status !== 'approved') return '/';
  if (p.role === 'admin') return '/admin';
  if (p.role === 'manager') return '/admin/tvirtinti';
  return '/';
}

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
  const isManager = profile?.role === 'manager' && profile?.status === 'approved';
  const isStaff = isAdmin || isManager;
  if (r.access === 'admin' && !isAdmin) { navigate(homeFor(profile), { replace: true }); return; }
  if (r.access === 'manager' && !isStaff) { navigate('/', { replace: true }); return; }
  if (r.nav === 'employee' && isAdmin) { navigate('/admin', { replace: true }); return; }
  if (path === '/' && isManager) { navigate('/admin/tvirtinti', { replace: true }); return; }

  // Meniu priklauso nuo rolės (vadovas mato savo meniu ir darbuotojo puslapiuose)
  const roleNav = isAdmin ? 'admin' : isManager ? 'manager' : 'employee';
  const navKind = r.nav ? (profile ? roleNav : (r.nav === 'auto' ? null : r.nav)) : null;
  const view = await r.load();
  if (seq !== renderSeq) return;

  if (!r.nav) {
    // Pilno ekrano vaizdai (prisijungimas ir pan.)
    cleanup = await view({ root: app, query, navigate, profile, logout, refreshProfile: () => ensureProfile(true) });
    return;
  }

  renderFrame({ title: r.title, navKind, path, back: r.back, wide: r.wide, publicPage: r.access === 'public' && !session });
  const main = $('#main');
  try {
    cleanup = await view({
      main, root: app, query, navigate, profile, isAdmin, isManager, isStaff, logout,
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
  if (isStaff) refreshPendingApprovals().then(updateNavBadges).catch(() => {});
}

function updateNavBadges() {
  document.querySelectorAll('[data-nav-badge="approvals"]').forEach((b) => {
    b.hidden = !store.pendingApprovals;
    b.textContent = store.pendingApprovals > 99 ? '99+' : String(store.pendingApprovals);
  });
}

function updateBell() {
  const b = $('#bell-count');
  if (!b) return;
  b.hidden = !store.unread;
  b.textContent = store.unread > 9 ? '9+' : String(store.unread);
  setBadge(store.unread);
}

function renderFrame({ title, navKind, path, back, wide, publicPage }) {
  const items = navKind === 'admin' ? ADMIN_NAV : navKind === 'manager' ? MANAGER_NAV : EMP_NAV;
  const staffNav = navKind === 'admin' || navKind === 'manager';
  const active = (p) => (p === '/' || p === '/admin' ? path === p : path === p || path.startsWith(`${p}/`));
  render(app, html`
    <div class="offline-bar" id="offline-bar" hidden>Nėra interneto ryšio. Registracija ir duomenys nepasiekiami.</div>
    <header class="topbar">
      ${back || publicPage ? html`<button class="icon-btn back" type="button" data-back aria-label="Atgal">${icon('back')}</button>` : ''}
      <h1 id="page-title">${title}</h1>
      ${!publicPage ? html`
        <a class="icon-btn" href="/pranesimai" data-link aria-label="Pranešimai">${icon('bell')}<span class="badge-dot" id="bell-count" hidden></span></a>
        ${navKind === 'admin' || navKind === 'manager' ? html`<a class="icon-btn" href="/profilis" data-link aria-label="Profilis">${icon('user')}</a>` : ''}` : ''}
    </header>
    <main class="main ${navKind ? '' : 'no-nav'} ${wide ? 'wide' : ''}" id="main" tabindex="-1"><div class="empty"><div class="spinner dark"></div></div></main>
    ${navKind ? html`<nav class="bottom-nav ${staffNav ? 'admin' : ''}" aria-label="${staffNav ? 'Vadovo meniu' : 'Pagrindinis meniu'}">
      ${items.map((it) => html`<a href="${it.path}" data-link ${active(it.path) ? html`aria-current="page"` : ''}><span class="ico">${icon(it.icon)}${it.badge ? html`<span class="nav-badge" data-nav-badge="${it.badge}" hidden></span>` : ''}</span>${it.label}</a>`)}
    </nav>` : ''}`);
  app.classList.toggle('has-nav', Boolean(navKind));
  updateBell();
  updateNavBadges();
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
window.addEventListener('wf:refresh-approvals', updateNavBadges);
// Vadovo ženkliukas „Tvirtinti“ atsinaujina ir kituose puslapiuose (kas minutę, kai langas matomas)
setInterval(() => {
  const p = store.profile;
  if (document.hidden || !p || !['admin', 'manager'].includes(p.role)) return;
  refreshPendingApprovals().then(updateNavBadges).catch(() => {});
}, 60000);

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
