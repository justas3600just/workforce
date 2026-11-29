import { db, userId } from '../api.js';
import { html, render, icon, time, dayLabel, monthLabel, localDayKey, vilniusMidnight, hhmm, duration } from '../ui.js';
import { workplaceNames, pairEvents } from '../store.js';

export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { from: vilniusMidnight(`${ym}-01`), to: vilniusMidnight(`${next}-01`), next };
}
export function prevMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** Poros sugrupuojamos pagal atvykimo dieną; naktinės pamainos lieka vienoje dienoje. */
export function groupByDay(events) {
  const today = localDayKey(new Date());
  const { pairs } = pairEvents(events);
  const days = new Map();
  for (const p of pairs) {
    const anchor = p.in || p.out;
    const key = localDayKey(anchor.created_at);
    if (p.live && key !== today) { p.live = false; p.unclosed = true; p.minutes = 0; }
    if (!days.has(key)) days.set(key, { key, pairs: [], minutes: 0, anchor: anchor.created_at });
    const d = days.get(key);
    d.pairs.push(p);
    d.minutes += p.minutes;
  }
  return [...days.values()].sort((a, b) => (a.key < b.key ? 1 : -1));
}

export async function history({ main, query }) {
  const current = localDayKey(new Date()).slice(0, 7);
  let ym = /^\d{4}-\d{2}$/.test(query.get('men') || '') ? query.get('men') : current;

  async function load() {
    render(main, html`<div class="empty"><div class="spinner dark"></div></div>`);
    const { from, to } = monthRange(ym);
    const [events, names] = await Promise.all([
      db.select('attendance', `select=id,kind,created_at,workplace_id,source,edited_at&user_id=eq.${userId()}&created_at=gte.${encodeURIComponent(from)}&created_at=lt.${encodeURIComponent(to)}&order=created_at.asc`),
      workplaceNames(),
    ]);
    const days = groupByDay(events);
    const total = days.reduce((s, d) => s + d.minutes, 0);
    const worked = days.filter((d) => d.minutes > 0).length;

    render(main, html`
      <div class="month-switch">
        <button class="icon-btn" type="button" data-prev aria-label="Ankstesnis mėnuo">${icon('left')}</button>
        <span class="label">${monthLabel(`${ym}-15T12:00:00Z`)}</span>
        <button class="icon-btn" type="button" data-next aria-label="Kitas mėnuo" ${ym >= current ? 'disabled' : ''}>${icon('chev')}</button>
      </div>
      <div class="month-total">
        <div><b class="num">${hhmm(total)}</b><span>Išdirbta valandų</span></div>
        <div><b class="num">${worked}</b><span>Darbo dienų</span></div>
      </div>
      ${days.length ? days.map((d) => html`
        <section class="day">
          <div class="day-head"><span class="d">${dayLabel(d.anchor)}</span><span class="t">${d.pairs.length > 1 && d.minutes ? duration(d.minutes) : ''}</span></div>
          <div class="list">
            ${d.pairs.map((p) => html`
              <div class="pair">
                <span class="times num">${p.in ? time(p.in.created_at) : '—'} – ${p.out ? time(p.out.created_at) : p.live ? html`<span class="open">dabar</span>` : '?'}</span>
                <span></span>
                <span class="dur">${p.live ? html`<span class="chip ok">Darbe</span>` : p.unclosed || !p.in ? html`<span class="chip wait">Nebaigta</span>` : duration(p.minutes)}</span>
                <span class="wp">${names[(p.in || p.out).workplace_id] || ''}${(p.in?.edited_at || p.out?.edited_at) ? ' (pakoreguota)' : ''}</span>
              </div>`)}
          </div>
        </section>`) : html`
        <div class="empty">${icon('history')}<strong>Įrašų nėra</strong>Šį mėnesį darbo laikas neregistruotas.</div>`}
      ${days.some((d) => d.pairs.some((p) => p.unclosed)) ? html`
        <div class="notice warn">${icon('info')}<div class="notice-body"><strong>Yra nebaigtų pamainų</strong>
        <p>Pamiršote registruoti išvykimą? Paprašykite administratoriaus pataisyti įrašą.</p></div></div>` : ''}`);

    main.querySelector('[data-prev]').addEventListener('click', () => { ym = prevMonth(ym); sync(); });
    main.querySelector('[data-next]').addEventListener('click', () => { ym = monthRange(ym).next; sync(); });
  }
  function sync() {
    history_replace(ym === current ? '/istorija' : `/istorija?men=${ym}`);
    load();
  }
  await load();
}

function history_replace(url) { window.history.replaceState(null, '', url); }
