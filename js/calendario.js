/* ============================================================
   Groviglio – calendario.js
   Vista a calendario: mese + elenco dei prossimi 30 giorni.
   Mostra: ticket aperti con scadenza (“Entro il”), note/idee/progetti con scadenza,
   compleanni ed eventi liberi (con ricorrenza annuale o mensile).
   Gli eventi sono elementi di tipo 'evento' (si sincronizzano come gli altri) ma non compaiono
   in Elenco, Mappa e Tabella. Data in `scadenza` (AAAA-MM-GG), ricorrenza in `ricorrenza`.
   ============================================================ */
import { log } from './logger.js';
import { getElementiTutti, getElemento, creaElemento, aggiornaElemento, eliminaElemento } from './db.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const GIORNI = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
const ICONE = { ticket: '🎫', compleanno: '🎂', evento: '📅', nota: '📝', idea: '💡', progetto: '📁', macroprogetto: '🏛️', task: '✅' };
const p2 = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const daIso = s => { const [y, m, g] = s.split('-').map(Number); return new Date(y, m - 1, g); };
const piu = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const dataIt = s => daIt(s);
const daIt = s => { const [y, m, g] = s.split('-'); return `${g}/${m}/${y}`; };

let _mese = new Date(); _mese.setDate(1);
let _elementi = [];

/* ─── Raccolta delle voci in un intervallo [da, a] (stringhe AAAA-MM-GG) ─── */
export function voci(da, a, elementi = _elementi) {
  const oggi = iso(new Date()), out = [];
  const dentro = d => d >= da && d <= a;
  for (const e of elementi) {
    const base = String(e.scadenza || '').split('T')[0];
    if (!base || !/^\d{4}-\d{2}-\d{2}$/.test(base)) continue;
    if (e.tipo === 'evento') {
      const k = e.categoria === 'compleanno' ? 'compleanno' : 'evento';
      const [y, m, g] = base.split('-').map(Number);
      const aggiungi = d => out.push({ data: d, k, id: e.id, titolo: e.titolo, ev: e });
      if (e.ricorrenza === 'annuale') {
        for (let yy = Number(da.slice(0, 4)); yy <= Number(a.slice(0, 4)); yy++) {
          const dt = new Date(yy, m - 1, g); if (dt.getMonth() !== m - 1) continue;     // 29 febbraio negli anni non bisestili
          if (dentro(iso(dt))) aggiungi(iso(dt));
        }
      } else if (e.ricorrenza === 'mensile') {
        const d0 = daIso(da), d1 = daIso(a);
        for (let c = new Date(d0.getFullYear(), d0.getMonth(), 1); c <= d1; c = new Date(c.getFullYear(), c.getMonth() + 1, 1)) {
          const dt = new Date(c.getFullYear(), c.getMonth(), g); if (dt.getMonth() !== c.getMonth()) continue;
          if (dentro(iso(dt))) aggiungi(iso(dt));
        }
      } else if (dentro(base)) aggiungi(base);
      continue;
    }
    if (e.completato || !dentro(base)) continue;
    out.push({ data: base, k: e.raccoltaId ? 'ticket' : e.tipo, id: e.id, titolo: e.titolo, scaduto: base < oggi, ticket: !!e.raccoltaId });
  }
  return out.sort((x, y) => x.data.localeCompare(y.data) || x.titolo.localeCompare(y.titolo));
}

/* ─── Badge "oggi" sulla barra mobile (0.044) ─────────────────
   Se per oggi c'è qualcosa (eventi, compleanni, scadenze di ticket/task/note, comprese quelle non ancora chiuse del giorno)
   l'icona Calendario pulsa piano e mostra il totale del giorno. Si aggiorna ogni minuto, quando l'app torna visibile
   e dopo ogni salvataggio/sincronizzazione. Sul PC la barra non c'è, quindi non si vede. */
export async function aggiornaBadgeOggi() {
  const badge = document.getElementById('bnav-cal-badge'); if (!badge) return;
  const btn = badge.closest('.bnav-item');
  try {
    const oggi = iso(new Date());
    const n = voci(oggi, oggi, await getElementiTutti()).length;
    badge.textContent = n > 99 ? '99+' : String(n); badge.hidden = n === 0;
    btn?.classList.toggle('bnav-oggi', n > 0);
    btn?.setAttribute('aria-label', n ? `Calendario: ${n} ${n === 1 ? 'cosa' : 'cose'} oggi` : 'Calendario');
  } catch (_) { /* il badge non deve mai disturbare l'app */ }
}
let _badgeAvviato = false;
export function avviaBadgeOggi() {
  if (_badgeAvviato) return; _badgeAvviato = true;
  aggiornaBadgeOggi();
  setInterval(aggiornaBadgeOggi, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) aggiornaBadgeOggi(); });
  for (const ev of ['sync-stato', 'attivita-cambiata', 'storico-cambiato']) document.addEventListener(ev, () => aggiornaBadgeOggi());
}

/* ─── Disegno ─────────────────────────────────────────────── */
export async function renderCalendario() {
  const box = document.getElementById('calendario-container'); if (!box) return;
  _elementi = await getElementiTutti(); aggiornaBadgeOggi();
  const oggi = iso(new Date());
  const primo = new Date(_mese.getFullYear(), _mese.getMonth(), 1);
  const inizio = piu(primo, -((primo.getDay() + 6) % 7));            // lunedì della prima settimana
  const righe = Math.ceil((((primo.getDay() + 6) % 7) + new Date(primo.getFullYear(), primo.getMonth() + 1, 0).getDate()) / 7);
  const fine = piu(inizio, righe * 7 - 1);
  const prossimiA = iso(piu(new Date(), 30));
  const tutte = voci(iso(inizio) < oggi ? iso(inizio) : oggi, iso(fine) > prossimiA ? iso(fine) : prossimiA);
  const perGiorno = {}; tutte.forEach(v => (perGiorno[v.data] ||= []).push(v));

  const chip = v => `<button type="button" class="cal-chip cal-${v.k}${v.scaduto ? ' cal-scaduto' : ''}" data-id="${esc(v.id)}" data-k="${v.k}" title="${esc(v.titolo)}">${ICONE[v.k] || '•'} ${esc(v.titolo)}</button>`;
  let celle = '';
  for (let i = 0; i < righe * 7; i++) {
    const d = piu(inizio, i), s = iso(d), lista = perGiorno[s] || [];
    celle += `<div class="cal-cella${d.getMonth() !== primo.getMonth() ? ' cal-fuori' : ''}${s === oggi ? ' cal-oggi' : ''}" data-giorno="${s}">
      <span class="cal-num">${d.getDate()}</span>
      ${lista.slice(0, 3).map(chip).join('')}${lista.length > 3 ? `<span class="cal-altri" data-giorno="${s}" data-elenco="1">+${lista.length - 3} altri</span>` : ''}</div>`;
  }
  const prossimi = tutte.filter(v => v.data >= oggi && v.data <= prossimiA);
  const gr = {}; prossimi.forEach(v => (gr[v.data] ||= []).push(v));
  box.innerHTML = `<div class="cal-wrap">
    <div class="cal-principale">
      <div class="cal-barra">
        <button type="button" class="btn btn-secondary" data-cal="prec" title="Mese precedente">‹</button>
        <strong class="cal-titolo">${MESI[primo.getMonth()]} ${primo.getFullYear()}</strong>
        <button type="button" class="btn btn-secondary" data-cal="succ" title="Mese successivo">›</button>
        <button type="button" class="btn btn-ghost" data-cal="oggi">Oggi</button>
        <span style="flex:1"></span>
        <button type="button" class="btn btn-secondary" data-cal="csv">📥 Importa compleanni (CSV)</button>
        <button type="button" class="btn btn-primary" data-cal="nuovo">＋ Evento</button>
      </div>
      <div class="cal-griglia">${GIORNI.map(g => `<div class="cal-giorno-nome">${g}</div>`).join('')}${celle}</div>
      <div class="cal-legenda"><span>🎫 ticket</span><span>📝 note e progetti</span><span>🎂 compleanni</span><span>📅 eventi</span><span class="cal-scaduto-l">in rosso: scaduto</span></div>
    </div>
    <aside class="cal-laterale">
      <div class="cal-lat-titolo">Prossimi 30 giorni</div>
      ${prossimi.length ? Object.entries(gr).map(([d, l]) => `<div class="cal-lat-giorno${d === oggi ? ' cal-lat-oggi' : ''}"><div class="cal-lat-data">${d === oggi ? 'Oggi' : new Date(d + 'T12:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}</div>${l.map(chip).join('')}</div>`).join('')
        : '<div class="cal-vuoto">Niente in programma nei prossimi 30 giorni.</div>'}
    </aside></div>`;

  box.querySelector('[data-cal="prec"]').onclick = () => { _mese = new Date(_mese.getFullYear(), _mese.getMonth() - 1, 1); renderCalendario(); };
  box.querySelector('[data-cal="succ"]').onclick = () => { _mese = new Date(_mese.getFullYear(), _mese.getMonth() + 1, 1); renderCalendario(); };
  box.querySelector('[data-cal="oggi"]').onclick = () => { _mese = new Date(); _mese.setDate(1); renderCalendario(); };
  box.querySelector('[data-cal="nuovo"]').onclick = () => modaleEvento(null, oggi);
  box.querySelector('[data-cal="csv"]').onclick = importaCsv;
  box.querySelectorAll('.cal-chip').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); apriVoce(b.dataset.id, b.dataset.k); }));
  box.querySelectorAll('.cal-cella').forEach(c => c.addEventListener('click', e => { if (e.target.closest('.cal-chip')) return; apriGiorno(c.dataset.giorno); }));
}

/** Scheda del giorno: tutte le voci (ognuna a tendina) e il pulsante per aggiungere un evento */
function apriGiorno(giorno) {
  document.getElementById('cal-giorno-ov')?.remove();
  const lista = voci(giorno, giorno).filter(v => v.data === giorno);
  const ov = document.createElement('div'); ov.id = 'cal-giorno-ov'; ov.className = 'rac-overlay';
  const titolo = new Date(giorno + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const nomi = { ticket: 'Ticket', compleanno: 'Compleanno', evento: 'Evento', task: 'Task', progetto: 'Progetto', nota: 'Nota' };
  ov.innerHTML = `<div class="rac-modale cal-giorno-modale" role="dialog" aria-modal="true" style="max-width:520px">
    <div class="rac-m-testa"><strong style="font-size:1.05rem;flex:1;text-transform:capitalize">${esc(titolo)}</strong><button type="button" class="btn btn-ghost" data-x>✕</button></div>
    <div class="rac-m-corpo">
      ${lista.length ? lista.map((v, i) => `<details class="cal-voce"${lista.length === 1 ? ' open' : ''}>
          <summary><span class="cal-voce-ico">${ICONE[v.k] || '•'}</span><span class="cal-voce-tit${v.scaduto ? ' cal-scaduto' : ''}">${esc(v.titolo)}</span><span class="cal-voce-tipo">${nomi[v.k] || v.k}</span></summary>
          <div class="cal-voce-corpo">${v.dettaglio ? `<div>${esc(v.dettaglio)}</div>` : ''}<button type="button" class="btn btn-secondary" data-apri="${i}">${v.k === 'evento' || v.k === 'compleanno' ? '✏️ Modifica' : '↗ Apri'}</button></div>
        </details>`).join('') : '<div class="rac-m-info">Niente in programma in questo giorno.</div>'}
    </div>
    <div class="rac-m-piede"><span class="rac-m-info">${lista.length} ${lista.length === 1 ? 'voce' : 'voci'}</span><span style="flex:1"></span><button type="button" class="btn btn-primary" data-nuovo>＋ Nuovo evento</button></div></div>`;
  document.body.appendChild(ov);
  const chiudi = () => ov.remove();
  ov.addEventListener('mousedown', e => { if (e.target === ov) chiudi(); });
  ov.querySelector('[data-x]').onclick = chiudi;
  ov.querySelector('[data-nuovo]').onclick = () => { chiudi(); modaleEvento(null, giorno); };
  ov.querySelectorAll('[data-apri]').forEach(b => b.onclick = () => { const v = lista[+b.dataset.apri]; chiudi(); apriVoce(v.id, v.k); });
}

export async function apriVoce(id, k) {
  if (k === 'compleanno' || k === 'evento') return modaleEvento(await getElemento(id));
  if (k === 'ticket') return (await import('./raccolte.js')).apriTicket(id);
  return (await import('./ui.js')).apriDettaglio(id);
}

/* ─── Evento: nuovo / modifica ────────────────────────────── */
function modaleEvento(ev, data) {
  document.getElementById('cal-overlay')?.remove();
  const ov = document.createElement('div'); ov.id = 'cal-overlay'; ov.className = 'rac-overlay';
  const d = ev ? String(ev.scadenza).split('T')[0] : data;
  ov.innerHTML = `<div class="rac-modale" role="dialog" aria-modal="true" style="max-width:460px">
    <div class="rac-m-testa"><strong style="font-size:1.1rem;flex:1">${ev ? 'Modifica evento' : 'Nuovo evento'}</strong><button type="button" class="btn btn-ghost" data-x>✕</button></div>
    <div class="rac-m-corpo">
      <label class="rac-f-nome">Titolo</label><input class="form-input" id="ce-titolo" value="${esc(ev?.titolo || '')}" placeholder="Es. Riunione, Mario Rossi…">
      <label class="rac-f-nome">Data${ev?.ricorrenza ? ' (prima occorrenza)' : ''}</label><input class="form-input" id="ce-data" type="date" value="${d}">
      <label class="rac-f-nome">Tipo</label>
      <select class="form-input" id="ce-cat"><option value="evento"${ev?.categoria !== 'compleanno' ? ' selected' : ''}>📅 Evento</option><option value="compleanno"${ev?.categoria === 'compleanno' ? ' selected' : ''}>🎂 Compleanno</option></select>
      <label class="rac-f-nome">Ricorrenza</label>
      <select class="form-input" id="ce-ric">${[['', 'Nessuna'], ['annuale', 'Ogni anno'], ['mensile', 'Ogni mese']].map(([v, t]) => `<option value="${v}"${(ev?.ricorrenza || '') === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <label class="rac-f-nome">Note</label><textarea class="form-input" id="ce-note" rows="3">${esc(ev?.descrizione || '')}</textarea>
      <div id="ce-err" class="rac-m-info" style="color:var(--danger,#E04860)"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-primary" id="ce-salva">Salva</button>${ev ? '<button type="button" class="btn btn-ghost" id="ce-elimina">🗑️ Elimina</button>' : ''}</div>
    </div></div>`;
  document.body.appendChild(ov);
  const chiudi = () => ov.remove();
  ov.addEventListener('mousedown', e => { if (e.target === ov) chiudi(); });
  ov.querySelector('[data-x]').onclick = chiudi;
  ov.querySelector('#ce-salva').onclick = async () => {
    const dati = { titolo: ov.querySelector('#ce-titolo').value.trim(), scadenza: ov.querySelector('#ce-data').value,
      categoria: ov.querySelector('#ce-cat').value, ricorrenza: ov.querySelector('#ce-ric').value || null, descrizione: ov.querySelector('#ce-note').value };
    if (!dati.titolo || !dati.scadenza) { ov.querySelector('#ce-err').textContent = 'Servono titolo e data.'; return; }
    if (ev) await aggiornaElemento(ev.id, dati); else await creaElemento({ ...dati, tipo: 'evento' });
    chiudi(); renderCalendario();
  };
  ov.querySelector('#ce-elimina')?.addEventListener('click', async () => {
    if (!confirm(`Eliminare «${ev.titolo}»?`)) return;
    await eliminaElemento(ev.id); chiudi(); renderCalendario();
  });
  ov.querySelector('#ce-titolo').focus();
}

/* ─── Importazione compleanni da CSV (nome,prossima_data) ──── */
const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Interpreta le date: formato MM-GG-AA o GG-MM-AA (deciso dai valori); anno a 2 cifre = 20AA */
export function leggiCsvCompleanni(testo) {
  const righe = testo.replace(/^﻿/, '').split(/\r?\n/).map(r => r.trim()).filter(Boolean);
  const dati = [];
  for (const r of righe) {
    const i = r.lastIndexOf(','); if (i < 1) continue;
    const nome = r.slice(0, i).trim().replace(/\s+/g, ' ').replace(/^"|"$/g, '');
    const m = r.slice(i + 1).trim().match(/^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})$/);
    if (!nome || !m) continue;                                           // intestazione o riga non valida
    dati.push({ nome, a: Number(m[1]), b: Number(m[2]), c: Number(m[3]) });
  }
  const isoFirst = dati.some(x => x.a > 31);                              // AAAA-MM-GG
  const gmFirst = !isoFirst && dati.some(x => x.a > 12);                  // GG-MM-AA
  const formato = isoFirst ? 'AAAA-MM-GG' : gmFirst ? 'GG-MM-AA' : 'MM-GG-AA';
  const out = [], scartate = [];
  for (const x of dati) {
    let y, mo, g;
    if (isoFirst) [y, mo, g] = [x.a, x.b, x.c]; else if (gmFirst) [g, mo, y] = [x.a, x.b, x.c]; else [mo, g, y] = [x.a, x.b, x.c];
    if (y < 100) y += 2000;
    const dt = new Date(y, mo - 1, g);
    if (dt.getMonth() !== mo - 1 || dt.getDate() !== g) { scartate.push(x.nome); continue; }
    out.push({ nome: x.nome, data: iso(dt) });
  }
  return { elementi: out, scartate, formato };
}

function importaCsv() {
  const input = document.createElement('input'); input.type = 'file'; input.accept = '.csv,text/csv,text/plain';
  input.onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const { elementi, scartate, formato } = leggiCsvCompleanni(await f.text());
    if (!elementi.length) { alert('Nel file non ho trovato righe valide (servono: nome,data).'); return; }
    const es = elementi[0];
    if (!confirm(`Trovati ${elementi.length} compleanni (date lette come ${formato}: «${es.nome}» → ${daIt(es.data)}).${scartate.length ? `\n${scartate.length} righe con data non valida saranno saltate.` : ''}\n\nLi importo con ricorrenza annuale? Se li hai già importati, vengono aggiornati senza doppioni.`)) return;
    const tutti = new Map((await getElementiTutti()).map(x => [x.id, x]));
    let nuovi = 0, agg = 0;
    for (const x of elementi) {
      const id = 'compleanno-' + slug(x.nome), dati = { titolo: x.nome, scadenza: x.data, categoria: 'compleanno', ricorrenza: 'annuale' };
      if (tutti.has(id)) { await aggiornaElemento(id, dati); agg++; } else { await creaElemento({ ...dati, id, tipo: 'evento' }); nuovi++; }
    }
    log(`Calendario: importati compleanni da CSV (${nuovi} nuovi, ${agg} aggiornati, ${scartate.length} scartati)`, 'import');
    const { mostraToast } = await import('./ui.js');
    mostraToast(`🎂 Compleanni: ${nuovi} nuovi, ${agg} aggiornati`, 'success');
    renderCalendario();
  };
  input.click();
}

/* ─── Testo del calendario per l'assistente AI (compleanni, eventi, prossimi 30 giorni) ─── */
export async function testoCalendario() {
  const els = await getElementiTutti();
  const ev = els.filter(e => e.tipo === 'evento' && e.scadenza);
  if (!ev.length) return '';
  const oggi = iso(new Date()), fra30 = iso(piu(new Date(), 30)), gm = s => daIt(s).slice(0, 5);
  const comp = ev.filter(e => e.categoria === 'compleanno' && e.ricorrenza === 'annuale').sort((a, b) => String(a.scadenza).slice(5).localeCompare(String(b.scadenza).slice(5)));
  const altri = ev.filter(e => !comp.includes(e));
  const prossimi = voci(oggi, fra30, els).filter(v => v.k === 'compleanno' || v.k === 'evento' || v.k === 'ticket');
  return `## CALENDARIO (oggi è ${daIt(oggi)})\n` +
    (comp.length ? `Compleanni (ogni anno): ${comp.map(e => `${e.titolo} ${gm(String(e.scadenza).split('T')[0])}`).join('; ')}\n` : '') +
    (altri.length ? `Eventi: ${altri.map(e => `${e.titolo} ${daIt(String(e.scadenza).split('T')[0])}${e.ricorrenza ? ' (' + e.ricorrenza + ')' : ''}`).join('; ')}\n` : '') +
    (prossimi.length ? `Prossimi 30 giorni: ${prossimi.map(v => `${daIt(v.data)} ${v.k === 'ticket' ? 'ticket ' : ''}${v.titolo}`).join('; ')}\n` : '');
}
