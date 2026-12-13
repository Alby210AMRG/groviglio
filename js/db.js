/* ============================================================
   Groviglio – db.js v1.1.0
   Schema v2: aggiunge parentId, ordine, icona + indice parentId
   ============================================================ */

const DB_NAME    = 'GroviglioDB';
const DB_VERSION = 2;           // ← v2: aggiunge indice parentId

const STORES = {
  elementi:     'elementi',
  impostazioni: 'impostazioni',
  chat:         'chat',
};

let _db = null;

/* ─── Apertura DB ─────────────────────────────────────────── */
export function openDB() {
  if (_db) return Promise.resolve(_db);

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      const { oldVersion } = event;

      // ── Versione 1 → crea stores originali ──────────────
      if (oldVersion < 1) {
        if (!db.objectStoreNames.contains(STORES.elementi)) {
          const store = db.createObjectStore(STORES.elementi, { keyPath: 'id' });
          store.createIndex('tipo',       'tipo',       { unique: false });
          store.createIndex('priorita',   'priorita',   { unique: false });
          store.createIndex('createdAt',  'createdAt',  { unique: false });
          store.createIndex('updatedAt',  'updatedAt',  { unique: false });
          store.createIndex('completato', 'completato', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.impostazioni)) {
          db.createObjectStore(STORES.impostazioni, { keyPath: 'chiave' });
        }
        if (!db.objectStoreNames.contains(STORES.chat)) {
          const cs = db.createObjectStore(STORES.chat, { keyPath: 'id', autoIncrement: true });
          cs.createIndex('timestamp', 'timestamp', { unique: false });
          cs.createIndex('sessione',  'sessione',  { unique: false });
        }
      }

      // ── Versione 2 → aggiunge indice parentId ───────────
      if (oldVersion < 2) {
        const store = event.target.transaction.objectStore(STORES.elementi);
        if (!store.indexNames.contains('parentId')) {
          store.createIndex('parentId', 'parentId', { unique: false });
        }
      }
    };

    request.onsuccess = (event) => {
      _db = event.target.result;
      console.log('[DB] Aperto v2');
      resolve(_db);
    };

    request.onerror = () => reject(request.error);
  });
}

/* ─── Helpers ─────────────────────────────────────────────── */
function tx(storeName, mode = 'readonly') {
  return _db.transaction(storeName, mode).objectStore(storeName);
}
function promisify(req) {
  return new Promise((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror   = () => rej(req.error);
  });
}

/* ═══════════════════════════════════════════════════════════
   ELEMENTI
═══════════════════════════════════════════════════════════ */

/* Gancio per la sincronizzazione: sync.js lo registra e riceve ogni modifica locale */
let _hook = null;
export function setHookModifica(f) { _hook = f; }
/* Bozze (0.042): un nuovo ticket esiste nel database mentre lo compili ma finché non premi “Crea” non si vede nelle liste,
   non viene sincronizzato e, se annulli, sparisce senza passare dal Cestino. */
const _bozze = new Set(), _scartate = new Set();   // _scartate: evita che un salvataggio in ritardo (campo appena modificato) faccia “risorgere” una bozza annullata
const seg = (tipo, id) => { if (_bozze.has(id)) return; try { _hook && _hook(tipo, id); } catch (_) { /* la sync non deve mai bloccare il salvataggio */ } };
/* Utente collegato alla sincronizzazione (email): serve a segnare chi modifica un elemento condiviso */
let _utenteSync = null;
export const setUtenteSync = e => { _utenteSync = e || null; };

/* ── Cronologia delle modifiche (0.035): solo per gli elementi condivisi ── */
let _nomiCampi = {};                       // id campo → nome, per scrivere “Tracking: A → B” invece dell'id
export const registraNomiCampi = m => { Object.assign(_nomiCampi, m); };
let _hookAttivita = null;                  // la sincronizzazione lo usa per il registro attività condiviso
export const setHookAttivita = f => { _hookAttivita = f; };
const breve = v => { if (v == null || v === '') return ''; const t = typeof v === 'string' ? v : JSON.stringify(v); return t.length > 70 ? t.slice(0, 70) + '…' : t; };
const idCron = () => Math.random().toString(36).slice(2, 10);
const CAMPI_CRON = ['titolo', 'stato', 'completato', 'assegnato', 'priorita', 'scadenza', 'tag', 'icona'];
/** Elenco di “cosa è cambiato” tra la versione vecchia e le modifiche */
function diffCron(vecchio, up) {
  const q = new Date().toISOString(), c = _utenteSync || '', out = [], st = JSON.stringify;
  const voce = (k, da, a, n) => out.push({ id: idCron(), q, c, k, da: breve(da), a: breve(a), ...(n ? { n } : {}) });
  for (const k of CAMPI_CRON) if (k in up && st(vecchio[k] ?? null) !== st(up[k] ?? null)) voce(k, vecchio[k], up[k]);
  if ('descrizione' in up && (vecchio.descrizione || '') !== (up.descrizione || '')) voce('descrizione', '', '');
  if ('campi' in up) {
    const a = vecchio.campi || {}, b = up.campi || {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (st(a[k] ?? null) !== st(b[k] ?? null)) voce('campi.' + k, a[k], b[k], _nomiCampi[k] || '');
  }
  if ('collegamenti' in up) { const d = (up.collegamenti || []).length - (vecchio.collegamenti || []).length; if (d) voce('collegamenti', '', d > 0 ? '+' + d : String(d)); }
  if ('checklist' in up) { const a = vecchio.checklist || [], b = up.checklist || []; if (st(a) !== st(b)) voce('checklist', `${a.filter(x => x.fatto).length}/${a.length}`, `${b.filter(x => x.fatto).length}/${b.length}`); }
  if ('diario' in up && (up.diario || []).length > (vecchio.diario || []).length) voce('diario+', '', '');
  if ('commenti' in up && (up.commenti || []).length > (vecchio.commenti || []).length) voce('commenti+', '', '');
  return out;
}
/* Cestino (0.036): prima di cancellare un elemento se ne tiene una copia locale (vedi cestino.js) */
let _hookCestino = null;
export const setHookCestino = f => { _hookCestino = f; };
/* Rimette nel database un elemento preso dal cestino e lo segnala alla sincronizzazione */
export async function ripristinaElemento(el) {
  await promisify(tx(STORES.elementi, 'readwrite').put({ ...el, updatedAt: new Date().toISOString() }));
  seg('el', el.id);
}
export const segnalaEliminati = ids => ids.forEach(id => seg('del', id));
export const segnalaModificati = ids => ids.forEach(id => seg('el', id));
/* Scritture “grezze” usate dalla sync: non rimettono l'elemento tra le modifiche da inviare */
export const scriviElementoGrezzo = el => promisify(tx(STORES.elementi, 'readwrite').put(el));
export const eliminaElementoGrezzo = id => promisify(tx(STORES.elementi, 'readwrite').delete(id));
export const setImpostazioneGrezza = (chiave, valore) => promisify(tx(STORES.impostazioni, 'readwrite').put({ chiave, valore }));

export async function creaElemento(dati) {
  const ora = new Date().toISOString();
  const elemento = {
    id:          dati.id          || crypto.randomUUID(),   // id fisso solo per gli import (evita doppioni)
    tipo:        dati.tipo        || 'nota',
    titolo:      dati.titolo      || 'Senza titolo',
    descrizione: dati.descrizione || '',
    tag:         dati.tag         || [],
    priorita:    dati.priorita    || 'media',
    stato:       dati.stato       || statoDefault(dati.tipo),
    immagini:    dati.immagini    || [],
    collegamenti:dati.collegamenti|| [],
    completato:  dati.completato  || false,
    chiusoIl:    dati.chiusoIl    || null,     // data di chiusura (solo ticket)
    chiusoOrigine: dati.chiusoOrigine || null,  // 'app' = chiuso in Groviglio (data certa); 'import' = stimata da Anytype
    scadenza:    dati.scadenza    || null,
    ...(dati._bozza ? { _bozza: true } : {}),
    categoria:   dati.categoria   || null,     // eventi del calendario: 'evento' | 'compleanno'
    ricorrenza:  dati.ricorrenza  || null,     // eventi del calendario: 'annuale' | 'mensile'
    coloreCustom:dati.coloreCustom|| null,
    // ── v1.1.0 ──
    // ── Spazio condiviso (0.032): id dello spazio se l'elemento è condiviso, altrimenti privato ──
    ...(dati.spazio ? { spazio: dati.spazio, proprietario: dati.proprietario || _utenteSync, _ft: { _base: Date.now() } } : {}),
    parentId:    dati.parentId    || null,
    ordine:      dati.ordine      ?? 0,
    icona:       dati.icona       || null,
    // ── Raccolte (0.004): ticket con campi personalizzati e diario datato ──
    raccoltaId:  dati.raccoltaId  || null,
    campi:       dati.campi       || {},
    diario:      dati.diario      || [],
    // ── Google Drive (v2) ──
    _driveId:    null,
    _driveSyncAt:null,
    createdAt:   dati.createdAt   || ora,
    updatedAt:   dati.updatedAt   || ora,
  };
  if (elemento._bozza) _bozze.add(elemento.id);
  await promisify(tx(STORES.elementi, 'readwrite').add(elemento));
  seg('el', elemento.id);
  if (elemento.spazio && !elemento._bozza) _hookAttivita?.({ tipo: 'crea', id: elemento.id, titolo: elemento.titolo });
  return elemento;
}

/** “Crea”: la bozza diventa un ticket vero (visibile, sincronizzato, registrato nell'attività condivisa) */
export async function confermaBozza(id) {
  _bozze.delete(id);
  const e = await aggiornaElemento(id, { _bozza: false });
  if (e.spazio) _hookAttivita?.({ tipo: 'crea', id, titolo: e.titolo });
  return e;
}
/** “Annulla”: la bozza sparisce del tutto (niente Cestino, niente sincronizzazione) */
export async function scartaBozza(id) { _bozze.delete(id); _scartate.add(id); await eliminaElementoGrezzo(id); }
/** All'avvio: bozze rimaste da una chiusura improvvisa */
export async function pulisciBozze() {
  const tutti = await promisify(tx(STORES.elementi).getAll());
  for (const e of tutti) if (e._bozza) await eliminaElementoGrezzo(e.id);
}

function statoDefault(tipo) {
  switch (tipo) {
    case 'macroprogetto': return 'attivo';
    case 'progetto': return 'attivo';
    case 'idea':     return 'bozza';
    case 'task':     return 'da_fare';
    default:         return null;
  }
}

/** Elementi "generali": esclude i ticket delle Raccolte, che hanno la loro vista */
export async function getElementi() {
  const tutti = await promisify(tx(STORES.elementi).getAll());
  return tutti.filter(el => !el._bozza && !el.raccoltaId && el.tipo !== 'evento');   // gli eventi hanno il Calendario
}

/** Tutti gli elementi, ticket delle Raccolte compresi (dashboard, Raccolte, import) */
export async function getElementiTutti() {
  return (await promisify(tx(STORES.elementi).getAll())).filter(e => !e._bozza);
}

export async function getElemento(id) {
  return promisify(tx(STORES.elementi).get(id));
}

export async function aggiornaElemento(id, updates) {
  const store    = tx(STORES.elementi, 'readwrite');
  const esistente = await promisify(store.get(id));
  if (_scartate.has(id)) return esistente || null;     // bozza annullata nel frattempo: non la ricreo
  if (!esistente) throw new Error(`Elemento non trovato: ${id}`);     // bozza annullata nel frattempo: non la ricreo
  const aggiornato = { ...esistente, ...updates, id, updatedAt: updates.updatedAt || new Date().toISOString() };   // updatedAt esplicito solo per gli import
  if (aggiornato.spazio) {
    const voci = diffCron(esistente, updates);
    if (voci.length) {
      aggiornato.cron = [...(esistente.cron || []), ...voci].slice(-60);
      _hookAttivita?.({ tipo: 'modifica', id, titolo: aggiornato.titolo, voci: voci.map(({ k, da, a, n }) => ({ k, da, a, n })) });
    }
    /* Elemento condiviso: segno quando è cambiato ogni singolo campo, così due persone che modificano
       campi diversi non si sovrascrivono e sullo stesso campo vince l'ultima modifica */
    const adesso = Date.now(), ft = { ...(esistente._ft || { _base: adesso }) }, st = JSON.stringify;
    for (const k of Object.keys(updates)) {
      if (['updatedAt', 'id', '_ft', 'modificatoDa', 'spazio', 'proprietario'].includes(k)) continue;
      if (k === 'campi') {
        const a = esistente.campi || {}, b = updates.campi || {};
        for (const c of new Set([...Object.keys(a), ...Object.keys(b)])) if (st(a[c]) !== st(b[c])) ft['campi.' + c] = adesso;
      } else if (st(esistente[k]) !== st(updates[k])) ft[k] = adesso;
    }
    aggiornato._ft = ft; aggiornato.modificatoDa = _utenteSync;
  }
  await promisify(tx(STORES.elementi, 'readwrite').put(aggiornato));
  seg('el', id);
  return aggiornato;
}

/** Condivide un elemento nello spazio (sid) oppure lo rende privato (sid = null) */
export async function impostaSpazio(id, sid) {
  const e = await promisify(tx(STORES.elementi).get(id)); if (!e) return;
  const n = { ...e, updatedAt: new Date().toISOString() };
  if (sid) { n.spazio = sid; n.proprietario = e.proprietario || _utenteSync; n._ft = { _base: Date.now() }; }
  else { delete n.spazio; delete n._ft; delete n.proprietario; delete n.modificatoDa; }
  await promisify(tx(STORES.elementi, 'readwrite').put(n));
  seg('el', id);
  _hookAttivita?.({ tipo: sid ? 'condivide' : 'privato', id, titolo: e.titolo });
}

/** Tutti i discendenti (figli, nipoti…) di un elemento: progetto/macroprogetto → i suoi sottoelementi */
export async function getDiscendenti(id) {
  const tutti = await getElementiTutti(); const out = []; const visti = new Set([id]); let livello = [id];
  while (livello.length) {
    const prossimo = [];
    for (const e of tutti) if (e.parentId && livello.includes(e.parentId) && !visti.has(e.id)) { visti.add(e.id); out.push(e); prossimo.push(e.id); }
    livello = prossimo;
  }
  return out;
}

/** Condivide (sid) o rende privato (null) un elemento INSIEME ai suoi discendenti. Ritorna quanti elementi sono cambiati. */
export async function impostaSpazioAlbero(id, sid) {
  const radice = await promisify(tx(STORES.elementi).get(id)); if (!radice) return 0;
  const spazioPrima = radice.spazio;
  const disc = await getDiscendenti(id); let n = 0;
  await impostaSpazio(id, sid); n++;
  for (const f of disc) {
    // condividendo: salto chi è già nello spazio; rendendo privato: tolgo solo quelli dello stesso spazio
    if (sid ? f.spazio === sid : !(f.spazio && f.spazio === spazioPrima)) continue;
    await impostaSpazio(f.id, sid); n++;
  }
  return n;
}

export async function eliminaElemento(id) {
  { const copia = await promisify(tx(STORES.elementi).get(id)); if (copia && _hookCestino) { try { await _hookCestino(copia); } catch (_) { /* il cestino non deve bloccare l'eliminazione */ } } }
  { const prima = await promisify(tx(STORES.elementi).get(id)); if (prima?.spazio) _hookAttivita?.({ tipo: 'elimina', id, titolo: prima.titolo }); }
  // Ri-assegna i figli diretti alla radice
  const tutti = await getElementiTutti();
  for (const el of tutti) {
    if (el.parentId === id) {
      await aggiornaElemento(el.id, { parentId: null });
    }
    if (el.collegamenti?.includes(id)) {
      await aggiornaElemento(el.id, {
        collegamenti: el.collegamenti.filter(c => c !== id)
      });
    }
  }
  await promisify(tx(STORES.elementi, 'readwrite').delete(id));
  seg('del', id);
}

/* Eliminazione di molti elementi in un colpo solo (una sola scansione): usata da “Elimina filtrati” e dall'eliminazione di una raccolta */
export async function eliminaElementi(ids) {
  const set = new Set(ids);
  const tutti = await getElementiTutti();
  for (const el of tutti) {
    if (!set.has(el.id)) continue;
    if (_hookCestino) { try { await _hookCestino(el); } catch (_) { /* non blocca */ } }
    if (el.spazio) _hookAttivita?.({ tipo: 'elimina', id: el.id, titolo: el.titolo });
  }
  for (const el of tutti) {
    if (set.has(el.id)) continue;
    const patch = {};
    if (set.has(el.parentId)) patch.parentId = null;
    if (el.collegamenti?.some(c => set.has(c))) patch.collegamenti = el.collegamenti.filter(c => !set.has(c));
    if (Object.keys(patch).length) await aggiornaElemento(el.id, patch);
  }
  const os = tx(STORES.elementi, 'readwrite');
  ids.forEach(id => os.delete(id));
  await new Promise((ok, ko) => { os.transaction.oncomplete = ok; os.transaction.onerror = () => ko(os.transaction.error); });
  ids.forEach(id => seg('del', id));
}

export async function cercaElementi(query) {
  const q = query.toLowerCase().trim();
  if (!q) return getElementi();
  const tutti = await getElementi();
  return tutti.filter(el =>
    el.titolo.toLowerCase().includes(q) ||
    el.descrizione.toLowerCase().includes(q) ||
    el.tag.some(t => t.toLowerCase().includes(q))
  );
}

/** Ottieni figli diretti di un elemento */
export async function getElementiFigli(parentId) {
  const tutti = await getElementi();
  return tutti
    .filter(e => e.parentId === parentId)
    .sort((a, b) => (a.ordine ?? 0) - (b.ordine ?? 0));
}

/** Costruisce struttura ad albero: [{...el, figli:[...]}, ...] */
export async function buildAlbero() {
  const tutti = await getElementi();
  const mappa = {};
  for (const el of tutti) mappa[el.id] = { ...el, figli: [] };

  const radici = [];
  for (const el of tutti) {
    if (el.parentId && mappa[el.parentId]) {
      mappa[el.parentId].figli.push(mappa[el.id]);
    } else {
      radici.push(mappa[el.id]);
    }
  }

  const ordina = (nodi) => {
    nodi.sort((a, b) => (a.ordine ?? 0) - (b.ordine ?? 0));
    for (const n of nodi) ordina(n.figli);
  };
  ordina(radici);
  return radici;
}

/** Aggiorna parentId e ordine (per drag&drop albero) */
export async function spostaElemento(id, nuovoParentId, nuovoOrdine) {
  return aggiornaElemento(id, { parentId: nuovoParentId || null, ordine: nuovoOrdine });
}

export async function aggiungiCollegamento(idA, idB) {
  const [a, b] = await Promise.all([getElemento(idA), getElemento(idB)]);
  if (!a || !b) return;
  if (!a.collegamenti.includes(idB)) {
    await aggiornaElemento(idA, { collegamenti: [...a.collegamenti, idB] });
  }
  if (!b.collegamenti.includes(idA)) {
    await aggiornaElemento(idB, { collegamenti: [...b.collegamenti, idA] });
  }
}

export async function rimuoviCollegamento(idA, idB) {
  const [a, b] = await Promise.all([getElemento(idA), getElemento(idB)]);
  if (a) await aggiornaElemento(idA, { collegamenti: a.collegamenti.filter(c => c !== idB) });
  if (b) await aggiornaElemento(idB, { collegamenti: b.collegamenti.filter(c => c !== idA) });
}

/* ═══════════════════════════════════════════════════════════
   IMPOSTAZIONI
═══════════════════════════════════════════════════════════ */

export async function getImpostazione(chiave, defaultVal = null) {
  const record = await promisify(tx(STORES.impostazioni).get(chiave));
  return record ? record.valore : defaultVal;
}

export async function setImpostazione(chiave, valore) {
  const r = await promisify(tx(STORES.impostazioni, 'readwrite').put({ chiave, valore }));
  seg('imp', chiave);
  return r;
}

export async function getImpostazioni() {
  const records = await promisify(tx(STORES.impostazioni).getAll());
  return records.reduce((acc, r) => ({ ...acc, [r.chiave]: r.valore }), {});
}

/* ═══════════════════════════════════════════════════════════
   CHAT
═══════════════════════════════════════════════════════════ */

export async function salvaMessaggioChat(msg) {
  return promisify(tx(STORES.chat, 'readwrite').add({
    ...msg,
    timestamp: new Date().toISOString(),
    sessione:  msg.sessione || 'default',
  }));
}

export async function getStoricoChatSessione(sessione = 'default') {
  const tutti = await promisify(tx(STORES.chat).index('sessione').getAll(sessione));
  return tutti.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
}

export async function cancellaChat(sessione = null) {
  if (sessione) {
    const msgs = await getStoricoChatSessione(sessione);
    const store = tx(STORES.chat, 'readwrite');
    for (const m of msgs) await promisify(store.delete(m.id));
  } else {
    await promisify(tx(STORES.chat, 'readwrite').clear());
  }
}

/* ═══════════════════════════════════════════════════════════
   EXPORT / IMPORT
═══════════════════════════════════════════════════════════ */

/** Impostazioni che restano su questo dispositivo: chiavi API, indirizzo AI locale, elenchi modelli */
export function soloLocale(chiave) {
  return /^apiKey/.test(chiave) || chiave === 'localeUrl' || chiave === 'anytypeUrl' || chiave === 'localeModello' || chiave === 'recenti' || chiave.startsWith('modelliCache_') || /^sync/.test(chiave);
}

export async function esportaDB() {
  const [elementi, impostazioniRaw, chat] = await Promise.all([
    getElementiTutti(),
    promisify(tx(STORES.impostazioni).getAll()),
    promisify(tx(STORES.chat).getAll()),
  ]);
  const impostazioni = impostazioniRaw.reduce(
    (acc, r) => ({ ...acc, [r.chiave]: r.valore }), {}
  );
  const safe = { ...impostazioni };
  for (const k of Object.keys(safe)) if (soloLocale(k)) delete safe[k];
  return { version: '1.1.0', exportedAt: new Date().toISOString(), elementi, impostazioni: safe, chat };
}

export async function importaDB(dati) {
  const stats = { aggiunti: 0, aggiornati: 0, ignorati: 0 };
  if (Array.isArray(dati.elementi)) {
    for (const el of dati.elementi) {
      if (!el.id || !el.tipo) { stats.ignorati++; continue; }
      const esistente = await getElemento(el.id);
      if (!esistente) {
        await promisify(tx(STORES.elementi, 'readwrite').add({
          parentId: null, ordine: 0, icona: null, ...el
        }));
        stats.aggiunti++; seg('el', el.id);
      } else {
        if (new Date(el.updatedAt||0) > new Date(esistente.updatedAt||0)) {
          await promisify(tx(STORES.elementi, 'readwrite').put({
            parentId: null, ordine: 0, icona: null, ...el
          }));
          stats.aggiornati++; seg('el', el.id);
        } else { stats.ignorati++; }
      }
    }
  }
  if (dati.impostazioni) {
    for (const [k, v] of Object.entries(dati.impostazioni)) {
      if (!soloLocale(k)) await setImpostazione(k, v);
    }
  }
  return stats;
}

export async function resetDB() {
  await Promise.all([
    promisify(tx(STORES.elementi,    'readwrite').clear()),
    promisify(tx(STORES.impostazioni,'readwrite').clear()),
    promisify(tx(STORES.chat,        'readwrite').clear()),
  ]);
}

export async function contaElementi() {
  const tutti = await getElementi();
  return {
    totale:        tutti.length,
    macroprogetto: tutti.filter(e => e.tipo === 'macroprogetto').length,
    nota:          tutti.filter(e => e.tipo === 'nota').length,
    idea:          tutti.filter(e => e.tipo === 'idea').length,
    progetto:      tutti.filter(e => e.tipo === 'progetto').length,
    task:          tutti.filter(e => e.tipo === 'task').length,
  };
}
