/* ============================================================
   Groviglio – procedure.js (0.045)
   Sezione "Procedure": istruzioni scritte da te (es. "Come gestire un reso", "Cosa fare se il pacco è danneggiato")
   che l'assistente AI può leggere per sapere cosa fare. Ogni procedura ha titolo, testo, parole chiave e una spunta
   "visibile all'AI". Sono salvate nelle impostazioni ("procedure"): entrano nel backup e si sincronizzano con Firebase.
   ============================================================ */
import { getImpostazione, setImpostazione } from './db.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let _lista = [];
let _query = '';

export async function leggiProcedure() {
  const v = await getImpostazione('procedure');
  return Array.isArray(v) ? v : [];
}
async function salva() { await setImpostazione('procedure', _lista); }

export async function renderProcedure() {
  const box = document.getElementById('procedure-container'); if (!box) return;
  _lista = await leggiProcedure();
  const q = _query.trim().toLowerCase();
  const vis = _lista.filter(p => !q || (p.titolo + ' ' + p.testo + ' ' + (p.tag || []).join(' ')).toLowerCase().includes(q))
    .sort((a, b) => a.titolo.localeCompare(b.titolo, 'it'));
  const nAI = _lista.filter(p => p.aiVisibile).length;
  box.innerHTML = `<div class="pr-pagina">
    <div class="pr-testa"><div><h2 class="pr-titolo">📘 Procedure</h2>
      <p class="pr-sotto">Istruzioni che l'assistente AI può leggere per sapere cosa fare. ${nAI} su ${_lista.length} visibili all'AI.</p></div>
      <button type="button" class="btn btn-primary" id="pr-nuova">＋ Nuova procedura</button></div>
    <input class="form-input pr-cerca" id="pr-cerca" placeholder="Cerca nelle procedure…" value="${esc(_query)}">
    ${vis.length ? vis.map(p => `<article class="pr-card" data-id="${esc(p.id)}">
        <div class="pr-card-testa"><strong>${esc(p.titolo)}</strong>
          <span class="pr-ai ${p.aiVisibile ? 'on' : ''}" title="${p.aiVisibile ? 'L\'AI può leggerla' : 'Non visibile all\'AI'}">${p.aiVisibile ? '🤖 visibile all\'AI' : '🔒 solo tua'}</span></div>
        ${(p.tag || []).length ? `<div class="pr-tag">${p.tag.map(t => `<span class="pr-chip">${esc(t)}</span>`).join('')}</div>` : ''}
        <div class="pr-anteprima">${esc((p.testo || '').slice(0, 220))}${(p.testo || '').length > 220 ? '…' : ''}</div></article>`).join('')
      : `<div class="pr-vuoto">${_lista.length ? 'Nessuna procedura corrisponde alla ricerca.' : 'Non hai ancora scritto nessuna procedura. Premi “Nuova procedura” per iniziare.'}</div>`}
  </div>`;
  box.querySelector('#pr-nuova').addEventListener('click', () => apriEditor(null));
  box.querySelector('#pr-cerca').addEventListener('input', e => { _query = e.target.value; renderProcedure().then(() => { const c = document.getElementById('pr-cerca'); c?.focus(); c?.setSelectionRange(c.value.length, c.value.length); }); });
  box.querySelectorAll('.pr-card').forEach(c => c.addEventListener('click', () => apriEditor(c.dataset.id)));
}

function apriEditor(id) {
  const p = id ? _lista.find(x => x.id === id) : null;
  const ov = document.createElement('div'); ov.className = 'rac-overlay';
  ov.innerHTML = `<div class="rac-modale" role="dialog" aria-modal="true" style="max-width:760px">
    <div class="rac-m-testa"><input class="rac-m-titolo" id="pr-t" value="${esc(p?.titolo || '')}" placeholder="Titolo (es. Come gestire un reso)" aria-label="Titolo"><button type="button" class="btn btn-ghost" data-x aria-label="Chiudi">✕</button></div>
    <div class="rac-m-corpo">
      <label class="rac-f-nome">Procedura (cosa fare, passo per passo)</label>
      <textarea class="form-input tk-desc" id="pr-testo" rows="14" placeholder="1. Controlla il numero d'ordine…&#10;2. …">${esc(p?.testo || '')}</textarea>
      <label class="rac-f-nome" style="margin-top:12px">Parole chiave (separate da virgola: servono all'AI per capire quando usarla)</label>
      <input class="form-input" id="pr-tag" value="${esc((p?.tag || []).join(', '))}" placeholder="reso, rimborso, reclamo">
      <label class="rac-f-check" style="margin-top:12px"><input type="checkbox" id="pr-ai" ${!p || p.aiVisibile ? 'checked' : ''}> 🤖 Visibile all'assistente AI</label>
    </div>
    <div class="rac-m-piede">${p ? '<button type="button" class="btn btn-danger" id="pr-del">🗑️ Elimina</button>' : ''}<span style="flex:1"></span>
      <button type="button" class="btn btn-secondary" data-x>Annulla</button><button type="button" class="btn btn-primary" id="pr-salva">Salva</button></div></div>`;
  document.body.appendChild(ov);
  const chiudi = () => ov.remove();
  ov.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', chiudi));
  ov.addEventListener('mousedown', e => { if (e.target === ov) chiudi(); });
  ov.querySelector('#pr-t').focus();
  ov.querySelector('#pr-salva').addEventListener('click', async () => {
    const titolo = ov.querySelector('#pr-t').value.trim();
    if (!titolo) { ov.querySelector('#pr-t').focus(); return; }
    const voce = { id: p?.id || crypto.randomUUID(), titolo, testo: ov.querySelector('#pr-testo').value,
      tag: ov.querySelector('#pr-tag').value.split(',').map(s => s.trim()).filter(Boolean),
      aiVisibile: ov.querySelector('#pr-ai').checked, updatedAt: new Date().toISOString() };
    _lista = p ? _lista.map(x => x.id === p.id ? voce : x) : [..._lista, voce];
    await salva(); chiudi(); renderProcedure();
  });
  ov.querySelector('#pr-del')?.addEventListener('click', async () => {
    if (!confirm(`Eliminare la procedura “${p.titolo}”?`)) return;
    _lista = _lista.filter(x => x.id !== p.id); await salva(); chiudi(); renderProcedure();
  });
}

/** Testo per l'AI: tutte le procedure con la spunta; se superano il limite, le più pertinenti alla domanda (parole chiave/titolo) vanno per prime */
export async function testoProcedureAI(domanda = '') {
  const vis = (await leggiProcedure()).filter(p => p.aiVisibile && p.testo?.trim());
  if (!vis.length) return '';
  const parole = String(domanda).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3);
  const punti = p => { const t = (p.titolo + ' ' + (p.tag || []).join(' ')).toLowerCase(); return parole.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0); };
  vis.sort((a, b) => punti(b) - punti(a));
  const LIMITE = 7000; let usati = 0; const blocchi = []; const esclusi = [];
  for (const p of vis) {
    const b = `### ${p.titolo}${p.tag?.length ? ` (parole chiave: ${p.tag.join(', ')})` : ''}\n${p.testo.trim()}`;
    if (usati + b.length > LIMITE) { esclusi.push(p.titolo); continue; }
    blocchi.push(b); usati += b.length;
  }
  return `PROCEDURE DELL'UTENTE (seguile quando la richiesta le riguarda e citane il titolo):\n${blocchi.join('\n\n')}` +
    (esclusi.length ? `\n\n(Altre procedure non incluse per spazio: ${esclusi.join('; ')}. Se servono, chiedi all'utente di nominarle.)` : '');
}
