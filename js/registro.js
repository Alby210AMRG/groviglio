/* ============================================================
   Groviglio – registro.js
   Vista "Registro": eventi dell'app (con filtri e ricerca), ultime modifiche e diagnostica.
   Serve a capire cosa è successo e a segnalare un problema: il rapporto diagnostico si copia o si scarica.
   Nessuna chiave API o password compare nel registro o nel rapporto.
   ============================================================ */
import { getAttivita, spazioAttivo } from './sync.js';
import { iconaAttivita, verboAttivita, dettaglioAttivita, chiBreve, quando } from './cronologia.js';
import { getLog, getUltimeModifiche, cancellaLog, TIPO_META, getRegistroGiorni } from './logger.js';
import { getElementiTutti, getImpostazione } from './db.js';
import { VERSION_LOCALE } from './updater.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let _tab = 'eventi', _filtro = '', _q = '';

const FILTRI = [['', 'Tutti'], ['errore', '❌ Errori'], ['sync', '☁️ Sincronizzazione'], ['ai', '🤖 AI'], ['import', '📥 Import'], ['backup', '💾 Backup'], ['sistema', '⚙️ Sistema'], ['mod', '✏️ Modifiche']];
const MOD = new Set(['crea', 'modifica', 'elimina']);
const dataOra = iso => new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

function filtrate() {
  const q = _q.trim().toLowerCase();
  return getLog().filter(v => (!_filtro || (_filtro === 'mod' ? MOD.has(v.tipo) : v.tipo === _filtro)) &&
    (!q || (v.msg + ' ' + (v.extra || '')).toLowerCase().includes(q)));
}
const testoLog = voci => voci.map(v => `[${dataOra(v.ts)}] [${v.tipo.toUpperCase()}] ${v.msg}${v.n > 1 ? ` (×${v.n})` : ''}${v.extra ? ' | ' + v.extra.replace(/\n/g, ' ⏎ ') : ''}`).join('\n');

/* ─── Diagnostica ─────────────────────────────────────────── */
async function raccogliDiagnostica() {
  const sy = (await import('./sync.js')).statoSync();
  const tutti = await getElementiTutti();
  let spazio = '—', persistente = '—', cache = '—', sw = 'non attivo';
  try { const e = await navigator.storage.estimate(); spazio = `${(e.usage / 1048576).toFixed(1)} MB usati su ${(e.quota / 1073741824).toFixed(1)} GB`; } catch (_) { /* non supportato */ }
  try { persistente = (await navigator.storage.persisted()) ? 'sì' : 'no (il browser può liberare spazio se scarseggia)'; } catch (_) { /* non supportato */ }
  try { cache = (await caches.keys()).join(', ') || 'vuota'; } catch (_) { /* non supportato */ }
  try { const r = await navigator.serviceWorker.getRegistration(); sw = r?.active ? (navigator.serviceWorker.controller ? 'attivo e in uso' : 'attivo (si userà al prossimo avvio)') : 'non attivo'; } catch (_) { /* non supportato */ }
  const ultimoErrore = getLog().find(v => v.tipo === 'errore');
  const provider = await getImpostazione('providerAI', '—');
  return [
    ['App', [['Versione installata', VERSION_LOCALE], ['Cache offline', cache], ['Service Worker', sw], ['Installata come app', matchMedia('(display-mode: standalone)').matches ? 'sì' : 'no (browser)'], ['Rete', navigator.onLine ? 'online' : 'offline']]],
    ['Dati su questo dispositivo', [
      ['Ticket', tutti.filter(e => e.raccoltaId).length], ['Appunti, idee, progetti', tutti.filter(e => !e.raccoltaId && e.tipo !== 'evento').length], ['Eventi e compleanni', tutti.filter(e => e.tipo === 'evento').length],
      ['Spazio del browser', spazio], ['Archiviazione protetta', persistente]]],
    ['Sincronizzazione Firebase', [
      ['Configurata', sy.configurato ? 'sì' : 'no'], ['Collegato', sy.collegato ? 'sì (' + sy.email + ')' : 'no'],
      ['Ultima sincronizzazione', sy.ultimaSync ? dataOra(sy.ultimaSync) : 'mai'], ['Modifiche in attesa di invio', sy.inAttesa ? `${sy.inAttesa}: ${(await (await import('./sync.js')).elencoInAttesa()).slice(0, 8).join('; ')}` : 0], ['Voci troppo grandi (solo locali)', sy.grandi], ['Ultimo errore di sync', sy.errore || 'nessuno']]],
    ['Altro', [['Provider AI scelto', provider], ['Ultimo errore nel registro', ultimoErrore ? `${dataOra(ultimoErrore.ts)} — ${ultimoErrore.msg}` : 'nessuno'],
      ['Browser', navigator.userAgent], ['Schermo', `${innerWidth}×${innerHeight} (pixel ratio ${devicePixelRatio})`], ['Lingua', navigator.language]]],
  ];
}
const testoDiagnostica = (sez, voci) => `RAPPORTO DIAGNOSTICO GROVIGLIO — ${new Date().toLocaleString('it-IT')}\n\n` +
  sez.map(([t, righe]) => `## ${t}\n${righe.map(([k, v]) => `${k}: ${v}`).join('\n')}`).join('\n\n') + `\n\n## Ultimi eventi (max 80)\n${testoLog(voci.slice(0, 80))}\n`;

/* ─── Disegno ─────────────────────────────────────────────── */
export async function renderRegistro() {
  const box = document.getElementById('registro-container'); if (!box) return;
  const tab = (id, lbl) => `<button type="button" class="rac-tab${_tab === id ? ' attivo' : ''}" data-tab="${id}">${lbl}</button>`;
  box.innerHTML = `<div class="reg-wrap">
    <div class="reg-testa"><div class="rac-tabs">${tab('eventi', '📋 Eventi')}${tab('modifiche', '🕐 Ultime modifiche')}${spazioAttivo() ? tab('attivita', '👥 Attività condivisa') : ''}${tab('diagnostica', '🩺 Diagnostica')}</div></div>
    <div id="reg-corpo"></div></div>`;
  box.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { _tab = b.dataset.tab; renderRegistro(); }));
  const corpo = box.querySelector('#reg-corpo');
  if (_tab === 'eventi') eventi(corpo); else if (_tab === 'modifiche') modifiche(corpo); else if (_tab === 'attivita' && spazioAttivo()) attivita(corpo); else await diagnostica(corpo);
}

function eventi(corpo) {
  const voci = filtrate(), tot = getLog().length, errori = getLog().filter(v => v.tipo === 'errore').length;
  corpo.innerHTML = `
    <div class="reg-barra">
      <input type="search" class="form-input reg-cerca" id="reg-q" placeholder="Cerca negli eventi…" value="${esc(_q)}">
      <button class="btn btn-secondary" id="reg-copia">📋 Copia</button>
      <button class="btn btn-secondary" id="reg-scarica">⬇️ Scarica .txt</button>
      <button class="btn btn-ghost" id="reg-aggiorna">🔄</button>
      <button class="btn btn-ghost" id="reg-cancella">🗑️ Svuota</button>
    </div>
    <div class="dash-chips">${FILTRI.map(([v, l]) => `<button class="dash-chip${_filtro === v ? ' attivo' : ''}" data-f="${v}" type="button">${l}${v === 'errore' && errori ? ` (${errori})` : ''}</button>`).join('')}</div>
    <div class="reg-info">${voci.length} di ${tot} eventi (si conservano per ${getRegistroGiorni() ? getRegistroGiorni() + ' giorni' : 'sempre, fino a 1500 eventi'}: si cambia in Impostazioni). Gli errori dell'app compaiono qui da soli.</div>
    <div class="reg-lista">${voci.length ? voci.map(v => {
      const m = TIPO_META[v.tipo] || { i: '•', c: 'var(--text-muted)' };
      return `<div class="reg-riga reg-${v.tipo}"><span class="reg-ico">${m.i}</span>
        <span class="reg-tipo" style="color:${m.c}">${esc(v.tipo)}</span>
        <div class="reg-msg">${esc(v.msg)}${v.n > 1 ? ` <span class="reg-n">×${v.n}</span>` : ''}${v.extra ? `<pre class="reg-extra">${esc(v.extra)}</pre>` : ''}</div>
        <span class="reg-ora">${dataOra(v.ts)}</span></div>`;
    }).join('') : '<div class="dash-vuoto">Nessun evento con questo filtro.</div>'}</div>`;
  corpo.querySelector('#reg-q').addEventListener('input', e => { _q = e.target.value; const p = e.target.selectionStart; eventi(corpo); const n = corpo.querySelector('#reg-q'); n.focus(); n.setSelectionRange(p, p); });
  corpo.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { _filtro = b.dataset.f; eventi(corpo); }));
  corpo.querySelector('#reg-copia').onclick = () => copia(testoLog(filtrate()), '📋 Eventi copiati');
  corpo.querySelector('#reg-scarica').onclick = () => scarica(`Groviglio-registro-${new Date().toISOString().slice(0, 10)}.txt`, testoLog(filtrate()));
  corpo.querySelector('#reg-aggiorna').onclick = () => renderRegistro();
  corpo.querySelector('#reg-cancella').onclick = async () => { if (confirm('Svuotare il registro degli eventi?')) { await cancellaLog(); renderRegistro(); } };
}

/* Attività condivisa: chi ha fatto cosa sugli elementi dello spazio condiviso */
let _chi = '', _tipoAtt = '';
function attivita(corpo) {
  const tutte = getAttivita(), persone = [...new Set(tutte.map(r => r.chi).filter(Boolean))];
  const l = tutte.filter(r => (!_chi || r.chi === _chi) && (!_tipoAtt || r.tipo === _tipoAtt)).slice(0, 200);
  const tipi = [['', 'Tutto'], ['modifica', '✏️ Modifiche'], ['crea', '➕ Creazioni'], ['apre', '👁️ Aperture'], ['elimina', '🗑️ Eliminazioni'], ['condivide', '🤝 Condivisioni']];
  corpo.innerHTML = `<div class="reg-info">Cosa succede nello spazio “${esc(spazioAttivo().nome)}”: chi ha creato, modificato, aperto o eliminato elementi condivisi (ultime ${tutte.length}, si conservano 500). Un clic apre l'elemento.</div>
    <div class="reg-barra"><select class="form-select" id="att-chi"><option value="">Tutte le persone</option>${persone.map(p => `<option value="${esc(p)}" ${p === _chi ? 'selected' : ''}>${esc(chiBreve(p))}</option>`).join('')}</select></div>
    <div class="dash-chips">${tipi.map(([v, t]) => `<button class="dash-chip${_tipoAtt === v ? ' attivo' : ''}" data-t="${v}" type="button">${t}</button>`).join('')}</div>
    <div class="reg-lista">${l.length ? l.map(r => `<div class="reg-riga reg-click" data-el="${esc(r.el)}"><span class="reg-ico">${iconaAttivita(r.tipo)}</span>
      <span class="reg-tipo">${esc(chiBreve(r.chi))}</span><div class="reg-msg">${esc(verboAttivita(r.tipo))} <strong>${esc(r.titolo || '(senza titolo)')}</strong>${r.voci?.length ? `<div class="reg-n" style="display:block;margin-top:2px">${esc(dettaglioAttivita(r))}</div>` : ''}</div><span class="reg-ora">${esc(quando(r.q))}</span></div>`).join('') : '<div class="dash-vuoto">Ancora nessuna attività.</div>'}</div>`;
  corpo.querySelector('#att-chi').onchange = e => { _chi = e.target.value; attivita(corpo); };
  corpo.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { _tipoAtt = b.dataset.t; attivita(corpo); });
  corpo.querySelectorAll('[data-el]').forEach(r => r.onclick = async () => { if (r.dataset.el) (await import('./collegamenti.js')).apriQualsiasi(r.dataset.el); });
  if (!corpo._ascolto) { corpo._ascolto = true; document.addEventListener('attivita-cambiata', () => { if (_tab === 'attivita' && document.getElementById('reg-corpo') === corpo) attivita(corpo); }); }
}

function modifiche(corpo) {
  const mod = getUltimeModifiche();
  const AZ = { crea: ['NUOVO', 'var(--type-progetto)'], modifica: ['MODIFICATO', 'var(--type-nota)'], elimina: ['ELIMINATO', 'var(--danger)'] };
  corpo.innerHTML = `<div class="reg-info">Le ultime ${mod.length} voci create, modificate o eliminate (appunti, idee, progetti). Un clic apre la voce.</div>
    <div class="reg-lista">${mod.length ? mod.map(v => { const a = AZ[v.azione] || [v.azione, 'var(--text-muted)']; return `<div class="reg-riga reg-click" data-el="${esc(v.elementoId)}" data-az="${v.azione}">
      <span class="reg-ico">${({ nota: '📝', idea: '💡', progetto: '📁', macroprogetto: '🏛️', task: '✅' })[v.tipo] || '📄'}</span>
      <span class="reg-tipo" style="color:${a[1]}">${a[0]}</span><div class="reg-msg">${esc(v.titolo)} <span class="reg-n">${esc(v.tipo)}</span></div><span class="reg-ora">${dataOra(v.ts)}</span></div>`; }).join('')
      : '<div class="dash-vuoto">Nessuna modifica ancora.</div>'}</div>`;
  corpo.querySelectorAll('[data-el]').forEach(r => r.addEventListener('click', async () => { if (r.dataset.az !== 'elimina') (await import('./ui.js')).apriDettaglio(r.dataset.el); }));
}

async function diagnostica(corpo) {
  const sez = await raccogliDiagnostica();
  corpo.innerHTML = `<div class="reg-barra"><div class="reg-info" style="margin:0;flex:1">Stato dell'app e dei dati. Se qualcosa non funziona, copia il rapporto e mandalo: contiene anche gli ultimi eventi e <b>nessuna chiave o password</b>.</div>
    <button class="btn btn-primary" id="reg-rapporto">📋 Copia rapporto</button><button class="btn btn-secondary" id="reg-rapporto-dl">⬇️ Scarica</button></div>
    <div class="reg-diag">${sez.map(([t, righe]) => `<div class="reg-diag-box"><div class="reg-diag-titolo">${esc(t)}</div>
      ${righe.map(([k, v]) => `<div class="reg-diag-riga"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>`).join('')}</div>`;
  const rapporto = () => testoDiagnostica(sez, getLog());
  corpo.querySelector('#reg-rapporto').onclick = () => copia(rapporto(), '📋 Rapporto copiato');
  corpo.querySelector('#reg-rapporto-dl').onclick = () => scarica(`Groviglio-diagnostica-${new Date().toISOString().slice(0, 10)}.txt`, rapporto());
}

async function copia(testo, msg) {
  const { mostraToast } = await import('./ui.js');
  try { await navigator.clipboard.writeText(testo); } catch {
    const ta = document.createElement('textarea'); ta.value = testo; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  mostraToast(msg, 'success');
}
function scarica(nome, testo) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([testo], { type: 'text/plain;charset=utf-8' })); a.download = nome;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
