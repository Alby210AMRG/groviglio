/* ============================================================
   Groviglio – task.js
   Vista “Task”: lavagna a colonne (Da fare · In corso · Fatto) per attività di lavoro,
   anche condivise con altre persone. A differenza dei ticket un task ha:
   assegnatario, checklist di sottopassi, commenti con menzioni (@nome) e collegamenti.
   Sono elementi di tipo 'task' senza raccolta (i ticket hanno una raccoltaId).
   ============================================================ */
import { getElementi, getElemento, creaElemento, aggiornaElemento, eliminaElemento, getImpostazione, impostaSpazio } from './db.js';
import { spazioAttivo, isAdmin, puoEliminare, statoSync } from './sync.js';
import { montaCollegamenti } from './collegamenti.js';
import { log } from './logger.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATI = [['da_fare', '⬜ Da fare'], ['in_corso', '🔄 In corso'], ['fatto', '✅ Fatto']];
const PRIO = { alta: 0, media: 1, bassa: 2 };
const nuovoId = () => 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const oggiIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const breve = x => (String(x || '').includes('@') ? x.split('@')[0] : String(x || ''));
const dataIt = s => { const [y, m, g] = String(s).split('T')[0].split('-'); return `${g}/${m}/${y}`; };
const oraIt = iso => new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

let _filtro = 'tutti', _cerca = '', _fattiTutti = false, _io = '';

/* Chi sono io: l'email della sincronizzazione, altrimenti il nome scelto nelle Impostazioni */
async function identita() {
  const st = statoSync();
  _io = (st.email || await getImpostazione('nomeUtente', '') || '').toLowerCase();
  return _io;
}
export const statoTask = t => t.stato && STATI.some(s => s[0] === t.stato) ? t.stato : (t.completato ? 'fatto' : 'da_fare');
const mio = t => !!_io && (String(t.assegnato || '').toLowerCase() === _io || (t.commenti || []).some(c => (c.menzioni || []).includes(_io)));

export async function renderTask() {
  await identita();
  const cont = document.getElementById('task-container'); if (!cont) return;
  const tutti = (await getElementi()).filter(e => e.tipo === 'task');
  const conta = tutti.filter(t => statoTask(t) !== 'fatto').length;
  const visibili = tutti.filter(t => {
    if (_filtro === 'miei' && !mio(t)) return false;
    if (_filtro === 'condivisi' && !t.spazio) return false;
    if (_filtro === 'privati' && t.spazio) return false;
    return !_cerca || (t.titolo + ' ' + (t.descrizione || '')).toLowerCase().includes(_cerca);
  });
  const chips = [['tutti', 'Tutti'], ['miei', 'I miei task'], ...(spazioAttivo() ? [['condivisi', '🤝 Condivisi'], ['privati', '🔒 Privati']] : [])];
  cont.innerHTML = `<div class="tk-wrap">
    <div class="tk-barra">
      <div class="tk-filtri">${chips.map(([k, l]) => `<button type="button" class="tk-chip${_filtro === k ? ' attivo' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
      <input class="form-input tk-cerca" id="tk-cerca" placeholder="Cerca nei task…" value="${esc(_cerca)}">
      <span class="tk-conta">${conta} da completare</span>
      <button type="button" class="btn btn-primary" id="tk-nuovo">＋ Nuovo task</button>
    </div>
    <div class="tk-colonne">${STATI.map(([k, l]) => colonna(k, l, visibili)).join('')}</div></div>`;
  cont.querySelectorAll('.tk-chip').forEach(b => b.onclick = () => { _filtro = b.dataset.f; renderTask(); });
  cont.querySelector('#tk-cerca').addEventListener('input', e => { _cerca = e.target.value.trim().toLowerCase(); clearTimeout(renderTask._t); renderTask._t = setTimeout(async () => { await renderTask(); const i = document.getElementById('tk-cerca'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 250); });
  cont.querySelector('#tk-nuovo').onclick = nuovoTask;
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
    </div></article>`;
}

async function cambiaStato(id, stato) {
  const t = await getElemento(id); if (!t || statoTask(t) === stato) return;
  await aggiornaElemento(id, { stato, completato: stato === 'fatto' });
  log(`Task “${t.titolo}” → ${STATI.find(s => s[0] === stato)[1]}`, 'modifica');
  document.dispatchEvent(new CustomEvent('storico-cambiato'));
}

async function nuovoTask() {
  const titolo = prompt('Titolo del nuovo task:'); if (!titolo?.trim()) return;
  const t = await creaElemento({ tipo: 'task', titolo: titolo.trim(), priorita: 'media', stato: 'da_fare', descrizione: '' });
  document.dispatchEvent(new CustomEvent('storico-cambiato'));
  await renderTask(); apriTask(t.id);
}

/* ─── Dettaglio del task ──────────────────────────────────────── */
export async function apriTask(id) {
  const t0 = await getElemento(id); if (!t0) return;
  await identita();
  document.getElementById('tk-overlay')?.remove();
  const ov = document.createElement('div'); ov.id = 'tk-overlay'; ov.className = 'rac-overlay';
  document.body.appendChild(ov);
  const sp = spazioAttivo();

  const disegna = async () => {
    const t = await getElemento(id); if (!t) { ov.remove(); return; }
    const membri = sp ? sp.membri : [];
    const opz = [...new Set([...(_io ? [_io] : []), ...membri, ...(t.assegnato ? [String(t.assegnato).toLowerCase()] : [])])];
    const cl = t.checklist || [], com = t.commenti || [];
    ov.innerHTML = `<div class="rac-modale tk-modale" role="dialog" aria-modal="true">
      <div class="rac-m-testa"><input class="rac-m-titolo" id="tk-t" value="${esc(t.titolo)}" aria-label="Titolo">
        ${t.spazio ? '<span class="rac-chiuso-badge">🤝 Condiviso</span>' : ''}<button type="button" class="btn btn-ghost" data-x aria-label="Chiudi">✕</button></div>
      <div class="rac-m-corpo">
        <div class="rac-campi">
          <div class="rac-f"><label class="rac-f-nome">Stato</label><select class="form-select" id="tk-stato">${STATI.map(([k, l]) => `<option value="${k}" ${statoTask(t) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="rac-f"><label class="rac-f-nome">Assegnato a</label><select class="form-select" id="tk-ass"><option value="">— nessuno —</option>${opz.map(m => `<option value="${esc(m)}" ${String(t.assegnato || '').toLowerCase() === m ? 'selected' : ''}>${esc(breve(m))}${m === _io ? ' (io)' : ''}</option>`).join('')}</select></div>
          <div class="rac-f"><label class="rac-f-nome">Priorità</label><select class="form-select" id="tk-prio">${['alta', 'media', 'bassa'].map(p => `<option value="${p}" ${(t.priorita || 'media') === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}</select></div>
          <div class="rac-f"><label class="rac-f-nome">Scadenza</label><input class="form-input" type="date" id="tk-scad" value="${esc(t.scadenza ? String(t.scadenza).split('T')[0] : '')}"></div>
          <div class="rac-f rac-f-largo"><label class="rac-f-nome">Descrizione</label><textarea class="form-input rac-f-lungo" id="tk-desc" rows="3">${esc(t.descrizione || '')}</textarea></div>
        </div>

        <div class="tk-sez"><div class="col-testa"><strong>☑ Checklist ${cl.length ? `<span class="rac-m-info">${cl.filter(x => x.fatto).length}/${cl.length}</span>` : ''}</strong></div>
          ${cl.length ? `<div class="tk-barra-av"><div style="width:${Math.round(100 * cl.filter(x => x.fatto).length / cl.length)}%"></div></div>` : ''}
          <div id="tk-cl">${cl.map(x => `<div class="tk-cl-riga" data-i="${esc(x.id)}"><input type="checkbox" ${x.fatto ? 'checked' : ''}><span class="${x.fatto ? 'fatto' : ''}">${esc(x.testo)}</span><button type="button" class="btn btn-ghost" data-del title="Rimuovi">✕</button></div>`).join('')}</div>
          <div class="tk-agg"><input class="form-input" id="tk-cl-nuovo" placeholder="Nuovo sottopasso…"><button type="button" class="btn btn-secondary" id="tk-cl-agg">＋</button></div></div>

        <div class="tk-sez" id="tk-col"></div>

        <div class="tk-sez"><div class="col-testa"><strong>💬 Commenti</strong></div>
          <div id="tk-com">${[...com].reverse().map(c => `<div class="tk-com"><div class="tk-com-meta">✍️ ${esc(breve(c.autore) || 'anonimo')} · ${esc(oraIt(c.creato))}</div><div>${esc(c.testo).replace(/@([\w.\-]+)/g, '<span class="tk-menz">@$1</span>')}</div></div>`).join('') || '<div class="rac-m-info">Ancora nessun commento.</div>'}</div>
          <textarea class="form-input" id="tk-com-nuovo" rows="2" placeholder="Scrivi un commento… usa @nome per citare qualcuno"></textarea>
          <div class="tk-agg">${membri.filter(m => m !== _io).map(m => `<button type="button" class="tk-chip" data-menz="${esc(breve(m))}">@${esc(breve(m))}</button>`).join('')}<span style="flex:1"></span><button type="button" class="btn btn-primary" id="tk-com-agg">Commenta</button></div></div>
      </div>
      <div class="rac-m-piede">
        ${puoEliminare(t) ? '<button type="button" class="btn btn-danger" id="tk-del">🗑️ Elimina task</button>' : ''}
        ${sp ? `<button type="button" class="btn btn-ghost" id="tk-vis">${t.spazio ? '🤝 Condiviso' : '🔒 Privato'}</button>` : ''}
        <span style="flex:1"></span><button type="button" class="btn btn-primary" id="tk-salva">💾 Salva</button></div></div>`;
    montaCollegamenti(ov.querySelector('#tk-col'), id);
    const q = s => ov.querySelector(s);
    const chiudi = () => { ov.remove(); document.dispatchEvent(new CustomEvent('storico-cambiato')); if (document.getElementById('task-container')?.offsetParent) renderTask(); };
    q('[data-x]').onclick = chiudi; ov.onmousedown = e => { if (e.target === ov) chiudi(); };
    // la checklist e i commenti si salvano subito; il resto con “Salva”
    const salvaCampi = async () => {
      const stato = q('#tk-stato').value;
      await aggiornaElemento(id, { titolo: q('#tk-t').value.trim() || t.titolo, stato, completato: stato === 'fatto', assegnato: q('#tk-ass').value || null, priorita: q('#tk-prio').value, scadenza: q('#tk-scad').value || null, descrizione: q('#tk-desc').value });
    };
    q('#tk-salva').onclick = async () => { await salvaCampi(); log(`Task “${t.titolo}” salvato`, 'modifica'); chiudi(); };
    const cambiaCl = async f => { await salvaCampi(); const x = await getElemento(id); await aggiornaElemento(id, { checklist: f([...(x.checklist || [])]) }); disegna(); };
    q('#tk-cl-agg').onclick = () => { const v = q('#tk-cl-nuovo').value.trim(); if (v) cambiaCl(l => [...l, { id: nuovoId(), testo: v, fatto: false }]); };
    q('#tk-cl-nuovo').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); q('#tk-cl-agg').click(); } });
    ov.querySelectorAll('.tk-cl-riga').forEach(r => {
      r.querySelector('input').onchange = e => cambiaCl(l => l.map(x => x.id === r.dataset.i ? { ...x, fatto: e.target.checked } : x));
      r.querySelector('[data-del]').onclick = () => cambiaCl(l => l.filter(x => x.id !== r.dataset.i));
    });
    ov.querySelectorAll('[data-menz]').forEach(b => b.onclick = () => { const a = q('#tk-com-nuovo'); a.value += (a.value && !/\s$/.test(a.value) ? ' ' : '') + '@' + b.dataset.menz + ' '; a.focus(); });
    q('#tk-com-agg').onclick = async () => {
      const testo = q('#tk-com-nuovo').value.trim(); if (!testo) return;
      await salvaCampi();
      const nomi = [...testo.matchAll(/@([\w.\-]+)/g)].map(m => m[1].toLowerCase());
      const menzioni = membri.filter(m => nomi.includes(breve(m).toLowerCase()));
      const x = await getElemento(id);
      await aggiornaElemento(id, { commenti: [...(x.commenti || []), { id: nuovoId(), autore: _io || 'io', creato: new Date().toISOString(), testo, menzioni }] });
      log(`Commento sul task “${x.titolo}”${menzioni.length ? ' con menzioni' : ''}`, 'modifica'); disegna();
    };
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
}
