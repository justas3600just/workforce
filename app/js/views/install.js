import { html, render, icon, toast, platform, isStandalone, raw } from '../ui.js';
import { onInstallAvailability, promptInstall } from '../pwa.js';
import { qrToSVG } from '../qr-encode.js';

const shareIco = icon('share', 'inline');
const dotsIco = raw('<b>⋮</b>');

const GUIDES = {
  ios: {
    tab: 'iPhone / iPad',
    steps: html`
      <li><div>Atidarykite programėlę naršyklėje <span class="ui-label">Safari</span>.</div></li>
      <li><div>Bakstelėkite <span class="ui-label">Bendrinti</span> ${shareIco} <span class="ui-label-en">(Share)</span> — ekrano apačioje (iPhone) arba viršuje (iPad).</div></li>
      <li><div>Pasirinkite <span class="ui-label">Įtraukti į pradžios ekraną</span> <span class="ui-label-en">(Add to Home Screen)</span>. Jei nematote — slinkite meniu žemyn.</div></li>
      <li><div>Bakstelėkite <span class="ui-label">Pridėti</span> <span class="ui-label-en">(Add)</span>.</div></li>`,
    after: 'WORKFORCE piktograma atsiras pradžios ekrane. Visada atidarykite programėlę iš jos — tada ji veiks be naršyklės juostų, o pranešimai bus prieinami (iOS 16.4 ar naujesnė).',
  },
  android: {
    tab: 'Android',
    steps: html`
      <li><div>Atidarykite programėlę naršyklėje <span class="ui-label">Chrome</span>.</div></li>
      <li><div>Pasirinkite <span class="ui-label">Įdiegti programą</span> <span class="ui-label-en">(Install app)</span> arba <span class="ui-label">Pridėti prie pagrindinio ekrano</span> <span class="ui-label-en">(Add to Home screen)</span>. Šie punktai yra meniu ${dotsIco} viršuje dešinėje, arba paspauskite mygtuką „Įdiegti WORKFORCE“ šiame puslapyje.</div></li>
      <li><div>Patvirtinkite diegimą paspausdami <span class="ui-label">Įdiegti</span> <span class="ui-label-en">(Install)</span>.</div></li>`,
    after: 'Programėlė atsiras pradžios ekrane ir programų sąraše. Samsung Internet naršyklėje: meniu ≡ → „Pridėti puslapį prie“ → „Pradžios ekranas“.',
  },
  windows: {
    tab: 'Windows',
    steps: html`
      <li><div>Atidarykite programėlę naršyklėje <span class="ui-label">Microsoft Edge</span> arba <span class="ui-label">Google Chrome</span>.</div></li>
      <li><div>Adreso juostos dešinėje spustelėkite diegimo piktogramą ${icon('install', 'inline')} arba paspauskite mygtuką „Įdiegti WORKFORCE“ šiame puslapyje.</div></li>
      <li><div>Jei piktogramos nėra: Edge meniu ⋯ → <span class="ui-label">Programos → Įdiegti šią svetainę kaip programą</span> <span class="ui-label-en">(Apps → Install this site as an app)</span>; Chrome meniu ${dotsIco} → <span class="ui-label-en">Cast, save and share → Install page as app</span>.</div></li>
      <li><div>Spustelėkite <span class="ui-label">Įdiegti</span> <span class="ui-label-en">(Install)</span>.</div></li>`,
    after: 'WORKFORCE atsiras meniu „Pradėti“. Dešiniuoju pelės klavišu ją galite prisegti prie užduočių juostos.',
  },
  mac: {
    tab: 'macOS',
    steps: html`
      <li><div><span class="ui-label">Safari</span> (macOS Sonoma 14 ar naujesnė): meniu juostoje pasirinkite <span class="ui-label">Failas → Įtraukti į Doką</span> <span class="ui-label-en">(File → Add to Dock)</span>.</div></li>
      <li><div>Spustelėkite <span class="ui-label">Pridėti</span> <span class="ui-label-en">(Add)</span>.</div></li>
      <li><div><span class="ui-label">Chrome</span> arba <span class="ui-label">Edge</span>: adreso juostoje spustelėkite diegimo piktogramą ${icon('install', 'inline')} arba mygtuką „Įdiegti WORKFORCE“, tada <span class="ui-label">Įdiegti</span>.</div></li>`,
    after: 'WORKFORCE atsiras Doke ir aplanke „Programos“ (Applications), atsidarys atskirame lange.',
  },
};

function detect() {
  if (platform.iOS) return 'ios';
  if (platform.android) return 'android';
  if (platform.mac) return 'mac';
  return 'windows';
}

export function install({ main }) {
  let current = detect();
  const appUrl = `${location.origin}/`;
  let canPrompt = false;

  const draw = () => {
    const g = GUIDES[current];
    const standalone = isStandalone();
    const mobile = platform.iOS || platform.android;
    const iosOtherBrowser = platform.iOS && !platform.safari && current === 'ios';
    render(main, html`
      <div class="install-hero">
        <img src="/icons/icon-192.png" alt="" width="72" height="72">
        <div><h2>WORKFORCE</h2><p>Darbo laiko registracija QR kodu, istorija ir dokumentai jūsų telefone.</p></div>
      </div>

      ${standalone ? html`<div class="notice good">${icon('check')}<div class="notice-body"><strong>Programėlė įdiegta</strong><p>Jūs jau naudojate įdiegtą WORKFORCE versiją.</p></div></div>` : ''}
      ${platform.inApp ? html`<div class="notice bad">${icon('alert')}<div class="notice-body"><strong>Atidarykite tikroje naršyklėje</strong>
        <p>Facebook, Messenger ar Instagram naršyklėse programėlės įdiegti negalima. Nukopijuokite nuorodą ir atidarykite ją ${platform.iOS ? 'Safari' : 'Chrome'} naršyklėje.</p>
        <div class="notice-actions"><button class="btn small primary" type="button" data-copy>Kopijuoti nuorodą</button></div></div></div>` : ''}
      ${iosOtherBrowser && !platform.inApp ? html`<div class="notice warn">${icon('info')}<div class="notice-body"><strong>Rekomenduojame Safari</strong>
        <p>iPhone ir iPad programėlę patikimiausia įdiegti per Safari. Nukopijuokite nuorodą ir atidarykite ją Safari.</p>
        <div class="notice-actions"><button class="btn small primary" type="button" data-copy>Kopijuoti nuorodą</button></div></div></div>` : ''}

      ${canPrompt && !standalone ? html`<button class="btn primary block install-now" type="button" data-install>${icon('install')}Įdiegti WORKFORCE</button>` : ''}

      <div class="platform-tabs" role="tablist" aria-label="Įrenginys">
        ${Object.entries(GUIDES).map(([k, v]) => html`<button type="button" role="tab" aria-selected="${k === current}" data-tab="${k}">${v.tab}</button>`)}
      </div>
      <ol class="steps" role="tabpanel">${g.steps}</ol>
      <p class="subtle small">${g.after}</p>

      ${!mobile ? html`
        <h2 class="section-title">Įdiekite telefone</h2>
        <div class="qr-box">
          ${raw(qrToSVG(`${location.origin}/idiegti`, { dark: '#18212E' }))}
          <p class="subtle small">Nuskaitykite telefono kamera ir sekite instrukcijas.</p>
        </div>` : ''}

      <h2 class="section-title">Svarbu žinoti</h2>
      <div class="list">
        <div class="row"><span class="lead">${icon('wifiOff')}</span><div class="grow"><div class="primary-text">Registracijai reikia interneto</div>
          <div class="secondary-text wrap">Be ryšio darbo laikas neregistruojamas ir neeilinamas — taip išvengiama klaidingų įrašų.</div></div></div>
        <div class="row"><span class="lead">${icon('camera')}</span><div class="grow"><div class="primary-text">Kamera tik QR kodui</div>
          <div class="secondary-text wrap">Leidimo kamerai paklausime tik atidarius „QR registracija“.</div></div></div>
        <div class="row"><span class="lead">${icon('lock')}</span><div class="grow"><div class="primary-text">Dokumentai privatūs</div>
          <div class="secondary-text wrap">Failai nesaugomi telefone; juos mato tik jūs ir administratorius.</div></div></div>
      </div>
      <button class="btn secondary block install-share" type="button" data-copy>${icon('share')}Nusiųsti nuorodą kolegai</button>`);

    main.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { current = b.dataset.tab; draw(); }));
    main.querySelector('[data-install]')?.addEventListener('click', async () => {
      const r = await promptInstall();
      if (r === 'dismissed') toast('Diegimas atšauktas. Galite bandyti dar kartą.');
    });
    main.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
      try {
        if (navigator.share && (platform.iOS || platform.android)) { await navigator.share({ title: 'WORKFORCE', url: appUrl }); return; }
        await navigator.clipboard.writeText(appUrl);
        toast('Nuoroda nukopijuota.');
      } catch { toast(appUrl, { timeout: 8000 }); }
    }));
  };

  const off = onInstallAvailability((v) => { canPrompt = v; draw(); });
  return off;
}
