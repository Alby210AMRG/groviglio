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
  scriviElementoGrezzo, eliminaElementoGrezzo, setImpostazioneGrezza,
} from './db.js';
import { log } from './logger.js';

/* Configurazione del progetto Firebase: la inserisce ogni utente nelle Impostazioni (non è scritta nel codice).
   Viene salvata solo su questo dispositivo (impostazione locale 'syncConfig'). */
let FB = null;            // { apiKey, projectId }
const dbUrl = () => `https://firestore.googleapis.com/v1/projects/${FB.projectId}/databases/(default)/documents`;
const CHIAVI_IMPOSTAZIONI = new Set(['raccolte', 'trackingLink']);
const MAX_DOC = 950000;                     // limite Firestore ~1 MiB per documento
const PAGINA = 500, BLOCCO = 200;

let stato = { email: null, uid: null, refresh: null, lastPull: { elementi: null, impostazioni: null },
  sporchi: [], impSporche: [], lapidi: {}, impT: {}, dim: {}, ultimaSync: null, errore: null, grandi: 0 };
let _id = null, _scade = 0, _inCorso = false, _timer = null, _salva = null;

/* ─── Stato persistente (impostazione locale “syncStato”: non finisce nei backup) ─── */
async function caricaStato() {
  const s = await getImpostazione('syncStato', null);
  if (s) stato = { ...stato, ...s, lastPull: { ...stato.lastPull, ...(s.lastPull || {}) } };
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
export const statoSync = () => ({
  configurato: !!FB, collegato: !!stato.uid, email: stato.email, ultimaSync: stato.ultimaSync, errore: stato.errore,
  inAttesa: stato.sporchi.length + stato.impSporche.length + Object.keys(stato.lapidi).length,
  byte: Object.values(stato.dim).reduce((a, b) => a + b, 0), voci: Object.keys(stato.dim).length, grandi: stato.grandi, inCorso: _inCorso,
});

/* ─── Gancio sulle modifiche locali ──────────────────────────── */
function modificaLocale(tipo, id) {
  if (!stato.uid) return;
  if (tipo === 'el') { delete stato.lapidi[id]; if (!stato.sporchi.includes(id)) stato.sporchi.push(id); }
  else if (tipo === 'del') { stato.lapidi[id] = Date.now(); stato.sporchi = stato.sporchi.filter(x => x !== id); }
  else if (tipo === 'imp') { if (!CHIAVI_IMPOSTAZIONI.has(id)) return; if (!stato.impSporche.includes(id)) stato.impSporche.push(id); }
  salvaStato(); pianifica(8000);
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
    if (nuovoUtente) stato.lastPull = { elementi: null, impostazioni: null };
    // primo collegamento: tutto il Live locale va inviato
    stato.sporchi = (await getElementiTutti()).map(e => e.id);
    stato.impSporche = [...CHIAVI_IMPOSTAZIONI];
    salvaStato(); annuncia();
    log('Sincronizzazione: accesso eseguito', 'sistema');
  } catch (e) { throw new Error(messaggioAuth(e.codice || e.message)); }
}
export async function esci() {
  stato = { ...stato, email: null, uid: null, refresh: null, sporchi: [], impSporche: [], lapidi: {}, errore: null, ultimaSync: null };
  _id = null; _scade = 0; salvaStato(); annuncia();
}
async function token() {
  if (_id && Date.now() < _scade) return _id;
  const j = await chiamaJson(`https://securetoken.googleapis.com/v1/token?key=${FB.apiKey}`,
    `grant_type=refresh_token&refresh_token=${encodeURIComponent(stato.refresh)}`, 'form');
  _id = j.id_token; _scade = Date.now() + (Number(j.expires_in) - 60) * 1000; stato.refresh = j.refresh_token || stato.refresh;
  return _id;
}

/* ─── Firestore (REST) ───────────────────────────────────────── */
async function fs(percorso, corpo) {
  const t = await token();
  const r = await fetch(`${dbUrl()}${percorso}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((Array.isArray(j) ? j[0]?.error?.message : j?.error?.message) || ('Firestore ' + r.status));
  return j;
}
const nomeDoc = (coll, id) => `projects/${FB.projectId}/databases/(default)/documents/utenti/${stato.uid}/${coll}/${id}`;
const scritturaDoc = (coll, id, j, t, del) => ({
  update: { name: nomeDoc(coll, id), fields: { j: { stringValue: j }, t: { integerValue: String(t) }, del: { booleanValue: !!del } } },
  updateTransforms: [{ fieldPath: 's', setToServerValue: 'REQUEST_TIME' }],
});

async function scarica(coll, applica) {
  let cursore = stato.lastPull[coll], n = 0;
  for (;;) {
    const sq = { from: [{ collectionId: coll }], orderBy: [{ field: { fieldPath: 's' }, direction: 'ASCENDING' }], limit: PAGINA };
    if (cursore) sq.where = { fieldFilter: { field: { fieldPath: 's' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: cursore } } };
    const prima = cursore;
    const righe = (await fs(`/utenti/${stato.uid}:runQuery`, { structuredQuery: sq })).filter(x => x.document);
    for (const { document: d } of righe) {
      const f = d.fields || {};
      await applica(d.name.split('/').pop(), f.j?.stringValue || '', Number(f.t?.integerValue || 0), !!f.del?.booleanValue);
      n++;
    }
    const ultimo = righe.length ? righe[righe.length - 1].document.fields?.s?.timestampValue : null;
    if (ultimo) cursore = ultimo;
    if (righe.length < PAGINA || !ultimo || ultimo === prima) break;
  }
  stato.lastPull[coll] = cursore;
  return n;
}

/* ─── Sincronizzazione ───────────────────────────────────────── */
export async function sincronizza() {
  if (!stato.uid || _inCorso) return null;
  if (!navigator.onLine) return null;
  _inCorso = true; annuncia();
  const es = { scaricati: 0, inviati: 0, eliminati: 0, grandi: 0 };
  try {
    await token();
    let storicoIds = null;
    const idStorico = async () => storicoIds || (storicoIds = new Set((await (await import('./storico.js')).elencoStorico()).map(e => e.id)));

    // 1) novità dagli altri dispositivi
    await scarica('elementi', async (id, j, t, del) => {
      const locale = await getElemento(id);
      if (del) {
        stato.dim = Object.fromEntries(Object.entries(stato.dim).filter(([k]) => k !== id));
        if (locale && (Date.parse(locale.updatedAt) || 0) <= t) { await eliminaElementoGrezzo(id); es.eliminati++; }
        stato.sporchi = stato.sporchi.filter(x => x !== id);
        return;
      }
      if (stato.lapidi[id] && stato.lapidi[id] >= t) return;          // l'ho cancellato io dopo
      let el; try { el = JSON.parse(j); } catch (_) { return; }
      stato.dim[id] = j.length;
      if ((await idStorico()).has(id)) return;                          // archiviato qui: resta nello Storico
      if (!locale || (Date.parse(locale.updatedAt) || 0) < t) {
        await scriviElementoGrezzo(el); es.scaricati++;
        stato.sporchi = stato.sporchi.filter(x => x !== id);
        delete stato.lapidi[id];
      }
    });
    await scarica('impostazioni', async (chiave, j, t) => {
      if (!CHIAVI_IMPOSTAZIONI.has(chiave) || t <= (stato.impT[chiave] || 0)) return;
      try { await setImpostazioneGrezza(chiave, JSON.parse(j)); stato.impT[chiave] = t; stato.impSporche = stato.impSporche.filter(x => x !== chiave); es.scaricati++; } catch (_) { /* dato non valido */ }
    });

    // 2) le mie modifiche
    const scritture = [], inviatiEl = [], inviatiImp = [];
    stato.grandi = 0;
    for (const id of [...stato.sporchi]) {
      const el = await getElemento(id); if (!el) { stato.sporchi = stato.sporchi.filter(x => x !== id); continue; }
      const j = JSON.stringify(el);
      if (new Blob([j]).size > MAX_DOC) { stato.grandi++; stato.sporchi = stato.sporchi.filter(x => x !== id); log(`Sincronizzazione: “${el.titolo}” è troppo grande per Firebase (immagini?) e resta solo su questo dispositivo`, 'errore'); continue; }
      scritture.push(scritturaDoc('elementi', id, j, Date.parse(el.updatedAt) || Date.now(), false)); inviatiEl.push([id, j.length]);
    }
    for (const [id, t] of Object.entries(stato.lapidi)) scritture.push(scritturaDoc('elementi', id, '', t, true));
    for (const k of [...stato.impSporche]) {
      const v = await getImpostazione(k, null); if (v == null) continue;
      const t = Date.now(); scritture.push(scritturaDoc('impostazioni', k, JSON.stringify(v), t, false)); inviatiImp.push([k, t]);
    }
    for (let i = 0; i < scritture.length; i += BLOCCO)
      await fs(':commit', { writes: scritture.slice(i, i + BLOCCO) });
    es.inviati = scritture.length;
    inviatiEl.forEach(([id, n]) => { stato.dim[id] = n; });
    stato.sporchi = stato.sporchi.filter(id => !inviatiEl.some(([x]) => x === id));
    inviatiImp.forEach(([k, t]) => { stato.impT[k] = t; });
    stato.impSporche = stato.impSporche.filter(k => !inviatiImp.some(([x]) => x === k));
    for (const id of Object.keys(stato.lapidi)) delete stato.dim[id];
    stato.lapidi = {};

    stato.ultimaSync = new Date().toISOString(); stato.errore = null;
    if (es.scaricati || es.eliminati) document.dispatchEvent(new CustomEvent('storico-cambiato'));
    log(`Sincronizzazione: scaricati ${es.scaricati}, inviati ${es.inviati}, eliminati ${es.eliminati}`, 'sistema');
    return es;
  } catch (e) {
    stato.errore = e.message || String(e);
    log('Sincronizzazione: ' + stato.errore, 'errore');
    throw e;
  } finally { _inCorso = false; salvaStato(); annuncia(); }
}

/* ─── Avvio ──────────────────────────────────────────────────── */
export async function initSync() {
  await caricaStato();
  FB = await getImpostazione('syncConfig', null);
  if (!FB && stato.uid) { stato = { ...stato, uid: null, email: null, refresh: null }; }   // collegato con la vecchia versione: serve la configurazione
  setHookModifica(modificaLocale);
  window.addEventListener('online', () => pianifica(1500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pianifica(1500); });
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

const ora = iso => iso ? new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : 'mai';
export function aggiornaRiquadroSync() {
  const box = document.getElementById('sync-stato'); if (!box) return;
  const s = statoSync();
  box.innerHTML = s.collegato
    ? `Collegato come <strong>${s.email}</strong>. ${s.inCorso ? 'Sincronizzo…' : 'Ultima sincronizzazione: ' + ora(s.ultimaSync) + '.'}` +
      `${s.inAttesa ? ` In attesa di invio: ${s.inAttesa}.` : ''}${s.grandi ? ` ⚠️ ${s.grandi} voci troppo grandi restano solo qui.` : ''}${s.errore ? `<br><span style="color:var(--danger,#E04860)">⚠️ ${s.errore}</span>` : ''}`
    : (s.configurato ? 'Non collegato: i dati restano solo su questo dispositivo.' : 'Non configurato: per sincronizzare serve un tuo progetto Firebase (premi Accedi e segui la guida).');
  document.getElementById('btn-sync-accedi')?.toggleAttribute('hidden', s.collegato);
  document.getElementById('btn-sync-ora')?.toggleAttribute('hidden', !s.collegato);
  document.getElementById('btn-sync-esci')?.toggleAttribute('hidden', !s.collegato);
}
document.addEventListener('sync-stato', aggiornaRiquadroSync);
