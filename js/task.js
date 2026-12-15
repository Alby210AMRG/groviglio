/* ============================================================
   Groviglio – task.js
   Vista “Task”: lavagna a colonne (Da fare · In corso · Fatto) per attività di lavoro,
   anche condivise con altre persone. A differenza dei ticket un task ha:
   assegnatario, checklist di sottopassi, commenti con menzioni (@nome) e collegamenti.
   Sono elementi di tipo 'task' senza raccolta (i ticket hanno una raccoltaId).
   ============================================================ */
import { getElementi, getElemento, creaElemento, aggiornaElemento, eliminaElemento, getImpostazione, setImpostazione, impostaSpazio, registraNomiCampi } from './db.js';
import { spazioAttivo, isAdmin, puoEliminare, statoSync, registraApertura } from './sync.js';
import { montaCronologia } from './cronologia.js';
import { montaCollegamenti } from './collegamenti.js';
import { log } from './logger.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATI = [['da_fare', '⬜ Da fare'], ['in_corso', '🔄 In corso'], ['fatto', '✅ Fatto']];
const PRIO = { alta: 0, media: 1, bassa: 2 };
const nuovoId = () => 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const oggiIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const breve = x => (String(x || '').includes('@') ? x.split('@')[0] : String(x || ''));
const dataIt = s => { const [y, m, g] = String(s).split('T')[0].split('-'); return `${g}/${m}/${y}`; };
const dataOraIt = iso => { const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const oraIt = iso => new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

let _campi = [];   // campi personalizzati dei task: [{id, nome, tipo, opzioni:[]}]
let _filtro = 'tutti', _cerca = '', _fattiTutti = false, _io = '';

/* Chi sono io: l'email della sincronizzazione, altrimenti il nome scelto nelle Impostazioni */
async function identita() {
  const st = statoSync();
  _io = (st.email || await getImpostazione('nomeUtente', '') || '').toLowerCase();
  return _io;
}
export const statoTask = t => t.stato && STATI.some(s => s[0] === t.stato) ? t.stato : (t.completato ? 'fatto' : 'da_fare');
const mio = t => !!_io && (String(t.assegnato || '').toLowerCase() === _io || (t.commenti || []).some(c => (c.menzioni || []).includes(_io)));

const TIPI_TASK = { testo: 'Testo breve', lungo: 'Testo lungo', data: 'Data', selezione: 'Selezione (una voce)', etichette: 'Etichette (più voci)', casella: 'Casella sì/no', link: 'Link' };
async function caricaCampi() {
  const raw = await getImpostazione('taskCampi', []);
  _campi = Array.isArray(raw) ? raw : [];
  for (const c of _campi) registraNomiCampi({ [c.id]: c.nome });
}
export async function renderTask() {
  await identita(); await caricaCampi();
  const cont = document.getElementById('task-container'); if (!cont) return;
  const tutti = (await getElementi()).filter(e => e.tipo === 'task');
  const conta = tutti.filter(t => statoTask(t) !== 'fatto').length;
  const visibili = tutti.filter(t => {
    if (_filtro === 'miei' && !mio(t)) return false;
    if (_filtro === 'scadenza' && !traSette(t)) return false;
    if (_filtro === 'condivisi' && !t.spazio) return false;
    if (_filtro === 'privati' && t.spazio) return false;
    return !_cerca || (t.titolo + ' ' + (t.descrizione || '')).toLowerCase().includes(_cerca);
  });
  const chips = [['tutti', 'Tutti'], ['miei', 'I miei task'], ['scadenza', '⏰ In scadenza (7 gg)'], ...(spazioAttivo() ? [['condivisi', '🤝 Condivisi'], ['privati', '🔒 Privati']] : [])];
  cont.innerHTML = `<div class="tk-wrap">
    <div class="tk-barra">
      <div class="tk-filtri">${chips.map(([k, l]) => `<button type="button" class="tk-chip${_filtro === k ? ' attivo' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
      <input class="form-input tk-cerca" id="tk-cerca" placeholder="Cerca nei task…" value="${esc(_cerca)}">
      <span class="tk-conta">${conta} da completare</span>
      ${!spazioAttivo() || isAdmin() ? '<button type="button" class="btn btn-secondary" id="tk-campi" title="Campi extra dei task">⚙️ Campi</button>' : ''}
      <button type="button" class="btn btn-primary" id="tk-nuovo">＋ Nuovo task</button>
    </div>
    <div class="tk-colonne">${STATI.map(([k, l]) => colonna(k, l, visibili)).join('')}</div></div>`;
  cont.querySelectorAll('.tk-chip').forEach(b => b.onclick = () => { _filtro = b.dataset.f; renderTask(); });
  // evidenzia nel menu la voce del gruppo “Task” che corrisponde al filtro
  document.querySelectorAll('[data-task-filtro]').forEach(b => b.classList.toggle('active', b.dataset.taskFiltro === (['miei', 'scadenza'].includes(_filtro) ? _filtro : 'tutti')));
  cont.querySelector('#tk-cerca').addEventListener('input', e => { _cerca = e.target.value.trim().toLowerCase(); clearTimeout(renderTask._t); renderTask._t = setTimeout(async () => { await renderTask(); const i = document.getElementById('tk-cerca'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 250); });
  cont.querySelector('#tk-nuovo').onclick = () => apriTask(null);
  cont.querySelector('#tk-campi')?.addEventListener('click', apriCampiTask);
  cont.querySelector('#tk-fatti-tutti')?.addEventListener('click', () => { _fattiTutti = true; renderTask(); });
  cont.querySelectorAll('.tk-card').forEach(c => {
    c.onclick = () => apriTask(c.dataset.id);
    c.ondragstart = e => { e.dataTransfer.setData('text/plain', c.dataset.id); c.classList.add('trascinato'); };
    c.ondragend = () => c.classList.remove('trascinato');
  });
  cont.querySelectorAll('.tk-col').forEach(col => {
    col.ondragover = e => { e.preventDefault(); col.classList.add('sopra'); };
    col.ondragleave = () => col.classList.remove('sopra');
    col.ondrop = async e => { e.preventDefault(); col.classList.remove('sopra'); const id = e.dataTransfer.getData('text/plain'); if (id) { await cambiaStato(id, col.dataset.stato); renderTask(); } };
  });
}

function colonna(k, label, visibili) {
  let l = visibili.filter(t => statoTask(t) === k);
  l.sort((a, b) => (PRIO[a.priorita] ?? 1) - (PRIO[b.priorita] ?? 1) || String(a.scadenza || '9999').localeCompare(String(b.scadenza || '9999')));
  let resto = '';
  if (k === 'fatto') {          // i completati: solo i più recenti, per non allungare la colonna
    l.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    if (!_fattiTutti && l.length > 15) { resto = `<button type="button" class="btn btn-ghost" id="tk-fatti-tutti">Mostra altri ${l.length - 15}</button>`; l = l.slice(0, 15); }
  }
  return `<section class="tk-col" data-stato="${k}"><header class="tk-col-testa"><strong>${label}</strong><span class="tk-n">${visibili.filter(t => statoTask(t) === k).length}</span></header>
    <div class="tk-lista">${l.map(card).join('') || '<div class="rac-m-info tk-vuoto">Nessun task</div>'}${resto}</div></section>`;
}

function card(t) {
  const oggi = oggiIso(), scad = t.scadenza ? String(t.scadenza).split('T')[0] : '';
  const cl = t.checklist || [], fatte = cl.filter(x => x.fatto).length;
  const ritardo = scad && scad < oggi && statoTask(t) !== 'fatto';
  return `<article class="tk-card prio-${esc(t.priorita || 'media')}${statoTask(t) === 'fatto' ? ' fatto' : ''}" draggable="true" data-id="${esc(t.id)}">
    <div class="tk-titolo">${esc(t.titolo || '(senza titolo)')}</div>
    <div class="tk-meta">
      ${t.assegnato ? `<span class="tk-badge${String(t.assegnato).toLowerCase() === _io ? ' io' : ''}" title="Assegnato a ${esc(t.assegnato)}">👤 ${esc(breve(t.assegnato))}</span>` : ''}
      ${scad ? `<span class="tk-badge${ritardo ? ' ritardo' : ''}">📅 ${dataIt(scad)}</span>` : ''}
      ${cl.length ? `<span class="tk-badge">☑ ${fatte}/${cl.length}</span>` : ''}
      ${(t.commenti || []).length ? `<span class="tk-badge">💬 ${t.commenti.length}</span>` : ''}
      ${(t.collegamenti || []).length ? `<span class="tk-badge">🔗 ${t.collegamenti.length}</span>` : ''}
      ${t.spazio ? '<span class="tk-badge" title="Condiviso">🤝</span>' : ''}
      ${_campi.slice(0, 6).map(c => { const v = t.campi?.[c.id]; const x = Array.isArray(v) ? v.join(', ') : (c.tipo === 'casella' ? (v ? '✓' : '') : v); return x ? `<span class="tk-badge" title="${esc(c.nome)}">${esc(c.nome)}: ${esc(String(x).slice(0, 24))}</span>` : ''; }).join('')}
    </div></article>`;
}

async function cambiaStato(id, stato) {
  const t = await getElemento(id); if (!t || statoTask(t) === stato) return;
  await aggiornaElemento(id, { stato, completato: stato === 'fatto' });
  log(`Task “${t.titolo}” → ${STATI.find(s => s[0] === stato)[1]}`, 'modifica');
  document.dispatchEvent(new CustomEvent('storico-cambiato'));
}

/* ─── Dettaglio del task (esistente) o maschera “Nuovo task” (id = null) ─── */
const campoHtml = (c, v) => {
  const d = `data-cf="${esc(c.id)}"`;
  switch (c.tipo) {
    case 'lungo': return `<textarea class="form-input rac-f-lungo" ${d} rows="3">${esc(v || '')}</textarea>`;
    case 'data': return `<input class="form-input" type="date" ${d} value="${esc(v ? String(v).split('T')[0] : '')}">`;
    case 'casella': return `<label class="rac-f-check"><input type="checkbox" ${d} ${v ? 'checked' : ''}> Sì</label>`;
    case 'selezione': return `<select class="form-select" ${d}><option value="">—</option>${(c.opzioni || []).map(o => `<option ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    case 'etichette': return `<div class="tk-etichette" ${d}>${(c.opzioni || []).map(o => `<label class="tk-chip${(v || []).includes(o) ? ' attivo' : ''}"><input type="checkbox" value="${esc(o)}" ${(v || []).includes(o) ? 'checked' : ''} hidden>${esc(o)}</label>`).join('') || '<span class="rac-m-info">Nessuna voce definita (⚙️ Campi)</span>'}</div>`;
    default: return `<input class="form-input" type="${c.tipo === 'link' ? 'url' : 'text'}" ${d} value="${esc(v || '')}">`;
  }
};
const leggiCampi = root => {
  const out = {};
  for (const c of _campi) {
    const e = root.querySelector(`[data-cf="${CSS.escape(c.id)}"]`); if (!e) continue;
    let v;
    if (c.tipo === 'casella') v = e.checked || undefined;
    else if (c.tipo === 'etichette') { const a = [...e.querySelectorAll('input:checked')].map(i => i.value); v = a.length ? a : undefined; }
    else v = e.value.trim() || undefined;
    if (v !== undefined) out[c.id] = v;
  }
  return out;
};

/** Filtro scelto dal menu (Tutti i task / I miei task / In scadenza) */
export function impostaFiltroTask(f) { _filtro = f; _cerca = ''; }
const traSette = t => { const s = t.scadenza ? String(t.scadenza).split('T')[0] : ''; return !!s && statoTask(t) !== 'fatto' && s <= new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10); };

export async function apriTask(id) {
  await identita(); await caricaCampi();
  let nuovo = !id;
  const bozza = { tipo: 'task', titolo: '', stato: 'da_fare', priorita: 'media', campi: {}, checklist: [], collegamenti: [], descrizione: '' };
  if (!nuovo) { const t0 = await getElemento(id); if (!t0) return; registraApertura(t0); import('./preferiti.js').then(p => p.registraRecente(t0)); }
  document.getElementById('tk-overlay')?.remove();
  if (!nuovo) window.__ticCtx = { overlayId: 'tk-overlay', etichetta: 'questo task', fn: async () => { const [{ getElemento: ge }, { dettagliTask }] = await Promise.all([import('./db.js'), import('./ai.js')]); const x = await ge(id); return x ? `TASK: ${x.titolo} [#${(x.id || '').replace(/-/g, '').slice(0, 6)}]\n${x.descrizione || ''}\n${dettagliTask(x)}` : ''; } };
  const ov = document.createElement('div'); ov.id = 'tk-overlay'; ov.className = 'rac-overlay';
  document.body.appendChild(ov);
  const sp = spazioAttivo();
  const q = s => ov.querySelector(s);
  // legge la maschera: per un task esistente la salva, per un nuovo la tiene in memoria
  const leggi = () => ({ titolo: q('#tk-t').value.trim(), stato: q('#tk-stato').value, assegnato: q('#tk-ass').value || null, priorita: q('#tk-prio').value, scadenza: q('#tk-scad').value || null, descrizione: q('#tk-desc').value, campi: leggiCampi(ov) });
  const salvaCampi = async () => {
    const d = leggi();
    if (nuovo) { Object.assign(bozza, d); return; }
    const t = await getElemento(id);
    await aggiornaElemento(id, { ...d, titolo: d.titolo || t.titolo, completato: d.stato === 'fatto' });
  };
  const chiudi = () => { ov.remove(); document.dispatchEvent(new CustomEvent('storico-cambiato')); if (document.getElementById('task-container')?.offsetParent) renderTask(); };

  const disegna = async () => {
    const t = nuovo ? bozza : await getElemento(id); if (!t) { ov.remove(); return; }
    const membri = sp ? sp.membri : [];
    const opz = [...new Set([...(_io ? [_io] : []), ...membri, ...(t.assegnato ? [String(t.assegnato).toLowerCase()] : [])])];
    const cl = t.checklist || [], com = t.commenti || [];
    ov.innerHTML = `<div class="rac-modale tk-modale" role="dialog" aria-modal="true">
      <div class="rac-m-testa"><input class="rac-m-titolo" id="tk-t" value="${esc(t.titolo)}" placeholder="${nuovo ? 'Titolo del nuovo task' : 'Titolo'}" aria-label="Titolo">
        ${t.spazio ? '<span class="rac-chiuso-badge">🤝 Condiviso</span>' : ''}${nuovo ? '' : `<button type="button" class="btn btn-ghost pref-stella" data-pref-id="${esc(t.id)}" aria-label="Preferito">☆</button>`}<button type="button" class="btn btn-ghost" data-x aria-label="Chiudi">✕</button></div>
      <div class="rac-m-corpo">
        <div class="tk-date">${nuovo ? '🕐 Verrà creato adesso' : `🕐 Creato il ${esc(dataOraIt(t.createdAt))}${t.proprietario ? ` · ✍️ ${esc(breve(t.proprietario))}` : ''} · ✏️ Ultima modifica ${esc(dataOraIt(t.updatedAt))}`}</div>
        <div class="rac-campi">
          <div class="rac-f"><label class="rac-f-nome">Stato</label><select class="form-select" id="tk-stato">${STATI.map(([k, l]) => `<option value="${k}" ${statoTask(t) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="rac-f"><label class="rac-f-nome">Assegnato a</label><select class="form-select" id="tk-ass"><option value="">— nessuno —</option>${opz.map(m => `<option value="${esc(m)}" ${String(t.assegnato || '').toLowerCase() === m ? 'selected' : ''}>${esc(breve(m))}${m === _io ? ' (io)' : ''}</option>`).join('')}</select></div>
          <div class="rac-f"><label class="rac-f-nome">Priorità</label><select class="form-select" id="tk-prio">${['alta', 'media', 'bassa'].map(p => `<option value="${p}" ${(t.priorita || 'media') === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}</select></div>
          <div class="rac-f"><label class="rac-f-nome">Scadenza</label><input class="form-input" type="date" id="tk-scad" value="${esc(t.scadenza ? String(t.scadenza).split('T')[0] : '')}"></div>
          <div class="rac-f rac-f-largo"><label class="rac-f-nome">Descrizione</label><textarea class="form-input tk-desc" id="tk-desc" rows="10">${esc(t.descrizione || '')}</textarea></div>
          ${_campi.map(c => `<div class="rac-f${c.tipo === 'lungo' || c.tipo === 'etichette' ? ' rac-f-largo' : ''}"><label class="rac-f-nome">${esc(c.nome)}</label>${campoHtml(c, t.campi?.[c.id])}</div>`).join('')}
        </div>

        <div class="tk-sez"><div class="col-testa"><strong>☑ Attività (checklist) ${cl.length ? `<span class="rac-m-info">${cl.filter(x => x.fatto).length}/${cl.length}</span>` : ''}</strong></div>
          ${cl.length ? `<div class="tk-barra-av"><div style="width:${Math.round(100 * cl.filter(x => x.fatto).length / cl.length)}%"></div></div>` : ''}
          <div id="tk-cl">${cl.map(x => `<div class="tk-cl-riga" data-i="${esc(x.id)}"><input type="checkbox" ${x.fatto ? 'checked' : ''}><span class="${x.fatto ? 'fatto' : ''}">${esc(x.testo)}</span><button type="button" class="btn btn-ghost" data-del title="Rimuovi">✕</button></div>`).join('')}</div>
          <div class="tk-agg"><input class="form-input" id="tk-cl-nuovo" placeholder="Nuova attività da spuntare…"><button type="button" class="btn btn-secondary" id="tk-cl-agg">＋</button></div></div>

        ${nuovo ? '<div class="tk-sez rac-m-info">Salva il task per aggiungere commenti e collegamenti.</div>' : `
        <div class="tk-sez" id="tk-col"></div>
        <div class="tk-sez" id="tk-cron"></div>
        <div class="tk-sez"><div class="col-testa"><strong>💬 Commenti</strong></div>
          <div id="tk-com">${[...com].reverse().map(c => `<div class="tk-com"><div class="tk-com-meta">✍️ ${esc(breve(c.autore) || 'anonimo')} · ${esc(oraIt(c.creato))}</div><div>${esc(c.testo).replace(/@([\w.\-]+)/g, '<span class="tk-menz">@$1</span>')}</div></div>`).join('') || '<div class="rac-m-info">Ancora nessun commento.</div>'}</div>
          <textarea class="form-input" id="tk-com-nuovo" rows="2" placeholder="Scrivi un commento… usa @nome per citare qualcuno"></textarea>
          <div class="tk-agg">${membri.filter(m => m !== _io).map(m => `<button type="button" class="tk-chip" data-menz="${esc(breve(m))}">@${esc(breve(m))}</button>`).join('')}<span style="flex:1"></span><button type="button" class="btn btn-primary" id="tk-com-agg">Commenta</button></div></div>`}
      </div>
      <div class="rac-m-piede">
        ${!nuovo && puoEliminare(t) ? '<button type="button" class="btn btn-danger" id="tk-del">🗑️ Elimina task</button>' : ''}
        ${nuovo && sp ? `<label class="rac-f-check"><input type="checkbox" id="tk-cond" ${_filtro === 'condivisi' ? 'checked' : ''}> 🤝 Condividi con lo spazio</label>` : ''}
        ${!nuovo && sp ? `<button type="button" class="btn btn-ghost" id="tk-vis">${t.spazio ? '🤝 Condiviso' : '🔒 Privato'}</button>` : ''}
        <span style="flex:1"></span><button type="button" class="btn btn-primary" id="tk-salva">${nuovo ? '✅ Crea task' : '💾 Salva'}</button></div></div>`;
    if (!nuovo) { montaCollegamenti(q('#tk-col'), id); montaCronologia(q('#tk-cron'), id); }
    q('[data-x]').onclick = chiudi; ov.onmousedown = e => { if (e.target === ov) chiudi(); };
    ov.querySelectorAll('.tk-etichette .tk-chip').forEach(l => l.addEventListener('click', e => { e.preventDefault(); const i = l.querySelector('input'); i.checked = !i.checked; l.classList.toggle('attivo', i.checked); }));
    q('#tk-salva').onclick = async () => {
      const d = leggi();
      if (nuovo) {
        if (!d.titolo) { q('#tk-t').focus(); q('#tk-t').classList.add('errore'); return; }
        const t = await creaElemento({ tipo: 'task', titolo: d.titolo, descrizione: d.descrizione, priorita: d.priorita, stato: d.stato, scadenza: d.scadenza });
        await aggiornaElemento(t.id, { assegnato: d.assegnato, campi: d.campi, checklist: bozza.checklist, completato: d.stato === 'fatto' });
        if (sp && q('#tk-cond')?.checked) await impostaSpazio(t.id, sp.id);     // condivido a task completo: la cronologia parte pulita
        log(`Task “${d.titolo}” creato`, 'modifica');
      } else { await salvaCampi(); log('Task salvato', 'modifica'); }
      chiudi();
    };
    // le attività della checklist: in un task esistente si salvano subito, in uno nuovo restano nella maschera
    const cambiaCl = async f => {
      await salvaCampi();
      if (nuovo) bozza.checklist = f([...bozza.checklist]);
      else { const x = await getElemento(id); await aggiornaElemento(id, { checklist: f([...(x.checklist || [])]) }); }
      disegna();
    };
    q('#tk-cl-agg').onclick = () => { const v = q('#tk-cl-nuovo').value.trim(); if (v) cambiaCl(l => [...l, { id: nuovoId(), testo: v, fatto: false }]); };
    q('#tk-cl-nuovo').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); q('#tk-cl-agg').click(); } });
    ov.querySelectorAll('.tk-cl-riga').forEach(r => {
      r.querySelector('input').onchange = e => cambiaCl(l => l.map(x => x.id === r.dataset.i ? { ...x, fatto: e.target.checked } : x));
      r.querySelector('[data-del]').onclick = () => cambiaCl(l => l.filter(x => x.id !== r.dataset.i));
    });
    ov.querySelectorAll('[data-menz]').forEach(b => b.onclick = () => { const a = q('#tk-com-nuovo'); a.value += (a.value && !/\s$/.test(a.value) ? ' ' : '') + '@' + b.dataset.menz + ' '; a.focus(); });
    q('#tk-com-agg')?.addEventListener('click', async () => {
      const testo = q('#tk-com-nuovo').value.trim(); if (!testo) return;
      await salvaCampi();
      const nomi = [...testo.matchAll(/@([\w.\-]+)/g)].map(m => m[1].toLowerCase());
      const menzioni = membri.filter(m => nomi.includes(breve(m).toLowerCase()));
      const x = await getElemento(id);
      await aggiornaElemento(id, { commenti: [...(x.commenti || []), { id: nuovoId(), autore: _io || 'io', creato: new Date().toISOString(), testo, menzioni }] });
      log(`Commento sul task “${x.titolo}”${menzioni.length ? ' con menzioni' : ''}`, 'modifica'); disegna();
    });
    q('#tk-vis')?.addEventListener('click', async () => {
      await salvaCampi();
      if (!t.spazio) { if (!confirm(`Condividere questo task con lo spazio “${sp.nome}”?`)) return; await impostaSpazio(id, sp.id); }
      else { if (!isAdmin()) { alert('Solo l\'amministratore può rendere privato un elemento condiviso.'); return; } if (!confirm('Rendere di nuovo privato questo task?')) return; await impostaSpazio(id, null); }
      disegna();
    });
    q('#tk-del')?.addEventListener('click', async () => {
      if (!confirm(`Eliminare il task “${t.titolo}”?`)) return;
      await eliminaElemento(id); log(`Task “${t.titolo}” eliminato`, 'modifica'); ov.remove(); document.dispatchEvent(new CustomEvent('storico-cambiato')); renderTask();
    });
  };
  await disegna();
  if (nuovo) q('#tk-t')?.focus();
}

/* ─── Campi personalizzati dei task (si definiscono una volta, valgono per tutti i task) ─── */
async function apriCampiTask() {
  await caricaCampi();
  document.getElementById('tkc-overlay')?.remove();
  const ov = document.createElement('div'); ov.id = 'tkc-overlay'; ov.className = 'rac-overlay rac-overlay2';
  document.body.appendChild(ov);
  const lista = _campi.map(c => ({ ...c, opzioni: [...(c.opzioni || [])] }));
  const disegna = () => {
    ov.innerHTML = `<div class="rac-modale" role="dialog" aria-modal="true" style="max-width:640px">
      <div class="rac-m-testa"><strong style="flex:1;font-size:1.05rem">⚙️ Campi dei task</strong><button type="button" class="btn btn-ghost" data-x>✕</button></div>
      <div class="rac-m-corpo"><div class="rac-m-info">Oltre a stato, assegnatario, priorità, scadenza e checklist, ogni task può avere questi campi. ${spazioAttivo() ? 'Valgono per tutto lo spazio condiviso.' : ''}</div>
        ${lista.map((c, i) => `<div class="tkc-riga" data-i="${i}"><input class="form-input" data-n placeholder="Nome del campo" value="${esc(c.nome)}">
          <select class="form-select" data-t>${Object.entries(TIPI_TASK).map(([k, l]) => `<option value="${k}" ${c.tipo === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${['selezione', 'etichette'].includes(c.tipo) ? `<input class="form-input tkc-opz" data-o placeholder="Voci separate da virgola" value="${esc((c.opzioni || []).join(', '))}">` : ''}
          <button type="button" class="btn btn-ghost" data-d title="Elimina campo">🗑️</button></div>`).join('') || '<div class="rac-m-info">Nessun campo extra.</div>'}
        <div><button type="button" class="btn btn-secondary" id="tkc-add">＋ Aggiungi campo</button></div></div>
      <div class="rac-m-piede"><span style="flex:1"></span><button type="button" class="btn btn-primary" id="tkc-salva">💾 Salva</button></div></div>`;
    const leggi = () => ov.querySelectorAll('.tkc-riga').forEach(r => { const c = lista[+r.dataset.i]; c.nome = r.querySelector('[data-n]').value.trim(); c.tipo = r.querySelector('[data-t]').value; const o = r.querySelector('[data-o]'); c.opzioni = o ? o.value.split(',').map(x => x.trim()).filter(Boolean) : []; });
    ov.querySelector('[data-x]').onclick = () => ov.remove();
    ov.querySelector('#tkc-add').onclick = () => { leggi(); lista.push({ id: nuovoId(), nome: '', tipo: 'testo', opzioni: [] }); disegna(); };
    ov.querySelectorAll('.tkc-riga [data-t]').forEach(s => s.onchange = () => { leggi(); disegna(); });
    ov.querySelectorAll('.tkc-riga [data-d]').forEach(b => b.onclick = () => { leggi(); lista.splice(+b.closest('.tkc-riga').dataset.i, 1); disegna(); });
    ov.querySelector('#tkc-salva').onclick = async () => { leggi(); await setImpostazione('taskCampi', lista.filter(c => c.nome)); log('Campi dei task aggiornati', 'modifica'); ov.remove(); renderTask(); };
  };
  disegna();
}
