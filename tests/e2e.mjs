#!/usr/bin/env node
// WORKFORCE E2E: diegiamumas, tikras PWA įdiegimas (Chrome), kameros scenarijai, offline, saugumas.
// Paleidimas: npm run test:e2e   (reikia Playwright ir Chrome; CHROME=/kelias/iki/chrome)
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ART = join(ROOT, 'tests/artifacts');
const req = createRequire(import.meta.url);
let pw;
try { pw = req('playwright'); } catch { pw = req(`${process.env.NPM_GLOBAL || `${process.env.HOME}/.npm-global/lib/node_modules`}/playwright`); }
const { chromium, devices } = pw;
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const BASE = 'http://localhost:4173';
const MOCK = 'http://localhost:54321';
const TOKEN_OZO = 'b7e1c0de9a4f4c2e8d1f6a3b5c7e9f01b7e1c0de9a4f4c2e8d1f6a3b5c7e9f01';
mkdirSync(ART, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Serveriai ----------
execFileSync('node', ['scripts/build.mjs'], {
  cwd: ROOT, stdio: 'inherit',
  env: { ...process.env, SUPABASE_URL: MOCK, SUPABASE_ANON_KEY: 'test-anon-key', VAPID_PUBLIC_KEY: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U' },
});
const procs = [
  spawn('node', ['tests/mock-supabase.mjs'], { cwd: ROOT, stdio: 'ignore' }),
  spawn('node', ['scripts/serve.mjs'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, EXTRA_CONNECT: MOCK } }),
];
const stop = () => procs.forEach((p) => p.kill());
process.on('exit', stop);
for (let i = 0; i < 40; i++) { try { await fetch(`${MOCK}/__stats`); await fetch(BASE); break; } catch { await sleep(150); } }
const mockStats = () => fetch(`${MOCK}/__stats`).then((r) => r.json());

const CAMERA_ARGS = ['--use-fake-device-for-media-stream'];
const browser = await chromium.launch({ executablePath: CHROME, args: CAMERA_ARGS });
const cspViolations = [];
const pageErrors = [];
function watch(page, label) {
  page.on('console', (m) => {
    const t = m.text();
    if (/Content Security Policy/i.test(t)) cspViolations.push(`${label}: ${t}`);
  });
  page.on('pageerror', (e) => pageErrors.push(`${label}: ${e.message}`));
}

// Netikras BarcodeDetector (Linux Chrome jo neturi) + getUserMedia skaitiklis
const FAKE_SCANNER = () => {
  window.__QR_VALUE = null;
  window.__gum = 0;
  window.__streams = [];
  window.BarcodeDetector = class {
    static async getSupportedFormats() { return ['qr_code']; }
    async detect() { return window.__QR_VALUE ? [{ rawValue: window.__QR_VALUE }] : []; }
  };
  const md = navigator.mediaDevices;
  if (md?.getUserMedia) {
    const orig = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => { window.__gum++; const s = await orig(c); window.__streams.push(s); return s; };
  }
};

async function login(page, email, password) {
  await page.goto(`${BASE}/prisijungti`);
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.click('button[type=submit]');
  await page.waitForSelector('.bottom-nav');
}
const go = (page, path) => page.evaluate((p) => { history.pushState(null, '', p); dispatchEvent(new PopStateEvent('popstate')); }, path);

// =====================================================================
// 1. Diegiamumas ir tikras įdiegimas (Chrome darbalaukis, nuolatinis profilis)
// =====================================================================
{
  const profileDir = join(tmpdir(), `wf-chrome-${Date.now()}`);
  // Su ekranu (DISPLAY, pvz. xvfb-run) testuojama tikrame Chrome lange — tada įdiegta programėlė atsidaro atskirame lange.
  const headed = Boolean(process.env.DISPLAY);
  const ctx = await chromium.launchPersistentContext(profileDir, { executablePath: CHROME, headless: !headed, viewport: { width: 1280, height: 800 }, locale: 'lt-LT' });
  console.log(`(diegimo testas: ${headed ? 'tikras Chrome langas' : 'headless'})`);
  const page = ctx.pages()[0] || await ctx.newPage();
  watch(page, 'desktop');
  await page.addInitScript(() => {
    window.__bip = false;
    addEventListener('beforeinstallprompt', () => { window.__bip = true; });
  });
  await page.goto(`${BASE}/idiegti`);
  await page.waitForSelector('.install-hero');
  const swOk = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return Boolean(r.active); });
  check('Service worker užregistruotas ir aktyvus', swOk);
  await page.reload();
  await page.waitForSelector('.install-hero');
  check('Service worker valdo puslapį po perkrovimo', await page.evaluate(() => Boolean(navigator.serviceWorker.controller)));

  const cdp = await ctx.newCDPSession(page);
  const man = await cdp.send('Page.getAppManifest');
  check('Manifestas be klaidų', man.errors.length === 0, man.errors.map((e) => e.message).join('; '));
  const manifest = JSON.parse(man.data);
  check('Manifestas: name/short_name = WORKFORCE', manifest.name === 'WORKFORCE' && manifest.short_name === 'WORKFORCE');
  check('Manifestas: display standalone, portretas, spalvos', manifest.display === 'standalone' && manifest.orientation === 'portrait' && manifest.theme_color === '#18212E');
  check('Manifestas: maskable 192 ir 512 ikonos', ['192x192', '512x512'].every((s) => manifest.icons.some((i) => i.sizes === s && i.purpose === 'maskable')));
  check('Manifestas: 3 spartieji veiksmai (shortcuts)', manifest.shortcuts?.length === 3);
  const assetUrls = [...manifest.icons.map((i) => i.src), ...manifest.shortcuts.flatMap((s) => s.icons.map((i) => i.src)), ...(manifest.screenshots || []).map((s) => s.src)];
  const statuses = await Promise.all(assetUrls.map((u) => fetch(new URL(u, BASE)).then((r) => r.status)));
  check(`Visos manifesto ikonos/ekrano nuotraukos pasiekiamos (${assetUrls.length})`, statuses.every((s) => s === 200));

  let inst = { installabilityErrors: [] };
  for (let i = 0; i < 10; i++) { inst = await cdp.send('Page.getInstallabilityErrors'); if (!inst.installabilityErrors.length) break; await sleep(300); }
  check('Chrome diegiamumo patikra: klaidų nėra', inst.installabilityErrors.length === 0, inst.installabilityErrors.map((e) => e.errorId).join(', '));
  await sleep(500);
  const bip = await page.evaluate(() => window.__bip);
  check('Naršyklė pasiūlė diegimą (beforeinstallprompt)', bip, bip ? '' : 'headless Chrome ne visada siunčia įvykį');
  if (bip) check('Rodomas mygtukas „Įdiegti WORKFORCE“', await page.isVisible('[data-install]'));
  await page.screenshot({ path: join(ART, 'desktop-install-page.png') });

  // Tikras įdiegimas ir paleidimas atskirame lange: tests/install-test.mjs (švarus Chrome per DevTools pipe)
  await ctx.close();
  rmSync(profileDir, { recursive: true, force: true });
}

// =====================================================================
// 2. iPhone: darbuotojo srautai
// =====================================================================
{
  const ctx = await browser.newContext({ ...devices['iPhone 15'], locale: 'lt-LT', timezoneId: 'Europe/Vilnius' });
  await ctx.addInitScript(FAKE_SCANNER);
  const page = await ctx.newPage();
  watch(page, 'iphone');
  await page.goto(`${BASE}/`);
  await page.waitForSelector('form');
  check('Neprisijungęs nukreipiamas į prisijungimą', page.url().includes('/prisijungti'));
  await page.screenshot({ path: join(ART, 'iphone-01-login.png') });

  await page.fill('#email', 'jonas@workforce.lt');
  await page.fill('#password', 'blogas');
  await page.click('button[type=submit]');
  await page.waitForSelector('.form-error:not([hidden])');
  check('Neteisingas slaptažodis: aiški klaida lietuviškai', (await page.textContent('.form-error')).includes('Neteisingas el. paštas arba slaptažodis'));

  await page.fill('#password', 'Darbas123');
  await page.click('button[type=submit]');
  await page.waitForSelector('.scan-cta');
  const navLabels = await page.$$eval('.bottom-nav a', (as) => as.map((a) => a.textContent.trim()));
  check('Apatinė navigacija: 5 punktai lietuviškai', JSON.stringify(navLabels) === JSON.stringify(['Pagrindinis', 'QR registracija', 'Darbo istorija', 'Dokumentai', 'Profilis']), navLabels.join(' | '));
  check('Pagrindiniame ekrane kamera nenaudojama', (await page.evaluate(() => window.__gum)) === 0);
  const touch = await page.$$eval('.bottom-nav a, .scan-cta, .btn', (els) => els.filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().height));
  check('Visi mygtukai ≥ 44 px aukščio (lietimui)', touch.every((h) => h >= 44), `min ${Math.min(...touch).toFixed(0)} px`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  check('Nėra horizontalaus slinkimo (393 px)', !overflow);
  await page.screenshot({ path: join(ART, 'iphone-02-home.png') });
  check('iPhone (ne įdiegta): rodomas kvietimas įdiegti', await page.isVisible('text=Įdiekite WORKFORCE telefone'));

  // QR: leidimas dar nesuteiktas -> paaiškinimas, kamera nekviečiama
  await page.click('.bottom-nav a[href="/qr"]');
  await page.waitForSelector('.permission');
  const gumBefore = await page.evaluate(() => window.__gum);
  check('Atidarius QR: pirmiausia paaiškinimas, kamera dar nekviečiama', gumBefore === 0 && await page.isVisible('text=Įjungti kamerą'));
  await page.screenshot({ path: join(ART, 'iphone-03-qr-permission.png') });

  // Leidimas suteikiamas paspaudus mygtuką
  await ctx.grantPermissions(['camera'], { origin: BASE });
  await page.click('[data-start]');
  await page.waitForSelector('.scanner video');
  await page.waitForFunction(() => window.__streams.length > 0 && document.querySelector('.scanner video').readyState >= 2, null, { timeout: 8000 });
  check('Paspaudus „Įjungti kamerą“ paleidžiama galinė kamera', (await page.evaluate(() => window.__gum)) === 1);
  await page.screenshot({ path: join(ART, 'iphone-04-scanner.png') });

  // Svetimas QR
  await page.evaluate(() => { window.__QR_VALUE = 'https://example.com/promo'; });
  await page.waitForSelector('.toast');
  check('Svetimas QR atpažįstamas ir atmetamas', (await page.textContent('.toast')).includes('ne WORKFORCE'));
  await page.evaluate(() => { window.__QR_VALUE = null; });
  await sleep(1700);

  // Teisingas QR -> patvirtinimas
  await page.evaluate((t) => { window.__QR_VALUE = `https://workforce.example.lt/q/${t}`; }, TOKEN_OZO);
  await page.waitForSelector('.confirm');
  const conf = await page.textContent('.confirm');
  check('Po nuskaitymo rodomas atvykimo patvirtinimas', conf.includes('Atvykimas užregistruotas') && conf.includes('Statybvietė, Ozo g. 25'));
  check('Patvirtinime parašyta, kad įrašas išsiųstas projekto vadovui', conf.includes('projekto vadovui patvirtinti'));
  check('Po nuskaitymo kamera išjungiama', await page.evaluate(() => window.__streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))));
  await sleep(700);
  await page.screenshot({ path: join(ART, 'iphone-05-confirmation.png') });
  await page.click('[data-home]');
  await page.waitForSelector('.board .state.in');
  check('Pagrindiniame ekrane būsena „Darbe nuo …“', (await page.textContent('.board')).includes('Darbe nuo'));
  check('Pagrindiniame ekrane: savaitės suma ir „Laukia patvirtinimo“ žyma', (await page.textContent('.board')).includes('Ši savaitė') && (await page.textContent('main')).includes('Laukia patvirtinimo'));
  await page.screenshot({ path: join(ART, 'iphone-06-home-checked-in.png') });

  // Pakartotinis nuskaitymas per 2 min. -> dublikatas (QR nuoroda iš telefono kameros)
  await page.goto(`${BASE}/q/${TOKEN_OZO}`);
  await page.waitForSelector('.confirm');
  check('QR nuoroda /q/<kodas> (telefono kamera) veikia; dublikatas neįrašomas', (await page.textContent('.confirm')).includes('Jau užregistruota'));
  await page.click('[data-home]');

  // Rankinis kodas
  await go(page, '/qr');
  await page.waitForSelector('.scanner [data-manual]');
  await page.click('.scanner [data-manual]');
  await page.fill('#mcode', 'hv4nw8rt');
  check('Rankinis kodas formatuojamas XXXX-XXXX', (await page.inputValue('#mcode')) === 'HV4N-W8RT');
  await page.click('.sheet button[type=submit]');
  await page.waitForSelector('text=Patvirtinkite vietą');
  check('Objektas su geozona prašo vietos tik tada, kai reikia', true);
  await ctx.grantPermissions(['camera', 'geolocation'], { origin: BASE });
  await ctx.setGeolocation({ latitude: 54.6872, longitude: 25.2797 });
  await page.click('[data-loc]');
  await page.waitForSelector('text=Per toli nuo objekto');
  check('Esant toli nuo objekto registracija atmetama', (await page.textContent('.permission')).includes('m nuo objekto'));
  await page.screenshot({ path: join(ART, 'iphone-07-outside-area.png') });

  // Istorija, dokumentai, profilis
  await page.click('.bottom-nav a[href="/istorija"]');
  await page.waitForSelector('.week-summary');
  const wdays = await page.$$eval('.wday-head b', (l) => l.map((x) => x.textContent));
  check('Darbo istorija: savaitė Pirmadienis–Penktadienis', wdays.slice(0, 5).join(',') === 'Pirmadienis,Antradienis,Trečiadienis,Ketvirtadienis,Penktadienis', wdays.join(','));
  check('Darbo istorija: kiekviena diena valandomis ir minutėmis', /\d+ val\. \d{2} min\./.test(await page.textContent('.week-list')));
  check('Darbo istorija: savaitės suvestinė', (await page.textContent('.week-summary')).includes('Patvirtinta'));
  await page.screenshot({ path: join(ART, 'iphone-08-history-week.png'), fullPage: true });
  await page.click('[data-mode="month"]');
  await page.waitForSelector('.month-total');
  check('Darbo istorija: mėnesio vaizdas su savaitėmis', (await page.$$('[data-week]')).length >= 1);
  await page.screenshot({ path: join(ART, 'iphone-08b-history-month.png') });

  await page.click('.bottom-nav a[href="/dokumentai"]');
  await page.waitForSelector('[data-upload]');
  await page.click('[data-upload]');
  await page.selectOption('#dtype', '2');
  await page.setInputFiles('.sheet input[type=file]', { name: 'darbo-sutartis.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%test\n') });
  await page.click('.sheet button[type=submit]');
  await page.waitForSelector('.toast');
  await page.waitForSelector('.sheet-backdrop', { state: 'detached' });
  const contract = await page.textContent('[data-type="2"]');
  check('Dokumento įkėlimas: būsena „Laukia peržiūros“', contract.includes('Laukia peržiūros'));
  await page.click('[data-upload]');
  await page.selectOption('#dtype', '6');
  await page.setInputFiles('.sheet input[type=file]', { name: 'virusas.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') });
  await page.click('.sheet button[type=submit]');
  check('Netinkamas failo tipas atmetamas naršyklėje', (await page.textContent('.sheet .form-error')).includes('Netinkamas formatas'));
  await page.click('.sheet [data-close]');
  await page.screenshot({ path: join(ART, 'iphone-09-documents.png') });

  await page.click('.bottom-nav a[href="/profilis"]');
  await page.waitForSelector('[data-logout]');
  check('iPhone: push pranešimams reikia įdiegti programėlę (paaiškinta)', (await page.textContent('main')).includes('iPhone pranešimai veikia tik įdiegtoje'));
  await page.screenshot({ path: join(ART, 'iphone-10-profile.png') });

  await go(page, '/idiegti');
  await page.waitForSelector('.steps');
  const iosSteps = await page.$$eval('.steps li', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  check('Diegimo puslapis: iPhone instrukcija (4 žingsniai, Safari → Bendrinti → Įtraukti → Pridėti)',
    iosSteps.length === 4 && iosSteps[0].includes('Safari') && iosSteps[1].includes('Bendrinti') && iosSteps[2].includes('Įtraukti į pradžios ekraną') && iosSteps[3].includes('Pridėti'));
  await page.screenshot({ path: join(ART, 'iphone-11-install.png'), fullPage: true });

  // Offline: programėlės karkasas atsidaro, registracija negalima, privatūs duomenys netalpinami
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.scan-cta');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await fetch(`${MOCK}/__reset_rpc`);
  await ctx.setOffline(true);
  await page.goto(`${BASE}/qr`).catch(() => {});
  await page.waitForSelector('.auth h2, .permission h2', { timeout: 8000 });
  const offlineText = await page.textContent('body');
  check('Be ryšio: programėlė atsidaro iš talpyklos (ne naršyklės klaida)', offlineText.includes('WORKFORCE'));
  check('Be ryšio: aiškiai pranešama, kad registracija negalima', /Nėra interneto ryšio/.test(offlineText));
  await page.screenshot({ path: join(ART, 'iphone-12-offline.png') });
  await ctx.setOffline(false);
  const st = await mockStats();
  check('Be ryšio lankomumas neišsiųstas ir neeilinamas', !st.rpcCalls.includes('register_attendance'));
  const cached = await page.evaluate(async () => {
    const out = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url);
    return out;
  });
  const bad = cached.filter((u) => !u.startsWith(BASE) || /\/rest\/|\/auth\/|\/storage\//.test(u) || !/\.(js|css|png|svg|ico|woff|webmanifest|html)$/.test(new URL(u).pathname));
  check(`Talpykloje tik statiniai failai (${cached.length}), jokių API/dokumentų`, cached.length > 10 && bad.length === 0, bad.join(', '));

  await go(page, '/profilis');
  await page.waitForSelector('[data-logout]');
  await page.click('[data-logout]');
  await page.waitForSelector('form');
  check('Atsijungus sesija išvaloma', await page.evaluate(() => !localStorage.getItem('wf.session.v1')));
  await ctx.close();
}

// =====================================================================
// 3. Kameros leidimas atmestas / kamera nepalaikoma
// =====================================================================
{
  const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'lt-LT', timezoneId: 'Europe/Vilnius' });
  await ctx.addInitScript(FAKE_SCANNER);
  const page = await ctx.newPage();
  watch(page, 'android-denied');
  await login(page, 'jonas@workforce.lt', 'Darbas123');
  const cdp = await ctx.newCDPSession(page);
  const { targetInfo } = await cdp.send('Target.getTargetInfo');
  // a) Vartotojas atmeta naršyklės leidimo langą
  await page.click('.bottom-nav a[href="/qr"]');
  await page.waitForSelector('text=Įjungti kamerą');
  await page.click('[data-start]');
  await page.waitForSelector('text=Kamera užblokuota');
  check('Atmetus naršyklės leidimo langą: rodoma pagalba, programėlė nestringa', await page.isVisible('[data-start]'));
  // b) Leidimas jau užblokuotas nustatymuose
  await cdp.send('Browser.setPermission', { permission: { name: 'camera' }, setting: 'denied', origin: BASE, browserContextId: targetInfo.browserContextId });
  await go(page, '/');
  await page.waitForSelector('.scan-cta');
  const gum0 = await page.evaluate(() => window.__gum);
  await page.click('.bottom-nav a[href="/qr"]');
  await page.waitForSelector('text=Kamera užblokuota');
  check('Užblokuotas leidimas aptinkamas iš anksto (be kameros užklausos)', (await page.evaluate(() => window.__gum)) === gum0);
  const steps = await page.$$eval('.steps li', (l) => l.map((x) => x.textContent));
  check('Leidimas atmestas: rodoma Android instrukcija kaip įjungti kamerą', steps.some((s) => s.includes('Svetainės nustatymai')));
  check('Leidimas atmestas: siūlomas rankinis kodas', await page.isVisible('[data-manual]'));
  await page.screenshot({ path: join(ART, 'android-01-camera-denied.png') });

  await go(page, '/idiegti');
  await page.waitForSelector('.steps');
  const aSteps = await page.$$eval('.steps li', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ')));
  check('Diegimo puslapis: Android instrukcija (Chrome → Įdiegti programą → patvirtinti)',
    aSteps.length === 3 && aSteps[0].includes('Chrome') && aSteps[1].includes('Įdiegti programą') && aSteps[2].includes('Įdiegti'));
  await page.screenshot({ path: join(ART, 'android-02-install.png') });
  await ctx.close();

  const ctx2 = await browser.newContext({ ...devices['iPhone 15'], locale: 'lt-LT', timezoneId: 'Europe/Vilnius' });
  await ctx2.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }); });
  const p2 = await ctx2.newPage();
  watch(p2, 'no-camera');
  await login(p2, 'jonas@workforce.lt', 'Darbas123');
  await p2.click('.bottom-nav a[href="/qr"]');
  await p2.waitForSelector('text=Kamera nepasiekiama');
  check('Nepalaikoma naršyklė: aiškus pranešimas ir rankinis kodas', await p2.isVisible('[data-manual]'));
  await p2.click('[data-manual]');
  await p2.fill('#mcode', 'K7PMQ2XD');
  await p2.click('.sheet button[type=submit]');
  await p2.waitForSelector('.confirm');
  check('Rankinis kodas be kameros: registracija patvirtinta', /užregistruot/.test(await p2.textContent('.confirm')));
  await ctx2.close();
}

// =====================================================================
// 4. Administratorius
// =====================================================================
{
  const ctx = await browser.newContext({ ...devices['iPhone 15'], locale: 'lt-LT', timezoneId: 'Europe/Vilnius' });
  const page = await ctx.newPage();
  watch(page, 'admin');
  await login(page, 'admin@workforce.lt', 'Admin12345');
  check('Administratorius nukreipiamas į /admin', page.url().endsWith('/admin'));
  const navLabels = await page.$$eval('.bottom-nav a', (as) => as.map((a) => a.lastChild.textContent.trim()));
  check('Atskira administratoriaus navigacija', navLabels.join('|') === 'Apžvalga|Tvirtinti|Savaitė|Darbuotojai|Dokumentai', navLabels.join(' | '));
  await page.waitForSelector('.stats');
  await page.screenshot({ path: join(ART, 'admin-01-dashboard.png') });

  await page.click('.bottom-nav a[href="/admin/darbuotojai"]');
  await page.waitForSelector('[data-approve]');
  check('XSS: kenkėjiškas vardas rodomas kaip tekstas', await page.evaluate(() => !window.__xss && !document.querySelector('main img[src="x"]')) && (await page.textContent('main')).includes('<img src=x'));
  await page.screenshot({ path: join(ART, 'admin-02-people.png') });
  const before = (await page.$$('[data-approve]')).length;
  await page.click('[data-approve]');
  await page.waitForSelector('.toast');
  await page.waitForFunction((n) => document.querySelectorAll('[data-approve]').length === n - 1, before);
  check('Paskyros patvirtinimas veikia', true);

  await page.click('.bottom-nav a[href="/admin/dokumentai"]');
  await page.waitForSelector('[data-no]');
  await page.click('[data-no]');
  await page.click('[data-reason="Neryški nuotrauka"]');
  check('Atmetimo priežasties šablonai', (await page.inputValue('.sheet textarea')) === 'Neryški nuotrauka');
  await page.click('.sheet button[type=submit]');
  await page.waitForSelector('.toast');
  await page.screenshot({ path: join(ART, 'admin-03-documents.png') });

  await go(page, '/admin/lankomumas');
  await page.waitForSelector('.month-switch');
  await page.screenshot({ path: join(ART, 'admin-04-attendance.png') });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-csv]')]);
  const csvPath = join(ART, 'lankomumas.csv');
  await dl.saveAs(csvPath);
  check('Mėnesio CSV eksportas', dl.suggestedFilename().startsWith('lankomumas-'));

  await go(page, '/admin/objektai');
  await page.waitForSelector('[data-id]');
  await page.click('[data-id]');
  await page.waitForSelector('.qr-box svg');
  const svg = await page.$eval('.qr-box svg', (s) => s.outerHTML);
  writeFileSync(join(ART, 'workplace-qr.svg'), svg);
  check('Objekto QR kodas sugeneruotas', svg.includes('<path'));
  await page.screenshot({ path: join(ART, 'admin-05-workplace-qr.png') });
  await ctx.close();

  // Darbalaukio administravimas (šoninė navigacija)
  const dctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'lt-LT', timezoneId: 'Europe/Vilnius' });
  const dp = await dctx.newPage();
  watch(dp, 'admin-desktop');
  await login(dp, 'admin@workforce.lt', 'Admin12345');
  await dp.waitForSelector('.stats');
  const navBox = await dp.$eval('.bottom-nav', (n) => n.getBoundingClientRect().toJSON());
  check('Kompiuteryje navigacija kairėje (≥ 960 px)', navBox.left === 0 && navBox.width < 200 && navBox.height > 700);
  await dp.screenshot({ path: join(ART, 'desktop-admin.png') });
  await dctx.close();
}

// =====================================================================
// 5. Projekto vadovas: realaus laiko tvirtinimas ir savaitės žiniaraštis
// =====================================================================
{
  const ctx = await browser.newContext({ ...devices['iPhone 15'], locale: 'lt-LT', timezoneId: 'Europe/Vilnius' });
  const page = await ctx.newPage();
  watch(page, 'manager');
  await login(page, 'tomas@workforce.lt', 'Vadovas123');
  await page.waitForSelector('.approve-head');
  check('Projekto vadovas iškart patenka į „Tvirtinti“', page.url().endsWith('/admin/tvirtinti'));
  const navLabels = await page.$$eval('.bottom-nav a', (as) => as.map((a) => a.lastChild.textContent.trim()));
  check('Projekto vadovo navigacija', navLabels.join('|') === 'Tvirtinti|Savaitė|Objekto QR|Registruotis|Mano laikas', navLabels.join(' | '));
  const count = (await page.$$('[data-ok]')).length;
  check(`Laukiantys atvykimai/išvykimai rodomi (${count})`, count >= 5);
  const badge = await page.textContent('[data-nav-badge="approvals"]');
  check('Meniu ženkliukas rodo laukiančių skaičių', Number(badge) === count, badge);
  check('Išvykimui rodoma pamainos trukmė', /Pamaina \d{2}:\d{2}–\d{2}:\d{2}: \d+ val\. \d{2} min\./.test(await page.textContent('main')));
  await page.screenshot({ path: join(ART, 'manager-01-approvals.png'), fullPage: true });

  await page.click('[data-ok]');
  await page.waitForFunction((n) => document.querySelectorAll('[data-ok]').length === n - 1, count);
  check('Vienas įrašas patvirtinamas vienu paspaudimu', true);
  await page.click('[data-no]');
  await page.click('[data-reason="Nebuvo darbo vietoje"]');
  await page.click('.sheet button[type=submit]');
  await page.waitForFunction((n) => document.querySelectorAll('[data-ok]').length === n - 2, count);
  check('Atmetimas su priežastimi', true);
  await page.click('[data-fix]');
  await page.fill('#ft', '07:30');
  await page.click('.sheet button[type=submit]');
  await page.waitForFunction((n) => document.querySelectorAll('[data-ok]').length === n - 3, count);
  check('Laiko pataisymas ir patvirtinimas', true);
  await page.click('[data-all]');
  if (await page.waitForSelector('.sheet [data-ok]', { timeout: 1500 }).catch(() => null)) await page.click('.sheet [data-ok]');
  await page.waitForSelector('text=Viskas patvirtinta');
  check('„Patvirtinti visus“ – eilė tuščia', (await page.$$('[data-ok]')).length === 0);
  await page.screenshot({ path: join(ART, 'manager-02-all-approved.png') });

  // Objekto QR: vadovas rodo kodą darbuotojams per visą ekraną
  await page.click('.bottom-nav a[href="/admin/objektai"]');
  await page.waitForSelector('[data-id]');
  check('Vadovas mato objektus ir jų QR kodus', (await page.$$('[data-id]')).length >= 1);
  check('Vadovas negali kurti objektų', !(await page.$('[data-new]')));
  await page.click('[data-id]');
  await page.waitForSelector('.sheet .qr-box svg');
  check('Vadovas negali redaguoti ar keisti QR', !(await page.$('.sheet [data-edit]')) && !(await page.$('.sheet [data-rotate]')));
  await page.click('.sheet [data-show]');
  await page.waitForSelector('.qr-show .qs-qr svg');
  const qs = await page.$eval('.qs-qr', (e) => e.getBoundingClientRect().width);
  check(`QR per visą ekraną (${Math.round(qs)} px pločio)`, qs >= 300);
  await page.screenshot({ path: join(ART, 'manager-05-qr-fullscreen.png') });
  await page.click('.qs-close');
  check('Viso ekrano QR uždaromas', !(await page.$('.qr-show')));

  await page.click('.bottom-nav a[href="/admin/savaite"]');
  await page.waitForSelector('table.ts');
  const rows = (await page.$$('table.ts tbody tr')).length;
  check(`Savaitės žiniaraštis: visi aktyvūs darbuotojai (${rows})`, rows >= 10);
  const head = await page.$$eval('table.ts thead th', (l) => l.map((x) => x.textContent.trim().slice(0, 2)));
  check('Žiniaraštis: Pr–Pn ir „Iš viso“', head.slice(1, 6).join(',') === 'Pr,An,Tr,Kt,Pn' && head.at(-1).startsWith('Iš'), head.join(','));
  check('Žiniaraštis: savaitės suvestinė', (await page.textContent('.week-summary')).includes('Iš viso valandų'));
  await page.screenshot({ path: join(ART, 'manager-03-timesheet-phone.png') });
  await page.click('table.ts tbody tr');
  await page.waitForSelector('.sheet .week-days');
  check('Darbuotojo savaitė: dienos su valandomis ir minutėmis', /val\. \d{2} min\./.test(await page.textContent('.sheet')));
  await page.screenshot({ path: join(ART, 'manager-04-employee-week.png') });
  await page.click('.sheet [data-close]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-csv]')]);
  await dl.saveAs(join(ART, 'ziniarastis.csv'));
  check('Žiniaraščio CSV eksportas', dl.suggestedFilename().startsWith('ziniarastis-'));
  await page.click('[data-week="-7"]');
  await page.waitForSelector('table.ts');
  check('Praėjusios savaitės žiniaraštis (galutinė suvestinė)', (await page.textContent('.week-summary')).includes('Savaitės suvestinė'));
  await ctx.close();

  const d = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'lt-LT', timezoneId: 'Europe/Vilnius' });
  const dp = await d.newPage();
  watch(dp, 'manager-desktop');
  await login(dp, 'tomas@workforce.lt', 'Vadovas123');
  await go(dp, '/admin/savaite?sav=' + await dp.evaluate(() => { const t = new Date(); t.setDate(t.getDate() - ((t.getDay() + 6) % 7) - 7); return t.toISOString().slice(0, 10); }));
  await dp.waitForSelector('table.ts');
  check('Kompiuteryje žiniaraštis telpa be slinkimo', await dp.$eval('.ts-wrap', (w) => w.scrollWidth <= w.clientWidth + 1));
  await dp.screenshot({ path: join(ART, 'desktop-timesheet.png'), fullPage: true });
  await d.close();

  // Darbuotojas mato, kad įrašai patvirtinti / atmesti
  const e = await browser.newContext({ ...devices['iPhone 15'], locale: 'lt-LT', timezoneId: 'Europe/Vilnius' });
  const ep = await e.newPage();
  watch(ep, 'employee-week');
  await login(ep, 'darbuotojas1@workforce.lt', 'Darbas123');
  await go(ep, '/istorija');
  await ep.waitForSelector('.week-summary');
  await ep.screenshot({ path: join(ART, 'iphone-13-employee-week.png'), fullPage: true });
  check('Darbuotojo savaitė rodoma po vadovo patvirtinimo', (await ep.textContent('.week-list')).includes('Patvirtinta'));
  await e.close();
}

// ---------- Ekrano nuotraukos manifestui (turtingesnis diegimo langas Android/Chrome) ----------
{
  const outDir = join(ROOT, 'app/img');
  const ctx = await browser.newContext({ ...devices['iPhone 15'], locale: 'lt-LT', timezoneId: 'Europe/Vilnius' });
  const page = await ctx.newPage();
  await login(page, 'jonas@workforce.lt', 'Darbas123');
  await page.waitForSelector('.board');
  await page.screenshot({ path: join(outDir, 'screenshot-narrow-home.png') });
  await go(page, '/istorija');
  await page.waitForSelector('.week-summary');
  await page.screenshot({ path: join(outDir, 'screenshot-narrow-history.png') });
  await ctx.close();
  const w = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'lt-LT', timezoneId: 'Europe/Vilnius' });
  const wp = await w.newPage();
  await login(wp, 'jonas@workforce.lt', 'Darbas123');
  await wp.waitForSelector('.board');
  await wp.screenshot({ path: join(outDir, 'screenshot-wide-home.png') });
  await w.close();
}

check('Jokių CSP pažeidimų', cspViolations.length === 0, cspViolations.slice(0, 3).join(' | '));
check('Jokių JavaScript klaidų', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

await browser.close();
stop();
const failed = results.filter((r) => !r.ok);
writeFileSync(join(ART, 'e2e-report.json'), JSON.stringify({ date: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results }, null, 2));
console.log(`\n== E2E: ${results.length - failed.length}/${results.length} passed ==`);
process.exit(failed.length ? 1 : 0);
