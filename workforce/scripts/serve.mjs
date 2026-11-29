#!/usr/bin/env node
// Vietinis serveris: dist/ su tomis pačiomis antraštėmis ir perrašymais kaip vercel.json.
// localhost laikomas saugiu kontekstu, todėl service worker, kamera ir diegimas veikia.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 4173);
const EXTRA_CONNECT = process.env.EXTRA_CONNECT || ''; // pvz. http://localhost:54321 (bandomasis Supabase)
const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
};
const toRe = (src) => new RegExp(`^${src.split('(.*)').map((s) => s.replace(/\\\./g, '.').replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('(.*)')}$`);
const headerRules = vercel.headers.map((h) => ({ re: toRe(h.source), headers: h.headers }));
const rewriteRules = vercel.rewrites.map((r) => ({ re: new RegExp(`^${r.source}$`), dest: r.destination }));

createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  let path = decodeURIComponent(url.pathname);
  const headers = {};
  for (const rule of headerRules) if (rule.re.test(path)) for (const h of rule.headers) headers[h.key] = h.value;
  if (EXTRA_CONNECT && headers['Content-Security-Policy']) {
    headers['Content-Security-Policy'] = headers['Content-Security-Policy']
      .replace("connect-src 'self'", `connect-src 'self' ${EXTRA_CONNECT}`)
      .replace("img-src 'self'", `img-src 'self' ${EXTRA_CONNECT}`)
      .replace('; upgrade-insecure-requests', '');
  }
  delete headers['Strict-Transport-Security']; // ne HTTPS lokaliai
  let file = join(DIST, path);
  if (!file.startsWith(DIST)) { res.writeHead(400); res.end(); return; }
  if (path === '/' || !existsSync(file) || statSync(file).isDirectory()) {
    const rw = rewriteRules.find((r) => r.re.test(path));
    if (path === '/' || rw) { file = join(DIST, 'index.html'); path = '/index.html'; } else { res.writeHead(404, headers); res.end('Not found'); return; }
    for (const rule of headerRules) if (rule.re.test('/index.html')) for (const h of rule.headers) if (h.key === 'Cache-Control') headers[h.key] = h.value;
  }
  headers['Content-Type'] = headers['Content-Type'] || TYPES[extname(file)] || 'application/octet-stream';
  res.writeHead(200, headers);
  res.end(readFileSync(file));
}).listen(PORT, () => console.log(`WORKFORCE: http://localhost:${PORT}`));
