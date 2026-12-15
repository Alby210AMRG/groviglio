/* ============================================================
   Groviglio – tic.js (0.047)
   "Tic": l'assistente AI come bolla (con il logo di Groviglio, quello stagionale) che resta sopra qualsiasi pagina.
   • trascinabile: la posizione si ricorda su questo dispositivo; doppio clic = torna al posto di partenza
   • tocco/clic = mini chat (stessa chat, stessi provider e stesso storico della chat a schermo intero)
   • se hai aperto un ticket o un task, Tic risponde su quello (ricevi un'etichetta "sto guardando…")
   • si può nascondere da Impostazioni › Aspetto
   ============================================================ */
import { getStoricoChatSessione, cancellaChat, getImpostazione } from './db.js';
import { mdSicuro } from './procedure.js';

const CH_POS = 'groviglio-tic-pos', CH_OFF = 'groviglio-tic-off';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const leggi = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const scrivi = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (_) { /* facoltativo */ } };

let _fab = null, _panel = null, _aperto = false, _occupato = false, _usaCtx = true;

/** Quale logo mostra Tic: lo stesso del menu (stagionale) */
function srcLogo() { return document.querySelector('.sidebar-logo img')?.getAttribute('src') || '/groviglio/icons/icon-192.png'; }
export function aggiornaLogoTic() { document.querySelectorAll('.tic-img').forEach(i => { i.src = srcLogo(); }); }

/** Contesto dell'elemento aperto (ticket/task): la maschera deve essere ancora sullo schermo */
function contestoAttivo() {
  const c = window.__ticCtx;
  if (!c || !document.getElementById(c.overlayId)) return null;
  return c;
}

/* ─── Posizione ───────────────────────────────────────────── */
const mobile = () => window.matchMedia('(max-width: 768px)').matches;
function posDefault() { return { r: 18, b: mobile() ? 86 : 18 }; }
function posSalvata() { try { const p = JSON.parse(leggi(CH_POS) || 'null'); return p && Number.isFinite(p.r) && Number.isFinite(p.b) ? p : null; } catch (_) { return null; } }
function applicaPos(p) {
  const w = 56, h = 56, m = 6;
  const r = Math.min(Math.max(m, p.r), Math.max(m, window.innerWidth - w - m));
  const b = Math.min(Math.max(m, p.b), Math.max(m, window.innerHeight - h - m));
  _fab.style.right = r + 'px'; _fab.style.bottom = b + 'px';
  if (_aperto) posizionaPannello();
}
function posizionaPannello() {
  if (!_panel || !_fab) return;
  const f = _fab.getBoundingClientRect();
  if (mobile()) { _panel.style.cssText = ''; _panel.classList.add('tic-mobile'); return; }
  _panel.classList.remove('tic-mobile');
  const W = Math.min(400, window.innerWidth - 16), H = Math.min(580, window.innerHeight - 24);
  let left = f.right - W; if (left < 8) left = 8; if (left + W > window.innerWidth - 8) left = window.innerWidth - W - 8;
  let top = f.top - H - 10; if (top < 8) top = Math.min(f.bottom + 10, window.innerHeight - H - 8);
  _panel.style.width = W + 'px'; _panel.style.height = H + 'px'; _panel.style.left = left + 'px'; _panel.style.top = Math.max(8, top) + 'px';
}

/* ─── Costruzione ─────────────────────────────────────────── */
export function initTic() {
  if (_fab) return;
  _fab = document.createElement('button');
  _fab.type = 'button'; _fab.id = 'tic-fab'; _fab.className = 'tic-fab'; _fab.setAttribute('aria-label', 'Apri Tic, l\'assistente');
  _fab.title = 'Tic · trascina per spostarlo, doppio clic per riportarlo al suo posto';
  _fab.innerHTML = `<img class="tic-img" src="${esc(srcLogo())}" alt="" draggable="false"><span class="tic-pallino" hidden></span>`;
  document.body.appendChild(_fab);
  applicaPos(posSalvata() || posDefault());
  if (leggi(CH_OFF) === '1') _fab.hidden = true;

  // Trascinamento (mouse, dito, penna) con soglia: sotto i 6 px è un clic
  let drag = null;
  _fab.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    drag = { x: e.clientX, y: e.clientY, r: parseFloat(_fab.style.right) || 18, b: parseFloat(_fab.style.bottom) || 18, mosso: false };
    _fab.setPointerCapture(e.pointerId);
  });
  _fab.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.mosso && Math.hypot(dx, dy) < 6) return;
    drag.mosso = true; _fab.classList.add('tic-trascina');
    applicaPos({ r: drag.r - dx, b: drag.b - dy });
  });
  const fine = e => {
    if (!drag) return; const d = drag; drag = null; _fab.classList.remove('tic-trascina');
    try { _fab.releasePointerCapture(e.pointerId); } catch (_) { /* già rilasciato */ }
    if (d.mosso) { scrivi(CH_POS, JSON.stringify({ r: parseFloat(_fab.style.right), b: parseFloat(_fab.style.bottom) })); _fab._appenaTrascinato = true; setTimeout(() => { _fab._appenaTrascinato = false; }, 50); }
  };
  _fab.addEventListener('pointerup', fine); _fab.addEventListener('pointercancel', fine);
  _fab.addEventListener('click', () => { if (!_fab._appenaTrascinato) alterna(); });
  _fab.addEventListener('dblclick', () => { scrivi(CH_POS, null); applicaPos(posDefault()); });
  _fab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alterna(); } });
  window.addEventListener('resize', () => applicaPos(posSalvata() || posDefault()));

  // Su telefono il pulsante "AI" della barra in basso apre Tic invece della pagina Chat
  document.addEventListener('click', e => {
    const b = e.target.closest?.('[data-bnav="chat"]'); if (!b) return;
    e.stopPropagation(); e.preventDefault(); apri();
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && _aperto && !document.querySelector('.rac-overlay')) chiudi(); });
  aggiornaLogoTic();
}

export function mostraTic(si) { scrivi(CH_OFF, si ? null : '1'); if (_fab) _fab.hidden = !si; if (!si) chiudi(); }
export const ticVisibile = () => leggi(CH_OFF) !== '1';

function costruisciPannello() {
  _panel = document.createElement('section'); _panel.id = 'tic-panel'; _panel.className = 'tic-panel'; _panel.setAttribute('role', 'dialog'); _panel.setAttribute('aria-label', 'Tic, l\'assistente');
  _panel.innerHTML = `<header class="tic-testa"><img class="tic-img tic-av" src="${esc(srcLogo())}" alt=""><div class="tic-nome"><strong>Tic</strong><small id="tic-prov"></small></div>
      <button type="button" class="tic-btn" data-a="pieno" title="Apri la chat a schermo intero" aria-label="Schermo intero">⤢</button>
      <button type="button" class="tic-btn" data-a="pulisci" title="Cancella la cronologia" aria-label="Cancella cronologia">🗑️</button>
      <button type="button" class="tic-btn" data-a="chiudi" title="Chiudi" aria-label="Chiudi">✕</button></header>
    <div class="tic-msgs" id="tic-msgs" aria-live="polite"></div>
    <div class="tic-ctx" id="tic-ctx" hidden><label><input type="checkbox" id="tic-usa" checked> <span id="tic-ctx-t"></span></label></div>
    <div class="tic-rapide" id="tic-rapide"></div>
    <div class="tic-in"><textarea id="tic-input" rows="1" placeholder="Chiedi a Tic…" aria-label="Messaggio per Tic"></textarea><button type="button" class="tic-invia" id="tic-invia" aria-label="Invia">➤</button></div>`;
  document.body.appendChild(_panel);
  _panel.addEventListener('click', async e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'chiudi') chiudi();
    if (a === 'pieno') { chiudi(); (await import('./ui.js')).navigaA('chat'); }
    if (a === 'pulisci' && confirm('Cancellare la cronologia della chat con Tic?')) { await cancellaChat('default'); await disegnaStorico(); }
  });
  const inp = _panel.querySelector('#tic-input');
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); invia(); } });
  inp.addEventListener('input', () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 110) + 'px'; });
  _panel.querySelector('#tic-invia').addEventListener('click', invia);
  _panel.querySelector('#tic-usa').addEventListener('change', e => { _usaCtx = e.target.checked; });
  _panel.querySelector('#tic-rapide').addEventListener('click', e => { const q = e.target.closest('[data-q]')?.dataset.q; if (q) { inp.value = q; invia(); } });
}

function bolla(ruolo, testo) {
  const box = _panel.querySelector('#tic-msgs');
  const d = document.createElement('div'); d.className = 'tic-m tic-' + (ruolo === 'user' ? 'utente' : 'ai');
  if (ruolo === 'user') d.textContent = testo;
  else {
    d.innerHTML = mdSicuro(testo);       // le risposte dell'AI possono citare testo dei ticket: niente script né gestori di eventi
    import('./apri.js').then(m => m.preparaBottoni(d));   // i link a elementi/procedure diventano bottoni con l'icona giusta
    const c = document.createElement('button'); c.type = 'button'; c.className = 'tic-copia'; c.textContent = '📄 Copia';
    c.onclick = () => { navigator.clipboard?.writeText(testo); c.textContent = '✓ Copiato'; setTimeout(() => { c.textContent = '📄 Copia'; }, 1500); };
    d.appendChild(c);
  }
  box.appendChild(d); box.scrollTop = box.scrollHeight; return d;
}

async function disegnaStorico() {
  const box = _panel.querySelector('#tic-msgs'); box.innerHTML = '';
  const st = (await getStoricoChatSessione('default')).slice(-20);
  if (!st.length) bolla('assistant', 'Ciao, sono **Tic**! 🦊 Chiedimi di appunti, progetti, ticket, calendario o procedure. Se hai un ticket o un task aperto, rispondo su quello.');
  for (const m of st) bolla(m.role, m.content);
}

function aggiornaContesto() {
  const c = contestoAttivo(); const riga = _panel.querySelector('#tic-ctx');
  riga.hidden = !c; if (c) { _panel.querySelector('#tic-ctx-t').textContent = `📎 Sto guardando: ${c.etichetta}`; _panel.querySelector('#tic-usa').checked = _usaCtx; }
  const q = c ? [['📋 Riassumi', 'Riassumi questo elemento.'], ['➡️ Come procedo', 'Come posso procedere? Elenca i passi.'], ['✉️ Bozza risposta', 'Scrivi una bozza di risposta al cliente su questo caso.']]
              : [['📋 Cosa scade oggi', 'Cosa scade oggi o è in ritardo?'], ['💡 Idee', 'Suggeriscimi idee basate sui miei appunti.'], ['🎂 Compleanni', 'Chi compie gli anni nei prossimi 30 giorni?']];
  _panel.querySelector('#tic-rapide').innerHTML = q.map(([l, t]) => `<button type="button" class="tic-chip" data-q="${esc(t)}">${l}</button>`).join('');
}

async function invia() {
  if (_occupato) return; const inp = _panel.querySelector('#tic-input'); const t = inp.value.trim(); if (!t) return;
  inp.value = ''; inp.style.height = 'auto'; bolla('user', t);
  const att = bolla('assistant', '⏳ Tic sta pensando…'); att.querySelector('.tic-copia')?.remove();
  _occupato = true; _panel.querySelector('#tic-invia').disabled = true;
  try {
    const c = contestoAttivo(); const extra = c && _usaCtx ? await c.fn() : '';
    const { chiediTic } = await import('./ai.js');
    const r = await chiediTic(t, extra);
    att.remove(); bolla('assistant', r);
  } catch (e) {
    att.remove(); bolla('assistant', `❌ **Errore:** ${e.message || 'errore sconosciuto'}`);
    (await import('./logger.js')).log(`Errore Tic: ${e.message}`, 'errore');
  } finally { _occupato = false; _panel.querySelector('#tic-invia').disabled = false; inp.focus(); }
}

async function aggiornaProvider() {
  try { const { PROVIDERS, providerValido } = await import('./providers.js'); const id = providerValido(await getImpostazione('providerAI', 'claude')); _panel.querySelector('#tic-prov').textContent = PROVIDERS[id]?.label || id; } catch (_) { /* facoltativo */ }
}

export async function apri() {
  if (_fab?.hidden) _fab.hidden = false;
  if (!_panel) costruisciPannello();
  _aperto = true; _panel.classList.add('tic-aperto'); posizionaPannello(); _fab.classList.add('tic-attivo');
  aggiornaLogoTic(); aggiornaContesto(); await aggiornaProvider(); await disegnaStorico();
  _panel.querySelector('#tic-input').focus();
}
export function chiudi() { _aperto = false; _panel?.classList.remove('tic-aperto'); _fab?.classList.remove('tic-attivo'); }
function alterna() { _aperto ? chiudi() : apri(); }
