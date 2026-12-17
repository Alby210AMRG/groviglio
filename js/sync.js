/* ============================================================
   Groviglio – sync.js
   Sincronizzazione tra dispositivi con Firebase (Firestore + accesso email/password).
   Usa direttamente le API REST di Firebase (nessuna libreria da scaricare, quindi niente
   da installare e nessun problema offline: se manca la rete, riprova più tardi).

   Come funziona
   • Ogni dispositivo tiene i dati in locale (IndexedDB) e funziona anche offline.
   • Su Firebase c'è una copia del “Live”: collezione `elementi` (ticket, appunti, progetti…)
     e collezione `impostazioni` (solo raccolte e link di tracking), sotto utenti/{uid}.
   • Vince sempre la modifica più recente (confronto su updatedAt).
   • Le cancellazioni viaggiano come “lapidi” (documento con del=true) e si applicano agli altri dispositivi.
   • Lo Storico, la chat e le chiavi API NON vengono sincronizzati.
   • Ogni documento ha un campo `s` (ora del server) che permette di scaricare solo le novità.
   ============================================================ */
import {
  setHookModifica, getElemento, getElementiTutti, getImpostazione, setImpostazione,
  scriviElementoGrezzo, eliminaElementoGrezzo, setImpostazioneGrezza, setUtenteSync, setHookAttivita,
} from './db.js';
import { log } from './logger.js';
import { setHookCestinoSync, voceCestino, idCestino, applicaVoceRemota, togliVoceRemota } from './cestino.js';

/* Configurazione del progetto Firebase: la inserisce ogni utente nelle Impostazioni (non è scritta nel codice).
   Viene salvata solo su questo dispositivo (impostazione locale 'syncConfig'). */
let FB = null;            // { apiKey, projectId }
const dbUrl = () => `https://firestore.googleapis.com/v1/projects/${FB.projectId}/databases/(default)/documents`;
const CHIAVI_IMPOSTAZIONI = new Set(['raccolte', 'trackingLink', 'taskCampi', 'preferiti', 'procedure']);
const MAX_DOC = 950000;                     // limite Firestore ~1 MiB per documento
const PAGINA = 500, BLOCCO = 200;

let stato = { attivitaCoda: [], aperture: {}, email: null, uid: null, refresh: null, lastPull: { elementi: null, impostazioni: null, s_elementi: null, s_impostazioni: null, s_attivita: null },
  sporchi: [], impSporche: [], lapidi: {}, impT: {}, dim: {}, ultimaSync: null, errore: null, grandi: 0,
  cestinoSporchi: [], cestinoLapidi: {}, cestinoInit: false,   // 0.036: il Cestino viaggia come gli elementi
  spazio: null,      // spazio condiviso: { id, nome, admin:[email], membri:[email] }
  dove: {} };        // id → 'p' (privato) | 's' (condiviso): dove sta l'ultima copia inviata
let _attivita = [];   // registro attività condiviso (copia locale, max 500)
let _id = null, _scade = 0, _inCorso = false, _timer = null, _salva = null, _spazioT = 0;

/* ─── Stato persistente (impostazione locale “syncStato”: non finisce nei backup) ─── */
async function caricaStato() {
  const s = await getImpostazione('syncStato', null);
  if (s) stato = { ...stato, ...s, lastPull: { ...stato.lastPull, ...(s.lastPull || {}) }, dove: s.dove || {} };
  setUtenteSync(stato.email);
}
function salvaStato() {
  clearTimeout(_salva);
  _salva = setTimeout(() => { import('./db.js').then(m => m.setImpostazioneGrezza('syncStato', stato)).catch(() => {}); }, 400);
}
const annuncia = () => document.dispatchEvent(new CustomEvent('sync-stato'));
/** Legge apiKey e projectId dal blocco "firebaseConfig" copiato dalla console Firebase (JS o JSON) */
export function leggiConfig(testo) {
  const prendi = k => (String(testo).match(new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`)) || [])[1];
  const apiKey = prendi('apiKey'), projectId = prendi('projectId');
  if (!apiKey || !projectId) throw new Error('Non trovo apiKey e projectId: incolla tutto il blocco firebaseConfig.');
  return { apiKey, projectId };
}
export async function salvaConfig(testo) { FB = leggiConfig(testo); await setImpostazione('syncConfig', FB); annuncia(); }
export const configurato = () => !!FB;
/** Che cosa è in coda per l'invio (titoli, non solo il numero): serve a capire cosa resta “in attesa” */
export async function elencoInAttesa() {
  const NOMI = { raccolte: 'impostazioni: raccolte ticket', trackingLink: 'impostazioni: link tracking', taskCampi: 'impostazioni: campi dei task' };
  const righe = [];
  for (const id of stato.sporchi) { const el = await getElemento(id); righe.push(el ? `${el.raccoltaId ? 'ticket' : el.tipo}: “${el.titolo}”` : `elemento non più presente (${id.slice(0, 8)})`); }
  for (const k of stato.impSporche) righe.push(NOMI[k] || `impostazione ${k}`);
  const nl = Object.keys(stato.lapidi).length; if (nl) righe.push(`${nl} eliminazion${nl === 1 ? 'e' : 'i'} da propagare`);
  const nc = stato.cestinoSporchi.length + Object.keys(stato.cestinoLapidi).length; if (nc) righe.push(`${nc} voci del cestino`);
  return righe;
}
export const statoSync = () => ({
  configurato: !!FB, collegato: !!stato.uid, email: stato.email, ultimaSync: stato.ultimaSync, errore: stato.errore,
  inAttesa: stato.sporchi.length + stato.impSporche.length + Object.keys(stato.lapidi).length,
  spazio: stato.spazio, admin: isAdmin(),
  byte: Object.values(stato.dim).reduce((a, b) => a + b, 0), voci: Object.keys(stato.dim).length, grandi: stato.grandi, inCorso: _inCorso,
});

/* ─── Gancio sulle modifiche locali ──────────────────────────── */
function modificaLocale(tipo, id) {
  if (!stato.uid) return;
  if (tipo === 'el') { delete stato.lapidi[id]; if (!stato.sporchi.includes(id)) stato.sporchi.push(id); }
  else if (tipo === 'del') {
    const dove = stato.dove[id] || 'p';
    if (dove === 's' && !isAdmin()) return;      // nello spazio condiviso elimina solo l'amministratore
    stato.lapidi[id] = { t: Date.now(), s: dove }; stato.sporchi = stato.sporchi.filter(x => x !== id);
  }
  else if (tipo === 'imp') { if (!CHIAVI_IMPOSTAZIONI.has(id)) return; if (!stato.impSporche.includes(id)) stato.impSporche.push(id); }
  salvaStato(); pianifica(8000);
}
/* ─── Cestino sincronizzato (0.036) ───────────────────────────── */
function cestinoLocale(ev) {
  if (!stato.uid) return;
  if (ev.tipo === 'put') { delete stato.cestinoLapidi[ev.id]; if (!stato.cestinoSporchi.includes(ev.id)) stato.cestinoSporchi.push(ev.id); }
  else for (const { id, s } of ev.voci || []) {
    stato.cestinoSporchi = stato.cestinoSporchi.filter(x => x !== id);
    if (s === 's' && !isAdmin()) continue;                    // nello spazio condiviso toglie le voci solo l'amministratore
    stato.cestinoLapidi[id] = { t: Date.now(), s };
  }
  salvaStato(); pianifica(8000);
}
/* ─── Registro attività condiviso: chi ha fatto cosa sugli elementi condivisi ─── */
export const getAttivita = () => [..._attivita];
function registraAttivita({ tipo, id, titolo, voci }) {
  if (!stato.uid || !stato.spazio) return;
  const r = { id: crypto.randomUUID().replace(/-/g, '').slice(0, 14), q: new Date().toISOString(), chi: stato.email, tipo, el: id, titolo: titolo || '', ...(voci ? { voci } : {}) };
  _attivita.unshift(r); _attivita = _attivita.slice(0, 500);
  stato.attivitaCoda.push(r);
  setImpostazioneGrezza('attivitaCondivise', _attivita).catch(() => {});
  salvaStato(); pianifica(8000);
  document.dispatchEvent(new CustomEvent('attivita-cambiata'));
}
/** Segna che l'utente ha aperto un elemento condiviso (una sola riga ogni 10 minuti per persona ed elemento) */
export function registraApertura(el) {
  if (!el?.spazio || !stato.spazio || !stato.uid) return;
  const k = mail(stato.email) + '|' + el.id, ora = Date.now();
  if (ora - (stato.aperture[k] || 0) < 10 * 60 * 1000) return;
  stato.aperture[k] = ora;
  for (const x of Object.keys(stato.aperture)) if (ora - stato.aperture[x] > 3600000) delete stato.aperture[x];
  registraAttivita({ tipo: 'apre', id: el.id, titolo: el.titolo });
}

function pianifica(ms) { clearTimeout(_timer); _timer = setTimeout(() => sincronizza().catch(() => {}), ms); }

/* ─── Accesso ────────────────────────────────────────────────── */
async function chiamaJson(url, corpo, tipo = 'json') {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': tipo === 'json' ? 'application/json' : 'application/x-www-form-urlencoded' },
    body: tipo === 'json' ? JSON.stringify(corpo) : corpo,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j?.error?.message || ('Errore ' + r.status)); e.codice = j?.error?.message || r.status; throw e; }
  return j;
}
const messaggioAuth = c => ({
  INVALID_LOGIN_CREDENTIALS: 'Email o password non corrette.', INVALID_PASSWORD: 'Password non corretta.', EMAIL_NOT_FOUND: 'Utente non trovato.',
  INVALID_EMAIL: 'Email non valida.', TOO_MANY_ATTEMPTS_TRY_LATER: 'Troppi tentativi: riprova tra qualche minuto.', USER_DISABLED: 'Utente disabilitato.',
}[String(c).split(' ')[0]] || String(c));

export async function accedi(email, password) {
  if (!FB) throw new Error('Inserisci prima la configurazione Firebase.');
  try {
    const j = await chiamaJson(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FB.apiKey}`, { email, password, returnSecureToken: true });
    _id = j.idToken; _scade = Date.now() + (Number(j.expiresIn) - 60) * 1000;
    const nuovoUtente = stato.uid !== j.localId;
    stato = { ...stato, email, uid: j.localId, refresh: j.refreshToken, errore: null };
    if (nuovoUtente) { stato.lastPull = { elementi: null, impostazioni: null, s_elementi: null, s_impostazioni: null }; stato.spazio = null; stato.dove = {}; }
    setUtenteSync(email);
    // primo collegamento: tutto il Live locale va inviato
    stato.sporchi = (await getElementiTutti()).map(e => e.id);
    stato.impSporche = [...CHIAVI_IMPOSTAZIONI];
    salvaStato(); annuncia();
    log('Sincronizzazione: accesso eseguito', 'sync');
    await aggiornaSpazio(true).catch(() => {});
  } catch (e) { throw new Error(messaggioAuth(e.codice || e.message)); }
}
export async function esci() {
  log('Sincronizzazione: dispositivo scollegato da Firebase', 'sync');
  stato = { ...stato, email: null, uid: null, refresh: null, sporchi: [], impSporche: [], lapidi: {}, cestinoSporchi: [], cestinoLapidi: {}, cestinoInit: false, errore: null, ultimaSync: null, spazio: null };
  setUtenteSync(null); _id = null; _scade = 0; salvaStato(); annuncia();
}
async function token() {
  if (_id && Date.now() < _scade) return _id;
  const j = await chiamaJson(`https://securetoken.googleapis.com/v1/token?key=${FB.apiKey}`,
    `grant_type=refresh_token&refresh_token=${encodeURIComponent(stato.refresh)}`, 'form');
  _id = j.id_token; _scade = Date.now() + (Number(j.expires_in) - 60) * 1000; stato.refresh = j.refresh_token || stato.refresh;
  return _id;
}

/* ─── Contatore di letture/scritture Firestore (stima di questo dispositivo, solo locale) ─── */
let _cont = null, _contT = null;
const oggiChiave = () => new Date().toISOString().slice(0, 10);
async function conta(letture, scritture) {
  if (!letture && !scritture) return;
  if (!_cont) _cont = (await getImpostazione('syncContatori', null)) || {};
  const k = oggiChiave(); const g = _cont[k] || (_cont[k] = { r: 0, w: 0 }); g.r += letture; g.w += scritture;
  for (const d of Object.keys(_cont).sort().slice(0, -30)) delete _cont[d];     // tengo gli ultimi 30 giorni
  clearTimeout(_contT); _contT = setTimeout(() => { import('./db.js').then(m => m.setImpostazioneGrezza('syncContatori', _cont)).catch(() => {}); annuncia(); }, 1500);
}
export async function contatoriFirestore() {
  const c = _cont || (await getImpostazione('syncContatori', null)) || {}; _cont = c;
  const somma = n => Object.entries(c).filter(([d]) => d >= new Date(Date.now() - (n - 1) * 864e5).toISOString().slice(0, 10)).reduce((a, [, v]) => ({ r: a.r + v.r, w: a.w + v.w }), { r: 0, w: 0 });
  return { oggi: c[oggiChiave()] || { r: 0, w: 0 }, sette: somma(7) };
}

/* ─── Firestore (REST) ───────────────────────────────────────── */
async function fs(percorso, corpo, metodo = 'POST') {
  const t = await token();
  const r = await fetch(`${dbUrl()}${percorso}`, { method: metodo, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  try {   // contatore (stima locale): letture = documenti ricevuti, scritture = documenti inviati
    if (r.ok) conta(percorso.endsWith(':runQuery') ? Math.max(1, Array.isArray(j) ? j.filter(x => x.document).length : 0) : 0,
      percorso.endsWith(':commit') ? (corpo?.writes?.length || 0) : (metodo !== 'GET' && !percorso.endsWith(':runQuery') ? 1 : 0));
  } catch (_) { /* il contatore non deve mai bloccare la sincronizzazione */ }
  if (!r.ok) throw new Error((Array.isArray(j) ? j[0]?.error?.message : j?.error?.message) || ('Firestore ' + r.status));
  return j;
}
/* Percorso base: 'p' = spazio privato dell'utente, 's' = spazio condiviso */
const base = sc => sc === 's' ? `spazi/${stato.spazio.id}` : `utenti/${stato.uid}`;
const nomeDoc = (sc, coll, id) => `projects/${FB.projectId}/databases/(default)/documents/${base(sc)}/${coll}/${id}`;
const scritturaDoc = (sc, coll, id, j, t, del) => ({
  update: { name: nomeDoc(sc, coll, id), fields: { j: { stringValue: j }, t: { integerValue: String(t) }, del: { booleanValue: !!del } } },
  updateTransforms: [{ fieldPath: 's', setToServerValue: 'REQUEST_TIME' }],
});
const chiaveLP = (sc, coll) => (sc === 's' ? 's_' : '') + coll;

async function scarica(sc, coll, applica) {
  const lp = chiaveLP(sc, coll);
  let cursore = stato.lastPull[lp], n = 0;
  for (;;) {
    const sq = { from: [{ collectionId: coll }], orderBy: [{ field: { fieldPath: 's' }, direction: 'ASCENDING' }], limit: PAGINA };
    if (cursore) sq.where = { fieldFilter: { field: { fieldPath: 's' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: cursore } } };
    const prima = cursore;
    const righe = (await fs(`/${base(sc)}:runQuery`, { structuredQuery: sq })).filter(x => x.document);
    for (const { document: d } of righe) {
      const f = d.fields || {};
      await applica(d.name.split('/').pop(), f.j?.stringValue || '', Number(f.t?.integerValue || 0), !!f.del?.booleanValue);
      n++;
    }
    const ultimo = righe.length ? righe[righe.length - 1].document.fields?.s?.timestampValue : null;
    if (ultimo) cursore = ultimo;
    if (righe.length < PAGINA || !ultimo || ultimo === prima) break;
  }
  stato.lastPull[lp] = cursore;
  return n;
}

/* ─── Spazio condiviso ───────────────────────────────────────── */
const arr = f => (f?.arrayValue?.values || []).map(v => v.stringValue);
const valArr = a => ({ arrayValue: { values: a.map(x => ({ stringValue: x })) } });
const mail = e => String(e || '').trim().toLowerCase();
export const spazioAttivo = () => stato.spazio;
export function isAdmin() { return !!(stato.spazio && stato.email && stato.spazio.admin.includes(mail(stato.email))); }
/** Chi può eliminare: un elemento privato sempre; uno condiviso solo l'amministratore */
export const puoEliminare = el => !el?.spazio || isAdmin();

/** Cerca lo spazio di cui l'utente è membro (al massimo uno) e ne legge membri e ruoli */
export async function aggiornaSpazio(forza = false) {
  if (!stato.uid || !FB) return;
  if (!forza && Date.now() - _spazioT < 10 * 60 * 1000) return;
  const r = await fs(':runQuery', { structuredQuery: { from: [{ collectionId: 'spazi' }],
    where: { fieldFilter: { field: { fieldPath: 'membri' }, op: 'ARRAY_CONTAINS', value: { stringValue: mail(stato.email) } } }, limit: 5 } });
  _spazioT = Date.now();
  const d = r.find(x => x.document)?.document;
  const nuovo = d ? { id: d.name.split('/').pop(), nome: d.fields?.nome?.stringValue || 'Spazio condiviso', admin: arr(d.fields?.admin), membri: arr(d.fields?.membri) } : null;
  if ((nuovo?.id || null) !== (stato.spazio?.id || null)) log(nuovo ? `Spazio condiviso: “${nuovo.nome}”` : 'Spazio condiviso: non sei più membro di alcuno spazio', 'sync');
  stato.spazio = nuovo; salvaStato(); annuncia();
}
export async function creaSpazio(nome) {
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16), e = mail(stato.email);
  await fs(`/spazi?documentId=${id}`, { fields: { nome: { stringValue: (nome || 'Spazio condiviso').trim() }, admin: valArr([e]), membri: valArr([e]) } });
  await aggiornaSpazio(true); log('Spazio condiviso creato', 'sync');
}
/** Salva l'elenco dei membri (solo l'amministratore); gli amministratori sono sempre anche membri */
export async function salvaMembri(admin, membri) {
  const ad = [...new Set(admin.map(mail).filter(Boolean))], me = [...new Set([...membri.map(mail), ...ad].filter(Boolean))];
  if (!ad.length) throw new Error('Serve almeno un amministratore.');
  await fs(`/spazi/${stato.spazio.id}?updateMask.fieldPaths=admin&updateMask.fieldPaths=membri`, { fields: { admin: valArr(ad), membri: valArr(me) } }, 'PATCH');
  await aggiornaSpazio(true); log('Spazio condiviso: membri aggiornati', 'sync');
}

/* ─── Unione di due versioni dello stesso elemento condiviso ─────
   Per ogni campo vince la modifica più recente (_ft = quando è cambiato ogni campo);
   le note del diario si sommano (non se ne perde nessuna). */
const canon = o => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.fromEntries(Object.keys(v).sort().map(x => [x, v[x]])) : v);
const tsCampo = (el, f) => el._ft?.[f] ?? el._ft?._base ?? (Date.parse(el.updatedAt) || 0);
export function unisci(loc, rem) {
  const out = { ...loc }, ft = {};
  const NO = new Set(['id', '_ft', 'updatedAt', 'createdAt', 'diario', 'commenti', 'cron', 'campi', 'spazio', 'proprietario', 'modificatoDa']);
  for (const f of new Set([...Object.keys(loc), ...Object.keys(rem)])) {
    if (NO.has(f)) continue;
    const tl = tsCampo(loc, f), tr = tsCampo(rem, f);
    if (tr > tl) { if (rem[f] === undefined) delete out[f]; else out[f] = rem[f]; }
    if (loc._ft?.[f] != null || rem._ft?.[f] != null) ft[f] = Math.max(tl, tr);
  }
  const campi = {};
  for (const c of new Set([...Object.keys(loc.campi || {}), ...Object.keys(rem.campi || {})])) {
    const k = 'campi.' + c, tl = tsCampo(loc, k), tr = tsCampo(rem, k);
    const v = tr > tl ? rem.campi?.[c] : loc.campi?.[c];
    if (v !== undefined) campi[c] = v;
    if (loc._ft?.[k] != null || rem._ft?.[k] != null) ft[k] = Math.max(tl, tr);
  }
  out.campi = campi;
  for (const nome of ['diario', 'commenti', 'cron']) {      // note e commenti si sommano: non se ne perde nessuna
    if (!(loc[nome] || rem[nome])) continue;
    const m = new Map(); for (const v of [...(rem[nome] || []), ...(loc[nome] || [])]) m.set(v.id, v);
    out[nome] = [...m.values()].sort((a, b) => String(a.creato || a.data).localeCompare(String(b.creato || b.data)));
  }
  ft._base = Math.min(loc._ft?._base ?? Infinity, rem._ft?._base ?? Infinity); if (!isFinite(ft._base)) delete ft._base;
  out._ft = ft;
  out.updatedAt = (Date.parse(rem.updatedAt) || 0) > (Date.parse(loc.updatedAt) || 0) ? rem.updatedAt : loc.updatedAt;
  out.createdAt = loc.createdAt < rem.createdAt ? loc.createdAt : rem.createdAt;
  return out;
}

/* ─── Sincronizzazione ───────────────────────────────────────── */
export async function sincronizza() {
  if (!stato.uid || _inCorso) return null;
  if (!navigator.onLine) return null;
  _inCorso = true; annuncia();
  const es = { scaricati: 0, inviati: 0, eliminati: 0, grandi: 0 };
  try {
    await token();
    await aggiornaSpazio(false).catch(e => {
      // Regole Firestore dello spazio condiviso non ancora pubblicate = spazio non in uso: non è un errore (se ne parla solo aprendo “Spazio condiviso”)
      if (/permission|insufficient/i.test(e.message || '')) { _spazioT = Date.now(); stato.spazio = null; }
      else log('Spazio condiviso: ' + e.message, 'errore', 'sync');
    });
    const sid = stato.spazio?.id || null;
    let storicoIds = null;
    const idStorico = async () => storicoIds || (storicoIds = new Set((await (await import('./storico.js')).elencoStorico()).map(e => e.id)));
    const scopi = sid ? ['p', 's'] : ['p'];

    // 1) novità dagli altri dispositivi / dagli altri membri
    for (const sc of scopi) {
      await scarica(sc, 'elementi', async (id, j, t, del) => {
        const locale = await getElemento(id);
        const nelloScopo = locale && (sc === 's' ? locale.spazio === sid : !locale.spazio);
        if (del) {
          if (stato.dove[id] === sc || !locale) delete stato.dim[id];
          if (nelloScopo && (Date.parse(locale.updatedAt) || 0) <= t) { await eliminaElementoGrezzo(id); es.eliminati++; stato.sporchi = stato.sporchi.filter(x => x !== id); }
          if (stato.dove[id] === sc) delete stato.dove[id];
          return;
        }
        const L = stato.lapidi[id];
        if (L && L.s === sc && L.t >= t) return;                          // l'ho cancellato io dopo
        let el; try { el = JSON.parse(j); } catch (_) { return; }
        if ((await idStorico()).has(id)) return;                          // archiviato qui: resta nello Storico
        if (sc === 's') el.spazio = sid;
        if (!locale) { stato.dim[id] = j.length; await scriviElementoGrezzo(el); es.scaricati++; stato.dove[id] = sc; return; }
        if (sc === 's') {
          if (locale.spazio !== sid) return;                             // qui è tornato privato: vale la mia scelta
          const u = unisci(locale, el);
          if (canon(u) !== canon(locale)) { await scriviElementoGrezzo(u); es.scaricati++; }
          if (canon(u) !== canon(el)) { if (!stato.sporchi.includes(id)) stato.sporchi.push(id); }     // contiene anche mie modifiche: da inviare
          else stato.sporchi = stato.sporchi.filter(x => x !== id);
          stato.dim[id] = j.length; stato.dove[id] = 's';
        } else {
          if (locale.spazio) return;                                     // qui è condiviso: la copia privata non conta
          stato.dim[id] = j.length;
          if ((Date.parse(locale.updatedAt) || 0) < t) {
            await scriviElementoGrezzo(el); es.scaricati++;
            stato.sporchi = stato.sporchi.filter(x => x !== id); delete stato.lapidi[id]; stato.dove[id] = 'p';
          }
        }
      });
      if (sc === 's') {
        let nuove = 0;
        await scarica('s', 'attivita', async (id, j) => {
          try { const r = JSON.parse(j); if (!_attivita.some(x => x.id === r.id)) { _attivita.push(r); nuove++; } } catch (_) { /* voce non valida */ }
        });
        if (nuove) { _attivita.sort((a, b) => String(b.q).localeCompare(String(a.q))); _attivita = _attivita.slice(0, 500); setImpostazioneGrezza('attivitaCondivise', _attivita).catch(() => {}); document.dispatchEvent(new CustomEvent('attivita-cambiata')); }
      }
      await scarica(sc, 'cestino', async (id, j, t, del) => {
        if (del) {
          if (stato.cestinoSporchi.includes(id)) return;                  // ho una voce più recente ancora da inviare: la lapide è vecchia
          const mia = await voceCestino(id);
          if (!mia || (Date.parse(mia.eliminatoIl) || 0) <= t) await togliVoceRemota(id);
          return;
        }
        if (stato.cestinoLapidi[id]) return;                              // l'ho appena tolto io
        let v; try { v = JSON.parse(j); } catch (_) { return; }
        if (await getElemento(v?.id)) return;                             // l'elemento è già tornato nel Live: non serve nel cestino
        if (sc === 's') v.elemento.spazio = sid;
        if (await applicaVoceRemota(v)) es.scaricati++;
      });
      await scarica(sc, 'impostazioni', async (chiave, j, t) => {
        const k = chiaveLP(sc, chiave);
        if (!CHIAVI_IMPOSTAZIONI.has(chiave) || (sc === 's' && chiave !== 'raccolte' && chiave !== 'taskCampi') || t <= (stato.impT[k] || 0)) return;
        try {
          let v = JSON.parse(j);
          if (chiave === 'raccolte') {
            const loc = await getImpostazione('raccolte', []) || [];
            // le definizioni condivise e quelle private vivono in due documenti diversi: le ricompongo
            if (sc === 'p') v = [...v.filter(r => !r.spazio), ...loc.filter(r => r.spazio)];
            else v = [...loc.filter(r => r.spazio !== sid), ...v.filter(r => !loc.some(l => l.id === r.id && !l.spazio)).map(r => ({ ...r, spazio: sid }))];
          }
          await setImpostazioneGrezza(chiave, v); if (chiave === 'preferiti') import('./preferiti.js').then(p => p.ricaricaPreferiti()); stato.impT[k] = t; if (sc === 'p') stato.impSporche = stato.impSporche.filter(x => x !== chiave); es.scaricati++;
        } catch (_) { /* dato non valido */ }
      });
    }

    // 2) le mie modifiche
    const scritture = [], inviatiEl = [], inviatiImp = [];
    stato.grandi = 0;
    for (const id of [...stato.sporchi]) {
      const el = await getElemento(id); if (!el) { stato.sporchi = stato.sporchi.filter(x => x !== id); continue; }
      const dest = el.spazio ? (el.spazio === sid ? 's' : null) : 'p';
      if (!dest) { stato.sporchi = stato.sporchi.filter(x => x !== id); log(`Sincronizzazione: “${el.titolo}” è condiviso in uno spazio a cui non hai accesso: resta solo su questo dispositivo`, 'sync'); continue; }
      const j = JSON.stringify(el);
      if (new Blob([j]).size > MAX_DOC) { stato.grandi++; stato.sporchi = stato.sporchi.filter(x => x !== id); log(`Sincronizzazione: “${el.titolo}” è troppo grande per Firebase (immagini?) e resta solo su questo dispositivo`, 'sync'); continue; }
      const prima = stato.dove[id];
      // cambio di visibilità: tolgo la copia dal posto precedente (dallo spazio condiviso solo l'amministratore)
      if (prima && prima !== dest && !(prima === 's' && !isAdmin())) scritture.push(scritturaDoc(prima, 'elementi', id, '', Date.now(), true));
      scritture.push(scritturaDoc(dest, 'elementi', id, j, Date.parse(el.updatedAt) || Date.now(), false)); inviatiEl.push([id, j.length, dest]);
    }
    if (!stato.cestinoInit) { for (const id of await idCestino()) if (!stato.cestinoSporchi.includes(id)) stato.cestinoSporchi.push(id); stato.cestinoInit = true; }   // primo invio del cestino già presente
    const cestinoInviati = [];
    for (const id of [...stato.cestinoSporchi]) {
      const v = await voceCestino(id); if (!v) { stato.cestinoSporchi = stato.cestinoSporchi.filter(x => x !== id); continue; }
      const dest = v.elemento?.spazio ? (v.elemento.spazio === sid ? 's' : null) : 'p';
      const j = JSON.stringify(v);
      if (!dest || new Blob([j]).size > MAX_DOC) { stato.cestinoSporchi = stato.cestinoSporchi.filter(x => x !== id); continue; }   // troppo grande o spazio non accessibile: resta locale
      scritture.push(scritturaDoc(dest, 'cestino', id, j, Date.parse(v.eliminatoIl) || Date.now(), false)); cestinoInviati.push(id);
    }
    for (const [id, L] of Object.entries(stato.cestinoLapidi)) { if (L.s === 's' && !sid) continue; scritture.push(scritturaDoc(L.s, 'cestino', id, '', L.t, true)); }
    if (sid) for (const r of stato.attivitaCoda) scritture.push(scritturaDoc('s', 'attivita', r.id, JSON.stringify(r), Date.parse(r.q) || Date.now(), false));
    const nCoda = stato.attivitaCoda.length;
    for (const [id, v] of Object.entries(stato.lapidi)) { const L = typeof v === 'number' ? { t: v, s: 'p' } : v; if (L.s === 's' && !sid) continue; scritture.push(scritturaDoc(L.s, 'elementi', id, '', L.t, true)); }
    for (const k of [...stato.impSporche]) {
      const v = await getImpostazione(k, null);
      // impostazione mai salvata su questo dispositivo (es. link tracking o campi task mai modificati): non c'è nulla da inviare.
      // Prima restava “in attesa” per sempre e la Dashboard mostrava “2 modifiche in attesa di invio” anche a sincronizzazione riuscita.
      if (v == null) { stato.impSporche = stato.impSporche.filter(x => x !== k); continue; }
      const t = Date.now();
      if (k === 'raccolte') {
        scritture.push(scritturaDoc('p', 'impostazioni', k, JSON.stringify(v.filter(r => !r.spazio)), t, false)); inviatiImp.push([k, t]);
        const cond = v.filter(r => r.spazio && r.spazio === sid);
        if (sid && (cond.length || stato.impT['s_raccolte'])) { scritture.push(scritturaDoc('s', 'impostazioni', k, JSON.stringify(cond), t, false)); stato.impT['s_raccolte'] = t; }
      } else {
        scritture.push(scritturaDoc('p', 'impostazioni', k, JSON.stringify(v), t, false)); inviatiImp.push([k, t]);
        if (k === 'taskCampi' && sid && isAdmin()) { scritture.push(scritturaDoc('s', 'impostazioni', k, JSON.stringify(v), t, false)); stato.impT['s_taskCampi'] = t; }   // i campi dei task valgono per tutto lo spazio
      }
    }
    for (let i = 0; i < scritture.length; i += BLOCCO)
      await fs(':commit', { writes: scritture.slice(i, i + BLOCCO) });
    es.inviati = scritture.length;
    inviatiEl.forEach(([id, n, d]) => { stato.dim[id] = n; stato.dove[id] = d; });
    stato.sporchi = stato.sporchi.filter(id => !inviatiEl.some(([x]) => x === id));
    inviatiImp.forEach(([k, t]) => { stato.impT[k] = t; });
    stato.impSporche = stato.impSporche.filter(k => !inviatiImp.some(([x]) => x === k));
    for (const id of Object.keys(stato.lapidi)) { delete stato.dim[id]; delete stato.dove[id]; }
    stato.lapidi = {};
    stato.cestinoSporchi = stato.cestinoSporchi.filter(id => !cestinoInviati.includes(id));
    stato.cestinoLapidi = Object.fromEntries(Object.entries(stato.cestinoLapidi).filter(([, L]) => L.s === 's' && !sid));
    if (sid) stato.attivitaCoda = stato.attivitaCoda.slice(nCoda);

    stato.ultimaSync = new Date().toISOString(); stato.errore = null;
    if (es.scaricati || es.eliminati) document.dispatchEvent(new CustomEvent('storico-cambiato'));
    // se non è cambiato nulla non scrivo niente: ogni 3 minuti riempirebbe il registro di righe inutili
    if (es.scaricati || es.inviati || es.eliminati) log(`Sincronizzazione: scaricati ${es.scaricati}, inviati ${es.inviati}, eliminati ${es.eliminati}`, 'sync');
    return es;
  } catch (e) {
    stato.errore = e.message || String(e);
    log('Sincronizzazione: ' + stato.errore, 'errore', 'sync');
    throw e;
  } finally { _inCorso = false; salvaStato(); annuncia(); }
}

/* ─── Avvio ──────────────────────────────────────────────────── */
export async function initSync() {
  await caricaStato();
  FB = await getImpostazione('syncConfig', null);
  if (!FB && stato.uid) { stato = { ...stato, uid: null, email: null, refresh: null }; }   // collegato con la vecchia versione: serve la configurazione
  setHookModifica(modificaLocale);
  setHookCestinoSync(cestinoLocale);
  setHookAttivita(registraAttivita);
  _attivita = (await getImpostazione('attivitaCondivise', [])) || [];
  window.addEventListener('online', () => pianifica(1500));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pianifica(1500);
    // chiusura della finestra: provo a inviare subito le modifiche ancora in attesa (i dati locali sono già salvati)
    else if (stato.uid && (stato.sporchi.length || stato.impSporche.length || stato.cestinoSporchi.length || Object.keys(stato.lapidi).length || Object.keys(stato.cestinoLapidi).length || stato.attivitaCoda.length)) sincronizza().catch(() => {});
  });
  setInterval(() => { if (stato.uid) sincronizza().catch(() => {}); }, 3 * 60 * 1000);
  if (stato.uid) pianifica(2500);
  annuncia();
}

/* ─── Finestra di accesso e riquadro nelle Impostazioni ──────── */
export function apriAccesso() {
  document.getElementById('sync-overlay')?.remove();
  const ov = document.createElement('div'); ov.id = 'sync-overlay'; ov.className = 'rac-overlay';
  ov.innerHTML = `<div class="rac-modale" role="dialog" aria-modal="true" style="max-width:420px">
    <div class="rac-m-testa"><strong style="font-size:1.1rem;flex:1">☁️ Accedi a Firebase</strong><button type="button" class="btn btn-ghost" data-x>✕</button></div>
    <div class="rac-m-corpo">
      <div class="rac-m-info">Serve un tuo progetto Firebase gratuito (guida nel README del repository). Copia dalla console Firebase il blocco <code>firebaseConfig</code> e incollalo qui: resta solo su questo dispositivo.</div>
      <label class="rac-f-nome">Configurazione Firebase</label>
      <textarea class="form-input" id="sy-cfg" rows="5" placeholder='const firebaseConfig = { apiKey: "…", projectId: "…", … };'>${FB ? 'apiKey: "' + FB.apiKey + '", projectId: "' + FB.projectId + '"' : ''}</textarea>
      <div class="rac-m-info">Poi l'email e la password dell'utente creato in Firebase. La password non viene salvata: resta solo un codice di accesso su questo dispositivo.</div>
      <label class="rac-f-nome">Email</label><input class="form-input" id="sy-email" type="email" autocomplete="username" value="${(stato.email || '').replace(/"/g, '')}">
      <label class="rac-f-nome">Password</label><input class="form-input" id="sy-pw" type="password" autocomplete="current-password">
      <div id="sy-err" class="rac-m-info" style="color:var(--danger,#E04860)"></div>
      <div><button type="button" class="btn btn-primary" id="sy-ok">Accedi e sincronizza</button></div>
    </div></div>`;
  document.body.appendChild(ov);
  const chiudi = () => ov.remove();
  ov.addEventListener('mousedown', e => { if (e.target === ov) chiudi(); });
  ov.querySelector('[data-x]').onclick = chiudi;
  const vai = async () => {
    const b = ov.querySelector('#sy-ok'), er = ov.querySelector('#sy-err'); b.disabled = true; er.textContent = '';
    try { await salvaConfig(ov.querySelector('#sy-cfg').value); await accedi(ov.querySelector('#sy-email').value.trim(), ov.querySelector('#sy-pw').value); chiudi(); sincronizza().catch(() => {}); }
    catch (e) { er.textContent = '⚠️ ' + e.message; b.disabled = false; }
  };
  ov.querySelector('#sy-ok').onclick = vai;
  ov.querySelector('#sy-pw').addEventListener('keydown', e => { if (e.key === 'Enter') vai(); });
  ov.querySelector('#sy-email').focus();
}

/* ─── Finestra “Spazio condiviso”: creazione, membri e regole Firestore ─── */
export const REGOLE_FIRESTORE = [
  "rules_version = '2';",
  "service cloud.firestore {",
  "  match /databases/{database}/documents {",
  "    // Spazio privato di ogni utente",
  "    match /utenti/{uid}/{documento=**} {",
  "      allow read, write: if request.auth != null && request.auth.uid == uid;",
  "    }",
  "    // Spazi condivisi: i membri sono elencati per email nel documento dello spazio",
  "    function membro(sid) { return request.auth != null && request.auth.token.email in get(/databases/$(database)/documents/spazi/$(sid)).data.membri; }",
  "    function admin(sid)  { return request.auth != null && request.auth.token.email in get(/databases/$(database)/documents/spazi/$(sid)).data.admin; }",
  "    match /spazi/{sid} {",
  "      allow read: if request.auth != null && request.auth.token.email in resource.data.membri;",
  "      allow create: if request.auth != null && request.auth.token.email in request.resource.data.admin && request.auth.token.email in request.resource.data.membri;",
  "      allow update: if request.auth != null && request.auth.token.email in resource.data.admin && request.auth.token.email in request.resource.data.admin;",
  "      allow delete: if request.auth != null && request.auth.token.email in resource.data.admin;",
  "      match /{coll}/{id} {",
  "        allow read: if membro(sid);",
  "        // Tutti i membri creano e modificano; eliminare (documento con del=true) solo l'amministratore",
  "        allow create, update: if membro(sid) && (request.resource.data.del != true || admin(sid));",
  "        allow delete: if admin(sid);",
  "      }",
  "    }",
  "  }",
  "}",
].join('\n');

export function apriSpazio() {
  document.getElementById('spazio-overlay')?.remove();
  const ov = document.createElement('div'); ov.id = 'spazio-overlay'; ov.className = 'rac-overlay';
  const e = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const disegna = () => {
    const sp = stato.spazio, adm = isAdmin();
    const righe = sp ? sp.membri.map(m => `<div class="sp-riga"><span>${e(m)}${m === mail(stato.email) ? ' (tu)' : ''}</span>
        <span class="sp-ruolo">${sp.admin.includes(m) ? 'Amministratore' : 'Utente'}</span>
        ${adm && m !== mail(stato.email) ? `<button type="button" class="btn btn-ghost" data-ruolo="${e(m)}">${sp.admin.includes(m) ? 'Rendi Utente' : 'Rendi Admin'}</button><button type="button" class="btn btn-ghost" data-togli="${e(m)}">✕</button>` : ''}</div>`).join('') : '';
    ov.innerHTML = `<div class="rac-modale" role="dialog" aria-modal="true" style="max-width:560px">
      <div class="rac-m-testa"><strong style="font-size:1.1rem;flex:1">👥 Spazio condiviso</strong><button type="button" class="btn btn-ghost" data-x>✕</button></div>
      <div class="rac-m-corpo">
        ${!sp ? `<div class="rac-m-info">Non fai ancora parte di uno spazio condiviso. Se te l'hanno creato, chiedi all'amministratore di aggiungere la tua email (${e(stato.email || '')}). Altrimenti creane uno: ne diventi l'amministratore.</div>
          <label class="rac-f-nome">Nome dello spazio</label><input class="form-input" id="sp-nome" value="Spazio condiviso" maxlength="40">
          <div><button type="button" class="btn btn-primary" id="sp-crea">Crea spazio condiviso</button></div>`
        : `<div class="rac-m-info"><strong>${e(sp.nome)}</strong> · il tuo ruolo: <strong>${adm ? 'Amministratore' : 'Utente'}</strong>. ${adm ? 'Puoi gestire i membri ed eliminare gli elementi condivisi.' : 'Puoi creare e modificare gli elementi condivisi; eliminare e togliere dalla condivisione spetta all\'amministratore.'}</div>
          <label class="rac-f-nome">Membri</label><div class="sp-lista">${righe}</div>
          ${adm ? `<label class="rac-f-nome">Aggiungi un membro</label>
            <div class="rac-m-info">Prima crea l'utente in Firebase (Authentication › Utenti › Aggiungi utente), poi scrivi qui la sua email.</div>
            <div style="display:flex;gap:8px"><input class="form-input" id="sp-mail" type="email" placeholder="nome@esempio.it" style="flex:1"><button type="button" class="btn btn-primary" id="sp-aggiungi">Aggiungi</button></div>` : ''}`}
        <div id="sp-err" class="rac-m-info" style="color:var(--danger,#E04860)"></div>
        <details class="sp-regole"><summary>Regole di Firestore da incollare (una volta sola, solo per l'amministratore)</summary>
          <div class="rac-m-info">Console Firebase › Firestore Database › scheda Regole: sostituisci tutto con questo testo e premi Pubblica.</div>
          <textarea class="form-input" id="sp-regole" rows="9" readonly style="font-family:monospace;font-size:.72rem"></textarea>
          <button type="button" class="btn btn-secondary" id="sp-copia">📋 Copia le regole</button>
        </details>
      </div></div>`;
    ov.querySelector('#sp-regole').value = REGOLE_FIRESTORE;
    ov.querySelector('[data-x]').onclick = () => ov.remove();
    const err = m => { ov.querySelector('#sp-err').textContent = m ? '⚠️ ' + m : ''; };
    const esegui = async f => { try { err(''); await f(); await sincronizza().catch(() => {}); disegna(); } catch (x) { err(/PERMISSION|permission/.test(x.message) ? 'Permesso negato: pubblica le regole di Firestore (sezione qui sotto) e riprova.' : x.message); } };
    ov.querySelector('#sp-copia').onclick = () => navigator.clipboard?.writeText(REGOLE_FIRESTORE).then(() => { ov.querySelector('#sp-copia').textContent = '✅ Copiate'; });
    ov.querySelector('#sp-crea')?.addEventListener('click', () => esegui(() => creaSpazio(ov.querySelector('#sp-nome').value)));
    ov.querySelector('#sp-aggiungi')?.addEventListener('click', () => esegui(async () => {
      const m = mail(ov.querySelector('#sp-mail').value); if (!/^\S+@\S+\.\S+$/.test(m)) throw new Error('Email non valida.');
      await salvaMembri(stato.spazio.admin, [...stato.spazio.membri, m]);
    }));
    ov.querySelectorAll('[data-togli]').forEach(b => b.onclick = () => { if (confirm(`Togliere ${b.dataset.togli} dallo spazio?`)) esegui(() => salvaMembri(stato.spazio.admin.filter(x => x !== b.dataset.togli), stato.spazio.membri.filter(x => x !== b.dataset.togli))); });
    ov.querySelectorAll('[data-ruolo]').forEach(b => b.onclick = () => esegui(() => { const m = b.dataset.ruolo, ad = stato.spazio.admin.includes(m); return salvaMembri(ad ? stato.spazio.admin.filter(x => x !== m) : [...stato.spazio.admin, m], stato.spazio.membri); }));
  };
  document.body.appendChild(ov); disegna();
  ov.addEventListener('mousedown', ev => { if (ev.target === ov) ov.remove(); });
  aggiornaSpazio(true).then(disegna).catch(() => {});
}

const ora = iso => iso ? new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : 'mai';
export function aggiornaRiquadroSync() {
  const box = document.getElementById('sync-stato'); if (!box) return;
  const s = statoSync();
  box.innerHTML = s.collegato
    ? `Collegato come <strong>${s.email}</strong>. ${s.inCorso ? 'Sincronizzo…' : 'Ultima sincronizzazione: ' + ora(s.ultimaSync) + '.'}` +
      `${s.spazio ? ` Spazio condiviso: <strong>${s.spazio.nome}</strong> (${s.admin ? 'amministratore' : 'utente'}).` : ''}${s.inAttesa ? ` In attesa di invio: ${s.inAttesa}.` : ''}${s.grandi ? ` ⚠️ ${s.grandi} voci troppo grandi restano solo qui.` : ''}${s.errore ? `<br><span style="color:var(--danger,#E04860)">⚠️ ${s.errore}</span>` : ''}`
    : (s.configurato ? 'Non collegato: i dati restano solo su questo dispositivo.' : 'Non configurato: per sincronizzare serve un tuo progetto Firebase (premi Accedi e segui la guida).');
  if (s.collegato) contatoriFirestore().then(c => { const b = document.getElementById('sync-stato'); if (b && !b.querySelector('.sync-cont')) b.insertAdjacentHTML('beforeend', `<div class="sync-cont" style="margin-top:6px;font-size:.78rem;color:var(--text-muted)">📊 Firestore su questo dispositivo — oggi: ${c.oggi.r} letture, ${c.oggi.w} scritture · ultimi 7 giorni: ${c.sette.r} / ${c.sette.w}. Limiti gratuiti giornalieri: 50.000 letture, 20.000 scritture (il dato ufficiale è in Firebase → Firestore → Utilizzo).</div>`); }).catch(() => {});
  document.getElementById('btn-sync-accedi')?.toggleAttribute('hidden', s.collegato);
  document.getElementById('btn-sync-ora')?.toggleAttribute('hidden', !s.collegato);
  document.getElementById('btn-sync-esci')?.toggleAttribute('hidden', !s.collegato);
  document.getElementById('btn-sync-spazio')?.toggleAttribute('hidden', !s.collegato);
}
document.addEventListener('sync-stato', aggiornaRiquadroSync);
