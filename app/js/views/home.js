import { db, userId } from '../api.js';
import { html, render, icon, time, dayLabel, duration, hhmm, greeting, firstName, isStandalone, toast, friendlyError, localDayKey, mondayOf, addDays } from '../ui.js';
import { todayEvents, workplaceNames, pairEvents, docTypes, docSummary, shifts } from '../store.js';
import { pushSupport, enablePush } from '../pwa.js';

const PUSH_DISMISS = 'wf.push-dismissed';
const INSTALL_DISMISS = 'wf.install-dismissed';

export async function home({ main, profile, setTitle }) {
  setTitle(`${greeting()}, ${firstName(profile.full_name) || 'kolega'}`);
  const approved = profile.status === 'approved';
  const todayKey = localDayKey(new Date());
  const [events, names, types, docs, week] = await Promise.all([
    approved ? todayEvents() : Promise.resolve([]),
    approved ? workplaceNames() : Promise.resolve({}),
    docTypes(),
    db.select('documents', `select=id,doc_type_id,status,rejection_reason,created_at&user_id=eq.${userId()}&order=created_at.desc`),
    approved ? shifts(mondayOf(todayKey), addDays(todayKey, -1), userId()).catch(() => []) : Promise.resolve([]),
  ]);
  // Ankstesnių šios savaitės dienų suma (šiandiena skaičiuojama gyvai)
  const weekBefore = week.reduce((a, s) => a + (s.minutes || 0), 0);
  const APPROVAL = { pending: ['Laukia patvirtinimo', 'wait'], approved: ['Patvirtinta', 'ok'], rejected: ['Atmesta', 'bad'] };
  let timer = null;

  const draw = () => {
    const { pairs, minutes, openSince } = pairEvents(events);
    const last = events[events.length - 1];
    const summary = docSummary(types, docs);
    const missing = summary.filter((s) => s.type.required && (s.state === 'missing' || s.state === 'rejected'));
    const rejected = summary.filter((s) => s.state === 'rejected');
    const firstIn = pairs.find((p) => p.in)?.in;
    const pushState = pushSupport();
    const showPush = approved && pushState === 'default' && !localStorage.getItem(PUSH_DISMISS);
    const showInstall = !isStandalone() && !localStorage.getItem(INSTALL_DISMISS);

    render(main, html`
      ${!approved ? html`
        <div class="notice warn">${icon('info')}<div class="notice-body">
          <strong>Paskyra laukia patvirtinimo</strong>
          <p>Administratorius peržiūrės jūsų registraciją. Kol laukiate, įkelkite reikalingus dokumentus — tai pagreitins patvirtinimą.</p>
        </div></div>` : html`
        <section class="board" aria-label="Šiandienos būsena">
          <div class="label">${dayLabel(new Date())}</div>
          ${openSince ? html`
            <div class="big num">${time(openSince)}</div>
            <div class="state in">Darbe nuo ${time(openSince)}</div>
            <div class="where">${names[last.workplace_id] || 'Darbo vieta'}</div>` : last ? html`
            <div class="big num">${time(last.created_at)}</div>
            <div class="state">Išvykote ${time(last.created_at)}</div>
            <div class="where">${names[last.workplace_id] || ''}</div>` : html`
            <div class="big">Nepradėta</div>
            <div class="state">Šiandien dar neužsiregistravote</div>`}
          <div class="meta">
            <div><b class="num" data-live>${hhmm(minutes)}</b><span>Išdirbta šiandien</span></div>
            <div><b class="num">${firstIn ? time(firstIn.created_at) : '—'}</b><span>Atvykote</span></div>
            <div><b class="num" data-week>${hhmm(weekBefore + minutes)}</b><span>Ši savaitė</span></div>
          </div>
        </section>`}

      <a class="scan-cta" href="/qr" data-link ${approved ? '' : html`aria-disabled="true" tabindex="-1"`}>
        <span class="qr-mark">${icon('qr')}</span>
        <span><strong>${openSince ? 'Registruoti išvykimą' : 'Registruoti atvykimą'}</strong>
        <span>${approved ? 'Nuskaitykite QR kodą darbo vietoje' : 'Bus galima po paskyros patvirtinimo'}</span></span>
      </a>

      ${rejected.length ? html`
        <a class="notice bad" href="/dokumentai" data-link>${icon('alert')}<div class="notice-body">
          <strong>Atmesta dokumentų: ${rejected.length}</strong>
          <p>${rejected.map((r) => r.type.name).join(', ')}. Įkelkite iš naujo.</p></div></a>` : ''}
      ${missing.length && !rejected.length ? html`
        <a class="notice warn" href="/dokumentai" data-link>${icon('docs')}<div class="notice-body">
          <strong>Trūksta privalomų dokumentų: ${missing.length}</strong>
          <p>${missing.map((m) => m.type.name).join(', ')}</p></div></a>` : ''}

      ${showPush ? html`
        <div class="notice info" id="push-card">${icon('bell')}<div class="notice-body">
          <strong>Gaukite pranešimus</strong>
          <p>Sužinokite iškart, kai patvirtinami dokumentai ar keičiami lankomumo įrašai.</p>
          <div class="notice-actions">
            <button class="btn small primary" type="button" data-push>Įjungti pranešimus</button>
            <button class="btn small ghost" type="button" data-push-later>Ne dabar</button>
          </div></div></div>` : ''}
      ${showInstall ? html`
        <div class="notice info">${icon('install')}<div class="notice-body">
          <strong>Įdiekite WORKFORCE telefone</strong>
          <p>Programėlė atsidarys iš pradžios ekrano, be naršyklės juostų.</p>
          <div class="notice-actions">
            <a class="btn small primary" href="/idiegti" data-link>Kaip įdiegti</a>
            <button class="btn small ghost" type="button" data-install-later>Ne dabar</button>
          </div></div></div>` : ''}

      ${approved && pairs.length ? html`
        <h2 class="section-title">Šiandien</h2>
        <div class="list">
          ${events.slice().reverse().map((e) => html`
            <div class="row">
              <span class="lead ${e.kind === 'check_in' ? 'in' : 'out'}">${icon(e.kind === 'check_in' ? 'check' : 'logout')}</span>
              <div class="grow"><div class="primary-text">${e.kind === 'check_in' ? 'Atvykimas' : 'Išvykimas'}</div>
                <div class="secondary-text">${names[e.workplace_id] || ''}</div>
                ${e.approval_status === 'rejected' && e.rejection_reason ? html`<div class="secondary-text wrap">Priežastis: ${e.rejection_reason}</div>` : ''}</div>
              <div class="trail"><div class="time">${time(e.created_at)}</div>
                ${APPROVAL[e.approval_status] ? html`<span class="chip tiny ${APPROVAL[e.approval_status][1]}">${APPROVAL[e.approval_status][0]}</span>` : ''}</div>
            </div>`)}
        </div>
        ${openSince ? '' : html`<p class="subtle small section-title">Iš viso šiandien: ${duration(minutes)}</p>`}` : ''}
    `);

    main.querySelector('[data-push]')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await enablePush();
        if (r === 'granted') toast('Pranešimai įjungti.');
        else if (r === 'denied') toast('Pranešimai užblokuoti. Juos galite įjungti telefono nustatymuose.', { tone: 'bad' });
        localStorage.setItem(PUSH_DISMISS, '1');
        draw();
      } catch (err) { toast(friendlyError(err), { tone: 'bad' }); draw(); }
    });
    main.querySelector('[data-push-later]')?.addEventListener('click', () => { localStorage.setItem(PUSH_DISMISS, '1'); draw(); });
    main.querySelector('[data-install-later]')?.addEventListener('click', () => { localStorage.setItem(INSTALL_DISMISS, '1'); draw(); });
  };
  draw();

  // Gyvas išdirbto laiko skaitiklis
  timer = setInterval(() => {
    const el = main.querySelector('[data-live]');
    if (el) el.textContent = hhmm(pairEvents(events).minutes);
    const w = main.querySelector('[data-week]');
    if (w) w.textContent = hhmm(weekBefore + pairEvents(events).minutes);
  }, 30000);
  return () => clearInterval(timer);
}
