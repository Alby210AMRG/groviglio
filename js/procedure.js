/* ============================================================
   Groviglio – procedure.js (0.045)
   Sezione "Procedure": istruzioni scritte da te (es. "Come gestire un reso", "Cosa fare se il pacco è danneggiato")
   che l'assistente AI può leggere per sapere cosa fare. Ogni procedura ha titolo, testo, parole chiave e una spunta
   "visibile all'AI". Sono salvate nelle impostazioni ("procedure"): entrano nel backup e si sincronizzano con Firebase.
   ============================================================ */
import { getImpostazione, setImpostazione } from './db.js';
import { codiceBreve } from './apri.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Markdown → HTML, ripulito: tolgo script, iframe e gestori di eventi (le procedure sono tue, ma si sincronizzano e sono testo libero) */
export function mdSicuro(testo) {
  const grezzo = window.marked ? window.marked.parse(String(testo || ''), { breaks: true }) : esc(testo).replace(/\n/g, '<br>');
  const doc = new DOMParser().parseFromString(`<div>${grezzo}</div>`, 'text/html');
  doc.querySelectorAll('script,iframe,object,embed,style,link,meta,form').forEach(n => n.remove());
  doc.querySelectorAll('*').forEach(n => {
    for (const a of [...n.attributes]) {
      if (/^on/i.test(a.name) || (/^(href|src|xlink:href)$/i.test(a.name) && /^\s*(javascript|data):/i.test(a.value) && !(a.name === 'src' && /^data:image\//i.test(a.value)))) n.removeAttribute(a.name);
    }
    if (n.tagName === 'A') {
      const m = /^\s*groviglio:\/\/#?([0-9a-f]{4,12})\s*$/i.exec(n.getAttribute('href') || '');
      if (m) {   // link a un elemento o a una procedura: diventa un bottone che li apre (vedi apri.js)
        n.setAttribute('href', '#'); n.removeAttribute('target'); n.removeAttribute('rel');
        n.className = 'gv-btn'; n.setAttribute('data-gv', m[1].toLowerCase()); n.setAttribute('role', 'button');
        if (!n.textContent.trim()) n.setAttribute('data-gv-vuoto', '1');
      } else { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
    }
  });
  // Se l'AI scrive solo il codice "[#abc123]" senza link, lo trasformo comunque in un bottone
  const w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT); const daSost = [];
  for (let t = w.nextNode(); t; t = w.nextNode()) { if (!t.parentElement?.closest('a, code, pre') && /\[#[0-9a-f]{6}\]/i.test(t.nodeValue)) daSost.push(t); }
  for (const t of daSost) {
    const frag = doc.createDocumentFragment();
    t.nodeValue.split(/(\[#[0-9a-f]{6}\])/i).forEach(parte => {
      const m = /^\[#([0-9a-f]{6})\]$/i.exec(parte);
      if (!m) { if (parte) frag.appendChild(doc.createTextNode(parte)); return; }
      const a = doc.createElement('a'); a.className = 'gv-btn'; a.setAttribute('href', '#'); a.setAttribute('role', 'button');
      a.setAttribute('data-gv', m[1].toLowerCase()); a.setAttribute('data-gv-vuoto', '1'); a.textContent = 'apri'; frag.appendChild(a);
    });
    t.parentNode.replaceChild(frag, t);
  }
  return doc.body.firstChild.innerHTML;
}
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
    ${vis.length ? `<div class="pr-griglia">${vis.map(p => {
        const righe = (p.testo || '').split('\n').filter(r => r.trim());
        const passi = righe.filter(r => /^\s*(\d+[.)]|[-*]\s+\[[ xX]\]|[-*]\s)/.test(r)).length;
        const parole = (p.testo || '').trim().split(/\s+/).filter(Boolean).length;
        const data = p.updatedAt ? new Date(p.updatedAt).toLocaleDateString('it-IT') : '';
        return `<article class="pr-card pr-doc" data-id="${esc(p.id)}" tabindex="0" role="button" aria-label="Apri ${esc(p.titolo)}">
        <div class="pr-doc-banda"><span class="pr-doc-ico">📄</span><span class="pr-ai ${p.aiVisibile ? 'on' : ''}" title="${p.aiVisibile ? 'L\'AI può leggerla' : 'Non visibile all\'AI'}">${p.aiVisibile ? '🤖 AI' : '🔒'}</span></div>
        <h3 class="pr-doc-titolo">${esc(p.titolo)}</h3>
        ${(p.tag || []).length ? `<div class="pr-tag">${p.tag.map(t => `<span class="pr-chip">${esc(t)}</span>`).join('')}</div>` : ''}
        <div class="pr-anteprima pr-md">${mdSicuro((p.testo || '').slice(0, 500))}</div>
        <div class="pr-doc-piede"><span>${passi ? `${passi} ${passi === 1 ? 'passo' : 'passi'}` : `${parole} parole`}</span><span>${data}</span></div></article>`;
      }).join('')}</div>`
      : `<div class="pr-vuoto">${_lista.length ? 'Nessuna procedura corrisponde alla ricerca.' : 'Non hai ancora scritto nessuna procedura. Premi “Nuova procedura” per iniziare.'}</div>`}
  </div>`;
  box.querySelector('#pr-nuova').addEventListener('click', () => apriEditor(null));
  box.querySelector('#pr-cerca').addEventListener('input', e => { _query = e.target.value; renderProcedure().then(() => { const c = document.getElementById('pr-cerca'); c?.focus(); c?.setSelectionRange(c.value.length, c.value.length); }); });
  box.querySelectorAll('.pr-card').forEach(c => {
    c.addEventListener('click', () => apriEditor(c.dataset.id));
    c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); apriEditor(c.dataset.id); } });
  });
}

/** Apre una procedura dall'esterno (es. dal bottone di Tic): in anteprima, come quando la apri dall'elenco */
export async function apriProcedura(id) {
  _lista = await leggiProcedure();
  if (!_lista.some(x => x.id === id)) return false;
  apriEditor(id); return true;
}

function apriEditor(id) {
  const p = id ? _lista.find(x => x.id === id) : null;
  const ov = document.createElement('div'); ov.className = 'rac-overlay';
  ov.innerHTML = `<div class="rac-modale" role="dialog" aria-modal="true" style="max-width:760px">
    <div class="rac-m-testa"><input class="rac-m-titolo" id="pr-t" value="${esc(p?.titolo || '')}" placeholder="Titolo (es. Come gestire un reso)" aria-label="Titolo"><button type="button" class="btn btn-ghost" data-x aria-label="Chiudi">✕</button></div>
    <div class="rac-m-corpo">
      <div class="pr-schede" role="tablist"><button type="button" class="pr-scheda attiva" data-sc="scrivi" role="tab">✏️ Scrivi</button><button type="button" class="pr-scheda" data-sc="vedi" role="tab">👁️ Anteprima</button>
        <span class="pr-aiuto" title="Markdown: # Titolo, ## Sottotitolo, **grassetto**, *corsivo*, - elenco, 1. elenco numerato, - [ ] lista di controllo, [testo](indirizzo), > citazione, \`codice\`">Markdown ❔</span></div>
      <textarea class="form-input tk-desc" id="pr-testo" rows="14" placeholder="## Come gestire un reso&#10;1. Controlla il numero d'ordine&#10;2. Chiedi le foto&#10;- [ ] Rimborso fatto">${esc(p?.testo || '')}</textarea>
      <div class="pr-md pr-vedi" id="pr-vedi" hidden></div>
      <label class="rac-f-nome" style="margin-top:12px">Parole chiave (separate da virgola: servono all'AI per capire quando usarla)</label>
      <input class="form-input" id="pr-tag" value="${esc((p?.tag || []).join(', '))}" placeholder="reso, rimborso, reclamo">
      <label class="rac-f-check" style="margin-top:12px"><input type="checkbox" id="pr-ai" ${!p || p.aiVisibile ? 'checked' : ''}> 🤖 Visibile all'assistente AI</label>
      <label class="rac-f-nome" style="margin-top:12px">📁 Progetti e macroprogetti a cui serve</label>
      <div class="pr-progetti" id="pr-progetti"></div>
    </div>
    <div class="rac-m-piede">${p ? '<button type="button" class="btn btn-danger" id="pr-del">🗑️ Elimina</button>' : ''}<span style="flex:1"></span>
      <button type="button" class="btn btn-secondary" data-x>Annulla</button><button type="button" class="btn btn-primary" id="pr-salva">Salva</button></div></div>`;
  document.body.appendChild(ov);
  const chiudi = () => ov.remove();
  ov.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', chiudi));
  ov.addEventListener('mousedown', e => { if (e.target === ov) chiudi(); });
  if (!p) ov.querySelector('#pr-t').focus();
  ov.querySelectorAll('.pr-scheda').forEach(b => b.addEventListener('click', () => {
    const vedi = b.dataset.sc === 'vedi';
    ov.querySelectorAll('.pr-scheda').forEach(x => x.classList.toggle('attiva', x === b));
    const ta = ov.querySelector('#pr-testo'), pv = ov.querySelector('#pr-vedi');
    if (vedi) pv.innerHTML = mdSicuro(ta.value) || '<em>Niente da mostrare.</em>';
    ta.hidden = vedi; pv.hidden = !vedi;
    if (!vedi) ta.focus();
  }));
  // Una procedura già salvata si apre in anteprima (formattata); “Scrivi” per modificarla
  if (p) ov.querySelector('.pr-scheda[data-sc="vedi"]').click();
  // Progetti collegati (nel Cervello la procedura si unisce ai suoi progetti)
  let progetti = [...(p?.progetti || [])];
  (async () => {
    const tutti = (await (await import('./db.js')).getElementiTutti()).filter(e => (e.tipo === 'macroprogetto' || e.tipo === 'progetto') && !e.raccoltaId)
      .sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'macroprogetto' ? -1 : 1) || String(a.titolo).localeCompare(String(b.titolo), 'it'));
    const per = new Map(tutti.map(e => [e.id, e])); const box = ov.querySelector('#pr-progetti');
    const disegna = () => {
      box.innerHTML = `${progetti.map(i => per.get(i)).filter(Boolean).map(e => `<span class="col-chip"><span>${e.tipo === 'macroprogetto' ? '🏛️' : '📁'} ${esc(e.titolo)}</span><button type="button" class="col-x" data-i="${esc(e.id)}" title="Scollega">✕</button></span>`).join('')}
        <select class="form-select" id="pr-prog-add"><option value="">＋ Collega a un progetto…</option>${tutti.filter(e => !progetti.includes(e.id)).map(e => `<option value="${esc(e.id)}">${e.tipo === 'macroprogetto' ? '🏛️' : '📁'} ${esc(e.titolo)}</option>`).join('')}</select>`;
      box.querySelectorAll('.col-x').forEach(b => b.onclick = () => { progetti = progetti.filter(i => i !== b.dataset.i); disegna(); });
      box.querySelector('#pr-prog-add').onchange = e => { if (e.target.value) { progetti.push(e.target.value); disegna(); } };
    };
    disegna();
  })();
  ov.querySelector('#pr-salva').addEventListener('click', async () => {
    const titolo = ov.querySelector('#pr-t').value.trim();
    if (!titolo) { ov.querySelector('#pr-t').focus(); return; }
    const voce = { id: p?.id || crypto.randomUUID(), titolo, testo: ov.querySelector('#pr-testo').value,
      tag: ov.querySelector('#pr-tag').value.split(',').map(s => s.trim()).filter(Boolean),
      aiVisibile: ov.querySelector('#pr-ai').checked, progetti, updatedAt: new Date().toISOString() };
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
    const b = `### ${p.titolo} [#${codiceBreve(p.id)}]${p.tag?.length ? ` (parole chiave: ${p.tag.join(', ')})` : ''}\n${p.testo.trim()}`;
    if (usati + b.length > LIMITE) { esclusi.push(p.titolo); continue; }
    blocchi.push(b); usati += b.length;
  }
  return `PROCEDURE DELL'UTENTE (seguile quando la richiesta le riguarda e citane il titolo):\n${blocchi.join('\n\n')}` +
    (esclusi.length ? `\n\n(Altre procedure non incluse per spazio: ${esclusi.join('; ')}. Se servono, chiedi all'utente di nominarle.)` : '');
}
