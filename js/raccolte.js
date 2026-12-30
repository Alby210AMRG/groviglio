/* ============================================================
   Groviglio – raccolte.js
   Raccolte: elenchi di ticket con campi personalizzati, tabelle
   con colonne a scelta, modifica diretta nelle celle e diario datato.
   I ticket sono elementi (tipo 'task') con raccoltaId, campi{} e diario[].
   Le definizioni delle raccolte stanno nelle impostazioni ('raccolte').
   ============================================================ */

import { codiceBreve } from './apri.js';
import {
  getElementiTutti, openDB, getElemento, creaElemento, aggiornaElemento, eliminaElemento, eliminaElementi, scriviElementoGrezzo, segnalaModificati,
  getImpostazione, setImpostazione, impostaSpazio, segnalaEliminati, registraNomiCampi, confermaBozza, scartaBozza,
} from './db.js';
import { spazioAttivo, isAdmin, puoEliminare, registraApertura } from './sync.js';
import { montaCronologia } from './cronologia.js';
import { apritori, montaCollegamenti } from './collegamenti.js';
import { log } from './logger.js';
import { apriImportAnytype, unificaPriorita, campoTecnico } from './anytype.js';
import { chiediAssistente } from './ai.js';
import { comprimiImmagine, risparmio } from './immagini.js';

/* ─── Tipi di campo ───────────────────────────────────────── */
export const TIPI_CAMPO = {
  testo:     { label: 'Testo breve' },
  lungo:     { label: 'Testo lungo' },
  data:      { label: 'Data' },
  selezione: { label: 'Selezione (una voce colorata)' },
  etichette: { label: 'Etichette (più voci)' },
  casella:   { label: 'Casella sì/no' },
  link:      { label: 'Link' },
};

const PALETTE = 8; // classi .opz-c0 … .opz-c7 nel CSS

/* ─── Stato ───────────────────────────────────────────────── */
let _defs = [];                 // definizioni delle raccolte
let _correnteId = null;
let _tab = 'aperti';            // aperti | completati | tutti
let _query = '';
let _sort = { col: '__creato', dir: 'desc' };
try { const sv = JSON.parse(localStorage.getItem('groviglio-sort') || 'null'); if (sv?.col) _sort = sv; } catch (_) { /* uso il valore predefinito */ }
let _limite = 150;
const èMobile = () => window.matchMedia('(max-width: 768px)').matches;
let _vista = (() => { try { return localStorage.getItem('groviglio_rac_vista') || (èMobile() ? 'schede' : 'tabella'); } catch { return 'tabella'; } })();   // tabella | kanban

let _callbacks = {};
let _cache = [];                // ticket della raccolta corrente

export function initRaccolte(callbacks) { _callbacks = callbacks || {}; }

/* ─── Utilità ─────────────────────────────────────────────── */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => crypto.randomUUID();
const oggiISO = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const dataIt = s => { if (!s) return ''; const [y, m, d] = String(s).split('T')[0].split('-'); return d ? `${d}/${m}/${y}` : s; };

/* ─── Definizioni: lettura, salvataggio, modello iniziale ─── */
function modelloTicket() {
  const opz = (...v) => v.map((label, i) => ({ id: uid(), label, colore: i % PALETTE }));
  return {
    id: uid(), nome: 'Ticket', icona: '🎫',
    campi: [
      { id: 'tipo',     nome: 'Tipo',      tipo: 'selezione', opzioni: opz('Reso', 'RMA', 'Spedizione', 'Reclamo') },
      { id: 'priorita', nome: 'Priorità',  tipo: 'selezione', opzioni: [
        { id: uid(), label: 'Bassa', colore: 4 }, { id: uid(), label: 'Media', colore: 3 }, { id: uid(), label: 'Alta', colore: 1 }] },
      campoStato(),
      { id: 'sito',     nome: 'Sito',      tipo: 'selezione', opzioni: [] },
      { id: 'ingaggio', nome: 'Ingaggio',  tipo: 'etichette', opzioni: [] },
      { id: 'persona',  nome: 'Persona',   tipo: 'etichette', opzioni: [] },
      { id: 'assegnato', nome: 'Assegnato a', tipo: 'selezione', opzioni: [] },
      { id: 'vettore',  nome: 'Vettore',   tipo: 'selezione', opzioni: [] },
      { id: 'tracking', nome: 'Tracking',  tipo: 'testo' },
      { id: 'entro',    nome: 'Entro il',  tipo: 'data', scadenza: true },
      { id: 'descr',    nome: 'Descrizione', tipo: 'lungo' },
    ],
    colonne: ['tipo', 'priorita', 'stato', 'assegnato', 'persona', 'entro'],
    v: 3,
  };
}

/** Campo "Stato" (Aperto, In lavorazione, StandBy…): serve a filtrare e ordinare; la chiusura resta la spunta "Completato" */
function campoStato() {
  return { id: uid(), nome: 'Stato', tipo: 'selezione', opzioni: [
    { id: uid(), label: 'Aperto', colore: 5 }, { id: uid(), label: 'In lavorazione', colore: 2 },
    { id: uid(), label: 'StandBy', colore: 6 }, { id: uid(), label: 'In attesa cliente', colore: 3 }] };
}

/** Migrazioni delle raccolte già salvate */
function migra(defs) {
  let cambiato = false;
  for (const r of defs) {
    if (!r.v || r.v < 2) {
      r.v = 2; cambiato = true;
      const ip = r.campi.findIndex(c => c.nome.toLowerCase().startsWith('priorit'));
      if (ip >= 0 && !r.campi.some(c => c.nome.toLowerCase() === 'stato')) {      // raccolta "da ticket": aggiungo lo Stato
        const s = campoStato(); r.campi.splice(ip + 1, 0, s);
        const ic = (r.colonne || []).indexOf(r.campi[ip].id);
        r.colonne = ic >= 0 ? [...r.colonne.slice(0, ic + 1), s.id, ...r.colonne.slice(ic + 1)] : [...(r.colonne || []), s.id];
      }
    }
    // v3: campo "Assegnato a" (a chi è affidato il ticket)
    if (r.v < 3) {
      r.v = 3; cambiato = true;
      if (!r.campi.some(c => /assegnat/i.test(c.nome)) && r.campi.some(c => c.nome.toLowerCase() === 'stato')) {
        const a = { id: 'assegnato', nome: 'Assegnato a', tipo: 'selezione', opzioni: [] };
        const ip = r.campi.findIndex(c => c.nome.toLowerCase() === 'stato');
        r.campi.splice(ip + 1, 0, a);
        const ic = (r.colonne || []).indexOf(r.campi[ip].id);
        r.colonne = ic >= 0 ? [...r.colonne.slice(0, ic + 1), a.id, ...r.colonne.slice(ic + 1)] : [...(r.colonne || []), a.id];
      }
    }
  }
  return cambiato;
}

async function caricaDefs() {
  const raw = await getImpostazione('raccolte', null);
  _defs = Array.isArray(raw) ? raw : [];
  if (!_defs.length) { _defs = [modelloTicket()]; await salvaDefs(); }
  else if (migra(_defs)) await salvaDefs();
  // Tolgo i campi tecnici importati da Anytype (ID esadecimali, Source object, Import type)
  let pulito = false;
  for (const r of _defs) {
    const via = r.campi.filter(c => campoTecnico(c.nome)).map(c => c.id);
    if (!via.length) continue;
    r.campi = r.campi.filter(c => !via.includes(c.id)); r.colonne = (r.colonne || []).filter(id => !via.includes(id)); pulito = true;
  }
  // “Done” e “OK” servono solo ad Anytype: li nascondo (una volta sola; si possono riattivare da ⚙️ Campi)
  for (const r of _defs) for (const c of r.campi) {
    if (c.nascosto === undefined && /^(done|ok\??|creazione|origin|url tracking)$/i.test(c.nome.trim())) { c.nascosto = true; r.colonne = (r.colonne || []).filter(id => id !== c.id); pulito = true; }
  }
  /* 0.042: “Creazione” è la data di creazione di Anytype e nei ticket nuovi restava vuota (c'è già “Creato”, che si compila da sola):
     la nascondo anche dove era stata mostrata, una volta sola per raccolta (da ⚙️ Campi si può rimostrare) */
  /* 0.053: la 0.051 l'aveva precompilata per errore (duplicava “Creato”): la nascondo di nuovo, una volta sola */
  for (const r of _defs) if (!r.nascostoCreazione2) {
    for (const c of r.campi) if (!c.nascosto && /^(data\s+)?(di\s+)?creazione(\s+ticket)?$/i.test(c.nome.trim())) { c.nascosto = true; r.colonne = (r.colonne || []).filter(id => id !== c.id); }
    r.nascostoCreazione = true; r.nascostoCreazione2 = true; pulito = true;
  }
  if (pulito) await salvaDefs();
  _trk = { ...TRACKING_BASE, ...((await getImpostazione('trackingLink', null)) || {}) };
  for (const k of ['brt', 'bartolini']) if (!_trk[k] || /sped_det_show/.test(_trk[k])) _trk[k] = BRT_URL;     // il vecchio indirizzo pubblico di BRT non funziona più per questi numeri
  _modi = { ...MODI_BASE, ...((await getImpostazione('trackingModo', null)) || {}) };
  if (!_defs.some(d => d.id === _correnteId)) _correnteId = _defs[0].id;
  for (const r of _defs) for (const c of r.campi) registraNomiCampi({ [c.id]: c.nome });   // per la cronologia delle modifiche
}
/* ─── Link di tracking per vettore ─────────────────────────────
   Impostazione 'trackingLink': { "ups": "https://…{tracking}" }. La chiave è il nome del vettore in minuscolo. */
/* BRT: la ricerca pubblica non trova i numeri di Amazon/SendCloud; serve MyBRT (con login). Il numero si copia e si incolla nella ricerca. */
const BRT_URL = 'https://www.mybrt.it/business/IT/myparcels/track_and_trace';
const MODI_BASE = { brt: 'copia-apri', bartolini: 'copia-apri' };
let _modi = { ...MODI_BASE };
const TRACKING_BASE = {
  ups: 'https://www.ups.com/track?loc=it_IT&tracknum={tracking}',
  dhl: 'https://www.dhl.com/it-it/home/tracking.html?tracking-id={tracking}',
  gls: 'https://www.gls-italy.com/?option=com_gls&view=track_e_trace&mode=search&numero_spedizione={tracking}',
  brt: BRT_URL,
  bartolini: BRT_URL,
  sda: 'https://www.sda.it/wps/portal/Servizi_online/ricerca_spedizioni?locale=it&tracing.letteraVettura={tracking}',
  fedex: 'https://www.fedex.com/fedextrack/?trknbr={tracking}',
  tnt: 'https://www.tnt.com/express/it_it/site/tracking.html?searchType=con&cons={tracking}',
  poste: 'https://www.poste.it/cerca/index.html#/risultati-spedizioni/{tracking}',
  'poste italiane': 'https://www.poste.it/cerca/index.html#/risultati-spedizioni/{tracking}',
  'amazon': 'https://track.amazon.it/tracking/{tracking}',
};
let _trk = { ...TRACKING_BASE };
/** Esegue l'azione scelta per il vettore: apre il link, copia il numero, o entrambi */
async function eseguiTracking(r, el) {
  const t = infoTracking(r, el);
  if (!t) { alert('Imposta il Vettore e scrivi il numero di tracking. Se il vettore non ha un link, aggiungilo in Impostazioni › Link tracking.'); return; }
  if (t.modo !== 'apri') {
    try { await navigator.clipboard.writeText(t.num); (await import('./ui.js')).mostraToast(`📋 Numero ${t.num} copiato`); } catch { prompt('Copia il numero di tracking:', t.num); }
  }
  if (t.modo !== 'copia' && t.url) window.open(t.url, '_blank', 'noopener');
}
/** URL di tracking del ticket (o null): vettore + numero scritto nel campo Tracking */
function urlTracking(r, el) { return infoTracking(r, el)?.url || null; }
function infoTracking(r, el) {
  const cv = r.campi.find(c => c.tipo === 'selezione' && /^vettore$/i.test(c.nome.trim()));
  const ct = r.campi.find(c => /^tracking$/i.test(c.nome.trim()));
  if (!cv || !ct) return null;
  const num = String(el.campi?.[ct.id] ?? '').trim();
  const nome = (cv.opzioni.find(o => o.id === el.campi?.[cv.id])?.label || '').trim().toLowerCase();
  if (!num || !nome) return null;
  const chiave = _trk[nome] !== undefined ? nome : Object.keys(_trk).find(k => nome.includes(k));
  const modello = chiave ? _trk[chiave] : null; const modo = (chiave && _modi[chiave]) || 'apri';
  if (!modello && modo !== 'copia') return null;
  return { url: modello ? modello.replace('{tracking}', encodeURIComponent(num)) : null, modo, num };
}

async function salvaDefs() { await setImpostazione('raccolte', _defs); }
const raccolta = () => _defs.find(d => d.id === _correnteId);
const campo = (r, id) => r.campi.find(c => c.id === id);

/* ─── Valori dei campi ────────────────────────────────────── */
function testoValore(c, v) {
  if (v == null || v === '') return '';
  if (c.tipo === 'selezione') return (c.opzioni.find(o => o.id === v)?.label) || '';
  if (c.tipo === 'etichette') return (v || []).map(id => c.opzioni.find(o => o.id === id)?.label).filter(Boolean).join(' ');
  if (c.tipo === 'data') return dataIt(v);
  if (c.tipo === 'casella') return v ? 'sì' : '';
  return String(v);
}

function chip(o) { return `<span class="opz opz-c${o.colore % PALETTE}">${esc(o.label)}</span>`; }

function htmlCella(c, el) {
  const v = el.campi?.[c.id];
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '<span class="rac-vuoto">—</span>';
  switch (c.tipo) {
    case 'selezione': { const o = c.opzioni.find(x => x.id === v); return o ? chip(o) : '<span class="rac-vuoto">—</span>'; }
    case 'etichette': return v.map(id => c.opzioni.find(x => x.id === id)).filter(Boolean).map(chip).join('');
    case 'data': {
      const tardi = !el.completato && String(v) < oggiISO();
      return `<span class="rac-data${tardi ? ' tardi' : ''}">${dataIt(v)}</span>`;
    }
    case 'casella': return v ? '✔' : '';
    case 'link': return `<a href="${esc(v)}" target="_blank" rel="noopener" class="rac-link">${esc(String(v).replace(/^https?:\/\//, ''))}</a>`;
    default: {
      const r = raccolta(), u = r && /^tracking$/i.test(c.nome.trim()) ? urlTracking(r, el) : null;
      const t = u ? infoTracking(r, el) : null;
      return u || (t && t.modo === 'copia') ? `<a href="${esc(u || '#')}" ${t.modo === 'apri' ? 'target="_blank" rel="noopener"' : `data-trk="${esc(el.id)}"`} class="rac-link" title="${t.modo === 'apri' ? 'Apri il tracking' : 'Copia il numero' + (t.url ? ' e apri il tracking' : '')}">🔎 ${esc(v)}</a>` : `<span class="rac-testo">${esc(v)}</span>`;
    }
  }
}

/* ═══════════════════════════════════════════════════════════
   VISTA PRINCIPALE
═══════════════════════════════════════════════════════════ */
let _priorUnificata = false;
/* ─── Doppioni (0.045) ─────────────────────────────────────────
   Un ticket con lo stesso nome/numero d'ordine esiste già? Cerco in Live (aperti e completati, tutte le raccolte),
   nello Storico (archiviati) e nel Cestino; ignoro maiuscole, spazi doppi e il ticket stesso. */
const normTit = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
async function trovaDoppioni(titolo, escludiId) {
  const n = normTit(titolo); if (!n || n === 'senza titolo') return [];
  const nomeRac = id => _defs.find(x => x.id === id)?.nome || 'altra raccolta';
  const out = [];
  for (const e of await getElementiTutti()) {
    if (e.id === escludiId || !e.raccoltaId || normTit(e.titolo) !== n) continue;
    out.push({ id: e.id, dove: 'live', testo: `${e.completato ? 'Completato' : 'Aperto'} · raccolta “${nomeRac(e.raccoltaId)}”` });
  }
  try { for (const e of await (await import('./storico.js')).elencoStorico()) if (e.id !== escludiId && normTit(e.titolo) === n) out.push({ id: e.id, dove: 'storico', testo: `Archiviato nello Storico${e.archiviatoIl ? ' il ' + new Date(e.archiviatoIl).toLocaleDateString('it-IT') : ''}` }); } catch (_) { /* senza storico si controlla il resto */ }
  try { for (const v of await (await import('./cestino.js')).elencoCestino()) if (v.id !== escludiId && v.elemento?.raccoltaId && normTit(v.elemento.titolo) === n) out.push({ id: v.id, dove: 'cestino', testo: 'Nel Cestino (eliminato)' }); } catch (_) { /* idem */ }
  return out;
}

/** Piccola finestra di scelta: ritorna la chiave del pulsante premuto ('annulla' con ✕, Esc o clic fuori) */
function dialogo(titolo, corpoHtml, bottoni) {
  return new Promise(ok => {
    const ov = document.createElement('div'); ov.className = 'rac-overlay rac-overlay2';
    ov.innerHTML = `<div class="rac-modale" role="alertdialog" aria-modal="true" style="max-width:520px"><div class="rac-m-testa"><strong style="flex:1">${esc(titolo)}</strong></div>
      <div class="rac-m-corpo">${corpoHtml}</div>
      <div class="rac-m-piede" style="flex-wrap:wrap;gap:8px">${bottoni.map(b => `<button type="button" class="btn ${b.classe || 'btn-secondary'}" data-k="${b.k}">${esc(b.testo)}</button>`).join('')}</div></div>`;
    const fine = k => { dialogo.ultimoValore = ov.querySelector('select')?.value; document.removeEventListener('keydown', tasto, true); ov.remove(); ok(k); };
    const tasto = e => { if (e.key === 'Escape') { e.stopPropagation(); fine('annulla'); } };
    document.addEventListener('keydown', tasto, true);
    ov.addEventListener('mousedown', e => { if (e.target === ov) fine('annulla'); });
    ov.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => fine(b.dataset.k)));
    document.body.appendChild(ov); ov.querySelector('[data-k]:last-child')?.focus();
  });
}

async function dialogoDoppione(titolo, trovati, rinomina = false) {
  const vivo = trovati.some(t => t.dove === 'live');
  const corpo = `<p style="margin:0 0 10px">Esiste già un ticket chiamato <strong>${esc(titolo)}</strong>:</p>
    <ul style="margin:0 0 10px;padding-left:20px">${trovati.slice(0, 6).map(t => `<li>${esc(t.testo)}</li>`).join('')}${trovati.length > 6 ? `<li>…e altri ${trovati.length - 6}</li>` : ''}</ul>
    <p style="margin:0;color:var(--text-muted);font-size:.85rem">Potrebbe essere lo stesso ordine inserito due volte.</p>`;
  return dialogo('⚠️ Ticket già presente', corpo, [
    ...(vivo ? [{ k: 'apri', testo: 'Apri quello esistente', classe: 'btn-primary' }] : []),
    { k: 'comunque', testo: rinomina ? 'Usa comunque questo nome' : 'Crea comunque' },
    { k: 'annulla', testo: rinomina ? 'Torna al nome di prima' : 'Annulla' }]);
}

/* ─── Copia layout da un'altra raccolta (0.045) ───────────────
   Colonne visibili e il loro ordine, larghezze e ordinamento di un'altra raccolta; i campi si abbinano per NOME
   (senza maiuscole). Le colonne che nell'altra raccolta non hanno corrispondenza vengono tolte da questa. */
async function copiaLayout(r) {
  const altre = _defs.filter(x => x.id !== r.id); if (!altre.length) return;
  const corpo = `<p style="margin:0 0 10px">Disponi le colonne di <strong>${esc(r.nome)}</strong> come in un'altra raccolta (colonne visibili, ordine, larghezze e ordinamento).</p>
    <select class="form-select" id="cl-da" style="width:100%">${altre.map(x => `<option value="${esc(x.id)}">${esc(x.nome)}</option>`).join('')}</select>`;
  const ris = await dialogo('📋 Copia layout da…', corpo, [{ k: 'copia', testo: 'Copia', classe: 'btn-primary' }, { k: 'annulla', testo: 'Annulla' }]);
  const scelta = dialogo.ultimoValore;
  if (ris !== 'copia' || !scelta) return;
  const da = _defs.find(x => x.id === scelta); if (!da) return;
  const nome = c => String(c.nome || '').trim().toLowerCase();
  const perNome = new Map(r.campi.filter(c => !c.nascosto).map(c => [nome(c), c]));
  const mappa = id => { if (id in SPECIALI) return id; const cs = campo(da, id); return cs ? (perNome.get(nome(cs))?.id || null) : null; };
  const nuove = []; const mancanti = [];
  for (const id of ordineColonne(da)) {
    const cs = id in SPECIALI ? null : campo(da, id);
    if (cs?.nascosto) continue;
    const m = mappa(id); if (m) { if (!nuove.includes(m)) nuove.push(m); } else if (cs) mancanti.push(cs.nome);
  }
  if (!nuove.some(id => !(id in SPECIALI))) { (await import('./ui.js')).mostraToast(`Nessuna colonna in comune con “${da.nome}”: il layout non è stato cambiato`, 'warning'); return; }
  r.colonne = nuove; r.colonneV = 2;
  const larg = {}; for (const [id, w] of Object.entries(da.larghezze || {})) { const m = mappa(id); if (m) larg[m] = w; }
  r.larghezze = larg;
  if (da.sort?.col) { const m = mappa(da.sort.col); if (m) r.sort = { col: m, dir: da.sort.dir }; } else if (_sort?.col && da.id) { const m = mappa(_sort.col); if (m) r.sort = { col: m, dir: _sort.dir }; }
  await salvaDefs();
  log(`Layout copiato da “${da.nome}” a “${r.nome}” (${nuove.length} colonne)`, 'modifica');
  (await import('./ui.js')).mostraToast(`Layout copiato da “${da.nome}”${mancanti.length ? ` · senza corrispondenza: ${mancanti.join(', ')}` : ''}`, mancanti.length ? 'warning' : 'success');
  renderRaccolte();
}

export async function renderRaccolte() {
  const cont = document.getElementById('raccolte-container');
  if (!cont) return;
  await caricaDefs();
  if (!_priorUnificata) { _priorUnificata = true; await unificaPriorita(); await caricaDefs(); }   // una sola lista di priorità
  const r = raccolta();
  if (r.sort?.col) _sort = r.sort;                  // ogni raccolta ricorda il suo ordinamento

  _cache = (await getElementiTutti()).filter(e => e.raccoltaId === r.id);
  const aperti = _cache.filter(e => !e.completato).length;
  const chiusi = _cache.length - aperti;

  // Filtro per scheda e ricerca
  const q = _query.trim().toLowerCase();
  let righe = _cache.filter(e => _tab === 'tutti' || (_tab === 'aperti' ? !e.completato : e.completato));
  if (q) {
    righe = righe.filter(e =>
      e.titolo.toLowerCase().includes(q) ||
      r.campi.some(c => testoValore(c, e.campi?.[c.id]).toLowerCase().includes(q)) ||
      (e.diario || []).some(d => (d.testo || '').toLowerCase().includes(q)));
  }
  righe.sort(confronta(r));

  const colonne = ordineColonne(r).map(id => id in SPECIALI ? { speciale: id } : campo(r, id)).filter(c => c && (c.speciale || !c.nascosto));
  const visibili = righe.slice(0, _limite);

  const freccia = col => _sort.col === col ? (_sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
  // Larghezze delle colonne (si trascinano dal bordo dell'intestazione e restano salvate)
  const LARG = { __ok: 44, __titolo: 280, __creato: 110, __modif: 120, selezione: 140, etichette: 170, data: 120, lungo: 240, testo: 160, casella: 90, link: 180 };
  const larg = (id, tipo) => Math.max(50, (r.larghezze && r.larghezze[id]) || LARG[id] || LARG[tipo] || 150);
  const cols = [['__ok', 44], ['__titolo', larg('__titolo')], ...colonne.map(c => c.speciale ? [c.speciale, larg(c.speciale)] : [c.id, larg(c.id, c.tipo)])];
  const totale = cols.reduce((a, [, w]) => a + w, 0);
  const maniglia = id => `<span class="rac-resize" data-resize="${esc(id)}" title="Trascina per ridimensionare (doppio clic: larghezza standard)"></span>`;
  const thead = `
    <tr>
      <th class="rac-th-ok"></th>
      <th class="rac-th-titolo" data-sort="__titolo">Titolo${freccia('__titolo')}${maniglia('__titolo')}</th>
      ${colonne.map(c => c.speciale
        ? `<th data-sort="${c.speciale}">${SPECIALI[c.speciale]}${freccia(c.speciale)}${maniglia(c.speciale)}</th>`
        : `<th data-sort="${esc(c.id)}">${esc(c.nome)}${freccia(c.id)}${maniglia(c.id)}</th>`).join('')}
    </tr>`;

  const tbody = visibili.map(e => `
    <tr data-id="${esc(e.id)}" class="${e.completato ? 'chiuso' : ''}">
      <td class="rac-td-ok"><input type="checkbox" class="rac-ok" ${e.completato ? 'checked' : ''} aria-label="Completato"></td>
      <td class="rac-td-titolo"><button type="button" class="rac-apri">${esc(e.titolo)}</button></td>
      ${colonne.map(c => c.speciale
        ? `<td class="rac-creato">${dataIt(c.speciale === '__creato' ? e.createdAt : e.updatedAt)}</td>`
        : `<td class="rac-cella" data-campo="${esc(c.id)}">${htmlCella(c, e)}</td>`).join('')}
    </tr>`).join('');

  const tabs = [['aperti', `Aperti (${aperti})`], ['completati', `Completati (${chiusi})`], ['tutti', `Tutti (${_cache.length})`]]
    .map(([k, l]) => `<button type="button" class="rac-tab${_tab === k ? ' attiva' : ''}" data-tab="${k}">${l}</button>`).join('');

  const selezioneRaccolta = _defs.map(d =>
    `<button type="button" class="rac-raccolta${d.id === r.id ? ' attiva' : ''}" data-raccolta="${esc(d.id)}">${esc(d.icona || '📋')} ${esc(d.nome)}</button>`).join('');

  const vecchio = cont.querySelector('.rac-tabella-wrap');
  const scrollX = vecchio ? vecchio.scrollLeft : 0, scrollY = vecchio ? vecchio.scrollTop : 0;

  const mob = èMobile();
  cont.innerHTML = `
    <div class="rac-wrap">
      <div class="rac-raccolte">${selezioneRaccolta}
        <button type="button" class="rac-raccolta rac-nuova-raccolta" data-azione="nuova-raccolta">＋ Raccolta</button></div>
      <div class="rac-barra">
        <div class="rac-tabs">${tabs}</div>
        <div class="rac-vista" role="group" aria-label="Tipo di vista">
          <button type="button" data-vista="schede" class="${_vista === 'schede' ? 'attiva' : ''}">▦ Schede</button>
          <button type="button" data-vista="tabella" class="${_vista === 'tabella' ? 'attiva' : ''}">▤ Tabella</button>
          <button type="button" data-vista="kanban" class="${_vista === 'kanban' ? 'attiva' : ''}">▥ Kanban</button>
        </div>
        ${_vista === 'kanban' ? kbSelettore(r) : ''}
        <input type="search" id="rac-cerca" class="form-input rac-cerca" placeholder="Cerca nei ticket…" value="${esc(_query)}">
        ${mob ? '<details class="rac-altro"><summary class="btn btn-secondary" aria-label="Altre azioni">⋯</summary><div class="rac-altro-menu">' : ''}
        <details class="rac-colonne">
          <summary class="btn btn-secondary">☰ Colonne</summary>
          <div class="rac-colonne-menu">
            <div class="rac-m-info">Spunta le colonne da mostrare e ordinale con le frecce. Si salva da solo.</div>
            <div class="rac-col-riga"><label><input type="checkbox" checked disabled> Titolo <span class="rac-m-info">(sempre per prima)</span></label></div>
            ${colonne.map((c, i, tutte) => ({ ...c, id: c.speciale || c.id, nome: c.speciale ? SPECIALI[c.speciale] : c.nome, i, tutte })).map(({ id, nome, i, tutte }) => `
              <div class="rac-col-riga"><label><input type="checkbox" data-colonna="${esc(id)}" checked> ${esc(nome)}</label>
                <span class="rac-col-frecce">
                  <button type="button" class="btn btn-ghost" data-su="${esc(id)}" ${i === 0 ? 'disabled' : ''} aria-label="Sposta a sinistra">▲</button>
                  <button type="button" class="btn btn-ghost" data-giu="${esc(id)}" ${i === tutte.length - 1 ? 'disabled' : ''} aria-label="Sposta a destra">▼</button>
                </span></div>`).join('')}
            ${r.campi.filter(c => !c.nascosto && !ordineColonne(r).includes(c.id)).map(c => `<div class="rac-col-riga"><label><input type="checkbox" data-colonna="${esc(c.id)}"> ${esc(c.nome)}</label></div>`).join('')}
            ${Object.entries(SPECIALI).filter(([k]) => !ordineColonne(r).includes(k)).map(([k, n]) => `<div class="rac-col-riga"><label><input type="checkbox" data-colonna="${k}"> ${n}</label></div>`).join('')}
          </div>
        </details>
        <button type="button" class="btn btn-secondary" data-azione="campi">⚙️ Campi</button>
        ${_defs.length > 1 ? '<button type="button" class="btn btn-secondary" data-azione="copia-layout" title="Disponi le colonne di questa raccolta come quelle di un\'altra">📋 Copia layout</button>' : ''}
        ${spazioAttivo() ? `<button type="button" class="btn ${r.spazio ? 'btn-primary' : 'btn-secondary'}" data-azione="condividi-raccolta" title="Condividi la raccolta e i suoi ticket con lo spazio condiviso">🤝 ${r.spazio ? 'Condivisa' : 'Condividi'}</button>` : ''}
        <button type="button" class="btn btn-secondary" data-azione="azzera-filtri" title="Cancella la ricerca e torna alla scheda “Aperti”" ${(_query || _tab !== 'aperti') ? '' : 'disabled'}>↺ Azzera filtri</button>
        <button type="button" class="btn btn-secondary" data-azione="excel" title="Scarica tutti i ticket con tutti i dati in un file Excel">📊 Excel</button>
        ${mob ? '</div></details>' : ''}
        <button type="button" class="btn btn-primary" data-azione="nuovo">＋ Nuovo</button>
      </div>
      ${_vista === 'schede' ? schedeHTML(r, righe, visibili) : _vista === 'kanban' ? kbHTML(r, righe) : `
      <div class="rac-scroll-top" id="rac-scroll-top"><div style="width:${totale}px"></div></div>
      <div class="rac-tabella-wrap">
        <table class="rac-tabella" style="width:${totale}px"><colgroup>${cols.map(([id, w]) => `<col data-col="${esc(id)}" style="width:${w}px">`).join('')}</colgroup><thead>${thead}</thead><tbody>${tbody}</tbody></table>
        ${righe.length ? '' : `<div class="rac-vuoto-grande">${_cache.length ? 'Nessun ticket con questi filtri.' : 'Ancora nessun ticket. Premi “＋ Nuovo” per crearne uno.'}</div>`}
      </div>
      <div class="rac-piede">
        ${righe.length} ticket${righe.length > visibili.length ? ` · ne mostro ${visibili.length}` : ''}
        ${righe.length > visibili.length ? '<button type="button" class="btn btn-secondary" data-azione="altri">Mostra altri 150</button>' : ''}
      </div>
      `}
    </div>`;

  collegaEventi(cont, r);
  if (_vista === 'kanban') collegaKanban(cont, r);
  cont.querySelectorAll('[data-trk]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); const el = _cache.find(e => e.id === a.dataset.trk); if (el) eseguiTracking(r, el); }));
  cont.querySelectorAll('.rac-scheda').forEach(c => c.addEventListener('click', () => apriTicket(c.dataset.id)));
  cont.querySelectorAll('[data-vista]').forEach(b => b.addEventListener('click', () => {
    _vista = b.dataset.vista; try { localStorage.setItem('groviglio_rac_vista', _vista); } catch {}
    renderRaccolte();
  }));

  // Scorrimento orizzontale: barra in alto e in basso sempre sincronizzate
  const wrap = cont.querySelector('.rac-tabella-wrap'), alto = cont.querySelector('#rac-scroll-top');
  if (wrap && alto) {
    wrap.scrollLeft = scrollX; wrap.scrollTop = scrollY; alto.scrollLeft = scrollX;
    alto.style.display = totale > wrap.clientWidth ? '' : 'none';
    let blocco = false;
    alto.addEventListener('scroll', () => { if (blocco) { blocco = false; return; } blocco = true; wrap.scrollLeft = alto.scrollLeft; });
    wrap.addEventListener('scroll', () => { if (blocco) { blocco = false; return; } blocco = true; alto.scrollLeft = wrap.scrollLeft; });
  }
}

/* ═══════════════════════════════════════════════════════════
   VISTA KANBAN
   Una colonna per ogni valore di un campo a scelta singola (di
   solito "Stato"). Trascinando una scheda si cambia quel campo.
═══════════════════════════════════════════════════════════ */
const kbCampi = r => r.campi.filter(c => c.tipo === 'selezione');
function kbCampoCorrente(r) {
  let id = null; try { id = localStorage.getItem('groviglio_kb_' + r.id); } catch {}
  return kbCampi(r).find(c => c.id === id) || kbCampi(r).find(c => /stato/i.test(c.nome)) || kbCampi(r)[0] || null;
}
function kbSelettore(r) {
  const cs = kbCampi(r), cur = kbCampoCorrente(r);
  if (cs.length < 2) return '';
  return `<label class="rac-kb-campo">Colonne per
    <select class="form-input" id="rac-kb-campo">${cs.map(c => `<option value="${esc(c.id)}"${cur && c.id === cur.id ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>`;
}
/** Schede per telefono: una per ticket, con i campi principali e il pulsante di tracking */
function schedeHTML(r, righe, visibili) {
  const campiMostrati = (r.colonne || []).map(id => campo(r, id)).filter(c => c && !c.nascosto && !/^tracking$/i.test(c.nome.trim()) && c.tipo !== 'lungo').slice(0, 4);
  const scheda = e => {
    const chips = campiMostrati.map(c => htmlCella(c, e)).filter(h => !h.includes('rac-vuoto')).join('');
    const t = infoTracking(r, e);
    return `<article class="rac-scheda${e.completato ? ' chiuso' : ''}" data-id="${esc(e.id)}">
      <div class="rac-scheda-testa"><input type="checkbox" class="rac-ok" ${e.completato ? 'checked' : ''} aria-label="Completato"><div class="rac-scheda-titolo">${esc(e.titolo || 'Senza titolo')}</div></div>
      ${chips ? `<div class="rac-scheda-campi">${chips}</div>` : ''}
      <div class="rac-scheda-piede"><span class="rac-m-info">Creato ${dataIt(e.createdAt)}</span>
        ${t ? `<button type="button" class="btn btn-secondary rac-scheda-trk" data-trk="${esc(e.id)}">🔎 Traccia</button>` : ''}</div>
    </article>`;
  };
  return `<div class="rac-schede">${visibili.map(scheda).join('') || `<div class="rac-vuoto-grande">${_cache.length ? 'Nessun ticket con questi filtri.' : 'Ancora nessun ticket. Premi “＋ Nuovo” per crearne uno.'}</div>`}</div>
    <div class="rac-piede">${righe.length} ticket${righe.length > visibili.length ? ` · ne mostro ${visibili.length}` : ''}
      ${righe.length > visibili.length ? '<button type="button" class="btn btn-secondary" data-azione="altri">Mostra altri 150</button>' : ''}</div>`;
}
function kbHTML(r, righe) {
  const kc = kbCampoCorrente(r);
  if (!kc) return '<div class="rac-vuoto-grande">Per usare il Kanban serve almeno un campo a scelta singola (es. “Stato”). Aggiungilo da ⚙️ Campi.</div>';
  const altri = (r.colonne || []).map(id => campo(r, id)).filter(c => c && c.id !== kc.id).slice(0, 3);
  const scheda = e => `
    <div class="rac-kb-card" draggable="true" data-id="${esc(e.id)}">
      <div class="rac-kb-titolo">${esc(e.titolo)}</div>
      <div class="rac-kb-campi">${altri.map(c => htmlCella(c, e)).filter(h => !h.includes('rac-vuoto')).join('')}</div>
    </div>`;
  const gruppi = [...kc.opzioni.map(o => ({ id: o.id, testa: chip(o), righe: righe.filter(e => e.campi?.[kc.id] === o.id) })),
    { id: '', testa: '<span class="rac-vuoto">Senza ' + esc(kc.nome.toLowerCase()) + '</span>', righe: righe.filter(e => !kc.opzioni.some(o => o.id === e.campi?.[kc.id])) }];
  return `<div class="rac-kanban" data-campo="${esc(kc.id)}">${gruppi.map(g => `
    <div class="rac-kb-col" data-valore="${esc(g.id)}">
      <div class="rac-kb-testa">${g.testa}<span class="rac-kb-conta">${g.righe.length}</span></div>
      <div class="rac-kb-lista">${g.righe.map(scheda).join('') || '<div class="rac-kb-vuoto">Trascina qui un ticket</div>'}</div>
    </div>`).join('')}</div>
    <div class="rac-piede">${righe.length} ticket · trascina le schede tra le colonne per cambiare ${esc(kc.nome.toLowerCase())}</div>`;
}
function collegaKanban(cont, r) {
  cont.querySelector('#rac-kb-campo')?.addEventListener('change', e => {
    try { localStorage.setItem('groviglio_kb_' + r.id, e.target.value); } catch {}
    renderRaccolte();
  });
  const kc = kbCampoCorrente(r); if (!kc) return;
  let trascinato = null;
  cont.querySelectorAll('.rac-kb-card').forEach(card => {
    card.addEventListener('click', () => apriTicket(card.dataset.id));
    card.addEventListener('dragstart', ev => { trascinato = card.dataset.id; card.classList.add('trascinata'); ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', trascinato); });
    card.addEventListener('dragend', () => { card.classList.remove('trascinata'); cont.querySelectorAll('.rac-kb-col').forEach(c => c.classList.remove('sopra')); });
  });
  cont.querySelectorAll('.rac-kb-col').forEach(col => {
    col.addEventListener('dragover', ev => { ev.preventDefault(); col.classList.add('sopra'); });
    col.addEventListener('dragleave', ev => { if (!col.contains(ev.relatedTarget)) col.classList.remove('sopra'); });
    col.addEventListener('drop', async ev => {
      ev.preventDefault(); col.classList.remove('sopra');
      const id = trascinato || ev.dataTransfer.getData('text/plain'); if (!id) return;
      await impostaCampo(id, kc, col.dataset.valore || '');
      await renderRaccolte();
    });
  });
}

/* Crea un ticket in una raccolta precisa (usato dal pulsante "Nuovo elemento") */
export async function creaTicketInRaccolta(raccoltaId) {
  await caricaDefs();
  if (_defs.some(d => d.id === raccoltaId)) _correnteId = raccoltaId;
  await nuovoTicket();
}

function confronta(r) {
  const dir = _sort.dir === 'asc' ? 1 : -1;
  const valore = e => {
    if (_sort.col === '__titolo') return e.titolo.toLowerCase();
    if (_sort.col === '__creato') return e.createdAt || '';
    if (_sort.col === '__modif') return e.updatedAt || '';
    const c = campo(r, _sort.col);
    return c ? testoValore(c, e.campi?.[c.id]).toLowerCase() : '';
  };
  return (a, b) => {
    const va = valore(a), vb = valore(b);
    // Le celle vuote vanno sempre in fondo
    if (!va && vb) return 1;
    if (va && !vb) return -1;
    // Per le date uso la stringa ISO (ordina bene), per il resto il confronto italiano
    const c = campo(r, _sort.col);
    if (c?.tipo === 'data') return dir * String(a.campi?.[c.id] || '').localeCompare(String(b.campi?.[c.id] || ''));
    return dir * va.localeCompare(vb, 'it', { numeric: true });
  };
}

function collegaEventi(cont, r) {
  cont.querySelectorAll('[data-raccolta]').forEach(b => b.addEventListener('click', () => { _correnteId = b.dataset.raccolta; _limite = 150; renderRaccolte(); }));
  cont.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { _tab = b.dataset.tab; _limite = 150; renderRaccolte(); }));
  // Ridimensionamento colonne
  cont.querySelectorAll('[data-resize]').forEach(h => {
    h.addEventListener('click', e => e.stopPropagation());
    h.addEventListener('dblclick', async e => { e.stopPropagation(); if (r.larghezze) delete r.larghezze[h.dataset.resize]; await salvaDefs(); renderRaccolte(); });
    h.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId);
      const id = h.dataset.resize, col = cont.querySelector(`col[data-col="${id}"]`), tab = cont.querySelector('.rac-tabella');
      const dentro = cont.querySelector('#rac-scroll-top > div');
      const w0 = parseInt(col.style.width, 10), t0 = parseInt(tab.style.width, 10), x0 = e.clientX;
      const muovi = ev => { const w = Math.max(50, w0 + ev.clientX - x0); col.style.width = w + 'px'; tab.style.width = (t0 + w - w0) + 'px'; if (dentro) dentro.style.width = tab.style.width; };
      const fine = async () => {
        h.removeEventListener('pointermove', muovi); h.removeEventListener('pointerup', fine); h.removeEventListener('pointercancel', fine);
        r.larghezze = { ...(r.larghezze || {}), [id]: parseInt(col.style.width, 10) }; await salvaDefs();
      };
      h.addEventListener('pointermove', muovi); h.addEventListener('pointerup', fine); h.addEventListener('pointercancel', fine);
    });
  });
  cont.querySelectorAll('th[data-sort]').forEach(th => th.addEventListener('click', async () => {
    const col = th.dataset.sort;
    _sort = { col, dir: _sort.col === col && _sort.dir === 'asc' ? 'desc' : 'asc' };
    try { localStorage.setItem('groviglio-sort', JSON.stringify(_sort)); } catch (_) { /* facoltativo */ }
    r.sort = { ..._sort }; await salvaDefs();
    renderRaccolte();
  }));

  const cerca = cont.querySelector('#rac-cerca');
  let timer = null;
  cerca?.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      _query = cerca.value; _limite = 150;
      await renderRaccolte();
      const nuovo = document.getElementById('rac-cerca');
      nuovo?.focus(); nuovo?.setSelectionRange(nuovo.value.length, nuovo.value.length);
    }, 250);
  });

  cont.querySelectorAll('[data-colonna]').forEach(cb => cb.addEventListener('change', async () => {
    materializzaColonne(r);
    const id = cb.dataset.colonna; const cur = r.colonne.filter(x => x !== id);
    r.colonne = cb.checked ? [...cur, id] : cur;          // le nuove colonne vanno in fondo
    await salvaDefs();
    const aperto = cont.querySelector('.rac-colonne')?.open;
    await renderRaccolte();
    if (aperto) document.querySelector('.rac-colonne')?.setAttribute('open', '');
  }));
  // Ordine delle colonne: ▲ ▼ scambiano con la vicina
  const sposta = async (id, d) => {
    materializzaColonne(r);
    // scambio con la colonna VISIBILE vicina (quelle nascoste o inesistenti non contano)
    const vis = r.colonne.filter(x => x in SPECIALI || (campo(r, x) && !campo(r, x).nascosto));
    const k = vis.indexOf(id), altro = vis[k + d];
    if (k < 0 || altro == null) return;
    const a = [...r.colonne]; const i = a.indexOf(id), j = a.indexOf(altro);
    [a[i], a[j]] = [a[j], a[i]]; r.colonne = a; await salvaDefs();
    await renderRaccolte(); document.querySelector('.rac-colonne')?.setAttribute('open', '');
  };
  cont.querySelectorAll('[data-su]').forEach(b => b.addEventListener('click', () => sposta(b.dataset.su, -1)));
  cont.querySelectorAll('[data-giu]').forEach(b => b.addEventListener('click', () => sposta(b.dataset.giu, 1)));

  cont.querySelector('[data-azione="nuovo"]')?.addEventListener('click', () => nuovoTicket());
  cont.querySelector('[data-azione="campi"]')?.addEventListener('click', () => apriGestioneCampi());
  cont.querySelector('[data-azione="copia-layout"]')?.addEventListener('click', () => copiaLayout(r));
  cont.querySelector('[data-azione="condividi-raccolta"]')?.addEventListener('click', async () => {
    const r = raccolta(), sp = spazioAttivo(); if (!r || !sp) return;
    const tutti = (await getElementiTutti()).filter(t => t.raccoltaId === r.id);
    if (!r.spazio) {
      if (!confirm(`Condividere la raccolta “${r.nome}” con lo spazio “${sp.nome}”?\n\nI suoi ${tutti.length} ticket saranno visibili e modificabili da tutti i membri (eliminarli potrà farlo solo l'amministratore). I nuovi ticket di questa raccolta saranno condivisi automaticamente.`)) return;
      r.spazio = sp.id; await salvaDefs();
      for (const t of tutti) await impostaSpazio(t.id, sp.id);
      log(`Raccolta “${r.nome}” condivisa (${tutti.length} ticket)`, 'sync');
    } else {
      if (!isAdmin()) { alert('Solo l\'amministratore può togliere una raccolta dalla condivisione.'); return; }
      if (!confirm(`Rendere di nuovo PRIVATA la raccolta “${r.nome}” e i suoi ${tutti.length} ticket? Gli altri membri non li vedranno più.`)) return;
      delete r.spazio; await salvaDefs();
      for (const t of tutti) await impostaSpazio(t.id, null);
      log(`Raccolta “${r.nome}” resa privata`, 'sync');
    }
    renderRaccolte();
  });
  cont.querySelector('[data-azione="azzera-filtri"]')?.addEventListener('click', () => { _query = ''; _tab = 'aperti'; _limite = 150; renderRaccolte(); });
  cont.querySelector('[data-azione="anytype"]')?.addEventListener('click', () => apriImportAnytype());
  cont.querySelector('[data-azione="excel"]')?.addEventListener('click', async e => {
    const btn = e.currentTarget; btn.disabled = true;
    try { const n = await (await import('./exportexcel.js')).esportaExcel(); (await import('./ui.js')).mostraToast(`📊 Esportati ${n} ticket in Excel`, 'success'); }
    catch (err) { (await import('./ui.js')).mostraToast('❌ Esportazione non riuscita: ' + err.message, 'error'); }
    btn.disabled = false;
  });
  cont.querySelector('[data-azione="nuova-raccolta"]')?.addEventListener('click', () => apriNuovaRaccolta());
  cont.querySelector('[data-azione="altri"]')?.addEventListener('click', () => { _limite += 150; renderRaccolte(); });

  cont.querySelectorAll('.rac-scheda').forEach(sc => {
    const id = sc.dataset.id, ok = sc.querySelector('.rac-ok');
    ok.addEventListener('click', ev => ev.stopPropagation());
    ok.addEventListener('change', async e => {
      const v = e.target.checked, t = _cache.find(x => x.id === id)?.titolo || '';
      if (!confermaStato(t, v)) { e.target.checked = !v; return; }
      await impostaCompletato(id, v); renderRaccolte();
    });
  });
  // Righe: titolo, spunta completato, celle modificabili
  cont.querySelectorAll('tbody tr').forEach(tr => {
    const id = tr.dataset.id;
    tr.querySelector('.rac-apri')?.addEventListener('click', () => apriTicket(id));
    tr.querySelector('.rac-ok')?.addEventListener('change', async (e) => {
      const v = e.target.checked, t = _cache.find(x => x.id === id)?.titolo || '';
      if (!confermaStato(t, v)) { e.target.checked = !v; return; }          // annullato: la casella torna com'era
      await impostaCompletato(id, v); renderRaccolte();
    });
    tr.querySelectorAll('.rac-cella').forEach(td => td.addEventListener('click', (ev) => {
      if (ev.target.closest('a')) return;           // i link si aprono normalmente
      modificaCella(td, id, campo(r, td.dataset.campo));
    }));
  });
}

/* ─── Eliminare/unire una voce di un campo ────────────────────
   Se dei ticket usano la voce, si sceglie dove spostarli (così i dati restano puliti)
   oppure si lasciano senza valore. */
async function eliminaVoce(r, c, o) {
  const multi = c.tipo === 'etichette';
  const tutti = (await getElementiTutti()).filter(e => e.raccoltaId === r.id);
  const usano = tutti.filter(e => multi ? (e.campi?.[c.id] || []).includes(o.id) : e.campi?.[c.id] === o.id);
  const altre = c.opzioni.filter(x => x.id !== o.id);
  let destinazione = '';
  if (usano.length) {
    destinazione = await new Promise(ok => {
      const ov = document.createElement('div'); ov.className = 'rac-overlay rac-overlay2';
      ov.innerHTML = `<div class="rac-modale" style="max-width:480px"><div class="rac-m-testa"><strong style="flex:1">Elimina “${esc(o.label)}”</strong></div>
        <div class="rac-m-corpo"><p><strong>${usano.length}</strong> ticket usano questa voce. Dove li sposto?</p>
          <select class="form-input" id="rac-dest"><option value="">— lascia senza valore —</option>${altre.map(x => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('')}</select>
          <div style="display:flex;gap:10px;justify-content:flex-end"><button type="button" class="btn btn-ghost" data-no>Annulla</button><button type="button" class="btn btn-primary" data-si>Elimina</button></div></div></div>`;
      document.body.appendChild(ov);
      ov.querySelector('[data-no]').onclick = () => { ov.remove(); ok(null); };
      ov.querySelector('[data-si]').onclick = () => { const v = ov.querySelector('#rac-dest').value; ov.remove(); ok(v); };
    });
    if (destinazione === null) return false;
  } else if (!confirm(`Eliminare la voce “${o.label}”?`)) return false;
  for (const e of usano) {
    let campi = { ...(e.campi || {}) };
    if (multi) { const nuovi = (campi[c.id] || []).filter(x => x !== o.id); if (destinazione && !nuovi.includes(destinazione)) nuovi.push(destinazione); campi[c.id] = nuovi; }
    else campi[c.id] = destinazione || null;
    await aggiornaElemento(e.id, { campi, updatedAt: e.updatedAt });    // non cambio la data di modifica per una pulizia
  }
  c.opzioni = c.opzioni.filter(x => x.id !== o.id);
  await salvaDefs();
  log(`Voce “${o.label}” eliminata (${usano.length} ticket${destinazione ? ' spostati' : ''})`, 'sistema');
  return true;
}

/* ─── Autore delle note: nome visualizzato dell'utente (impostazione “nomeUtente”) ─── */
let _nomeUtente = null;
export async function nomeUtente() {
  if (_nomeUtente === null) _nomeUtente = (await getImpostazione('nomeUtente', '')) || '';
  if (!_nomeUtente) {
    /* Se la sincronizzazione Firebase è attiva uso l'email dell'accesso (senza chiedere nulla) */
    try { const { statoSync } = await import('./sync.js'); const st = statoSync(); if (st.collegato && st.email) return st.email; } catch (e) { /* sync non disponibile */ }
    const n = (prompt('Come ti chiami? Il nome comparirà come autore delle note del diario (puoi cambiarlo in Impostazioni).') || '').trim();
    if (n) { _nomeUtente = n; await setImpostazione('nomeUtente', n); }
  }
  return _nomeUtente;
}
export function reimpostaNomeUtente() { _nomeUtente = null; }
const oraIt = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); };
/** Nuova voce di diario: data, ora esatta e autore */
async function nuovaVoceDiario(testo = '') {
  const adesso = new Date().toISOString();
  return { id: uid(), data: oggiISO(), testo, creato: adesso, ora: adesso, autore: await nomeUtente() };
}

/* ─── Salvataggi ──────────────────────────────────────────── */
/** Chiede conferma prima di completare o riaprire un ticket */
function confermaStato(titolo, valore) {
  return confirm(valore ? `Segnare come COMPLETATO il ticket “${titolo}”?` : `Riaprire il ticket “${titolo}”?`);
}

/* “Completato” e il campo Stato sono la stessa cosa (0.036): segnare un ticket completato imposta Stato = Completato,
   riaprirlo lo porta a In lavorazione, e scegliere Stato = Completato (o un altro stato) chiude (o riapre) il ticket. */
const RE_COMPLETATO = /^completat[oa]$/i, RE_LAVORAZIONE = /^in lavorazione$/i;
const campoStatoDi = r => r?.campi.find(c => /^stato$/i.test(c.nome.trim()) && c.tipo === 'selezione');
async function opzioneStato(r, st, re, etichetta, colore) {
  let o = st.opzioni.find(x => re.test(String(x.label).trim()));
  if (!o) { o = { id: uid(), label: etichetta, colore }; st.opzioni.push(o); await salvaDefs(); }
  return o;
}
const modChiusura = valore => ({ completato: valore, stato: valore ? 'fatto' : 'da_fare', chiusoIl: valore ? new Date().toISOString() : null, chiusoOrigine: valore ? 'app' : null });

async function impostaCompletato(id, valore) {
  const el = await getElemento(id);
  const r = _defs.find(d => d.id === el?.raccoltaId), st = campoStatoDi(r);
  const mod = modChiusura(valore);
  if (st) {
    if (valore) mod.campi = { ...(el.campi || {}), [st.id]: (await opzioneStato(r, st, RE_COMPLETATO, 'Completato', 4)).id };
    else {
      const attuale = st.opzioni.find(x => x.id === el.campi?.[st.id]);
      if (!attuale || RE_COMPLETATO.test(String(attuale.label).trim())) mod.campi = { ...(el.campi || {}), [st.id]: (await opzioneStato(r, st, RE_LAVORAZIONE, 'In lavorazione', 2)).id };
    }
  }
  await aggiornaElemento(id, mod);
  log(`Ticket ${valore ? 'completato' : 'riaperto'}`, 'sistema');
}

/** Ritorna true se il valore scelto ha cambiato anche lo stato di chiusura del ticket */
async function impostaCampo(id, c, valore) {
  const el = await getElemento(id);
  const campi = { ...(el.campi || {}), [c.id]: valore };
  const mod = { campi };
  if (c.scadenza) mod.scadenza = valore || null;       // "Entro il" alimenta la Dashboard
  let cambiaChiusura = false;
  if (/^stato$/i.test(c.nome.trim()) && c.tipo === 'selezione') {
    const o = c.opzioni.find(x => x.id === valore);
    const chiude = !!o && RE_COMPLETATO.test(String(o.label).trim());
    if (chiude !== !!el.completato && (chiude || valore)) { Object.assign(mod, modChiusura(chiude)); cambiaChiusura = true; }
  }
  await aggiornaElemento(id, mod);
  return cambiaChiusura;
}

/** Nuovo ticket (0.042): si apre una maschera vuota; il ticket esiste davvero solo quando premi “Crea” */
async function nuovoTicket() {
  const r = raccolta();
  const campi = {};
  const el = await creaElemento({ tipo: 'task', titolo: '', raccoltaId: r.id, campi, diario: [], spazio: r.spazio || null, _bozza: true });
  await apriTicket(el.id, true);
}

/* ─── Modifica diretta nelle celle ────────────────────────── */
function modificaCella(td, id, c) {
  if (!c || td.querySelector('input,textarea')) return;
  const el = _cache.find(e => e.id === id);
  const v = el?.campi?.[c.id];

  if (c.tipo === 'casella') {
    impostaCampo(id, c, !v).then(renderRaccolte);
    return;
  }
  if (c.tipo === 'lungo') { apriTicket(id); return; }
  if (c.tipo === 'selezione' || c.tipo === 'etichette') {
    apriPopover(td, c, v, async (nuovo) => { await impostaCampo(id, c, nuovo); await renderRaccolte(); });
    return;
  }
  // testo, link, data: campo di testo dentro la cella
  const inp = document.createElement('input');
  inp.type = c.tipo === 'data' ? 'date' : 'text';
  inp.className = 'form-input rac-inline';
  inp.value = c.tipo === 'data' ? (v ? String(v).split('T')[0] : '') : (v || '');
  td.innerHTML = ''; td.appendChild(inp); inp.focus();
  let fatto = false;
  const salva = async (annulla) => {
    if (fatto) return; fatto = true;
    if (!annulla && inp.value !== (v || '')) await impostaCampo(id, c, inp.value.trim() || null);
    renderRaccolte();
  };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') salva(false); if (e.key === 'Escape') salva(true); });
  inp.addEventListener('blur', () => salva(false));
}

/* ─── Popover per selezione / etichette ───────────────────── */
let _popover = null;
function chiudiPopover() { _popover?.remove(); _popover = null; document.removeEventListener('mousedown', _fuori, true); }
function _fuori(e) { if (_popover && !_popover.contains(e.target)) chiudiPopover(); }

/** Menu a tendina con ricerca. Scrivere un testo nuovo e premere Invio crea la voce. */
function apriPopover(ancora, c, valoreIniziale, onSalva) {
  chiudiPopover();
  const multi = c.tipo === 'etichette';
  let sel = multi ? new Set(valoreIniziale || []) : (valoreIniziale || null);

  const box = document.createElement('div');
  box.className = 'rac-popover';
  document.body.appendChild(box);
  _popover = box;

  const disegna = (filtro = '') => {
    const f = filtro.trim().toLowerCase();
    const voci = c.opzioni.filter(o => !f || o.label.toLowerCase().includes(f));
    const esiste = c.opzioni.some(o => o.label.toLowerCase() === f);
    box.innerHTML = `
      <input type="text" class="form-input rac-pop-cerca" placeholder="Cerca o scrivi per creare…" value="${esc(filtro)}">
      <div class="rac-pop-lista">
        ${voci.map(o => {
          const attiva = multi ? sel.has(o.id) : sel === o.id;
          return `<button type="button" class="rac-pop-voce${attiva ? ' attiva' : ''}" data-opz="${esc(o.id)}">${multi ? (attiva ? '☑' : '☐') + ' ' : ''}${chip(o)}</button>`;
        }).join('')}
        ${f && !esiste ? `<button type="button" class="rac-pop-voce rac-pop-crea" data-crea="1">＋ Crea “${esc(filtro.trim())}”</button>` : ''}
        ${!voci.length && !f ? '<div class="rac-pop-vuoto">Nessuna voce: scrivi per crearne una.</div>' : ''}
      </div>
      <div class="rac-pop-azioni">
        ${!multi && sel ? '<button type="button" class="btn btn-ghost" data-azione="svuota">Svuota</button>' : ''}
        ${multi ? '<button type="button" class="btn btn-primary" data-azione="ok">Fatto</button>' : ''}
      </div>`;
    const inp = box.querySelector('.rac-pop-cerca');
    inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
    inp.addEventListener('input', () => disegna(inp.value));
    inp.addEventListener('keydown', async e => {
      if (e.key === 'Escape') chiudiPopover();
      if (e.key === 'Enter') { e.preventDefault(); if (f && !esiste) await crea(inp.value.trim()); else if (voci.length === 1) await scegli(voci[0].id); }
    });
    box.querySelectorAll('[data-opz]').forEach(b => b.addEventListener('click', () => scegli(b.dataset.opz)));
    box.querySelector('[data-crea]')?.addEventListener('click', () => crea(filtro.trim()));
    box.querySelector('[data-azione="svuota"]')?.addEventListener('click', async () => { chiudiPopover(); await onSalva(null); });
    box.querySelector('[data-azione="ok"]')?.addEventListener('click', async () => { chiudiPopover(); await onSalva([...sel]); });
  };

  const scegli = async (id) => {
    if (multi) { sel.has(id) ? sel.delete(id) : sel.add(id); disegna(box.querySelector('.rac-pop-cerca').value); }
    else { chiudiPopover(); await onSalva(id); }
  };
  const crea = async (label) => {
    const o = { id: uid(), label, colore: c.opzioni.length % PALETTE };
    c.opzioni.push(o);
    await salvaDefs();
    await scegli(o.id);
  };

  disegna();
  const rc = ancora.getBoundingClientRect();
  const larg = Math.min(280, window.innerWidth - 16);
  box.style.width = larg + 'px';
  box.style.left = Math.max(8, Math.min(rc.left, window.innerWidth - larg - 8)) + 'px';
  const sotto = window.innerHeight - rc.bottom;
  if (sotto < 280 && rc.top > sotto) { box.style.bottom = (window.innerHeight - rc.top + 4) + 'px'; }
  else { box.style.top = (rc.bottom + 4) + 'px'; }
  setTimeout(() => document.addEventListener('mousedown', _fuori, true), 0);
}

/* ═══════════════════════════════════════════════════════════
   SCHEDA TICKET (finestra con campi e diario)
═══════════════════════════════════════════════════════════ */
function creaOverlay(classe) {
  document.getElementById('rac-overlay')?.remove();
  const ov = document.createElement('div');
  ov.id = 'rac-overlay';
  ov.className = 'rac-overlay';
  ov.innerHTML = `<div class="rac-modale ${classe || ''}" role="dialog" aria-modal="true"></div>`;
  document.body.appendChild(ov);
  ov.addEventListener('mousedown', e => { if (e.target === ov) chiudiOverlay(); });
  return ov.querySelector('.rac-modale');
}
/* Bozza del nuovo ticket attualmente aperta: { id, haContenuto() } */
let _bozza = null;
async function chiudiOverlay() {
  if (_bozza) {
    const b = _bozza;
    if (b.haContenuto() && !confirm('Annullare il nuovo ticket? Quello che hai scritto andrà perso.')) return;
    _bozza = null; await scartaBozza(b.id);
  }
  chiudiPopover();
  document.getElementById('rac-overlay')?.remove();
  if (document.getElementById('view-raccolte')?.classList.contains('active')) renderRaccolte();
  else _callbacks.onChiudi?.();
}

apritori.ticket = (id) => apriTicket(id);
export async function apriTicket(id, nuovo = false) {
  await caricaDefs();
  const el = await getElemento(id);
  if (!el) return;
  nuovo = nuovo || !!el._bozza;
  if (_bozza && _bozza.id !== id) { const b = _bozza; _bozza = null; await scartaBozza(b.id); }   // si apre un altro ticket: la bozza precedente non serve più
  const r = _defs.find(d => d.id === el.raccoltaId) || raccolta();
  const m = creaOverlay('rac-modale-ticket');

  const disegnaCampo = c => {
    const v = el.campi?.[c.id];
    let ctrl;
    switch (c.tipo) {
      case 'lungo':
        ctrl = `<textarea class="form-input rac-f-lungo" data-f="${esc(c.id)}" rows="4">${esc(v || '')}</textarea>`; break;
      case 'data':
        ctrl = `<input class="form-input" type="date" data-f="${esc(c.id)}" value="${esc(v ? String(v).split('T')[0] : '')}">`; break;
      case 'casella':
        ctrl = `<label class="rac-f-check"><input type="checkbox" data-f="${esc(c.id)}" ${v ? 'checked' : ''}> Sì</label>`; break;
      case 'selezione': case 'etichette':
        ctrl = `<button type="button" class="rac-f-scelta" data-scelta="${esc(c.id)}">${htmlCella(c, el)}</button>`; break;
      default:
        ctrl = `<input class="form-input" type="${c.tipo === 'link' ? 'url' : 'text'}" data-f="${esc(c.id)}" value="${esc(v || '')}">`;
        if (/^tracking$/i.test(c.nome.trim())) ctrl = `<div class="rac-f-riga">${ctrl}<button type="button" class="btn btn-secondary rac-trk-btn" data-azione="apri-tracking" title="Apre il tracking del vettore scelto">🔎 Apri</button></div>`;
    }
    return `<div class="rac-f${c.tipo === 'lungo' ? ' rac-f-largo' : ''}"><label class="rac-f-nome">${esc(c.nome)}</label>${ctrl}</div>`;
  };

  m.innerHTML = `
    <div class="rac-m-testa">
      <input class="rac-m-titolo" id="rac-titolo" value="${nuovo ? esc(el._bozza && el.titolo === 'Senza titolo' ? '' : el.titolo) : esc(el.titolo)}" placeholder="${nuovo ? 'Titolo del ticket (es. numero d\'ordine)' : ''}" aria-label="Titolo">
      <span class="rac-chiuso-badge" id="rac-badge" ${el.completato ? '' : 'hidden'}>✅ Completato</span>
      ${nuovo ? '' : `<button type="button" class="btn btn-ghost pref-stella" data-pref-id="${esc(el.id)}" aria-label="Preferito">☆</button>`}
      <button type="button" class="btn btn-ghost" data-azione="chiudi" aria-label="Chiudi">✕</button>
    </div>
    <div class="rac-m-corpo">
      ${(() => {
        // «Entro il» sempre in vista sotto il titolo (prima era visibile solo aprendo i dettagli)
        const cs = nuovo ? null : r.campi.find(c => c.scadenza && c.tipo === 'data');
        if (!cs) return '';
        const v = String(el.campi?.[cs.id] || '').split('T')[0], ogg = oggiISO();
        const cls = !v ? 'vuota' : (!el.completato && v < ogg) ? 'scaduta' : (!el.completato && v === ogg) ? 'oggi' : '';
        return `<div class="rac-evidenza"><label class="rac-ev-chip ${cls}">📅 <span>${esc(cs.nome)}</span>
          <input type="date" id="rac-ev-data" value="${esc(v)}" aria-label="${esc(cs.nome)}"></label></div>`;
      })()}
      <details class="rac-dettagli" id="rac-dettagli" ${nuovo ? 'open' : ''}>
        <summary>🗂️ Dettagli del ticket</summary>
        <div class="rac-campi">${r.campi.filter(c => !c.nascosto).map(disegnaCampo).join('')}</div>
      </details>

      <div class="tk-sez" id="rac-col"></div>
      <div class="tk-sez" id="rac-cron"></div>

      <div class="rac-diario">
        <div class="rac-diario-testa">
          <strong>📖 Diario</strong>
          <button type="button" class="btn btn-primary" data-azione="agg">＋ aggiornamento</button>
        </div>
        <div id="rac-diario-lista"></div>
      </div>


      <div class="rac-immagini">
        <div class="rac-diario-testa">
          <strong>🖼️ Immagini</strong>
          <span class="rac-m-info">incolla uno screenshot (Ctrl+V) oppure</span>
          <button type="button" class="btn btn-secondary" data-azione="img">＋ immagine</button>
          <input type="file" accept="image/*" multiple hidden id="rac-img-input">
        </div>
        <div class="rac-img-griglia" id="rac-img-griglia"></div>
      </div>

      ${nuovo ? '' : `      <details class="rac-ai" id="rac-ai">
        <summary>🤖 Assistente AI su questo ticket</summary>
        <div class="rac-ai-azioni">
          <button type="button" class="btn btn-ghost" data-ai="Riassumi la situazione di questo ticket in 3-4 righe.">📋 Riassumi</button>
          <button type="button" class="btn btn-ghost" data-ai="Qual è il prossimo passo consigliato per chiudere questo ticket? Elenca azioni concrete.">➡️ Prossimo passo</button>
          <button type="button" class="btn btn-ghost" data-ai="Scrivi una bozza di messaggio da inviare al cliente/corriere in base alla situazione, in tono cortese e professionale.">✉️ Bozza messaggio</button>
        </div>
        <div class="rac-ai-chat" id="rac-ai-chat"></div>
        <div class="rac-ai-input">
          <textarea class="form-input" id="rac-ai-q" rows="2" placeholder="Chiedi qualcosa su questo ticket… (Invio per inviare)"></textarea>
          <button type="button" class="btn btn-primary" id="rac-ai-invia">Invia</button>
        </div>
      </details>`}
    </div>
    <div class="rac-m-piede">
      ${nuovo ? '<button type="button" class="btn btn-primary" data-azione="crea">✅ Crea ticket</button><button type="button" class="btn btn-secondary" data-azione="annulla">Annulla</button>' : `<button type="button" class="btn ${el.completato ? 'btn-secondary' : 'btn-primary'}" data-azione="stato">${el.completato ? '↩️ Riapri ticket' : '✅ Segna come completato'}</button>`}
      ${!nuovo && puoEliminare(el) ? '<button type="button" class="btn btn-danger" data-azione="elimina">🗑️ Elimina ticket</button>' : ''}
      ${!nuovo && _defs.length > 1 && !el.spazio ? '<button type="button" class="btn btn-secondary" data-azione="sposta" title="Sposta il ticket in un\'altra raccolta">📂 Sposta in…</button>' : ''}
      ${!nuovo && spazioAttivo() ? `<button type="button" class="btn btn-ghost" data-azione="visibilita" title="Visibilità del ticket">${el.spazio ? '🤝 Condiviso' : '🔒 Privato'}</button>` : ''}
      <span class="rac-m-info">${nuovo ? `Data di creazione: oggi, ${dataIt(el.createdAt)}` : `Creato il ${dataIt(el.createdAt)} · si salva da solo`}</span>
    </div>`;

  montaCollegamenti(m.querySelector('#rac-col'), id);
  montaCronologia(m.querySelector('#rac-cron'), id);   // chi ha cambiato cosa (solo elementi condivisi)
  if (!nuovo) { registraApertura(el); import('./preferiti.js').then(p => p.registraRecente(el)); }   // chi ha aperto il ticket (solo condivisi) + elenco “Recenti”   // collegamenti con task, appunti, altri ticket

  /* Diario: più recente in alto */
  const disegnaDiario = () => {
    const voci = [...(el.diario || [])].sort((a, b) => (b.data || '').localeCompare(a.data || '') || (b.creato || '').localeCompare(a.creato || ''));
    m.querySelector('#rac-diario-lista').innerHTML = voci.length ? voci.map(d => `
      <div class="rac-d-voce" data-did="${esc(d.id)}">
        <div class="rac-d-meta"><input type="date" class="form-input rac-d-data" value="${esc(d.data || '')}">
          ${d.ora ? `<span class="rac-d-chi" title="Scritto il ${esc(new Date(d.ora).toLocaleString('it-IT'))}">🕐 ${oraIt(d.ora)}${d.autore ? ` · ✍️ ${esc(d.autore)}` : ''}</span>` : ''}</div>
        <textarea class="form-input rac-d-testo" rows="1" placeholder="Cosa è successo?">${esc(d.testo || '')}</textarea>
        <button type="button" class="btn btn-ghost rac-d-del" aria-label="Elimina aggiornamento">✕</button>
      </div>`).join('') : '<div class="rac-pop-vuoto">Nessun aggiornamento. Premi “＋ aggiornamento” per scrivere il primo.</div>';

    // I campi di testo crescono in altezza col contenuto
    const cresci = t => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
    m.querySelectorAll('.rac-d-testo, .rac-f-lungo').forEach(t => { cresci(t); t.addEventListener('input', () => cresci(t)); });
    m.querySelectorAll('.rac-d-voce').forEach(riga => {
      const did = riga.dataset.did;
      const salvaVoce = async () => {
        const voce = el.diario.find(x => x.id === did); if (!voce) return;
        voce.data = riga.querySelector('.rac-d-data').value || oggiISO();
        voce.testo = riga.querySelector('.rac-d-testo').value;
        await aggiornaElemento(el.id, { diario: el.diario });
      };
      riga.querySelector('.rac-d-data').addEventListener('change', async () => { await salvaVoce(); disegnaDiario(); });
      riga.querySelector('.rac-d-testo').addEventListener('change', salvaVoce);
      riga.querySelector('.rac-d-del').addEventListener('click', async () => {
        if (!confirm('Eliminare questo aggiornamento del diario? Non si può annullare.')) return;
        el.diario = el.diario.filter(x => x.id !== did);
        await aggiornaElemento(el.id, { diario: el.diario });
        disegnaDiario();
      });
    });
  };
  disegnaDiario();

  /* Assistente AI limitato a questo ticket */
  const testoContesto = () => {
    const val = c => {
      const v = el.campi?.[c.id];
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
      const lab = x => (c.opzioni || []).find(o => o.id === x)?.label || x;
      return Array.isArray(v) ? v.map(lab).join(', ') : (c.tipo === 'selezione' ? lab(v) : (c.tipo === 'casella' ? 'Sì' : v));
    };
    const campi = r.campi.map(c => { const v = val(c); return v == null ? null : `- ${c.nome}: ${v}`; }).filter(Boolean).join('\n');
    const diario = [...(el.diario || [])].sort((a, b) => (a.data || '').localeCompare(b.data || '')).map(d => `- ${d.data || ''}${d.ora ? ' ' + oraIt(d.ora) : ''}${d.autore ? ' (' + d.autore + ')' : ''}: ${d.testo || ''}`).join('\n');
    return `TICKET: ${el.titolo} [#${codiceBreve(el.id)}]\nStato: ${el.completato ? 'chiuso/completato' : 'aperto'}\nCreato il: ${dataIt(el.createdAt)}\n\nCAMPI:\n${campi || '(nessuno)'}\n\nDESCRIZIONE:\n${el.descrizione || '(vuota)'}\n\nDIARIO (cronologico):\n${diario || '(vuoto)'}`;
  };
  window.__ticCtx = { overlayId: 'rac-overlay', etichetta: `ticket ${el.titolo || 'nuovo'}`, fn: () => testoContesto() };   // Tic risponde su questo ticket finché la maschera è aperta
  /* Immagini del ticket: compresse prima di essere salvate */
  const disegnaImmagini = () => {
    const g = m.querySelector('#rac-img-griglia'); if (!g) return;
    g.innerHTML = (el.immagini || []).map((im, i) => `<div class="rac-img"><img src="${im.data}" alt="${esc(im.nome || 'immagine')}" data-ingrandisci="${i}"><button type="button" class="rac-img-x" data-togli="${i}" aria-label="Rimuovi">✕</button></div>`).join('') || '<div class="rac-pop-vuoto">Nessuna immagine.</div>';
    g.querySelectorAll('[data-ingrandisci]').forEach(i => i.addEventListener('click', () => {
      const ov = document.createElement('div'); ov.className = 'rac-lightbox'; ov.innerHTML = `<img src="${i.src}" alt="">`;
      ov.addEventListener('click', () => ov.remove()); document.body.appendChild(ov);
    }));
    g.querySelectorAll('[data-togli]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Rimuovere questa immagine dal ticket?')) return;
      el.immagini.splice(+b.dataset.togli, 1); await aggiornaElemento(el.id, { immagini: el.immagini }); disegnaImmagini();
    }));
  };
  const aggiungiImmagini = async files => {
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      if (f.size > 15 * 1024 * 1024) { alert(`“${f.name}” è troppo grande (max 15 MB).`); continue; }
      try {
        const rid = await comprimiImmagine(f);
        el.immagini = [...(el.immagini || []), { nome: f.name || 'screenshot', data: rid.data }];
        await aggiornaElemento(el.id, { immagini: el.immagini });
        const info = m.querySelector('.rac-immagini .rac-m-info'); if (info) info.textContent = `${f.name || 'screenshot'}: ${risparmio(rid)}`;
      } catch (_) { alert('Non riesco a leggere questa immagine.'); }
    }
    disegnaImmagini();
  };
  m.querySelector('[data-azione="img"]').addEventListener('click', () => m.querySelector('#rac-img-input').click());
  m.querySelector('#rac-img-input').addEventListener('change', e => { aggiungiImmagini([...e.target.files]); e.target.value = ''; });
  m.addEventListener('paste', e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); aggiungiImmagini(fs); } });
  disegnaImmagini();

  const chatAI = []; // cronologia solo in questa finestra
  const boxAI = m.querySelector('#rac-ai-chat');
  const chiedi = async domanda => {
    domanda = (domanda || '').trim(); if (!domanda) return;
    chatAI.push({ role: 'user', content: domanda });
    boxAI.insertAdjacentHTML('beforeend', `<div class="rac-ai-msg utente">${esc(domanda)}</div>`);
    const att = document.createElement('div'); att.className = 'rac-ai-msg'; att.textContent = '⏳ sto pensando…'; boxAI.appendChild(att);
    try {
      const ris = await chiediAssistente(testoContesto(), chatAI.slice(-10));
      chatAI.push({ role: 'assistant', content: ris });
      att.innerHTML = (window.marked ? window.marked.parse(ris) : esc(ris)) +
        '<div class="rac-ai-msg-az"><button type="button" class="btn btn-ghost" data-copia>📄 Copia</button><button type="button" class="btn btn-ghost" data-diario>＋ Aggiungi al diario</button></div>';
      att.querySelector('[data-copia]').onclick = () => { navigator.clipboard?.writeText(ris); };
      att.querySelector('[data-diario]').onclick = async () => {
        el.diario = [...(el.diario || []), await nuovaVoceDiario(ris)];
        await aggiornaElemento(el.id, { diario: el.diario }); disegnaDiario();
      };
    } catch (e) {
      chatAI.pop();
      att.textContent = '⚠️ ' + (e?.message || 'Errore dell’AI') + ' — controlla provider e chiave in Impostazioni.';
    }
    boxAI.scrollIntoView({ block: 'end', behavior: 'smooth' });
  };
  m.querySelectorAll('[data-ai]').forEach(b => b.addEventListener('click', () => chiedi(b.dataset.ai)));
  const qAI = m.querySelector('#rac-ai-q');
  const inviaAI = () => { const t = qAI.value; qAI.value = ''; chiedi(t); };
  m.querySelector('#rac-ai-invia')?.addEventListener('click', inviaAI);
  qAI?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); inviaAI(); } });
  m.querySelectorAll('.rac-f-lungo').forEach(t => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; t.addEventListener('input', () => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; }); });

  /* Eventi */
  m.querySelector('[data-azione="chiudi"]').addEventListener('click', () => chiudiOverlay());
  /* Nuovo ticket: “Crea” lo rende vero; “Annulla” (o ✕, o clic fuori) lo scarta */
  if (nuovo) {
    const tit = m.querySelector('#rac-titolo');
    _bozza = { id: el.id, haContenuto: () => !!(tit.value.trim() || Object.values(el.campi || {}).some(v => v !== '' && v != null && !(Array.isArray(v) && !v.length)) || (el.diario || []).some(d => d.testo) || (el.immagini || []).length || (el.collegamenti || []).length) };
    const crea = async () => {
      const t = tit.value.trim();
      if (!t) { tit.focus(); tit.classList.add('errore'); (await import('./ui.js')).mostraToast('Scrivi il titolo del ticket', 'warning'); return; }
      const dop = await trovaDoppioni(t, el.id);
      if (dop.length) {
        const sc = await dialogoDoppione(t, dop);
        if (sc === 'annulla') return;
        if (sc === 'apri') { const vivo = dop.find(d => d.dove === 'live'); _bozza = null; await scartaBozza(el.id); document.getElementById('rac-overlay')?.remove(); await renderRaccolte(); apriTicket(vivo.id); return; }
      }
      await aggiornaElemento(el.id, { titolo: t });
      _bozza = null; await confermaBozza(el.id);
      log(`Ticket creato: ${t}`, 'modifica');
      document.getElementById('rac-overlay')?.remove();
      await renderRaccolte();
    };
    m.querySelector('[data-azione="crea"]').addEventListener('click', crea);
    m.querySelector('[data-azione="annulla"]').addEventListener('click', () => chiudiOverlay());
    tit.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); crea(); } });
    tit.addEventListener('input', () => tit.classList.remove('errore'));
  }
  m.querySelector('[data-azione="apri-tracking"]')?.addEventListener('click', () => {
    eseguiTracking(r, el);
  });
  m.querySelector('[data-azione="agg"]').addEventListener('click', async () => {
    el.diario = [...(el.diario || []), await nuovaVoceDiario('')];
    await aggiornaElemento(el.id, { diario: el.diario });
    disegnaDiario();
    m.querySelector('.rac-d-voce .rac-d-testo')?.focus();      // la più recente è in cima
  });
  m.querySelector('[data-azione="visibilita"]')?.addEventListener('click', async e => {
    const sp = spazioAttivo(); if (!sp) return;
    if (!el.spazio) {
      if (!confirm(`Condividere questo ticket con lo spazio “${sp.nome}”? Tutti i membri potranno vederlo e modificarlo.`)) return;
      await impostaSpazio(el.id, sp.id); el.spazio = sp.id;
    } else {
      if (!isAdmin()) { alert('Solo l\'amministratore può rendere privato un elemento condiviso.'); return; }
      if (!confirm('Rendere di nuovo privato questo ticket? Gli altri membri non lo vedranno più.')) return;
      await impostaSpazio(el.id, null); delete el.spazio;
    }
    e.currentTarget.textContent = el.spazio ? '🤝 Condiviso' : '🔒 Privato';
    log(el.spazio ? 'Ticket condiviso' : 'Ticket reso privato', 'sync');
  });
  m.querySelector('[data-azione="elimina"]')?.addEventListener('click', async () => {
    if (!confirm(`Eliminare il ticket “${el.titolo}”? Finisce nel Cestino e si può ripristinare.`)) return;
    await eliminaElemento(el.id);
    log('Ticket eliminato', 'sistema');
    chiudiOverlay();
  });
  m.querySelector('[data-azione="sposta"]')?.addEventListener('click', () => apriSposta(el, r));
  m.querySelector('#rac-ev-data')?.addEventListener('change', async e => {
    const cs = r.campi.find(c => c.scadenza && c.tipo === 'data'); if (!cs) return;
    await impostaCampo(el.id, cs, e.target.value || null); rinfresca();
  });
  m.querySelector('#rac-titolo').addEventListener('change', async e => {
    const nuovoTit = e.target.value.trim() || 'Senza titolo';
    if (!nuovo && nuovoTit !== el.titolo) {          // rinomina di un ticket esistente: stesso controllo dei doppioni
      const dop = await trovaDoppioni(nuovoTit, el.id);
      if (dop.length) {
        const sc = await dialogoDoppione(nuovoTit, dop, true);
        if (sc === 'annulla') { e.target.value = el.titolo; return; }
        if (sc === 'apri') { e.target.value = el.titolo; const vivo = dop.find(d => d.dove === 'live'); document.getElementById('rac-overlay')?.remove(); apriTicket(vivo.id); return; }
      }
    }
    el.titolo = nuovoTit;
    await aggiornaElemento(el.id, { titolo: el.titolo });
  });
  const rinfresca = async () => { const aperto = m.querySelector('#rac-dettagli')?.open; await apriTicket(el.id); if (aperto) document.querySelector('#rac-dettagli')?.setAttribute('open', ''); };
  m.querySelector('[data-azione="stato"]')?.addEventListener('click', async e => {
    const b = e.currentTarget, nuovoStato = !el.completato;
    if (!confermaStato(el.titolo, nuovoStato)) return;
    el.completato = nuovoStato; await impostaCompletato(el.id, nuovoStato);
    await rinfresca();                           // aggiorna anche il campo Stato mostrato nei Dettagli
  });

  m.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('change', async () => {
    const c = campo(r, inp.dataset.f);
    const val = inp.type === 'checkbox' ? inp.checked : (inp.value.trim() || null);
    el.campi = { ...(el.campi || {}), [c.id]: val };
    await impostaCampo(el.id, c, val);
  }));
  m.querySelectorAll('[data-scelta]').forEach(b => b.addEventListener('click', () => {
    const c = campo(r, b.dataset.scelta);
    apriPopover(b, c, el.campi?.[c.id], async (nuovo) => {
      el.campi = { ...(el.campi || {}), [c.id]: nuovo };
      if (await impostaCampo(el.id, c, nuovo)) { await rinfresca(); return; }
      b.innerHTML = htmlCella(c, el);
    });
  }));

  if (nuovo) { const t = m.querySelector('#rac-titolo'); const f = () => { t.focus(); t.select(); }; f(); requestAnimationFrame(f); setTimeout(f, 80); setTimeout(f, 300); }   // il focus sul titolo resiste anche al disegno ritardato dei collegamenti
}

/* ═══════════════════════════════════════════════════════════
   GESTIONE CAMPI E RACCOLTE
═══════════════════════════════════════════════════════════ */
function apriGestioneCampi() {
  const r = raccolta();
  const m = creaOverlay('rac-modale-campi');

  const disegna = () => {
    m.innerHTML = `
      <div class="rac-m-testa"><strong class="rac-m-titolo-fisso">⚙️ Campi di “${esc(r.nome)}”</strong>
        <button type="button" class="btn btn-ghost" data-azione="chiudi">✕</button></div>
      <div class="rac-m-corpo">
        <div class="rac-nome-raccolta">
          <label class="rac-f-nome">Nome della raccolta</label>
          <input class="form-input" id="rac-nome-r" value="${esc(r.nome)}">
        </div>
        ${r.campi.map(c => `
          <div class="rac-campo-riga" data-cid="${esc(c.id)}">
            <div class="rac-campo-testa">
              <input class="form-input rac-campo-nome" value="${esc(c.nome)}">
              <select class="toolbar-select rac-campo-tipo-sel" data-tipo-campo title="Cambia il tipo del campo">${Object.entries(TIPI_CAMPO).map(([k, v]) => `<option value="${k}" ${k === c.tipo ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>
              ${c.scadenza ? '<span class="rac-campo-tipo">alimenta la Dashboard</span>' : ''}
              <label class="rac-campo-vis" title="Se spento, il campo non compare né nel ticket né nella tabella (i dati restano)"><input type="checkbox" data-vis ${c.nascosto ? '' : 'checked'}> visibile</label>
              <button type="button" class="btn btn-ghost" data-azione="del-campo" aria-label="Elimina campo">🗑️</button>
            </div>
            ${(c.tipo === 'selezione' || c.tipo === 'etichette') ? `
              <div class="rac-opzioni">
                ${c.opzioni.map(o => `<span class="opz opz-c${o.colore % PALETTE} rac-opz-gestione" data-oid="${esc(o.id)}">
                  <span class="rac-opz-colore" title="Cambia colore">●</span>${esc(o.label)}<span class="rac-opz-x" title="Elimina voce">✕</span></span>`).join('')}
                <span class="rac-pop-vuoto">${c.opzioni.length ? '' : 'Nessuna voce: si creano scrivendo direttamente nelle celle.'}</span>
              </div>` : ''}
          </div>`).join('')}
        <div class="rac-nuovo-campo">
          <input class="form-input" id="rac-nc-nome" placeholder="Nome del nuovo campo">
          <select class="toolbar-select" id="rac-nc-tipo">${Object.entries(TIPI_CAMPO).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select>
          <button type="button" class="btn btn-primary" data-azione="add-campo">＋ Aggiungi campo</button>
        </div>
      </div>
      <div class="rac-m-piede">
        <button type="button" class="btn btn-danger" data-azione="del-raccolta">🗑️ Elimina raccolta</button>
        <span class="rac-m-info">Eliminare un campo nasconde i dati: non cancella i ticket.</span>
      </div>`;

    m.querySelector('[data-azione="chiudi"]').addEventListener('click', chiudiOverlay);
    m.querySelector('#rac-nome-r').addEventListener('change', async e => { r.nome = e.target.value.trim() || r.nome; await salvaDefs(); });
    m.querySelectorAll('.rac-campo-riga').forEach(riga => {
      const c = campo(r, riga.dataset.cid);
      riga.querySelector('.rac-campo-nome').addEventListener('change', async e => { c.nome = e.target.value.trim() || c.nome; await salvaDefs(); });
      riga.querySelector('[data-tipo-campo]').addEventListener('change', async (e) => {
        const nuovo = e.target.value;
        if (!confirm(`Cambiare “${c.nome}” da “${TIPI_CAMPO[c.tipo]?.label}” a “${TIPI_CAMPO[nuovo]?.label}”?\n\nI valori già inseriti vengono convertiti (le voci colorate diventano testo, il testo diventa voci). Se un valore non si può convertire resta vuoto.`)) { e.target.value = c.tipo; return; }
        const persi = await convertiCampo(r, c, nuovo);
        if (persi) alert(`${persi} valori non erano convertibili e sono rimasti vuoti.`);
        disegna();
      });
      riga.querySelector('[data-vis]').addEventListener('change', async e => {
        c.nascosto = !e.target.checked;
        if (c.nascosto) r.colonne = (r.colonne || []).filter(x => x !== c.id);
        await salvaDefs();
      });
      riga.querySelector('[data-azione="del-campo"]').addEventListener('click', async () => {
        if (!confirm(`Eliminare il campo “${c.nome}” da questa raccolta?`)) return;
        r.campi = r.campi.filter(x => x.id !== c.id); r.colonne = (r.colonne || []).filter(x => x !== c.id);
        await salvaDefs(); disegna();
      });
      riga.querySelectorAll('.rac-opz-gestione').forEach(sp => {
        const o = c.opzioni.find(x => x.id === sp.dataset.oid);
        sp.querySelector('.rac-opz-colore').addEventListener('click', ev => {
          ev.stopPropagation();
          // Tavolozza con tutti gli 8 colori: si sceglie quello che si vuole
          riga.querySelectorAll('.rac-palette').forEach(p => p.remove());
          const pal = document.createElement('span'); pal.className = 'rac-palette';
          pal.innerHTML = Array.from({ length: PALETTE }, (_, i) => `<button type="button" class="opz opz-c${i}${i === o.colore % PALETTE ? ' sel' : ''}" data-col="${i}" title="Colore ${i + 1}">●</button>`).join('');
          sp.after(pal);
          pal.addEventListener('click', async e => {
            const b = e.target.closest('[data-col]'); if (!b) return;
            o.colore = +b.dataset.col; await salvaDefs(); disegna();
          });
        });
        sp.querySelector('.rac-opz-x').addEventListener('click', async () => {
          if (await eliminaVoce(r, c, o)) { disegna(); }
        });
      });
    });
    m.querySelector('[data-azione="add-campo"]').addEventListener('click', async () => {
      const nome = m.querySelector('#rac-nc-nome').value.trim(); if (!nome) return;
      const tipo = m.querySelector('#rac-nc-tipo').value;
      r.campi.push({ id: uid(), nome, tipo, ...(tipo === 'selezione' || tipo === 'etichette' ? { opzioni: [] } : {}) });
      await salvaDefs(); disegna();
    });
    m.querySelector('[data-azione="del-raccolta"]').addEventListener('click', async () => {
      const n = _cache.length;
      if (!confirm(`Eliminare la raccolta “${r.nome}” e i suoi ${n} ticket? Non si può annullare.`)) return;
      await eliminaElementi(_cache.map(t => t.id));
      _defs = _defs.filter(d => d.id !== r.id); _correnteId = null;
      await salvaDefs(); chiudiOverlay();
    });
  };
  disegna();
}

/** Converte il tipo di un campo e i valori dei ticket. Ritorna quanti valori non erano convertibili. */
async function convertiCampo(r, c, nuovo) {
  const vecchio = c.tipo; if (vecchio === nuovo) return 0;
  const èSel = t => t === 'selezione' || t === 'etichette';
  const èTesto = t => t === 'testo' || t === 'lungo' || t === 'link';
  const ticket = (await getElementiTutti()).filter(e => e.raccoltaId === r.id);
  if (èSel(nuovo) && !c.opzioni) c.opzioni = [];
  const opzione = label => { let o = c.opzioni.find(x => x.label.toLowerCase() === label.toLowerCase());
    if (!o) { o = { id: uid(), label, colore: c.opzioni.length % PALETTE }; c.opzioni.push(o); } return o.id; };
  const etichette = v => (Array.isArray(v) ? v : (v ? [v] : [])).map(id => (c.opzioni || []).find(o => o.id === id)?.label).filter(Boolean);
  let persi = 0;

  for (const t of ticket) {
    const v = t.campi?.[c.id];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    let nv = null;
    // 1) dal valore vecchio al testo
    let testo = '';
    if (èSel(vecchio)) testo = etichette(v).join(', ');
    else if (vecchio === 'data') testo = String(v).slice(0, 10);
    else if (vecchio === 'casella') testo = v ? 'sì' : '';
    else testo = String(v);
    // 2) dal testo al nuovo tipo
    if (èTesto(nuovo)) nv = testo;
    else if (nuovo === 'selezione') { const prima = testo.split(/\s*[,;]\s*/).filter(Boolean)[0]; nv = prima ? opzione(prima) : null; }
    else if (nuovo === 'etichette') nv = testo.split(/\s*[,;]\s*/).filter(Boolean).map(opzione);
    else if (nuovo === 'casella') nv = (vecchio === 'casella' ? !!v : /^(s[iì]|x|true|1|ok|vero)$/i.test(testo) || (èSel(vecchio) && !!testo));
    else if (nuovo === 'data') {
      const m = testo.match(/^(\d{4}-\d{2}-\d{2})/) || testo.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      nv = !m ? null : (m.length === 2 ? m[1] : `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
    }
    if (nv == null || (Array.isArray(nv) && !nv.length)) { persi++; const { [c.id]: _x, ...resto } = t.campi; await aggiornaElemento(t.id, { campi: resto }); continue; }
    await aggiornaElemento(t.id, { campi: { ...t.campi, [c.id]: nv } });
  }
  if (!èSel(nuovo)) delete c.opzioni;
  if (c.scadenza && nuovo !== 'data') { c.scadenza = false; for (const t of ticket) if (t.scadenza) await aggiornaElemento(t.id, { scadenza: null }); }
  c.tipo = nuovo;
  await salvaDefs();
  return persi;
}

function apriNuovaRaccolta() {
  const m = creaOverlay('rac-modale-campi');
  m.innerHTML = `
    <div class="rac-m-testa"><strong class="rac-m-titolo-fisso">＋ Nuova raccolta</strong>
      <button type="button" class="btn btn-ghost" data-azione="chiudi">✕</button></div>
    <div class="rac-m-corpo">
      <label class="rac-f-nome">Nome</label>
      <input class="form-input" id="rac-nr-nome" placeholder="Es. Resi Amazon">
      <label class="rac-f-nome" style="margin-top:12px">Parti da</label>
      <select class="toolbar-select" id="rac-nr-base">
        <option value="ticket">Gli stessi campi dei Ticket</option>
        <option value="vuota">Vuota (solo titolo)</option>
      </select>
      <div style="margin-top:16px"><button type="button" class="btn btn-primary" data-azione="crea">Crea raccolta</button></div>
    </div>`;
  m.querySelector('[data-azione="chiudi"]').addEventListener('click', chiudiOverlay);
  m.querySelector('[data-azione="crea"]').addEventListener('click', async () => {
    const nome = m.querySelector('#rac-nr-nome').value.trim(); if (!nome) return;
    const nuova = m.querySelector('#rac-nr-base').value === 'ticket' ? modelloTicket() : { id: uid(), icona: '📋', campi: [], colonne: [] };
    nuova.id = uid(); nuova.nome = nome;
    _defs.push(nuova); _correnteId = nuova.id; await salvaDefs(); chiudiOverlay();
  });
  m.querySelector('#rac-nr-nome').focus();
}


/* ═══════════════════════════════════════════════════════════
   Impostazioni › Link tracking per vettore
   Per ogni voce del campo “Vettore” si può scrivere un indirizzo con {tracking} al posto del numero.
═══════════════════════════════════════════════════════════ */
export async function apriLinkTracking() {
  await caricaDefs();
  const voci = new Map();                      // nome minuscolo → etichetta
  for (const r of _defs) for (const c of r.campi) if (c.tipo === 'selezione' && /^vettore$/i.test(c.nome.trim())) c.opzioni.forEach(o => voci.set(o.label.trim().toLowerCase(), o.label));
  for (const k of Object.keys(_trk)) if (!voci.has(k) && !['bartolini', 'poste italiane'].includes(k)) voci.set(k, k.toUpperCase());
  // Verifica: ticket aperti con un numero di tracking che non producono nessun link, e perché
  const problemi = { senzaVettore: [], vettoreSconosciuto: new Map(), ok: 0 };
  for (const e of await getElementiTutti()) {
    const r = _defs.find(d => d.id === e.raccoltaId); if (!r || e.completato) continue;
    const ct = r.campi.find(c => /^tracking$/i.test(c.nome.trim())), cv = r.campi.find(c => c.tipo === 'selezione' && /^vettore$/i.test(c.nome.trim()));
    const num = ct ? String(e.campi?.[ct.id] ?? '').trim() : ''; if (!num) continue;
    if (!cv) { problemi.senzaVettore.push(e.titolo); continue; }
    const nome = (cv.opzioni.find(o => o.id === e.campi?.[cv.id])?.label || '').trim();
    if (!nome) { problemi.senzaVettore.push(e.titolo); continue; }
    if (infoTracking(r, e)) problemi.ok++; else problemi.vettoreSconosciuto.set(nome, (problemi.vettoreSconosciuto.get(nome) || 0) + 1);
  }
  const verifica = `<div class="rac-m-info" style="padding:10px;border:1px solid var(--border);border-radius:10px">
    <strong>Verifica dei ticket aperti con un numero di tracking</strong><br>
    ✅ ${problemi.ok} con il pulsante Traccia · ⚠️ ${problemi.senzaVettore.length} senza Vettore scelto${problemi.senzaVettore.length ? ` (es. ${problemi.senzaVettore.slice(0, 3).map(t => '“' + esc(t) + '”').join(', ')})` : ''}
    ${[...problemi.vettoreSconosciuto].map(([n, q]) => `<br>⚠️ ${q} con vettore “${esc(n)}” senza link: aggiungilo qui sotto`).join('')}</div>`;
  const m = creaOverlay('rac-modale-campi');
  m.innerHTML = `
    <div class="rac-m-testa"><strong class="rac-m-titolo-fisso">🔎 Link tracking per vettore</strong>
      <button type="button" class="btn btn-ghost" data-azione="chiudi">✕</button></div>
    <div class="rac-m-corpo">
      ${verifica}
      <div class="rac-m-info">Nell'indirizzo scrivi <code>{tracking}</code> dove va il numero di spedizione. Nei ticket il numero diventa un link cliccabile e compare il pulsante “Apri tracking”. Lascia vuoto per non avere il link.</div>
      ${[...voci].map(([k, nome]) => `<div class="rac-campo-riga"><label class="rac-f-nome">${esc(nome)}</label>
        <input class="form-input" data-vk="${esc(k)}" placeholder="https://…{tracking}" value="${esc(_trk[k] || '')}">
        <select class="form-select" data-vm="${esc(k)}" title="Cosa fa il pulsante Traccia" style="margin-top:6px">
          ${[['apri', 'Apri il link'], ['copia-apri', 'Copia il numero e apri il link'], ['copia', 'Solo copia il numero']].map(([v, l]) => `<option value="${v}" ${(_modi[k] || 'apri') === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>`).join('')}
      <div class="rac-m-info"><button type="button" class="btn btn-primary" data-azione="salva-trk">Salva</button></div>
    </div>`;
  m.querySelector('[data-azione="chiudi"]').addEventListener('click', chiudiOverlay);
  m.querySelector('[data-azione="salva-trk"]').addEventListener('click', async () => {
    const nuovo = {};
    m.querySelectorAll('[data-vk]').forEach(i => { nuovo[i.dataset.vk] = i.value.trim(); });
    const modi = {}; m.querySelectorAll('[data-vm]').forEach(s => { modi[s.dataset.vm] = s.value; });
    await setImpostazione('trackingLink', nuovo); await setImpostazione('trackingModo', modi);
    _trk = nuovo; _modi = modi; chiudiOverlay();
  });
}


/* ═══════════════════════════════════════════════════════════
   SPOSTA UN TICKET IN UN'ALTRA RACCOLTA (0.036)
   I valori si portano nei campi con lo stesso nome e tipo; per selezioni ed
   etichette le opzioni si associano per nome (se manca nella raccolta di
   arrivo viene aggiunta). I campi senza corrispondenza restano salvati nel
   ticket (invisibili) e tornano se lo si riporta indietro.
═══════════════════════════════════════════════════════════ */
const norm = t => String(t || '').trim().toLowerCase();

/* Colonne della tabella (0.037): oltre ai campi ci sono “Creato” e “Ultima modifica”, che ora si possono nascondere e spostare come le altre.
   Il Titolo resta sempre prima. Finché la raccolta non è stata modificata dal menu Colonne vale l'ordine storico (campi, poi le due date). */
const SPECIALI = { __creato: 'Creato', __modif: 'Ultima modifica' };
function ordineColonne(r) {
  const ids = (r.colonne || []).filter(id => id in SPECIALI || r.campi.some(c => c.id === id));
  return r.colonneV === 2 ? ids : [...ids.filter(id => !(id in SPECIALI)), '__creato', '__modif'];
}
const materializzaColonne = r => { r.colonne = ordineColonne(r); r.colonneV = 2; };

export function convertiCampi(el, da, a) {
  const campi = { ...(el.campi || {}) };
  let nuoveOpzioni = 0, persi = [];
  for (const c of da.campi) {
    const v = el.campi?.[c.id];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    const d = a.campi.find(x => norm(x.nome) === norm(c.nome) && x.tipo === c.tipo);
    if (!d) { persi.push(c.nome); continue; }
    if (c.tipo === 'selezione' || c.tipo === 'etichette') {
      const mappa = id => {
        const o = c.opzioni.find(x => x.id === id); if (!o) return null;
        let t = d.opzioni.find(x => norm(x.label) === norm(o.label));
        if (!t) { t = { id: uid(), label: o.label, colore: o.colore }; d.opzioni.push(t); nuoveOpzioni++; }
        return t.id;
      };
      campi[d.id] = c.tipo === 'selezione' ? mappa(v) : v.map(mappa).filter(Boolean);
    } else campi[d.id] = v;
  }
  return { campi, nuoveOpzioni, persi };
}

function apriSposta(el, da) {
  const altre = _defs.filter(d => d.id !== da.id && !d.spazio === !el.spazio);
  const m = creaOverlay('rac-modale-sposta');
  m.innerHTML = `
    <div class="rac-m-testa"><strong>📂 Sposta “${esc(el.titolo)}”</strong><button type="button" class="btn btn-ghost" data-azione="chiudi">✕</button></div>
    <div class="rac-m-corpo">
      <div class="rac-m-info">Ora è in “${esc(da.nome)}”. Scegli la raccolta di destinazione:</div>
      ${altre.map((d, i) => `<label class="rac-col-riga"><input type="radio" name="sp-dest" value="${esc(d.id)}" ${i === 0 ? 'checked' : ''}> ${esc(d.icona || '🎫')} ${esc(d.nome)}</label>`).join('')}
      <div class="rac-m-info" id="sp-anteprima"></div>
    </div>
    <div class="rac-m-piede"><button type="button" class="btn btn-ghost" data-azione="chiudi">Annulla</button><button type="button" class="btn btn-primary" id="sp-ok">Sposta</button></div>`;
  const aggiorna = () => {
    const a = _defs.find(d => d.id === m.querySelector('input[name="sp-dest"]:checked')?.value); if (!a) return;
    const copia = JSON.parse(JSON.stringify(a));
    const { persi, nuoveOpzioni } = convertiCampi(el, da, copia);
    m.querySelector('#sp-anteprima').innerHTML =
      (persi.length ? `⚠️ Senza campo corrispondente in “${esc(a.nome)}” (restano nascosti nel ticket): <strong>${persi.map(esc).join(', ')}</strong>.<br>` : '✔ Tutti i campi compilati hanno una corrispondenza.<br>') +
      (nuoveOpzioni ? `${nuoveOpzioni} opzioni nuove verranno aggiunte alla raccolta di arrivo.` : '');
  };
  m.addEventListener('change', aggiorna); aggiorna();
  m.querySelectorAll('[data-azione="chiudi"]').forEach(b => b.addEventListener('click', () => apriTicket(el.id)));
  m.querySelector('#sp-ok').addEventListener('click', async () => {
    const a = _defs.find(d => d.id === m.querySelector('input[name="sp-dest"]:checked')?.value); if (!a) return;
    const { campi } = convertiCampi(el, da, a);
    await salvaDefs();                           // le eventuali opzioni nuove
    await aggiornaElemento(el.id, { raccoltaId: a.id, campi });
    log(`Ticket “${el.titolo}” spostato da ${da.nome} a ${a.nome}`, 'modifica');
    chiudiOverlay();
  });
}

/* ═══════════════════════════════════════════════════════════
   STATO IN BLOCCO (0.036, una tantum)
   I ticket completati (casella spuntata in tabella) → Stato = Completato; tutti gli altri → In lavorazione.
   Si tocca solo il campo Stato: la data di modifica resta lo stesso giorno.
═══════════════════════════════════════════════════════════ */
async function pianoStatoBlocco() {
  await caricaDefs();
  const tutti = await getElementiTutti();
  const piano = [];
  for (const r of _defs) {
    const stato = r.campi.find(c => /^stato$/i.test(c.nome.trim()) && c.tipo === 'selezione');
    if (!stato) { piano.push({ r, nessunoStato: true, righe: [] }); continue; }
    // la fonte è il flag “Completato” del ticket (la casella in prima colonna), non il vecchio campo OK? di Anytype
    const righe = tutti.filter(e => e.raccoltaId === r.id).map(e => ({ e, chiuso: !!e.completato, attuale: e.campi?.[stato.id] }));
    piano.push({ r, stato, righe });
  }
  return piano;
}
const trovaOpz = (campo, re) => campo.opzioni.find(o => re.test(norm(o.label)));

export async function anteprimaStatoBlocco() {
  const piano = await pianoStatoBlocco();
  let completati = 0, lavorazione = 0, daCambiare = 0; const note = [], esC = [], esL = [];
  for (const p of piano) {
    if (p.nessunoStato) { note.push(`“${p.r.nome}”: nessun campo Stato, saltata`); continue; }
    const optC = trovaOpz(p.stato, /^completat[oa]$/), optL = trovaOpz(p.stato, /^in lavorazione$/);
    for (const x of p.righe) {
      x.chiuso ? completati++ : lavorazione++;
      if ((x.chiuso ? esC : esL).length < 3) (x.chiuso ? esC : esL).push(x.e.titolo);
      const voluto = x.chiuso ? optC?.id : optL?.id;
      if (!voluto || x.attuale !== voluto) daCambiare++;
    }
  }
  return { completati, lavorazione, daCambiare, note, esC, esL };
}

export async function applicaStatoBlocco() {
  const piano = await pianoStatoBlocco();
  let n = 0; const ids = [];
  for (const p of piano) {
    if (p.nessunoStato) continue;
    let optC = trovaOpz(p.stato, /^completat[oa]$/), optL = trovaOpz(p.stato, /^in lavorazione$/);
    if (!optC) { optC = { id: uid(), label: 'Completato', colore: 4 }; p.stato.opzioni.push(optC); }
    if (!optL) { optL = { id: uid(), label: 'In lavorazione', colore: 2 }; p.stato.opzioni.push(optL); }
    for (const x of p.righe) {
      const voluto = x.chiuso ? optC.id : optL.id;
      if (x.attuale === voluto) continue;
      // la data di modifica avanza di 1 millisecondo: resta lo stesso giorno (la colonna “Ultima modifica” non cambia)
      // ma la sincronizzazione riconosce la voce come più recente e la porta anche sugli altri dispositivi
      const nuovaData = new Date((Date.parse(x.e.updatedAt) || Date.now()) + 1).toISOString();
      await scriviElementoGrezzo({ ...x.e, updatedAt: nuovaData, campi: { ...(x.e.campi || {}), [p.stato.id]: voluto } });
      ids.push(x.e.id); n++;
    }
  }
  await salvaDefs();
  segnalaModificati(ids);
  log(`Stato in blocco: ${n} ticket aggiornati`, 'modifica');
  return n;
}

/* ─── Configuratore «Campi e valori» (0.053) ─────────────────
   Per ogni campo a scelta (Vettore, Stato, Priorità…) mostra i valori con quanti ticket li usano e permette di
   rinominare, unire (i ticket passano all'altro valore), eliminare e aggiungere. Prima di ogni modifica fa una copia di sicurezza. */
export async function apriConfiguratoreValori(raccoltaId, campoId) {
  await caricaDefs();
  if (!_defs.length) { alert('Non hai ancora nessuna raccolta di ticket.'); return; }
  let r = _defs.find(d => d.id === raccoltaId) || _defs[0];
  let cp = r.campi.find(c => c.id === campoId && c.tipo === 'selezione') || r.campi.find(c => c.tipo === 'selezione' && /vettore|corriere/i.test(c.nome)) || r.campi.find(c => c.tipo === 'selezione');
  const m = creaOverlay('rac-modale-campi');
  const disegna = async () => {
    const ticket = (await getElementiTutti()).filter(e => e.raccoltaId === r.id);
    const campiSel = r.campi.filter(c => c.tipo === 'selezione');
    if (!cp || !campiSel.includes(cp)) cp = campiSel[0] || null;
    const uso = {}; if (cp) for (const t of ticket) { const v = t.campi?.[cp.id]; if (v) uso[v] = (uso[v] || 0) + 1; }
    const senza = cp ? ticket.filter(t => !t.campi?.[cp.id]).length : 0;
    m.innerHTML = `<div class="rac-m-testa"><strong class="rac-m-titolo-fisso">🧩 Campi e valori</strong><button type="button" class="btn btn-ghost" data-x>✕</button></div>
      <div class="rac-m-corpo">
        <div class="rac-m-info" style="margin-top:0">Pulisci i valori dei campi a scelta: correggi i nomi scritti male, unisci i doppioni e togli quelli che non servono. Prima di ogni modifica viene fatta una copia di sicurezza.</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">
          <select class="form-select" id="vl-racc" style="flex:1;min-width:140px">${_defs.map(d => `<option value="${esc(d.id)}" ${d.id === r.id ? 'selected' : ''}>${esc(d.icona || '🎫')} ${esc(d.nome)}</option>`).join('')}</select>
          <select class="form-select" id="vl-campo" style="flex:1;min-width:140px">${campiSel.map(c => `<option value="${esc(c.id)}" ${cp && c.id === cp.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('') || '<option>— nessun campo a scelta —</option>'}</select></div>
        ${cp ? `<div class="vl-lista">${cp.opzioni.map(o => `<div class="vl-riga" data-o="${esc(o.id)}">
            <input class="form-input vl-nome" value="${esc(o.label)}" aria-label="Nome del valore">
            <span class="vl-n" title="Ticket che usano questo valore">${uso[o.id] || 0}</span>
            <select class="form-select vl-unisci" title="Unisci a un altro valore"><option value="">Unisci a…</option>${cp.opzioni.filter(x => x.id !== o.id).map(x => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('')}</select>
            <button type="button" class="btn btn-ghost vl-del" title="Elimina il valore">🗑️</button></div>`).join('') || '<div class="rac-m-info">Nessun valore: aggiungine uno.</div>'}</div>
          <div style="display:flex;gap:8px;margin-top:10px"><input class="form-input" id="vl-nuovo" placeholder="Nuovo valore…" style="flex:1"><button type="button" class="btn btn-secondary" id="vl-aggiungi">＋ Aggiungi</button></div>
          ${senza ? `<div class="rac-m-info" style="margin-top:8px">${senza} ticket di questa raccolta non hanno nessun valore in “${esc(cp.nome)}”.</div>` : ''}` : ''}
      </div>
      <div class="rac-m-piede"><span class="rac-m-info" id="vl-esito"></span><span style="flex:1"></span><button type="button" class="btn btn-secondary" data-x>Chiudi</button></div>`;
    m.querySelectorAll('[data-x]').forEach(b => b.onclick = chiudiOverlay);
    m.querySelector('#vl-racc').onchange = e => { r = _defs.find(d => d.id === e.target.value); cp = null; disegna(); };
    m.querySelector('#vl-campo').onchange = e => { cp = r.campi.find(c => c.id === e.target.value); disegna(); };
    if (!cp) return;
    const esito = t => { const x = m.querySelector('#vl-esito'); if (x) x.textContent = t; };
    const copia = async () => { try { const b = await import('./backup.js'); await b.backupAutomaticoOra(); } catch (_) { /* senza cartella di backup la copia locale non è disponibile: si procede comunque con la conferma */ } };
    const ticketCon = id => ticket.filter(t => t.campi?.[cp.id] === id);
    m.querySelectorAll('.vl-riga').forEach(riga => {
      const oid = riga.dataset.o, op = cp.opzioni.find(x => x.id === oid);
      riga.querySelector('.vl-nome').addEventListener('change', async e => {
        const nome = e.target.value.trim(); if (!nome) { e.target.value = op.label; return; }
        const gemello = cp.opzioni.find(x => x.id !== oid && x.label.trim().toLowerCase() === nome.toLowerCase());
        if (gemello) { e.target.value = op.label; alert(`Esiste già «${gemello.label}»: usa «Unisci a…» per riunire i due valori.`); return; }
        op.label = nome; await salvaDefs(); esito('✅ Rinominato'); document.dispatchEvent(new CustomEvent('storico-cambiato'));
      });
      riga.querySelector('.vl-unisci').addEventListener('change', async e => {
        const dest = cp.opzioni.find(x => x.id === e.target.value); if (!dest) return;
        const t = ticketCon(oid);
        if (!confirm(`Unire «${op.label}» in «${dest.label}»?\n\n${t.length} ticket passeranno da «${op.label}» a «${dest.label}» e «${op.label}» sparirà dall'elenco.`)) { e.target.value = ''; return; }
        await copia();
        for (const x of t) await aggiornaElemento(x.id, { campi: { ...(x.campi || {}), [cp.id]: dest.id } });
        cp.opzioni = cp.opzioni.filter(x => x.id !== oid); await salvaDefs();
        document.dispatchEvent(new CustomEvent('storico-cambiato')); await disegna(); esito(`✅ Uniti: ${t.length} ticket spostati`);
      });
      riga.querySelector('.vl-del').addEventListener('click', async () => {
        const t = ticketCon(oid);
        if (!confirm(`Eliminare «${op.label}»?${t.length ? `\n\n${t.length} ticket lo usano: resteranno senza valore in “${cp.nome}”.` : ''}`)) return;
        await copia();
        for (const x of t) { const c2 = { ...(x.campi || {}) }; delete c2[cp.id]; await aggiornaElemento(x.id, { campi: c2 }); }
        cp.opzioni = cp.opzioni.filter(x => x.id !== oid); await salvaDefs();
        document.dispatchEvent(new CustomEvent('storico-cambiato')); await disegna(); esito('✅ Eliminato');
      });
    });
    m.querySelector('#vl-aggiungi').onclick = async () => {
      const inp = m.querySelector('#vl-nuovo'), nome = inp.value.trim(); if (!nome) return;
      if (cp.opzioni.some(x => x.label.trim().toLowerCase() === nome.toLowerCase())) { alert('Questo valore esiste già.'); return; }
      cp.opzioni.push({ id: 'o' + Math.random().toString(36).slice(2, 9), label: nome, colore: cp.opzioni.length % 8 }); await salvaDefs(); await disegna(); esito('✅ Aggiunto');
    };
    m.querySelector('#vl-nuovo').addEventListener('keydown', e => { if (e.key === 'Enter') m.querySelector('#vl-aggiungi').click(); });
  };
  await disegna();
}
