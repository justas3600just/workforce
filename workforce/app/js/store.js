// Atmintyje laikoma būsena (niekada nerašoma į diską / talpyklą).
import { db, userId, getSession } from './api.js';
import { vilniusMidnight, localDayKey } from './ui.js';

export const store = {
  profile: null,
  unread: 0,
  docTypes: null,
  workplaceNames: null,
  reset() {
    this.profile = null; this.unread = 0; this.docTypes = null; this.workplaceNames = null;
  },
};

export async function refreshUnread() {
  if (!getSession()) return 0;
  const rows = await db.select('notifications', `select=id&read_at=is.null&user_id=eq.${userId()}&limit=99`);
  store.unread = rows.length;
  return store.unread;
}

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

/** Šiandienos (Vilniaus laiku) lankomumo įvykiai */
export async function todayEvents(uid = userId()) {
  const from = vilniusMidnight(localDayKey(new Date()));
  return db.select('attendance', `select=id,kind,created_at,workplace_id&user_id=eq.${uid}&created_at=gte.${encodeURIComponent(from)}&order=created_at.asc`);
}

/** Sujungia atvykimus/išvykimus į poras. Grąžina { pairs, minutes, openSince } */
export function pairEvents(events, now = Date.now()) {
  const pairs = [];
  let open = null;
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
