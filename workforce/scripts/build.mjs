#!/usr/bin/env node
// WORKFORCE build: app/ -> dist/, env.js iš aplinkos kintamųjų, SW versija ir precache sąrašas.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'app');
const OUT = join(ROOT, 'dist');

// .env (tik vietiniam darbui; Vercel naudoja projekto Environment Variables)
const envFile = join(ROOT, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const env = {
  SUPABASE_URL: (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim(),
  SUPABASE_ANON_KEY: (process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim(),
  VAPID_PUBLIC_KEY: (process.env.VAPID_PUBLIC_KEY || '').trim(),
};
const isProd = process.env.VERCEL_ENV === 'production';
const problems = [];
if (!env.SUPABASE_URL) problems.push('SUPABASE_URL nenurodytas');
else if (!/^https:\/\//.test(env.SUPABASE_URL) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(env.SUPABASE_URL)) problems.push('SUPABASE_URL turi būti https://');
if (!env.SUPABASE_ANON_KEY) problems.push('SUPABASE_ANON_KEY nenurodytas');
if (/service_role/.test(Buffer.from((env.SUPABASE_ANON_KEY.split('.')[1] || ''), 'base64').toString())) {
  console.error('KLAIDA: SUPABASE_ANON_KEY yra service_role raktas! Jo niekada negalima dėti į naršyklę.');
  process.exit(1);
}
if (env.VAPID_PUBLIC_KEY && !/^[A-Za-z0-9_-]{80,100}$/.test(env.VAPID_PUBLIC_KEY)) problems.push('VAPID_PUBLIC_KEY formatas neteisingas');
if (problems.length) {
  if (isProd) { console.error(`KLAIDA: ${problems.join('; ')}`); process.exit(1); }
  console.warn(`ĮSPĖJIMAS: ${problems.join('; ')}`);
}

rmSync(OUT, { recursive: true, force: true });
cpSync(SRC, OUT, { recursive: true, filter: (p) => !p.endsWith('links.html') });

// iOS paleidimo ekranai į index.html
const links = existsSync(join(SRC, 'splash/links.html')) ? readFileSync(join(SRC, 'splash/links.html'), 'utf8').trim() : '';
const indexPath = join(OUT, 'index.html');
writeFileSync(indexPath, readFileSync(indexPath, 'utf8').replace('<!-- SPLASH_LINKS -->', links.split('\n').join('\n  ')));

// jsQR (atsarginis QR atpažinimas iPhone Safari / Firefox)
const require = createRequire(import.meta.url);
try {
  const src = require.resolve('jsqr/dist/jsQR.js');
  mkdirSync(join(OUT, 'vendor'), { recursive: true });
  cpSync(src, join(OUT, 'vendor/jsqr.js'));
  console.log('jsQR nukopijuotas -> dist/vendor/jsqr.js');
} catch {
  console.warn('ĮSPĖJIMAS: paketas „jsqr“ neįdiegtas (npm install). iPhone Safari QR atpažinimas veiks tik per rankinį kodo įvedimą ar telefono kamerą.');
}

// Visų failų sąrašas ir versija
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk(OUT).map((p) => `/${relative(OUT, p).split('\\').join('/')}`).sort();

const hash = createHash('sha256');
const envJsPlaceholder = '/env.js';
for (const f of files) hash.update(f).update(readFileSync(join(OUT, f)));
hash.update(JSON.stringify(env));
const version = hash.digest('hex').slice(0, 10);
const stamp = new Date().toISOString().slice(0, 10);

writeFileSync(join(OUT, 'env.js'), `// Sugeneruota build metu. Tik vieši nustatymai (anon raktą saugo RLS).\nwindow.WF_CONFIG = Object.freeze(${JSON.stringify({ ...env, APP_VERSION: `${stamp}-${version}` }, null, 2)});\n`);

const precache = [...new Set(['/', ...files, envJsPlaceholder])].filter((f) =>
  !f.startsWith('/splash/') && !f.startsWith('/vendor/') && !f.startsWith('/img/') && f !== '/sw.js' && !f.endsWith('.txt') &&
  !/apple-touch-icon-(120|152|167)|icon-(16|48|72|128|144|152|256|384)\.png$/.test(f)).filter((f) => f !== '/');
const swPath = join(OUT, 'sw.js');
writeFileSync(swPath, readFileSync(swPath, 'utf8')
  .replace('__BUILD_VERSION__', version)
  .replace('__PRECACHE_LIST__', JSON.stringify(precache, null, 0)));

const size = precache.reduce((s, f) => s + statSync(join(OUT, f)).size, 0);
console.log(`WORKFORCE build ${version}: ${files.length} failai, precache ${precache.length} failai (${(size / 1024).toFixed(0)} KB)`);
