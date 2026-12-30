/* ============================================================
   Groviglio – ui.js
   Gestione completa UI: viste, modal, filtri, tema
   ============================================================ */

import {
  getElementi, getElemento, creaElemento, aggiornaElemento, eliminaElemento,
  cercaElementi, contaElementi, buildAlbero,
  getImpostazione, setImpostazione, resetDB, getElementiTutti
} from './db.js';
import { initGrafo, aggiornaGrafo, evidenziaNodo } from './graph.js';
import { initChat, populaListaContesto, setProvider, testaConnessioni, formattaInMarkdown, getProviderStatus, setUsaAppunti, setUsaInternet, getToggleState, setContenutoContenutoAuto } from './ai.js';
import { PROVIDERS, ELENCO_PROVIDER, providerValido, getChiave, getModello, setModello, getUrlLocale, getModelliSalvati, aggiornaModelli } from './providers.js';
import { esportaJSON, importaJSON } from './export.js';
import { backupManuale, setFrequenzaBackup } from './backup.js';
import { VERSIONE_LOCALE } from './updater.js';
import { log, logModifica, getLog, getUltimeModifiche, cancellaLog, logComeTesto, renderLogHTML, renderUltimeModHTML } from './logger.js';
import { initTreeView, renderAlbero } from './tree.js';
import { initTableView, renderTabella } from './tableview.js';
import { initDashboard, renderDashboard } from './dashboard.js';
import { initRaccolte, renderRaccolte, apriTicket } from './raccolte.js';
import './apri.js';          // bottoni che aprono gli elementi citati da Tic
import { spazioAttivo, isAdmin, puoEliminare } from './sync.js';
import { impostaSpazio } from './db.js';
import { apritori, montaCollegamenti, iconaDi, tipoDi } from './collegamenti.js';
import { elementiGerarchia, filtraMostra, leggiMostra, impostaMostra, disegnaSpunte, apriRaccolteProgetti } from './gerarchia.js';
import { registraApertura } from './sync.js';
import { montaCronologia } from './cronologia.js';
import { comprimiImmagine, risparmio } from './immagini.js';
import { htmlAssistente, collegaAssistente, contestoElemento } from './assistente.js';
import { apriImportAnytype } from './anytype.js';
import { getIcona, renderIconPicker, TIPO_ICONA_DEFAULT } from './icons.js';

/* ─── Stato globale UI ────────────────────────────────────── */
const stato = {
  vistaAttiva: 'elenco',
  filtri: { tipo: '', priorita: '', tag: '', query: '' },
  ordinamento: 'updatedAt_desc',
  elementi: [],
  elementoAperto: null,
};

/* ═══════════════════════════════════════════════════════════
   INIT
═══════════════════════════════════════════════════════════ */
export async function initUI() {
  await applicaTema();
  import('./preferiti.js').then(p => p.initPreferiti());
  import('./novita.js').then(n => n.aggiornaPallino());
  import('./tic.js').then(t => t.initTic());
  import('./calendario.js').then(c => c.avviaBadgeOggi());
  import('./db.js').then(m => m.pulisciBozze());       // bozze di ticket rimaste da una chiusura improvvisa
  (await import('./logo.js')).applicaLogo();
  await applicaFontSize();
  const badgeVersione = document.getElementById('header-version');
  if (badgeVersione) badgeVersione.textContent = `v${VERSIONE_LOCALE}`;
  setupNavigation();
  setupSidebar();
  setupToast();

  // Init tree e table view
  initTreeView({
    apriElemento: id => apriQualsiasiElemento(id),
    apriModalModifica,
    eliminaElemento: async (id) => {
      const el = stato.elementi.find(e => e.id === id);
      if (el && !puoEliminare(el)) { mostraToast('Solo l\'amministratore può eliminare gli elementi condivisi', 'error'); return; }
      if (el) { logModifica(el, 'elimina'); await eliminaElemento(id); }
      stato.elementi = await getElementi();
      await aggiornaBadgeSidebar();
    },
  });
  // I ticket delle Raccolte si aprono nella loro scheda, gli altri elementi nel dettaglio classico
  initDashboard({ onApri: async (id) => {
    const el = await getElemento(id);
    if (el?.raccoltaId) apriTicket(id); else apriDettaglio(id);
  } });
  initRaccolte({ onChiudi: () => renderDashboard() });
  initTableView({
    apriElemento: id => apriQualsiasiElemento(id),
    apriModalModifica,
    eliminaElemento: async (id) => {
      const el = stato.elementi.find(e => e.id === id);
      if (el && !puoEliminare(el)) { mostraToast('Solo l\'amministratore può eliminare gli elementi condivisi', 'error'); return; }
      if (el) { logModifica(el, 'elimina'); await eliminaElemento(id); }
      stato.elementi = await getElementi();
      await aggiornaBadgeSidebar();
    },
  });
  stato.elementi = await getElementi();
  await aggiornaBadgeSidebar();
  log(`${stato.elementi.length} elementi caricati`, 'sistema');

  // Vista iniziale
  const urlParams = new URLSearchParams(window.location.search);
  const viewParam = urlParams.get('view');
  await navigaA(viewParam || 'dashboard');

  // Gestisci azioni da URL (shortcut)
  const action = urlParams.get('action');
  const type   = urlParams.get('type');
  if (action === 'new') apriModalNuovo(type || 'nota');

  // Ascolto eventi personalizzati dal grafo
  document.addEventListener('apriElemento', (e) => apriDettaglio(e.detail));
  document.addEventListener('focusNodo', (e) => {
    const { evidenziaNodo: ev } = require('./graph.js');
    ev(e.detail);
  });

  // Nascondi splash
  setTimeout(() => {
    document.getElementById('splash')?.classList.add('hide');
  }, 800);
}

/* ═══════════════════════════════════════════════════════════
   NAVIGAZIONE
═══════════════════════════════════════════════════════════ */
function setupNavigation() {
  // Sidebar nav items
  document.querySelectorAll('[data-view]').forEach(el => {
    el.addEventListener('click', async () => {
      // le voci del gruppo “Task” aprono la stessa vista con il filtro scelto (tutti / i miei / in scadenza)
      if (el.dataset.taskFiltro) (await import('./task.js')).impostaFiltroTask(el.dataset.taskFiltro);
      navigaA(el.dataset.view);
    });
  });

  // Bottom nav
  document.querySelectorAll('[data-bnav]').forEach(el => {
    el.addEventListener('click', () => {
      const target = el.dataset.bnav;
      if (target === 'crea') { apriBottomSheetCrea(); return; }
      navigaA(target);
    });
  });
}

export async function navigaA(vista) {
  stato.vistaAttiva = vista;

  // Aggiorna nav attivi
  document.querySelectorAll('[data-view]').forEach(el => {
    // I pulsanti "Filtra per tipo" sono attivi solo se il loro filtro è quello in uso
    const attivo = el.dataset.view === vista &&
      (!el.dataset.filterTipo || el.dataset.filterTipo === stato.filtri?.tipo);
    el.classList.toggle('active', attivo);
  });
  document.querySelectorAll('[data-bnav]').forEach(el => {
    el.classList.toggle('active', el.dataset.bnav === vista);
  });

  // Aggiorna topbar
  const titles = {
    dashboard:    'Dashboard scadenze',
    calendario:   'Calendario',
    preferiti:    'Preferiti',
    recenti:      'Recenti',
    task:         'Task',
    cestino:      'Cestino',
    novita:       'Novità',
    procedure:    'Procedure',
    registro:     'Registro e diagnostica',
    raccolte:     'Raccolte ticket',
    statistiche:  'Statistiche ticket',
    elenco:       'Elenco appunti e progetti',
    grafo:        'Mappa collegamenti',
    cervello:     'Cervello',
    albero:       'Struttura ad albero',
    tabella:      'Tabella elementi',
    chat:         'Tic · assistente AI',
    impostazioni: 'Impostazioni',
  };
  const topbarTitle = document.querySelector('.topbar-title');
  if (topbarTitle) topbarTitle.textContent = titles[vista] || vista;

  // Mostra vista
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const viewEl = document.getElementById(`view-${vista}`);
  if (viewEl) viewEl.classList.add('active');

  // Le viste che usano i dati in memoria li rileggono dal database: note create altrove (sync, task, calendario) compaiono subito
  if (['elenco', 'grafo', 'albero', 'tabella'].includes(vista)) { try { stato.elementi = await getElementi(); aggiornaBadgeSidebar(); } catch (_) { /* uso quelli in memoria */ } }

  // Carica contenuto vista
  switch (vista) {
    case 'dashboard':    await renderDashboard(); break;
    case 'cestino':      await (await import('./cestino.js')).renderCestino(); break;
    case 'procedure':    await (await import('./procedure.js')).renderProcedure(); break;
    case 'novita':       await (await import('./novita.js')).renderNovita(); break;
    case 'registro':     await (await import('./registro.js')).renderRegistro(); break;
    case 'calendario':   await (await import('./calendario.js')).renderCalendario(); break;
    case 'task':         await (await import('./task.js')).renderTask(); break;
    case 'preferiti':    await (await import('./preferiti.js')).renderPreferiti(); break;
    case 'recenti':      await (await import('./preferiti.js')).renderRecenti(); break;
    case 'raccolte':     await renderRaccolte(); break;
    case 'statistiche':  await (await import('./statistiche.js')).renderStatistiche(); break;
    case 'elenco':       await renderElenco(); break;
    case 'grafo':        await renderGrafo(); break;
    case 'cervello':     await (await import('./cervello.js')).renderCervello(); break;
    case 'chat':         await renderChat(); break;
    case 'albero':       await renderAlbero(); break;
    case 'tabella':      await renderTabella(); break;
    case 'impostazioni': await renderImpostazioni(); break;
  }

  // Chiudi sidebar mobile
  chiudiSidebarMobile();
}

/* ═══════════════════════════════════════════════════════════
   VISTA ELENCO
═══════════════════════════════════════════════════════════ */
async function renderElenco() {
  const container = document.getElementById('cards-container');
  if (!container) return;
  // Dati sempre freschi: dopo molte ore l'elenco in memoria può essere vecchio o incompleto
  try { stato.elementi = await getElementi(); } catch (err) { log('Elenco: lettura dati non riuscita: ' + err.message, 'errore'); }
  let elementi = [];
  try { elementi = await getElementiFiltrati(); }
  catch (err) {
    log('Elenco: errore nei filtri: ' + err.message, 'errore');
    stato.filtri.query = ''; stato.filtri.tipo = ''; stato.filtri.priorita = '';
    try { elementi = await getElementiFiltrati(); } catch { elementi = []; }
  }

  if (!elementi.length) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🗂️</div>
        <div class="empty-state-title">Nessun elemento trovato</div>
        <button class="btn btn-secondary" onclick="window.UI.navigaA('elenco')">↻ Ricarica</button>
        <div class="empty-state-sub">
          ${stato.filtri.query || stato.filtri.tipo ?
            'Prova a modificare i filtri di ricerca.' :
            'Crea la tua prima nota, idea, progetto o task!'}
        </div>
        ${!stato.filtri.query && !stato.filtri.tipo ?
          `<button class="btn btn-primary" onclick="window.UI.apriModalNuovo('nota')">
             + Crea primo elemento
           </button>` : ''}
      </div>`;
    return;
  }

  // Raggruppo per tipo, ogni gruppo si può chiudere (scelta ricordata)
  let chiusi = {};
  try { chiusi = JSON.parse(localStorage.getItem('groviglio_elenco_chiusi') || '{}'); } catch {}
  const GRUPPI = [['macroprogetto', '🏛️', 'Macroprogetti'], ['progetto', '📁', 'Progetti'], ['idea', '💡', 'Idee'], ['nota', '📝', 'Note'], ['task', '✅', 'Task']];
  container.innerHTML = GRUPPI.map(([tipo, ico, nome]) => {
    const lista = elementi.filter(e => e.tipo === tipo);
    if (!lista.length) return '';
    const chiuso = !!chiusi[tipo];
    return `<section class="elenco-gruppo" data-gruppo="${tipo}">
      <button type="button" class="elenco-gruppo-testa" aria-expanded="${!chiuso}">
        <span class="elenco-freccia">${chiuso ? '▸' : '▾'}</span><span>${ico} ${nome}</span><span class="elenco-conta">${lista.length}</span>
      </button>
      <div class="card-grid"${chiuso ? ' hidden' : ''}>${lista.map(el => { try { return cardHTML(el); } catch (err) { log('Elenco: elemento saltato (' + (el.titolo || el.id) + '): ' + err.message, 'errore'); return ''; } }).join('')}</div>
    </section>`;
  }).join('');
  container.querySelectorAll('.elenco-gruppo-testa').forEach(b => b.addEventListener('click', () => {
    const sez = b.closest('.elenco-gruppo'), griglia = sez.querySelector('.card-grid');
    const chiudi = !griglia.hidden; griglia.hidden = chiudi;
    b.querySelector('.elenco-freccia').textContent = chiudi ? '▸' : '▾'; b.setAttribute('aria-expanded', String(!chiudi));
    chiusi[sez.dataset.gruppo] = chiudi;
    try { localStorage.setItem('groviglio_elenco_chiusi', JSON.stringify(chiusi)); } catch {}
  }));

  // Event delegation click card
  container.querySelectorAll('.card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.card-checkbox')) return;
      apriDettaglio(card.dataset.id);
    });
  });

  // Checkbox task
  container.querySelectorAll('.card-checkbox').forEach(cb => {
    cb.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = cb.closest('.card').dataset.id;
      const el = stato.elementi.find(e => e.id === id);
      if (!el) return;
      const aggiornato = await aggiornaElemento(id, { completato: !el.completato });
      stato.elementi = stato.elementi.map(e => e.id === id ? aggiornato : e);
      cb.classList.toggle('done', aggiornato.completato);
      cb.textContent = aggiornato.completato ? '✓' : '';
    });
  });
}

function cardHTML(el) {
  const dataRel = dataRelativa(el.updatedAt);
  const nCollegamenti = el.collegamenti?.length || 0;
  const icona = getIcona(el);
  const padre = el.parentId ? stato.elementi.find(e => e.id === el.parentId) : null;

  let statoHTML = '';
  if (el.tipo === 'progetto' || el.tipo === 'idea') {
    const cls = `stato-${el.stato}`;
    const lbl = {
      attivo:'Attivo', pausato:'Pausato', concluso:'Concluso',
      bozza:'Bozza', sviluppo:'In sviluppo', realizzata:'Realizzata'
    }[el.stato] || el.stato;
    statoHTML = `<span class="stato-badge ${cls}">${lbl}</span>`;
  }

  const checkboxHTML = el.tipo === 'task' ? `
    <div class="card-checkbox ${el.completato ? 'done' : ''}">
      ${el.completato ? '✓' : ''}
    </div>` : '';

  const tagsHTML = (el.tag || []).slice(0, 3)
    .map(t => `<span class="tag">#${t}</span>`)
    .join('');

  const breadcrumbHTML = padre ? `
    <div style="font-size:.62rem;color:var(--text-muted);margin-bottom:2px;
      display:flex;align-items:center;gap:4px">
      <span>${getIcona(padre)}</span>
      <span>${escapeHTML(padre.titolo)}</span>
      <span>›</span>
    </div>` : '';

  return `
    <div class="card" data-id="${el.id}" data-type="${el.tipo}">
      ${breadcrumbHTML}
      <div class="card-header">
        ${checkboxHTML}
        <div class="card-type-icon">${icona}</div>
        <div class="card-title ${el.completato ? 'done-text' : ''}">${escapeHTML(el.titolo)}</div>
        <div class="card-priority priority-${el.priorita}"></div>
      </div>
      ${el.descrizione ? `
        <div class="card-desc">${escapeHTML(
          el.descrizione.replace(/[#*`_~\[\]]/g, '').substring(0, 200)
        )}</div>` : ''}
      <div class="card-footer">
        ${tagsHTML}
        ${statoHTML}
        <div class="card-meta">
          ${nCollegamenti > 0 ? `<span class="card-links-count">🔗 ${nCollegamenti}</span>` : ''}
          <span>${dataRel}</span>
        </div>
      </div>
    </div>`;
}

async function getElementiFiltrati() {
  let elementi = [...stato.elementi];

  // Ricerca testuale
  if (stato.filtri.query) {
    const q = stato.filtri.query.toLowerCase();
    elementi = elementi.filter(e =>
      String(e.titolo || '').toLowerCase().includes(q) ||
      String(e.descrizione || '').toLowerCase().includes(q) ||
      (e.tag || []).some(t => String(t).toLowerCase().includes(q))
    );
  }

  // Tipo
  if (stato.filtri.tipo) {
    elementi = elementi.filter(e => e.tipo === stato.filtri.tipo);
  }

  // Priorità
  if (stato.filtri.priorita) {
    elementi = elementi.filter(e => e.priorita === stato.filtri.priorita);
  }

  // Ordinamento
  const [campo, dir] = stato.ordinamento.split('_');
  elementi.sort((a, b) => {
    let va = a[campo], vb = b[campo];
    if (typeof va === 'string') va = va.toLowerCase();
    if (typeof vb === 'string') vb = vb.toLowerCase();
    const cmp = va < vb ? -1 : va > vb ? 1 : 0;
    return dir === 'desc' ? -cmp : cmp;
  });

  return elementi;
}

/* ═══════════════════════════════════════════════════════════
   TOOLBAR FILTRI
═══════════════════════════════════════════════════════════ */
export function setupFiltri() {
  // Ricerca globale: menu a tendina su TUTTI gli elementi (ticket inclusi)
  const searchGlobal = document.getElementById('search-global');
  if (searchGlobal) {
    let searchTimeout;
    let box = document.getElementById('search-results');
    if (!box) {
      box = document.createElement('div');
      box.id = 'search-results'; box.className = 'search-results'; box.hidden = true;
      document.body.appendChild(box);
    }
    const chiudi = () => { box.hidden = true; };
    const cerca = async () => {
      const q = searchGlobal.value.trim().toLowerCase();
      stato.filtri.query = searchGlobal.value;
      if (stato.vistaAttiva === 'elenco') renderElenco();
      if (q.length < 2) { chiudi(); return; }
      const tutti = await getElementiTutti();
      // etichette delle opzioni (i campi a selezione salvano l'id dell'opzione, non il testo): cerco anche “Completato”, “Reso”…
      const etichette = new Map();
      for (const r of ((await getImpostazione('raccolte', [])) || [])) for (const c of (r.campi || [])) for (const o of (c.opzioni || [])) etichette.set(o.id, o.label);
      for (const c of ((await getImpostazione('taskCampi', [])) || [])) for (const o of (c.opzioni || [])) etichette.set(o.id, o.label);
      const testoCampo = v => (Array.isArray(v) ? v : [v]).map(x => etichette.get(x) ?? String(x ?? '')).join(' ');
      const trovati = tutti.map(e => {
        const titolo = (e.titolo || '').toLowerCase();
        const resto = [e.descrizione, (e.tag || e.tags || []).join(' '),
          Object.values(e.campi || {}).map(testoCampo).join(' '),
          (e.diario || []).map(d => d.testo).join(' '),
          (e.commenti || []).map(c => c.testo).join(' '),                 // task: commenti
          (e.checklist || []).map(c => c.testo || c.titolo || c.nome || '').join(' '),   // task: attività
          e.assegnato || ''].join(' ').toLowerCase();
        const punti = titolo.startsWith(q) ? 3 : titolo.includes(q) ? 2 : resto.includes(q) ? 1 : 0;
        return { e, punti };
      }).filter(x => x.punti).sort((a, b) => b.punti - a.punti).slice(0, 30);
      const r = searchGlobal.getBoundingClientRect();
      box.style.top = (r.bottom + 6) + 'px';
      box.style.left = Math.max(8, Math.min(r.left, window.innerWidth - box.offsetWidth - 8)) + 'px';
      box.innerHTML = trovati.length ? trovati.map(({ e }) =>
        `<button class="search-res" data-id="${e.id}"><b>${escapeHtmlRic(e.titolo || '(senza titolo)')}</b><small>${e.tipo === 'evento' ? '📅 Evento' : e.tipo === 'task' && !e.raccoltaId ? '✅ Task' : e.raccoltaId ? '🎫 Ticket' : escapeHtmlRic(tipoDi(e) || '')}${e.completato ? ' · chiuso' : ''}</small></button>`
      ).join('') : '<div class="search-empty">Nessun risultato</div>';
      box.hidden = false;
      box._map = new Map(trovati.map(({ e }) => [e.id, e]));
    };
    searchGlobal.addEventListener('input', () => { clearTimeout(searchTimeout); searchTimeout = setTimeout(cerca, 200); });
    searchGlobal.addEventListener('keydown', ev => { if (ev.key === 'Escape') { chiudi(); } });
    box.addEventListener('click', ev => {
      const b = ev.target.closest('.search-res'); if (!b) return;
      const e = box._map?.get(b.dataset.id); chiudi();
      if (!e) return;
      // ogni tipo si apre nella sua maschera: ticket, task, evento del calendario, oppure il dettaglio di appunti/idee/progetti
      if (e.raccoltaId) apriTicket(e.id);
      else if (e.tipo === 'task') import('./task.js').then(m => m.apriTask(e.id));
      else if (e.tipo === 'evento') import('./calendario.js').then(m => m.apriVoce(e.id, 'evento'));
      else apriDettaglio(e.id);
      chiudiSidebarMobile();
    });
    document.addEventListener('click', ev => { if (!box.contains(ev.target) && ev.target !== searchGlobal) chiudi(); });
  }

  // Chip tipo
  document.querySelectorAll('.chip[data-filter-tipo]').forEach(chip => {
    chip.addEventListener('click', () => {
      const tipo = chip.dataset.filterTipo;
      stato.filtri.tipo = stato.filtri.tipo === tipo ? '' : tipo;
      document.querySelectorAll('.chip[data-filter-tipo]').forEach(c =>
        c.classList.toggle('active', c.dataset.filterTipo === stato.filtri.tipo)
      );
      if (stato.vistaAttiva === 'elenco') renderElenco();
    });
  });

  // Ordinamento
  const selectOrd = document.getElementById('select-ordinamento');
  if (selectOrd) {
    selectOrd.addEventListener('change', (e) => {
      stato.ordinamento = e.target.value;
      if (stato.vistaAttiva === 'elenco') renderElenco();
    });
  }
}

/* ═══════════════════════════════════════════════════════════
   VISTA GRAFO
═══════════════════════════════════════════════════════════ */
async function renderGrafo() {
  stato.elementi = await getElementi();
  const vg = document.getElementById('view-grafo');
  if (vg && !document.getElementById('grafo-mostra')) { const b = document.createElement('div'); b.id = 'grafo-mostra'; vg.prepend(b); }
  disegnaSpunte(document.getElementById('grafo-mostra'), renderGrafo);
  initGrafo(await elementiPerMappa(), apriQualsiasiElemento);
}
/* Nella mappa i ticket compaiono solo se sono collegati a qualcosa (altrimenti sarebbero centinaia di puntini isolati) */
async function elementiPerMappa() {
  const tutti = filtraMostra(await elementiGerarchia(), await leggiMostra());
  const collegati = new Set();
  for (const e of tutti) { if (e.tipo === 'ticket' && e.parentId) collegati.add(e.id); for (const c of (e.collegamenti || [])) { collegati.add(e.id); collegati.add(c); } }
  const ids = new Set(tutti.map(e => e.id));
  // i ticket compaiono se hanno un progetto o dei collegamenti (altrimenti sarebbero centinaia di puntini isolati); la gerarchia dei ticket è già in parentId
  return tutti.filter(e => e.tipo !== 'ticket' || collegati.has(e.id)).map(e => ({ ...e, collegamenti: (e.collegamenti || []).filter(c => ids.has(c)) }));
}
const apriQualsiasiElemento = id => { const e = stato.elementi.find(x => x.id === id); if (e) apriDettaglio(id); else apritori.ticket?.(id); };
apritori.elemento = id => apriDettaglio(id);

/* ═══════════════════════════════════════════════════════════
   VISTA CHAT
═══════════════════════════════════════════════════════════ */
async function renderChat() {
  await initChat();
  // Carica automaticamente TUTTE le note come contesto
  setContenutoContenutoAuto(stato.elementi);
  await populaListaContesto(stato.elementi);
  // Setup toggle buttons
  setupChatToggles();
}

/* ═══════════════════════════════════════════════════════════
   MODAL DETTAGLIO
═══════════════════════════════════════════════════════════ */
export async function apriDettaglio(id) {
  let el = stato.elementi.find(e => e.id === id);
  if (!el) {   // elemento creato o arrivato dopo l'avvio (sincronizzazione, bottone di Tic): ricarico l'elenco prima di arrendermi
    try { stato.elementi = await getElementi(); el = stato.elementi.find(e => e.id === id); } catch (_) { /* resta non trovato */ }
  }
  if (!el) return;

  stato.elementoAperto = el;

  const overlay = document.getElementById('modal-dettaglio');
  const body    = document.getElementById('modal-dettaglio-body');
  if (!overlay || !body) return;

  body.innerHTML = renderDettaglio(el);
  // Assistente AI limitato a questo elemento (e a ciò che sta sotto, per progetti e macroprogetti)
  body.insertAdjacentHTML('beforeend', htmlAssistente(el));
  collegaAssistente(body, () => contestoElemento(el, stato.elementi), async testo => {
    const nuovo = (el.descrizione ? el.descrizione + '\n\n' : '') + '**Risposta AI:**\n\n' + testo;
    await aggiornaElemento(el.id, { descrizione: nuovo });
    const agg = await getElemento(el.id); Object.assign(el, agg);
    stato.elementi = stato.elementi.map(e => e.id === el.id ? { ...e, ...agg } : e);
    if (stato.vistaAttiva === 'elenco') renderElenco();
  });
  overlay.classList.add('open');

  // Setup azioni dettaglio
  document.getElementById('btn-modifica-el')?.addEventListener('click', () => {
    overlay.classList.remove('open');
    apriModalModifica(el);
  });

  document.getElementById('btn-condividi-el')?.addEventListener('click', async ev => {
    const sp = spazioAttivo(); if (!sp) return;
    if (!el.spazio) {
      const { getDiscendenti, impostaSpazioAlbero } = await import('./db.js');
      const sotto = (await getDiscendenti(el.id)).filter(f => f.spazio !== sp.id).length;
      if (!confirm(`Condividere "${el.titolo}" con lo spazio “${sp.nome}”?` + (sotto ? `\n\nInsieme a ${sotto} sottoelement${sotto === 1 ? 'o' : 'i'} (progetti, task, note collegati sotto di lui).` : '') + '\nTutti i membri potranno vederli e modificarli.')) return;
      await impostaSpazioAlbero(el.id, sp.id); el.spazio = sp.id;
    } else {
      if (!isAdmin()) { alert('Solo l\'amministratore può rendere privato un elemento condiviso.'); return; }
      const { getDiscendenti, impostaSpazioAlbero } = await import('./db.js');
      const sotto = (await getDiscendenti(el.id)).filter(f => f.spazio && f.spazio === el.spazio).length;
      if (!confirm('Rendere di nuovo privato questo elemento' + (sotto ? ` e i suoi ${sotto} sottoelement${sotto === 1 ? 'o' : 'i'} condivisi` : '') + '?')) return;
      await impostaSpazioAlbero(el.id, null); delete el.spazio;
    }
    ev.currentTarget.textContent = el.spazio ? '🤝 Condiviso' : '🔒 Privato';
  });
  document.getElementById('btn-elimina-el')?.addEventListener('click', async () => {
    if (confirm(`Eliminare "${el.titolo}"? Questa azione non è reversibile.`)) {
      logModifica(el, 'elimina');
      await eliminaElemento(el.id);
      stato.elementi = stato.elementi.filter(e => e.id !== el.id);
      overlay.classList.remove('open');
      await aggiornaBadgeSidebar();
      if (stato.vistaAttiva === 'grafo') aggiornaGrafo(await elementiPerMappa());
      else renderElenco();
      mostraToast(`🗑️ "${el.titolo}" eliminato`, 'info');
    }
  });

  // Lightbox immagini
  body.querySelectorAll('.detail-image').forEach(imgEl => {
    imgEl.addEventListener('click', () => {
      const src = imgEl.querySelector('img')?.src;
      if (src) apriLightbox(src);
    });
  });

  montaCollegamenti(body.querySelector('#det-col'), el.id);
  montaCronologia(body.querySelector('#det-cron'), el.id);
  registraApertura(el);   // collegamenti con ticket, task, appunti…
  import('./preferiti.js').then(p => p.registraRecente(el));

  // Nodi collegati → apri
  body.querySelectorAll('.connected-node-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      overlay.classList.remove('open');
      apriDettaglio(chip.dataset.id);
    });
  });
}

function renderDettaglio(el) {
  const mdContent = window.marked
    ? window.marked.parse(el.descrizione || '')
    : escapeHTML(el.descrizione || '');

  const immaginiHTML = el.immagini?.length ? `
    <div class="detail-section-title">📎 Immagini</div>
    <div class="detail-images">
      ${el.immagini.map(img => `
        <div class="detail-image">
          <img src="${img.data}" alt="${escapeHTML(img.nome || 'immagine')}" loading="lazy">
        </div>`).join('')}
    </div>` : '';

  const collegamentiHTML = el.collegamenti?.length ? `
    <div class="detail-section-title">🔗 Elementi collegati</div>
    <div class="connected-nodes">
      ${el.collegamenti.map(cId => {
        const cEl = stato.elementi.find(e => e.id === cId);
        if (!cEl) return '';
        return `<div class="connected-node-chip" data-id="${cId}">
          ${tipoIcon(cEl.tipo)} ${escapeHTML(cEl.titolo)}
        </div>`;
      }).join('')}
    </div>` : '';

  let extraHTML = '';
  if (el.tipo === 'task' || el.tipo === 'progetto') {
    if (el.scadenza) {
      extraHTML += `<span>📅 Scade: ${new Date(el.scadenza).toLocaleDateString('it-IT')}</span>`;
    }
  }

  return `
    <div class="detail-view">
      <div class="detail-header">
        <div class="card-type-icon detail-type-badge"
          style="background:${tipoColore(el.tipo)}22;width:44px;height:44px;font-size:1.2rem">
          ${tipoIcon(el.tipo)}
        </div>
        <div>
          <div style="font-size:.7rem;font-weight:700;text-transform:uppercase;
            letter-spacing:.08em;color:${tipoColore(el.tipo)};margin-bottom:4px">
            ${el.tipo}
          </div>
          <h1 class="detail-title">${escapeHTML(el.titolo)}</h1>
        </div>
        <div style="margin-left:auto;display:flex;gap:8px;flex-shrink:0">
          <button type="button" class="btn btn-ghost pref-stella" data-pref-id="${el.id}" aria-label="Preferito">☆</button>
          <button id="btn-modifica-el" class="btn btn-secondary">✏️ Modifica</button>
          ${spazioAttivo() ? `<button id="btn-condividi-el" class="btn btn-secondary" title="Visibilità">${el.spazio ? '🤝 Condiviso' : '🔒 Privato'}</button>` : ''}
          ${puoEliminare(el) ? '<button id="btn-elimina-el" class="btn btn-danger">🗑️</button>' : ''}
        </div>
      </div>

      <div class="detail-meta-row">
        <span class="tag">#${el.tipo}</span>
        <span class="priority-btn stato-${el.priorita}"
          style="padding:2px 8px;border-radius:99px;font-size:.65rem;font-weight:600;
            background:var(--surface-3);color:var(--text-muted)">
          ${el.priorita}
        </span>
        ${el.stato ? `<span class="stato-badge stato-${el.stato}">${el.stato}</span>` : ''}
        ${extraHTML}
        ${el.tag.map(t => `<span class="tag">#${t}</span>`).join('')}
        <span style="margin-left:auto">
          Creato ${dataRelativa(el.createdAt)} · 
          Modificato ${dataRelativa(el.updatedAt)}
        </span>
      </div>

      ${el.descrizione ? `
        <div class="detail-content">${mdContent}</div>` : ''}

      ${immaginiHTML}
      <div class="tk-sez" id="det-col"></div>
      <div class="tk-sez" id="det-cron"></div>
    </div>`;
}

/* ═══════════════════════════════════════════════════════════
   MODAL CREA / MODIFICA
═══════════════════════════════════════════════════════════ */
export function apriModalNuovo(tipo = 'nota') {
  apriModalForm({ tipo, titolo: '', descrizione: '', tag: [], priorita: 'media', immagini: [], collegamenti: [] }, false);
}

export function apriModalModifica(el) {
  apriModalForm(el, true);
}

function apriModalForm(el, isModifica) {
  const overlay = document.getElementById('modal-form');
  const body    = document.getElementById('modal-form-body');
  const footer  = document.getElementById('modal-form-footer');
  const title   = document.getElementById('modal-form-title');
  if (!overlay || !body) return;

  if (title) title.textContent = isModifica ? `Modifica ${el.tipo}` : 'Nuovo elemento';

  // Ricrea il corpo del form (HTML fresco)
  body.innerHTML = formHTML(el);

  // ⚠️ FIX CRITICO: clona il bottone Salva per eliminare TUTTI i listener accumulati
  // (ogni apertura del modal aggiungeva un nuovo listener → duplicazione elementi)
  const btnVecchio = document.getElementById('btn-salva-form');
  if (btnVecchio) {
    const btnNuovo = btnVecchio.cloneNode(true);
    btnVecchio.parentNode.replaceChild(btnNuovo, btnVecchio);
  }

  setupFormListeners(el, isModifica);
  overlay.classList.add('open');
}

function formHTML(el) {
  const tagsStr = (el.tag || []).join(' ');
  const mdBtnStyle = `
    background:var(--surface-3);border:1px solid var(--border);
    color:var(--text-secondary);cursor:pointer;font-family:var(--font-ui);
    font-size:.7rem;padding:3px 7px;border-radius:4px;
    transition:all var(--transition);line-height:1.4
  `.replace(/\s+/g,' ');

  const immaginiHTML = (el.immagini || []).map((img, i) => `
    <div class="image-thumb" data-index="${i}">
      <img src="${img.data}" alt="img">
      <button class="image-thumb-remove" data-remove="${i}">✕</button>
    </div>`).join('');

  const collegamentiHTML = (el.collegamenti || []).map(cId => {
    const cEl = stato.elementi.find(e => e.id === cId);
    if (!cEl) return '';
    return `<div class="link-item" data-id="${cId}">
      ${tipoIcon(cEl.tipo)} <span>${escapeHTML(cEl.titolo)}</span>
      <button class="link-item-remove" data-id="${cId}">✕</button>
    </div>`;
  }).join('');

  return `
    <!-- Icona + Tipo -->
    <div class="form-field">
      <div class="form-label">Icona & Tipo</div>
      <div style="display:flex;align-items:center;gap:12px">
        <!-- Icon picker -->
        <div id="icon-picker-container"></div>
        <!-- Tipo selector -->
        <div class="type-selector" style="flex:1;grid-template-columns:repeat(5,1fr)">
          ${['macroprogetto','nota','idea','progetto','task'].map(t => `
            <button class="type-btn ${el.tipo === t ? 'active' : ''}" data-type="${t}">
              <span class="type-btn-icon">${TIPO_ICONA_DEFAULT[t]}</span>
              ${{macroprogetto:'Macro',nota:'Nota',idea:'Idea',progetto:'Progetto',task:'Task'}[t]}
            </button>`).join('')}
        </div>
      </div>
    </div>

    <!-- Titolo -->
    <div class="form-field">
      <label class="form-label" for="f-titolo">Titolo</label>
      <input id="f-titolo" class="form-input" type="text"
        placeholder="Titolo elemento…" value="${escapeHTML(el.titolo || '')}" autocomplete="off">
    </div>

    <!-- Descrizione (markdown) -->
    <div class="form-field">
      <div class="form-label">Descrizione</div>

      <!-- Toolbar Markdown -->
      <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;
        background:var(--surface-2);border:1px solid var(--border);
        border-radius:var(--radius-sm) var(--radius-sm) 0 0;
        padding:5px 8px;border-bottom:none">

        <button type="button" class="md-tool-btn" data-md="**testo in grassetto**" data-sel="testo in grassetto"
          title="Grassetto (Ctrl+B)" style="${mdBtnStyle}"><b>B</b></button>
        <button type="button" class="md-tool-btn" data-md="_testo in corsivo_" data-sel="testo in corsivo"
          title="Corsivo (Ctrl+I)" style="${mdBtnStyle}"><i>I</i></button>
        <button type="button" class="md-tool-btn" data-md="# Titolo" data-sel="Titolo"
          title="Titolo H1" style="${mdBtnStyle}">H1</button>
        <button type="button" class="md-tool-btn" data-md="## Titolo" data-sel="Titolo"
          title="Titolo H2" style="${mdBtnStyle}">H2</button>

        <div style="width:1px;height:16px;background:var(--border);margin:0 2px"></div>

        <button type="button" class="md-tool-btn" data-md="- elemento lista" data-sel="elemento lista"
          title="Lista" style="${mdBtnStyle}">≡</button>
        <button type="button" class="md-tool-btn" data-md="1. elemento lista" data-sel="elemento lista"
          title="Lista numerata" style="${mdBtnStyle}">1.</button>
        <button type="button" class="md-tool-btn" data-md="- [ ] task da fare" data-sel="task da fare"
          title="Checklist" style="${mdBtnStyle}">☐</button>

        <div style="width:1px;height:16px;background:var(--border);margin:0 2px"></div>

        <button type="button" class="md-tool-btn" data-md="\`codice\`" data-sel="codice"
          title="Codice inline" style="${mdBtnStyle}">&lt;/&gt;</button>
        <button type="button" class="md-tool-btn" data-md="[testo](url)" data-sel="testo"
          title="Link" style="${mdBtnStyle}">🔗</button>
        <button type="button" class="md-tool-btn" data-md="> citazione" data-sel="citazione"
          title="Citazione" style="${mdBtnStyle}">"</button>

        <div style="flex:1"></div>

        <button type="button" id="btn-md-help"
          title="Aiuto Markdown"
          style="${mdBtnStyle};background:var(--accent-blue-dim);color:var(--accent-text);
            border-color:var(--accent-blue);font-weight:700">?</button>

        <button type="button" id="btn-md-import"
          title="Importa file .md"
          style="${mdBtnStyle}">📂</button>
        <input type="file" id="f-md-file" accept=".md,.txt,text/markdown,text/plain" style="display:none">

        <button type="button" id="btn-md-ai"
          title="Formatta con AI"
          style="${mdBtnStyle};background:linear-gradient(135deg,var(--accent-blue),var(--accent-orange));
            color:#fff;border:none;font-weight:700;padding:3px 10px;letter-spacing:.01em">
          ✨ AI
        </button>
      </div>

      <!-- Panel AI inline -->
      <div id="md-ai-panel" style="
        display:none;
        background:var(--surface-2);
        border:1px solid var(--accent-blue);
        border-top:none;
        border-radius:0;
        padding:12px 14px;
        display:none;
        flex-direction:column;
        gap:10px;
      ">
        <!-- Header panel -->
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-size:.72rem;font-weight:700;color:var(--text-primary)">
            ✨ Formatta con AI
          </span>
          <div id="ai-panel-provider" style="
            display:flex;align-items:center;gap:5px;
            background:var(--surface-3);border-radius:99px;
            padding:2px 8px;font-size:.65rem;color:var(--text-secondary)
          ">
            <span id="ai-panel-avatar">🤖</span>
            <span id="ai-panel-label">Caricamento…</span>
          </div>
          <button type="button" id="btn-ai-panel-close" style="
            margin-left:auto;background:none;border:none;
            color:var(--text-muted);cursor:pointer;font-size:.85rem;
            padding:2px 6px;border-radius:4px;
          ">✕</button>
        </div>

        <!-- Testo da formattare -->
        <div>
          <div style="font-size:.65rem;font-weight:700;text-transform:uppercase;
            letter-spacing:.06em;color:var(--text-muted);margin-bottom:4px">
            📝 Testo da formattare
          </div>
          <textarea id="ai-panel-input" rows="4" style="
            width:100%;background:var(--input-bg);border:1px solid var(--input-border);
            border-radius:var(--radius-sm);padding:8px 10px;
            font-family:var(--font-ui);font-size:.8rem;color:var(--text-primary);
            resize:vertical;outline:none;transition:border-color var(--transition);
          " placeholder="Scrivi il testo qui oppure verrà usato quello già presente nell'editor…"></textarea>
        </div>

        <!-- Istruzioni opzionali -->
        <div>
          <div style="font-size:.65rem;font-weight:700;text-transform:uppercase;
            letter-spacing:.06em;color:var(--text-muted);margin-bottom:4px">
            💬 Istruzioni aggiuntive <span style="font-weight:400;text-transform:none">(opzionali)</span>
          </div>
          <input type="text" id="ai-panel-istruzioni" style="
            width:100%;background:var(--input-bg);border:1px solid var(--input-border);
            border-radius:var(--radius-sm);padding:7px 10px;
            font-family:var(--font-ui);font-size:.8rem;color:var(--text-primary);
            outline:none;transition:border-color var(--transition);
          " placeholder="es. 'aggiungi titoli', 'formatta come lista', 'rendilo più formale'…">
        </div>

        <!-- Bottone genera -->
        <div style="display:flex;justify-content:flex-end">
          <button type="button" id="btn-ai-genera" style="
            background:linear-gradient(135deg,var(--accent-blue),var(--accent-orange));
            color:var(--on-accent);border:none;border-radius:var(--radius-sm);
            padding:8px 18px;font-family:var(--font-ui);font-size:.8rem;
            font-weight:700;cursor:pointer;display:flex;align-items:center;gap:7px;
            transition:opacity var(--transition),transform var(--transition);
            box-shadow:0 3px 12px rgba(245,185,35,.3);
          ">
            <span id="ai-genera-icon">✨</span>
            <span id="ai-genera-label">Genera</span>
          </button>
        </div>

        <!-- Anteprima risultato (nascosta finché non c'è output) -->
        <div id="ai-panel-preview-wrap" style="display:none">
          <div style="font-size:.65rem;font-weight:700;text-transform:uppercase;
            letter-spacing:.06em;color:var(--text-muted);margin-bottom:6px">
            👁️ Anteprima risultato
          </div>

          <!-- Raw Markdown -->
          <div id="ai-panel-raw" style="
            background:var(--surface-3);border:1px solid var(--border);
            border-radius:var(--radius-sm) var(--radius-sm) 0 0;
            padding:10px 12px;font-size:.78rem;
            font-family:var(--font-mono);color:var(--text-secondary);
            max-height:140px;overflow-y:auto;white-space:pre-wrap;word-break:break-word;
          "></div>

          <!-- Preview renderizzata -->
          <div id="ai-panel-rendered" style="
            background:var(--input-bg);border:1px solid var(--border);border-top:none;
            border-radius:0 0 var(--radius-sm) var(--radius-sm);
            padding:10px 12px;font-size:.8rem;line-height:1.65;
            max-height:160px;overflow-y:auto;
          "></div>

          <!-- Azioni -->
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
            <button type="button" id="btn-ai-sostituisci" class="btn btn-primary" style="font-size:.75rem;padding:6px 14px">
              ✅ Sostituisci
            </button>
            <button type="button" id="btn-ai-aggiungi" class="btn btn-secondary" style="font-size:.75rem;padding:6px 14px">
              ➕ Aggiungi in fondo
            </button>
            <button type="button" id="btn-ai-rigenera" class="btn btn-ghost" style="font-size:.75rem;padding:6px 14px">
              🔄 Rigenera
            </button>
            <button type="button" id="btn-ai-annulla" class="btn btn-ghost" style="font-size:.75rem;padding:6px 14px;margin-left:auto">
              ✕ Annulla
            </button>
          </div>
        </div>

        <!-- Messaggio errore -->
        <div id="ai-panel-error" style="
          display:none;background:rgba(240,101,121,.1);border:1px solid var(--danger);
          border-radius:var(--radius-sm);padding:8px 12px;
          font-size:.75rem;color:var(--danger);
        "></div>
      </div>

      <!-- Cheatsheet collassabile -->
      <div id="md-cheatsheet" style="
        display:none;background:var(--surface-2);
        border:1px solid var(--border);border-bottom:none;
        padding:10px 12px;font-size:.72rem;
        border-radius:0;
      ">
        <div style="font-weight:700;color:var(--text-secondary);margin-bottom:8px">
          📖 Guida rapida Markdown
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;color:var(--text-muted);line-height:1.8">
          <div><code style="color:var(--accent-text)">**testo**</code> → <b>grassetto</b></div>
          <div><code style="color:var(--accent-text)">_testo_</code> → <em>corsivo</em></div>
          <div><code style="color:var(--accent-text)"># Titolo</code> → Titolo grande</div>
          <div><code style="color:var(--accent-text)">## Titolo</code> → Titolo medio</div>
          <div><code style="color:var(--accent-text)">- voce</code> → • lista</div>
          <div><code style="color:var(--accent-text)">1. voce</code> → 1. numerata</div>
          <div><code style="color:var(--accent-text)">- [ ] task</code> → ☐ checklist</div>
          <div><code style="color:var(--accent-text)">[testo](url)</code> → link</div>
          <div><code style="color:var(--accent-text)">\`codice\`</code> → <code>codice</code></div>
          <div><code style="color:var(--accent-text)">&gt; testo</code> → citazione</div>
        </div>
        <div style="margin-top:8px;color:var(--text-muted);font-size:.65rem">
          💡 Usa il tab "Anteprima" per vedere il risultato prima di salvare
        </div>
      </div>

      <!-- Tab scrivi/anteprima -->
      <div class="md-editor-tabs">
        <button class="md-tab active" data-tab="edit">Scrivi</button>
        <button class="md-tab" data-tab="preview">Anteprima</button>
      </div>
      <textarea id="f-desc" class="form-textarea" placeholder="Descrivi qui… usa i bottoni sopra o scrivi direttamente in Markdown."
        style="border-radius:0 0 var(--radius-sm) var(--radius-sm);border-top:none"
        >${escapeHTML(el.descrizione || '')}</textarea>
      <div id="f-desc-preview" class="md-preview" style="display:none;
        border-radius:0 0 var(--radius-sm) var(--radius-sm)">
        ${window.marked ? window.marked.parse(el.descrizione || '') : (el.descrizione || '')}
      </div>
    </div>

    <!-- Priorità -->
    <div class="form-field">
      <div class="form-label">Priorità</div>
      <div class="priority-selector">
        ${['bassa','media','alta'].map(p => `
          <button class="priority-btn ${el.priorita === p ? 'active' : ''}" data-priority="${p}">
            ${{bassa:'🟢 Bassa', media:'🟡 Media', alta:'🔴 Alta'}[p]}
          </button>`).join('')}
      </div>
    </div>

    <!-- Stato (condizionale) -->
    <div class="form-field" id="f-stato-wrap" style="display:${el.tipo !== 'nota' ? 'flex' : 'none'}">
      <label class="form-label" for="f-stato">Stato</label>
      <select id="f-stato" class="form-select">
        ${getOpzioniStato(el.tipo).map(s =>
          `<option value="${s.val}" ${el.stato === s.val ? 'selected' : ''}>${s.lbl}</option>`
        ).join('')}
      </select>
    </div>

    <!-- Scadenza (task/progetto) -->
    <div class="form-field" id="f-scadenza-wrap"
      style="display:${['task','progetto'].includes(el.tipo) ? 'flex' : 'none'}">
      <label class="form-label" for="f-scadenza">Scadenza</label>
      <input id="f-scadenza" class="form-input" type="date"
        value="${el.scadenza ? el.scadenza.split('T')[0] : ''}">
    </div>

    <!-- Tag -->
    <div class="form-field">
      <div class="form-label">Tag</div>
      <div class="tags-input-wrap" id="tags-container">
        ${(el.tag || []).map(t => `
          <div class="tag-chip">
            #${t}<span class="tag-chip-remove" data-tag="${t}">×</span>
          </div>`).join('')}
        <input class="tags-input" id="f-tag-input" placeholder="Aggiungi tag…" autocomplete="off">
      </div>
    </div>

    <!-- Immagini -->
    <div class="form-field">
      <div class="form-label">Immagini</div>
      <div class="images-grid" id="images-container">
        ${immaginiHTML}
        <div class="image-upload-btn" id="btn-upload-img">
          <span style="font-size:1.2rem">📎</span>
          <span>Aggiungi</span>
        </div>
      </div>
      <input type="file" id="f-img-input" accept="image/*" multiple style="display:none">
      <div style="font-size:.65rem;color:var(--text-muted);margin-top:4px">
        Max 10MB per immagine · compressione automatica (WebP, lato lungo 1600 px)
      </div>
    </div>

    <!-- Genitore (parentId) -->
    <div class="form-field">
      <div class="form-label">Genitore <span style="color:var(--text-muted);font-weight:400;font-size:.65rem">(opzionale — per gerarchia)</span></div>
      <div id="parent-selector-container">
        <!-- Popolato da JS -->
      </div>
    </div>

    <!-- Collegamento ad altri elementi -->
    <div class="form-field">
      <div class="form-label">Collega ad altri elementi</div>
      <input class="form-input" id="f-link-search" placeholder="Cerca elemento da collegare…" autocomplete="off">
      <div id="link-suggestions" style="display:none;background:var(--surface-2);
        border:1px solid var(--border);border-radius:var(--radius-sm);margin-top:4px;
        max-height:150px;overflow-y:auto"></div>
      <div class="links-list" id="links-container" style="margin-top:8px">
        ${collegamentiHTML}
      </div>
    </div>
  `;
}

function getOpzioniStato(tipo) {
  switch (tipo) {
    case 'progetto': return [
      { val: 'attivo', lbl: '🟢 Attivo' },
      { val: 'pausato', lbl: '⏸️ Pausato' },
      { val: 'concluso', lbl: '✅ Concluso' },
    ];
    case 'idea': return [
      { val: 'bozza', lbl: '📝 Bozza' },
      { val: 'sviluppo', lbl: '⚡ In sviluppo' },
      { val: 'realizzata', lbl: '✨ Realizzata' },
    ];
    case 'task': return [
      { val: 'da_fare', lbl: '⬜ Da fare' },
      { val: 'in_corso', lbl: '🔄 In corso' },
      { val: 'fatto', lbl: '✅ Fatto' },
    ];
    default: return [{ val: 'null', lbl: 'Nessuno' }];
  }
}

function setupFormListeners(elOrigine, isModifica) {
  // Stato form corrente
  const formState = {
    tipo:        elOrigine.tipo || 'nota',
    immagini:    [...(elOrigine.immagini || [])],
    tag:         [...(elOrigine.tag || [])],
    collegamenti:[...(elOrigine.collegamenti || [])],
    priorita:    elOrigine.priorita || 'media',
    icona:       elOrigine.icona || null,
    parentId:    elOrigine.parentId || null,
  };

  // ── Icon picker ─────────────────────────────────────────
  const iconPickerCont = document.getElementById('icon-picker-container');
  if (iconPickerCont) {
    renderIconPicker(iconPickerCont, formState.icona, (nuovaIcona) => {
      formState.icona = nuovaIcona;
    });
  }

  // ── Import .md ──────────────────────────────────────────
  document.getElementById('btn-md-import')?.addEventListener('click', () => {
    document.getElementById('f-md-file')?.click();
  });
  document.getElementById('f-md-file')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const testo = await file.text();
    const textarea = document.getElementById('f-desc');
    if (textarea) {
      const sep = textarea.value.trim() ? '\n\n' : '';
      textarea.value += sep + testo;
    }
    mostraToast(`✅ Importato: ${file.name}`, 'success');
    e.target.value = '';
  });

  // ── Parent selector ─────────────────────────────────────
  const parentCont = document.getElementById('parent-selector-container');
  if (parentCont) {
    setupParentSelector(parentCont, formState, elOrigine.id);
  }

  // ── Pulsante AI Markdown ────────────────────────────────
  const btnAI     = document.getElementById('btn-md-ai');
  const aiPanel   = document.getElementById('md-ai-panel');
  const btnClose  = document.getElementById('btn-ai-panel-close');
  const btnGenera = document.getElementById('btn-ai-genera');
  const aiInput   = document.getElementById('ai-panel-input');
  const aiIstr    = document.getElementById('ai-panel-istruzioni');
  const previewW  = document.getElementById('ai-panel-preview-wrap');
  const rawEl     = document.getElementById('ai-panel-raw');
  const rendEl    = document.getElementById('ai-panel-rendered');
  const errEl     = document.getElementById('ai-panel-error');

  let _ultimoRisultato = '';

  // Apri/chiudi panel
  btnAI?.addEventListener('click', async () => {
    if (!aiPanel) return;
    const isOpen = aiPanel.style.display === 'flex';

    if (isOpen) {
      aiPanel.style.display = 'none';
      return;
    }

    // Precompila con testo esistente nell'editor
    const textarea = document.getElementById('f-desc');
    if (aiInput && textarea?.value.trim()) {
      aiInput.value = textarea.value;
    }

    // Mostra provider attivo
    const status = await getProviderStatus();
    const avatarEl = document.getElementById('ai-panel-avatar');
    const labelEl  = document.getElementById('ai-panel-label');
    if (avatarEl) avatarEl.textContent = status.avatar;
    if (labelEl)  labelEl.textContent  = status.hasKey
      ? status.label
      : `${status.label} — chiave mancante`;

    // Reset preview e errore
    if (previewW)  previewW.style.display  = 'none';
    if (errEl)     errEl.style.display     = 'none';
    if (rawEl)     rawEl.textContent        = '';
    if (rendEl)    rendEl.innerHTML         = '';

    aiPanel.style.display = 'flex';
    aiInput?.focus();
  });

  // Chiudi panel
  btnClose?.addEventListener('click', () => {
    if (aiPanel) aiPanel.style.display = 'none';
  });

  // Genera — funzione riutilizzabile per il pulsante Rigenera
  async function eseguiGenerazione() {
    const testo     = aiInput?.value.trim() || '';
    const istruzioni = aiIstr?.value.trim()  || '';

    if (!testo) {
      if (errEl) {
        errEl.style.display  = '';
        errEl.textContent    = '⚠️ Inserisci del testo da formattare.';
      }
      return;
    }

    // Stato loading
    const iconEl  = document.getElementById('ai-genera-icon');
    const labelEl = document.getElementById('ai-genera-label');
    if (iconEl)  iconEl.textContent  = '';
    if (labelEl) labelEl.textContent = 'Generazione…';
    if (btnGenera) {
      btnGenera.disabled = true;
      btnGenera.style.opacity = '.6';
    }
    // Aggiunge spinner
    if (iconEl) {
      iconEl.innerHTML = '<div class="loading-spinner" style="width:13px;height:13px;border-width:2px;border-color:rgba(255,255,255,.3);border-top-color:#fff"></div>';
    }

    if (errEl)    errEl.style.display    = 'none';
    if (previewW) previewW.style.display = 'none';

    try {
      const status = await getProviderStatus();
      const risultato = await formattaInMarkdown(testo, istruzioni, status.provider);
      _ultimoRisultato = risultato;

      // Mostra raw
      if (rawEl) rawEl.textContent = risultato;

      // Mostra preview renderizzata
      if (rendEl && window.marked) {
        rendEl.innerHTML = window.marked.parse(risultato);
      } else if (rendEl) {
        rendEl.textContent = risultato;
      }

      if (previewW) previewW.style.display = '';
      log(`AI Markdown: testo formattato (${risultato.length} caratteri)`, 'ai');

    } catch (err) {
      log(`Errore AI Markdown: ${err.message}`, 'errore');
      if (errEl) {
        errEl.style.display = '';
        errEl.textContent   = `❌ ${err.message}`;
      }
    } finally {
      if (iconEl)  iconEl.textContent  = '✨';
      if (labelEl) labelEl.textContent = 'Genera';
      if (btnGenera) {
        btnGenera.disabled    = false;
        btnGenera.style.opacity = '1';
      }
    }
  }

  btnGenera?.addEventListener('click', eseguiGenerazione);

  // Rigenera (stesse istruzioni)
  document.getElementById('btn-ai-rigenera')?.addEventListener('click', eseguiGenerazione);

  // Sostituisci contenuto editor
  document.getElementById('btn-ai-sostituisci')?.addEventListener('click', () => {
    const textarea = document.getElementById('f-desc');
    if (textarea && _ultimoRisultato) {
      textarea.value = _ultimoRisultato;
      // Aggiorna anteprima MD se aperta
      const preview = document.getElementById('f-desc-preview');
      if (preview && window.marked) preview.innerHTML = window.marked.parse(_ultimoRisultato);
    }
    if (aiPanel) aiPanel.style.display = 'none';
    mostraToast('✅ Testo sostituito', 'success');
  });

  // Aggiungi in fondo
  document.getElementById('btn-ai-aggiungi')?.addEventListener('click', () => {
    const textarea = document.getElementById('f-desc');
    if (textarea && _ultimoRisultato) {
      const sep = textarea.value.trim() ? '\n\n' : '';
      textarea.value += sep + _ultimoRisultato;
      const preview = document.getElementById('f-desc-preview');
      if (preview && window.marked) preview.innerHTML = window.marked.parse(textarea.value);
    }
    if (aiPanel) aiPanel.style.display = 'none';
    mostraToast('✅ Testo aggiunto', 'success');
  });

  // Annulla
  document.getElementById('btn-ai-annulla')?.addEventListener('click', () => {
    if (previewW) previewW.style.display = 'none';
    if (rawEl)    rawEl.textContent = '';
    if (rendEl)   rendEl.innerHTML  = '';
    _ultimoRisultato = '';
  });

  // Focus styling sui campi AI
  [aiInput, aiIstr].forEach(el => {
    el?.addEventListener('focus', () => el.style.borderColor = 'var(--accent-blue)');
    el?.addEventListener('blur',  () => el.style.borderColor = 'var(--input-border)');
  });

  // ── Toolbar Markdown ────────────────────────────────────
  document.querySelectorAll('.md-tool-btn').forEach(btn => {
    btn.addEventListener('mouseenter', () => btn.style.background = 'var(--surface-hover)');
    btn.addEventListener('mouseleave', () => btn.style.background = 'var(--surface-3)');
    btn.addEventListener('click', () => {
      const textarea = document.getElementById('f-desc');
      if (!textarea) return;

      const md  = btn.dataset.md;
      const sel = btn.dataset.sel;
      const start = textarea.selectionStart;
      const end   = textarea.selectionEnd;
      const selTxt = textarea.value.substring(start, end);

      let inserimento;
      if (selTxt && sel) {
        // Sostituisci selezione con testo selezionato wrappato
        inserimento = md.replace(sel, selTxt);
      } else {
        inserimento = md;
      }

      // Inserisci nel punto del cursore
      const before = textarea.value.substring(0, start);
      const after  = textarea.value.substring(end);
      const needsNewline = before.length > 0 && !before.endsWith('\n') &&
        (md.startsWith('#') || md.startsWith('-') || md.startsWith('1.') || md.startsWith('>'));

      textarea.value = before + (needsNewline ? '\n' : '') + inserimento + after;

      // Posiziona cursore dopo il testo inserito
      const newPos = start + (needsNewline ? 1 : 0) + inserimento.length;
      textarea.setSelectionRange(newPos, newPos);
      textarea.focus();
    });
  });

  // Cheatsheet toggle
  document.getElementById('btn-md-help')?.addEventListener('click', () => {
    const cs = document.getElementById('md-cheatsheet');
    if (cs) {
      const isVisible = cs.style.display !== 'none';
      cs.style.display = isVisible ? 'none' : '';
      document.getElementById('btn-md-help').style.background =
        isVisible ? 'var(--accent-blue-dim)' : 'var(--accent-blue)';
      document.getElementById('btn-md-help').style.color =
        isVisible ? 'var(--accent-blue)' : '#fff';
    }
  });

  // Selettore tipo
  document.querySelectorAll('.type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.type-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      formState.tipo = btn.dataset.type;

      // Mostra/nascondi campi condizionali
      document.getElementById('f-stato-wrap').style.display =
        formState.tipo !== 'nota' ? 'flex' : 'none';
      document.getElementById('f-scadenza-wrap').style.display =
        ['task','progetto'].includes(formState.tipo) ? 'flex' : 'none';

      // Aggiorna opzioni stato
      const statoSel = document.getElementById('f-stato');
      if (statoSel) {
        statoSel.innerHTML = getOpzioniStato(formState.tipo)
          .map(s => `<option value="${s.val}">${s.lbl}</option>`).join('');
      }
    });
  });

  // Priorità
  document.querySelectorAll('.priority-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.priority-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      formState.priorita = btn.dataset.priority;
    });
  });

  // Tabs markdown
  document.querySelectorAll('.md-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.md-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const isPreview = tab.dataset.tab === 'preview';
      const textarea = document.getElementById('f-desc');
      const preview  = document.getElementById('f-desc-preview');
      if (textarea) textarea.style.display = isPreview ? 'none' : '';
      if (preview)  {
        preview.style.display = isPreview ? '' : 'none';
        if (isPreview && window.marked) {
          preview.innerHTML = window.marked.parse(textarea?.value || '');
        }
      }
    });
  });

  // Tag input
  const tagInput = document.getElementById('f-tag-input');
  if (tagInput) {
    tagInput.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ' || e.key === ',') && tagInput.value.trim()) {
        e.preventDefault();
        const tag = tagInput.value.trim().replace(/[, ]/g, '').toLowerCase();
        if (tag && !formState.tag.includes(tag)) {
          formState.tag.push(tag);
          const cont = document.getElementById('tags-container');
          const chip = document.createElement('div');
          chip.className = 'tag-chip';
          chip.dataset.tag = tag;
          chip.innerHTML = `#${tag}<span class="tag-chip-remove" data-tag="${tag}">×</span>`;
          cont.insertBefore(chip, tagInput);
          chip.querySelector('.tag-chip-remove').addEventListener('click', () => {
            formState.tag = formState.tag.filter(t => t !== tag);
            chip.remove();
          });
        }
        tagInput.value = '';
      }
      if (e.key === 'Backspace' && !tagInput.value && formState.tag.length) {
        const last = document.querySelector('.tag-chip:last-of-type');
        if (last) {
          formState.tag = formState.tag.filter(t => t !== last.dataset.tag);
          last.remove();
        }
      }
    });
  }

  // Rimozione tag esistenti
  document.querySelectorAll('.tag-chip-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const tag = btn.dataset.tag;
      formState.tag = formState.tag.filter(t => t !== tag);
      btn.closest('.tag-chip')?.remove();
    });
  });

  // Upload immagini
  document.getElementById('btn-upload-img')?.addEventListener('click', () => {
    document.getElementById('f-img-input')?.click();
  });

  document.getElementById('f-img-input')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files);
    for (const file of files) {
      if (file.size > 10 * 1024 * 1024) {
        mostraToast(`⚠️ "${file.name}" è troppo grande (max 10MB)`, 'warning');
        continue;
      }
      try {
        const rid = await comprimiImmagine(file);
        formState.immagini.push({ nome: file.name, data: rid.data });
        aggiungiThumb(rid.data, file.name, formState.immagini.length - 1, formState);
        mostraToast(`🖼️ ${file.name}: ${risparmio(rid)}`, 'info', 2500);
      } catch (err) {
        mostraToast(`❌ Errore caricamento: ${file.name}`, 'error');
      }
    }
    e.target.value = '';
  });

  // Rimozione immagini esistenti
  document.getElementById('images-container')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.image-thumb-remove');
    if (!btn) return;
    const idx = parseInt(btn.dataset.remove);
    formState.immagini.splice(idx, 1);
    btn.closest('.image-thumb')?.remove();
  });

  // Ricerca collegamenti
  const linkSearch = document.getElementById('f-link-search');
  const linkSugg   = document.getElementById('link-suggestions');
  if (linkSearch && linkSugg) {
    linkSearch.addEventListener('input', async (e) => {
      const q = e.target.value.toLowerCase().trim();
      if (!q) { linkSugg.style.display = 'none'; return; }
      const cercabili = (await getElementiTutti()).filter(x => x.tipo !== 'evento');   // anche i ticket
      const risultati = cercabili.filter(el =>
        el.id !== elOrigine.id &&
        !formState.collegamenti.includes(el.id) &&
        (el.titolo.toLowerCase().includes(q) || el.tipo.toLowerCase().includes(q))
      ).slice(0, 6);

      if (!risultati.length) { linkSugg.style.display = 'none'; return; }

      linkSugg.style.display = '';
      linkSugg.innerHTML = risultati.map(el => `
        <div class="link-item" data-id="${el.id}" style="cursor:pointer">
          ${iconaDi(el)} <span>${escapeHTML(el.titolo)}</span>
        </div>`).join('');

      linkSugg.querySelectorAll('.link-item').forEach(item => {
        item.addEventListener('click', () => {
          const id = item.dataset.id;
          const el = cercabili.find(e => e.id === id);
          if (!el || formState.collegamenti.includes(id)) return;

          formState.collegamenti.push(id);
          const cont = document.getElementById('links-container');
          const row  = document.createElement('div');
          row.className = 'link-item';
          row.dataset.id = id;
          row.innerHTML = `${iconaDi(el)} <span>${escapeHTML(el.titolo)}</span>
            <button class="link-item-remove" data-id="${id}">✕</button>`;
          row.querySelector('.link-item-remove').addEventListener('click', () => {
            formState.collegamenti = formState.collegamenti.filter(c => c !== id);
            row.remove();
          });
          cont.appendChild(row);

          linkSearch.value = '';
          linkSugg.style.display = 'none';
        });
      });
    });
  }

  // Rimozione link esistenti
  document.getElementById('links-container')?.querySelectorAll('.link-item-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      formState.collegamenti = formState.collegamenti.filter(c => c !== id);
      btn.closest('.link-item')?.remove();
    });
  });

  // Salva — guard anti-doppio-click
  let _staSalvando = false;
  document.getElementById('btn-salva-form')?.addEventListener('click', async () => {
    if (_staSalvando) return; // blocca click multipli
    _staSalvando = true;

    const btnSalva = document.getElementById('btn-salva-form');
    if (btnSalva) { btnSalva.disabled = true; btnSalva.textContent = '⏳ Salvataggio…'; }

    const titolo = document.getElementById('f-titolo')?.value.trim();
    if (!titolo) {
      mostraToast('⚠️ Il titolo è obbligatorio', 'warning');
      _staSalvando = false;
      if (btnSalva) { btnSalva.disabled = false; btnSalva.textContent = '💾 Salva'; }
      return;
    }

    const dati = {
      tipo:        formState.tipo,
      titolo,
      descrizione: document.getElementById('f-desc')?.value || '',
      priorita:    formState.priorita,
      stato:       (() => { const v = document.getElementById('f-stato')?.value; return (!v || v === 'null') ? null : v; })(),
      scadenza:    document.getElementById('f-scadenza')?.value || null,
      tag:         formState.tag,
      immagini:    formState.immagini,
      collegamenti:formState.collegamenti,
      icona:       formState.icona,
      parentId:    formState.parentId,
    };

    try {
      let el;
      if (isModifica) {
        el = await aggiornaElemento(elOrigine.id, dati);
        stato.elementi = stato.elementi.map(e => e.id === el.id ? el : e);
        logModifica(el, 'modifica');
        mostraToast('✅ Elemento aggiornato', 'success');
      } else {
        el = await creaElemento(dati);
        stato.elementi.push(el);
        logModifica(el, 'crea');
        mostraToast(`✅ ${dati.tipo} creata`, 'success');
      }

      await aggiornaBadgeSidebar();
      document.getElementById('modal-form')?.classList.remove('open');

      if (stato.vistaAttiva === 'grafo') elementiPerMappa().then(aggiornaGrafo);
      else renderElenco();
    } catch (err) {
      mostraToast('❌ Errore salvataggio: ' + err.message, 'error');
      log(`Errore salvataggio elemento: ${err.message}`, 'errore');
    } finally {
      _staSalvando = false;
      const b = document.getElementById('btn-salva-form');
      if (b) { b.disabled = false; b.textContent = '💾 Salva'; }
    }
  });
}

function setupParentSelector(cont, formState, selfId) {
  const candidati = stato.elementi.filter(e => e.id !== selfId);
  let parentCorrente = candidati.find(e => e.id === formState.parentId) || null;

  function render() {
    if (parentCorrente) {
      cont.innerHTML = `
        <div class="parent-selected-chip">
          <span>${getIcona(parentCorrente)}</span>
          <span style="font-weight:600">${escapeHTML(parentCorrente.titolo)}</span>
          <span style="font-size:.65rem;color:var(--text-muted)">(${parentCorrente.tipo})</span>
          <button class="parent-clear-btn" id="btn-parent-clear" type="button">✕</button>
        </div>`;
      document.getElementById('btn-parent-clear')?.addEventListener('click', () => {
        parentCorrente = null;
        formState.parentId = null;
        render();
      });
    } else {
      cont.innerHTML = `
        <div style="display:flex;gap:8px;flex-direction:column">
          <input class="form-input" id="f-parent-search"
            placeholder="Cerca elemento genitore…" autocomplete="off"
            value="">
          <div id="f-parent-suggestions" style="display:none;background:var(--surface-2);
            border:1px solid var(--border);border-radius:var(--radius-sm);
            max-height:140px;overflow-y:auto;margin-top:-4px"></div>
        </div>`;

      const searchEl = cont.querySelector('#f-parent-search');
      const suggEl   = cont.querySelector('#f-parent-suggestions');

      searchEl?.addEventListener('input', () => {
        const q = searchEl.value.toLowerCase().trim();
        if (!q) { suggEl.style.display = 'none'; return; }
        const ris = candidati.filter(e =>
          e.titolo.toLowerCase().includes(q) || e.tipo.toLowerCase().includes(q)
        ).slice(0, 8);
        if (!ris.length) { suggEl.style.display = 'none'; return; }
        suggEl.style.display = '';
        suggEl.innerHTML = ris.map(e => `
          <div class="link-item" data-pid="${e.id}" style="cursor:pointer">
            <span>${getIcona(e)}</span>
            <span style="font-weight:600">${escapeHTML(e.titolo)}</span>
            <span style="font-size:.65rem;color:var(--text-muted);margin-left:4px">${e.tipo}</span>
          </div>`).join('');
        suggEl.querySelectorAll('.link-item').forEach(item => {
          item.addEventListener('click', () => {
            parentCorrente = candidati.find(e => e.id === item.dataset.pid);
            formState.parentId = parentCorrente?.id || null;
            render();
          });
        });
      });
    }
  }
  render();
}

function aggiungiThumb(dataSrc, nome, idx, formState) {
  const cont = document.getElementById('images-container');
  if (!cont) return;

  const thumb = document.createElement('div');
  thumb.className = 'image-thumb';
  thumb.dataset.index = idx;
  thumb.innerHTML = `
    <img src="${dataSrc}" alt="${escapeHTML(nome)}" loading="lazy">
    <button class="image-thumb-remove" data-remove="${idx}">✕</button>`;

  const btn = thumb.querySelector('.image-thumb-remove');
  btn.addEventListener('click', () => {
    formState.immagini.splice(parseInt(btn.dataset.remove), 1);
    thumb.remove();
  });

  // Inserisci prima del bottone upload
  const uploadBtn = document.getElementById('btn-upload-img');
  cont.insertBefore(thumb, uploadBtn);
}

/* ═══════════════════════════════════════════════════════════
   BOTTOM SHEET CREA (mobile)
═══════════════════════════════════════════════════════════ */
async function apriBottomSheetCrea() {
  const overlay = document.getElementById('modal-tipo');
  const body = document.getElementById('modal-tipo-body');
  if (!overlay || !body) return;
  const raccolte = (await getImpostazione('raccolte', [])) || [];
  const btn = (attr, ico, nome, desc, extra = '') =>
    `<button class="crea-btn ${extra}" ${attr}><span class="crea-ico">${ico}</span><span class="crea-nome">${nome}</span><span class="crea-desc">${desc}</span></button>`;
  body.innerHTML = `
    <div class="crea-sezione">🎫 Ticket</div>
    <div class="crea-griglia">${raccolte.length ? raccolte.map(r =>
      btn(`data-crea-ticket="${escapeHtmlRic(r.id)}"`, escapeHtmlRic(r.icona || '🎫'), escapeHtmlRic(r.nome), 'Nuovo ticket in questa raccolta', 'crea-ticket')).join('')
      : '<div class="crea-vuoto">Nessuna raccolta: creala dalla pagina Raccolte ticket.</div>'}</div>
    <div class="crea-sezione">📚 Appunti e progetti</div>
    <div class="crea-griglia">
      ${btn('data-crea-tipo="macroprogetto"', '🏛️', 'Macroprogetto', 'Contenitore di alto livello', 'crea-macro')}
      ${btn('data-crea-tipo="progetto"', '📁', 'Progetto', 'Con stato e scadenza')}
      ${btn('data-crea-tipo="task"', '✅', 'Task', 'Attività semplice da fare')}
      ${btn('data-crea-tipo="nota"', '📝', 'Nota', 'Testo libero in markdown')}
      ${btn('data-crea-tipo="idea"', '💡', 'Idea', 'Concetto da sviluppare')}
    </div>`;
  body.onclick = async (ev) => {
    const t = ev.target.closest('[data-crea-tipo]');
    const k = ev.target.closest('[data-crea-ticket]');
    if (!t && !k) return;
    overlay.classList.remove('open');
    if (k) { const m = await import('./raccolte.js'); await navigaA('raccolte'); m.creaTicketInRaccolta(k.dataset.creaTicket); }
    else apriModalNuovo(t.dataset.creaTipo);
  };
  overlay.classList.add('open');
}

/* ═══════════════════════════════════════════════════════════
   IMPOSTAZIONI
═══════════════════════════════════════════════════════════ */
function setupChatToggles() {
  const btnAppunti  = document.getElementById('chat-toggle-appunti');
  const btnInternet = document.getElementById('chat-toggle-internet');
  if (!btnAppunti || !btnInternet) return;

  function aggiornaBtnStyle(btn, attivo, coloreOn) {
    btn.style.background  = attivo ? coloreOn : 'var(--surface-3)';
    btn.style.borderColor = attivo ? coloreOn : 'var(--border)';
    btn.style.color       = attivo ? '#fff' : 'var(--text-muted)';
    btn.style.fontWeight  = attivo ? '700' : '500';
  }

  let { usaAppunti, usaInternet } = getToggleState();
  aggiornaBtnStyle(btnAppunti,  usaAppunti,  'var(--accent-blue)');
  aggiornaBtnStyle(btnInternet, usaInternet, 'var(--success)');

  btnAppunti.addEventListener('click', () => {
    usaAppunti = !usaAppunti;
    setUsaAppunti(usaAppunti);
    if (usaAppunti) setContenutoContenutoAuto(stato.elementi);
    aggiornaBtnStyle(btnAppunti, usaAppunti, 'var(--accent-blue)');
    mostraToast(usaAppunti ? '📖 Appunti attivati' : '📖 Appunti disattivati', 'info');
  });

  btnInternet.addEventListener('click', () => {
    usaInternet = !usaInternet;
    setUsaInternet(usaInternet);
    aggiornaBtnStyle(btnInternet, usaInternet, 'var(--success)');
    mostraToast(usaInternet ? '🧠 Conoscenza dell’AI attiva (non cerca sul web)' : '📖 Solo appunti', 'info');
  });
}

/* ─── Blocco impostazioni di un provider AI (chiave, modello, aggiorna modelli) ─── */
function escAttr(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

async function htmlBloccoProvider(p) {
  const chiave   = p.serveChiave ? await getChiave(p.id) : '';
  const modello  = await getModello(p.id);
  const salvati  = await getModelliSalvati(p.id);
  // Il menu contiene i modelli salvati; se il modello in uso non c'è, lo aggiungo
  const voci = salvati.some(m => m.id === modello) || !modello ? salvati : [{ id: modello, label: modello }, ...salvati];
  const opzioni = voci.length
    ? voci.map(m => `<option value="${escAttr(m.id)}" ${m.id === modello ? 'selected' : ''}>${escAttr(m.label)}</option>`).join('')
    : `<option value="">— premi "Aggiorna modelli" —</option>`;

  let campi = '';
  if (p.serveChiave) {
    campi += `
        <div class="settings-item stack">
          <div class="settings-item-icon">${p.avatar}</div>
          <div class="settings-item-info">
            <div class="settings-item-label">API Key ${p.label}</div>
            <div class="settings-item-desc">
              <a href="${p.link}" target="_blank" rel="noopener" style="color:var(--accent-text)">${p.linkLabel}</a>
            </div>
          </div>
          <div class="settings-item-ctrl">
            <input class="form-input" style="flex:1 1 200px;min-width:0" id="inp-key-${p.id}" type="password"
              value="${escAttr(chiave)}" placeholder="${p.placeholder}" autocomplete="off">
          </div>
        </div>`;
  } else {
    const url = await getUrlLocale();
    campi += `
        <div class="settings-item stack">
          <div class="settings-item-icon">${p.avatar}</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Indirizzo AI locale</div>
            <div class="settings-item-desc">
              Ollama: http://localhost:11434 · LM Studio: http://localhost:1234.
              Funziona solo su questo dispositivo (non salvato nel backup).
            </div>
          </div>
          <div class="settings-item-ctrl">
            <input class="form-input" style="flex:1 1 200px;min-width:0" id="inp-url-locale" type="text"
              value="${escAttr(url)}" placeholder="http://localhost:11434" autocomplete="off">
          </div>
        </div>`;
  }

  campi += `
        <div class="settings-item stack">
          <div class="settings-item-icon">🧬</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Modello ${p.label}</div>
            <div class="settings-item-desc">Scegli il modello o aggiorna l'elenco</div>
          </div>
          <div class="settings-item-ctrl">
            <select class="toolbar-select" id="sel-model-${p.id}" style="padding:6px 12px">${opzioni}</select>
            <button class="btn btn-secondary" id="btn-modelli-${p.id}" data-provider="${p.id}">🔄 Aggiorna modelli</button>
          </div>
        </div>`;
  return campi;
}

async function renderImpostazioni() {
  // Legge direttamente da IndexedDB per avere dati freschi
  // (evita dipendenza dalla cache in-memoria del logger)

  const providerAI    = providerValido(await getImpostazione('providerAI', 'claude'));
  const blocchiProvider = (await Promise.all(ELENCO_PROVIDER.map(htmlBloccoProvider))).join('');
  const backupFreq    = await getImpostazione('backupFrequenza', 24);
  const backupModo    = await getImpostazione('backupModo', 'notifica');
  const cestinoGiorni = await getImpostazione('cestinoGiorni', 30);
  const registroGiorni = await getImpostazione('registroGiorni', 90);
  const aiTicketGiorni = await getImpostazione('aiTicketGiorni', 30);
  const logoModo = await getImpostazione('logoModo', 'auto');
  const ticVisibileOra = (await import('./tic.js')).ticVisibile();
  const { STAGIONI: stagioniLogo } = await import('./logo.js');
  const temaSalvato   = await getImpostazione('tema', 'dark');
  const tema          = temaSalvato === 'light' ? 'light' : 'dark';   // dracula e altri vecchi temi -> scuro
  const fontSize      = await getImpostazione('fontSize', '1x');

  const cont = document.getElementById('view-impostazioni');
  if (!cont) return;

  cont.innerHTML = `
    <div class="settings-view">
      <h2 style="font-size:1.1rem;font-weight:800;margin-bottom:20px;color:var(--text-primary)">
        ⚙️ Impostazioni
      </h2>

      <!-- Aspetto -->
      <div class="settings-section">
        <div class="settings-section-title" data-accordion="aspetto">🎨 Aspetto</div>

        <div class="settings-item">
          <div class="settings-item-icon">🦊</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Logo</div>
            <div class="settings-item-desc">Automatico: il logo in alto a sinistra cambia da solo nei periodi dell'anno (ora c'è quello di Natale, dall'1 dicembre al 6 gennaio). Gli altri file sono dentro l'app: funziona anche offline.</div>
          </div>
          <div class="settings-item-ctrl">
            <select class="toolbar-select" id="sel-logo" style="padding:6px 12px">
              <option value="auto" ${logoModo === 'auto' ? 'selected' : ''}>Automatico (per stagione)</option>
              <option value="standard" ${logoModo === 'standard' ? 'selected' : ''}>Sempre quello normale</option>
              ${stagioniLogo.map(s => `<option value="${s.id}" ${logoModo === s.id ? 'selected' : ''}>Sempre ${s.nome} ${s.icona}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">💬</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Mostra Tic</div>
            <div class="settings-item-desc">La bolla con il logo di Groviglio in basso a destra: premila per chiedere qualcosa all'assistente, trascinala dove vuoi (doppio clic: torna al suo posto). Vale solo su questo dispositivo.</div>
          </div>
          <div class="settings-item-ctrl"><label class="switch"><input type="checkbox" id="chk-tic" ${ticVisibileOra ? 'checked' : ''}><span class="switch-slider"></span></label></div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">👤</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Il tuo nome</div>
            <div class="settings-item-desc">Autore delle note del diario. Se lo lasci vuoto e la sincronizzazione Firebase è attiva uso la tua email</div>
          </div>
          <div class="settings-item-ctrl"><input class="form-input" id="input-nome-utente" maxlength="40" placeholder="Es. Alberto" style="width:170px"></div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🌓</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Tema</div>
            <div class="settings-item-desc">Scegli il tema dell'interfaccia</div>
          </div>
          <div class="settings-item-ctrl">
            <div class="theme-picker">
              <div class="theme-opt ${tema==='dark' ? 'active' : ''}" data-theme="dark" title="Bee scuro"></div>
              <div class="theme-opt ${tema==='light' ? 'active' : ''}" data-theme="light" title="Bee chiaro"></div>
            </div>
          </div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🔤</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Dimensione testo</div>
            <div class="settings-item-desc">1X normale, 2X più grande</div>
          </div>
          <div class="settings-item-ctrl">
            <div style="display:flex;gap:6px">
              <button class="btn ${fontSize==='1x' ? 'btn-primary' : 'btn-secondary'}"
                data-fontsize="1x" id="btn-font-1x">1X</button>
              <button class="btn ${fontSize==='2x' ? 'btn-primary' : 'btn-secondary'}"
                data-fontsize="2x" id="btn-font-2x">2X</button>
            </div>
          </div>
        </div>
      </div>

      <!-- AI -->
      <div class="settings-section">
        <div class="settings-section-title" data-accordion="ai">🤖 Intelligenza Artificiale</div>

        <div class="settings-item">
          <div class="settings-item-icon">🎫</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Ticket visibili all'AI</div>
            <div class="settings-item-desc">Nella chat con 📖 Appunti attivo l'AI vede tutti i ticket aperti e i completati degli ultimi giorni scelti qui (al massimo i 200 più recenti, una riga ciascuno: numero d'ordine, stato, campi, ultima nota). Più giorni = più contesto, risposte più lente e costose.</div>
          </div>
          <div class="settings-item-ctrl">
            <select class="toolbar-select" id="sel-ai-ticket" style="padding:6px 12px">
              ${[[-1, 'Nessun ticket'], [0, 'Solo gli aperti'], [7, 'Aperti + completati 7 gg'], [30, 'Aperti + completati 30 gg'], [90, 'Aperti + completati 90 gg'], [180, 'Aperti + completati 180 gg'], [365, 'Aperti + completati 1 anno']].map(([v, l]) => `<option value="${v}" ${aiTicketGiorni == v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🧠</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Provider AI</div>
            <div class="settings-item-desc">Quale AI usare nella chat</div>
          </div>
          <div class="settings-item-ctrl">
            <select class="toolbar-select" id="sel-provider" style="padding:6px 12px">
              ${ELENCO_PROVIDER.map(p => `<option value="${p.id}" ${providerAI===p.id ? 'selected' : ''}>${p.label}</option>`).join('')}
            </select>
          </div>
        </div>

        ${blocchiProvider}

        <div class="settings-item">
          <div style="width:100%;display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap">
            <button class="btn btn-secondary" id="btn-testa-api">🔌 Testa connessioni</button>
            <button class="btn btn-primary" id="btn-salva-api">💾 Salva chiavi API</button>
          </div>
        </div>

        <!-- Risultati test connessione -->
        <div id="test-api-risultati" style="display:none">
          <div style="padding:12px 16px;border-top:1px solid var(--border)">
            <div style="font-size:.7rem;font-weight:700;text-transform:uppercase;
              letter-spacing:.08em;color:var(--text-muted);margin-bottom:10px">
              Risultati test
            </div>
            <div id="test-api-lista" style="display:flex;flex-direction:column;gap:8px"></div>
          </div>
        </div>
      </div>

      <div class="settings-section">
        <div class="settings-section-title" data-accordion="backup">💾 Backup e ripristino</div>

        <div class="settings-item">
          <div class="settings-item-icon">⏰</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Backup automatico</div>
            <div class="settings-item-desc">Notifica periodica di backup</div>
          </div>
          <div class="settings-item-ctrl">
            <select class="toolbar-select" id="sel-backup-freq" style="padding:6px 12px">
              <option value="0"  ${backupFreq==0  ? 'selected':''}>Disabilitato</option>
              <option value="1"  ${backupFreq==1  ? 'selected':''}>Ogni ora</option>
              <option value="6"  ${backupFreq==6  ? 'selected':''}>Ogni 6 ore</option>
              <option value="12" ${backupFreq==12 ? 'selected':''}>Ogni 12 ore</option>
              <option value="24" ${backupFreq==24 ? 'selected':''}>Ogni giorno</option>
              <option value="72" ${backupFreq==72 ? 'selected':''}>Ogni 3 giorni</option>
              <option value="168" ${backupFreq==168 ? 'selected':''}>Ogni 7 giorni</option>
            </select>
          </div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🤖</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Come si fa il backup</div>
            <div class="settings-item-desc"><strong>Avvisami</strong>: compare un banner e scarichi tu il file. <strong>Automatico</strong>: salva da solo le ultime 5 copie dentro l'app e, se scegli una cartella (solo PC con Chrome o Edge), anche un file JSON lì.</div>
          </div>
          <div class="settings-item-ctrl">
            <select class="toolbar-select" id="sel-backup-modo" style="padding:6px 12px">
              <option value="notifica" ${backupModo==='notifica' ? 'selected':''}>Avvisami</option>
              <option value="auto" ${backupModo==='auto' ? 'selected':''}>Automatico</option>
            </select>
          </div>
        </div>

        <div class="settings-item stack" id="backup-auto-box">
          <div class="settings-item-icon">📁</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Cartella e copie automatiche</div>
            <div class="settings-item-desc" id="backup-auto-stato">Carico…</div>
          </div>
          <div class="settings-item-ctrl">
            <button class="btn btn-secondary" id="btn-backup-cartella">📁 Scegli cartella</button>
            <button class="btn btn-ghost" id="btn-backup-scollega" hidden>Scollega</button>
            <button class="btn btn-primary" id="btn-backup-ora">💾 Salva ora</button>
          </div>
          <div id="backup-copie" class="backup-copie"></div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">📋</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Registro: giorni di conservazione</div>
            <div class="settings-item-desc">Gli eventi e le ultime modifiche più vecchi di questo tempo vengono eliminati da soli all'avvio dell'app. In ogni caso si tengono al massimo gli ultimi 1500 eventi. Il registro non contiene mai chiavi o password.</div>
          </div>
          <div class="settings-item-ctrl">
            <select class="toolbar-select" id="sel-registro-giorni" style="padding:6px 12px">
              ${[[7, '7 giorni'], [30, '30 giorni'], [90, '90 giorni'], [180, '180 giorni'], [365, '1 anno'], [0, 'Nessun limite di tempo']].map(([v, l]) => `<option value="${v}" ${registroGiorni == v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🗑️</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Cestino: giorni di conservazione</div>
            <div class="settings-item-desc">Gli elementi eliminati restano nel Cestino (menu a sinistra) per questo tempo, poi spariscono. Con Firebase collegato il cestino si sincronizza tra i dispositivi.</div>
          </div>
          <div class="settings-item-ctrl">
            <select class="toolbar-select" id="sel-cestino-giorni" style="padding:6px 12px">
              ${[[0, 'Disattivato (elimina subito)'], [7, '7 giorni'], [14, '14 giorni'], [30, '30 giorni'], [60, '60 giorni'], [90, '90 giorni']].map(([v, l]) => `<option value="${v}" ${cestinoGiorni == v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">📤</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Esporta tutto in JSON</div>
            <div class="settings-item-desc">Scarica un backup completo</div>
          </div>
          <div class="settings-item-ctrl">
            <button class="btn btn-secondary" id="btn-export">📤 Esporta</button>
          </div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">📥</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Importa JSON</div>
            <div class="settings-item-desc">Merge intelligente dei dati</div>
          </div>
          <div class="settings-item-ctrl">
            <button class="btn btn-secondary" id="btn-import">📥 Importa</button>
          </div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🔐</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Chiavi API cifrate</div>
            <div class="settings-item-desc">Salva o ripristina chiavi e indirizzi locali in un file protetto da password (AES-256)</div>
          </div>
          <div class="settings-item-ctrl">
            <button class="btn btn-secondary" id="btn-chiavi-esporta">🔐 Esporta</button>
            <button class="btn btn-secondary" id="btn-chiavi-importa">🔓 Importa</button>
          </div>
        </div>

        <div class="settings-blocco">
          <div class="settings-item settings-item-nobordo">
            <div class="settings-item-icon">📏</div>
            <div class="settings-item-info">
              <div class="settings-item-label">Dimensione dei dati</div>
              <div class="settings-item-desc">Quanto pesano ticket, appunti e chat su questo dispositivo</div>
            </div>
            <div class="settings-item-ctrl"><button class="btn btn-secondary" id="btn-dbsize">📏 Calcola</button><button class="btn btn-ghost" id="btn-dbsize-chiudi" hidden>✕ Chiudi</button></div>
          </div>
          <div id="dbsize-risultato" class="settings-risultato"></div>
        </div>

      </div>

      <div class="settings-section">
        <div class="settings-section-title" data-accordion="firebase">☁️ Sincronizzazione e spazio condiviso</div>

        <div class="settings-blocco">
          <div class="settings-item stack settings-item-nobordo">
            <div class="settings-item-icon">☁️</div>
            <div class="settings-item-info">
              <div class="settings-item-label">Sincronizzazione Firebase</div>
              <div class="settings-item-desc">Tiene allineati i tuoi dispositivi e, con lo spazio condiviso, permette di lavorare insieme ad altre persone. Lo Storico, la chat e le chiavi API restano solo su questo dispositivo.</div>
            </div>
            <div class="settings-item-ctrl">
              <button class="btn btn-primary" id="btn-sync-accedi">☁️ Accedi</button>
              <button class="btn btn-secondary" id="btn-sync-ora" hidden>🔄 Sincronizza ora</button>
              <button class="btn btn-secondary" id="btn-sync-spazio" hidden>👥 Spazio condiviso</button>
              <button class="btn btn-ghost" id="btn-sync-esci" hidden>Esci</button>
            </div>
          </div>
          <div id="sync-stato" class="settings-risultato"></div>
        </div>

      </div>

      <div class="settings-section">
        <div class="settings-section-title" data-accordion="ticket">🎫 Ticket: import, esportazioni e archivio</div>

        <div class="settings-item">
          <div class="settings-item-icon">🔄</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Stato in blocco (una tantum)</div>
            <div class="settings-item-desc">Ticket completati (casella spuntata in tabella) → Stato <strong>Completato</strong>; tutti gli altri → <strong>In lavorazione</strong>. Prima ti mostro quanti cambiano e ti chiedo di scaricare un backup.</div>
          </div>
          <div class="settings-item-ctrl"><button class="btn btn-secondary" id="btn-stato-blocco">🔄 Prepara</button></div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🧩</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Campi e valori</div>
            <div class="settings-item-desc">Correggi, unisci o elimina i valori dei campi a scelta (Vettore/Corriere, Stato, Priorità…) con la copia di sicurezza</div>
          </div>
          <div class="settings-item-ctrl"><button class="btn btn-secondary" id="btn-valori">🧩 Apri</button></div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🏛️</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Raccolte e progetti</div>
            <div class="settings-item-desc">Collega ogni raccolta a un macroprogetto o progetto (es. “Porrini” → “Porrini Moda e Casa”): tutti i suoi ticket ne fanno parte</div>
          </div>
          <div class="settings-item-ctrl"><button class="btn btn-secondary" id="btn-racc-prog">🏛️ Collega</button></div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🎫</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Mostra nelle viste</div>
            <div class="settings-item-desc">Cervello, Mappa, Albero e Tabella: scegli se vedere i ticket e/o i task (stessa scelta anche dentro ogni vista)</div>
          </div>
          <div class="settings-item-ctrl" id="set-mostra"></div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🔎</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Link tracking per vettore</div>
            <div class="settings-item-desc">Indirizzo di tracciamento di UPS, DHL, GLS… con il numero scritto nel ticket</div>
          </div>
          <div class="settings-item-ctrl"><button class="btn btn-secondary" id="btn-trk">🔎 Imposta</button></div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">📊</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Esporta i ticket in Excel</div>
            <div class="settings-item-desc">Tutti i ticket (Live e Storico) con tutti i campi, un foglio per raccolta</div>
          </div>
          <div class="settings-item-ctrl"><button class="btn btn-secondary" id="btn-excel">📊 Esporta</button></div>
        </div>

        <div class="settings-item">
          <div class="settings-item-icon">🗄️</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Storico (archivio locale)</div>
            <div class="settings-item-desc">Sposta i ticket chiusi da tempo fuori dal Live; restano sul dispositivo e si possono riportare indietro</div>
          </div>
          <div class="settings-item-ctrl" style="display:flex;gap:8px">
            <button class="btn btn-secondary" id="btn-archivia">Archivia…</button>
            <button class="btn btn-secondary" id="btn-storico">Apri</button>
          </div>
        </div>

      </div>

      <div class="settings-section">
        <div class="settings-section-title" data-accordion="obsolete">🕰️ Obsolete (da rimuovere)</div>
        <div class="settings-item stack settings-item-nobordo">
          <div class="settings-item-info"><div class="settings-item-desc">Funzioni che non dovresti più usare perché Groviglio ha preso il posto di AnyType. Funzionano ancora; tra qualche versione verranno tolte dal programma.</div></div>
        </div>
        <div class="settings-item">
          <div class="settings-item-icon">⬇️</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Importa da Anytype <span class="badge-obs">obsoleto</span></div>
            <div class="settings-item-desc">Legge i tuoi oggetti dall'app Anytype aperta su questo PC</div>
          </div>
          <div class="settings-item-ctrl">
            <button class="btn btn-secondary" id="btn-anytype">⬇️ Importa</button>
          </div>
        </div>

      </div>

      <div class="settings-section settings-pericolo">
        <div class="settings-section-title" data-accordion="pericolo">⚠️ Zona pericolosa</div>

        <div id="pericolo-gate" class="settings-item stack">
          <div class="settings-item-icon">🔒</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Area protetta</div>
            <div class="settings-item-desc">Qui c'è il reset del database: cancella tutto in modo irreversibile. Per sbloccare scrivi la parola <strong>PERICOLO</strong> e attendi 10 secondi.</div>
          </div>
          <div class="settings-item-ctrl">
            <input class="form-input" id="pericolo-parola" placeholder="Scrivi PERICOLO" autocomplete="off" style="max-width:200px">
            <button class="btn btn-secondary" id="btn-pericolo-sblocca">🔓 Sblocca</button>
            <span id="pericolo-attesa" class="rac-m-info"></span>
          </div>
        </div>
        <div id="pericolo-corpo" hidden>
        <div class="settings-item">
          <div class="settings-item-icon">🗑️</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Reset database</div>
            <div class="settings-item-desc" style="color:var(--danger)">
              Elimina tutti i dati — IRREVERSIBILE
            </div>
          </div>
          <div class="settings-item-ctrl">
            <button class="btn btn-danger" id="btn-reset">🗑️ Reset</button>
          </div>
        </div>
        </div>
      </div>

      <!-- Registro: ora è una voce a parte del menu -->
      <div class="settings-section">
        <div class="settings-section-title" data-accordion="registro">📋 Registro e diagnostica</div>
        <div class="settings-item">
          <div class="settings-item-icon">🩺</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Registro eventi, ultime modifiche e diagnostica</div>
            <div class="settings-item-desc">Errori, sincronizzazione, import e stato dell'app: ora in una voce del menu</div>
          </div>
          <div class="settings-item-ctrl"><button class="btn btn-secondary" id="btn-apri-registro">Apri</button></div>
        </div>
      </div>

      <!-- Help -->
      <div class="settings-section">
        <div class="settings-section-title" data-accordion="help">❓ Come funziona Groviglio</div>
        <div style="padding:16px;display:flex;flex-direction:column;gap:20px">

          <!-- AI: Groq e locale -->
          <div>
            <div style="font-size:.72rem;font-weight:700;color:var(--accent-text);
              text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">
              🤖 AI gratuita e AI locale
            </div>
            <div style="font-size:.78rem;color:var(--text-secondary);line-height:1.7">
              <strong style="color:var(--text-primary)">Groq (gratis):</strong> il modello consigliato è <code>openai/gpt-oss-120b</code> (il vecchio Llama 3.3 non è più disponibile gratis). Crea una chiave su console.groq.com, incollala in Impostazioni → Intelligenza Artificiale e premi "Aggiorna modelli".<br>
              <strong style="color:var(--text-primary)">AI locale (Ollama):</strong> funziona solo sul PC dove gira Ollama.
              1) Avvia Ollama (si apre da solo dopo l'installazione, oppure scrivi <code>ollama serve</code>).
              2) Per vedere i modelli installati scrivi <code>ollama list</code>; per vedere quello in uso <code>ollama ps</code>.
              3) Per permettere a Groviglio di parlargli imposta la variabile <code>OLLAMA_ORIGINS</code> al valore
              <code>https://alby210amrg.github.io</code> e riavvia Ollama.
              4) In Groviglio scegli "Locale (Ollama)" e premi "Aggiorna modelli".
            </div>
          </div>

          <!-- Gerarchia -->
          <div>
            <div style="font-size:.72rem;font-weight:700;color:var(--accent-text);
              text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">
              🏗️ Struttura degli elementi
            </div>
            <div style="background:var(--surface-2);border-radius:var(--radius-md);
              padding:14px;font-family:var(--font-mono);font-size:.72rem;
              color:var(--text-secondary);line-height:2">
              <span style="color:var(--type-progetto)">📁 Macroprogetto</span>
              <span style="color:var(--text-muted)"> (es. Lavoro, Domotica)</span><br>
              &nbsp;&nbsp;<span style="color:var(--text-muted)">└──</span>
              <span style="color:var(--type-progetto)">📁 Progetto</span>
              <span style="color:var(--text-muted)"> (es. Channel Engine)</span><br>
              &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;
              <span style="color:var(--text-muted)">├──</span>
              <span style="color:var(--type-nota)">📝 Nota</span>
              <span style="color:var(--text-muted)"> (testo in Markdown)</span><br>
              &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;
              <span style="color:var(--text-muted)">├──</span>
              <span style="color:var(--type-task)">✅ Task</span>
              <span style="color:var(--text-muted)"> (da fare / in corso / fatto)</span><br>
              &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;
              <span style="color:var(--text-muted)">└──</span>
              <span style="color:var(--type-idea)">💡 Idea</span>
              <span style="color:var(--text-muted)"> (bozza → sviluppo → realizzata)</span>
            </div>
            <div style="font-size:.72rem;color:var(--text-muted);margin-top:8px;line-height:1.6">
              Per assegnare un genitore: apri o crea un elemento → campo <strong style="color:var(--text-primary)">Genitore</strong> → cerca e seleziona.
            </div>
          </div>

          <!-- Viste -->
          <div>
            <div style="font-size:.72rem;font-weight:700;color:var(--accent-orange);
              text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">
              👁️ Le 5 viste disponibili
            </div>
            <div style="display:flex;flex-direction:column;gap:6px">
              ${[
                ['≡', 'Elenco', 'Card filtrabili per tipo, priorità, tag. Ricerca istantanea.'],
                ['⬡', 'Grafo', 'Mappa visiva. Archi blu = gerarchia. Tratteggiati = collegamento libero.'],
                ['🌳', 'Albero', 'Gerarchia collassabile. Trascina per spostare gli elementi.'],
                ['📊', 'Tabella', 'Foglio ordinabile con colonne Macro → Progetto → Elemento.'],
                ['💬', 'Chat AI', 'Chiedi all\'AI di analizzare, riassumere o creare note.'],
              ].map(([icon, nome, desc]) => `
                <div style="display:flex;gap:10px;align-items:flex-start;
                  padding:8px;background:var(--surface-2);border-radius:var(--radius-sm)">
                  <span style="font-size:1rem;width:22px;text-align:center;flex-shrink:0">${icon}</span>
                  <div>
                    <div style="font-size:.78rem;font-weight:700;color:var(--text-primary)">${nome}</div>
                    <div style="font-size:.7rem;color:var(--text-muted);margin-top:1px">${desc}</div>
                  </div>
                </div>`).join('')}
            </div>
          </div>

          <!-- AI -->
          <div>
            <div style="font-size:.72rem;font-weight:700;color:var(--type-task);
              text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">
              🤖 Chat AI — come si usa
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;font-size:.75rem;
              color:var(--text-secondary);line-height:1.7">
              <div>1️⃣ Vai in <strong style="color:var(--text-primary)">Impostazioni → AI</strong> e incolla la tua chiave API</div>
              <div>2️⃣ Scegli il provider: <strong>Claude</strong> (Anthropic), <strong>Gemini</strong> (Google), <strong>ChatGPT</strong> (OpenAI), <strong>Groq</strong> (gratis) o <strong>Locale</strong> (Ollama)</div>
              <div>3️⃣ Premi <strong style="color:var(--text-primary)">🔌 Testa connessioni</strong> per verificare</div>
              <div>4️⃣ Apri la <strong style="color:var(--text-primary)">Chat AI</strong> → pannello 📋 per selezionare le note come contesto</div>
              <div>5️⃣ Nell\'editor Markdown usa <strong style="color:var(--accent-orange)">✨ AI</strong> per formattare il testo</div>
            </div>
          </div>

          <!-- Backup -->
          <div>
            <div style="font-size:.72rem;font-weight:700;color:var(--success);
              text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">
              💾 Backup — cosa sapere
            </div>
            <div style="display:flex;flex-direction:column;gap:6px">
              ${[
                ['✅', 'I dati sono salvati localmente nel tuo browser (IndexedDB). Nessun server.'],
                ['✅', 'Fai Export JSON regolarmente: Impostazioni → Esporta. È il tuo backup principale.'],
                ['✅', 'L\'app mostra una notifica automatica per ricordartelo.'],
                ['⚠️', 'Se cancelli i dati del browser o usi "Clear site data" perdi tutto. Esporta prima.'],
                ['⚠️', 'Ogni dispositivo ha il suo database. Per sincronizzare usa Export → Import su altro dispositivo.'],
              ].map(([ico, txt]) => `
                <div style="display:flex;gap:8px;font-size:.72rem;
                  color:var(--text-secondary);line-height:1.5">
                  <span style="flex-shrink:0">${ico}</span>
                  <span>${txt}</span>
                </div>`).join('')}
            </div>
          </div>

          <!-- Aggiornamenti -->
          <div>
            <div style="font-size:.72rem;font-weight:700;color:var(--text-muted);
              text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">
              🔄 Aggiornamenti
            </div>
            <div style="font-size:.72rem;color:var(--text-secondary);line-height:1.7">
              L\'app controlla automaticamente gli aggiornamenti da GitHub.<br>
              Quando appare il banner <strong style="color:var(--text-primary)">🚀 Aggiornamento disponibile</strong>
              → esporta i dati → premi <strong>Aggiorna</strong>.<br><br>
              Se l\'app non dovesse partire dopo un aggiornamento:
              usa il pulsante <strong style="color:var(--accent-orange)">💾 Esporta tutti i dati</strong>
              nella schermata di recupero automatica, poi clicca <strong>Applica aggiornamento</strong>.
              I dati non vengono mai cancellati dall\'aggiornamento.
            </div>
          </div>

        </div>
      </div>

      <!-- Info -->
      <div class="settings-section">
        <div class="settings-section-title" data-accordion="info">ℹ️ Informazioni</div>
        <div class="settings-item">
          <div class="settings-item-icon">🦊</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Groviglio</div>
            <div class="settings-item-desc">Versione ${VERSIONE_LOCALE} · Beta</div>
          </div>
          <div class="settings-item-ctrl">
            <a href="https://github.com/Alby210AMRG/groviglio"
              target="_blank" class="btn btn-ghost" style="font-size:.72rem">
              GitHub ↗
            </a>
          </div>
        </div>
        <div class="settings-item">
          <div class="settings-item-icon">📊</div>
          <div class="settings-item-info">
            <div class="settings-item-label">Database</div>
            <div class="settings-item-desc" id="db-stats">Caricamento…</div>
          </div>
        </div>
      </div>
    </div>`;

  // Carica stats DB
  contaElementi().then(c => {
    const el = document.getElementById('db-stats');
    if (el) el.textContent =
      `${c.totale} totali · ${c.macroprogetto||0} macro · ${c.nota} note · ${c.idea} idee · ${c.progetto} progetti · ${c.task} task`;
  });

  // Wiring impostazioni
  setupImpostazioniListeners();

  // ── Accordion: sezioni collassabili ───────────────────────
  initAccordion();
}

function initAccordion() {
  document.querySelectorAll('.settings-section-title[data-accordion]').forEach(header => {
    const key     = header.dataset.accordion;
    const section = header.closest('.settings-section');
    if (!section) return;
    // Titolo in chiaro + riga di riepilogo a destra (stile gestionale)
    const SOTTO = { aspetto: 'Tema, carattere, logo, Tic', ai: 'Assistente e chiavi', backup: 'Copie e ripristino', firebase: 'Account e condivisione', ticket: 'Raccolte, campi, import, export', obsolete: 'AnyType', pericolo: 'Cancellazioni e reset', registro: 'Registro e diagnosi', help: 'Guida rapida', info: 'Versione e novità' };
    if (SOTTO[key] && !header.querySelector('.set-sub')) header.insertAdjacentHTML('beforeend', `<span class="set-sub">${SOTTO[key]}</span>`);

    // Target: TUTTI i figli della section tranne il titolo stesso
    // Funziona indipendentemente dalla struttura interna (settings-item, divs, ecc.)
    const children = Array.from(section.children).filter(c => c !== header);
    if (!children.length) return;

    // Tutte le sezioni chiuse di default
    children.forEach(c => { c.style.display = 'none'; });
    header.classList.add('acc-closed');

    header.style.cursor = 'pointer';

    header.addEventListener('click', (e) => {
      // Ignora click su bottoni interni (es. copia/cancella log)
      if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;

      const isClosed = header.classList.contains('acc-closed');
      children.forEach(c => { c.style.display = isClosed ? '' : 'none'; });
      header.classList.toggle('acc-closed', !isClosed);
    });
  });
}

function setupImpostazioniListeners() {
  // Nome utente (autore delle note)
  const inNome = document.getElementById('input-nome-utente');
  if (inNome) {
    getImpostazione('nomeUtente', '').then(v => { inNome.value = v || ''; });
    inNome.addEventListener('change', async () => { await setImpostazione('nomeUtente', inNome.value.trim()); (await import('./raccolte.js')).reimpostaNomeUtente(); mostraToast('👤 Nome salvato', 'success'); });
  }

  // Logo stagionale
  document.getElementById('chk-tic')?.addEventListener('change', async e => { (await import('./tic.js')).mostraTic(e.target.checked); });
  document.getElementById('sel-logo')?.addEventListener('change', async e => {
    await (await import('./logo.js')).setLogoModo(e.target.value);
    mostraToast('Logo aggiornato', 'info');
  });

  // Tema
  document.querySelectorAll('.theme-opt').forEach(opt => {
    opt.addEventListener('click', async () => {
      const tema = opt.dataset.theme;
      document.querySelectorAll('.theme-opt').forEach(o => o.classList.remove('active'));
      opt.classList.add('active');
      await setImpostazione('tema', tema);
      applicaTema(tema);
    });
  });

  // Font size
  ['1x','2x'].forEach(size => {
    document.getElementById(`btn-font-${size}`)?.addEventListener('click', async () => {
      await setImpostazione('fontSize', size);
      applicaFontSize(size);
      document.querySelectorAll('[data-fontsize]').forEach(b => {
        b.classList.toggle('btn-primary', b.dataset.fontsize === size);
        b.classList.toggle('btn-secondary', b.dataset.fontsize !== size);
      });
    });
  });

  // Provider AI attivo
  document.getElementById('sel-provider')?.addEventListener('change', async (e) => {
    const id = providerValido(e.target.value);
    await setImpostazione('providerAI', id);
    setProvider(id);
    mostraToast(`Provider impostato: ${PROVIDERS[id].label}`, 'info');
  });

  // Salva chiavi e indirizzo locale scritti nei campi (solo se compilati)
  async function salvaCampiAI() {
    for (const p of ELENCO_PROVIDER) {
      if (p.serveChiave) {
        const v = document.getElementById(`inp-key-${p.id}`)?.value.trim();
        if (v) await setImpostazione(p.chiaveSetting, v);
      }
    }
    const url = document.getElementById('inp-url-locale')?.value.trim();
    if (url) await setImpostazione(PROVIDERS.locale.urlSetting, url.replace(/\/+$/, ''));
  }

  // Scelta modello e "Aggiorna modelli" per ogni provider
  ELENCO_PROVIDER.forEach(p => {
    document.getElementById(`sel-model-${p.id}`)?.addEventListener('change', async (e) => {
      if (!e.target.value) return;
      await setModello(p.id, e.target.value);
      mostraToast(`Modello ${p.label}: ${e.target.value}`, 'info');
    });

    document.getElementById(`btn-modelli-${p.id}`)?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const testoOrig = btn.textContent;
      btn.disabled = true;
      btn.textContent = '🔄 Cerco...';
      try {
        await salvaCampiAI();
        const { elenco, cambiato } = await aggiornaModelli(p.id);
        const sel = document.getElementById(`sel-model-${p.id}`);
        const scelto = await getModello(p.id);
        if (sel) {
          sel.innerHTML = elenco.map(m =>
            `<option value="${escAttr(m.id)}" ${m.id === scelto ? 'selected' : ''}>${escAttr(m.label)}</option>`).join('');
        }
        log(`Modelli ${p.label} aggiornati (${elenco.length})`, 'ai');
        mostraToast(cambiato
          ? `${elenco.length} modelli. Il vecchio modello non c'è più: ora uso ${cambiato}`
          : `✅ ${elenco.length} modelli disponibili per ${p.label}`, cambiato ? 'warning' : 'success');
      } catch (err) {
        mostraToast(`❌ ${p.label}: ${err.message}`, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = testoOrig;
      }
    });
  });

  // Test connessioni AI
  document.getElementById('btn-testa-api')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-testa-api');
    const risultatiDiv = document.getElementById('test-api-risultati');
    const lista = document.getElementById('test-api-lista');
    if (!btn || !lista) return;

    await salvaCampiAI();

    btn.disabled = true;
    btn.textContent = '🔄 Testo...';
    risultatiDiv.style.display = '';

    lista.innerHTML = ELENCO_PROVIDER.map(p => `
      <div id="test-row-${p.id}" style="display:flex;align-items:center;gap:10px;
        padding:8px 0;border-bottom:1px solid var(--border)">
        <span style="font-size:1rem">${p.avatar}</span>
        <span style="font-size:.82rem;font-weight:600;color:var(--text-primary);flex:1">${p.label}</span>
        <div class="loading-spinner"></div>
      </div>`).join('');

    const risultati = await testaConnessioni();
    log('Test connessioni AI completato', 'sistema');

    for (const [id, res] of Object.entries(risultati)) {
      const p = PROVIDERS[id];
      const row = document.getElementById(`test-row-${id}`);
      if (!row) continue;
      const colore = res.ok ? 'var(--success)' : 'var(--danger)';
      row.innerHTML = `
        <span style="font-size:1rem">${p.avatar}</span>
        <span style="font-size:.82rem;font-weight:600;color:var(--text-primary);flex:1">${p.label}</span>
        <span style="font-size:.75rem;color:${colore};font-weight:600;text-align:right;max-width:60%">
          ${res.ok ? '✅' : '❌'} ${escAttr(res.msg)}
        </span>`;
    }

    btn.disabled = false;
    btn.textContent = '🔌 Testa connessioni';
  });

  // Salva chiavi API
  document.getElementById('btn-salva-api')?.addEventListener('click', async () => {
    await salvaCampiAI();
    mostraToast('✅ Impostazioni AI salvate', 'success');
  });

  // Cestino: giorni di conservazione
  document.getElementById('sel-ai-ticket')?.addEventListener('change', async e => {
    await setImpostazione('aiTicketGiorni', parseInt(e.target.value));
    mostraToast('Ticket visibili all\'AI aggiornati', 'info');
  });
  document.getElementById('sel-registro-giorni')?.addEventListener('change', async e => {
    await (await import('./logger.js')).setRegistroGiorni(parseInt(e.target.value));
    mostraToast('Conservazione del registro aggiornata', 'info');
  });
  document.getElementById('sel-cestino-giorni')?.addEventListener('change', async e => {
    await setImpostazione('cestinoGiorni', parseInt(e.target.value));
    mostraToast('Conservazione del cestino aggiornata', 'info');
  });
  // Backup: modalità, cartella, copie interne
  document.getElementById('sel-backup-modo')?.addEventListener('change', async e => {
    await (await import('./backup.js')).setModoBackup(e.target.value);
    mostraToast(e.target.value === 'auto' ? 'Backup automatico attivo: prima copia fatta' : 'Backup con avviso', 'info');
    if (typeof disegnaBackupAuto === 'function') disegnaBackupAuto();
  });
  const bk = () => import('./backup.js');
  const disegnaBackupAuto = async () => {
    const box = document.getElementById('backup-auto-stato'); if (!box) return;
    const m = await bk(); const c = await m.statoCartella(); const copie = await m.elencoCopie();
    const ultima = await getImpostazione('backupUltimaVolta', null);
    const txt = { 'non-supportata': 'Cartella non disponibile su questo dispositivo (serve Chrome o Edge su PC): restano le copie interne.', nessuna: 'Nessuna cartella scelta: il backup automatico tiene solo le copie interne.', ok: `Cartella: <strong>${c.nome}</strong> (accesso attivo).`, 'serve-permesso': `Cartella: <strong>${c.nome}</strong>. Il browser chiede di riconfermare l'accesso al prossimo backup.` }[c.stato];
    box.innerHTML = `${txt}<br>Ultimo backup: ${ultima ? new Date(ultima).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : 'mai'}.`;
    document.getElementById('btn-backup-cartella').hidden = c.stato === 'non-supportata';
    document.getElementById('btn-backup-cartella').textContent = c.stato === 'nessuna' ? '📁 Scegli cartella' : '📁 Cambia cartella';
    document.getElementById('btn-backup-scollega').hidden = !['ok', 'serve-permesso'].includes(c.stato);
    document.getElementById('backup-copie').innerHTML = copie.length
      ? `<div class="rac-m-info">Copie interne (ultime ${copie.length}):</div>` + copie.map(x => `<div class="backup-copia"><span>${new Date(x.id).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })} · ${x.n} elementi · ${(x.byte / 1048576).toFixed(2)} MB</span><button class="btn btn-ghost" data-copia="${x.id}">⬇ Scarica</button></div>`).join('')
      : '<div class="rac-m-info">Nessuna copia interna ancora.</div>';
    document.querySelectorAll('[data-copia]').forEach(b => b.addEventListener('click', async () => (await bk()).scaricaCopia(b.dataset.copia)));
  };
  disegnaBackupAuto();
  document.getElementById('btn-backup-cartella')?.addEventListener('click', async () => {
    try { const n = await (await bk()).scegliCartella(); mostraToast(`📁 Cartella “${n}” collegata`, 'success'); } catch (e) { if (e.name !== 'AbortError') mostraToast('❌ ' + e.message, 'error'); }
    disegnaBackupAuto();
  });
  document.getElementById('btn-backup-scollega')?.addEventListener('click', async () => { await (await bk()).scollegaCartella(); disegnaBackupAuto(); });
  document.getElementById('btn-backup-ora')?.addEventListener('click', async e => {
    const bt = e.currentTarget; bt.disabled = true;
    try {
      const m = await bk(); let es = await m.backupAutomaticoOra();
      if (es.cartella === 'serve-permesso' && await m.riautorizzaCartella()) es = await m.backupAutomaticoOra();
      mostraToast(es.cartella === 'scritta' ? `✅ Salvato: copia interna e cartella “${es.nomeCartella}”` : es.cartella === 'errore' ? '⚠️ Copia interna ok, cartella non riuscita: ' + es.errore : '✅ Copia interna salvata', es.cartella === 'errore' ? 'error' : 'success');
    } catch (err) { mostraToast('❌ ' + err.message, 'error'); }
    bt.disabled = false; disegnaBackupAuto();
  });
  // Stato in blocco
  document.getElementById('btn-stato-blocco')?.addEventListener('click', async e => {
    const bt = e.currentTarget; bt.disabled = true;
    try {
      const r = await import('./raccolte.js'); const a = await r.anteprimaStatoBlocco();
      if (!a.daCambiare) { alert('Nessun ticket da cambiare: lo Stato è già coerente con “OK?”.' + (a.note.length ? '\n\n' + a.note.join('\n') : '')); return; }
      if (!confirm(`Stato in blocco\n\n• ${a.completati} ticket completati → Completato\n   es. ${a.esC.join(', ') || '—'}\n• ${a.lavorazione} ticket non completati → In lavorazione\n   es. ${a.esL.join(', ') || '—'}\n• ${a.daCambiare} ticket cambieranno davvero\n${a.note.length ? '\n' + a.note.join('\n') + '\n' : ''}\nControlla che i numeri e gli esempi siano giusti. Continuando scarico prima un backup completo. Proseguire?`)) return;
      const m = await import('./backup.js'); const es = await m.backupAutomaticoOra();
      const copie = await m.elencoCopie(); if (copie[0]) await m.scaricaCopia(copie[0].id);
      const n = await r.applicaStatoBlocco();
      mostraToast(`✅ Stato aggiornato su ${n} ticket (backup scaricato)`, 'success');
    } catch (err) { mostraToast('❌ ' + err.message, 'error'); }
    bt.disabled = false;
  });

  // Backup frequenza
  document.getElementById('sel-backup-freq')?.addEventListener('change', async (e) => {
    await setFrequenzaBackup(parseInt(e.target.value));
    mostraToast('Frequenza backup aggiornata', 'info');
    (await import('./logger.js')).log(`Impostazione: backup ogni ${e.target.value === '0' ? '— (disattivato)' : e.target.value + ' ore'}`, 'sistema');
  });

  // Export / Import
  document.getElementById('btn-export')?.addEventListener('click', async () => { await esportaJSON(); (await import('./logger.js')).log('Esportazione JSON completa', 'backup'); });
  document.getElementById('btn-import')?.addEventListener('click', async () => { await importaJSON(); (await import('./logger.js')).log('Importazione JSON avviata', 'import'); });
  document.getElementById('btn-anytype')?.addEventListener('click', () => apriImportAnytype());
  document.getElementById('btn-archivia')?.addEventListener('click', async () => (await import('./storico.js')).apriArchivia());
  document.getElementById('btn-storico')?.addEventListener('click', async () => (await import('./storico.js')).apriStorico());
  document.getElementById('btn-sync-spazio')?.addEventListener('click', async () => (await import('./sync.js')).apriSpazio());
  document.getElementById('btn-sync-accedi')?.addEventListener('click', async () => (await import('./sync.js')).apriAccesso());
  document.getElementById('btn-sync-ora')?.addEventListener('click', async (e) => {
    const sy = await import('./sync.js'); e.target.disabled = true;
    try { const r = await sy.sincronizza(); mostraToast(r ? `☁️ Fatto: ${r.scaricati} scaricati, ${r.inviati} inviati, ${r.eliminati} eliminati` : 'Nessuna rete o sincronizzazione già in corso', 'info'); }
    catch (err) { mostraToast('❌ ' + err.message, 'error'); }
    e.target.disabled = false;
  });
  document.getElementById('btn-sync-esci')?.addEventListener('click', async () => { if (confirm('Scollegare questo dispositivo da Firebase? I dati locali restano.')) (await import('./sync.js')).esci(); });
  import('./sync.js').then(m => m.aggiornaRiquadroSync());
  document.getElementById('btn-excel')?.addEventListener('click', async () => {
    try { const n = await (await import('./exportexcel.js')).esportaExcel(); mostraToast(`📊 Esportati ${n} ticket in Excel`, 'success'); }
    catch (err) { mostraToast('❌ Esportazione non riuscita: ' + err.message, 'error'); }
  });
  document.getElementById('btn-chiavi-esporta')?.addEventListener('click', async () => { (await import('./logger.js')).log('Esportazione chiavi API cifrate (nessun valore nel registro)', 'backup'); (await import('./cifratura.js')).esportaChiaviCifrate(); });
  document.getElementById('btn-chiavi-importa')?.addEventListener('click', async () => { (await import('./logger.js')).log('Importazione chiavi API cifrate', 'import'); (await import('./cifratura.js')).importaChiaviCifrate(); });
  document.getElementById('btn-valori')?.addEventListener('click', async () => (await import('./raccolte.js')).apriConfiguratoreValori());
  document.getElementById('btn-racc-prog')?.addEventListener('click', () => apriRaccolteProgetti());
  disegnaSpunte(document.getElementById('set-mostra'));
  document.getElementById('btn-trk')?.addEventListener('click', async () => (await import('./raccolte.js')).apriLinkTracking());
  // Zona pericolosa: serve scrivere la parola e aspettare 10 secondi; poi si richiude da sola dopo 1 minuto
  document.getElementById('btn-pericolo-sblocca')?.addEventListener('click', (e) => {
    const bt = e.currentTarget, parola = document.getElementById('pericolo-parola'), info = document.getElementById('pericolo-attesa');
    if (parola.value.trim().toUpperCase() !== 'PERICOLO') { info.textContent = '⚠️ Parola non corretta'; return; }
    bt.disabled = true; parola.disabled = true; let n = 10;
    const giro = setInterval(() => {
      if (!document.getElementById('pericolo-gate')) { clearInterval(giro); return; }   // ho lasciato la pagina
      if (--n > 0) { info.textContent = `⏳ Attendi ${n} secondi…`; return; }
      clearInterval(giro); info.textContent = '';
      document.getElementById('pericolo-gate').hidden = true; document.getElementById('pericolo-corpo').hidden = false;
      setTimeout(() => { const g = document.getElementById('pericolo-gate'); if (g) { g.hidden = false; document.getElementById('pericolo-corpo').hidden = true; bt.disabled = false; parola.disabled = false; parola.value = ''; } }, 60000);
    }, 1000);
    info.textContent = `⏳ Attendi ${n} secondi…`;
  });
  document.getElementById('btn-dbsize')?.addEventListener('click', async (e) => {
    const bt = e.currentTarget, box = document.getElementById('dbsize-risultato'), chiudi = document.getElementById('btn-dbsize-chiudi');
    bt.disabled = true; box.textContent = 'Calcolo…'; chiudi.hidden = false;
    try { const { calcolaDimensioni, htmlDimensioni } = await import('./dbsize.js'); box.innerHTML = htmlDimensioni(await calcolaDimensioni()); }
    catch (err) { box.textContent = 'Non riesco a calcolare: ' + err.message; }
    bt.disabled = false; bt.textContent = '🔄 Ricalcola';
  });
  document.getElementById('btn-dbsize-chiudi')?.addEventListener('click', (e) => {
    document.getElementById('dbsize-risultato').innerHTML = ''; e.currentTarget.hidden = true;
    document.getElementById('btn-dbsize').textContent = '📏 Calcola';
  });

  document.getElementById('btn-apri-registro')?.addEventListener('click', () => navigaA('registro'));

  // Reset
  document.getElementById('btn-reset')?.addEventListener('click', async () => {
    const confA = confirm('⚠️ Sei sicuro di voler cancellare TUTTI i dati?\n\nQuesta azione è IRREVERSIBILE.');
    if (!confA) return;
    const confB = prompt('Scrivi CANCELLA per confermare:');
    if (confB?.toUpperCase() !== 'CANCELLA') {
      mostraToast('Reset annullato', 'info');
      return;
    }

    (await import('./logger.js')).log('Database resettato dall\'utente', 'sistema');
    await resetDB();
    stato.elementi = [];
    mostraToast('🗑️ Database resettato', 'warning');
    setTimeout(() => window.location.reload(), 1500);
  });
}

/* ═══════════════════════════════════════════════════════════
   TEMA & FONT
═══════════════════════════════════════════════════════════ */
async function applicaTema(tema) {
  let predefinito = 'dark';
  try { predefinito = localStorage.getItem('groviglio-tema') || 'dark'; } catch (e) { /* ignoro */ }
  const salvato = tema || await getImpostazione('tema', predefinito);
  // I vecchi temi (dracula) diventano il tema scuro Bee
  const t = salvato === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-bs-theme', t);
  // Copia nel localStorage: lo legge lo script nel <head> per evitare il lampo all'avvio
  try { localStorage.setItem('groviglio-tema', t); } catch (e) { /* storage bloccato: ignoro */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'light' ? '#F6F8FB' : '#182433');
  // Il grafo legge i colori dalle variabili CSS: lo ridisegno
  document.dispatchEvent(new CustomEvent('groviglio:tema', { detail: t }));
}

async function applicaFontSize(size) {
  const s = size || await getImpostazione('fontSize', '1x');
  document.documentElement.setAttribute('data-fontsize', s);
}

/* ═══════════════════════════════════════════════════════════
   SIDEBAR
═══════════════════════════════════════════════════════════ */
function setupSidebar() {
  const menuBtn = document.querySelector('.topbar-menu-btn');
  const overlay = document.querySelector('.sidebar-overlay');
  const sidebar  = document.getElementById('sidebar');

  const app = document.getElementById('app');
  // Descrizione al passaggio del mouse quando il menu è ridotto
  document.querySelectorAll('#sidebar .nav-item, #sidebar .btn-crea').forEach(b => { if (!b.title) b.title = b.textContent.replace(/\s+/g, ' ').replace(/\d+$/, '').trim(); });
  // Ricorda se il menu era chiuso (solo desktop)
  try { if (localStorage.getItem('groviglio_menu_chiuso') === '1') app?.classList.add('menu-chiuso'); } catch {}
  // Menu ridotto: si apre solo mentre il mouse è sopra (classe .aperto gestita qui)
  let bloccaApertura = false;
  sidebar?.addEventListener('mouseenter', () => { if (app?.classList.contains('menu-chiuso') && !bloccaApertura) sidebar.classList.add('aperto'); });
  sidebar?.addEventListener('mouseleave', () => { sidebar.classList.remove('aperto'); bloccaApertura = false; });
  document.getElementById('btn-toggle-menu')?.addEventListener('click', () => {
    const chiuso = app?.classList.toggle('menu-chiuso');
    if (chiuso) { sidebar?.classList.remove('aperto'); bloccaApertura = true; } // si richiude subito, anche se il mouse è ancora sopra
    try { localStorage.setItem('groviglio_menu_chiuso', chiuso ? '1' : '0'); } catch {}
  });
  menuBtn?.addEventListener('click', () => {
    sidebar?.classList.add('mobile-open');
    overlay?.classList.add('visible');
  });

  overlay?.addEventListener('click', chiudiSidebarMobile);

  // Bottone crea sidebar
  document.getElementById('btn-crea-sidebar')?.addEventListener('click', () => {
    apriBottomSheetCrea();
    chiudiSidebarMobile();
  });

  // Modal "Cosa vuoi creare?": i pulsanti sono generati in apriBottomSheetCrea()
}

document.addEventListener('storico-cambiato', async () => { try { stato.elementi = await getElementi(); await aggiornaBadgeSidebar(); if (stato.vistaAttiva === 'dashboard') renderDashboard(); else if (stato.vistaAttiva === 'raccolte') renderRaccolte(); else if (stato.vistaAttiva === 'grafo') aggiornaGrafo(await elementiPerMappa()); } catch {} });

function chiudiSidebarMobile() {
  document.getElementById('sidebar')?.classList.remove('mobile-open');
  document.querySelector('.sidebar-overlay')?.classList.remove('visible');
}

/* ═══════════════════════════════════════════════════════════
   BADGE SIDEBAR
═══════════════════════════════════════════════════════════ */
async function aggiornaBadgeSidebar() {
  const c = await contaElementi();
  const badgeMap = {
    'badge-totale':        c.totale,
    'badge-macroprogetto': c.macroprogetto || 0,
    'badge-nota':          c.nota,
    'badge-idea':          c.idea,
    'badge-progetto':      c.progetto,
    'badge-task':          c.task,
  };
  Object.entries(badgeMap).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  });
}

/* ═══════════════════════════════════════════════════════════
   TOAST
═══════════════════════════════════════════════════════════ */
export function mostraToast(messaggio, tipo = 'info', durata = 3000) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${tipo}`;
  toast.textContent = messaggio;

  container.appendChild(toast);

  const rimuovi = () => {
    toast.classList.add('removing');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
    setTimeout(() => toast.remove(), 400);
  };

  setTimeout(rimuovi, durata);
  toast.addEventListener('click', rimuovi);
}

/* ═══════════════════════════════════════════════════════════
   LIGHTBOX
═══════════════════════════════════════════════════════════ */
function apriLightbox(src) {
  const lb = document.getElementById('lightbox');
  if (!lb) return;
  lb.querySelector('img').src = src;
  lb.classList.add('open');
  lb.querySelector('.lightbox-close').onclick = () => lb.classList.remove('open');
  lb.onclick = (e) => { if (e.target === lb) lb.classList.remove('open'); };
}

/* ═══════════════════════════════════════════════════════════
   MODALS CHIUSURA
═══════════════════════════════════════════════════════════ */
function setupToast() {
  // Chiudi modal su click overlay
  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.remove('open');
    });
  });

  document.querySelectorAll('.modal-close').forEach(btn => {
    btn.addEventListener('click', () => {
      btn.closest('.modal-overlay')?.classList.remove('open');
    });
  });
}

/* ═══════════════════════════════════════════════════════════
   UTILITÀ
═══════════════════════════════════════════════════════════ */
function tipoIcon(tipo) {
  return { macroprogetto:'🏛️', nota: '📝', idea: '💡', progetto: '📁', task: '✅' }[tipo] || '📄';
}

function tipoColore(tipo) {
  // Colori dal tema attivo (variabili CSS --type-*)
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--type-${tipo}`).trim();
  return v || getComputedStyle(document.documentElement).getPropertyValue('--type-nota').trim() || '#4DA3FF';
}

function escapeHTML(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function dataRelativa(isoStr) {
  if (!isoStr) return '—';
  const diff = Date.now() - new Date(isoStr).getTime();
  const min  = Math.floor(diff / 60000);
  if (min < 1)   return 'ora';
  if (min < 60)  return `${min}m fa`;
  const ore = Math.floor(min / 60);
  if (ore < 24)  return `${ore}h fa`;
  const gg  = Math.floor(ore / 24);
  if (gg  < 7)   return `${gg}g fa`;
  const sett = Math.floor(gg / 7);
  if (sett < 5)  return `${sett} sett. fa`;
  const mesi = Math.floor(gg / 30);
  if (mesi < 12) return `${mesi} mesi fa`;
  return `${Math.floor(mesi / 12)} anni fa`;
}

// Esponi metodi pubblici
window.UI = { apriModalNuovo, apriDettaglio, navigaA };

/* Escape HTML minimale per i risultati di ricerca */
function escapeHtmlRic(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
