#!/usr/bin/env node
// Bandomasis Supabase (Auth + PostgREST pagrindai + Storage + RPC) E2E testams.
// Tikroji saugumo logika (RLS, funkcijos) testuojama tests/db/ prieš tikrą Postgres.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.env.MOCK_PORT || 54321);
const now = () => new Date();
const iso = (d) => new Date(d).toISOString();
const vilnius = (dayOffset, hh, mm) => {
  // Vilniaus laikas (žiema UTC+2) prieš dayOffset dienų
  const [y, m, dd] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vilnius', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  const base = Date.UTC(y, m - 1, dd - dayOffset, hh - 2, mm);
  return iso(base);
};

const ADMIN = 'aaaaaaaa-0000-4000-8000-000000000001';
const JONAS = 'aaaaaaaa-0000-4000-8000-000000000002';
const ONA = 'aaaaaaaa-0000-4000-8000-000000000003';
const PETRAS = 'aaaaaaaa-0000-4000-8000-000000000004';
const TOMAS = 'aaaaaaaa-0000-4000-8000-000000000005';
const TEAM = [
  ['Mantas Jankauskas', 'Elektrikas'], ['Lukas Stankevičius', 'Suvirintojas'], ['Eglė Vasiliauskienė', 'Dažytoja'],
  ['Darius Žukauskas', 'Betonuotojas'], ['Andrius Paulauskas', 'Montuotojas'], ['Tadas Urbonas', 'Krano operatorius'],
  ['Vytautas Kavaliauskas', 'Stalius'], ['Paulius Butkus', 'Pagalbinis darbininkas'],
].map(([full_name, job_title], i) => ({ id: `aaaaaaaa-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`, full_name, job_title }));
const TZ = 'Europe/Vilnius';
const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
const addDays = (k, n) => { const t = new Date(`${k}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const isoDow = (k) => ((new Date(`${k}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const TOKENS = {
  ozo: 'b7e1c0de9a4f4c2e8d1f6a3b5c7e9f01b7e1c0de9a4f4c2e8d1f6a3b5c7e9f01',
  kaunas: 'c0ffee11223344556677889900aabbccddeeff00112233445566778899aabbcc',
};

const db = {
  users: [
    { id: ADMIN, email: 'admin@workforce.lt', password: 'Admin12345' },
    { id: JONAS, email: 'jonas@workforce.lt', password: 'Darbas123' },
    { id: ONA, email: 'ona@workforce.lt', password: 'Darbas123' },
    { id: PETRAS, email: 'petras@workforce.lt', password: 'Darbas123' },
    { id: TOMAS, email: 'tomas@workforce.lt', password: 'Vadovas123' },
    ...TEAM.map((t, i) => ({ id: t.id, email: `darbuotojas${i + 1}@workforce.lt`, password: 'Darbas123' })),
  ],
  profiles: [
    { id: ADMIN, email: 'admin@workforce.lt', full_name: 'Rasa Vadovė', phone: '+37060000001', job_title: 'Projekto vadovė', role: 'admin', status: 'approved', created_at: vilnius(90, 9, 0) },
    { id: JONAS, email: 'jonas@workforce.lt', full_name: 'Jonas Petrauskas', phone: '+37061234567', job_title: 'Montuotojas', role: 'employee', status: 'approved', created_at: vilnius(60, 9, 0) },
    { id: ONA, email: 'ona@workforce.lt', full_name: 'Ona Kazlauskienė', phone: '+37067654321', job_title: null, role: 'employee', status: 'pending', created_at: vilnius(1, 18, 20) },
    { id: PETRAS, email: 'petras@workforce.lt', full_name: '<img src=x onerror="window.__xss=1">Petras', phone: null, job_title: null, role: 'employee', status: 'pending', created_at: vilnius(0, 8, 2) },
    { id: TOMAS, email: 'tomas@workforce.lt', full_name: 'Tomas Rimkus', phone: '+37060000005', job_title: 'Projekto vadovas', role: 'manager', status: 'approved', created_at: vilnius(85, 9, 0) },
    ...TEAM.map((t, i) => ({ id: t.id, email: `darbuotojas${i + 1}@workforce.lt`, full_name: t.full_name, phone: null, job_title: t.job_title, role: 'employee', status: 'approved', created_at: vilnius(70, 9, 0) })),
  ],
  workplaces: [
    { id: randomUUID(), name: 'Statybvietė, Ozo g. 25', address: 'Ozo g. 25, Vilnius', qr_token: TOKENS.ozo, short_code: 'K7PMQ2XD', latitude: null, longitude: null, radius_m: null, active: true, created_at: vilnius(80, 9, 0) },
    { id: randomUUID(), name: 'Sandėlis Kaunas', address: 'Pramonės pr. 8, Kaunas', qr_token: TOKENS.kaunas, short_code: 'HV4NW8RT', latitude: 54.9, longitude: 23.96, radius_m: 200, active: true, created_at: vilnius(80, 9, 0) },
  ],
  document_types: [
    [1, 'Asmens tapatybės dokumentas', 'Pasas arba asmens tapatybės kortelė', true, 10],
    [2, 'Darbo sutartis', 'Pasirašyta darbo sutartis', true, 20],
    [3, 'Sveikatos pažyma', 'Galiojanti sveikatos patikrinimo pažyma', true, 30],
    [4, 'Darbų saugos instruktažas', 'Instruktažo registracijos lapas arba pažymėjimas', false, 40],
    [5, 'Kvalifikacijos pažymėjimas', 'Profesinės kvalifikacijos dokumentai', false, 50],
    [6, 'Kitas dokumentas', null, false, 90],
  ].map(([id, name, description, required, sort_order]) => ({ id, name, description, required, sort_order })),
  documents: [],
  attendance: [],
  notifications: [],
  push_subscriptions: [],
};
const objects = new Map();
const OZO = db.workplaces[0].id;
const KAUNAS = db.workplaces[1].id;

// Istorija: pastarųjų 40 dienų darbo dienos. Šios savaitės dalis įrašų dar laukia patvirtinimo.
const att = (user_id, workplace_id, kind, created_at, extra = {}) => db.attendance.push({
  id: randomUUID(), user_id, workplace_id, kind, created_at, source: 'qr', edited_at: null,
  approval_status: 'approved', rejection_reason: null, ...extra,
});
const todayKey = dayKey(Date.now());
const thisMonday = addDays(todayKey, 1 - isoDow(todayKey));
for (let d = 1; d <= 40; d++) {
  const k = addDays(todayKey, -d);
  if (isoDow(k) > 5) continue;
  const wp = d % 5 === 0 ? KAUNAS : OZO;
  const inM = 45 + (d * 7) % 20, outM = (d * 11) % 50;
  const fresh = k >= thisMonday;
  att(JONAS, wp, 'check_in', vilnius(d, 7, inM));
  if (d !== 9) att(JONAS, wp, 'check_out', vilnius(d, 16, outM), { source: d === 4 ? 'admin' : 'qr', edited_at: d === 4 ? vilnius(3, 9, 0) : null, approval_status: fresh && d === 1 ? 'pending' : 'approved' });
  TEAM.forEach((t, i) => {
    if ((d + i) % 11 === 0) return; // laisva diena
    const w = (i + d) % 3 === 0 ? KAUNAS : OZO;
    const pend = fresh && d <= 1 + (i % 2);
    att(t.id, w, 'check_in', vilnius(d, 7, (i * 9 + d * 5) % 50), { approval_status: pend ? 'pending' : 'approved' });
    att(t.id, w, 'check_out', vilnius(d, 16 + (i % 3), (i * 13 + d * 7) % 59), { approval_status: pend ? 'pending' : 'approved' });
  });
}
// Šiandien: dalis komandos jau darbe, atvykimai laukia vadovo patvirtinimo
TEAM.slice(0, 5).forEach((t, i) => att(t.id, i % 2 ? KAUNAS : OZO, 'check_in', iso(Date.now() - (50 + i * 11) * 60000), { approval_status: 'pending' }));
att(ADMIN, OZO, 'check_in', vilnius(0, 7, 31));
db.documents.push(
  { id: randomUUID(), user_id: JONAS, doc_type_id: 1, file_path: `${JONAS}/id.pdf`, file_name: 'asmens-kortele.pdf', mime_type: 'application/pdf', size_bytes: 482113, status: 'approved', rejection_reason: null, created_at: vilnius(50, 10, 0) },
  { id: randomUUID(), user_id: JONAS, doc_type_id: 3, file_path: `${JONAS}/sveikata.jpg`, file_name: 'sveikatos-pazyma.jpg', mime_type: 'image/jpeg', size_bytes: 1204331, status: 'rejected', rejection_reason: 'Neryški nuotrauka', created_at: vilnius(5, 12, 0) },
  { id: randomUUID(), user_id: ONA, doc_type_id: 1, file_path: `${ONA}/pasas.pdf`, file_name: 'pasas.pdf', mime_type: 'application/pdf', size_bytes: 302113, status: 'pending', rejection_reason: null, created_at: vilnius(0, 8, 10) },
);
objects.set(`${JONAS}/id.pdf`, { type: 'application/pdf', body: Buffer.from('%PDF-1.4\n% mock\n') });
objects.set(`${ONA}/pasas.pdf`, { type: 'application/pdf', body: Buffer.from('%PDF-1.4\n% mock\n') });
const notify = (user_id, kind, title, body, url) => db.notifications.push({ id: randomUUID(), user_id, kind, title, body, url, read_at: null, created_at: iso(now()) });
notify(JONAS, 'document_rejected', 'Dokumentas atmestas', 'Sveikatos pažyma: Neryški nuotrauka. Įkelkite naują dokumentą.', '/dokumentai');
notify(ADMIN, 'account_new', 'Nauja paskyra laukia patvirtinimo', 'Ona Kazlauskienė', '/admin/darbuotojai');

// ---------- Sesijos ----------
const access = new Map();
const refresh = new Map();
function issue(user) {
  const a = `at-${randomUUID()}`, r = `rt-${randomUUID()}`;
  access.set(a, user.id); refresh.set(r, user.id);
  return { access_token: a, refresh_token: r, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: user.id, email: user.email } };
}
export const stats = { rpcCalls: [], requests: 0 };

// ---------- PostgREST mini ----------
const EMBED = {
  attendance: { profiles: ['user_id', 'profiles'], workplaces: ['workplace_id', 'workplaces'] },
  documents: { profiles: ['user_id', 'profiles'], document_types: ['doc_type_id', 'document_types'] },
};
function parseSelect(sel) {
  const embeds = [];
  const re = /(\w+)\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(sel || ''))) embeds.push({ name: m[1], cols: m[2].split(',').map((s) => s.trim()) });
  const plain = (sel || '*').replace(re, '').split(',').map((s) => s.trim()).filter(Boolean);
  return { plain, embeds };
}
function matchFilter(row, col, expr) {
  const [op, ...rest] = expr.split('.');
  const v = rest.join('.');
  const x = row[col];
  switch (op) {
    case 'eq': return String(x) === v;
    case 'neq': return String(x) !== v;
    case 'gte': return x >= v;
    case 'gt': return x > v;
    case 'lte': return x <= v;
    case 'lt': return x < v;
    case 'is': return v === 'null' ? x == null : String(x) === v;
    case 'in': return v.replace(/^\(|\)$/g, '').split(',').includes(String(x));
    default: return true;
  }
}
function visible(table, uid) {
  const me = db.profiles.find((p) => p.id === uid);
  const admin = me?.role === 'admin' && me?.status === 'approved';
  let rows = table === 'workplace_names' ? db.workplaces.map(({ id, name }) => ({ id, name })) : db[table];
  if (!rows) return null;
  if (admin) return rows;
  const manager = me?.role === 'manager' && me?.status === 'approved';
  if (manager && ['profiles', 'attendance', 'workplaces'].includes(table)) return rows;
  if (table === 'workplaces') return [];
  if (table === 'profiles') return rows.filter((r) => r.id === uid);
  if (['attendance', 'documents', 'notifications', 'push_subscriptions'].includes(table)) return rows.filter((r) => r.user_id === uid);
  return rows;
}
function query(table, params, uid) {
  let rows = visible(table, uid);
  if (!rows) return null;
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    rows = rows.filter((r) => matchFilter(r, k, v));
  }
  const order = params.get('order');
  if (order) {
    const keys = order.split(',').map((o) => o.split('.'));
    rows = [...rows].sort((a, b) => {
      for (const [c, dir] of keys) {
        if (a[c] === b[c]) continue;
        const r = a[c] > b[c] ? 1 : -1;
        return dir === 'desc' ? -r : r;
      }
      return 0;
    });
  }
  if (params.get('limit')) rows = rows.slice(0, Number(params.get('limit')));
  return rows;
}
function project(table, rows, sel) {
  const { plain, embeds } = parseSelect(sel);
  return rows.map((r) => {
    const out = plain.includes('*') ? { ...r } : Object.fromEntries(plain.map((c) => [c, r[c]]));
    for (const e of embeds) {
      const [fk, t] = EMBED[table]?.[e.name] || [];
      const target = t && db[t].find((x) => x.id === r[fk]);
      out[e.name] = target ? Object.fromEntries(e.cols.map((c) => [c, target[c]])) : null;
    }
    return out;
  });
}

// ---------- RPC ----------
const RPC = {
  register_attendance(uid, a) {
    const me = db.profiles.find((p) => p.id === uid);
    if (me?.status !== 'approved') return { ok: false, error: 'not_approved' };
    let code = String(a.p_code || '').trim().replace(/^.*\/q\//, '').replace(/[?#].*$/, '');
    const wp = db.workplaces.find((w) => w.active && (w.qr_token === code || w.short_code === code.toUpperCase().replace('-', '')));
    if (!wp) return { ok: false, error: 'invalid_code' };
    if (wp.radius_m) {
      if (a.p_lat == null) return { ok: false, error: 'location_required', workplace: wp.name };
      const dist = Math.hypot((a.p_lat - wp.latitude) * 111000, (a.p_lng - wp.longitude) * 64000);
      if (dist > wp.radius_m) return { ok: false, error: 'outside_area', workplace: wp.name, distance_m: Math.round(dist) };
    }
    const mine = db.attendance.filter((x) => x.user_id === uid && x.approval_status !== 'rejected').sort((x, y) => (x.created_at < y.created_at ? 1 : -1));
    const last = mine[0] && Date.now() - new Date(mine[0].created_at) < 16 * 3600e3 ? mine[0] : null;
    if (last && last.workplace_id === wp.id && Date.now() - new Date(last.created_at) < 120000) {
      return { ok: true, duplicate: true, id: last.id, kind: last.kind, created_at: last.created_at, workplace: wp.name, approval_status: last.approval_status };
    }
    const kind = last && last.kind === 'check_in' ? 'check_out' : 'check_in';
    const rec = { id: randomUUID(), user_id: uid, workplace_id: wp.id, kind, created_at: iso(now()), source: wp.qr_token === code ? 'qr' : 'code', edited_at: null, approval_status: 'pending', rejection_reason: null };
    db.attendance.push(rec);
    return { ok: true, duplicate: false, id: rec.id, kind, created_at: rec.created_at, workplace: wp.name, approval_status: 'pending',
      worked_minutes: kind === 'check_out' ? Math.floor((Date.now() - new Date(last.created_at)) / 60000) : null };
  },
  admin_dashboard() {
    const today = new Date(); today.setUTCHours(-2, 0, 0, 0);
    const todays = db.attendance.filter((a) => new Date(a.created_at) >= today);
    const lastBy = new Map();
    todays.sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).forEach((a) => lastBy.set(a.user_id, a.kind));
    return {
      pending_accounts: db.profiles.filter((p) => p.status === 'pending').length,
      pending_documents: db.documents.filter((d) => d.status === 'pending').length,
      employees: db.profiles.filter((p) => p.status === 'approved' && p.role !== 'admin').length,
      pending_attendance: db.attendance.filter((a) => a.approval_status === 'pending').length,
      checkins_today: new Set(todays.filter((a) => a.kind === 'check_in').map((a) => a.user_id)).size,
      on_site: [...lastBy.values()].filter((k) => k === 'check_in').length,
    };
  },
  work_shifts(uid, a) {
    const rows = (visible('attendance', uid) || [])
      .filter((x) => x.approval_status !== 'rejected' && (!a.p_user || x.user_id === a.p_user))
      .sort((x, y) => (x.user_id === y.user_id ? (x.created_at < y.created_at ? -1 : 1) : (x.user_id < y.user_id ? -1 : 1)));
    const out = [];
    rows.forEach((e, i) => {
      if (e.kind !== 'check_in') return;
      const wd = dayKey(e.created_at);
      if (wd < a.p_from || wd > a.p_to) return;
      const n = rows[i + 1] && rows[i + 1].user_id === e.user_id ? rows[i + 1] : null;
      const closed = n && n.kind === 'check_out' && new Date(n.created_at) - new Date(e.created_at) <= 24 * 3600e3;
      const age = Date.now() - new Date(e.created_at);
      out.push({
        user_id: e.user_id, work_date: wd, check_in_id: e.id, check_in_at: e.created_at, check_in_status: e.approval_status,
        check_out_id: closed ? n.id : null, check_out_at: closed ? n.created_at : null, check_out_status: closed ? n.approval_status : null,
        workplace_id: e.workplace_id, minutes: closed ? Math.floor((new Date(n.created_at) - new Date(e.created_at)) / 60000) : null,
        status: !closed ? (age < 16 * 3600e3 ? 'open' : 'unclosed') : e.approval_status === 'approved' && n.approval_status === 'approved' ? 'approved' : 'pending',
      });
    });
    return out;
  },
  week_timesheet(uid, a) {
    const start = a.p_week_start;
    const list = RPC.work_shifts(uid, { p_from: start, p_to: addDays(start, 6) });
    const per = new Map();
    for (const s of list) {
      const key = `${s.user_id}|${s.work_date}`;
      if (!per.has(key)) per.set(key, { user_id: s.user_id, d: s.work_date, approved: 0, pending: 0, open: false, unclosed: false, ins: [], outs: [] });
      const x = per.get(key);
      if (s.status === 'approved') x.approved += s.minutes;
      if (s.status === 'pending') x.pending += s.minutes;
      if (s.status === 'open') x.open = true;
      if (s.status === 'unclosed') x.unclosed = true;
      x.ins.push(s.check_in_at); if (s.check_out_at) x.outs.push(s.check_out_at);
    }
    const hm = (t) => new Intl.DateTimeFormat('lt-LT', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(t));
    const emps = db.profiles.filter((p) => p.status === 'approved' && (p.role !== 'admin' || [...per.values()].some((x) => x.user_id === p.id)))
      .sort((x, y) => (x.full_name || x.email).localeCompare(y.full_name || y.email, 'lt'))
      .map((p) => {
        const days = {};
        let approved = 0, pending = 0;
        for (const x of per.values()) {
          if (x.user_id !== p.id) continue;
          days[x.d] = { approved: x.approved, pending: x.pending, open: x.open, unclosed: x.unclosed, first_in: hm(x.ins.sort()[0]), last_out: x.outs.length ? hm(x.outs.sort().at(-1)) : null };
          approved += x.approved; pending += x.pending;
        }
        return { user_id: p.id, full_name: p.full_name, email: p.email, job_title: p.job_title, role: p.role, days, approved, pending };
      });
    return {
      week_start: start,
      pending_records: db.attendance.filter((x) => x.approval_status === 'pending' && dayKey(x.created_at) >= start && dayKey(x.created_at) <= addDays(start, 6)).length,
      employees: emps,
    };
  },
  approve_attendance(uid, a) {
    const me = db.profiles.find((p) => p.id === uid);
    let n = 0;
    db.attendance.forEach((x) => {
      if (a.p_ids.includes(x.id) && x.approval_status === 'pending' && (x.user_id !== uid || me.role === 'admin')) {
        x.approval_status = 'approved'; x.approved_by = uid; x.approved_at = iso(now()); n++;
      }
    });
    return n;
  },
  reject_attendance(uid, a) {
    const x = db.attendance.find((r) => r.id === a.p_id);
    x.approval_status = 'rejected'; x.rejection_reason = a.p_reason;
    notify(x.user_id, 'attendance_rejected', 'Lankomumo įrašas atmestas', a.p_reason, '/istorija');
    return null;
  },
  save_push_subscription(uid, a) {
    db.push_subscriptions = db.push_subscriptions.filter((s) => s.endpoint !== a.p_endpoint);
    db.push_subscriptions.push({ id: randomUUID(), user_id: uid, endpoint: a.p_endpoint, p256dh: a.p_p256dh, auth: a.p_auth });
    return null;
  },
  rotate_workplace_qr(uid, a) {
    const w = db.workplaces.find((x) => x.id === a.p_id);
    w.qr_token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    w.short_code = 'NEWC0DE2'.replace('0', 'Q');
    return w;
  },
};

// ---------- HTTP ----------
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type, prefer, x-upsert, cache-control, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'content-range',
};
const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { ...CORS, 'Content-Type': type });
  res.end(body === undefined ? '' : type === 'application/json' ? JSON.stringify(body) : body);
};
const readBody = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });

createServer(async (req, res) => {
  stats.requests++;
  if (req.method === 'OPTIONS') return send(res, 204);
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;
  const raw = await readBody(req);
  const json = () => { try { return JSON.parse(raw.toString() || 'null'); } catch { return null; } };
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const uid = access.get(token);

  if (p === '/__stats') return send(res, 200, { ...stats, attendance: db.attendance.length, subs: db.push_subscriptions.length });
  if (p === '/__reset_rpc') { stats.rpcCalls = []; return send(res, 200, {}); }

  // Auth
  if (p === '/auth/v1/token') {
    const b = json();
    if (url.searchParams.get('grant_type') === 'password') {
      const u = db.users.find((x) => x.email === b.email && x.password === b.password);
      return u ? send(res, 200, issue(u)) : send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
    }
    const id = refresh.get(b.refresh_token);
    if (!id) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' });
    refresh.delete(b.refresh_token);
    return send(res, 200, issue(db.users.find((u) => u.id === id)));
  }
  if (p === '/auth/v1/signup') {
    const b = json();
    if (db.users.some((u) => u.email === b.email)) return send(res, 422, { msg: 'User already registered' });
    const u = { id: randomUUID(), email: b.email, password: b.password };
    db.users.push(u);
    db.profiles.push({ id: u.id, email: u.email, full_name: b.data?.full_name || '', phone: b.data?.phone || null, role: 'employee', status: 'pending', created_at: iso(now()) });
    return send(res, 200, issue(u));
  }
  if (p === '/auth/v1/recover') return send(res, 200, {});
  if (p === '/auth/v1/logout') { access.delete(token); return send(res, 204); }
  if (p === '/auth/v1/user') {
    if (!uid) return send(res, 401, { msg: 'invalid JWT' });
    const u = db.users.find((x) => x.id === uid);
    if (req.method === 'PUT') { const b = json(); if (b.password) u.password = b.password; }
    return send(res, 200, { id: u.id, email: u.email });
  }

  // Storage
  if (p.startsWith('/storage/v1/object/sign/documents/')) {
    const path = decodeURIComponent(p.replace('/storage/v1/object/sign/documents/', ''));
    if (req.method === 'POST') {
      if (!uid) return send(res, 401, { message: 'Unauthorized' });
      return send(res, 200, { signedURL: `/object/sign/documents/${path}?token=signed-${randomUUID()}` });
    }
    const o = objects.get(path);
    return o ? send(res, 200, o.body, o.type) : send(res, 404, { message: 'Not found' });
  }
  if (p.startsWith('/storage/v1/object/documents/') && req.method === 'POST') {
    if (!uid) return send(res, 401, { message: 'Unauthorized' });
    const path = decodeURIComponent(p.replace('/storage/v1/object/documents/', ''));
    if (!path.startsWith(`${uid}/`)) return send(res, 403, { message: 'new row violates row-level security policy' });
    objects.set(path, { type: req.headers['content-type'], body: raw });
    return send(res, 200, { Key: `documents/${path}` });
  }
  if (p === '/storage/v1/object/documents' && req.method === 'DELETE') {
    (json()?.prefixes || []).forEach((k) => objects.delete(k));
    return send(res, 200, []);
  }

  // REST
  if (p.startsWith('/rest/v1/')) {
    if (!uid) return send(res, 401, { message: 'JWT expired', code: 'PGRST301' });
    const name = p.slice('/rest/v1/'.length);
    if (name.startsWith('rpc/')) {
      const fn = name.slice(4);
      stats.rpcCalls.push(fn);
      if (!RPC[fn]) return send(res, 404, { message: 'function not found' });
      return send(res, 200, RPC[fn](uid, json() || {}));
    }
    const params = url.searchParams;
    if (req.method === 'GET') {
      const rows = query(name, params, uid);
      return rows ? send(res, 200, project(name, rows, params.get('select'))) : send(res, 404, { message: 'relation not found' });
    }
    if (req.method === 'POST') {
      const b = json();
      const list = Array.isArray(b) ? b : [b];
      const made = list.map((r) => ({ id: randomUUID(), created_at: iso(now()), status: name === 'documents' ? 'pending' : undefined, active: name === 'workplaces' ? true : undefined,
        ...(name === 'attendance' ? { approval_status: r.source === 'admin' ? 'approved' : 'pending', rejection_reason: null, edited_at: null } : {}), ...r }));
      if (name === 'workplaces') made.forEach((w) => { w.qr_token = randomUUID().replace(/-/g, '').repeat(2); w.short_code = 'ABCD2345'; });
      db[name].push(...made);
      return send(res, 201, made);
    }
    if (req.method === 'PATCH') {
      const rows = query(name, params, uid) || [];
      const b = json();
      rows.forEach((r) => {
        const before = r.status;
        Object.assign(r, b);
        if (name === 'profiles' && b.status === 'approved' && before !== 'approved') notify(r.id, 'account_approved', 'Paskyra patvirtinta', 'Jūsų paskyra patvirtinta.', '/');
        if (name === 'documents' && b.status && b.status !== before) notify(r.user_id, `document_${b.status}`, b.status === 'approved' ? 'Dokumentas patvirtintas' : 'Dokumentas atmestas', b.rejection_reason || '', '/dokumentai');
        if (name === 'attendance') r.edited_at = iso(now());
      });
      return send(res, 200, rows);
    }
    if (req.method === 'DELETE') {
      const rows = new Set(query(name, params, uid) || []);
      db[name] = db[name].filter((r) => !rows.has(r));
      return send(res, 204);
    }
  }
  send(res, 404, { message: 'not found' });
}).listen(PORT, () => console.log(`mock supabase :${PORT}`));
