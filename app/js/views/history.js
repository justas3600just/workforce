// Darbuotojo darbo laikas: savaitė (Pr–Pn, tikslios valandos ir minutės) ir mėnuo.
import { db, userId } from '../api.js';
import {
  html, render, icon, time, monthLabel, localDayKey, vilniusMidnight, addDays, mondayOf, weekdayName,
  monthDay, isoWeek, weekLabel, hm, hhmm, isWeekend, dateTime,
} from '../ui.js';
import { workplaceNames, pairEvents, shifts } from '../store.js';

export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { from: vilniusMidnight(`${ym}-01`), to: vilniusMidnight(`${next}-01`), next };
}
export function prevMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** Poros sugrupuojamos pagal atvykimo dieną; naktinės pamainos lieka vienoje dienoje. Atmesti įrašai neskaičiuojami. */
export function groupByDay(events) {
  const today = localDayKey(new Date());
  const { pairs } = pairEvents(events.filter((e) => e.approval_status !== 'rejected'));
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

const STATUS = { approved: ['Patvirtinta', 'ok'], pending: ['Laukia patvirtinimo', 'wait'], open: ['Darbe', 'ok'], unclosed: ['Nebaigta', 'bad'] };
const lastDayOfMonth = (ym) => addDays(`${monthRange(ym).next}-01`, -1);

export async function history({ main, query }) {
  const today = localDayKey(new Date());
  const thisMonday = mondayOf(today);
  const currentYm = today.slice(0, 7);
  let mode = query.get('men') ? 'month' : 'week';
  let monday = /^\d{4}-\d{2}-\d{2}$/.test(query.get('sav') || '') ? mondayOf(query.get('sav')) : thisMonday;
  let ym = /^\d{4}-\d{2}$/.test(query.get('men') || '') ? query.get('men') : currentYm;
  let timer = null;

  const loading = () => render(main, html`${tabs()}<div class="empty"><div class="spinner dark"></div></div>`);
  const tabs = () => html`<div class="segmented" role="group">
    <button type="button" data-mode="week" aria-pressed="${mode === 'week'}">Savaitė</button>
    <button type="button" data-mode="month" aria-pressed="${mode === 'month'}">Mėnuo</button></div>`;
  const bindTabs = () => main.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.mode === mode) return;
    mode = b.dataset.mode;
    if (mode === 'month') ym = monday.slice(0, 7) > currentYm ? currentYm : addDays(monday, 3).slice(0, 7);
    sync();
  }));

  function sync() {
    const url = mode === 'week'
      ? (monday === thisMonday ? '/istorija' : `/istorija?sav=${monday}`)
      : `/istorija?men=${ym}`;
    window.history.replaceState(null, '', url);
    return mode === 'week' ? loadWeek() : loadMonth();
  }

  // ---------------- Savaitė ----------------
  async function loadWeek() {
    loading();
    const sunday = addDays(monday, 6);
    const [list, names, rejected] = await Promise.all([
      shifts(monday, sunday, userId()),
      workplaceNames(),
      db.select('attendance', `select=id,kind,created_at,rejection_reason&user_id=eq.${userId()}&approval_status=eq.rejected&created_at=gte.${encodeURIComponent(vilniusMidnight(monday))}&created_at=lt.${encodeURIComponent(vilniusMidnight(addDays(monday, 7)))}&order=created_at.asc`),
    ]);
    const byDay = new Map();
    list.forEach((s) => { if (!byDay.has(s.work_date)) byDay.set(s.work_date, []); byDay.get(s.work_date).push(s); });
    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => !isWeekend(d) || byDay.has(d));
    const sum = (f) => list.filter(f).reduce((a, s) => a + (s.minutes || 0), 0);
    const approved = sum((s) => s.status === 'approved');
    const pending = sum((s) => s.status === 'pending');
    const total = approved + pending;
    const workedDays = [...byDay.values()].filter((l) => l.some((s) => s.minutes)).length;
    const friday = addDays(monday, 4);
    const finished = today > friday || (today === friday && !list.some((s) => s.status === 'open'));
    const open = list.find((s) => s.status === 'open');

    const draw = () => {
      const live = open ? (Date.now() - new Date(open.check_in_at)) / 60000 : 0;
      render(main, html`
        ${tabs()}
        <div class="month-switch">
          <button class="icon-btn" type="button" data-prev aria-label="Ankstesnė savaitė">${icon('left')}</button>
          <span class="label">${weekLabel(monday)} <span class="subtle">· ${isoWeek(monday)} sav.</span></span>
          <button class="icon-btn" type="button" data-next aria-label="Kita savaitė" ${monday >= thisMonday ? 'disabled' : ''}>${icon('chev')}</button>
        </div>

        <div class="week-list">
          ${days.map((d) => {
            const s = byDay.get(d) || [];
            const mins = s.reduce((a, x) => a + (x.minutes || 0), 0) + (s.includes(open) ? live : 0);
            const future = d > today;
            const rej = rejected.filter((r) => localDayKey(r.created_at) === d);
            return html`
            <section class="wday ${d === today ? 'is-today' : ''} ${future ? 'future' : ''}">
              <div class="wday-head">
                <div><b>${weekdayName(d)}</b><span class="subtle">${monthDay(d)}${d === today ? ' · šiandien' : ''}</span></div>
                <div class="wday-total num">${s.length ? hm(mins) : future ? '' : html`<span class="subtle">Nedirbta</span>`}</div>
              </div>
              ${s.map((x) => html`
                <div class="wday-shift">
                  <span class="num times">${time(x.check_in_at)} – ${x.check_out_at ? time(x.check_out_at) : x.status === 'open' ? 'dabar' : '?'}</span>
                  <span class="wp">${names[x.workplace_id] || ''}</span>
                  <span class="chip ${STATUS[x.status][1]}">${STATUS[x.status][0]}</span>
                </div>`)}
              ${rej.map((r) => html`<div class="wday-rejected">${icon('x', 'inline-ico')} ${r.kind === 'check_in' ? 'Atvykimas' : 'Išvykimas'} ${time(r.created_at)} atmestas: ${r.rejection_reason || ''}</div>`)}
            </section>`;
          })}
        </div>

        <section class="week-summary ${finished ? 'final' : ''}" aria-label="Savaitės suvestinė">
          <div class="ws-title">${finished ? `Savaitės suvestinė · ${weekLabel(monday)}` : 'Savaitė iki šiol'}</div>
          <div class="ws-big num">${hm(total + live)}</div>
          <div class="ws-grid">
            <div><b class="num">${hhmm(approved)}</b><span>Patvirtinta</span></div>
            <div class="${pending ? 'wait' : ''}"><b class="num">${hhmm(pending)}</b><span>Laukia patvirtinimo</span></div>
            <div><b class="num">${workedDays}</b><span>Darbo dienų</span></div>
            <div><b class="num">${workedDays ? hhmm(total / workedDays) : '—'}</b><span>Vidutiniškai per dieną</span></div>
          </div>
          ${pending ? html`<p class="ws-note">Įrašai, kurių dar nepatvirtino projekto vadovas, pažymėti „Laukia patvirtinimo“.</p>` : ''}
        </section>
        ${list.some((s) => s.status === 'unclosed') ? html`
          <div class="notice warn">${icon('info')}<div class="notice-body"><strong>Yra nebaigtų pamainų</strong>
          <p>Pamiršote registruoti išvykimą? Paprašykite projekto vadovo pataisyti įrašą.</p></div></div>` : ''}`);
      bindTabs();
      main.querySelector('[data-prev]').addEventListener('click', () => { monday = addDays(monday, -7); sync(); });
      main.querySelector('[data-next]').addEventListener('click', () => { monday = addDays(monday, 7); sync(); });
    };
    draw();
    clearInterval(timer);
    if (open) timer = setInterval(() => { if (main.querySelector('.week-list')) draw(); }, 60000);
  }

  // ---------------- Mėnuo ----------------
  async function loadMonth() {
    loading();
    clearInterval(timer);
    const first = `${ym}-01`;
    const last = lastDayOfMonth(ym);
    const list = await shifts(first, last, userId());
    const total = list.reduce((a, s) => a + (s.minutes || 0), 0);
    const pending = list.filter((s) => s.status === 'pending').reduce((a, s) => a + (s.minutes || 0), 0);
    const workedDays = new Set(list.filter((s) => s.minutes).map((s) => s.work_date)).size;
    const weeks = [];
    for (let m = mondayOf(first); m <= last; m = addDays(m, 7)) {
      const inWeek = list.filter((s) => s.work_date >= m && s.work_date <= addDays(m, 6));
      weeks.push({ monday: m, minutes: inWeek.reduce((a, s) => a + (s.minutes || 0), 0), days: new Set(inWeek.filter((s) => s.minutes).map((s) => s.work_date)).size, pending: inWeek.some((s) => s.status === 'pending') });
    }

    render(main, html`
      ${tabs()}
      <div class="month-switch">
        <button class="icon-btn" type="button" data-prev aria-label="Ankstesnis mėnuo">${icon('left')}</button>
        <span class="label">${monthLabel(`${ym}-15T12:00:00Z`)}</span>
        <button class="icon-btn" type="button" data-next aria-label="Kitas mėnuo" ${ym >= currentYm ? 'disabled' : ''}>${icon('chev')}</button>
      </div>
      <div class="month-total">
        <div><b class="num">${hhmm(total)}</b><span>Išdirbta (val:min)</span></div>
        <div><b class="num">${workedDays}</b><span>Darbo dienų</span></div>
      </div>
      ${pending ? html`<p class="subtle small section-title">Iš jų laukia patvirtinimo: ${hm(pending)}</p>` : ''}
      <h2 class="section-title">Savaitės</h2>
      <div class="list">${weeks.reverse().filter((w) => w.monday <= today).map((w) => html`
        <button class="row" type="button" data-week="${w.monday}">
          <span class="lead">${icon('calendar')}</span>
          <div class="grow"><div class="primary-text">${weekLabel(w.monday)}</div>
            <div class="secondary-text">${isoWeek(w.monday)} sav. · ${w.days} d.${w.pending ? ' · yra nepatvirtintų' : ''}</div></div>
          <div class="trail"><div class="time">${w.minutes ? hhmm(w.minutes) : '—'}</div></div>
          ${icon('chev', 'chev')}
        </button>`)}</div>
      ${!list.length ? html`<div class="empty">${icon('history')}<strong>Įrašų nėra</strong>Šį mėnesį darbo laikas neregistruotas.</div>` : ''}`);
    bindTabs();
    main.querySelector('[data-prev]').addEventListener('click', () => { ym = prevMonth(ym); sync(); });
    main.querySelector('[data-next]').addEventListener('click', () => { ym = monthRange(ym).next; sync(); });
    main.querySelectorAll('[data-week]').forEach((b) => b.addEventListener('click', () => { monday = b.dataset.week; mode = 'week'; sync(); }));
  }

  await (mode === 'week' ? loadWeek() : loadMonth());
  void dateTime;
  return () => clearInterval(timer);
}
