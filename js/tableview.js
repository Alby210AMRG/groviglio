/* ============================================================
   Groviglio – tableview.js v1.1.0
   Vista Tabella con gerarchia Macro → Progetto → Elemento
   ============================================================ */

import { elementiGerarchia, filtraMostra, leggiMostra, disegnaSpunte } from './gerarchia.js';
import { getIcona } from './icons.js';

const TIPO_COLORI = {
  nota:     'var(--type-nota)',
  idea:     'var(--type-idea)',
  progetto: 'var(--type-progetto)',
  task:     'var(--type-task)',
  ticket:   'var(--type-ticket, #f59e0b)',
};

let _sortCol   = 'updatedAt';
let _sortDir   = 'desc';
let _filtroTipo = '';
let _filtroMacro = '';
let _callbacks = {};
const _sel = new Set();   // righe spuntate per «Assegna al progetto»

export function initTableView(callbacks) { _callbacks = callbacks; }

export async function renderTabella() {
  const container = document.getElementById('tabella-container');
  if (!container) return;

  const tutti0 = await elementiGerarchia();
  const mappa = Object.fromEntries(tutti0.map(e => [e.id, e]));
  // i ticket compaiono solo se appartengono a un progetto (altrimenti sarebbero centinaia di righe senza contesto)
  const tutti = filtraMostra(tutti0, await leggiMostra()).filter(e => e.tipo !== 'ticket' || e.parentId);

  // Costruisce riga piatta con colonne derivate
  const righe = tutti.map(el => {
    const padre       = el.parentId ? mappa[el.parentId] : null;
    const nonno       = padre?.parentId ? mappa[padre.parentId] : null;
    const macroprog   = nonno || padre;
    const progetto    = nonno ? padre : null;

    return {
      el,
      icona:        getIcona(el),
      macroprogetto: macroprog?.titolo || '—',
      macroId:       macroprog?.id || null,
      progetto:      progetto?.titolo || '—',
      progettoId:    progetto?.id || null,
    };
  });

  // Filtra
  let filtrate = righe;
  if (_filtroTipo)  filtrate = filtrate.filter(r => r.el.tipo === _filtroTipo);
  if (_filtroMacro) filtrate = filtrate.filter(r => r.macroId === _filtroMacro);

  // Ordina
  filtrate.sort((a, b) => {
    let va = a.el[_sortCol] ?? a[_sortCol] ?? '';
    let vb = b.el[_sortCol] ?? b[_sortCol] ?? '';
    if (typeof va === 'string') va = va.toLowerCase();
    if (typeof vb === 'string') vb = vb.toLowerCase();
    const cmp = va < vb ? -1 : va > vb ? 1 : 0;
    return _sortDir === 'desc' ? -cmp : cmp;
  });

  // Macroprogetti unici per filtro
  const macroUnici = [...new Map(
    righe.filter(r => r.macroId).map(r => [r.macroId, r.macroprogetto])
  )];

  const colonne = [
    { key: 'sel',           label: '',               sortable: false, cls: 'cell-sel' },
    { key: 'icona',         label: '',               sortable: false, cls: 'cell-icon' },
    { key: 'macroprogetto', label: 'Macroprogetto',  sortable: true,  cls: 'cell-macroprogetto' },
    { key: 'progetto',      label: 'Progetto',       sortable: true,  cls: '' },
    { key: 'titolo',        label: 'Titolo',         sortable: true,  cls: '' },
    { key: 'tipo',          label: 'Tipo',           sortable: true,  cls: 'cell-tipo' },
    { key: 'priorita',      label: 'Priorità',       sortable: true,  cls: 'cell-prio' },
    { key: 'stato',         label: 'Stato',          sortable: true,  cls: 'cell-stato' },
    { key: 'scadenza',      label: 'Scadenza',       sortable: true,  cls: 'cell-data' },
    { key: 'updatedAt',     label: 'Modifica',       sortable: true,  cls: 'cell-data' },
    { key: 'azioni',        label: '',               sortable: false, cls: 'cell-azioni' },
  ];

  container.innerHTML = `
    <!-- Toolbar tabella -->
    <div class="table-toolbar">
      <span id="tbl-mostra"></span>
      <button type="button" class="btn btn-secondary" id="tbl-assegna" title="Sposta i task spuntati (o quelli con una parola nel titolo) in un macroprogetto o progetto">📁 Assegna al progetto…${_sel.size ? ` (${_sel.size})` : ''}</button>
      <select class="toolbar-select" id="tbl-filtro-tipo">
        <option value="">Tutti i tipi</option>
        <option value="nota"     ${_filtroTipo==='nota'     ?'selected':''}>📝 Note</option>
        <option value="idea"     ${_filtroTipo==='idea'     ?'selected':''}>💡 Idee</option>
        <option value="progetto" ${_filtroTipo==='progetto' ?'selected':''}>📁 Progetti</option>
        <option value="task"     ${_filtroTipo==='task'     ?'selected':''}>✅ Task</option>
        <option value="ticket"   ${_filtroTipo==='ticket'   ?'selected':''}>🎫 Ticket</option>
      </select>

      <select class="toolbar-select" id="tbl-filtro-macro">
        <option value="">Tutti i macroprogetti</option>
        ${macroUnici.map(([id, tit]) =>
          `<option value="${id}" ${_filtroMacro===id?'selected':''}>${escH(tit)}</option>`
        ).join('')}
      </select>

      <div style="margin-left:auto;font-size:.72rem;color:var(--text-muted)">
        ${filtrate.length} elementi
      </div>
    </div>

    <!-- Tabella -->
    <div style="overflow-x:auto">
      <table class="data-table table-wrapper">
        <thead>
          <tr>
            ${colonne.map(c => `
              <th class="${c.cls} ${_sortCol===c.key ? (_sortDir==='asc'?'sorted-asc':'sorted-desc') : ''}"
                data-col="${c.key}" ${c.sortable ? '' : 'style="cursor:default"'}>
                ${c.label}${c.sortable ? '<span class="sort-icon"></span>' : ''}
              </th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${filtrate.length ? filtrate.map(r => rigaHTML(r)).join('') : `
            <tr><td colspan="${colonne.length}" style="text-align:center;color:var(--text-muted);padding:30px">
              Nessun elemento trovato
            </td></tr>`}
        </tbody>
      </table>
    </div>`;

  disegnaSpunte(container.querySelector('#tbl-mostra'), renderTabella);
  container.querySelectorAll('.tbl-chk').forEach(c => c.addEventListener('click', e => { e.stopPropagation(); c.checked ? _sel.add(c.dataset.id) : _sel.delete(c.dataset.id); const b = container.querySelector('#tbl-assegna'); if (b) b.textContent = `📁 Assegna al progetto…${_sel.size ? ` (${_sel.size})` : ''}`; }));
  container.querySelector('#tbl-assegna')?.addEventListener('click', () => apriAssegna(tutti0, filtrate));
  // Ordinamento colonne
  container.querySelectorAll('th[data-col]').forEach(th => {
    const col = th.dataset.col;
    if (!colonne.find(c => c.key === col)?.sortable) return;
    th.addEventListener('click', () => {
      if (_sortCol === col) {
        _sortDir = _sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        _sortCol = col;
        _sortDir = 'asc';
      }
      renderTabella();
    });
  });

  // Filtri
  container.querySelector('#tbl-filtro-tipo')?.addEventListener('change', (e) => {
    _filtroTipo = e.target.value;
    renderTabella();
  });
  container.querySelector('#tbl-filtro-macro')?.addEventListener('change', (e) => {
    _filtroMacro = e.target.value;
    renderTabella();
  });

  // Click riga
  container.querySelectorAll('tr[data-id]').forEach(tr => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('.table-azioni') || e.target.closest('.cell-sel')) return;
      _callbacks.apriElemento?.(tr.dataset.id);
    });
  });

  // Azioni
  container.querySelectorAll('[data-tbl-action]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      const action = btn.dataset.tblAction;
      const el = tutti.find(e => e.id === id);
      if (!el) return;
      if (action === 'modifica') _callbacks.apriModalModifica?.(el);
      if (action === 'elimina') {
        if (!confirm(`Eliminare "${el.titolo}"?`)) return;
        await _callbacks.eliminaElemento?.(id);
        renderTabella();
      }
    });
  });
}

function rigaHTML(r) {
  const el    = r.el;
  const sola  = el.tipo === 'ticket';
  const colore = TIPO_COLORI[el.tipo] || 'var(--accent-blue)';
  const pColore = { alta:'var(--danger)', media:'var(--warning)', bassa:'var(--text-muted)' }[el.priorita] || 'var(--text-muted)';
  const dataScad = el.scadenza ? new Date(el.scadenza).toLocaleDateString('it-IT',{day:'2-digit',month:'2-digit',year:'2-digit'}) : '—';
  const dataMod  = dataRel(el.updatedAt);

  return `
    <tr data-id="${el.id}">
      <td class="cell-sel">${el.tipo === 'task' ? `<input type="checkbox" class="tbl-chk" data-id="${el.id}" ${_sel.has(el.id) ? 'checked' : ''}>` : ''}</td>
      <td class="cell-icon">${r.icona}</td>
      <td class="cell-macroprogetto" style="color:var(--text-muted)">${escH(r.macroprogetto)}</td>
      <td style="color:var(--text-muted)">${escH(r.progetto)}</td>
      <td style="font-weight:600">${escH(el.titolo)}</td>
      <td class="cell-tipo">
        <span style="background:${colore}22;color:${colore};font-size:.62rem;font-weight:700;
          padding:2px 7px;border-radius:99px;text-transform:uppercase;letter-spacing:.04em">
          ${el.tipo}
        </span>
      </td>
      <td class="cell-prio">
        <span style="color:${pColore};font-size:.72rem;font-weight:600">${el.priorita}</span>
      </td>
      <td class="cell-stato">
        <span style="font-size:.68rem;color:var(--text-secondary)">${el.stato || '—'}</span>
      </td>
      <td class="cell-data">${dataScad}</td>
      <td class="cell-data">${dataMod}</td>
      <td class="cell-azioni">
        <div class="table-azioni">${sola ? '' : `
          <button class="table-action-btn" data-tbl-action="modifica" data-id="${el.id}" title="Modifica">✏️</button>
          <button class="table-action-btn danger" data-tbl-action="elimina" data-id="${el.id}" title="Elimina">🗑️</button>`}
        </div>
      </td>
    </tr>`;
}

/** Finestra «Assegna al progetto»: i task spuntati, oppure tutti i task senza progetto con una parola nel titolo */
function apriAssegna(tutti, visibili) {
  document.getElementById('tbl-ass-ov')?.remove();
  const progetti = tutti.filter(e => (e.tipo === 'macroprogetto' || e.tipo === 'progetto') && !e.raccoltaId)
    .sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'macroprogetto' ? -1 : 1) || String(a.titolo).localeCompare(String(b.titolo), 'it'));
  const ov = document.createElement('div'); ov.id = 'tbl-ass-ov'; ov.className = 'rac-overlay';
  ov.innerHTML = `<div class="rac-modale" role="dialog" aria-modal="true" style="max-width:560px">
    <div class="rac-m-testa"><strong style="flex:1;font-size:1.05rem">📁 Assegna al progetto</strong><button type="button" class="btn btn-ghost" data-x>✕</button></div>
    <div class="rac-m-corpo">
      <label class="rac-f-nome">Macroprogetto o progetto</label>
      <select class="form-select" id="ass-prog"><option value="">— nessuno (toglie il progetto) —</option>${progetti.map(p => `<option value="${p.id}">${p.tipo === 'macroprogetto' ? '🏛️' : '📁'} ${escH(p.titolo)}</option>`).join('')}</select>
      <label class="rac-f-check" style="margin-top:12px"><input type="radio" name="ass-modo" value="sel" ${_sel.size ? 'checked' : ''}> I task spuntati nella tabella (${_sel.size})</label>
      <label class="rac-f-check"><input type="radio" name="ass-modo" value="parola" ${_sel.size ? '' : 'checked'}> Tutti i task <b>senza progetto</b> con questa parola nel titolo:</label>
      <input class="form-input" id="ass-parola" placeholder="es. Porrini" style="margin-left:24px;max-width:280px">
      <div class="rac-m-info" id="ass-anteprima" style="margin-top:10px"></div></div>
    <div class="rac-m-piede"><span style="flex:1"></span><button type="button" class="btn btn-secondary" data-x>Annulla</button><button type="button" class="btn btn-primary" id="ass-ok">Assegna</button></div></div>`;
  document.body.appendChild(ov);
  const quali = () => {
    const modo = ov.querySelector('[name="ass-modo"]:checked').value;
    if (modo === 'sel') return tutti.filter(e => _sel.has(e.id));
    const w = ov.querySelector('#ass-parola').value.trim().toLowerCase();
    return w ? tutti.filter(e => e.tipo === 'task' && !e.raccoltaId && !e.parentId && String(e.titolo).toLowerCase().includes(w)) : [];
  };
  const agg = () => { const q = quali(); ov.querySelector('#ass-anteprima').textContent = q.length ? `${q.length} task: ${q.slice(0, 4).map(e => '“' + e.titolo + '”').join(', ')}${q.length > 4 ? '…' : ''}` : 'Nessun task selezionato.'; };
  ov.addEventListener('input', agg); ov.addEventListener('change', agg); agg();
  const chiudi = () => ov.remove();
  ov.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', chiudi));
  ov.querySelector('#ass-ok').addEventListener('click', async () => {
    const q = quali(), p = ov.querySelector('#ass-prog').value; if (!q.length) return;
    const { aggiornaElemento } = await import('./db.js');
    for (const e of q) await aggiornaElemento(e.id, { parentId: p || null });
    _sel.clear(); chiudi(); document.dispatchEvent(new CustomEvent('storico-cambiato')); renderTabella();
  });
}

function dataRel(iso) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff/60000);
  if (m < 1) return 'ora';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m/60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h/24)}g`;
}

function escH(s) {
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
