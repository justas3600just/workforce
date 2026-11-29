import { db, storage, userId } from '../api.js';
import { html, render, icon, sheet, toast, confirmSheet, friendlyError, date, fileSize } from '../ui.js';
import { docTypes, docSummary } from '../store.js';

export const MAX_BYTES = 10 * 1024 * 1024;
export const MIME_EXT = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif',
};
const STATE = {
  missing: ['Trūksta', 'missing'], pending: ['Laukia peržiūros', 'wait'], approved: ['Patvirtinta', 'ok'], rejected: ['Atmesta', 'bad'],
};

/** Atidaro privatų failą per trumpalaikę (60 s) pasirašytą nuorodą. */
export async function openPrivateFile(path) {
  const w = window.open('', '_blank'); // atidaroma iškart (paspaudimo metu), kad naršyklė neblokuotų
  try {
    const url = await storage.signedUrl('documents', path, 60);
    if (w) { w.opener = null; w.location.href = url; } else location.assign(url);
  } catch (e) {
    w?.close();
    toast(friendlyError(e), { tone: 'bad' });
  }
}

export async function documents({ main, profile }) {
  const types = await docTypes();
  let docs = [];

  async function load() {
    docs = await db.select('documents', `select=*&user_id=eq.${userId()}&order=created_at.desc`);
    draw();
  }

  function draw() {
    const sum = docSummary(types, docs);
    const required = sum.filter((s) => s.type.required);
    const optional = sum.filter((s) => !s.type.required);
    const done = required.filter((s) => s.state === 'approved').length;

    const row = (s) => {
      const [label, tone] = STATE[s.state];
      return html`
        <button class="row" type="button" data-type="${s.type.id}">
          <span class="lead">${icon('docs')}</span>
          <div class="grow"><div class="primary-text">${s.type.name}</div>
            <div class="secondary-text">${s.state === 'rejected' && s.latest?.rejection_reason ? `Priežastis: ${s.latest.rejection_reason}` : s.latest ? `${s.latest.file_name}, ${date(s.latest.created_at)}` : (s.type.description || 'Neįkelta')}</div></div>
          <span class="chip ${tone}">${label}</span>
        </button>`;
    };

    render(main, html`
      <div class="board">
        <div class="label">Privalomi dokumentai</div>
        <div class="big num">${done}/${required.length}</div>
        <div class="where">${done === required.length ? 'Visi privalomi dokumentai patvirtinti' : 'Įkelkite trūkstamus dokumentus'}</div>
      </div>
      <button class="btn primary block upload-btn" type="button" data-upload>${icon('upload')}Įkelti dokumentą</button>
      <h2 class="section-title">Privalomi</h2>
      <div class="list">${required.map(row)}</div>
      <h2 class="section-title">Kiti dokumentai</h2>
      <div class="list">${optional.map(row)}</div>
      <p class="subtle small section-title">${icon('lock', 'inline-ico')} Dokumentus mato tik jūs ir administratorius. Failai telefone nesaugomi.</p>`);

    main.querySelector('[data-upload]').addEventListener('click', () => uploadSheet());
    main.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => typeSheet(Number(b.dataset.type))));
  }

  function typeSheet(typeId) {
    const s = docSummary(types, docs).find((x) => x.type.id === typeId);
    sheet(html`
      <h2>${s.type.name}</h2>
      ${s.type.description ? html`<p class="subtle sheet-text">${s.type.description}</p>` : ''}
      ${s.docs.length ? html`<div class="list">${s.docs.map((d) => html`
        <div class="row">
          <div class="grow"><div class="primary-text">${d.file_name}</div>
            <div class="secondary-text">${date(d.created_at)}, ${fileSize(d.size_bytes)}${d.rejection_reason ? `. Priežastis: ${d.rejection_reason}` : ''}</div></div>
          <span class="chip ${STATE[d.status][1]}">${STATE[d.status][0]}</span>
        </div>
        <div class="row-actions">
          <button class="btn small secondary" type="button" data-view="${d.file_path}">${icon('eye')}Peržiūrėti</button>
          ${d.status === 'pending' ? html`<button class="btn small secondary" type="button" data-del="${d.id}">${icon('trash')}Pašalinti</button>` : ''}
        </div>`)}</div>` : html`<div class="empty">${icon('docs')}<strong>Dokumentas neįkeltas</strong></div>`}
      <div class="stack sheet-foot">
        ${s.state !== 'approved' && s.state !== 'pending' ? html`<button class="btn primary block" type="button" data-up>${icon('upload')}Įkelti</button>` : ''}
        <button class="btn secondary block" type="button" data-close>Uždaryti</button>
      </div>`, {
      label: s.type.name,
      onMount(box, close) {
        box.querySelector('[data-up]')?.addEventListener('click', () => { close(); uploadSheet(typeId); });
        box.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => openPrivateFile(b.dataset.view)));
        box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
          const d = docs.find((x) => x.id === b.dataset.del);
          close();
          if (!(await confirmSheet({ title: 'Pašalinti dokumentą?', body: d.file_name, confirm: 'Pašalinti', tone: 'danger' }))) return;
          try {
            await db.remove('documents', `id=eq.${d.id}`);
            await storage.remove('documents', [d.file_path]).catch(() => {});
            toast('Dokumentas pašalintas.');
            await load();
          } catch (e) { toast(friendlyError(e), { tone: 'bad' }); }
        }));
      },
    });
  }

  function uploadSheet(presetType) {
    if (profile.status !== 'approved' && profile.status !== 'pending') return;
    sheet(html`
      <h2>Įkelti dokumentą</h2>
      <form class="stack" novalidate>
        <div class="field"><label for="dtype">Dokumento tipas</label>
          <select class="input" id="dtype" name="type" required>
            <option value="">Pasirinkite…</option>
            ${types.map((t) => html`<option value="${t.id}" ${t.id === presetType ? 'selected' : ''}>${t.name}${t.required ? ' (privalomas)' : ''}</option>`)}
          </select></div>
        <div class="field"><span class="label">Failas</span>
          <label class="btn secondary block file-pick">${icon('camera')}<span data-fname>Nufotografuoti arba pasirinkti failą</span>
            <input class="visually-hidden" type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"></label>
          <span class="hint">PDF arba nuotrauka, iki 10 MB. Nufotografuokite ryškiai, visą lapą.</span></div>
        <progress class="upload-progress" max="1" value="0" hidden></progress>
        <div class="form-error" role="alert" hidden></div>
        <button class="btn primary block" type="submit">${icon('upload')}Įkelti</button>
        <button class="btn ghost block" type="button" data-close>Atšaukti</button>
      </form>`, {
      label: 'Įkelti dokumentą',
      onMount(box, close) {
        const form = box.querySelector('form');
        const fileInput = form.querySelector('input[type=file]');
        const err = form.querySelector('.form-error');
        const prog = form.querySelector('progress');
        fileInput.addEventListener('change', () => {
          const f = fileInput.files[0];
          form.querySelector('[data-fname]').textContent = f ? `${f.name} (${fileSize(f.size)})` : 'Nufotografuoti arba pasirinkti failą';
        });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          err.hidden = true;
          const typeId = Number(form.type.value);
          const f = fileInput.files[0];
          const fail = (m) => { err.textContent = m; err.hidden = false; };
          if (!typeId) return fail('Pasirinkite dokumento tipą.');
          if (!f) return fail('Pasirinkite failą.');
          if (f.size > MAX_BYTES) return fail('Failas per didelis. Didžiausias dydis 10 MB.');
          const ext = MIME_EXT[f.type];
          if (!ext) return fail('Netinkamas formatas. Galima įkelti PDF, JPG, PNG, WEBP arba HEIC.');
          if (!navigator.onLine) return fail('Nėra interneto ryšio.');
          const submitBtn = form.querySelector('button[type=submit]');
          submitBtn.disabled = true;
          prog.hidden = false;
          const path = `${userId()}/${crypto.randomUUID()}.${ext}`;
          try {
            await storage.upload('documents', path, f, (p) => { prog.value = p; });
            try {
              await db.insert('documents', {
                user_id: userId(), doc_type_id: typeId, file_path: path,
                file_name: f.name.slice(0, 200), mime_type: f.type, size_bytes: f.size,
              });
            } catch (dbErr) {
              await storage.remove('documents', [path]).catch(() => {});
              throw dbErr;
            }
            close();
            toast('Dokumentas įkeltas. Administratorius jį peržiūrės.');
            await load();
          } catch (ex) {
            submitBtn.disabled = false;
            prog.hidden = true;
            fail(friendlyError(ex));
          }
        });
      },
    });
  }

  await load();
}
