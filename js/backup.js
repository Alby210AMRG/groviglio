/* ============================================================
   Groviglio – backup.js
   Backup automatico con notifica download
   ============================================================ */

import { esportaCompleto } from './backupcompleto.js';
import { getImpostazione, setImpostazione } from './db.js';

const BACKUP_KEY_LAST = 'backupUltimaVolta';
const BACKUP_KEY_FREQ = 'backupFrequenza'; // ore
const BACKUP_KEY_MODO = 'backupModo';      // 'notifica' (banner, scarichi tu) | 'auto' (0.036: copie interne + cartella)
const COPIE_MAX = 5;

/* ─── Backup automatico (0.036) ───────────────────────────────
   • Copie interne: le ultime 5 restano nel browser (IndexedDB "GroviglioBackup"), scaricabili dalle Impostazioni.
   • Cartella (solo PC, Chrome/Edge): scegli una cartella una volta; l'app ci scrive il file JSON da sola.
     Il browser può chiedere di riconfermare l'accesso alla cartella dopo averlo riaperto: in quel caso compare il banner.
   Nessuna chiave API né password entra nel backup (come l'esportazione manuale). */
function apriBackupDB() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open('GroviglioBackup', 1);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('copie')) d.createObjectStore('copie', { keyPath: 'id' }); if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'k' }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  });
}
const chiede = req => new Promise((ok, ko) => { req.onsuccess = () => ok(req.result); req.onerror = () => ko(req.error); });
const finito = t => new Promise((ok, ko) => { t.oncomplete = ok; t.onerror = () => ko(t.error); t.onabort = () => ko(t.error); });
const nomeFile = d => `groviglio_backup_${d.toISOString().slice(0, 10)}_${d.toTimeString().slice(0, 5).replace(':', '')}.json`;

export const cartellaSupportata = () => typeof window.showDirectoryPicker === 'function';
async function leggiMeta(k) { const db = await apriBackupDB(); try { return (await chiede(db.transaction('meta').objectStore('meta').get(k)))?.v ?? null; } finally { db.close(); } }
async function scriviMeta(k, v) { const db = await apriBackupDB(); try { const t = db.transaction('meta', 'readwrite'); if (v == null) t.objectStore('meta').delete(k); else t.objectStore('meta').put({ k, v }); await finito(t); } finally { db.close(); } }

export async function scegliCartella() {
  const h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'groviglio-backup' });
  await scriviMeta('cartella', h);
  return h.name;
}
export async function scollegaCartella() { await scriviMeta('cartella', null); }
/** 'nessuna' | 'ok' | 'serve-permesso' | 'non-supportata' */
export async function statoCartella() {
  if (!cartellaSupportata()) return { stato: 'non-supportata' };
  const h = await leggiMeta('cartella'); if (!h) return { stato: 'nessuna' };
  let p = 'prompt'; try { p = await h.queryPermission({ mode: 'readwrite' }); } catch (_) { /* cartella non più valida */ }
  return { stato: p === 'granted' ? 'ok' : 'serve-permesso', nome: h.name };
}
export async function riautorizzaCartella() {
  const h = await leggiMeta('cartella'); if (!h) return false;
  return (await h.requestPermission({ mode: 'readwrite' })) === 'granted';
}

export async function elencoCopie() {
  const db = await apriBackupDB();
  try { return (await chiede(db.transaction('copie').objectStore('copie').getAll())).sort((a, b) => b.id.localeCompare(a.id)).map(({ id, n, byte }) => ({ id, n, byte })); }
  finally { db.close(); }
}
export async function scaricaCopia(id) {
  const db = await apriBackupDB(); let c;
  try { c = await chiede(db.transaction('copie').objectStore('copie').get(id)); } finally { db.close(); }
  if (!c) return false;
  const url = URL.createObjectURL(new Blob([c.json], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = nomeFile(new Date(id)); document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

/** Esegue un backup automatico adesso. Ritorna un riassunto per messaggi e registro. */
export async function backupAutomaticoOra() {
  const dati = await esportaCompleto();
  const json = JSON.stringify(dati);
  const ora = new Date();
  const esito = { n: dati.elementi?.length || 0, byte: json.length, interna: false, cartella: 'nessuna' };
  const db = await apriBackupDB();
  try {
    const t = db.transaction('copie', 'readwrite');
    t.objectStore('copie').put({ id: ora.toISOString(), json, n: esito.n, byte: json.length });
    await finito(t);
    const tutte = (await chiede(db.transaction('copie').objectStore('copie').getAllKeys())).sort().reverse();
    if (tutte.length > COPIE_MAX) { const t2 = db.transaction('copie', 'readwrite'); tutte.slice(COPIE_MAX).forEach(k => t2.objectStore('copie').delete(k)); await finito(t2); }
    esito.interna = true;
  } finally { db.close(); }
  const c = await statoCartella();
  if (c.stato === 'ok') {
    try {
      const h = await leggiMeta('cartella');
      const f = await h.getFileHandle(nomeFile(ora), { create: true });
      const w = await f.createWritable(); await w.write(json); await w.close();
      esito.cartella = 'scritta'; esito.nomeCartella = c.nome;
    } catch (e) { esito.cartella = 'errore'; esito.errore = e.message; }
  } else if (c.stato === 'serve-permesso') { esito.cartella = 'serve-permesso'; esito.nomeCartella = c.nome; }
  await setImpostazione(BACKUP_KEY_LAST, ora.toISOString());
  const { log } = await import('./logger.js');
  log(`Backup automatico: ${esito.n} elementi · copia interna ${esito.interna ? 'ok' : 'no'} · cartella: ${esito.cartella}${esito.errore ? ' (' + esito.errore + ')' : ''}`, esito.cartella === 'errore' ? 'errore' : 'backup');
  return esito;
}

let _bannerEl = null;
let _intervalId = null;
let _pendingBlob = null;
let _pendingFilename = null;
let _timerPrimo = null;   // avviso “primo backup” in attesa (annullato se passi ad Automatico)

/* ─── Init ────────────────────────────────────────────────── */

export async function initBackup() {
  _bannerEl = document.getElementById('backup-banner');
  if (!_bannerEl) return;

  // Wiring bottoni banner
  const btnScarica = _bannerEl.querySelector('#backup-scarica');
  const btnIgnora  = _bannerEl.querySelector('#backup-ignora');
  if (btnScarica) btnScarica.addEventListener('click', eseguiDownload);
  if (btnIgnora)  btnIgnora.addEventListener('click', nascondiBanner);

  // Avvia controllo periodico ogni 30 min
  await controllaBackup();
  _intervalId = setInterval(controllaBackup, 30 * 60 * 1000);
}

/* ─── Controllo ───────────────────────────────────────────── */

async function controllaBackup() {
  const frequenzaOre = await getImpostazione(BACKUP_KEY_FREQ, 24);
  if (frequenzaOre === 0) return; // backup disabilitato

  const ultimaVolta = await getImpostazione(BACKUP_KEY_LAST, null);
  const ora = Date.now();

  // Modalità automatica: niente banner, salva da solo quando scade l'intervallo
  if ((await getImpostazione(BACKUP_KEY_MODO, 'notifica')) === 'auto') {
    const scaduto = !ultimaVolta || (ora - new Date(ultimaVolta).getTime()) / 3600000 >= frequenzaOre;
    if (!scaduto) return;
    try {
      const es = await backupAutomaticoOra();
      if (es.cartella === 'serve-permesso') mostraBannerPermesso(es.nomeCartella);
      else if (es.cartella === 'errore') { const { mostraToast } = await import('./ui.js'); mostraToast('⚠️ Backup in cartella non riuscito: ' + es.errore, 'error'); }
    } catch (err) { console.error('[Backup] automatico fallito:', err); (await import('./logger.js')).log('Backup automatico fallito: ' + err.message, 'errore'); }
    return;
  }

  if (!ultimaVolta) {
    // Prima volta: schedula dopo 5 min dalla prima apertura (una sola volta; se nel frattempo passi ad
    // “Automatico” il timer viene annullato: prima il banner usciva lo stesso)
    if (!_timerPrimo) _timerPrimo = setTimeout(async () => {
      _timerPrimo = null;
      if ((await getImpostazione(BACKUP_KEY_MODO, 'notifica')) !== 'auto') mostraBanner();
    }, 5 * 60 * 1000);
    return;
  }

  const diff = ora - new Date(ultimaVolta).getTime();
  const diffOre = diff / (1000 * 60 * 60);

  if (diffOre >= frequenzaOre) {
    await preparaBanner();
  }
}

async function preparaBanner() {
  try {
    // Prepara il backup in memoria (non scarica ancora)
    const dati = await esportaCompleto();
    const json = JSON.stringify(dati, null, 2);
    _pendingBlob = new Blob([json], { type: 'application/json' });
    _pendingFilename = `groviglio_backup_${new Date().toISOString().split('T')[0]}.json`;

    const nEl = dati.elementi?.length || 0;
    const subEl = _bannerEl.querySelector('#backup-count');
    if (subEl) subEl.textContent = `${nEl} elementi da salvare`;

    mostraBanner();
  } catch (err) {
    console.error('[Backup] Errore preparazione:', err);
  }
}

/* ─── Banner UI ───────────────────────────────────────────── */

/** La cartella di backup chiede di essere riautorizzata: serve un clic dell'utente */
function mostraBannerPermesso(nome) {
  if (!_bannerEl) return;
  _bannerEl.dataset.permesso = '1';
  const sub = _bannerEl.querySelector('#backup-count'); if (sub) sub.textContent = `Per salvare nella cartella “${nome}” il browser chiede di riconfermare l'accesso (le copie interne sono già al sicuro).`;
  const bt = _bannerEl.querySelector('#backup-scarica'); if (bt) bt.textContent = '🔓 Riconferma e salva';
  mostraBanner();
}

function mostraBanner() {
  if (!_bannerEl) return;
  _bannerEl.classList.add('visible');
}

function nascondiBanner() {
  if (!_bannerEl) return;
  _bannerEl.classList.remove('visible');
}

/* ─── Download ────────────────────────────────────────────── */

async function eseguiDownload() {
  if (_bannerEl?.dataset.permesso) {           // banner “riconferma cartella”
    try {
      if (await riautorizzaCartella()) { delete _bannerEl.dataset.permesso; _bannerEl.querySelector('#backup-scarica').textContent = '⬇ Scarica'; const es = await backupAutomaticoOra(); nascondiBanner(); const { mostraToast } = await import('./ui.js'); mostraToast(es.cartella === 'scritta' ? '✅ Backup salvato nella cartella' : '⚠️ Backup non salvato in cartella', es.cartella === 'scritta' ? 'success' : 'error'); }
    } catch (e) { const { mostraToast } = await import('./ui.js'); mostraToast('❌ ' + e.message, 'error'); }
    return;
  }
  if (!_pendingBlob) {
    // Se non è già preparato, preparalo ora
    const dati = await esportaCompleto();
    const json = JSON.stringify(dati, null, 2);
    _pendingBlob = new Blob([json], { type: 'application/json' });
    _pendingFilename = `groviglio_backup_${new Date().toISOString().split('T')[0]}.json`;
  }

  const url  = URL.createObjectURL(_pendingBlob);
  const link = document.createElement('a');
  link.href     = url;
  link.download = _pendingFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);

  // Registra timestamp
  await setImpostazione(BACKUP_KEY_LAST, new Date().toISOString());

  _pendingBlob = null;
  _pendingFilename = null;

  nascondiBanner();

  // Toast di conferma
  const { mostraToast } = await import('./ui.js');
  mostraToast('✅ Backup salvato con successo', 'success');
}

/**
 * Backup manuale forzato (dal menu impostazioni)
 */
export async function backupManuale() {
  await preparaBanner();
  // Se vuol scaricarlo subito
  await eseguiDownload();
}

/** Cambia modo. Passando ad Automatico: niente più avvisi e la prima copia parte subito (così “Ultimo backup” non resta “mai”). */
export async function setModoBackup(m) {
  const auto = m === 'auto';
  await setImpostazione(BACKUP_KEY_MODO, auto ? 'auto' : 'notifica');
  if (auto) {
    if (_timerPrimo) { clearTimeout(_timerPrimo); _timerPrimo = null; }
    if (_bannerEl) { delete _bannerEl.dataset.permesso; nascondiBanner(); }
    await controllaBackup();
  } else if (_bannerEl) { delete _bannerEl.dataset.permesso; }
}

/**
 * Aggiorna frequenza backup
 * @param {number} ore - 0 = disabilitato, 1,6,12,24,72,168 (7 giorni)
 */
export async function setFrequenzaBackup(ore) {
  await setImpostazione(BACKUP_KEY_FREQ, ore);
  if (ore > 0) await controllaBackup();     // in Automatico, se la nuova scadenza è già passata, salva subito
}
