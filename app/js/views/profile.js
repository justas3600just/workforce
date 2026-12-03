import { db, auth, userId, config } from '../api.js';
import { html, render, icon, sheet, toast, friendlyError, initials, isStandalone, platform, dateTime } from '../ui.js';
import { pushSupport, enablePush, disablePush, currentSubscription, setBadge } from '../pwa.js';
import { store } from '../store.js';

const PUSH_TEXT = {
  unconfigured: 'Pranešimai šiame diegime neįjungti (administratorius nenurodė VAPID rakto).',
  unsupported: 'Ši naršyklė nepalaiko pranešimų.',
  'needs-install': 'iPhone pranešimai veikia tik įdiegtoje programėlėje (iOS 16.4 ar naujesnė). Pirmiausia įdiekite WORKFORCE.',
  denied: 'Pranešimai užblokuoti. Įjunkite juos telefono nustatymuose: Nustatymai → Pranešimai → WORKFORCE (arba naršyklės svetainės nustatymuose).',
};

export async function profile({ main, profile: p, refreshProfile, logout, isAdmin }) {
  let pushOn = false;
  try { pushOn = pushSupport() === 'granted' && Boolean(await currentSubscription()); } catch { /* */ }

  const draw = () => {
    const ps = pushSupport();
    render(main, html`
      <div class="board profile-head">
        <span class="avatar">${initials(p.full_name)}</span>
        <div><div class="where">${p.full_name || 'Be vardo'}</div>
          <div class="label">${p.job_title || (isAdmin ? 'Administratorius' : p.role === 'manager' ? 'Projekto vadovas' : 'Darbuotojas')}</div></div>
      </div>

      <h2 class="section-title">Asmeninė informacija</h2>
      <dl class="kv">
        <dt>El. paštas</dt><dd>${p.email}</dd>
        <dt>Telefonas</dt><dd>${p.phone || '—'}</dd>
        <dt>Paskyra</dt><dd>${p.status === 'approved' ? 'Patvirtinta' : 'Laukia patvirtinimo'}</dd>
      </dl>
      <div class="stack profile-actions">
        <button class="btn secondary block" type="button" data-edit>${icon('edit')}Redaguoti duomenis</button>
        <button class="btn secondary block" type="button" data-pass>${icon('lock')}Pakeisti slaptažodį</button>
      </div>

      <h2 class="section-title">Pranešimai</h2>
      <div class="list">
        <div class="row">
          <span class="lead">${icon('bell')}</span>
          <div class="grow"><div class="primary-text">Push pranešimai</div>
            <div class="secondary-text">Paskyros ir dokumentų patvirtinimai, lankomumo pakeitimai</div></div>
          ${ps === 'default' || ps === 'granted' ? html`
            <label class="toggle"><input type="checkbox" data-push ${pushOn ? 'checked' : ''} aria-label="Push pranešimai"><span></span></label>` : ''}
        </div>
        ${PUSH_TEXT[ps] ? html`<div class="row"><p class="secondary-text">${PUSH_TEXT[ps]}</p></div>` : ''}
        <a class="row" href="/pranesimai" data-link><span class="lead">${icon('info')}</span>
          <div class="grow"><div class="primary-text">Visi pranešimai</div></div>${icon('chev', 'chev')}</a>
      </div>

      <h2 class="section-title">Programėlė</h2>
      <div class="list">
        <a class="row" href="/idiegti" data-link><span class="lead">${icon('install')}</span>
          <div class="grow"><div class="primary-text">${isStandalone() ? 'Programėlė įdiegta' : 'Įdiegti telefone'}</div>
          <div class="secondary-text">${isStandalone() ? 'Atidaryta iš pradžios ekrano' : 'Instrukcijos iPhone, Android ir kompiuteriams'}</div></div>${icon('chev', 'chev')}</a>
      </div>

      <button class="btn danger block logout-btn" type="button" data-logout>${icon('logout')}Atsijungti</button>
      <p class="subtle small version">WORKFORCE ${config.APP_VERSION || ''}</p>`);

    main.querySelector('[data-logout]').addEventListener('click', logout);
    main.querySelector('[data-edit]').addEventListener('click', editSheet);
    main.querySelector('[data-pass]').addEventListener('click', passSheet);
    main.querySelector('[data-push]')?.addEventListener('change', async (e) => {
      const want = e.target.checked;
      e.target.disabled = true;
      try {
        if (want) {
          const r = await enablePush();
          pushOn = r === 'granted';
          if (r === 'denied') toast('Pranešimai užblokuoti naršyklėje.', { tone: 'bad' });
          else if (pushOn) toast('Pranešimai įjungti.');
        } else {
          await disablePush();
          pushOn = false;
          toast('Pranešimai išjungti.');
        }
      } catch (err) { toast(friendlyError(err), { tone: 'bad' }); }
      draw();
    });
  };

  function editSheet() {
    sheet(html`<h2>Mano duomenys</h2>
      <form class="stack" novalidate>
        <div class="field"><label for="pn">Vardas ir pavardė</label><input class="input" id="pn" name="full_name" value="${p.full_name}" maxlength="120" autocomplete="name" required></div>
        <div class="field"><label for="pp">Telefonas</label><input class="input" id="pp" name="phone" type="tel" value="${p.phone || ''}" maxlength="30" autocomplete="tel"></div>
        <div class="form-error" hidden></div>
        <button class="btn primary block" type="submit">Išsaugoti</button>
        <button class="btn ghost block" type="button" data-close>Atšaukti</button>
      </form>`, {
      label: 'Mano duomenys',
      onMount(box, close) {
        box.querySelector('form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          const full_name = f.full_name.value.trim();
          if (full_name.length < 3) { f.querySelector('.form-error').textContent = 'Įveskite vardą ir pavardę.'; f.querySelector('.form-error').hidden = false; return; }
          try {
            await db.update('profiles', `id=eq.${userId()}`, { full_name, phone: f.phone.value.trim() || null });
            p = await refreshProfile();
            close();
            toast('Duomenys išsaugoti.');
            draw();
          } catch (err) { f.querySelector('.form-error').textContent = friendlyError(err); f.querySelector('.form-error').hidden = false; }
        });
      },
    });
  }

  function passSheet() {
    sheet(html`<h2>Naujas slaptažodis</h2>
      <form class="stack" novalidate>
        <div class="field"><label for="np">Naujas slaptažodis</label><input class="input" id="np" name="pw" type="password" autocomplete="new-password" minlength="8" required><span class="hint">Bent 8 simboliai.</span></div>
        <div class="form-error" hidden></div>
        <button class="btn primary block" type="submit">Išsaugoti slaptažodį</button>
        <button class="btn ghost block" type="button" data-close>Atšaukti</button>
      </form>`, {
      label: 'Naujas slaptažodis',
      onMount(box, close) {
        box.querySelector('form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const err = e.target.querySelector('.form-error');
          if (e.target.pw.value.length < 8) { err.textContent = 'Slaptažodis per trumpas.'; err.hidden = false; return; }
          try { await auth.updatePassword(e.target.pw.value); close(); toast('Slaptažodis pakeistas.'); } catch (x) { err.textContent = friendlyError(x); err.hidden = false; }
        });
      },
    });
  }

  draw();
  void platform;
}

export async function notifications({ main, navigate }) {
  const rows = await db.select('notifications', `select=*&user_id=eq.${userId()}&order=created_at.desc&limit=100`);
  render(main, rows.length ? html`<div class="list">${rows.map((n) => html`
    <a class="row ${n.read_at ? '' : 'unread'}" href="${n.url && n.url.startsWith('/') ? n.url : '/'}" data-link>
      <span class="lead ${n.kind.includes('rejected') ? 'bad' : n.kind.includes('approved') ? 'in' : ''}">${icon(n.kind.startsWith('document') || n.kind === 'documents_missing' ? 'docs' : n.kind.startsWith('attendance') ? 'history' : 'user')}</span>
      <div class="grow"><div class="primary-text">${n.title}</div><div class="secondary-text wrap">${n.body}</div>
      <div class="secondary-text">${dateTime(n.created_at)}</div></div>
    </a>`)}</div>` : html`<div class="empty">${icon('bell')}<strong>Pranešimų nėra</strong>Čia matysite paskyros, dokumentų ir lankomumo pranešimus.</div>`);
  if (rows.some((r) => !r.read_at)) {
    db.update('notifications', `user_id=eq.${userId()}&read_at=is.null`, { read_at: new Date().toISOString() })
      .then(() => { store.unread = 0; setBadge(0); window.dispatchEvent(new Event('wf:refresh-unread')); })
      .catch(() => {});
  }
  void navigate;
}
