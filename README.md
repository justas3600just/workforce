# WORKFORCE

Mobile-first installable PWA for employee attendance (QR check-in/out), work history and employee documents. Lithuanian UI. Static front end on **Vercel**, data/auth/storage on **Supabase**. No front-end framework or build-time bundler; the only runtime dependency is `jsqr` (QR decoding fallback for iPhone Safari).

**Installation and deployment guide (Lithuanian): [`docs/DIEGIMAS.md`](docs/DIEGIMAS.md)**. The in-app install page is at `/idiegti`.

## What's included

| Area | Details |
|---|---|
| PWA | `manifest.webmanifest` (standalone, portrait, theme colours, 3 shortcuts, screenshots), icons 16–512 px + maskable + Apple touch + notification badge, 18 iOS splash screens, service worker |
| Employee app | Bottom nav: Pagrindinis, QR registracija, Darbo istorija, Dokumentai, Profilis. Notifications inbox |
| Project manager | Role `manager`: real-time approval queue for every check-in/check-out (approve, approve all, reject with reason, correct time), weekly timesheet (employees × Mon–Fri, exact h:min, totals, CSV, print), Friday 17:00 weekly summary push |
| Admin app | Separate nav: Apžvalga, Tvirtinti, Savaitė, Darbuotojai (approve/reject/disable/roles), Dokumentai (approve/reject with reason), Lankomumas (day view, corrections, manual entries, monthly CSV), Objektai (workplaces, QR posters, QR rotation, optional GPS geofence) |
| QR scanning | Camera requested only inside QR registracija, after an explanation screen. `BarcodeDetector` (Android/macOS Chrome) → `jsQR` fallback (iPhone Safari) → manual 8-character code. Handles denied permission (per-platform instructions), no camera, busy camera, unsupported browser, foreign QR codes. Torch toggle where supported. Workplace QR codes are URLs (`/q/<token>`), so the phone's own camera app works too |
| Push | Web Push via Supabase Edge Function `send-push` triggered by a DB webhook on `notifications`: account approved/rejected, document approved/rejected, missing documents (daily pg_cron), attendance corrected by admin; admins notified of new accounts/documents. iOS 16.4+ only when installed (explained in UI). App icon badge count |

## Security model

- **Attendance can only be created server-side** by `register_attendance()` (security definer): validates the QR token / short code, account approval, optional geofence, uses server time, de-duplicates scans within 2 min. Employees have no INSERT grant on `attendance`.
- **No offline registration.** The service worker never intercepts non-GET requests and nothing is queued; the UI blocks registration when offline.
- **Service worker caches same-origin static assets only** (JS/CSS/icons/font/manifest/app shell). Supabase, API, storage and documents are never cached — verified by an automated test.
- **Row-level security on every table**; employees see only their own rows, cannot change their role/status or approve their own documents; `anon` has no table access.
- **Private `documents` bucket** (10 MB, PDF/images), per-user folders enforced by storage policies; files opened via 60-second signed URLs.
- Strict **CSP** (`script-src 'self'`, no inline scripts/styles), HSTS, `X-Frame-Options: DENY`, `Permissions-Policy` limiting camera/geolocation to self. All dynamic HTML goes through an auto-escaping template.
- Sessions: short-lived Supabase JWTs with rotating refresh tokens, refreshed on resume; logout clears the session and detaches the device's push subscription. Build fails if a `service_role` key is supplied as the public key.
- Trade-off to know: like supabase-js, the session is kept in `localStorage`. Strict CSP is the mitigation; an httpOnly-cookie proxy would be the next step if your threat model requires it.

## Layout

```
app/                 static source (copied to dist/ by the build)
  js/                api.js (Supabase client), main.js (router), pwa.js, qr-scan.js, qr-encode.js, views/*
  css/app.css, css/anton-lt.woff (subset with Lithuanian glyphs, OFL)
  manifest.webmanifest, sw.js, icons/, splash/, img/
supabase/migrations/ schema, RLS, storage, functions; optional pg_cron job
supabase/functions/send-push/  Web Push sender (Deno)
scripts/             build.mjs, serve.mjs (local server mirroring vercel.json), gen_assets.py (icons/splash)
tests/               db/ (Postgres RLS tests), e2e.mjs, install-test.mjs, mock-supabase.mjs
vercel.json          rewrites, security + cache headers
```

## Tests

| Suite | Command | Result |
|---|---|---|
| Database security & logic (real Postgres 16, Supabase stubs) | `npm run test:db` | 92/92 |
| End-to-end in Chrome (iPhone 15, Pixel 7, desktop viewports; mock Supabase) | `xvfb-run npm run test:e2e` | 82/82 |
| Real PWA install in a clean Chrome (DevTools pipe): installable → installed → opens in standalone window → shortcut → uninstall | `xvfb-run npm run test:install` | 7/7 |

Not testable in this environment: Safari on iPhone/iPad/macOS, Chrome on a physical Android device, actual push delivery, and camera-based QR *decoding* (Linux Chrome has no `BarcodeDetector`; detection is simulated, while generated QR codes are verified by decoding them with OpenCV). See the device checklist in `docs/DIEGIMAS.md` §3.
