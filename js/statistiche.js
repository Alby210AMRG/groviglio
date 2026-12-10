/* ============================================================
   Groviglio – statistiche.js
   Statistiche dei ticket di una raccolta: aperti/chiusi, tempi di chiusura,
   andamento mensile, distribuzione per campo, età dei ticket aperti.
   Il tempo di chiusura = data di chiusura − data di creazione. Per i ticket chiusi prima
   dell'introduzione della data di chiusura (o importati) si usa l'ultima modifica.
   ============================================================ */
import { getElementiTutti, getImpostazione } from './db.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GG = 864e5;
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
let _raccolta = null, _periodo = '365', _da = '', _a = '';

const tCreato = e => Date.parse(e.createdAt || '') || 0;
// Data di chiusura: certa solo se chiuso in Groviglio; per i ticket importati uso l'ultima voce del diario
// (la “ultima modifica” di Anytype cambia anche per semplici ritocchi). Senza data attendibile → 0 (escluso dalle medie).
export const tChiuso = e => {
  if (e.chiusoOrigine === 'app' && e.chiusoIl) return Date.parse(e.chiusoIl) || 0;
  const dd = (e.diario || []).map(d => Date.parse(d.data || '') || 0).filter(Boolean);
  if (dd.length) return Math.max(...dd);
  return Date.parse(e.chiusoIl || '') || 0;
};
const chiusuraNota = e => e.completato && tChiuso(e) >= tCreato(e) - GG && tCreato(e) > 0 && tChiuso(e) > 0;
const giorni = ms => ms / GG;
const fmtGiorni = g => g == null ? '—' : g < 1 ? `${Math.round(g * 24)} h` : g < 10 ? `${g.toFixed(1)} gg` : `${Math.round(g)} gg`;
const media = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const mediana = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export async function renderStatistiche() {
  const cont = document.getElementById('statistiche-container'); if (!cont) return;
  const defs = (await getImpostazione('raccolte', [])) || [];
  if (!defs.length) { cont.innerHTML = '<div class="st-wrap"><p>Nessuna raccolta: crea la prima da “Raccolte ticket”.</p></div>'; return; }
  if (!defs.some(d => d.id === _raccolta)) _raccolta = defs[0].id;
  const r = defs.find(d => d.id === _raccolta);
  const ora = Date.now();
  const tutti = (await getElementiTutti()).filter(e => e.raccoltaId === r.id);
  // il periodo filtra per data di creazione: ultimi N giorni, da sempre, oppure un intervallo scelto (Dal / Al)
  let da = 0, a = Infinity;
  if (_periodo === 'custom') { if (_da) da = Date.parse(_da + 'T00:00:00') || 0; if (_a) a = (Date.parse(_a + 'T23:59:59') || Infinity); }
  else if (_periodo !== 'tutto') da = ora - Number(_periodo) * GG;
  const ticket = tutti.filter(e => tCreato(e) >= da && tCreato(e) <= a);
  const fmtD = t => new Date(t).toLocaleDateString('it-IT');
  const primo = ticket.length ? Math.min(...ticket.map(tCreato)) : null, ultimo = ticket.length ? Math.max(...ticket.map(tCreato)) : null;
  const intervalloTxt = (_periodo === 'custom' ? `scelto: ${_da ? 'dal ' + fmtD(da) : 'dall’inizio'} ${_a ? 'al ' + fmtD(a) : 'a oggi'}` : _periodo === 'tutto' ? 'tutti i ticket' : `dal ${fmtD(da)} a oggi`)
    + (primo ? ` · ticket creati dal ${fmtD(primo)} al ${fmtD(ultimo)}` : '');
  const aperti = ticket.filter(e => !e.completato), chiusi = ticket.filter(e => e.completato);
  const durate = chiusi.filter(chiusuraNota).map(e => Math.max(0, giorni(tChiuso(e) - tCreato(e))));
  const chiusi30 = tutti.filter(e => chiusuraNota(e) && tChiuso(e) >= ora - 30 * GG).length;
  const creati30 = tutti.filter(e => tCreato(e) >= ora - 30 * GG).length;
  const campoScadenza = r.campi.find(c => c.scadenza);
  const oggi = new Date().toISOString().slice(0, 10);
  const scaduti = campoScadenza ? aperti.filter(e => e.campi?.[campoScadenza.id] && String(e.campi[campoScadenza.id]).slice(0, 10) < oggi).length : 0;
  const piuVecchio = aperti.length ? Math.max(...aperti.map(e => giorni(ora - tCreato(e)))) : null;

  // Andamento mensile (ultimi 12 mesi, sempre su tutti i ticket)
  const mesi = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (11 - i)); return { k: d.getFullYear() * 12 + d.getMonth(), nome: MESI[d.getMonth()], cr: 0, ch: 0 }; });
  for (const e of tutti) {
    const dc = new Date(tCreato(e)), kc = dc.getFullYear() * 12 + dc.getMonth(); const m1 = mesi.find(m => m.k === kc); if (m1) m1.cr++;
    if (chiusuraNota(e)) { const dh = new Date(tChiuso(e)), kh = dh.getFullYear() * 12 + dh.getMonth(); const m2 = mesi.find(m => m.k === kh); if (m2) m2.ch++; }
  }
  const maxMese = Math.max(1, ...mesi.map(m => Math.max(m.cr, m.ch)));

  // Età dei ticket aperti
  const fasce = [['0–7 gg', 0, 7], ['8–30 gg', 8, 30], ['31–90 gg', 31, 90], ['oltre 90 gg', 91, 1e9]]
    .map(([n, a, b]) => ({ n, v: aperti.filter(e => { const g = giorni(ora - tCreato(e)); return g >= a && g < b + 1; }).length }));

  // Distribuzione per campo a scelta singola
  const distribuzione = c => {
    const righe = c.opzioni.map(o => {
      const di = ticket.filter(e => e.campi?.[c.id] === o.id);
      const ap = di.filter(e => !e.completato).length, ch = di.length - ap;
      const dur = di.filter(chiusuraNota).map(e => Math.max(0, giorni(tChiuso(e) - tCreato(e))));
      return { n: o.label, ap, ch, tot: di.length, medio: media(dur) };
    }).filter(x => x.tot);
    const senza = ticket.filter(e => !c.opzioni.some(o => o.id === e.campi?.[c.id]));
    if (senza.length) righe.push({ n: '(vuoto)', ap: senza.filter(e => !e.completato).length, ch: senza.filter(e => e.completato).length, tot: senza.length, medio: null });
    righe.sort((a, b) => b.tot - a.tot);
    const mx = Math.max(1, ...righe.map(x => x.tot));
    return `<div class="st-box"><h3>${esc(c.nome)}</h3>${righe.slice(0, 12).map(x => `
      <div class="st-riga"><span class="st-etichetta" title="${esc(x.n)}">${esc(x.n)}</span>
        <span class="st-barretta"><i class="st-aperti" style="width:${x.ap / mx * 100}%"></i><i class="st-chiusi" style="width:${x.ch / mx * 100}%"></i></span>
        <span class="st-num">${x.ap} ap. · ${x.ch} ch.${x.medio != null ? ' · ⌀ ' + fmtGiorni(x.medio) : ''}</span></div>`).join('') || '<div class="st-nota">Nessun dato.</div>'}</div>`;
  };
  const campiSel = r.campi.filter(c => c.tipo === 'selezione' && c.opzioni.length);

  cont.innerHTML = `<div class="st-wrap">
    <div class="st-barra">
      <select class="form-input" id="st-raccolta">${defs.map(d => `<option value="${esc(d.id)}"${d.id === r.id ? ' selected' : ''}>${esc((d.icona || '') + ' ' + d.nome)}</option>`).join('')}</select>
      <label class="rac-kb-campo">Ticket creati
        <select class="form-input" id="st-periodo">${[['30', 'negli ultimi 30 giorni'], ['90', 'negli ultimi 90 giorni'], ['365', 'nell’ultimo anno'], ['tutto', 'da sempre'], ['custom', 'in un intervallo di date…']].map(([v, l]) => `<option value="${v}"${v === _periodo ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    ${_periodo === 'custom' ? `<div class="st-barra st-intervallo">
      <label class="rac-kb-campo">Dal <input type="date" class="form-input" id="st-da" value="${esc(_da)}"></label>
      <label class="rac-kb-campo">Al <input type="date" class="form-input" id="st-a" value="${esc(_a)}"></label>
      <button type="button" class="btn btn-ghost" id="st-ultimo-mese">Ultimo mese</button>
      <button type="button" class="btn btn-ghost" id="st-quest-anno">Quest’anno</button></div>` : ''}
    <div class="st-nota st-intervallo-txt">📅 Periodo ${intervalloTxt}</div>
    <div class="st-kpi">
      <div><b>${ticket.length}</b><span>ticket nel periodo</span></div>
      <div><b>${aperti.length}</b><span>aperti</span></div>
      <div><b>${chiusi.length}</b><span>chiusi</span></div>
      <div><b>${fmtGiorni(media(durate))}</b><span>tempo medio di chiusura</span></div>
      <div><b>${fmtGiorni(mediana(durate))}</b><span>mediana (tipico)</span></div>
      <div><b>${scaduti}</b><span>aperti scaduti</span></div>
      <div><b>${creati30} / ${chiusi30}</b><span>creati / chiusi ultimi 30 gg</span></div>
      <div><b>${fmtGiorni(piuVecchio)}</b><span>aperto da più tempo</span></div>
    </div>
    <div class="st-box"><h3>Andamento ultimi 12 mesi</h3>
      <div class="st-mesi">${mesi.map(m => `<div class="st-mese" title="${m.nome}: creati ${m.cr}, chiusi ${m.ch}"><div class="st-mese-barre"><i class="st-creati" style="height:${m.cr / maxMese * 100}%"></i><i class="st-chiusi" style="height:${m.ch / maxMese * 100}%"></i></div><small>${m.nome}</small></div>`).join('')}</div>
      <div class="st-legenda"><span><i class="st-creati"></i>creati</span><span><i class="st-chiusi"></i>chiusi</span></div></div>
    <div class="st-box"><h3>Età dei ticket aperti</h3>${fasce.map(f => `<div class="st-riga"><span class="st-etichetta">${f.n}</span><span class="st-barretta"><i class="st-aperti" style="width:${f.v / Math.max(1, aperti.length) * 100}%"></i></span><span class="st-num">${f.v}</span></div>`).join('')}</div>
    <div class="st-griglia">${campiSel.map(distribuzione).join('')}</div>
    <p class="st-nota">⌀ = tempo medio di chiusura. Barre: blu = aperti, verde = chiusi. I tempi usano la data di chiusura registrata da Groviglio; per i ticket importati si usa l’ultima voce del diario; quelli senza una data attendibile non entrano nelle medie. Dopo una nuova importazione da Anytype le date di creazione vengono ricalcolate.</p>
  </div>`;
  cont.querySelector('#st-raccolta').addEventListener('change', e => { _raccolta = e.target.value; renderStatistiche(); });
  cont.querySelector('#st-periodo').addEventListener('change', e => {
    _periodo = e.target.value;
    if (_periodo === 'custom' && !_da && !_a) { _a = new Date().toISOString().slice(0, 10); _da = new Date(Date.now() - 30 * GG).toISOString().slice(0, 10); }
    renderStatistiche();
  });
  cont.querySelector('#st-da')?.addEventListener('change', e => { _da = e.target.value; renderStatistiche(); });
  cont.querySelector('#st-a')?.addEventListener('change', e => { _a = e.target.value; renderStatistiche(); });
  cont.querySelector('#st-ultimo-mese')?.addEventListener('click', () => { _a = new Date().toISOString().slice(0, 10); _da = new Date(Date.now() - 30 * GG).toISOString().slice(0, 10); renderStatistiche(); });
  cont.querySelector('#st-quest-anno')?.addEventListener('click', () => { _da = new Date().getFullYear() + '-01-01'; _a = new Date().toISOString().slice(0, 10); renderStatistiche(); });
}
