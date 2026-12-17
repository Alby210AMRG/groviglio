/* ============================================================
   Groviglio – collegamenti.js
   Collegamenti tra QUALSIASI elementi: ticket, task, appunti, idee, progetti.
   Il collegamento è bidirezionale: si salva su entrambi gli elementi, così si vede
   da tutte e due le parti e compare nella Mappa collegamenti.
   ============================================================ */
import { getElementiTutti, getElemento, aggiornaElemento, getImpostazione } from './db.js';
import { log } from './logger.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICONE = { ticket: '🎫', task: '✅', nota: '📝', idea: '💡', progetto: '📁', macroprogetto: '🏛️' };
export const iconaDi = e => e.raccoltaId ? ICONE.ticket : (ICONE[e.tipo] || '📄');
export const tipoDi = e => e.raccoltaId ? 'Ticket' : ({ task: 'Task', nota: 'Appunto', idea: 'Idea', progetto: 'Progetto', macroprogetto: 'Macroprogetto' }[e.tipo] || e.tipo);

/* Chi sa aprire cosa: ui.js registra l'apertura di appunti/task, raccolte.js quella dei ticket */
export const apritori = {};
export async function apriQualsiasi(id) {
  const e = await getElemento(id); if (!e) return;
  if (e.raccoltaId) apritori.ticket?.(id); else apritori.elemento?.(id);
}

const aggiorna = () => document.dispatchEvent(new CustomEvent('storico-cambiato'));   // ricarica elenchi e dashboard

export async function collega(a, b) {
  if (!a || !b || a === b) return;
  for (const [x, y] of [[a, b], [b, a]]) {
    const e = await getElemento(x); if (!e) continue;
    const c = e.collegamenti || [];
    if (!c.includes(y)) await aggiornaElemento(x, { collegamenti: [...c, y] });
  }
  log('Collegamento creato', 'modifica'); aggiorna();
}
export async function scollega(a, b) {
  for (const [x, y] of [[a, b], [b, a]]) {
    const e = await getElemento(x); if (!e) continue;
    if ((e.collegamenti || []).includes(y)) await aggiornaElemento(x, { collegamenti: e.collegamenti.filter(i => i !== y) });
  }
  log('Collegamento rimosso', 'modifica'); aggiorna();
}

/** Disegna in `box` l'elenco dei collegamenti dell'elemento `id` con “＋ Collega” e ✕ */
export async function montaCollegamenti(box, id) {
  const el = await getElemento(id); if (!el) return;
  const tutti = await getElementiTutti(), per = new Map(tutti.map(e => [e.id, e]));
  // mostro anche i collegamenti salvati solo dall'altra parte (dati importati prima della 0.034)
  const ids = new Set(el.collegamenti || []);
  for (const e of tutti) if ((e.collegamenti || []).includes(id)) ids.add(e.id);
  const chip = [...ids].map(i => per.get(i)).filter(Boolean).map(e => `
    <span class="col-chip" data-id="${esc(e.id)}"><button type="button" class="col-apri" title="Apri">${iconaDi(e)} ${esc(e.titolo || '(senza titolo)')}</button><button type="button" class="col-x" title="Scollega" aria-label="Scollega">✕</button></span>`).join('');
  box.innerHTML = `<div class="col-testa"><strong>🔗 Collegamenti</strong><button type="button" class="btn btn-secondary" data-col="nuovo">＋ Collega…</button></div>
    <div class="col-lista">${chip || '<span class="rac-m-info">Nessun collegamento: collega ticket, task, appunti o progetti.</span>'}</div>`;
  // Ticket e task: scelta del progetto/macroprogetto a cui appartengono (i ticket ereditano quello della raccolta se non ne hanno uno)
  if (!el.raccoltaId && el.tipo === 'task') {
    const macros = tutti.filter(e => e.tipo === 'macroprogetto').sort((a, b) => String(a.titolo).localeCompare(String(b.titolo), 'it'));
    const progs = tutti.filter(e => e.tipo === 'progetto' && !e.raccoltaId);
    const pa = el.parentId ? per.get(el.parentId) : null;
    let macroSel = pa ? (pa.tipo === 'macroprogetto' ? pa.id : (pa.parentId && per.get(pa.parentId)?.tipo === 'macroprogetto' ? pa.parentId : '')) : '';
    const progSel = pa && pa.tipo !== 'macroprogetto' ? pa.id : '';
    const riga = document.createElement('div'); riga.className = 'col-prog';
    const opz = (lista, sel, vuoto) => `<option value="">${vuoto}</option>` + lista.map(p => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.titolo)}</option>`).join('');
    const disegna = () => {
      const figli = progs.filter(p => macroSel ? p.parentId === macroSel : true);
      riga.innerHTML = `<label><strong>🏛️ Macroprogetto</strong></label><select class="form-select" id="col-macro-sel">${opz(macros, macroSel, '— nessuno —')}</select>
        <label><strong>📁 Progetto</strong></label><select class="form-select" id="col-prog-sel">${opz(figli, progSel && figli.some(p => p.id === progSel) ? progSel : '', macroSel ? '— solo il macroprogetto —' : '— nessun progetto —')}</select>`;
      riga.querySelector('#col-macro-sel').onchange = async ev => { macroSel = ev.target.value; await aggiornaElemento(id, { parentId: macroSel || null }); log('Macroprogetto del task cambiato', 'modifica'); aggiorna(); disegna(); };
      riga.querySelector('#col-prog-sel').onchange = async ev => { await aggiornaElemento(id, { parentId: ev.target.value || macroSel || null }); log('Progetto del task cambiato', 'modifica'); aggiorna(); };
    };
    disegna(); box.prepend(riga);
  } else if (el.raccoltaId) {
    const progetti = tutti.filter(e => (e.tipo === 'macroprogetto' || e.tipo === 'progetto') && !e.raccoltaId)
      .sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'macroprogetto' ? -1 : 1) || String(a.titolo).localeCompare(String(b.titolo), 'it'));
    const racc = el.raccoltaId ? ((await getImpostazione('raccolte', [])) || []).find(r => r.id === el.raccoltaId) : null;
    const ered = !el.parentId && racc?.progettoId ? per.get(racc.progettoId) : null;
    const riga = document.createElement('div'); riga.className = 'col-prog';
    riga.innerHTML = `<label for="col-prog-sel"><strong>📁 Progetto</strong></label>
      <select class="form-select" id="col-prog-sel"><option value="">${ered ? `Quello della raccolta: ${esc(ered.titolo)}` : '— nessun progetto —'}</option>${progetti.map(p => `<option value="${esc(p.id)}" ${p.id === el.parentId ? 'selected' : ''}>${p.tipo === 'macroprogetto' ? '🏛️' : '📁'} ${esc(p.titolo)}</option>`).join('')}</select>`;
    box.prepend(riga);
    riga.querySelector('select').onchange = async ev => { await aggiornaElemento(id, { parentId: ev.target.value || null }); log('Progetto del ' + (el.raccoltaId ? 'ticket' : 'task') + ' cambiato', 'modifica'); aggiorna(); };
  }
  box.querySelector('[data-col="nuovo"]').onclick = () => apriSelettore(id, () => montaCollegamenti(box, id));
  box.querySelectorAll('.col-apri').forEach(b => b.onclick = () => apriQualsiasi(b.closest('.col-chip').dataset.id));
  box.querySelectorAll('.col-x').forEach(b => b.onclick = async () => { await scollega(id, b.closest('.col-chip').dataset.id); montaCollegamenti(box, id); });
}

/** Finestra di ricerca per scegliere cosa collegare */
export async function apriSelettore(id, dopo) {
  document.getElementById('col-overlay')?.remove();
  const ov = document.createElement('div'); ov.id = 'col-overlay'; ov.className = 'rac-overlay rac-overlay2';
  ov.innerHTML = `<div class="rac-modale" role="dialog" aria-modal="true" style="max-width:560px">
    <div class="rac-m-testa"><strong style="flex:1;font-size:1.05rem">🔗 Collega a…</strong><button type="button" class="btn btn-ghost" data-x>✕</button></div>
    <div class="rac-m-corpo"><input class="form-input" id="col-cerca" placeholder="Cerca per titolo, numero ordine, contenuto…" autocomplete="off"><div id="col-ris" class="col-ris"></div></div></div>`;
  document.body.appendChild(ov);
  const tutti = (await getElementiTutti()).filter(e => e.tipo !== 'evento' && e.id !== id);
  const testo = e => (e.titolo + ' ' + (e.descrizione || '') + ' ' + Object.values(e.campi || {}).filter(v => typeof v === 'string').join(' ')).toLowerCase();
  const disegna = async () => {
    const corrente = new Set((await getElemento(id))?.collegamenti || []);
    const q = ov.querySelector('#col-cerca').value.trim().toLowerCase();
    const l = tutti.filter(e => !q || testo(e).includes(q)).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 40);
    ov.querySelector('#col-ris').innerHTML = l.length ? l.map(e => `<button type="button" class="search-res col-res${corrente.has(e.id) ? ' col-gia' : ''}" data-id="${esc(e.id)}"><b>${iconaDi(e)} ${esc(e.titolo || '(senza titolo)')}</b><small>${tipoDi(e)}${e.completato ? ' · chiuso' : ''}${corrente.has(e.id) ? ' · ✓ collegato' : ''}</small></button>`).join('') : '<div class="rac-m-info">Nessun risultato</div>';
    ov.querySelectorAll('.col-res').forEach(b => b.onclick = async () => {
      if (b.classList.contains('col-gia')) await scollega(id, b.dataset.id); else await collega(id, b.dataset.id);
      dopo?.(); disegna();
    });
  };
  ov.querySelector('[data-x]').onclick = () => ov.remove();
  ov.addEventListener('mousedown', ev => { if (ev.target === ov) ov.remove(); });
  ov.querySelector('#col-cerca').addEventListener('input', disegna);
  disegna(); ov.querySelector('#col-cerca').focus();
}
