/* ============================================================
   Groviglio – preferiti.js (0.042)
   • Preferiti: stella ☆/★ nel dettaglio di ticket, task, progetti, note, idee. Elenco nella voce di menu “Preferiti”.
     Impostazione 'preferiti' (lista di id): viaggia con la sincronizzazione Firebase, quindi la ritrovi su ogni tuo dispositivo.
   • Recenti: gli ultimi elementi aperti (voce di menu “Recenti”). Impostazione 'recenti' solo locale ({id, t}), massimo 60.
   Il nome “Storico” resta all'archivio dei ticket vecchi (Impostazioni › Ticket).
   ============================================================ */
import { getImpostazione, setImpostazione, getElementiTutti } from './db.js';
import { apriQualsiasi, iconaDi, tipoDi } from './collegamenti.js';

const K_PREF = 'preferiti', K_REC = 'recenti', MAX_REC = 60;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let _pref = new Set(), _caricato = false, _filtroRec = 'tutti';

async function carica() {
  if (_caricato) return;
  const l = await getImpostazione(K_PREF, []); _pref = new Set(Array.isArray(l) ? l : []); _caricato = true;
}
/** Dopo un aggiornamento dalla sincronizzazione la lista può essere cambiata */
export const ricaricaPreferiti = () => { _caricato = false; return carica(); };
export const isPreferito = id => _pref.has(id);

export async function togglePreferito(id) {
  await carica();
  const ora = !_pref.has(id);
  ora ? _pref.add(id) : _pref.delete(id);
  await setImpostazione(K_PREF, [..._pref]);
  aggiornaStelle();
  return ora;
}

/** Aggiorna tutte le stelle visibili (pulsanti con data-pref-id) */
export function aggiornaStelle(radice = document) {
  radice.querySelectorAll('[data-pref-id]').forEach(b => {
    const fav = _pref.has(b.dataset.prefId);
    b.textContent = fav ? '★' : '☆'; b.classList.toggle('attiva', fav);
    b.title = fav ? 'Togli dai preferiti' : 'Metti nei preferiti'; b.setAttribute('aria-pressed', fav ? 'true' : 'false');
  });
}
/** HTML di una stella (l'aspetto lo mette aggiornaStelle) */
export const stellaHtml = id => `<button type="button" class="btn btn-ghost pref-stella" data-pref-id="${esc(id)}" aria-label="Preferito">☆</button>`;

let _inizializzato = false;
export async function initPreferiti() {
  if (_inizializzato) return; _inizializzato = true;
  await carica();
  document.addEventListener('click', async e => {
    const b = e.target.closest?.('[data-pref-id]'); if (!b) return;
    e.stopPropagation(); e.preventDefault();
    await togglePreferito(b.dataset.prefId);
    if (document.getElementById('view-preferiti')?.classList.contains('active')) renderPreferiti();
  }, true);
}

/* ─── Recenti ─────────────────────────────────────────────── */
export async function registraRecente(el) {
  if (!el?.id || el._bozza) return;
  await carica();
  setTimeout(aggiornaStelle, 0); setTimeout(aggiornaStelle, 250);       // la maschera si disegna in parte dopo l'apertura
  const l = ((await getImpostazione(K_REC, [])) || []).filter(v => v.id !== el.id);
  l.unshift({ id: el.id, t: Date.now() });
  await setImpostazione(K_REC, l.slice(0, MAX_REC));
}

/* ─── Viste ───────────────────────────────────────────────── */
const GRUPPI = [['tutti', 'Tutti'], ['ticket', '🎫 Ticket'], ['task', '✅ Task'], ['progetto', '📁 Progetti'], ['nota', '📝 Note'], ['idea', '💡 Idee']];
const gruppoDi = e => e.raccoltaId ? 'ticket' : e.tipo === 'macroprogetto' ? 'progetto' : e.tipo;
const dataBreve = t => { const d = new Date(t), oggi = new Date(); const g = x => x.toDateString();
  const ieri = new Date(oggi.getTime() - 86400000);
  const ora = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return g(d) === g(oggi) ? `oggi ${ora}` : g(d) === g(ieri) ? `ieri ${ora}` : d.toLocaleDateString('it-IT') + ' ' + ora; };

function riga(e, extra = '') {
  return `<div class="pf-riga" data-id="${esc(e.id)}" tabindex="0">
    <span class="pf-ico">${iconaDi(e)}</span>
    <span class="pf-testo"><span class="pf-titolo">${esc(e.titolo || '(senza titolo)')}${e.completato ? ' <span class="pf-chiuso">✅</span>' : ''}</span>
      <span class="pf-sotto">${esc(tipoDi(e))}${extra ? ' · ' + esc(extra) : ''}</span></span>
    ${stellaHtml(e.id)}</div>`;
}
function collega(cont) {
  cont.querySelectorAll('.pf-riga').forEach(r => {
    const apri = () => apriQualsiasi(r.dataset.id);
    r.addEventListener('click', e => { if (!e.target.closest('[data-pref-id]')) apri(); });
    r.addEventListener('keydown', e => { if (e.key === 'Enter') apri(); });
  });
  aggiornaStelle(cont);
}
const filtri = (attivo, azione) => `<div class="pf-filtri">${GRUPPI.map(([k, l]) => `<button type="button" class="tk-chip${attivo === k ? ' attivo' : ''}" data-${azione}="${k}">${l}</button>`).join('')}</div>`;

export async function renderPreferiti() {
  await carica();
  const cont = document.getElementById('preferiti-container'); if (!cont) return;
  const tutti = new Map((await getElementiTutti()).map(e => [e.id, e]));
  let lista = [..._pref].map(id => tutti.get(id)).filter(Boolean);
  const racc = (await getImpostazione('raccolte', [])) || [];
  const nomeRacc = e => racc.find(r => r.id === e.raccoltaId)?.nome || '';
  lista.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const f = renderPreferiti._f || 'tutti';
  const vis = lista.filter(e => f === 'tutti' || gruppoDi(e) === f);
  cont.innerHTML = `<div class="pf-wrap"><div class="pf-testa"><h2>★ Preferiti</h2><span class="rac-m-info">${lista.length} elementi</span></div>
    ${lista.length ? filtri(f, 'pf') : ''}
    <div class="pf-lista">${vis.map(e => riga(e, nomeRacc(e))).join('') || `<div class="rac-pop-vuoto">${lista.length ? 'Nessun preferito di questo tipo.' : 'Nessun preferito. Apri un ticket, un task, un progetto o una nota e premi la stella ☆ in alto.'}</div>`}</div></div>`;
  cont.querySelectorAll('[data-pf]').forEach(b => b.onclick = () => { renderPreferiti._f = b.dataset.pf; renderPreferiti(); });
  collega(cont);
}

export async function renderRecenti() {
  await carica();
  const cont = document.getElementById('recenti-container'); if (!cont) return;
  const tutti = new Map((await getElementiTutti()).map(e => [e.id, e]));
  const rec = ((await getImpostazione(K_REC, [])) || []).map(v => ({ ...v, e: tutti.get(v.id) })).filter(v => v.e);
  const racc = (await getImpostazione('raccolte', [])) || [];
  const vis = rec.filter(v => _filtroRec === 'tutti' || gruppoDi(v.e) === _filtroRec);
  cont.innerHTML = `<div class="pf-wrap"><div class="pf-testa"><h2>🕘 Recenti</h2><span class="rac-m-info">gli ultimi elementi aperti su questo dispositivo</span>
      ${rec.length ? '<button type="button" class="btn btn-ghost" id="pf-svuota" style="margin-left:auto">Svuota</button>' : ''}</div>
    ${rec.length ? filtri(_filtroRec, 'rf') : ''}
    <div class="pf-lista">${vis.map(v => riga(v.e, `${racc.find(r => r.id === v.e.raccoltaId)?.nome ? racc.find(r => r.id === v.e.raccoltaId).nome + ' · ' : ''}aperto ${dataBreve(v.t)}`)).join('') || `<div class="rac-pop-vuoto">${rec.length ? 'Nessun elemento recente di questo tipo.' : 'Nessun elemento aperto di recente.'}</div>`}</div></div>`;
  cont.querySelectorAll('[data-rf]').forEach(b => b.onclick = () => { _filtroRec = b.dataset.rf; renderRecenti(); });
  cont.querySelector('#pf-svuota')?.addEventListener('click', async () => { if (confirm('Svuotare l\'elenco dei recenti? Gli elementi non vengono eliminati.')) { await setImpostazione(K_REC, []); renderRecenti(); } });
  collega(cont);
}
