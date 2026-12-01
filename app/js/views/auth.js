import { auth } from '../api.js';
import { html, render, icon, toast, friendlyError } from '../ui.js';

const brand = html`<div class="brand"><img src="/icons/icon-192.png" alt="" width="52" height="52"><span>WORKFORCE</span></div>`;
const installLink = html`<a class="install-link" href="/idiegti" data-link>${icon('install')}Kaip įdiegti programėlę telefone</a>`;

function shell(root, inner) {
  root.classList.remove('has-nav');
  render(root, html`<div class="auth"><div class="inner">${brand}${inner}${installLink}</div></div>`);
}

function bindForm(form, handler) {
  const btn = form.querySelector('button[type="submit"]');
  const errBox = form.querySelector('.form-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    btn.disabled = true;
    const label = btn.innerHTML;
    btn.innerHTML = '<span class="spinner dark btn-spin" aria-label="Vykdoma"></span>';
    try {
      await handler(new FormData(form));
    } catch (err) {
      errBox.textContent = friendlyError(err);
      errBox.hidden = false;
    } finally {
      if (btn.isConnected) { btn.disabled = false; btn.innerHTML = label; }
    }
  });
}

export function login({ root, query, navigate }) {
  shell(root, html`
    <h2>Prisijunkite</h2>
    <p class="lead-text">Darbo laiko registracija, istorija ir dokumentai vienoje vietoje.</p>
    <form class="panel stack" novalidate>
      <div class="form-error" role="alert" hidden></div>
      <div class="field"><label for="email">El. paštas</label>
        <input class="input" id="email" name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" required></div>
      <div class="field"><label for="password">Slaptažodis</label>
        <input class="input" id="password" name="password" type="password" autocomplete="current-password" required></div>
      <button class="btn primary block" type="submit">Prisijungti</button>
    </form>
    <div class="foot">
      <a class="link-btn" href="/registracija" data-link>Sukurti paskyrą</a>
      <a class="link-btn" href="/slaptazodis" data-link>Pamiršote slaptažodį?</a>
    </div>`);
  bindForm(root.querySelector('form'), async (fd) => {
    const email = String(fd.get('email')).trim();
    const password = String(fd.get('password'));
    if (!email || !password) throw new Error('Įveskite el. paštą ir slaptažodį.');
    await auth.signIn(email, password);
    const next = query.get('next');
    navigate(next && next.startsWith('/') && !next.startsWith('//') ? next : '/', { replace: true });
  });
}

export function register({ root }) {
  shell(root, html`
    <h2>Nauja paskyra</h2>
    <p class="lead-text">Po registracijos administratorius patvirtins jūsų paskyrą.</p>
    <form class="panel stack" novalidate>
      <div class="form-error" role="alert" hidden></div>
      <div class="field"><label for="full_name">Vardas ir pavardė</label>
        <input class="input" id="full_name" name="full_name" autocomplete="name" maxlength="120" required></div>
      <div class="field"><label for="email">El. paštas</label>
        <input class="input" id="email" name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" required></div>
      <div class="field"><label for="phone">Telefono numeris</label>
        <input class="input" id="phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="+370" maxlength="30"></div>
      <div class="field"><label for="password">Slaptažodis</label>
        <input class="input" id="password" name="password" type="password" autocomplete="new-password" minlength="8" required>
        <span class="hint">Bent 8 simboliai.</span></div>
      <button class="btn primary block" type="submit">Sukurti paskyrą</button>
    </form>
    <div class="foot"><a class="link-btn" href="/prisijungti" data-link>Jau turiu paskyrą</a></div>`);
  const form = root.querySelector('form');
  bindForm(form, async (fd) => {
    const full_name = String(fd.get('full_name')).trim();
    const email = String(fd.get('email')).trim();
    const phone = String(fd.get('phone')).trim();
    const password = String(fd.get('password'));
    if (full_name.length < 3) throw new Error('Įveskite vardą ir pavardę.');
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Neteisingas el. pašto adresas.');
    if (password.length < 8) throw new Error('Slaptažodis per trumpas (bent 8 simboliai).');
    const r = await auth.signUp({ email, password, full_name, phone });
    if (r.needsConfirmation) {
      shell(root, html`<h2>Patikrinkite el. paštą</h2>
        <p class="lead-text">Išsiuntėme laišką adresu ${email}. Paspauskite nuorodą laiške, tada prisijunkite.</p>
        <a class="btn primary block" href="/prisijungti" data-link>Prisijungti</a>`);
    } else {
      location.assign('/');
    }
  });
}

export function forgot({ root }) {
  shell(root, html`
    <h2>Slaptažodžio atkūrimas</h2>
    <p class="lead-text">Atsiųsime nuorodą naujam slaptažodžiui nustatyti.</p>
    <form class="panel stack" novalidate>
      <div class="form-error" role="alert" hidden></div>
      <div class="field"><label for="email">El. paštas</label>
        <input class="input" id="email" name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="off" required></div>
      <button class="btn primary block" type="submit">Siųsti nuorodą</button>
    </form>
    <div class="foot"><a class="link-btn" href="/prisijungti" data-link>Grįžti į prisijungimą</a></div>`);
  bindForm(root.querySelector('form'), async (fd) => {
    await auth.recover(String(fd.get('email')).trim());
    shell(root, html`<h2>Nuoroda išsiųsta</h2>
      <p class="lead-text">Jei toks el. paštas užregistruotas, gausite laišką su nuoroda. Ji galioja 1 valandą.</p>
      <a class="btn primary block" href="/prisijungti" data-link>Grįžti į prisijungimą</a>`);
  });
}

export function newPassword({ root, navigate }) {
  shell(root, html`
    <h2>Naujas slaptažodis</h2>
    <p class="lead-text">Sugalvokite naują slaptažodį savo paskyrai.</p>
    <form class="panel stack" novalidate>
      <div class="form-error" role="alert" hidden></div>
      <div class="field"><label for="password">Naujas slaptažodis</label>
        <input class="input" id="password" name="password" type="password" autocomplete="new-password" minlength="8" required>
        <span class="hint">Bent 8 simboliai.</span></div>
      <button class="btn primary block" type="submit">Išsaugoti slaptažodį</button>
    </form>`);
  bindForm(root.querySelector('form'), async (fd) => {
    const pw = String(fd.get('password'));
    if (pw.length < 8) throw new Error('Slaptažodis per trumpas (bent 8 simboliai).');
    await auth.updatePassword(pw);
    toast('Slaptažodis išsaugotas.');
    navigate('/', { replace: true });
  });
}
