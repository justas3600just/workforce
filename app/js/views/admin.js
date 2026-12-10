import { db } from '../api.js';
import {
  html, render, icon, raw, sheet, toast, confirmSheet, friendlyError, time, date, dateTime, dayLabel, initials,
  localDayKey, vilniusMidnight, vilniusLocalToISO, duration, monthLabel, esc, hhmm,
} from '../ui.js';
import { docTypes, docSummary, workplaceNames } from '../store.js';
import { openPrivateFile } from './documents.js';
import { monthRange, groupByDay } from './history.js';
import { qrToSVG } from '../qr-encode.js';

const ACCOUNT = { pending: ['Laukia', 'wait'], approved: ['Aktyvi', 'ok'], rejected: ['Atmesta', 'bad'], disabled: ['Išjungta', 'missing'] };
const DOC = { pending: ['Laukia', 'wait'], approved: ['Patvirtinta', 'ok'], rejected: ['Atmesta', 'bad'], missing: ['Trūksta', 'missing'] };
const SOURCE = { qr: 'QR', code: 'Kodas', admin: 'Vadovas' };
const APPROVAL = { pending: ['Laukia', 'wait'], approved: ['Patvirtinta', 'ok'], rejected: ['Atmesta', 'bad'] };
const ROLES = [['employee', 'Darbuotojas'], ['manager', 'Projekto vadovas'], ['admin', 'Administratorius']];
const ROLE_LABEL = Object.fromEntries(ROLES);
const approvalChip = (st) => (APPROVAL[st] ? html`<span class="chip tiny ${APPROVAL[st][1]}">${APPROVAL[st][0]}</span>` : '');
const fmtCode = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
const loading = (el) => render(el, html`<div class="empty"><div class="spinner dark"></div></div>`);
const today = () => localDayKey(new Date());

function segmented(items, value) {
  return html`<div class="segmented" role="group">${items.map(([v, l]) => html`<button type="button" data-seg="${v}" aria-pressed="${v === value}">${l}</button>`)}</div>`;
}
function bindSeg(root, fn) { root.querySelectorAll('[data-seg]').forEach((b) => b.addEventListener('click', () => fn(b.dataset.seg))); }
async function act(fn, ok) {
  try { await fn(); if (ok) toast(ok); return true; } catch (e) { toast(friendlyError(e), { tone: 'bad' }); return false; }
}

// =====================================================================
// Apžvalga
// =====================================================================
export async function dashboard({ main }) {
  const [d, recent] = await Promise.all([
    db.rpc('admin_dashboard'),
    db.select('attendance', `select=id,kind,created_at,approval_status,profiles(full_name),workplaces(name)&created_at=gte.${encodeURIComponent(vilniusMidnight(today()))}&order=created_at.desc&limit=20`),
  ]);
  render(main, html`
    <div class="stats">
      <a class="stat lead" href="/admin/lankomumas" data-link><b class="num">${d.on_site}</b><span>Šiuo metu darbe<br>Iš ${d.employees} aktyvių darbuotojų</span></a>
      <a class="stat ${d.pending_attendance ? 'attn' : ''}" href="/admin/tvirtinti" data-link><b class="num">${d.pending_attendance ?? 0}</b><span>Atvykimai / išvykimai laukia patvirtinimo</span></a>
      <a class="stat" href="/admin/lankomumas" data-link><b class="num">${d.checkins_today}</b><span>Atvyko šiandien</span></a>
      <a class="stat" href="/admin/darbuotojai" data-link><b class="num">${d.employees}</b><span>Aktyvūs darbuotojai</span></a>
      <a class="stat ${d.pending_accounts ? 'attn' : ''}" href="/admin/darbuotojai" data-link><b class="num">${d.pending_accounts}</b><span>Paskyros laukia patvirtinimo</span></a>
      <a class="stat ${d.pending_documents ? 'attn' : ''}" href="/admin/dokumentai" data-link><b class="num">${d.pending_documents}</b><span>Dokumentai peržiūrai</span></a>
    </div>
    <div class="quick-links">
      <a class="quick" href="/admin/savaite" data-link>${icon('calendar')}<span>Savaitės žiniaraštis</span></a>
      <a class="quick" href="/admin/lankomumas" data-link>${icon('history')}<span>Dienos lankomumas</span></a>
      <a class="quick" href="/admin/objektai" data-link>${icon('qr')}<span>Objektai ir QR</span></a>
    </div>
    <h2 class="section-title">Šiandienos registracijos</h2>
    ${recent.length ? html`<div class="list">${recent.map((r) => html`
      <div class="row">
        <span class="lead ${r.kind === 'check_in' ? 'in' : 'out'}">${icon(r.kind === 'check_in' ? 'check' : 'logout')}</span>
        <div class="grow"><div class="primary-text">${r.profiles?.full_name || '—'}</div>
          <div class="secondary-text">${r.kind === 'check_in' ? 'Atvyko' : 'Išvyko'}: ${r.workplaces?.name || ''}</div></div>
        <div class="trail"><div class="time">${time(r.created_at)}</div>${approvalChip(r.approval_status)}</div>
      </div>`)}</div>` : html`<div class="empty">${icon('history')}<strong>Šiandien registracijų dar nėra</strong></div>`}`);
}

// =====================================================================
// Darbuotojai
// =====================================================================
export async function people({ main, query, profile: me }) {
  let tab = query.get('b') || 'pending';
  let search = '';
  let rows = [];

  async function load() {
    loading(main);
    const filter = tab === 'pending' ? 'status=eq.pending' : tab === 'approved' ? 'status=eq.approved' : 'status=in.(rejected,disabled)';
    rows = await db.select('profiles', `select=*&${filter}&order=${tab === 'pending' ? 'created_at.asc' : 'full_name.asc'}`);
    draw();
  }
  function draw() {
    const q = search.toLowerCase();
    const list = rows.filter((r) => !q || `${r.full_name} ${r.email} ${r.phone || ''}`.toLowerCase().includes(q));
    render(main, html`
      ${segmented([['pending', 'Laukia'], ['approved', 'Aktyvūs'], ['other', 'Kiti']], tab)}
      <div class="field search"><label class="visually-hidden" for="psearch">Paieška</label>
        <input class="input" id="psearch" type="search" placeholder="Ieškoti pagal vardą ar el. paštą" value="${search}" autocomplete="off"></div>
      ${list.length ? html`<div class="list">${list.map((r) => html`
        <button class="row" type="button" data-id="${r.id}">
          <span class="lead">${initials(r.full_name || r.email)}</span>
          <div class="grow"><div class="primary-text">${r.full_name || '(be vardo)'}${r.role !== 'employee' ? html` <span class="role-tag ${r.role}">${r.role === 'admin' ? 'Admin' : 'Vadovas'}</span>` : ''}</div>
            <div class="secondary-text">${r.email}${tab === 'pending' ? `, ${date(r.created_at)}` : ''}</div></div>
          ${tab === 'other' ? html`<span class="chip ${ACCOUNT[r.status][1]}">${ACCOUNT[r.status][0]}</span>` : icon('chev', 'chev')}
        </button>
        ${tab === 'pending' ? html`<div class="row-actions">
          <button class="btn small go" type="button" data-approve="${r.id}">${icon('check')}Patvirtinti</button>
          <button class="btn small secondary" type="button" data-reject="${r.id}">Atmesti</button></div>` : ''}`)}
      </div>` : html`<div class="empty">${icon('team')}<strong>${tab === 'pending' ? 'Naujų registracijų nėra' : 'Darbuotojų nerasta'}</strong>
        ${tab === 'pending' ? 'Kai darbuotojas užsiregistruos, jo paskyra atsiras čia.' : ''}</div>`}`);
    bindSeg(main, (v) => { tab = v; history.replaceState(null, '', `/admin/darbuotojai?b=${v}`); load(); });
    const s = main.querySelector('#psearch');
    s.addEventListener('input', () => { search = s.value; const pos = s.selectionStart; draw(); const n = main.querySelector('#psearch'); n.focus(); n.setSelectionRange(pos, pos); });
    main.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => detail(rows.find((r) => r.id === b.dataset.id))));
    main.querySelectorAll('[data-approve]').forEach((b) => b.addEventListener('click', async () => {
      if (await act(() => db.update('profiles', `id=eq.${b.dataset.approve}`, { status: 'approved' }), 'Paskyra patvirtinta. Darbuotojui išsiųstas pranešimas.')) load();
    }));
    main.querySelectorAll('[data-reject]').forEach((b) => b.addEventListener('click', async () => {
      const r = rows.find((x) => x.id === b.dataset.reject);
      if (!(await confirmSheet({ title: 'Atmesti registraciją?', body: `${r.full_name} (${r.email}) negalės prisijungti.`, confirm: 'Atmesti', tone: 'danger' }))) return;
      if (await act(() => db.update('profiles', `id=eq.${r.id}`, { status: 'rejected' }), 'Registracija atmesta.')) load();
    }));
  }

  async function detail(p) {
    const [types, docs] = await Promise.all([docTypes(), db.select('documents', `select=*&user_id=eq.${p.id}&order=created_at.desc`)]);
    const sum = docSummary(types, docs);
    const self = p.id === me.id;
    sheet(html`
      <h2>${p.full_name || p.email}</h2>
      <dl class="kv">
        <dt>El. paštas</dt><dd><a href="mailto:${p.email}">${p.email}</a></dd>
        <dt>Telefonas</dt><dd>${p.phone ? html`<a href="tel:${p.phone}">${p.phone}</a>` : '—'}</dd>
        <dt>Užsiregistravo</dt><dd>${date(p.created_at)}</dd>
        <dt>Būsena</dt><dd><span class="chip ${ACCOUNT[p.status][1]}">${ACCOUNT[p.status][0]}</span></dd>
        <dt>Rolė</dt><dd>${ROLE_LABEL[p.role] || p.role}</dd>
      </dl>
      ${p.status === 'approved' && !self ? html`
      <div class="field sheet-block"><span class="label">Rolė programėlėje</span>
        <div class="segmented role-seg" role="group">${ROLES.map(([v, l]) => html`<button type="button" data-role="${v}" aria-pressed="${p.role === v}">${l}</button>`)}</div>
        <p class="subtle small">Projekto vadovas tvirtina atvykimus ir išvykimus, mato savaitės žiniaraštį. Administratorius valdo viską.</p></div>` : ''}
      <form class="stack sheet-block" data-job>
        <div class="field"><label for="job">Pareigos</label>
          <div class="btn-row"><input class="input" id="job" name="job" value="${p.job_title || ''}" maxlength="80" placeholder="pvz. Montuotojas">
          <button class="btn secondary small" type="submit">Išsaugoti</button></div></div>
      </form>
      <h3 class="section-title">Dokumentai</h3>
      <div class="list">${sum.map((s) => html`
        <div class="row"><div class="grow"><div class="primary-text">${s.type.name}${s.type.required ? ' *' : ''}</div></div>
          ${s.latest ? html`<button class="icon-btn" type="button" data-view="${s.latest.file_path}" aria-label="Peržiūrėti">${icon('eye')}</button>` : ''}
          <span class="chip ${DOC[s.state][1]}">${DOC[s.state][0]}</span></div>`)}</div>
      <div class="stack sheet-foot">
        ${p.status !== 'approved' ? html`<button class="btn go block" type="button" data-status="approved">${icon('check')}Patvirtinti paskyrą</button>` : ''}
        ${p.status === 'approved' && !self ? html`<button class="btn secondary block" type="button" data-status="disabled">Išjungti paskyrą</button>` : ''}
        ${p.status === 'pending' ? html`<button class="btn secondary block" type="button" data-status="rejected">Atmesti registraciją</button>` : ''}
        <button class="btn ghost block" type="button" data-close>Uždaryti</button>
      </div>`, {
      label: p.full_name,
      onMount(box, close) {
        box.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => openPrivateFile(b.dataset.view)));
        box.querySelector('[data-job]').addEventListener('submit', async (e) => {
          e.preventDefault();
          if (await act(() => db.update('profiles', `id=eq.${p.id}`, { job_title: e.target.job.value.trim() || null }), 'Pareigos išsaugotos.')) { close(); load(); }
        });
        box.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', async () => {
          close();
          if (await act(() => db.update('profiles', `id=eq.${p.id}`, { status: b.dataset.status }), 'Būsena pakeista.')) load();
        }));
        box.querySelectorAll('[data-role]').forEach((b) => b.addEventListener('click', async () => {
          const role = b.dataset.role;
          if (role === p.role) return;
          close();
          const body = role === 'admin' ? 'Administratorius mato ir keičia visus duomenis, dokumentus ir objektus.'
            : role === 'manager' ? 'Projekto vadovas tvirtins darbuotojų atvykimus ir išvykimus bei matys savaitės žiniaraštį.'
              : 'Asmuo turės tik darbuotojo teises.';
          if (!(await confirmSheet({ title: `Skirti rolę „${ROLE_LABEL[role]}“?`, body: `${p.full_name || p.email}. ${body}`, confirm: 'Patvirtinti' }))) return;
          if (await act(() => db.update('profiles', `id=eq.${p.id}`, { role }), `Rolė pakeista: ${ROLE_LABEL[role]}.`)) load();
        }));
      },
    });
  }
  await load();
}

// =====================================================================
// Dokumentų peržiūra
// =====================================================================
const REASONS = ['Neryški nuotrauka', 'Matosi ne visas dokumentas', 'Ne tas dokumento tipas', 'Pasibaigęs galiojimas'];

export async function reviewDocs({ main, query }) {
  let tab = query.get('b') || 'pending';
  async function load() {
    loading(main);
    const rows = await db.select('documents', `select=*,profiles(full_name,email),document_types(name)&status=eq.${tab}&order=created_at.${tab === 'pending' ? 'asc' : 'desc'}&limit=200`);
    render(main, html`
      ${segmented([['pending', 'Laukia'], ['approved', 'Patvirtinti'], ['rejected', 'Atmesti']], tab)}
      ${rows.length ? html`<div class="list">${rows.map((d) => html`
        <div class="row">
          <span class="lead">${icon('docs')}</span>
          <div class="grow"><div class="primary-text">${d.profiles?.full_name || d.profiles?.email}</div>
            <div class="secondary-text">${d.document_types?.name}, ${dateTime(d.created_at)}</div>
            ${d.rejection_reason ? html`<div class="secondary-text">Priežastis: ${d.rejection_reason}</div>` : ''}</div>
        </div>
        <div class="row-actions">
          <button class="btn small secondary" type="button" data-view="${d.file_path}">${icon('eye')}Atidaryti</button>
          ${tab !== 'approved' ? html`<button class="btn small go" type="button" data-ok="${d.id}">${icon('check')}Patvirtinti</button>` : ''}
          ${tab !== 'rejected' ? html`<button class="btn small secondary" type="button" data-no="${d.id}">Atmesti</button>` : ''}
        </div>`)}</div>` : html`<div class="empty">${icon('docs')}<strong>${tab === 'pending' ? 'Visi dokumentai peržiūrėti' : 'Dokumentų nėra'}</strong></div>`}`);
    bindSeg(main, (v) => { tab = v; history.replaceState(null, '', `/admin/dokumentai?b=${v}`); load(); });
    main.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => openPrivateFile(b.dataset.view)));
    main.querySelectorAll('[data-ok]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      if (await act(() => db.update('documents', `id=eq.${b.dataset.ok}`, { status: 'approved', rejection_reason: null }), 'Dokumentas patvirtintas.')) load();
      else b.disabled = false;
    }));
    main.querySelectorAll('[data-no]').forEach((b) => b.addEventListener('click', () => rejectSheet(b.dataset.no, load)));
  }
  await load();
}

function rejectSheet(id, after) {
  sheet(html`<h2>Atmesti dokumentą</h2>
    <form class="stack" novalidate>
      <div class="field"><span class="label">Priežastis (matys darbuotojas)</span>
        <div class="reason-chips">${REASONS.map((r) => html`<button class="chip" type="button" data-reason="${r}">${r}</button>`)}</div>
        <textarea class="input" name="reason" maxlength="300" required placeholder="Paaiškinkite, ką reikia pataisyti"></textarea></div>
      <div class="form-error" hidden></div>
      <button class="btn danger block" type="submit">Atmesti</button>
      <button class="btn ghost block" type="button" data-close>Atšaukti</button>
    </form>`, {
    label: 'Atmesti dokumentą',
    onMount(box, close) {
      const ta = box.querySelector('textarea');
      box.querySelectorAll('[data-reason]').forEach((c) => c.addEventListener('click', () => { ta.value = c.dataset.reason; }));
      box.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const reason = ta.value.trim();
        if (reason.length < 3) { const er = box.querySelector('.form-error'); er.textContent = 'Nurodykite priežastį.'; er.hidden = false; return; }
        close();
        if (await act(() => db.update('documents', `id=eq.${id}`, { status: 'rejected', rejection_reason: reason }), 'Dokumentas atmestas. Darbuotojui išsiųstas pranešimas.')) after();
      });
    },
  });
}

// =====================================================================
// Lankomumas
// =====================================================================
export async function attendance({ main, query, isAdmin }) {
  let day = /^\d{4}-\d{2}-\d{2}$/.test(query.get('d') || '') ? query.get('d') : today();
  const shift = (k, n) => { const t = new Date(`${k}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  let rows = [];

  async function load() {
    loading(main);
    const [data, names] = await Promise.all([
      db.select('attendance', `select=*,profiles(full_name)&created_at=gte.${encodeURIComponent(vilniusMidnight(day))}&created_at=lt.${encodeURIComponent(vilniusMidnight(shift(day, 1)))}&order=created_at.desc`),
      workplaceNames(),
    ]);
    rows = data.map((r) => ({ ...r, workplaces: { name: names[r.workplace_id] || '' } }));
    const peopleIn = new Set(rows.filter((r) => r.kind === 'check_in' && r.approval_status !== 'rejected').map((r) => r.user_id));
    render(main, html`
      <div class="month-switch">
        <button class="icon-btn" type="button" data-shift="-1" aria-label="Ankstesnė diena">${icon('left')}</button>
        <label class="label day-pick">${dayLabel(`${day}T12:00:00Z`)}<input class="visually-hidden" type="date" value="${day}" max="${today()}" data-date></label>
        <button class="icon-btn" type="button" data-shift="1" aria-label="Kita diena" ${day >= today() ? 'disabled' : ''}>${icon('chev')}</button>
      </div>
      <div class="btn-row toolbar">
        <button class="btn secondary small" type="button" data-add>${icon('plus')}Pridėti įrašą</button>
        <button class="btn secondary small" type="button" data-csv>${icon('download')}Mėnesio CSV</button>
      </div>
      <p class="subtle small section-title">${rows.length} įrašai, ${peopleIn.size} darbuotojai</p>
      ${rows.length ? html`<div class="list">${rows.map((r) => html`
        <button class="row" type="button" data-id="${r.id}">
          <span class="lead ${r.kind === 'check_in' ? 'in' : 'out'}">${icon(r.kind === 'check_in' ? 'check' : 'logout')}</span>
          <div class="grow"><div class="primary-text">${r.profiles?.full_name || '—'}</div>
            <div class="secondary-text">${r.kind === 'check_in' ? 'Atvyko' : 'Išvyko'}: ${r.workplaces?.name || ''}. ${SOURCE[r.source] || r.source}${r.edited_at ? ', pakoreguota' : ''}</div>
            ${r.rejection_reason ? html`<div class="secondary-text wrap">Atmesta: ${r.rejection_reason}</div>` : ''}</div>
          <div class="trail"><div class="time">${time(r.created_at)}</div>${approvalChip(r.approval_status)}</div>
        </button>`)}</div>` : html`<div class="empty">${icon('history')}<strong>Šią dieną registracijų nėra</strong></div>`}`);
    main.querySelectorAll('[data-shift]').forEach((b) => b.addEventListener('click', () => go(shift(day, Number(b.dataset.shift)))));
    main.querySelector('[data-date]').addEventListener('change', (e) => e.target.value && go(e.target.value));
    main.querySelector('.day-pick').addEventListener('click', (e) => { const i = e.currentTarget.querySelector('input'); try { i.showPicker(); } catch { i.focus(); } });
    main.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => edit(rows.find((r) => r.id === b.dataset.id))));
    main.querySelector('[data-add]').addEventListener('click', addSheet);
    main.querySelector('[data-csv]').addEventListener('click', exportCsv);
  }
  const go = (d) => { day = d; history.replaceState(null, '', d === today() ? '/admin/lankomumas' : `/admin/lankomumas?d=${d}`); load(); };

  function edit(r) {
    sheet(html`<h2>${r.profiles?.full_name}</h2>
      <form class="stack" novalidate>
        <div class="segmented"><button type="button" data-kind="check_in" aria-pressed="${r.kind === 'check_in'}">Atvykimas</button>
          <button type="button" data-kind="check_out" aria-pressed="${r.kind === 'check_out'}">Išvykimas</button></div>
        <div class="btn-row">
          <div class="field"><label for="ed">Data</label><input class="input" id="ed" type="date" name="d" value="${localDayKey(r.created_at)}" max="${today()}"></div>
          <div class="field"><label for="et">Laikas</label><input class="input num" id="et" type="time" name="t" value="${time(r.created_at)}"></div>
        </div>
        <p class="subtle small">${r.workplaces?.name}. Šaltinis: ${SOURCE[r.source]}. Būsena: ${APPROVAL[r.approval_status]?.[0] || '—'}. Išsaugojus įrašas bus patvirtintas, darbuotojas gaus pranešimą.</p>
        <button class="btn primary block" type="submit">Išsaugoti pakeitimą</button>
        ${isAdmin ? html`<button class="btn secondary block" type="button" data-del>${icon('trash')}Pašalinti įrašą</button>` : ''}
        <button class="btn ghost block" type="button" data-close>Atšaukti</button>
      </form>`, {
      label: 'Redaguoti įrašą',
      onMount(box, close) {
        let kind = r.kind;
        box.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
          kind = b.dataset.kind;
          box.querySelectorAll('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        }));
        box.querySelector('form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const iso = vilniusLocalToISO(e.target.d.value, e.target.t.value);
          if (new Date(iso) > new Date()) { toast('Laikas negali būti ateityje.', { tone: 'bad' }); return; }
          close();
          const patch = { kind, created_at: iso };
          if (r.approval_status !== 'approved') patch.approval_status = 'approved';
          if (await act(() => db.update('attendance', `id=eq.${r.id}`, patch), 'Įrašas pakoreguotas ir patvirtintas.')) load();
        });
        box.querySelector('[data-del]')?.addEventListener('click', async () => {
          close();
          if (!(await confirmSheet({ title: 'Pašalinti įrašą?', body: `${r.profiles?.full_name}, ${dateTime(r.created_at)}`, confirm: 'Pašalinti', tone: 'danger' }))) return;
          if (await act(() => db.remove('attendance', `id=eq.${r.id}`), 'Įrašas pašalintas.')) load();
        });
      },
    });
  }

  async function addSheet() {
    const [ppl, wps] = await Promise.all([
      db.select('profiles', 'select=id,full_name,email&status=eq.approved&order=full_name.asc'),
      db.select('workplace_names', 'select=id,name&order=name.asc'),
    ]);
    sheet(html`<h2>Naujas įrašas</h2>
      <form class="stack" novalidate>
        <div class="field"><label for="ap">Darbuotojas</label><select class="input" id="ap" name="u" required>
          <option value="">Pasirinkite…</option>${ppl.map((p) => html`<option value="${p.id}">${p.full_name || p.email}</option>`)}</select></div>
        <div class="field"><label for="aw">Objektas</label><select class="input" id="aw" name="w" required>
          ${wps.map((w) => html`<option value="${w.id}">${w.name}</option>`)}</select></div>
        <div class="field"><label for="ak">Tipas</label><select class="input" id="ak" name="k">
          <option value="check_out">Išvykimas (pamirštas)</option><option value="check_in">Atvykimas</option></select></div>
        <div class="btn-row">
          <div class="field"><label for="ad">Data</label><input class="input" id="ad" type="date" name="d" value="${day}" max="${today()}"></div>
          <div class="field"><label for="at">Laikas</label><input class="input num" id="at" type="time" name="t" value="17:00"></div>
        </div>
        <div class="form-error" hidden></div>
        <button class="btn primary block" type="submit">Pridėti</button>
        <button class="btn ghost block" type="button" data-close>Atšaukti</button>
      </form>`, {
      label: 'Naujas įrašas',
      onMount(box, close) {
        box.querySelector('form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          const err = box.querySelector('.form-error');
          if (!f.u.value || !f.w.value) { err.textContent = 'Pasirinkite darbuotoją ir objektą.'; err.hidden = false; return; }
          const iso = vilniusLocalToISO(f.d.value, f.t.value);
          if (new Date(iso) > new Date()) { err.textContent = 'Laikas negali būti ateityje.'; err.hidden = false; return; }
          close();
          if (await act(() => db.insert('attendance', { user_id: f.u.value, workplace_id: f.w.value, kind: f.k.value, created_at: iso, source: 'admin' }), 'Įrašas pridėtas.')) go(f.d.value);
        });
      },
    });
  }

  async function exportCsv() {
    const ym = day.slice(0, 7);
    const { from, to } = monthRange(ym);
    const [raw0, names] = await Promise.all([
      db.select('attendance', `select=user_id,kind,created_at,workplace_id,source,approval_status,profiles(full_name,email)&approval_status=neq.rejected&created_at=gte.${encodeURIComponent(from)}&created_at=lt.${encodeURIComponent(to)}&order=created_at.asc&limit=20000`),
      workplaceNames(),
    ]);
    const data = raw0.map((r) => ({ ...r, workplaces: { name: names[r.workplace_id] || '' } }));
    const byUser = new Map();
    data.forEach((r) => { if (!byUser.has(r.user_id)) byUser.set(r.user_id, []); byUser.get(r.user_id).push(r); });
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Darbuotojas', 'El. paštas', 'Data', 'Atvyko', 'Išvyko', 'Objektas', 'Trukmė (val:min)', 'Valandos', 'Būsena'].map(q).join(';')];
    for (const evs of byUser.values()) {
      for (const d of groupByDay(evs).reverse()) {
        for (const p of d.pairs) {
          const any = p.in || p.out;
          lines.push([any.profiles?.full_name, any.profiles?.email, d.key, p.in ? time(p.in.created_at) : '', p.out ? time(p.out.created_at) : '',
            any.workplaces?.name, p.out && p.in ? hhmm(p.minutes) : '', p.out && p.in ? (p.minutes / 60).toFixed(2).replace('.', ',') : '',
            [p.in, p.out].some((x) => x && x.approval_status === 'pending') ? 'Laukia' : 'Patvirtinta'].map(q).join(';'));
        }
      }
    }
    const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `lankomumas-${ym}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`Eksportuota: ${monthLabel(`${ym}-15T12:00:00Z`)}.`);
  }

  await load();
  void duration;
}

// =====================================================================
// Objektai ir QR kodai
// =====================================================================
const qrUrl = (token) => `${location.origin}/q/${token}`;

export async function workplaces({ main, isAdmin }) {
  let rows = [];
  let showing = null;
  async function load() {
    loading(main);
    rows = await db.select('workplaces', `select=*${isAdmin ? '' : '&active=eq.true'}&order=active.desc,name.asc`);
    render(main, html`
      ${isAdmin ? html`<button class="btn primary block" type="button" data-new>${icon('plus')}Naujas objektas</button>` : html`
        <div class="notice">${icon('info')}<div class="notice-body"><strong>Darbuotojų registracija</strong>
          <p>Pasirinkite objektą ir spauskite „Rodyti darbuotojams“: QR kodas atsidarys per visą ekraną, o darbuotojai jį nusiskenuos savo telefonais.</p></div></div>`}
      ${rows.length ? html`<div class="list list-gap">${rows.map((w) => html`
        <button class="row" type="button" data-id="${w.id}">
          <span class="lead">${icon('qr')}</span>
          <div class="grow"><div class="primary-text">${w.name}</div>
            <div class="secondary-text">${w.address || 'Adresas nenurodytas'}${w.radius_m ? `, zona ${w.radius_m} m` : ''}</div></div>
          ${w.active ? icon('chev', 'chev') : html`<span class="chip missing">Neaktyvus</span>`}
        </button>`)}</div>` : html`<div class="empty">${icon('pin')}<strong>Objektų dar nėra</strong>${isAdmin ? 'Sukurkite darbo vietą ir atspausdinkite jos QR kodą.' : 'Administratorius dar nesukūrė darbo vietų.'}</div>`}`);
    main.querySelector('[data-new]')?.addEventListener('click', () => form());
    main.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => detail(rows.find((r) => r.id === b.dataset.id))));
  }

  function detail(w) {
    sheet(html`<h2>${w.name}</h2>
      <div class="qr-box">
        ${raw(qrToSVG(qrUrl(w.qr_token), { dark: '#18212E' }))}
        <div class="code num">${fmtCode(w.short_code)}</div>
        <p class="subtle small">Kodas rankiniam įvedimui</p>
      </div>
      ${!w.active ? html`<div class="notice warn">${icon('info')}<div class="notice-body"><strong>Objektas neaktyvus</strong><p>Šio QR kodo nuskaityti negalima.</p></div></div>` : ''}
      <div class="stack sheet-foot">
        ${w.active ? html`<button class="btn primary block" type="button" data-show>${icon('qr')}Rodyti darbuotojams (visas ekranas)</button>` : ''}
        <button class="btn ${w.active ? 'secondary' : 'primary'} block" type="button" data-print>${icon('print')}Spausdinti plakatą</button>
        <button class="btn secondary block" type="button" data-svg>${icon('download')}Atsisiųsti QR (SVG)</button>
        ${isAdmin ? html`
        <button class="btn secondary block" type="button" data-edit>${icon('edit')}Redaguoti</button>
        <button class="btn secondary block" type="button" data-rotate>${icon('refresh')}Pakeisti QR kodą</button>
        <button class="btn ghost block" type="button" data-active>${w.active ? 'Deaktyvuoti objektą' : 'Aktyvuoti objektą'}</button>` : ''}
        <button class="btn ghost block" type="button" data-close>Uždaryti</button>
      </div>`, {
      label: w.name,
      onMount(box, close) {
        box.querySelector('[data-show]')?.addEventListener('click', () => { close(); show(w); });
        box.querySelector('[data-print]').addEventListener('click', () => printPoster(w));
        box.querySelector('[data-svg]').addEventListener('click', () => {
          const blob = new Blob([qrToSVG(qrUrl(w.qr_token))], { type: 'image/svg+xml' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `qr-${w.name.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.svg`;
          document.body.appendChild(a); a.click(); a.remove();
        });
        if (!isAdmin) return;
        box.querySelector('[data-edit]').addEventListener('click', () => { close(); form(w); });
        box.querySelector('[data-rotate]').addEventListener('click', async () => {
          close();
          if (!(await confirmSheet({ title: 'Pakeisti QR kodą?', body: 'Senas QR kodas ir rankinis kodas iškart nustos veikti. Reikės atspausdinti ir pakabinti naują plakatą.', confirm: 'Pakeisti', tone: 'danger' }))) return;
          try {
            const nw = await db.rpc('rotate_workplace_qr', { p_id: w.id });
            toast('QR kodas pakeistas. Atspausdinkite naują plakatą.');
            await load();
            detail(nw);
          } catch (e) { toast(friendlyError(e), { tone: 'bad' }); }
        });
        box.querySelector('[data-active]').addEventListener('click', async () => {
          close();
          if (await act(() => db.update('workplaces', `id=eq.${w.id}`, { active: !w.active }), w.active ? 'Objektas deaktyvuotas.' : 'Objektas aktyvuotas.')) load();
        });
      },
    });
  }

  function form(w = null) {
    sheet(html`<h2>${w ? 'Redaguoti objektą' : 'Naujas objektas'}</h2>
      <form class="stack" novalidate>
        <div class="field"><label for="wn">Pavadinimas</label><input class="input" id="wn" name="name" value="${w?.name || ''}" maxlength="120" required placeholder="pvz. Statybvietė, Ozo g. 25"></div>
        <div class="field"><label for="wa">Adresas</label><input class="input" id="wa" name="address" value="${w?.address || ''}" maxlength="200"></div>
        <div class="switch-row"><label class="toggle"><input type="checkbox" name="geo" ${w?.radius_m ? 'checked' : ''}><span></span></label>
          <div><b>Tikrinti vietą</b><div class="subtle small">Registruotis galima tik būnant objekte (GPS)</div></div></div>
        <div class="stack" data-geo ${w?.radius_m ? '' : 'hidden'}>
          <div class="btn-row">
            <div class="field"><label for="wlat">Platuma</label><input class="input num" id="wlat" name="lat" inputmode="decimal" value="${w?.latitude ?? ''}"></div>
            <div class="field"><label for="wlng">Ilguma</label><input class="input num" id="wlng" name="lng" inputmode="decimal" value="${w?.longitude ?? ''}"></div>
          </div>
          <button class="btn secondary block" type="button" data-here>${icon('pin')}Naudoti mano dabartinę vietą</button>
          <div class="field"><label for="wr">Zonos spindulys, m</label><input class="input num" id="wr" name="radius" type="number" min="20" max="5000" value="${w?.radius_m || 150}"></div>
        </div>
        <div class="form-error" hidden></div>
        <button class="btn primary block" type="submit">${w ? 'Išsaugoti' : 'Sukurti objektą'}</button>
        <button class="btn ghost block" type="button" data-close>Atšaukti</button>
      </form>`, {
      label: 'Objektas',
      onMount(box, close) {
        const f = box.querySelector('form');
        const err = box.querySelector('.form-error');
        const fail = (m) => { err.textContent = m; err.hidden = false; };
        f.geo.addEventListener('change', () => { box.querySelector('[data-geo]').hidden = !f.geo.checked; });
        box.querySelector('[data-here]').addEventListener('click', () => {
          navigator.geolocation?.getCurrentPosition(
            (p) => { f.lat.value = p.coords.latitude.toFixed(6); f.lng.value = p.coords.longitude.toFixed(6); },
            () => fail('Nepavyko nustatyti vietos. Leiskite vietos nustatymą.'),
            { enableHighAccuracy: true, timeout: 15000 },
          );
        });
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          const name = f.name.value.trim();
          if (!name) return fail('Įveskite pavadinimą.');
          const row = { name, address: f.address.value.trim() || null, latitude: null, longitude: null, radius_m: null };
          if (f.geo.checked) {
            const lat = Number(String(f.lat.value).replace(',', '.'));
            const lng = Number(String(f.lng.value).replace(',', '.'));
            const r = Number(f.radius.value);
            if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !f.lat.value || !f.lng.value) return fail('Nurodykite teisingas koordinates.');
            if (!(r >= 20 && r <= 5000)) return fail('Spindulys turi būti nuo 20 iki 5000 m.');
            Object.assign(row, { latitude: lat, longitude: lng, radius_m: Math.round(r) });
          }
          try {
            if (w) await db.update('workplaces', `id=eq.${w.id}`, row);
            else await db.insert('workplaces', row);
            close();
            toast(w ? 'Objektas išsaugotas.' : 'Objektas sukurtas. Atspausdinkite jo QR kodą.');
            load();
          } catch (x) { fail(friendlyError(x)); }
        });
      },
    });
  }

  /** QR kodas per visą ekraną: vadovas laiko telefoną / planšetę, darbuotojai skenuoja. */
  async function show(w) {
    hide();
    const el = document.createElement('div');
    el.className = 'qr-show';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', `${w.name} QR kodas`);
    el.innerHTML = `
      <div class="qs-top"><b>${esc(w.name)}</b><span class="qs-clock num"></span></div>
      <div class="qs-qr">${qrToSVG(qrUrl(w.qr_token), { dark: '#000' })}</div>
      <div class="qs-code num">${esc(fmtCode(w.short_code))}</div>
      <p class="qs-help">Atidarykite WORKFORCE → <b>QR registracija</b> ir nukreipkite kamerą į šį kodą.<br>Ir atvykstant, ir išvykstant.</p>
      <button class="btn secondary qs-close" type="button">Uždaryti</button>`;
    document.body.appendChild(el);
    const clock = el.querySelector('.qs-clock');
    const tick = () => { clock.textContent = time(new Date()); };
    tick();
    const timer = setInterval(tick, 10000);
    let lock = null;
    const getLock = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch { lock = null; } };
    const onVis = () => { if (document.visibilityState === 'visible' && showing) getLock(); };
    const onKey = (e) => { if (e.key === 'Escape') hide(); };
    await getLock();
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('keydown', onKey);
    el.querySelector('.qs-close').addEventListener('click', hide);
    el.querySelector('.qs-close').focus();
    showing = () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('keydown', onKey);
      lock?.release?.().catch(() => {});
      el.remove();
    };
  }
  function hide() { if (showing) { const f = showing; showing = null; f(); } }

  function printPoster(w) {
    const area = document.createElement('div');
    area.className = 'print-area print-only';
    area.innerHTML = `<div class="poster">
      <h1>WORKFORCE</h1>
      <div class="wp">${esc(w.name)}</div>
      ${qrToSVG(qrUrl(w.qr_token))}
      <div class="code">${esc(fmtCode(w.short_code))}</div>
      <ol>
        <li>Atidarykite WORKFORCE programėlę ir pasirinkite „QR registracija“.</li>
        <li>Nukreipkite kamerą į šį QR kodą.</li>
        <li>Neveikia kamera? Įveskite kodą ${esc(fmtCode(w.short_code))} ranka.</li>
      </ol></div>`;
    document.getElementById('app').appendChild(area);
    const done = () => { area.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 50);
    setTimeout(done, 60000);
  }

  await load();
  return hide;
}
