// Savaitės žiniaraštis: visi darbuotojai × Pr–S, tikslios valandos ir minutės, savaitės suvestinė.
import { db } from '../api.js';
import {
  html, render, icon, sheet, toast, friendlyError, time, localDayKey, addDays, mondayOf, weekdayShort,
  weekdayName, monthDay, isoWeek, weekLabel, hm, hhmm, isWeekend, initials,
} from '../ui.js';
import { shifts, workplaceNames } from '../store.js';

const today = () => localDayKey(new Date());
const ROLE = { admin: 'Administratorius', manager: 'Projekto vadovas', employee: 'Darbuotojas' };
const STATUS = { approved: ['Patvirtinta', 'ok'], pending: ['Laukia', 'wait'], open: ['Darbe', 'ok'], unclosed: ['Nebaigta', 'bad'] };

export async function timesheet({ main, query }) {
  const thisMonday = mondayOf(today());
  let monday = /^\d{4}-\d{2}-\d{2}$/.test(query.get('sav') || '') ? mondayOf(query.get('sav')) : thisMonday;
  let data = null;

  async function load() {
    render(main, html`<div class="empty"><div class="spinner dark"></div></div>`);
    try {
      data = await db.rpc('week_timesheet', { p_week_start: monday });
    } catch (e) {
      render(main, html`<div class="notice bad">${icon('alert')}<div class="notice-body"><strong>Nepavyko įkelti</strong><p>${friendlyError(e)}</p></div></div>`);
      return;
    }
    draw();
  }

  function draw() {
    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    const emps = data.employees || [];
    const weekendUsed = days.slice(5).some((d) => emps.some((e) => e.days[d]));
    const shown = weekendUsed ? days : days.slice(0, 5);
    const dayTotal = (d) => emps.reduce((s, e) => s + (e.days[d]?.approved || 0) + (e.days[d]?.pending || 0), 0);
    const approved = emps.reduce((s, e) => s + e.approved, 0);
    const pending = emps.reduce((s, e) => s + e.pending, 0);
    const worked = emps.filter((e) => e.approved + e.pending > 0).length;
    const problems = emps.filter((e) => Object.values(e.days).some((d) => d.unclosed));
    const finished = today() > addDays(monday, 4);
    const current = monday === thisMonday;

    render(main, html`
      <div class="week-bar">
        <div class="month-switch">
          <button class="icon-btn" type="button" data-week="-7" aria-label="Ankstesnė savaitė">${icon('left')}</button>
          <span class="label">${weekLabel(monday)} <span class="subtle">· ${isoWeek(monday)} sav.</span></span>
          <button class="icon-btn" type="button" data-week="7" aria-label="Kita savaitė" ${current ? 'disabled' : ''}>${icon('chev')}</button>
        </div>
        <div class="btn-row week-tools">
          ${!current ? html`<button class="btn secondary small" type="button" data-now>Ši savaitė</button>` : ''}
          <button class="btn secondary small" type="button" data-csv>${icon('download')}CSV</button>
          <button class="btn secondary small" type="button" data-print>${icon('print')}Spausdinti</button>
        </div>
      </div>

      <section class="week-summary" aria-label="Savaitės suvestinė">
        <div class="ws-title">${finished ? 'Savaitės suvestinė' : 'Savaitė iki šiol'}</div>
        <div class="ws-grid">
          <div><b class="num">${hhmm(approved + pending)}</b><span>Iš viso valandų</span></div>
          <div><b class="num">${hhmm(approved)}</b><span>Patvirtinta</span></div>
          <div class="${pending ? 'wait' : ''}"><b class="num">${hhmm(pending)}</b><span>Laukia patvirtinimo</span></div>
          <div><b class="num">${worked}<small>/${emps.length}</small></b><span>Dirbo darbuotojų</span></div>
        </div>
      </section>

      ${data.pending_records ? html`
        <a class="notice warn" href="/admin/tvirtinti" data-link>${icon('clock')}<div class="notice-body">
          <strong>Nepatvirtinta įrašų: ${data.pending_records}</strong>
          <p>Kol įrašai nepatvirtinti, jų valandos žymimos geltonai. Spauskite, kad patvirtintumėte.</p></div></a>` : ''}
      ${problems.length ? html`
        <a class="notice bad" href="/admin/lankomumas" data-link>${icon('alert')}<div class="notice-body">
          <strong>Nebaigtos pamainos: ${problems.map((e) => e.full_name || e.email).join(', ')}</strong>
          <p>Neužregistruotas išvykimas. Spauskite ir pridėkite jį „Dienos lankomumas“ lange.</p></div></a>` : ''}

      ${emps.length ? html`
      <div class="ts-wrap">
        <table class="ts">
          <thead><tr>
            <th class="name" scope="col">Darbuotojas</th>
            ${shown.map((d) => html`<th scope="col" class="${d === today() ? 'today' : ''} ${isWeekend(d) ? 'we' : ''}">${weekdayShort(d)}<small>${d.slice(8).replace(/^0/, '')}</small></th>`)}
            <th class="total" scope="col">Iš viso</th>
          </tr></thead>
          <tbody>${emps.map((e) => html`
            <tr data-user="${e.user_id}" tabindex="0">
              <th class="name" scope="row"><div class="nm"><span class="avatar sm">${initials(e.full_name || e.email)}</span>
                <span><b>${e.full_name || e.email}</b><small>${e.job_title || ROLE[e.role] || ''}</small></span></div></th>
              ${shown.map((d) => cell(e.days[d]))}
              <td class="total num ${e.pending ? 'has-wait' : ''}">${e.approved + e.pending ? hhmm(e.approved + e.pending) : '—'}</td>
            </tr>`)}
          </tbody>
          <tfoot><tr>
            <th class="name" scope="row">Iš viso</th>
            ${shown.map((d) => html`<td class="num">${dayTotal(d) ? hhmm(dayTotal(d)) : ''}</td>`)}
            <td class="total num">${hhmm(approved + pending)}</td>
          </tr></tfoot>
        </table>
      </div>
      <div class="ts-legend subtle small">
        <span><i class="lg ok"></i>Patvirtinta</span><span><i class="lg wait"></i>Laukia patvirtinimo</span>
        <span><i class="lg bad"></i>Nebaigta pamaina</span><span>Valandos rodomos formatu val:min</span>
      </div>` : html`<div class="empty">${icon('team')}<strong>Aktyvių darbuotojų nėra</strong></div>`}`);

    main.querySelectorAll('[data-week]').forEach((b) => b.addEventListener('click', () => go(addDays(monday, Number(b.dataset.week)))));
    main.querySelector('[data-now]')?.addEventListener('click', () => go(thisMonday));
    main.querySelector('[data-csv]').addEventListener('click', () => exportCsv(days));
    main.querySelector('[data-print]').addEventListener('click', () => window.print());
    main.querySelectorAll('tr[data-user]').forEach((tr) => {
      const open = () => detail(emps.find((e) => e.user_id === tr.dataset.user));
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
    });
  }

  function cell(d) {
    if (!d) return html`<td class="num empty-cell"></td>`;
    const total = d.approved + d.pending;
    const cls = d.unclosed ? 'bad' : d.open ? 'open' : d.pending ? 'wait' : 'ok';
    const label = d.open && !total ? 'darbe' : d.unclosed && !total ? '?' : hhmm(total);
    return html`<td class="num c-${cls}" title="${d.first_in || ''}${d.last_out ? `–${d.last_out}` : ''}"><span>${label}</span>${d.first_in ? html`<small>${d.first_in}${d.last_out ? `–${d.last_out}` : ''}</small>` : ''}</td>`;
  }

  const go = (m) => { monday = m; history.replaceState(null, '', m === thisMonday ? '/admin/savaite' : `/admin/savaite?sav=${m}`); load(); };

  async function detail(e) {
    if (!e) return;
    const close = sheet(html`<div class="empty"><div class="spinner dark"></div></div>`, { label: e.full_name });
    try {
      const [list, names] = await Promise.all([shifts(monday, addDays(monday, 6), e.user_id), workplaceNames()]);
      close();
      const byDay = new Map();
      list.forEach((s) => { if (!byDay.has(s.work_date)) byDay.set(s.work_date, []); byDay.get(s.work_date).push(s); });
      const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => !isWeekend(d) || byDay.has(d));
      sheet(html`
        <h2>${e.full_name || e.email}</h2>
        <p class="subtle sheet-text">${weekLabel(monday)} · ${e.job_title || ROLE[e.role]}</p>
        <div class="week-days">${days.map((d) => {
          const s = byDay.get(d) || [];
          const mins = s.reduce((a, x) => a + (x.minutes || 0), 0);
          return html`<div class="wd ${s.length ? '' : 'off'}">
            <div class="wd-head"><b>${weekdayName(d)}</b><span class="subtle">${monthDay(d)}</span><span class="wd-total num">${s.length ? hm(mins) : 'Nedirbo'}</span></div>
            ${s.map((x) => html`<div class="wd-shift"><span class="num">${time(x.check_in_at)} – ${x.check_out_at ? time(x.check_out_at) : '…'}</span>
              <span class="subtle">${names[x.workplace_id] || ''}</span>
              <span class="chip ${STATUS[x.status][1]}">${STATUS[x.status][0]}</span></div>`)}
          </div>`;
        })}</div>
        <dl class="kv sheet-block">
          <dt>Patvirtinta</dt><dd>${hm(e.approved)}</dd>
          <dt>Laukia patvirtinimo</dt><dd>${hm(e.pending)}</dd>
          <dt>Iš viso per savaitę</dt><dd>${hm(e.approved + e.pending)}</dd>
        </dl>
        <div class="stack sheet-foot"><button class="btn ghost block" type="button" data-close>Uždaryti</button></div>`, { label: e.full_name });
    } catch (x) { close(); toast(friendlyError(x), { tone: 'bad' }); }
  }

  async function exportCsv(days) {
    try {
      const [list, names] = await Promise.all([shifts(monday, addDays(monday, 6)), workplaceNames()]);
      const people = new Map((data.employees || []).map((e) => [e.user_id, e]));
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const dec = (m) => (m / 60).toFixed(2).replace('.', ',');
      const lines = [['Savaitė', `${weekLabel(monday)} (${isoWeek(monday)} sav.)`].map(q).join(';'), ''];
      // 1) Suvestinė: darbuotojas × dienos
      lines.push(['Darbuotojas', 'El. paštas', ...days.map((d) => `${weekdayShort(d)} ${d}`), 'Iš viso (val:min)', 'Iš viso (val.)', 'Patvirtinta (val.)', 'Laukia (val.)'].map(q).join(';'));
      for (const e of people.values()) {
        const cells = days.map((d) => { const x = e.days[d]; return x ? hhmm(x.approved + x.pending) : ''; });
        lines.push([e.full_name, e.email, ...cells, hhmm(e.approved + e.pending), dec(e.approved + e.pending), dec(e.approved), dec(e.pending)].map(q).join(';'));
      }
      // 2) Detalės: kiekviena pamaina
      lines.push('', ['Darbuotojas', 'Data', 'Diena', 'Atvyko', 'Išvyko', 'Objektas', 'Trukmė (val:min)', 'Būsena'].map(q).join(';'));
      for (const s of list) {
        const e = people.get(s.user_id);
        lines.push([e?.full_name || e?.email || s.user_id, s.work_date, weekdayName(s.work_date), time(s.check_in_at), s.check_out_at ? time(s.check_out_at) : '',
          names[s.workplace_id] || '', s.minutes != null ? hhmm(s.minutes) : '', STATUS[s.status][0]].map(q).join(';'));
      }
      const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `ziniarastis-${monday}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast('Žiniaraštis atsisiųstas (atsidarys Excel).');
    } catch (x) { toast(friendlyError(x), { tone: 'bad' }); }
  }

  await load();
}
