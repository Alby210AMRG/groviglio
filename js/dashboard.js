/* ============================================================
   Groviglio – dashboard.js
   Dashboard interattiva delle scadenze: Scaduti, Oggi,
   Prossimi 7 giorni, Più avanti, Senza data (solo task aperti).
   Un clic su un blocco filtra l'elenco; un clic su una riga apre l'elemento.
   ============================================================ */

import { getElementiTutti } from './db.js';
import { getIcona } from './icons.js';

let _callbacks = {};
let _bucket = 'scaduti';   // blocco selezionato
let _tipo   = '';          // filtro per tipo ('' = tutti)

export function initDashboard(callbacks) { _callbacks = callbacks || {}; }

/* ─── Utilità date (sempre sul calendario locale) ─────────── */
function chiaveData(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function giorniTra(a, b) {           // b - a in giorni interi, con a e b come 'YYYY-MM-DD'
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Un elemento è chiuso se completato o in uno stato finale */
function chiuso(el) {
  return !!el.completato || ['fatto', 'concluso', 'realizzata'].includes(el.stato);
}

/** Etichetta relativa: "scaduto da 3 gg", "oggi", "domani", "tra 5 gg" */
function etichetta(diff) {
  if (diff < -1) return `scaduto da ${-diff} gg`;
  if (diff === -1) return 'scaduto ieri';
  if (diff === 0) return 'oggi';
  if (diff === 1) return 'domani';
  return `tra ${diff} gg`;
}

const BUCKET = {
  scaduti:   { label: 'Scaduti',        icona: '🔥', classe: 'dash-rosso'   },
  oggi:      { label: 'Oggi',           icona: '📌', classe: 'dash-arancio' },
  settimana: { label: 'Prossimi 7 gg',  icona: '🗓️', classe: 'dash-giallo'  },
  dopo:      { label: 'Più avanti',     icona: '⏳', classe: 'dash-blu'     },
  senza:     { label: 'Senza data', icona: '❔', classe: 'dash-grigio'  },
  evOggi:    { label: 'Eventi oggi',    icona: '🎂', classe: 'dash-arancio' },
  evProssimi:{ label: 'Eventi prossimi (30 gg)', icona: '📅', classe: 'dash-blu' },
};

const TIPI = [
  { val: '',               lbl: 'Tutti' },
  { val: 'ticket',         lbl: '🎫 Ticket' },
  { val: 'task',           lbl: '✅ Task' },
  { val: 'progetto',       lbl: '📁 Progetti' },
  { val: 'macroprogetto',  lbl: '🏛️ Macro' },
  { val: 'nota',           lbl: '📝 Note' },
  { val: 'idea',           lbl: '💡 Idee' },
];

/* ─── Render ──────────────────────────────────────────────── */
let _scrollAElenco = false;
export async function renderDashboard() {
  const container = document.getElementById('dashboard-container');
  if (!container) return;

  const oggi = chiaveData(new Date());
  const elementiTutti = await getElementiTutti();
  const { elementiGerarchia } = await import('./gerarchia.js');
  const perId = new Map((await elementiGerarchia()).map(e => [e.id, e]));
  // «Macroprogetto › Progetto» di un elemento (per i ticket anche quello ereditato dalla raccolta)
  const percorso = el => { const out = []; let c = perId.get(el.id)?.parentId, n = 0; while (c && n++ < 6) { const p = perId.get(c); if (!p) break; out.unshift(p); c = p.parentId; } return out.filter(p => p.tipo === 'macroprogetto' || p.tipo === 'progetto'); };
  const tutti = elementiTutti.filter(el => !chiuso(el) && el.tipo !== 'evento');

  // Prima applico il filtro per tipo, così i contatori restano coerenti con la lista
  const base = tutti.filter(el => !_tipo || (_tipo === 'ticket' ? !!el.raccoltaId : _tipo === 'task' ? (el.tipo === 'task' && !el.raccoltaId) : el.tipo === _tipo));

  const gruppi = { scaduti: [], oggi: [], settimana: [], dopo: [], senza: [], evOggi: [], evProssimi: [] };
  // Eventi e compleanni del calendario (con le ricorrenze già calcolate), indipendenti dal filtro per tipo
  const { voci } = await import('./calendario.js');
  const fra30 = chiaveData(new Date(Date.now() + 30 * 864e5));
  for (const v of voci(oggi, fra30, elementiTutti).filter(v => v.k === 'compleanno' || v.k === 'evento')) {
    const it = { id: v.id, k: v.k, titolo: v.titolo, scadenza: v.data, _diff: giorniTra(oggi, v.data), evento: true };
    (v.data === oggi ? gruppi.evOggi : gruppi.evProssimi).push(it);
  }
  for (const el of base) {
    if (el.scadenza) {
      const diff = giorniTra(oggi, String(el.scadenza).split('T')[0]);
      el._diff = diff;
      if (diff < 0) gruppi.scaduti.push(el);
      else if (diff === 0) gruppi.oggi.push(el);
      else if (diff <= 7) gruppi.settimana.push(el);
      else gruppi.dopo.push(el);
    } else if (el.tipo === 'task' && !el.raccoltaId) {
      gruppi.senza.push(el);
    }
  }
  for (const k of ['scaduti', 'oggi', 'settimana', 'dopo']) gruppi[k].sort((a, b) => a._diff - b._diff);
  gruppi.senza.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

  /* Blocchi raggruppati in due sezioni con titolo: ogni riga della griglia è sempre piena */
  const scheda = k => {
    const b = BUCKET[k], n = gruppi[k].length;
    // Alone pulsante solo se il blocco richiede attenzione (valore > 0), come da tema Bee
    const glow = n > 0 && (k === 'scaduti' || k === 'oggi' || k === 'evOggi') ? ' attenzione' : '';
    return `
      <button class="dash-card ${b.classe}${_bucket === k ? ' attiva' : ''}${glow}" data-bucket="${k}" type="button">
        <span class="dash-label">${b.icona} ${b.label}</span>
        <span class="dash-value">${n}</span>
      </button>`;
  };
  const sezione = (titolo, chiavi) => `
    <div class="dash-sez-titolo">${titolo}</div>
    <div class="dash-grid" style="--dash-col:${chiavi.length}">${chiavi.map(scheda).join('')}</div>`;
  const schede = sezione('Scadenze', ['scaduti', 'oggi', 'settimana', 'dopo', 'senza'])
               + sezione('Eventi e compleanni', ['evOggi', 'evProssimi']);

  const chips = TIPI.map(t =>
    `<button class="dash-chip${_tipo === t.val ? ' attivo' : ''}" data-tipo="${t.val}" type="button">${t.lbl}</button>`
  ).join('');

  const righe = gruppi[_bucket].map(el => {
    const mostraData = el.scadenza && _bucket !== 'senza';
    const quando = mostraData
      ? `<span class="dash-quando ${el._diff < 0 ? 'in-ritardo' : el._diff === 0 ? 'oggi' : ''}">${etichetta(el._diff)}</span>`
      : '';
    const dataTxt = el.scadenza ? new Date(el.scadenza).toLocaleDateString('it-IT') : '';
    return `
      <button class="dash-riga" data-id="${esc(el.id)}"${el.evento ? ` data-k="${el.k}"` : ''} type="button">
        <span class="dash-riga-icona">${el.evento ? (el.k === 'compleanno' ? '🎂' : '📅') : getIcona(el)}</span>
        <span class="dash-riga-testo">
          <span class="dash-riga-titolo">${esc(el.titolo)}</span>
          ${el.evento ? '' : (p => p.length ? `<span class="dash-riga-prog">${p.map(x => (x.tipo === 'macroprogetto' ? '🏛️ ' : '📁 ') + esc(x.titolo)).join(' › ')}</span>` : '')(percorso(el))}
          <span class="dash-riga-meta">${el.evento ? (el.k === 'compleanno' ? 'compleanno' : 'evento') : el.raccoltaId ? 'ticket' : esc(el.tipo)}${el.stato ? ' · ' + esc(String(el.stato).replace('_', ' ')) : ''}${dataTxt && mostraData ? ' · ' + dataTxt : ''}</span>
        </span>
        ${quando}
      </button>`;
  }).join('');

  const vuoto = {
    scaduti:   'Nessuna scadenza superata. 🎉',
    oggi:      'Niente in scadenza oggi.',
    settimana: 'Niente nei prossimi 7 giorni.',
    dopo:      'Nessuna scadenza più avanti.',
    senza:     'Tutti i task hanno una data.',
    evOggi:    'Nessun evento o compleanno oggi.',
    evProssimi:'Nessun evento nei prossimi 30 giorni.',
  }[_bucket];

  container.innerHTML = `
    <div class="dash-wrap">
      <div class="dash-intro">Scadenze di ticket, progetti e task, più eventi e compleanni. Tocca un blocco per vedere l'elenco.</div>
      <div class="dash-sync" id="dash-sync"></div>
      ${schede}
      <div class="dash-chips">${chips}</div>
      <div class="dash-lista">
        <div class="dash-lista-titolo">${BUCKET[_bucket].icona} ${BUCKET[_bucket].label}
          <span class="dash-lista-n">${gruppi[_bucket].length}</span>
          <button type="button" class="dash-su" aria-label="Torna ai blocchi">↑ Blocchi</button></div>
        ${righe || `<div class="dash-vuoto">${vuoto}</div>`}
      </div>
      <div class="dash-dati" id="dash-dati"></div>
    </div>`;
  caricaDimensioni(container.querySelector('#dash-dati'));
  aggiornaStatoSync();

  // Su telefono l'elenco sta sotto i blocchi (fuori schermo): dopo un tocco lo porto in vista
  const portaInVista = () => { const l = container.querySelector('.dash-lista'); if (l && window.matchMedia('(max-width: 768px)').matches) { const sc = l.closest('.main-content, #main-content, .view') || null; l.scrollIntoView({ behavior: 'smooth', block: 'start' }); } };
  if (_scrollAElenco) { _scrollAElenco = false; requestAnimationFrame(() => requestAnimationFrame(portaInVista)); }
  container.querySelector('.dash-su')?.addEventListener('click', () => container.querySelector('.dash-wrap')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  container.querySelectorAll('[data-bucket]').forEach(b =>
    b.addEventListener('click', () => { _bucket = b.dataset.bucket; _scrollAElenco = true; renderDashboard(); }));
  container.querySelectorAll('[data-tipo]').forEach(b =>
    b.addEventListener('click', () => { _tipo = b.dataset.tipo; _scrollAElenco = true; renderDashboard(); }));
  container.querySelectorAll('[data-id]').forEach(b =>
    b.addEventListener('click', async () => b.dataset.k ? (await import('./calendario.js')).apriVoce(b.dataset.id, b.dataset.k) : _callbacks.onApri?.(b.dataset.id)));
}

/* Stato della sincronizzazione Firebase (0.036): visibile solo se l'utente l'ha configurata */
function fa(iso) {
  if (!iso) return 'mai';
  const d = new Date(iso), min = Math.round((Date.now() - d.getTime()) / 60000);
  const ora = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  if (min < 1) return 'adesso';
  if (min < 60) return `${min} min fa (${ora})`;
  const oggi = new Date(); const ieri = new Date(Date.now() - 86400000);
  if (d.toDateString() === oggi.toDateString()) return `oggi alle ${ora}`;
  if (d.toDateString() === ieri.toDateString()) return `ieri alle ${ora}`;
  return `${d.toLocaleDateString('it-IT')} alle ${ora}`;
}
export async function aggiornaStatoSync() {
  const box = document.getElementById('dash-sync'); if (!box) return;
  try {
    const s = (await import('./sync.js')).statoSync();
    if (!s.configurato) { box.hidden = true; return; }
    box.hidden = false;
    let cls = 'ok', testo;
    if (!s.collegato) { cls = 'avviso'; testo = '⚠️ Firebase non collegato: accedi da Impostazioni › Sincronizzazione.'; }
    else if (s.inCorso) { cls = 'corso'; testo = '🔄 Sincronizzazione in corso…'; }
    else if (s.errore) { cls = 'errore'; testo = `❌ Ultima sincronizzazione non riuscita: ${esc(String(s.errore).slice(0, 140))}`; }
    else if (s.inAttesa > 0) { cls = 'avviso'; testo = `⏳ ${s.inAttesa} modifiche in attesa di invio · ultima sincronizzazione ${fa(s.ultimaSync)}`; }
    else testo = `✅ Sincronizzazione ok · ultima ${fa(s.ultimaSync)}`;
    box.className = `dash-sync ${cls}`;
    box.innerHTML = `<span>☁️ ${s.collegato ? esc(s.email || '') : ''}</span><span class="dash-sync-testo">${testo}</span>`;
    box.title = '';
    if (s.inAttesa > 0) (await import('./sync.js')).elencoInAttesa().then(l => { box.title = 'In attesa di invio:\n' + l.slice(0, 10).join('\n'); }).catch(() => {});
  } catch (_) { box.hidden = true; }
}
document.addEventListener('sync-stato', () => { if (document.getElementById('dash-sync')) aggiornaStatoSync(); });
setInterval(() => { if (document.getElementById('dash-sync') && document.getElementById('view-dashboard')?.classList.contains('active')) aggiornaStatoSync(); }, 30000);

/* Riquadro "Dati": peso del Live, dello Storico e (in futuro) di Firebase */
const LIMITE_FIREBASE = 1024 * 1024 * 1024;   // 1 GiB del piano gratuito Spark (valore indicativo)
async function caricaDimensioni(box) {
  if (!box) return;
  try {
    const [{ calcolaDimensioni, formatta }, { datiStorico, candidati, giorniStorico }] = await Promise.all([import('./dbsize.js'), import('./storico.js')]);
    const [d, s, giorni] = await Promise.all([calcolaDimensioni(), datiStorico(), giorniStorico()]);
    const da = (await candidati(giorni));
    const perc = Math.min(100, (Math.max(d.totale, 0) / LIMITE_FIREBASE) * 100);
    const avviso = perc >= 70
      ? `<div class="dash-dati-avviso">⚠️ Il Live usa il ${perc.toFixed(0)}% dello spazio gratuito di Firebase: conviene archiviare.</div>`
      : da.length ? `<div class="dash-dati-hint">🗄️ ${da.length} ticket chiusi da oltre ${giorni} giorni possono andare nello Storico (Impostazioni › Backup e dati).</div>` : '';
    const fb = (await import('./sync.js')).statoSync();
    const percFb = Math.min(100, (fb.byte / LIMITE_FIREBASE) * 100);
    box.innerHTML = `<div class="dash-lista-titolo">💾 Dati</div>
      <div class="dash-dati-griglia">
        <div><span class="dash-label">Live (locale)</span><span class="dash-dati-val">${formatta(d.totale)}</span><span class="dash-sub">${d.ticket.n} ticket · ${d.altri.n} appunti</span></div>
        <div><span class="dash-label">Storico (locale)</span><span class="dash-dati-val">${formatta(s.byte)}</span><span class="dash-sub">${s.n} ticket archiviati</span></div>
        <div><span class="dash-label">Live su Firebase</span><span class="dash-dati-val">${fb.collegato ? formatta(fb.byte) : '—'}</span><span class="dash-sub">${fb.collegato ? fb.voci + ' voci sincronizzate' : 'non ancora collegato'}</span></div>
      </div>
      <div class="dash-dati-barra" title="Live rispetto al limite gratuito di Firebase (1 GiB)"><span style="width:${Math.max(1, perc)}%"></span></div>
      ${avviso}`;
  } catch (e) { box.textContent = ''; }
}
