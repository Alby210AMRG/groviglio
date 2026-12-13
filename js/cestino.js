/* ============================================================
   Groviglio – cestino.js (0.036)
   Ogni elemento eliminato (ticket, task, note, idee, progetti, eventi…)
   finisce qui per N giorni prima della cancellazione definitiva.
   • Archivio locale separato (IndexedDB "GroviglioCestino"), non incluso nel backup JSON;
     con Firebase collegato viaggia come gli elementi (collezione 'cestino', privata o dello spazio condiviso).
   • Impostazione 'cestinoGiorni' (0 = niente cestino, default 30).
   • Ripristino: rimette l'elemento nel database e lo segnala alla sincronizzazione.
   ============================================================ */
import { getImpostazione, setImpostazione, setHookCestino, ripristinaElemento, getElemento, aggiornaElemento } from './db.js';
import { log } from './logger.js';

const NOME_DB = 'GroviglioCestino';
/* La sincronizzazione (sync.js) si aggancia qui: { tipo:'put', id } oppure { tipo:'del', voci:[{id, s:'p'|'s'}] } */
let _hookSync = null;
export const setHookCestinoSync = f => { _hookSync = f; };
const avvisa = ev => { try { _hookSync && _hookSync(ev); } catch (_) { /* la sync non deve bloccare il cestino */ } };
export const GIORNI_STANDARD = 30;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function apriDB() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(NOME_DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('cestino')) r.result.createObjectStore('cestino', { keyPath: 'id' }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
const rich = req => new Promise((ok, ko) => { req.onsuccess = () => ok(req.result); req.onerror = () => ko(req.error); });
const fine = tx => new Promise((ok, ko) => { tx.oncomplete = ok; tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error); });

export async function giorniCestino() {
  const g = await getImpostazione('cestinoGiorni', GIORNI_STANDARD);
  return Number.isFinite(+g) ? Math.max(0, +g) : GIORNI_STANDARD;
}

/** Copia un elemento nel cestino (chiamata da eliminaElemento) */
async function mettiNelCestino(el) {
  if ((await giorniCestino()) === 0) return;
  const db = await apriDB();
  try {
    const tx = db.transaction('cestino', 'readwrite');
    tx.objectStore('cestino').put({ id: el.id, eliminatoIl: new Date().toISOString(), elemento: el });
    await fine(tx);
  } finally { db.close(); }
  avvisa({ tipo: 'put', id: el.id });
}

/* Funzioni per la sincronizzazione (non rimandano l'evento alla sync) */
export async function voceCestino(id) {
  const db = await apriDB();
  try { return (await rich(db.transaction('cestino').objectStore('cestino').get(id))) || null; } finally { db.close(); }
}
export async function idCestino() {
  const db = await apriDB();
  try { return await rich(db.transaction('cestino').objectStore('cestino').getAllKeys()); } finally { db.close(); }
}
export async function applicaVoceRemota(voce) {
  if (!voce?.id || !voce.elemento) return false;
  const db = await apriDB();
  try { const tx = db.transaction('cestino', 'readwrite'); tx.objectStore('cestino').put(voce); await fine(tx); } finally { db.close(); }
  return true;
}
export async function togliVoceRemota(id) {
  const db = await apriDB();
  try { const tx = db.transaction('cestino', 'readwrite'); tx.objectStore('cestino').delete(id); await fine(tx); } finally { db.close(); }
}

/** Ripristino da backup: aggiunge le voci del cestino che mancano (salta quelle il cui elemento è già tornato nel Live) */
export async function importaCestino(lista) {
  const { getElemento } = await import('./db.js');
  const db = await apriDB(); let n = 0;
  try {
    for (const v of lista) {
      if (!v?.id || !v.elemento || await getElemento(v.id)) continue;
      const ex = await rich(db.transaction('cestino').objectStore('cestino').get(v.id));
      if (ex && String(ex.eliminatoIl || '') >= String(v.eliminatoIl || '')) continue;
      const tx = db.transaction('cestino', 'readwrite'); tx.objectStore('cestino').put(v); await fine(tx); n++;
    }
  } finally { db.close(); }
  return n;
}

export async function elencoCestino() {
  const db = await apriDB();
  try { return (await rich(db.transaction('cestino').objectStore('cestino').getAll())).sort((a, b) => b.eliminatoIl.localeCompare(a.eliminatoIl)); }
  finally { db.close(); }
}
export async function contaCestino() {
  const db = await apriDB();
  try { return await rich(db.transaction('cestino').objectStore('cestino').count()); } finally { db.close(); }
}

/** Toglie dal cestino le voci più vecchie del limite. Chiamata all'avvio e all'apertura del cestino. */
export async function svuotaScaduti() {
  const giorni = await giorniCestino();
  const limite = Date.now() - giorni * 86400000;
  const db = await apriDB();
  try {
    const tutti = await rich(db.transaction('cestino').objectStore('cestino').getAll());
    const vecchi = tutti.filter(v => giorni === 0 || Date.parse(v.eliminatoIl) < limite);
    if (!vecchi.length) return 0;
    const tx = db.transaction('cestino', 'readwrite');
    vecchi.forEach(v => tx.objectStore('cestino').delete(v.id));
    await fine(tx);
    log(`Cestino: ${vecchi.length} elementi scaduti eliminati definitivamente`, 'sistema');
    return vecchi.length;
  } finally { db.close(); }
}

async function rimuovi(ids) {
  const db = await apriDB(); const voci = [];
  try {
    for (const id of ids) { const v = await rich(db.transaction('cestino').objectStore('cestino').get(id)); if (v) voci.push({ id, s: v.elemento?.spazio ? 's' : 'p' }); }
    const tx = db.transaction('cestino', 'readwrite'); ids.forEach(id => tx.objectStore('cestino').delete(id)); await fine(tx);
  } finally { db.close(); }
  avvisa({ tipo: 'del', voci });
}

export async function ripristina(id) {
  const db = await apriDB();
  let voce; try { voce = await rich(db.transaction('cestino').objectStore('cestino').get(id)); } finally { db.close(); }
  if (!voce) return false;
  const el = voce.elemento;
  if (await getElemento(el.id)) { await rimuovi([id]); return true; }   // esiste già (es. tornato dalla sincronizzazione)
  await ripristinaElemento(el);
  // ripristino i collegamenti di ritorno (eliminaElemento li aveva tolti dagli altri elementi)
  for (const altro of el.collegamenti || []) {
    const a = await getElemento(altro);
    if (a && !(a.collegamenti || []).includes(el.id)) await aggiornaElemento(a.id, { collegamenti: [...(a.collegamenti || []), el.id] });
  }
  await rimuovi([id]);
  log(`Cestino: ripristinato “${el.titolo}”`, 'modifica');
  document.dispatchEvent(new CustomEvent('storico-cambiato'));
  return true;
}
export async function eliminaDefinitivamente(ids) { await rimuovi(ids); log(`Cestino: ${ids.length} elementi eliminati definitivamente`, 'sistema'); }

/** Chiamata dalla sincronizzazione al primo collegamento: manda al cloud anche il cestino già presente */
export function initCestino() {
  setHookCestino(mettiNelCestino);
  svuotaScaduti().catch(() => {});
}

/* ─── Vista Cestino ───────────────────────────────────────── */
const ICONA = { nota: '📝', idea: '💡', progetto: '📁', macroprogetto: '🗂️', task: '✅', evento: '📅' };
const dataOra = iso => { try { return new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }); } catch (_) { return iso; } };
let _filtro = 'tutti';

export async function renderCestino() {
  const cont = document.getElementById('cestino-container'); if (!cont) return;
  await svuotaScaduti();
  const giorni = await giorniCestino();
  const tutti = await elencoCestino();
  const admin = await import('./sync.js').then(m => m.puoEliminare({ spazio: 'x' })).catch(() => true);   // gli elementi condivisi li gestisce solo l'amministratore
  const gestibile = v => !v.elemento?.spazio || admin;
  const tipoDi = v => v.elemento.raccoltaId ? 'ticket' : v.elemento.tipo;
  const tipi = [...new Set(tutti.map(tipoDi))];
  const lista = _filtro === 'tutti' ? tutti : tutti.filter(v => tipoDi(v) === _filtro);
  const scade = v => { const g = Math.ceil((Date.parse(v.eliminatoIl) + giorni * 86400000 - Date.now()) / 86400000); return g <= 0 ? 'oggi' : `tra ${g} g`; };
  cont.innerHTML = `
    <div class="cest-testa">
      <div>
        <h2 class="cest-titolo">🗑️ Cestino</h2>
        <div class="rac-m-info">${giorni ? `Gli elementi eliminati restano qui ${giorni} giorni, poi vengono cancellati. Il cestino si sincronizza con Firebase, se l'hai collegato.` : 'Il cestino è disattivato: le eliminazioni sono definitive (si cambia in Impostazioni).'}</div>
      </div>
      <div class="cest-azioni">
        <select class="toolbar-select" id="cest-filtro"><option value="tutti">Tutti (${tutti.length})</option>${tipi.map(t => `<option value="${esc(t)}" ${t === _filtro ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <button type="button" class="btn btn-danger" id="cest-svuota" ${tutti.length ? '' : 'disabled'}>Svuota cestino</button>
      </div>
    </div>
    ${lista.length ? `<div class="cest-lista">${lista.map(v => `
      <div class="cest-riga">
        <span class="cest-ico">${v.elemento.raccoltaId ? '🎫' : (ICONA[v.elemento.tipo] || '📄')}</span>
        <div class="cest-info"><div class="cest-nome">${esc(v.elemento.titolo || '(senza titolo)')}</div>
          <div class="rac-m-info">${esc(tipoDi(v))} · eliminato il ${esc(dataOra(v.eliminatoIl))} · scade ${scade(v)}</div></div>
        ${gestibile(v) ? `<button type="button" class="btn btn-secondary" data-ripr="${esc(v.id)}">↩️ Ripristina</button>
        <button type="button" class="btn btn-ghost" data-via="${esc(v.id)}" title="Elimina definitivamente">✕</button>` : '<span class="rac-m-info">condiviso: lo gestisce l\'amministratore</span>'}
      </div>`).join('')}</div>` : `<div class="cest-vuoto">Il cestino è vuoto.</div>`}`;
  cont.querySelector('#cest-filtro')?.addEventListener('change', e => { _filtro = e.target.value; renderCestino(); });
  cont.querySelectorAll('[data-ripr]').forEach(b => b.addEventListener('click', async () => { b.disabled = true; await ripristina(b.dataset.ripr); renderCestino(); }));
  cont.querySelectorAll('[data-via]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Eliminare definitivamente questo elemento? Non si può annullare.')) return;
    await eliminaDefinitivamente([b.dataset.via]); renderCestino();
  }));
  cont.querySelector('#cest-svuota')?.addEventListener('click', async () => {
    if (!confirm(`Eliminare definitivamente tutti i ${tutti.length} elementi del cestino? Non si può annullare.`)) return;
    await eliminaDefinitivamente(tutti.filter(gestibile).map(v => v.id)); renderCestino();
  });
}
