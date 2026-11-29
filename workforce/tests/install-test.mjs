#!/usr/bin/env node
// Tikras PWA įdiegimo testas: paleidžiamas švarus Google Chrome (be Playwright), valdomas per DevTools protokolą.
// Patikrina: diegiamumą, įdiegimą, paleidimą atskirame programėlės lange (display-mode: standalone),
// spartųjį veiksmą (shortcut) ir pašalinimą. Reikia ekrano (pvz. xvfb-run) ir serverio http://localhost:4173.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const BASE = process.env.BASE || 'http://localhost:4173';
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`); };

const profile = mkdtempSync(join(tmpdir(), 'wf-install-'));
// PWA domenas pasiekiamas tik per patikimą „pipe“ ryšį (fd 3 = komandos, fd 4 = atsakymai)
const chrome = spawn(CHROME, [
  `--user-data-dir=${profile}`, '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
  '--window-size=1280,860', '--disable-gpu', `${BASE}/idiegti`,
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
process.on('exit', () => { chrome.kill(); rmSync(profile, { recursive: true, force: true }); });

let id = 0;
const pending = new Map();
let buf = '';
chrome.stdio[4].on('data', (chunk) => {
  buf += chunk.toString();
  let i;
  while ((i = buf.indexOf('\0')) >= 0) {
    const m = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const msg = { id: ++id, method, params };
  if (sessionId) msg.sessionId = sessionId;
  pending.set(msg.id, { resolve, reject });
  chrome.stdio[3].write(`${JSON.stringify(msg)}\0`);
});
await sleep(1500);
const evalIn = async (sessionId, expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId)).result.value;
async function attach(match) {
  for (let i = 0; i < 40; i++) {
    const { targetInfos } = await send('Target.getTargets');
    const t = targetInfos.find(match);
    if (t) return { target: t, sessionId: (await send('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId };
    await sleep(250);
  }
  return null;
}

// 1. Puslapis atidarytas paprastame naršyklės skirtuke
const tab = await attach((t) => t.type === 'page' && t.url.startsWith(`${BASE}/idiegti`));
await send('Runtime.enable', {}, tab.sessionId);
await send('Page.enable', {}, tab.sessionId);
await evalIn(tab.sessionId, 'navigator.serviceWorker.ready.then(() => true)');
await sleep(800);
const inst = await send('Page.getInstallabilityErrors', {}, tab.sessionId);
check('Chrome: programėlė diegiama (installability errors = 0)', inst.installabilityErrors.length === 0, inst.installabilityErrors.map((e) => e.errorId).join(','));
const inBrowser = await evalIn(tab.sessionId, "matchMedia('(display-mode: browser)').matches");
check('Prieš įdiegimą veikia kaip svetainė (display-mode: browser)', inBrowser);

// 2. Įdiegimas
const manifestId = `${BASE}/`;
try {
  await send('PWA.install', { manifestId }, tab.sessionId);
  check('PWA.install: WORKFORCE įdiegta', true);
} catch (e) { check('PWA.install: WORKFORCE įdiegta', false, e.message); }

// Tikras diegimo langas („Įdiegti“) nustato atidarymą atskirame lange; CDP diegimas šį pasirinkimą praleidžia.
try {
  await send('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' }, tab.sessionId);
} catch (e) { console.log('changeAppUserSettings:', e.message); }

// 3. Paleidimas kaip įdiegtos programėlės (iš pradžios meniu / Doko)
const { targetId } = await send('PWA.launch', { manifestId, url: `${BASE}/` }, tab.sessionId);
await sleep(1500);
if (process.env.DEBUG) console.log('launched', targetId, (await send('Target.getTargets')).targetInfos.map((t) => `${t.type} ${t.targetId.slice(0, 8)} ${t.url}`));
const app = await attach((t) => t.targetId === targetId) || await attach((t) => t.type === 'page' && t.url.startsWith(BASE) && t.targetId !== tab.target.targetId);
await send('Runtime.enable', {}, app.sessionId);
await sleep(2500);
const info = await evalIn(app.sessionId, `({
  standalone: matchMedia('(display-mode: standalone)').matches,
  title: document.title,
  url: location.href,
  chrome: window.outerHeight - window.innerHeight,
  sw: Boolean(navigator.serviceWorker.controller),
  loginShown: Boolean(document.querySelector('form #email')),
})`);
check('Įdiegta programėlė atsidaro atskirame lange be naršyklės juostų (display-mode: standalone)', info.standalone, JSON.stringify(info));
check('Programėlės lange rodomas WORKFORCE prisijungimas', info.loginShown && info.title === 'WORKFORCE');
const shot = await send('Page.captureScreenshot', { format: 'png' }, app.sessionId).catch(() => null);
if (shot) writeFileSync(join(ROOT, 'tests/artifacts/installed-app-window.png'), Buffer.from(shot.data, 'base64'));

// 4. Spartusis veiksmas „QR registracija“ (shortcut) atsidaro programėlėje
const sc = await send('PWA.launch', { manifestId, url: `${BASE}/qr?source=shortcut` }, tab.sessionId);
await sleep(1500);
const known = new Set([tab.target.targetId, app.target.targetId]);
const scApp = await attach((t) => t.targetId === sc.targetId) || await attach((t) => t.type === 'page' && t.url.startsWith(BASE) && !known.has(t.targetId));
await send('Runtime.enable', {}, scApp.sessionId);
await sleep(1500);
const scInfo = await evalIn(scApp.sessionId, "({ standalone: matchMedia('(display-mode: standalone)').matches, url: location.pathname + location.search })");
check('Spartusis veiksmas atidaro programėlę (neprisijungus -> prisijungimas su grįžimu į /qr)', scInfo.standalone && scInfo.url.includes('/prisijungti?next=%2Fqr'), JSON.stringify(scInfo));

// 5. Pašalinimas
try { await send('PWA.uninstall', { manifestId }, tab.sessionId); check('Programėlę galima pašalinti', true); } catch (e) { check('Programėlę galima pašalinti', false, e.message); }

const failed = results.filter((r) => !r.ok).length;
console.log(`\n== Įdiegimo testas: ${results.length - failed}/${results.length} ==`);
process.exit(failed ? 1 : 0);
