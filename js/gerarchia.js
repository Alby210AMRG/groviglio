/* ============================================================
   Groviglio – gerarchia.js (0.049)
   - Ticket, task e procedure appartengono a Macroprogetti e Progetti.
     Un ticket ha il progetto della propria RACCOLTA (campo `progettoId` della raccolta), oppure uno suo (campo `parentId`,
     che ha la precedenza). Così tutti i ticket di “Porrini” stanno sotto il macroprogetto “Porrini Moda e Casa”
     senza dover modificare ogni ticket.
   - Impostazione condivisa “Mostra ticket / Mostra task” per Cervello, Mappa, Albero e Tabella.
   ============================================================ */
import { getElementiTutti, getImpostazione, setImpostazione, creaElemento } from './db.js';
import { log } from './logger.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/* ─── Mostra / nascondi ticket e task (un'unica impostazione per tutte le viste) ─── */
export async function leggiMostra() {
  const m = (await getImpostazione('vistaMostra', null)) || {};
  return { ticket: m.ticket !== false, task: m.task !== false };
}
export async function impostaMostra(patch) {
  const m = { ...(await leggiMostra()), ...patch };
  await setImpostazione('vistaMostra', m);
  document.dispatchEvent(new CustomEvent('mostra-cambiato', { detail: m }));
  return m;
}
export const filtraMostra = (lista, m) => lista.filter(e => (e.tipo !== 'ticket' || m.ticket) && (e.tipo !== 'task' || m.task));

/** Le due spunte "🎫 Ticket / ✅ Task" da mettere in cima alle viste; `dopo` ridisegna la vista */
export async function disegnaSpunte(host, dopo) {
  if (!host) return; const m = await leggiMostra();
  host.className = (host.className + ' mostra-bar').replace(/\s+/g, ' ').trim();
  host.innerHTML = `<span class="mostra-t">Mostra</span>
    <label class="mostra-chk"><input type="checkbox" data-m="ticket" ${m.ticket ? 'checked' : ''}> 🎫 Ticket</label>
    <label class="mostra-chk"><input type="checkbox" data-m="task" ${m.task ? 'checked' : ''}> ✅ Task</label>`;
  host.querySelectorAll('input').forEach(i => i.addEventListener('change', async () => { await impostaMostra({ [i.dataset.m]: i.checked }); dopo?.(); }));
}

/* ─── Gerarchia effettiva ─── */
export const raccolteDi = async () => { const r = await getImpostazione('raccolte', []); return Array.isArray(r) ? r : []; };

/** Tutti gli elementi (eventi esclusi). I ticket hanno tipo 'ticket' e `parentId` = progetto proprio o della raccolta (`_ereditato` se viene dalla raccolta) */
export async function elementiGerarchia() {
  const [tutti, raccolte] = await Promise.all([getElementiTutti(), raccolteDi()]);
  const progRacc = new Map(raccolte.filter(r => r.progettoId).map(r => [r.id, r.progettoId]));
  const ids = new Set(tutti.map(e => e.id));
  return tutti.filter(e => e.tipo !== 'evento').map(e => {
    if (!e.raccoltaId) return e;
    const proprio = e.parentId && ids.has(e.parentId) ? e.parentId : null;
    const p = proprio || (progRacc.has(e.raccoltaId) && ids.has(progRacc.get(e.raccoltaId)) ? progRacc.get(e.raccoltaId) : null);
    return { ...e, tipo: 'ticket', parentId: p, _ereditato: !proprio && !!p };
  });
}

/** Albero per la vista ad Albero: ticket e task secondo le spunte; oltre 12 ticket sotto lo stesso progetto vanno in un gruppo richiuso */
export async function alberoGerarchia() {
  const m = await leggiMostra();
  const lista = filtraMostra(await elementiGerarchia(), m).filter(e => e.tipo !== 'ticket' || e.parentId);
  const mappa = {}; for (const e of lista) mappa[e.id] = { ...e, figli: [] };
  const radici = [];
  for (const e of lista) { if (e.parentId && mappa[e.parentId]) mappa[e.parentId].figli.push(mappa[e.id]); else radici.push(mappa[e.id]); }
  const ordina = nodi => {
    nodi.sort((a, b) => (a.tipo === 'ticket') - (b.tipo === 'ticket') || (a.tipo === 'ticket' ? String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) : (a.ordine ?? 0) - (b.ordine ?? 0)));
    for (const n of nodi) ordina(n.figli);
  };
  ordina(radici);
  const raggruppa = nodi => {
    for (const n of nodi) {
      raggruppa(n.figli);
      const tk = n.figli.filter(f => f.tipo === 'ticket');
      if (tk.length > 12) { n.figli = [...n.figli.filter(f => f.tipo !== 'ticket'), { id: 'gruppo-' + n.id, tipo: 'gruppo', titolo: `Ticket (${tk.length})`, figli: tk, _gruppo: true }]; }
    }
  };
  raggruppa(radici);
  return radici;
}

/* ─── Collegare le raccolte ai progetti (una volta sola, poi vale per tutti i ticket presenti e futuri) ─── */
export async function apriRaccolteProgetti() {
  document.getElementById('gr-overlay')?.remove();
  const [raccolte, tutti] = await Promise.all([raccolteDi(), getElementiTutti()]);
  const progetti = tutti.filter(e => (e.tipo === 'macroprogetto' || e.tipo === 'progetto') && !e.raccoltaId)
    .sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'macroprogetto' ? -1 : 1) || String(a.titolo).localeCompare(String(b.titolo), 'it'));
  const conta = {}; for (const e of tutti) if (e.raccoltaId) conta[e.raccoltaId] = (conta[e.raccoltaId] || 0) + 1;
  // Suggerimento: il progetto che ha nel titolo il nome della raccolta (es. raccolta “Porrini” → “Porrini Moda e Casa”)
  const suggerisci = r => { const n = norm(r.nome); if (!n) return null; return progetti.find(p => norm(p.titolo) === n) || progetti.find(p => p.tipo === 'macroprogetto' && norm(p.titolo).includes(n)) || progetti.find(p => norm(p.titolo).includes(n)) || null; };

  const ov = document.createElement('div'); ov.id = 'gr-overlay'; ov.className = 'rac-overlay';
  const righe = raccolte.map((r, i) => {
    const sug = !r.progettoId ? suggerisci(r) : null; const val = r.progettoId || sug?.id || '';
    const opz = progetti.map(p => `<option value="${esc(p.id)}" ${p.id === val ? 'selected' : ''}>${p.tipo === 'macroprogetto' ? '🏛️' : '📁'} ${esc(p.titolo)}</option>`).join('');
    return `<div class="gr-riga" data-i="${i}"><div class="gr-nome">${esc(r.icona || '🎫')} <b>${esc(r.nome)}</b> <span class="rac-m-info">${conta[r.id] || 0} ticket</span></div>
      <select class="form-select gr-sel"><option value="">— nessun progetto —</option>${opz}<option value="__nuovo">➕ Crea il macroprogetto “${esc(r.nome)}”</option></select>
      ${sug ? '<div class="rac-m-info">✨ Suggerito dal nome della raccolta</div>' : ''}</div>`;
  }).join('');
  ov.innerHTML = `<div class="rac-modale" role="dialog" aria-modal="true" style="max-width:680px">
    <div class="rac-m-testa"><strong style="flex:1;font-size:1.05rem">🏛️ Raccolte e progetti</strong><button type="button" class="btn btn-ghost" data-x>✕</button></div>
    <div class="rac-m-corpo"><p class="rac-m-info" style="margin-top:0">Collega ogni raccolta a un macroprogetto o progetto: tutti i suoi ticket, presenti e futuri, ne faranno parte (nel Cervello, nella Mappa, nell'Albero e nella Tabella). Un singolo ticket può avere un progetto suo dal dettaglio.</p>
      ${righe || '<div class="rac-m-info">Non hai ancora nessuna raccolta di ticket.</div>'}</div>
    <div class="rac-m-piede"><span style="flex:1"></span><button type="button" class="btn btn-secondary" data-x>Annulla</button><button type="button" class="btn btn-primary" id="gr-applica" ${raccolte.length ? '' : 'disabled'}>Applica</button></div></div>`;
  document.body.appendChild(ov);
  const chiudi = () => ov.remove();
  ov.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', chiudi));
  ov.addEventListener('mousedown', e => { if (e.target === ov) chiudi(); });
  ov.querySelector('#gr-applica').addEventListener('click', async () => {
    const nuove = raccolte.map(r => ({ ...r })); let creati = 0, collegate = 0;
    for (const riga of ov.querySelectorAll('.gr-riga')) {
      const i = +riga.dataset.i; let v = riga.querySelector('.gr-sel').value;
      if (v === '__nuovo') { const m = await creaElemento({ tipo: 'macroprogetto', titolo: nuove[i].nome, descrizione: '' }); v = m.id || m; creati++; }
      if ((nuove[i].progettoId || '') !== v) collegate++;
      if (v) nuove[i].progettoId = v; else delete nuove[i].progettoId;
    }
    await setImpostazione('raccolte', nuove);
    log(`Raccolte collegate ai progetti: ${collegate} modificate, ${creati} macroprogetti creati`, 'modifica');
    document.dispatchEvent(new CustomEvent('storico-cambiato'));
    chiudi(); import('./ui.js').then(u => u.mostraToast?.(`✅ ${collegate} raccolte collegate${creati ? `, ${creati} macroprogetti creati` : ''}`, 'success')).catch(() => {});
  });
}
