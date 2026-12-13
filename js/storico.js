/* ============================================================
   Groviglio – storico.js
   "Storico": archivio SOLO LOCALE dei ticket chiusi da tempo.
   - I ticket archiviati escono dal database Live (più leggero, e più semplice da
     sincronizzare con Firebase) e finiscono in un database separato del browser
     (GroviglioStorico), che non viene mai inviato online.
   - Niente viene cancellato dal Live finché non è stato scritto E riletto dallo Storico,
     e viene scaricato anche un file di sicurezza (.json).
   - Dallo Storico si può cercare e riportare un ticket nel Live.
   ============================================================ */

import { openDB, getElementiTutti, creaElemento, getImpostazione, setImpostazione, segnalaEliminati } from './db.js';
import { formatta } from './dbsize.js';

const NOME_DB = 'GroviglioStorico';
const enc = new TextEncoder();
const byteDi = x => enc.encode(JSON.stringify(x ?? null)).length;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GIORNI_STANDARD = 180;

function apriStoricoDB() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(NOME_DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('ticket')) r.result.createObjectStore('ticket', { keyPath: 'id' }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
const rich = req => new Promise((ok, ko) => { req.onsuccess = () => ok(req.result); req.onerror = () => ko(req.error); });
const fineTx = tx => new Promise((ok, ko) => { tx.oncomplete = ok; tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error); });

export const giorniStorico = async () => Number(await getImpostazione('storicoGiorni', GIORNI_STANDARD)) || GIORNI_STANDARD;

/** Ticket chiusi non modificati da più di `giorni` giorni */
export async function candidati(giorni) {
  const limite = Date.now() - giorni * 864e5;
  return (await getElementiTutti()).filter(e => e.raccoltaId && e.completato &&
    (Date.parse(e.chiusoIl || e.updatedAt || e.createdAt || '') || Date.now()) < limite);
}

/** Dimensione e numero dei ticket nello Storico */
export async function datiStorico() {
  const db = await apriStoricoDB();
  const tutti = await rich(db.transaction('ticket').objectStore('ticket').getAll());
  db.close();
  return { n: tutti.length, byte: byteDi(tutti) };
}
export async function elencoStorico() {
  const db = await apriStoricoDB();
  const tutti = await rich(db.transaction('ticket').objectStore('ticket').getAll());
  db.close();
  return tutti;
}

/** Ripristino da backup: aggiunge i ticket archiviati che mancano (o sono più recenti). Ritorna quanti ne ha scritti. */
export async function importaStorico(lista) {
  const db = await apriStoricoDB(); let n = 0;
  try {
    for (const e of lista) {
      if (!e?.id) continue;
      const ex = await rich(db.transaction('ticket').objectStore('ticket').get(e.id));
      if (ex && String(ex.updatedAt || '') >= String(e.updatedAt || '')) continue;
      const tx = db.transaction('ticket', 'readwrite'); tx.objectStore('ticket').put(e); await fineTx(tx); n++;
    }
  } finally { db.close(); }
  return n;
}

function scarica(nome, oggetto) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(oggetto, null, 1)], { type: 'application/json' }));
  a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** Sposta i ticket nello Storico. Ritorna quanti ne ha spostati. */
export async function archivia(lista) {
  if (!lista.length) return 0;
  const ora = new Date().toISOString();
  // 1) scrivo nello Storico
  const sdb = await apriStoricoDB();
  const tx = sdb.transaction('ticket', 'readwrite');
  lista.forEach(e => tx.objectStore('ticket').put({ ...e, archiviatoIl: ora }));
  await fineTx(tx);
  // 2) riletto: controllo che ci sia tutto, altrimenti NON tocco il Live
  const storico = await rich(sdb.transaction('ticket').objectStore('ticket').getAll());
  sdb.close();
  const presenti = new Set(storico.map(e => e.id));
  if (!lista.every(e => presenti.has(e.id))) throw new Error('Verifica fallita: nulla è stato tolto dal Live.');
  // 3) file di sicurezza
  scarica(`Groviglio-storico-${ora.slice(0, 10)}.json`, { versione: 1, archiviatoIl: ora, ticket: lista });
  // 4) tolgo dal Live
  const db = await openDB();
  const tx2 = db.transaction('elementi', 'readwrite');
  lista.forEach(e => tx2.objectStore('elementi').delete(e.id));
  await fineTx(tx2);
  segnalaEliminati(lista.map(e => e.id));     // la sincronizzazione toglie le voci anche da Firebase
  import('./logger.js').then(m => m.log(`Storico: archiviati ${lista.length} ticket (tolti dal Live)`, 'backup')).catch(() => {});
  return lista.length;
}

/** Riporta un ticket dallo Storico al Live (come aperto) */
export async function eliminaDalloStorico(ids) {
  const sdb = await apriStoricoDB();
  const tx = sdb.transaction('ticket', 'readwrite');
  ids.forEach(id => tx.objectStore('ticket').delete(id));
  await fineTx(tx); sdb.close();
}

export async function ripristina(id) {
  const sdb = await apriStoricoDB();
  const e = await rich(sdb.transaction('ticket').objectStore('ticket').get(id));
  if (!e) { sdb.close(); return false; }
  const { archiviatoIl, ...pulito } = e;
  await creaElemento({ ...pulito, completato: false, updatedAt: new Date().toISOString() });
  const tx = sdb.transaction('ticket', 'readwrite'); tx.objectStore('ticket').delete(id); await fineTx(tx); sdb.close();
  return true;
}

/* ─── Interfaccia ─────────────────────────────────────────── */
function finestra(titolo) {
  document.getElementById('storico-overlay')?.remove();
  const ov = document.createElement('div');
  ov.id = 'storico-overlay'; ov.className = 'rac-overlay';
  ov.innerHTML = `<div class="rac-modale" role="dialog" aria-modal="true">
    <div class="rac-m-testa"><strong style="font-size:1.1rem;flex:1">${titolo}</strong><button type="button" class="btn btn-ghost" data-chiudi>✕</button></div>
    <div class="rac-m-corpo" id="storico-corpo"></div></div>`;
  document.body.appendChild(ov);
  const chiudi = () => { ov.remove(); document.dispatchEvent(new CustomEvent('storico-cambiato')); };
  ov.addEventListener('mousedown', e => { if (e.target === ov) chiudi(); });
  ov.querySelector('[data-chiudi]').addEventListener('click', chiudi);
  return ov.querySelector('#storico-corpo');
}

/** Finestra "Archivia nello Storico" con anteprima */
export async function apriArchivia() {
  const corpo = finestra('🗄️ Archivia nello Storico');
  const giorniIniziali = await giorniStorico();
  const disegna = async giorni => {
    const c = await candidati(giorni);
    const peso = c.reduce((a, e) => a + byteDi(e), 0);
    corpo.innerHTML = `
      <p>Sposta i ticket <strong>chiusi</strong> non modificati da più di
        <input type="number" id="st-giorni" min="1" max="3650" value="${giorni}" style="width:80px"> giorni
        dal database Live allo Storico (solo su questo dispositivo).</p>
      <div class="dbsize"><p><strong>${c.length}</strong> ticket da archiviare · circa <strong>${formatta(peso)}</strong> liberati nel Live.</p>
        ${c.length ? `<p class="hint">Esempi: ${c.slice(0, 5).map(e => esc(e.titolo)).join(' · ')}${c.length > 5 ? '…' : ''}</p>` : ''}</div>
      <p class="hint">Prima di togliere i ticket dal Live li scrivo nello Storico e li rileggo per controllare; viene anche scaricato un file di sicurezza.
        Dallo Storico si possono riportare nel Live in qualsiasi momento.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button type="button" class="btn btn-primary" id="st-vai" ${c.length ? '' : 'disabled'}>Archivia ${c.length} ticket</button>
        <button type="button" class="btn btn-secondary" id="st-apri">📖 Apri lo Storico</button>
      </div><div id="st-esito" class="hint"></div>`;
    corpo.querySelector('#st-giorni').addEventListener('change', async e => {
      const g = Math.max(1, Math.min(3650, Number(e.target.value) || GIORNI_STANDARD));
      await setImpostazione('storicoGiorni', g); disegna(g);
    });
    corpo.querySelector('#st-apri').addEventListener('click', () => apriStorico());
    corpo.querySelector('#st-vai').addEventListener('click', async ev => {
      ev.target.disabled = true; corpo.querySelector('#st-esito').textContent = 'Archivio…';
      try { const n = await archivia(c); corpo.querySelector('#st-esito').textContent = `✅ ${n} ticket archiviati. Il file di sicurezza è nei Download.`; document.dispatchEvent(new CustomEvent('storico-cambiato')); }
      catch (err) { corpo.querySelector('#st-esito').textContent = '⚠️ ' + err.message; }
    });
  };
  await disegna(giorniIniziali);
}

/** Finestra con il contenuto dello Storico (ricerca + ripristino) */
export async function apriStorico() {
  const corpo = finestra('📖 Storico');
  const tutti = (await elencoStorico()).sort((a, b) => (b.archiviatoIl || '').localeCompare(a.archiviatoIl || ''));
  const disegna = (q = '') => {
    const t = q.trim().toLowerCase();
    const lista = t ? tutti.filter(e => (e.titolo + ' ' + JSON.stringify(e.campi || {}) + ' ' + (e.diario || []).map(d => d.testo).join(' ')).toLowerCase().includes(t)) : tutti;
    corpo.innerHTML = `<input type="search" class="form-input" id="st-q" placeholder="Cerca nello Storico…" value="${esc(q)}">
      <p class="hint">${lista.length} di ${tutti.length} ticket archiviati
        ${lista.length ? `· <a href="#" id="st-del-tutti">elimina definitivamente ${t ? 'questi ' + lista.length : 'tutto lo Storico'}</a>` : ''}</p>
      <div>${lista.slice(0, 200).map(e => `<div class="rac-riga-storico" style="display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--border)">
        <div style="flex:1;min-width:0"><strong>${esc(e.titolo)}</strong><div class="hint">chiuso/modificato ${esc((e.updatedAt || '').slice(0, 10))} · archiviato ${esc((e.archiviatoIl || '').slice(0, 10))} · ${(e.diario || []).length} note nel diario</div></div>
        <button type="button" class="btn btn-ghost" data-rip="${esc(e.id)}">↩︎ Riporta nel Live</button>
        <button type="button" class="btn btn-ghost" data-del="${esc(e.id)}" title="Elimina definitivamente">🗑️</button></div>`).join('') || '<p class="hint">Lo Storico è vuoto.</p>'}
        ${lista.length > 200 ? '<p class="hint">Mostro i primi 200: affina la ricerca.</p>' : ''}</div>`;
    const q2 = corpo.querySelector('#st-q'); q2.focus(); q2.setSelectionRange(q.length, q.length);
    q2.addEventListener('input', () => disegna(q2.value));
    corpo.querySelector('#st-del-tutti')?.addEventListener('click', async e => {
      e.preventDefault();
      if (!confirm(`Eliminare DEFINITIVAMENTE ${lista.length} ticket dallo Storico? Non si può annullare (resta solo un eventuale file di sicurezza già scaricato).`)) return;
      await eliminaDalloStorico(lista.map(x => x.id));
      lista.forEach(x => { const i = tutti.findIndex(y => y.id === x.id); if (i >= 0) tutti.splice(i, 1); });
      disegna('');
    });
    corpo.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Eliminare definitivamente questo ticket dallo Storico?')) return;
      await eliminaDalloStorico([b.dataset.del]);
      const i = tutti.findIndex(e => e.id === b.dataset.del); if (i >= 0) tutti.splice(i, 1);
      disegna(q2.value);
    }));
    corpo.querySelectorAll('[data-rip]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true; await ripristina(b.dataset.rip);
      const i = tutti.findIndex(e => e.id === b.dataset.rip); if (i >= 0) tutti.splice(i, 1);
      disegna(q2.value);
    }));
  };
  disegna();
}
