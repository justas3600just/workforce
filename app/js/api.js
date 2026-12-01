// Lengvas Supabase klientas (Auth + PostgREST + Storage) be išorinių priklausomybių.
const CFG = window.WF_CONFIG || {};
export const configured = Boolean(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
const BASE = (CFG.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = CFG.SUPABASE_ANON_KEY || '';
const STORE_KEY = 'wf.session.v1';

export class ApiError extends Error {
  constructor(message, status, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let session = null;
let refreshing = null;
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    session = raw ? JSON.parse(raw) : null;
  } catch { session = null; }
}
function save(s) {
  session = s;
  try {
    if (s) localStorage.setItem(STORE_KEY, JSON.stringify(s));
    else localStorage.removeItem(STORE_KEY);
  } catch { /* privatus režimas */ }
  listeners.forEach((fn) => fn(session));
}
load();

// Kita kortelė / langas atsijungė arba atnaujino sesiją
window.addEventListener('storage', (e) => {
  if (e.key === STORE_KEY) { load(); listeners.forEach((fn) => fn(session)); }
});

export const onAuthChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getSession = () => session;
export const userId = () => session?.user?.id || null;

function toSession(data) {
  if (!data?.access_token) return null;
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    user: data.user ? { id: data.user.id, email: data.user.email } : session?.user,
  };
}

async function raw(path, { method = 'GET', body, headers = {}, auth = true, signal } = {}) {
  if (!configured) throw new ApiError('Programėlė nesukonfigūruota (trūksta Supabase nustatymų).', 0, 'not_configured');
  if (!navigator.onLine) throw new ApiError('Nėra interneto ryšio.', 0, 'offline');
  const h = { apikey: KEY, ...headers };
  if (auth && session?.access_token) h.Authorization = `Bearer ${session.access_token}`;
  if (body !== undefined && !(body instanceof Blob) && !(body instanceof FormData)) {
    h['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(BASE + path, { method, headers: h, body, signal, cache: 'no-store', credentials: 'omit' });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError('Nepavyko susisiekti su serveriu. Patikrinkite interneto ryšį.', 0, 'network');
  }
  const text = await res.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } }
  if (!res.ok) {
    const msg = data?.msg || data?.message || data?.error_description || data?.error || `Klaida ${res.status}`;
    throw new ApiError(msg, res.status, data?.code || data?.error_code || data?.error, data);
  }
  return data;
}

async function refresh() {
  if (!session?.refresh_token) throw new ApiError('Sesija baigėsi', 401, 'no_session');
  if (!refreshing) {
    refreshing = raw('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', auth: false, body: { refresh_token: session.refresh_token },
    }).then((d) => { save(toSession(d)); })
      .catch((e) => {
        if (e.status === 400 || e.status === 401 || e.status === 403) save(null);
        throw e;
      })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function ensureFresh() {
  if (session && session.expires_at - 60 < Date.now() / 1000) await refresh();
}

async function authed(path, opts = {}) {
  await ensureFresh();
  try {
    return await raw(path, opts);
  } catch (e) {
    if (e.status === 401 && session?.refresh_token) {
      await refresh();
      return raw(path, opts);
    }
    throw e;
  }
}

// Atnaujinti sesiją grįžus į programėlę
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && session && navigator.onLine) ensureFresh().catch(() => {});
});

// ---------- Auth ----------
export const auth = {
  async signIn(email, password) {
    const d = await raw('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email, password } });
    save(toSession(d));
    return session;
  },
  async signUp({ email, password, full_name, phone }) {
    const redirect = encodeURIComponent(`${location.origin}/prisijungti`);
    const d = await raw(`/auth/v1/signup?redirect_to=${redirect}`, {
      method: 'POST', auth: false, body: { email, password, data: { full_name, phone } },
    });
    const s = toSession(d);
    if (s) save(s);
    return { session: s, needsConfirmation: !s };
  },
  async recover(email) {
    const redirect = encodeURIComponent(`${location.origin}/naujas-slaptazodis`);
    await raw(`/auth/v1/recover?redirect_to=${redirect}`, { method: 'POST', auth: false, body: { email } });
  },
  async updatePassword(password) {
    await authed('/auth/v1/user', { method: 'PUT', body: { password } });
  },
  async signOut() {
    try { if (session) await raw('/auth/v1/logout?scope=local', { method: 'POST' }); } catch { /* vis tiek išvalome */ }
    save(null);
  },
  // El. laiško nuorodos (patvirtinimas / slaptažodžio atkūrimas) grąžina žetonus URL fragmente
  async consumeUrlFragment() {
    if (!location.hash.includes('access_token=') && !location.hash.includes('error')) return null;
    const p = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', location.pathname + location.search);
    if (p.get('error')) throw new ApiError(p.get('error_description') || 'Nuoroda nebegalioja', 400, p.get('error_code'));
    save({
      access_token: p.get('access_token'),
      refresh_token: p.get('refresh_token'),
      expires_at: Number(p.get('expires_at')) || Math.floor(Date.now() / 1000) + Number(p.get('expires_in') || 3600),
      user: null,
    });
    const u = await authed('/auth/v1/user');
    save({ ...session, user: { id: u.id, email: u.email } });
    return p.get('type');
  },
};

// ---------- PostgREST ----------
export const db = {
  select: (table, query = '') => authed(`/rest/v1/${table}${query ? `?${query}` : ''}`),
  async one(table, query) {
    const rows = await authed(`/rest/v1/${table}?${query}&limit=1`);
    return rows[0] || null;
  },
  insert: (table, row) => authed(`/rest/v1/${table}`, { method: 'POST', body: row, headers: { Prefer: 'return=representation' } }).then((r) => r[0]),
  update: (table, filter, patch) => authed(`/rest/v1/${table}?${filter}`, { method: 'PATCH', body: patch, headers: { Prefer: 'return=representation' } }),
  remove: (table, filter) => authed(`/rest/v1/${table}?${filter}`, { method: 'DELETE' }),
  rpc: (fn, args = {}) => authed(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args }),
};

// ---------- Storage (privatus „documents“ bucket) ----------
export const storage = {
  upload(bucket, path, file, onProgress) {
    return ensureFresh().then(() => new Promise((resolve, reject) => {
      if (!navigator.onLine) { reject(new ApiError('Nėra interneto ryšio.', 0, 'offline')); return; }
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${BASE}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`);
      xhr.setRequestHeader('apikey', KEY);
      xhr.setRequestHeader('Authorization', `Bearer ${session?.access_token}`);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.setRequestHeader('x-upsert', 'false');
      xhr.setRequestHeader('cache-control', 'no-store');
      xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve(true);
        else {
          let m = `Įkėlimo klaida ${xhr.status}`;
          try { m = JSON.parse(xhr.responseText).message || m; } catch { /* */ }
          reject(new ApiError(m, xhr.status));
        }
      };
      xhr.onerror = () => reject(new ApiError('Nepavyko įkelti failo. Patikrinkite ryšį.', 0, 'network'));
      xhr.send(file);
    }));
  },
  async signedUrl(bucket, path, expiresIn = 60) {
    const d = await authed(`/storage/v1/object/sign/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST', body: { expiresIn },
    });
    const rel = d.signedURL || d.signedUrl;
    return `${BASE}/storage/v1${rel.startsWith('/') ? '' : '/'}${rel}`;
  },
  remove: (bucket, paths) => authed(`/storage/v1/object/${bucket}`, { method: 'DELETE', body: { prefixes: paths } }),
};

export const config = CFG;
