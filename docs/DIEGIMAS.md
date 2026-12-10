# WORKFORCE — diegimo instrukcijos

Šiame dokumente:

1. [Darbuotojams: kaip įdiegti programėlę telefone ir kompiuteryje](#1-darbuotojams-kaip-įdiegti-programėlę)
2. [Administratoriui: kaip paleisti sistemą (Supabase + Vercel)](#2-administratoriui-sistemos-paleidimas)
3. [Patikrinimas tikruose įrenginiuose prieš pristatant darbuotojams](#3-patikrinimas-tikruose-įrenginiuose)

Programėlėje taip pat yra diegimo puslapis: **https://jūsų-domenas.lt/idiegti** — jis automatiškai parodo instrukciją pagal telefoną.

---

## 1. Darbuotojams: kaip įdiegti programėlę

> Programėlės nereikia ieškoti App Store ar Google Play. Ji įdiegiama tiesiai iš naršyklės ir veikia kaip įprasta programėlė: turi savo piktogramą, atsidaro per visą ekraną, be naršyklės juostų.

### iPhone ir iPad

1. Atidarykite programėlės nuorodą naršyklėje **Safari**.
2. Bakstelėkite **Bendrinti** (*Share*) — kvadratėlis su rodykle į viršų, ekrano apačioje (iPad — viršuje).
3. Pasirinkite **Įtraukti į pradžios ekraną** (*Add to Home Screen*). Jei punkto nematote, slinkite meniu žemyn.
4. Bakstelėkite **Pridėti** (*Add*).

Pradžios ekrane atsiras **WORKFORCE** piktograma. Visada atidarykite programėlę iš jos.

- Jei nuorodą atidarėte Facebook, Messenger ar Instagram programėlėje — nukopijuokite ją ir atidarykite Safari.
- Pranešimai iPhone veikia tik **įdiegtoje** programėlėje ir tik nuo **iOS 16.4**. Įdiegę atidarykite WORKFORCE → *Profilis* → įjunkite *Push pranešimai*.

### Android

1. Atidarykite programėlės nuorodą naršyklėje **Chrome**.
2. Pasirinkite **Įdiegti programą** (*Install app*) arba **Pridėti prie pagrindinio ekrano** (*Add to Home screen*). Šie punktai yra meniu **⋮** viršuje dešinėje. Programėlės puslapyje „Įdiegti programėlę“ taip pat yra mygtukas **Įdiegti WORKFORCE**.
3. Patvirtinkite diegimą paspausdami **Įdiegti** (*Install*).

Programėlė atsiras pradžios ekrane ir programų sąraše. Samsung Internet naršyklėje: meniu **≡** → **Pridėti puslapį prie** → **Pradžios ekranas**.

### Windows (Microsoft Edge arba Google Chrome)

1. Atidarykite programėlės nuorodą **Edge** arba **Chrome** naršyklėje.
2. Adreso juostos dešinėje spustelėkite diegimo piktogramą (monitorius su rodykle) arba programėlės puslapyje „Įdiegti programėlę“ paspauskite **Įdiegti WORKFORCE**.
3. Jei piktogramos nėra: Edge meniu **⋯** → **Programos** → **Įdiegti šią svetainę kaip programą**; Chrome meniu **⋮** → **Perduoti, išsaugoti ir bendrinti** → **Įdiegti puslapį kaip programą** (*Cast, save and share → Install page as app*).
4. Spustelėkite **Įdiegti**.

WORKFORCE atsiras meniu **Pradėti**; ją galima prisegti prie užduočių juostos.

### macOS

- **Safari** (macOS Sonoma 14 ar naujesnė): meniu juostoje **Failas** → **Įtraukti į Doką** (*File → Add to Dock*) → **Pridėti**.
- **Chrome / Edge**: adreso juostoje spustelėkite diegimo piktogramą → **Įdiegti**.

WORKFORCE atsiras Doke ir aplanke „Programos“, atsidarys atskirame lange.

### Kaip registruoti darbo laiką

1. Atidarykite WORKFORCE ir paspauskite **Registruoti atvykimą** (arba apačioje **QR registracija**).
2. Pirmą kartą programėlė paaiškins, kam reikia kameros, ir paprašys leidimo — pasirinkite **Leisti**.
3. Nukreipkite kamerą į darbo vietoje pakabintą QR kodą. Atsiras žalias patvirtinimo ekranas su laiku.
4. Išeidami nuskaitykite tą patį kodą — bus užregistruotas išvykimas ir parodytas išdirbtas laikas.
5. Kiekvienas atvykimas ir išvykimas iškart nueina **projekto vadovui patvirtinti**. Kol jis nepatvirtina, įrašas pažymėtas „Laukia patvirtinimo“. Jei vadovas įrašą atmes, gausite pranešimą su priežastimi.
6. **Darbo istorija → Savaitė** rodo kiekvieną dieną (pirmadienis–penktadienis) su tiksliu laiku valandomis ir minutėmis, o apačioje — savaitės suvestinę. Penktadienį 17:00 kiekvienas darbuotojas gauna savaitės suvestinę pranešimu.

Jei kamera neveikia, paspauskite **Įvesti kodą ranka** ir įveskite 8 simbolių kodą, atspausdintą po QR kodu.
Registracijai **būtinas internetas** — be ryšio laikas neregistruojamas ir neišsaugomas telefone.

**Kamera užblokuota?**
- *iPhone:* Nustatymai → Safari → Kamera → **Klausti** arba **Leisti**, tada iš naujo atidarykite WORKFORCE.
- *Android:* Chrome → ⋮ → Nustatymai → Svetainės nustatymai → Kamera → raskite svetainę → **Leisti**.

---

## 2. Administratoriui: sistemos paleidimas

Reikia: [Supabase](https://supabase.com) projekto, [Vercel](https://vercel.com) paskyros, GitHub saugyklos su šiuo kodu. Node.js 18+ (tik VAPID raktams sugeneruoti).

### 2.1. Supabase duomenų bazė

1. Sukurkite Supabase projektą (regionas: **Frankfurt (eu-central-1)** — duomenys lieka ES).
2. **SQL Editor** → įklijuokite ir paleiskite `supabase/migrations/20261129000000_init.sql`.
   Sukuriamos lentelės, RLS taisyklės, privati saugykla `documents` ir funkcijos.
3. Ta pačia tvarka paleiskite (kiekvieną atskirai, po vieną):
   - `supabase/migrations/20261203000000_manager_role.sql` — nauja rolė „Projekto vadovas“;
   - `supabase/migrations/20261203000100_attendance_approval.sql` — atvykimų/išvykimų tvirtinimas, savaitės žiniaraštis, savaitės suvestinės.
   - `supabase/migrations/20261211000000_manager_workplaces.sql` — projekto vadovas mato objektų QR kodus.
   Senesni lankomumo įrašai automatiškai pažymimi kaip patvirtinti. Migracijas galima paleisti pakartotinai — nieko nesugadins.
4. (Rekomenduojama) **Database → Extensions** → įjunkite `pg_cron`, tada paleiskite `supabase/migrations/20261129000100_cron.sql` (kasdien 09:00 priminimas apie trūkstamus dokumentus) ir `supabase/migrations/20261203000200_weekly_summary_cron.sql` (penktadienį apie 17:00 Lietuvos laiku savaitės suvestinė darbuotojams ir vadovams).
4. **Project Settings → API**: nusikopijuokite **Project URL** ir **anon public** raktą.
   ⚠️ **service_role** rakto niekada nedėkite į Vercel aplinkos kintamuosius — build tai patikrina ir sustabdo.

### 2.2. Supabase autentifikacija

**Authentication → URL Configuration**:
- **Site URL**: `https://jūsų-domenas.lt`
- **Redirect URLs**: `https://jūsų-domenas.lt/prisijungti` ir `https://jūsų-domenas.lt/naujas-slaptazodis`

**Authentication → Providers → Email**: palikite įjungtą *Confirm email*. **Authentication → Policies / Passwords**: minimalus slaptažodžio ilgis **8**, įjunkite *Leaked password protection* (jei planas leidžia).
**Authentication → Sessions**: palikite *Refresh token rotation* įjungtą; JWT galiojimas — 3600 s.
(Pasirinktinai) **Authentication → Email Templates** išverskite laiškus į lietuvių kalbą.

### 2.3. Push pranešimai

1. Sugeneruokite VAPID raktus kompiuteryje:
   ```bash
   npx web-push generate-vapid-keys
   ```
2. Įdiekite Edge funkciją ir nustatykite paslaptis ([Supabase CLI](https://supabase.com/docs/guides/cli)):
   ```bash
   supabase link --project-ref <projekto-ref>
   supabase secrets set VAPID_PUBLIC_KEY=<viešas> VAPID_PRIVATE_KEY=<privatus> \
     VAPID_SUBJECT=mailto:it@jūsų-įmonė.lt PUSH_WEBHOOK_SECRET=<ilga-atsitiktinė-eilutė>
   supabase functions deploy send-push --no-verify-jwt
   ```
   (`--no-verify-jwt`, nes funkciją saugo `PUSH_WEBHOOK_SECRET` antraštė.)
3. **Database → Webhooks → Create a new hook**:
   - Table: `notifications`, Events: **Insert**
   - Type: **Supabase Edge Functions** → `send-push`
   - HTTP Headers: `x-webhook-secret` = ta pati `PUSH_WEBHOOK_SECRET` reikšmė

Pranešimai siunčiami automatiškai, kai: patvirtinama / atmetama paskyra, patvirtinamas / atmetamas dokumentas, trūksta privalomų dokumentų, administratorius pakeičia lankomumo įrašą, vadovas atmeta atvykimą/išvykimą, penktadienio savaitės suvestinė. Projekto vadovai gauna pranešimą apie kiekvieną atvykimą ir išvykimą. Administratoriai gauna pranešimus apie naujas paskyras ir dokumentus.

### 2.4. Vercel

1. **Add New → Project** → importuokite GitHub saugyklą. *Framework Preset*: **Other** (nustatymai paimami iš `vercel.json`).
2. **Settings → Environment Variables** (Production ir Preview):

   | Kintamasis | Reikšmė |
   |---|---|
   | `SUPABASE_URL` | `https://xxxx.supabase.co` |
   | `SUPABASE_ANON_KEY` | anon public raktas |
   | `VAPID_PUBLIC_KEY` | viešasis VAPID raktas (be jo push pranešimai išjungti) |

3. **Deploy**. Build įdiegia `jsqr` (QR atpažinimas iPhone Safari), sugeneruoja `env.js` ir service worker versiją.
4. **Settings → Domains** — pridėkite savo domeną. HTTPS sertifikatą Vercel suteikia automatiškai; PWA veikia **tik per HTTPS**.

Jei Supabase naudojate su nuosavu domenu (ne `*.supabase.co`), papildykite `connect-src` ir `img-src` `vercel.json` faile.

### 2.5. Pirmasis administratorius

1. Užsiregistruokite programėlėje (**Sukurti paskyrą**) ir patvirtinkite el. paštą.
2. Supabase **SQL Editor**:
   ```sql
   update public.profiles set role = 'admin', status = 'approved'
   where email = 'jusu@el.pastas.lt';
   ```
3. Atsijunkite ir prisijunkite iš naujo — atsidarys administravimo skydelis (Apžvalga, Tvirtinti, Savaitė, Darbuotojai, Dokumentai).

### 2.5a. Projekto vadovas

Programėlėje: *Darbuotojai → Aktyvūs → pasirinkite žmogų → Rolė programėlėje → **Projekto vadovas***. Arba SQL:
```sql
update public.profiles set role = 'manager' where email = 'vadovo@el.pastas.lt';
```
Projekto vadovas:
- gauna pranešimą apie kiekvieną atvykimą ir išvykimą ir patvirtina jį lange **Tvirtinti** (vienu paspaudimu, arba „Patvirtinti visus“); gali atmesti su priežastimi arba pataisyti laiką;
- mato **Savaitės žiniaraštį**: visi darbuotojai × Pr–Pn, tikslios valandos ir minutės, savaitės suma, CSV (Excel) ir spausdinimas;
- negali tvirtinti savo paties įrašų (juos tvirtina administratorius);
- mato objektų QR kodus (meniu **Objekto QR**): gali parodyti kodą darbuotojams per visą savo telefono ar planšetės ekraną arba atspausdinti plakatą. Kurti, redaguoti ir keisti QR kodus gali tik administratorius (reikia migracijos `20261211000000_manager_workplaces.sql`);
- pats taip pat registruojasi QR kodu (meniu „Registruotis“ ir „Mano laikas“).

### 2.6. Darbo vietų QR kodai

1. *Objektai* → **Naujas objektas** → įveskite pavadinimą ir adresą.
2. (Pasirinktinai) įjunkite **Tikrinti vietą** — registruotis bus galima tik esant objekto zonoje (GPS). Būdami objekte paspauskite **Naudoti mano dabartinę vietą**.
3. Atidarykite objektą → **Spausdinti plakatą** → pakabinkite prie įėjimo.
4. Jei QR kodas buvo nufotografuotas ar išplatintas — **Pakeisti QR kodą**: senasis iškart nustoja veikti.

### 2.7. Vietinis paleidimas ir testai (kūrėjams)

```bash
npm install
cp .env.example .env          # įrašykite Supabase reikšmes
npm run dev                   # http://localhost:4173

npm run test:db               # 41 saugumo/RLS testas (reikia Postgres 15+)
npm run test:e2e              # naršyklės testai su bandomuoju Supabase (Playwright + Chrome)
xvfb-run npm run test:install # tikras PWA įdiegimas Chrome lange
```

---

## 3. Patikrinimas tikruose įrenginiuose

Automatiniai testai patikrina Chrome diegimą (įdiegimas, atidarymas atskirame lange, spartieji veiksmai, pašalinimas), tačiau prieš pristatant darbuotojams patikrinkite rankiniu būdu:

| Įrenginys | Patikrinti |
|---|---|
| iPhone (iOS 16.4+, Safari) | Įtraukti į pradžios ekraną → piktograma ir pavadinimas WORKFORCE → atsidaro be Safari juostų, rodomas paleidimo ekranas → QR nuskaitymas → pranešimų įjungimas Profilyje → testinis pranešimas |
| Android (Chrome) | „Įdiegti programą“ → piktograma programų sąraše → ilgas paspaudimas ant piktogramos rodo „QR registracija“, „Darbo istorija“, „Dokumentai“ → QR nuskaitymas su žibintuvėliu → pranešimas |
| Windows (Edge) | Įdiegimas iš adreso juostos → programa meniu Pradėti → administravimo skydelis kompiuterio lange |
| macOS (Safari 17+ / Chrome) | Failas → Įtraukti į Doką → atsidaro atskirame lange |

Testiniam pranešimui SQL Editor:
```sql
select public.notify((select id from profiles where email = 'jusu@el.pastas.lt'),
  'test', 'Bandomasis pranešimas', 'Push pranešimai veikia.', '/');
```
