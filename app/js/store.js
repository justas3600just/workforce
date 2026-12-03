// Atmintyje laikoma būsena (niekada nerašoma į diską / talpyklą).
import { db, userId, getSession } from './api.js';
import { vilniusMidnight, localDayKey } from './ui.js';

export const store = {
  profile: null,
  unread: 0,
  pendingApprovals: 0,
  docTypes: null,
  workplaceNames: null,
  reset() {
    this.profile = null; this.unread = 0; this.pendingApprovals = 0; this.docTypes = null; this.workplaceNames = null;
  },
};

export async function refreshUnread() {
  if (!getSession()) return 0;
  const rows = await db.select('notifications', `select=id&read_at=is.null&user_id=eq.${userId()}&limit=99`);
  store.unread = rows.length;
  return store.unread;
}

/** Vadovui: kiek lankomumo įrašų laukia patvirtinimo (be savų, jei ne adminas) */
export async function refreshPendingApprovals() {
  const p = store.profile;
  if (!getSession() || !p || !['admin', 'manager'].includes(p.role) || p.status !== 'approved') { store.pendingApprovals = 0; return 0; }
  const own = p.role === 'admin' ? '' : `&user_id=neq.${p.id}`;
  const rows = await db.select('attendance', `select=id&approval_status=eq.pending${own}&limit=999`);
  store.pendingApprovals = rows.length;
  return store.pendingApprovals;
}

/** Pamainos (serverio skaičiavimas, Vilniaus darbo dienomis) */
export const shifts = (from, to, uid = null) => db.rpc('work_shifts', { p_from: from, p_to: to, p_user: uid });

export async function docTypes() {
  if (!store.docTypes) store.docTypes = await db.select('document_types', 'select=*&order=sort_order.asc,id.asc');
  return store.docTypes;
}

export async function workplaceNames(force = false) {
  if (!store.workplaceNames || force) {
    const rows = await db.select('workplace_names', 'select=id,name');
    store.workplaceNames = Object.fromEntries(rows.map((r) => [r.id, r.name]));
  }
  return store.workplaceNames;
}

/**
 * Šiandienos (Vilniaus laiku) lankomumo įvykiai. Jei pamaina prasidėjo vakar vakare ir dar
 * neuždaryta (pvz., 22:00–02:00), jos atvykimas taip pat įtraukiamas – kaip ir serveryje.
 */
export async function todayEvents(uid = userId()) {
  const midnight = new Date(vilniusMidnight(localDayKey(new Date())));
  const since = new Date(Math.min(midnight.getTime(), Date.now() - 16 * 3600e3));
  const rows = await db.select('attendance', `select=id,kind,created_at,workplace_id,approval_status,rejection_reason&user_id=eq.${uid}&created_at=gte.${encodeURIComponent(since.toISOString())}&order=created_at.asc`);
  const firstToday = rows.findIndex((r) => new Date(r.created_at) >= midnight);
  const before = (firstToday === -1 ? rows : rows.slice(0, firstToday)).filter((r) => r.approval_status !== 'rejected');
  const carry = before.length && before[before.length - 1].kind === 'check_in' ? [before[before.length - 1]] : [];
  return [...carry, ...(firstToday === -1 ? [] : rows.slice(firstToday))];
}

/** Sujungia atvykimus/išvykimus į poras. Grąžina { pairs, minutes, openSince } */
export function pairEvents(allEvents, now = Date.now()) {
  const pairs = [];
  let open = null;
  // Atmesti įrašai neskaičiuojami (sutampa su serverio work_shifts)
  const events = allEvents.filter((e) => e.approval_status !== 'rejected');
  for (const e of events) {
    if (e.kind === 'check_in') {
      if (open) pairs.push({ in: open, out: null, minutes: 0, unclosed: true });
      open = e;
    } else if (open) {
      pairs.push({ in: open, out: e, minutes: (new Date(e.created_at) - new Date(open.created_at)) / 60000 });
      open = null;
    } else {
      pairs.push({ in: null, out: e, minutes: 0 });
    }
  }
  let openSince = null;
  if (open) {
    const live = (now - new Date(open.created_at)) / 60000;
    pairs.push({ in: open, out: null, minutes: live, live: true });
    openSince = open.created_at;
  }
  const minutes = pairs.reduce((s, p) => s + p.minutes, 0);
  return { pairs, minutes, openSince };
}

/** Dokumentų būsena pagal tipą: paskutinis įkeltas dokumentas kiekvienam tipui */
export function docSummary(types, docs) {
  return types.map((t) => {
    const mine = docs.filter((d) => d.doc_type_id === t.id);
    const active = mine.find((d) => d.status === 'approved') || mine.find((d) => d.status === 'pending');
    const latest = mine[0] || null;
    const state = active ? active.status : latest ? latest.status : 'missing';
    return { type: t, docs: mine, state, latest: active || latest };
  });
}
