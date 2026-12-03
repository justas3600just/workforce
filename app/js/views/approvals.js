// Projekto vadovo darbo eilė: atvykimų ir išvykimų tvirtinimas realiu laiku.
import { db } from '../api.js';
import {
  html, render, icon, sheet, toast, confirmSheet, friendlyError, time, dayLabel, localDayKey,
  vilniusLocalToISO, hm, initials, weekdayName, monthDay,
} from '../ui.js';
import { workplaceNames, refreshPendingApprovals, store } from '../store.js';

const SOURCE = { qr: 'QR kodas', code: 'Rankinis kodas', admin: 'Vadovas' };
const REASONS = ['Nebuvo darbo vietoje', 'Neteisingas laikas', 'Dubliuotas įrašas', 'Ne tas objektas'];
const today = () => localDayKey(new Date());
const notifyBadges = () => window.dispatchEvent(new Event('wf:refresh-approvals'));

export async function approvals({ main, profile }) {
  const isAdmin = profile.role === 'admin';
  let rows = [];
  let names = {};
  let busy = false;
  let timer = null;

  async function load({ quiet = false } = {}) {
    if (!quiet) render(main, html`<div class="empty"><div class="spinner dark"></div></div>`);
    const [pending, wp] = await Promise.all([
      db.select('attendance', 'select=id,user_id,kind,created_at,workplace_id,source,note,profiles(full_name,email,job_title)&approval_status=eq.pending&order=created_at.asc&limit=500'),
      workplaceNames(),
    ]);
    names = wp;
    rows = pending;
    await attachDurations();
    draw();
    refreshPendingApprovals().then(notifyBadges).catch(() => {});
  }

  /** Išvykimui randa ankstesnį (neatmestą) atvykimą ir apskaičiuoja pamainos trukmę. */
  async function attachDurations() {
    const outs = rows.filter((r) => r.kind === 'check_out');
    if (!outs.length) return;
    const users = [...new Set(outs.map((r) => r.user_id))];
    const since = new Date(new Date(outs[0].created_at).getTime() - 24 * 3600e3).toISOString();
    const all = await db.select('attendance',
      `select=id,user_id,kind,created_at,approval_status&user_id=in.(${users.join(',')})&approval_status=neq.rejected&created_at=gte.${encodeURIComponent(since)}&order=created_at.asc&limit=5000`);
    const byUser = new Map();
    all.forEach((e) => { if (!byUser.has(e.user_id)) byUser.set(e.user_id, []); byUser.get(e.user_id).push(e); });
    for (const r of outs) {
      const list = byUser.get(r.user_id) || [];
      const i = list.findIndex((e) => e.id === r.id);
      const prev = i > 0 ? list[i - 1] : null;
      if (prev && prev.kind === 'check_in' && new Date(r.created_at) - new Date(prev.created_at) <= 24 * 3600e3) {
        r.shiftIn = prev;
        r.minutes = (new Date(r.created_at) - new Date(prev.created_at)) / 60000;
      }
    }
  }

  const own = (r) => r.user_id === profile.id && !isAdmin;

  function draw() {
    const actionable = rows.filter((r) => !own(r));
    const groups = new Map();
    rows.forEach((r) => {
      const k = localDayKey(r.created_at);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    });
    const days = [...groups.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));

    render(main, html`
      <div class="approve-head">
        <div>
          <b class="num">${actionable.length}</b>
          <span>${actionable.length === 1 ? 'įrašas laukia' : 'įrašai laukia'} patvirtinimo</span>
        </div>
        <button class="btn go" type="button" data-all ${actionable.length ? '' : 'disabled'}>${icon('approve')}Patvirtinti visus</button>
      </div>
      <p class="subtle small live-note">${icon('refresh', 'inline-ico')} Sąrašas atsinaujina automatiškai</p>

      ${days.length ? days.map(([k, list]) => html`
        <section class="day">
          <div class="day-head"><span class="d">${k === today() ? 'Šiandien' : weekdayName(k)}, ${monthDay(k)}</span>
            <span class="t">${list.length}</span></div>
          <div class="list">${list.slice().reverse().map((r) => item(r))}</div>
        </section>`) : html`
        <div class="empty">${icon('approve')}<strong>Viskas patvirtinta</strong>
          Kai darbuotojas nuskaitys QR kodą, įrašas iškart atsiras čia.</div>`}`);

    main.querySelector('[data-all]')?.addEventListener('click', approveAll);
    main.querySelectorAll('[data-ok]').forEach((b) => b.addEventListener('click', () => approve([b.dataset.ok], b)));
    main.querySelectorAll('[data-no]').forEach((b) => b.addEventListener('click', () => reject(rows.find((r) => r.id === b.dataset.no))));
    main.querySelectorAll('[data-fix]').forEach((b) => b.addEventListener('click', () => fix(rows.find((r) => r.id === b.dataset.fix))));
  }

  function item(r) {
    const isIn = r.kind === 'check_in';
    const who = r.profiles?.full_name || r.profiles?.email || '—';
    const mine = own(r);
    return html`
      <div class="approval ${isIn ? 'in' : 'out'}" data-row="${r.id}">
        <div class="approval-main">
          <span class="avatar sm">${initials(who)}</span>
          <div class="grow">
            <div class="primary-text">${who}</div>
            <div class="secondary-text">${r.profiles?.job_title ? `${r.profiles.job_title} · ` : ''}${names[r.workplace_id] || 'Objektas'} · ${SOURCE[r.source] || r.source}</div>
            ${!isIn && r.minutes ? html`<div class="secondary-text">Pamaina ${time(r.shiftIn.created_at)}–${time(r.created_at)}: <b>${hm(r.minutes)}</b></div>` : ''}
            ${!isIn && !r.minutes ? html`<div class="secondary-text warn-text">Atvykimas nerastas – patikrinkite</div>` : ''}
          </div>
          <div class="approval-time">
            <span class="kind ${isIn ? 'in' : 'out'}">${isIn ? 'Atvyko' : 'Išvyko'}</span>
            <b class="num">${time(r.created_at)}</b>
          </div>
        </div>
        ${mine ? html`<p class="subtle small own-note">Savo įrašų tvirtinti negalite – juos tvirtina administratorius.</p>` : html`
        <div class="row-actions">
          <button class="btn small go" type="button" data-ok="${r.id}">${icon('check')}Patvirtinti</button>
          <button class="btn small secondary" type="button" data-fix="${r.id}">${icon('edit')}Taisyti</button>
          <button class="btn small secondary icon-only" type="button" data-no="${r.id}" aria-label="Atmesti">${icon('x')}</button>
        </div>`}
      </div>`;
  }

  async function approve(ids, btn) {
    if (busy) return;
    busy = true;
    if (btn) btn.disabled = true;
    try {
      const n = await db.rpc('approve_attendance', { p_ids: ids });
      rows = rows.filter((r) => !ids.includes(r.id));
      draw();
      toast(n === 1 ? 'Įrašas patvirtintas.' : `Patvirtinta įrašų: ${n}.`);
      refreshPendingApprovals().then(notifyBadges).catch(() => {});
    } catch (e) {
      toast(friendlyError(e), { tone: 'bad' });
      if (btn) btn.disabled = false;
    } finally { busy = false; }
  }

  async function approveAll() {
    const ids = rows.filter((r) => !own(r)).map((r) => r.id);
    if (!ids.length) return;
    if (ids.length > 3 && !(await confirmSheet({
      title: `Patvirtinti ${ids.length} įrašus?`,
      body: 'Visi laukiantys atvykimai ir išvykimai bus įskaičiuoti į darbo laiką.',
      confirm: 'Patvirtinti visus', tone: 'go',
    }))) return;
    approve(ids);
  }

  function reject(r) {
    if (!r) return;
    const who = r.profiles?.full_name || r.profiles?.email;
    sheet(html`<h2>Atmesti įrašą</h2>
      <p class="subtle sheet-text">${who}: ${r.kind === 'check_in' ? 'atvyko' : 'išvyko'} ${time(r.created_at)}, ${dayLabel(r.created_at)}. Atmestas įrašas neįskaičiuojamas į darbo laiką.</p>
      <form class="stack" novalidate>
        <div class="field"><span class="label">Priežastis (matys darbuotojas)</span>
          <div class="reason-chips">${REASONS.map((x) => html`<button class="chip" type="button" data-reason="${x}">${x}</button>`)}</div>
          <textarea class="input" name="reason" maxlength="300" placeholder="Trumpai paaiškinkite"></textarea></div>
        <div class="form-error" hidden></div>
        <button class="btn danger block" type="submit">Atmesti</button>
        <button class="btn ghost block" type="button" data-close>Atšaukti</button>
      </form>`, {
      label: 'Atmesti įrašą',
      onMount(box, close) {
        const ta = box.querySelector('textarea');
        box.querySelectorAll('[data-reason]').forEach((c) => c.addEventListener('click', () => { ta.value = c.dataset.reason; }));
        box.querySelector('form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const reason = ta.value.trim();
          const err = box.querySelector('.form-error');
          if (reason.length < 3) { err.textContent = 'Nurodykite priežastį.'; err.hidden = false; return; }
          try {
            await db.rpc('reject_attendance', { p_id: r.id, p_reason: reason });
            close();
            rows = rows.filter((x) => x.id !== r.id);
            draw();
            toast('Įrašas atmestas. Darbuotojas gavo pranešimą.');
            refreshPendingApprovals().then(notifyBadges).catch(() => {});
          } catch (x) { err.textContent = friendlyError(x); err.hidden = false; }
        });
      },
    });
  }

  function fix(r) {
    if (!r) return;
    const who = r.profiles?.full_name || r.profiles?.email;
    sheet(html`<h2>Pataisyti ir patvirtinti</h2>
      <p class="subtle sheet-text">${who}. Pataisytas įrašas bus iškart patvirtintas, darbuotojas gaus pranešimą.</p>
      <form class="stack" novalidate>
        <div class="segmented"><button type="button" data-kind="check_in" aria-pressed="${r.kind === 'check_in'}">Atvykimas</button>
          <button type="button" data-kind="check_out" aria-pressed="${r.kind === 'check_out'}">Išvykimas</button></div>
        <div class="btn-row">
          <div class="field"><label for="fd">Data</label><input class="input" id="fd" type="date" name="d" value="${localDayKey(r.created_at)}" max="${today()}"></div>
          <div class="field"><label for="ft">Laikas</label><input class="input num" id="ft" type="time" name="t" value="${time(r.created_at)}"></div>
        </div>
        <div class="form-error" hidden></div>
        <button class="btn primary block" type="submit">${icon('check')}Išsaugoti ir patvirtinti</button>
        <button class="btn ghost block" type="button" data-close>Atšaukti</button>
      </form>`, {
      label: 'Pataisyti įrašą',
      onMount(box, close) {
        let kind = r.kind;
        box.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
          kind = b.dataset.kind;
          box.querySelectorAll('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        }));
        box.querySelector('form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const err = box.querySelector('.form-error');
          const iso = vilniusLocalToISO(e.target.d.value, e.target.t.value);
          if (new Date(iso) > new Date()) { err.textContent = 'Laikas negali būti ateityje.'; err.hidden = false; return; }
          try {
            await db.update('attendance', `id=eq.${r.id}`, { kind, created_at: iso, approval_status: 'approved' });
            close();
            toast('Įrašas pataisytas ir patvirtintas.');
            load({ quiet: true });
          } catch (x) { err.textContent = friendlyError(x); err.hidden = false; }
        });
      },
    });
  }

  await load();
  // Realaus laiko atnaujinimas: kas 20 s ir grįžus į langą
  const tick = () => { if (!document.hidden && !document.querySelector('.sheet-backdrop') && !busy) load({ quiet: true }).catch(() => {}); };
  timer = setInterval(tick, 20000);
  document.addEventListener('visibilitychange', tick);
  void store;
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
}
