/* ============================================================
   Groviglio – ai.js
   Chat AI multi-provider: Claude, Gemini, ChatGPT
   ============================================================ */

import { getImpostazione, salvaMessaggioChat, getStoricoChatSessione, cancellaChat } from './db.js';
import { mostraToast } from './ui.js';
import { mdSicuro } from './procedure.js';
import { codiceBreve } from './apri.js';
import { log } from './logger.js';
import { PROVIDERS, ELENCO_PROVIDER, providerValido, getChiave, chiamaProvider, testaProvider } from './providers.js';

/* ─── Stato ───────────────────────────────────────────────── */
let _provider    = 'claude';
let _sessione    = 'default';
let _contesto    = [];
let _isLoading   = false;
let _usaAppunti  = true;   // usa le note come contesto
let _usaInternet = false;  // usa conoscenza generale esterna

const AVATAR_AI = `<img src="/groviglio/icons/icon-72.png"
  style="width:100%;height:100%;border-radius:50%;object-fit:cover" alt="Groviglio AI">`;
const AVATAR_USER = '👤';

const PROVIDER_LABEL = Object.fromEntries(ELENCO_PROVIDER.map(p => [p.id, p.label]));

/* ─── Init vista chat ─────────────────────────────────────── */
export async function initChat() {
  _provider = providerValido(await getImpostazione('providerAI', 'claude'));
  await caricaStorico();
  setupChatUI();
  aggiornaProviderBadge();
}

function setupChatUI() {
  const input   = document.getElementById('chat-input');
  const sendBtn = document.getElementById('chat-send');

  if (!input || !sendBtn) return;

  // Invio con Enter (Shift+Enter = a capo)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      inviaMessaggio();
    }
  });

  // Auto-resize textarea
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  });

  sendBtn.addEventListener('click', inviaMessaggio);

  // Quick actions
  document.querySelectorAll('.quick-action-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      input.value = btn.dataset.prompt || btn.textContent;
      input.focus();
    });
  });

  // Toggle contesto
  const toggleCtx = document.getElementById('chat-toggle-context');
  if (toggleCtx) {
    toggleCtx.addEventListener('click', togglePanelContesto);
  }

  // Cancella chat
  const clearBtn = document.getElementById('chat-clear');
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (confirm('Cancellare la cronologia di questa chat?')) {
        await cancellaChat(_sessione);
        document.getElementById('chat-messages').innerHTML = '';
        mostraToast('Chat cancellata', 'info');
      }
    });
  }
}

/* ─── Invio messaggio ─────────────────────────────────────── */
async function inviaMessaggio() {
  if (_isLoading) return;

  const input = document.getElementById('chat-input');
  const testo = input.value.trim();
  if (!testo) return;

  input.value = '';
  input.style.height = 'auto';

  // Aggiunge bolla utente
  aggiungiBolla({ role: 'user', content: testo });
  await salvaMessaggioChat({ role: 'user', content: testo, provider: _provider, sessione: _sessione });

  // Mostra typing
  const typingId = mostraTyping();
  _isLoading = true;
  document.getElementById('chat-send').disabled = true;

  try {
    const risposta = await chiamaAI(testo);
    rimuoviTyping(typingId);
    aggiungiBolla({ role: 'assistant', content: risposta });
    await salvaMessaggioChat({ role: 'assistant', content: risposta, provider: _provider, sessione: _sessione });
  } catch (err) {
    rimuoviTyping(typingId);
    const msgErr = err.message || 'Errore sconosciuto';
    log(`Errore AI [${_provider}]: ${msgErr}`, 'errore');
    aggiungiBolla({
      role: 'assistant',
      content: `❌ **Errore:** ${msgErr}\n\nVerifica la chiave API nelle impostazioni.`,
    });
    mostraToast('Errore AI: ' + msgErr, 'error');
  } finally {
    _isLoading = false;
    document.getElementById('chat-send').disabled = false;
  }
}

/* ─── Chiamata AI (router provider) ──────────────────────── */
/* Budget di contesto per provider (0.046). Groq gratis ammette 8000 token al minuto IN TOTALE (domanda + contesto + risposta richiesta):
   con tutto il contesto (ticket, calendario, procedure) si sforava. Gli altri provider non hanno questo limite stretto. */
const BUDGET = {
  groq: { contestoChar: 9000, storicoN: 4, msgChar: 800, maxToken: 1200 },
};
const BUDGET_DEFAULT = { contestoChar: Infinity, storicoN: 10, msgChar: Infinity, maxToken: 4096 };

/** Taglia a una riga intera e segnala il taglio */
function tronca(txt, max) {
  if (!txt || txt.length <= max) return txt;
  const t = txt.slice(0, Math.max(0, max)); const i = t.lastIndexOf('\n');
  return (i > max * 0.5 ? t.slice(0, i) : t) + '\n(…elenco abbreviato per il limite del provider)';
}

async function chiamaAI(testo, scala = 1, extra = '', elementi = null) {
  const bud = { ...(BUDGET[_provider] || BUDGET_DEFAULT) };
  if (scala < 1) { bud.contestoChar = Math.floor((Number.isFinite(bud.contestoChar) ? bud.contestoChar : 24000) * scala); bud.storicoN = Math.max(1, Math.floor(bud.storicoN * scala)); bud.msgChar = Math.floor((Number.isFinite(bud.msgChar) ? bud.msgChar : 2000) * scala); bud.maxToken = Math.max(500, Math.floor(bud.maxToken * scala)); }
  // Sezioni in ordine di priorità: procedure scelte dall'utente, appunti/progetti, calendario, ticket
  const sezioni = [];
  const base = buildContesto(elementi);
  let proc = '', cal = '', tk = '';
  if (_usaAppunti) {                                   // il calendario (compleanni, eventi, scadenze) fa parte dei dati dell'utente
    try { proc = await (await import('./procedure.js')).testoProcedureAI(testo); } catch (e) { log('AI: procedure non disponibili: ' + e.message, 'errore'); }
    try { cal = await (await import('./calendario.js')).testoCalendario(); } catch (_) { /* senza calendario si risponde lo stesso */ }
    try { tk = await testoTicketAI(); } catch (e) { log('AI: elenco ticket non disponibile: ' + e.message, 'errore'); }
  }
  let resto = bud.contestoChar; let tagliato = false;
  for (const t of [extra, proc, base, cal, tk]) {
    if (!t) continue;
    const x = Number.isFinite(resto) ? tronca(t, resto) : t;
    if (x.length < t.length) tagliato = true;
    sezioni.push(x); if (Number.isFinite(resto)) resto = Math.max(0, resto - x.length - 2);
  }
  if (tagliato) log(`AI [${_provider}]: contesto ridotto a ${bud.contestoChar} caratteri per il limite del provider`, 'sistema');
  const storico = await getStoricoChatSessione(_sessione);
  const messaggiRecenti = storico.slice(-bud.storicoN).map(m => ({
    role: m.role,
    content: Number.isFinite(bud.msgChar) && m.content.length > bud.msgChar ? m.content.slice(0, bud.msgChar) + '…' : m.content,
  }));

  try {
    return await chiamaProvider(_provider, {
      system:   buildSystemPrompt(sezioni.join('\n\n')),
      messaggi: [...messaggiRecenti, { role: 'user', content: testo }],
      maxToken: bud.maxToken,
    });
  } catch (e) {
    // Richiesta troppo grande per il provider (limite di token/minuto o di contesto): riprovo una volta con la metà
    if (scala === 1 && /request too large|tokens per minute|\bTPM\b|too many tokens|context.{0,20}(length|window)|maximum context/i.test(e.message || '')) {
      log(`AI [${_provider}]: richiesta troppo grande, riprovo con un contesto dimezzato`, 'sistema');
      return chiamaAI(testo, 0.5, extra, elementi);
    }
    throw e;
  }
}

/** Tic (bolla flottante): stessa chat e stesso storico della chat a schermo intero; "extra" = l'elemento che l'utente ha aperto */
export async function chiediTic(testo, extra = '', intestazione = null) {
  _provider = providerValido(await getImpostazione('providerAI', 'claude'));
  await salvaMessaggioChat({ role: 'user', content: testo, provider: _provider, sessione: _sessione });
  // Tic usa sempre gli appunti aggiornati: quelli creati dopo l'avvio non erano nel contesto della chat
  let freschi = null;
  if (_usaAppunti) { try { freschi = await (await import('./db.js')).getElementi(); } catch (_) { /* uso quelli della chat */ } }
  const sez = intestazione ? `${intestazione}${extra ? '\n' + extra : ''}` : (extra ? `L'UTENTE STA GUARDANDO QUESTO ELEMENTO (rispondi su di lui salvo diversa richiesta):\n${extra}` : '');
  const r = await chiamaAI(testo, 1, sez, freschi);
  await salvaMessaggioChat({ role: 'assistant', content: r, provider: _provider, sessione: _sessione });
  return r;
}

/* ─── System prompt contestuale ──────────────────────────── */
/**
 * Ticket per l'AI (0.039): tutti gli aperti + i completati negli ultimi N giorni (impostazione “aiTicketGiorni”:
 * -1 = nessun ticket, 0 = solo aperti, N = aperti + completati da meno di N giorni). Una riga compatta per ticket,
 * al massimo 200 (i più recenti), così la risposta resta veloce e il costo contenuto.
 */
const MAX_TICKET_AI = 200;
export async function testoTicketAI() {
  const giorni = Number(await getImpostazione('aiTicketGiorni', 30));
  if (!Number.isFinite(giorni) || giorni < 0) return '';
  const { getElementiTutti } = await import('./db.js');
  const { tChiuso } = await import('./statistiche.js');
  const raccolte = (await getImpostazione('raccolte', [])) || [];
  const limite = Date.now() - giorni * 86400000;
  const quando = e => tChiuso(e) || Date.parse(e.updatedAt || '') || 0;
  const tutti = (await getElementiTutti()).filter(e => e.raccoltaId);
  const scelti = tutti.filter(e => !e.completato || (giorni > 0 && quando(e) >= limite))
    .sort((a, b) => (a.completato - b.completato) || (Date.parse(b.updatedAt || '') - Date.parse(a.updatedAt || '')));
  if (!scelti.length) return '';
  const aperti = scelti.filter(e => !e.completato).length;
  const mostrati = scelti.slice(0, MAX_TICKET_AI);
  const dt = v => v ? String(v).slice(0, 10) : '';
  const righe = mostrati.map(e => {
    const r = raccolte.find(x => x.id === e.raccoltaId);
    const campi = (r?.campi || []).filter(c => !c.nascosto).map(c => {
      let v = e.campi?.[c.id]; if (v == null || v === '' || v === false || (Array.isArray(v) && !v.length)) return null;
      const lab = x => (c.opzioni || []).find(o => o.id === x)?.label ?? x;
      v = Array.isArray(v) ? v.map(lab).join('/') : (v === true ? 'sì' : lab(v));
      return `${c.nome}=${String(v).slice(0, 50)}`;
    }).filter(Boolean).slice(0, 8);
    const nota = (e.diario || []).slice(-1)[0];
    return `- ${e.titolo} [#${codiceBreve(e.id)}] · ${e.completato ? `completato ${dt(new Date(quando(e)).toISOString())}` : 'APERTO'}${r ? ` · ${r.nome}` : ''}` +
      (e.scadenza ? ` · scadenza ${dt(e.scadenza)}` : '') + (campi.length ? ` · ${campi.join('; ')}` : '') +
      (nota?.testo ? ` · ultima nota: ${String(nota.testo).replace(/\s+/g, ' ').slice(0, 100)}` : '');
  });
  const intest = `## TICKET (${aperti} aperti` + (giorni > 0 ? ` + completati negli ultimi ${giorni} giorni` : '') + `${scelti.length > mostrati.length ? `; mostrati i ${mostrati.length} più recenti su ${scelti.length}` : ''}):`;
  return intest + '\n' + righe.join('\n');
}

/** Per i task (non per i ticket) aggiungo stato, assegnatario, scadenza, attività e commenti: senza questi l'AI vedeva solo titolo e descrizione */
export function dettagliTask(el) {
  if (el.tipo !== 'task' || el.raccoltaId) return '';
  const STATO = { da_fare: 'Da fare', in_corso: 'In corso', fatto: 'Fatto' };
  const stato = STATO[el.stato] || (el.completato ? 'Fatto' : 'Da fare');
  const righe = [`Stato: ${stato}`];
  if (el.assegnato) righe.push(`Assegnato a: ${el.assegnato}`);
  if (el.priorita) righe.push(`Priorità: ${el.priorita}`);
  if (el.scadenza) righe.push(`Scadenza: ${String(el.scadenza).slice(0, 10)}`);
  if (el.spazio) righe.push('Condiviso con lo spazio');
  const cl = el.checklist || [];
  if (cl.length) righe.push(`Attività (${cl.filter(x => x.fatto).length}/${cl.length} fatte):\n` + cl.map(x => `- [${x.fatto ? 'x' : ' '}] ${x.testo}`).join('\n'));
  const com = (el.commenti || []).slice(-10);
  if (com.length) righe.push('Ultimi commenti:\n' + com.map(c => `- ${c.autore || '?'} (${String(c.creato || '').slice(0, 10)}): ${c.testo}`).join('\n'));
  return '\n' + righe.join('\n');
}

function buildContesto(elementi = null) {
  const lista = elementi || _contesto;
  if (!_usaAppunti || !lista.length) return '';

  const desc = lista
    .map(el =>
      `### ${el.tipo.toUpperCase()}: ${el.titolo} [#${codiceBreve(el.id)}]\n${el.descrizione || '(nessuna descrizione)'}` +
      (el.tag?.length ? `\nTag: ${el.tag.join(', ')}` : '') +
      dettagliTask(el)
    )
    .join('\n\n---\n\n');

  return `\n\n## I TUOI APPUNTI (usa questi come fonte principale):\n${desc}`;
}

function buildSystemPrompt(contesto) {
  const basePrompt = `Sei Tic, l'assistente integrato in Groviglio, l'app personale dell'utente per gestire appunti, idee, progetti e task.

Puoi aiutare l'utente a:
- Rispondere a domande sui suoi appunti
- Riassumere note e idee  
- Suggerire collegamenti tra elementi correlati
- Creare nuove note
- Generare idee e sviluppare concetti
- Analizzare progetti e task

Rispondi sempre in italiano. Usa il markdown per formattare le risposte.

COLLEGAMENTI: ogni ticket, task, nota, progetto e procedura nei dati ha un codice tra parentesi, ad esempio [#a1b2c3]. Quando citi uno di questi elementi, scrivi un link markdown con il suo titolo e il suo codice: [Titolo](groviglio://a1b2c3). L'app lo mostra come un bottone che apre l'elemento. Usa solo codici che vedi nei dati, senza inventarne, e non scrivere altri indirizzi per aprire elementi dell'app.`;

  if (_usaAppunti && contesto) {
    const modoKnowledge = _usaInternet
      ? 'Usa gli appunti come fonte principale, puoi integrare con la tua conoscenza generale se utile.'
      : 'Basati PRINCIPALMENTE sugli appunti forniti. Usa la tua conoscenza generale solo per spiegare o contestualizzare concetti presenti negli appunti.';
    return basePrompt + `\n\n${modoKnowledge}` + contesto;
  }

  if (!_usaInternet) {
    return basePrompt + `\n\nATTENZIONE: L'utente non ha selezionato appunti come contesto. Attiva 📖 Appunti per basarmi sui tuoi dati.`;
  }

  return basePrompt + '\n\nRispondi usando la tua conoscenza generale.';
}

/* ─── UI helpers ──────────────────────────────────────────── */

function aggiungiBolla(msg) {
  const container = document.getElementById('chat-messages');
  if (!container) return;

  const wrap = document.createElement('div');
  wrap.className = `chat-bubble-wrap ${msg.role === 'user' ? 'user' : ''}`;

  const avatar = document.createElement('div');
  avatar.className = 'chat-avatar';
  if (msg.role === 'user') { avatar.textContent = AVATAR_USER; } else { avatar.innerHTML = AVATAR_AI; }

  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';

  // Markdown rendering per le risposte AI
  if (msg.role === 'assistant' && window.marked) {
    bubble.innerHTML = mdSicuro(msg.content || '');
    import('./apri.js').then(m => m.preparaBottoni(bubble));
  } else {
    bubble.textContent = msg.content || '';
  }

  wrap.appendChild(avatar);
  wrap.appendChild(bubble);
  container.appendChild(wrap);

  // Scroll in fondo
  container.scrollTop = container.scrollHeight;
}

function mostraTyping() {
  const container = document.getElementById('chat-messages');
  if (!container) return null;

  const id = 'typing-' + Date.now();
  const wrap = document.createElement('div');
  wrap.className = 'chat-bubble-wrap';
  wrap.id = id;

  const avatar = document.createElement('div');
  avatar.className = 'chat-avatar';
  avatar.innerHTML = AVATAR_AI;

  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';
  bubble.innerHTML = `
    <div class="typing-indicator">
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
    </div>`;

  wrap.appendChild(avatar);
  wrap.appendChild(bubble);
  container.appendChild(wrap);
  container.scrollTop = container.scrollHeight;

  return id;
}

function rimuoviTyping(id) {
  if (!id) return;
  document.getElementById(id)?.remove();
}

async function caricaStorico() {
  const container = document.getElementById('chat-messages');
  if (!container) return;

  container.innerHTML = '';
  const storico = await getStoricoChatSessione(_sessione);

  // Mostra ultimi 30 messaggi
  const recenti = storico.slice(-30);
  for (const msg of recenti) {
    aggiungiBolla(msg);
  }

  if (recenti.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="height:100%;justify-content:center">
        <div class="empty-state-icon">💬</div>
        <div class="empty-state-title">Chat AI</div>
        <div class="empty-state-sub">Chiedi qualcosa sui tuoi appunti, fai creare note, collega idee.</div>
      </div>`;
  }
}

function aggiornaProviderBadge() {
  const badge = document.getElementById('provider-badge');
  if (!badge) return;

  const dot   = badge.querySelector('.provider-dot');
  const label = badge.querySelector('.provider-label');

  if (dot) {
    dot.className = `provider-dot provider-${_provider}`;
  }
  if (label) {
    label.textContent = PROVIDER_LABEL[_provider] || _provider;
  }
}

function togglePanelContesto() {
  const panel = document.querySelector('.chat-context-panel');
  if (panel) panel.classList.toggle('hidden');
}

/* ─── Contesto note ───────────────────────────────────────── */
export function setContenutoContesto(elementi) {
  _contesto = elementi || [];
  aggiornaListaContesto();
}

function aggiornaListaContesto() {
  const lista = document.getElementById('context-list');
  if (!lista) return;

  lista.innerHTML = _contesto.map(el => `
    <div class="context-item selected" data-id="${el.id}">
      <span>${tipoIcon(el.tipo)}</span>
      <span class="context-item-title">${el.titolo}</span>
    </div>
  `).join('');
}

export async function populaListaContesto(elementi) {
  const lista = document.getElementById('context-list');
  if (!lista) return;

  lista.innerHTML = elementi.map(el => {
    const sel = _contesto.some(c => c.id === el.id);
    return `
      <div class="context-item ${sel ? 'selected' : ''}" data-id="${el.id}">
        <span>${tipoIcon(el.tipo)}</span>
        <span class="context-item-title">${el.titolo}</span>
      </div>`;
  }).join('');

  lista.querySelectorAll('.context-item').forEach(item => {
    item.addEventListener('click', () => {
      const id = item.dataset.id;
      const el = elementi.find(e => e.id === id);
      if (!el) return;

      if (item.classList.toggle('selected')) {
        _contesto = [..._contesto.filter(c => c.id !== id), el];
      } else {
        _contesto = _contesto.filter(c => c.id !== id);
      }
    });
  });
}

/* ─── Cambio provider (da impostazioni) ──────────────────── */
export function setProvider(provider) {
  _provider = provider;
  aggiornaProviderBadge();
}

/* ─── Util ────────────────────────────────────────────────── */
function tipoIcon(tipo) {
  const icons = { nota: '📝', idea: '💡', progetto: '📁', task: '✅' };
  return icons[tipo] || '📄';
}

/* ═══════════════════════════════════════════════════════════
   TEST CONNESSIONE API
═══════════════════════════════════════════════════════════ */

/**
 * Testa la connessione per tutti i provider configurati
 * @returns {Promise<{claude, gemini, chatgpt}>}
 */
export async function testaConnessioni(ids = null) {
  const lista = ids || ELENCO_PROVIDER.map(p => p.id);
  const risultati = {};
  await Promise.all(lista.map(async id => { risultati[id] = await testaProvider(id); }));
  return risultati;
}

/* ═══════════════════════════════════════════════════════════
   FORMATTAZIONE MARKDOWN AI
   Usata dal pulsante ✨ AI nell'editor degli elementi
═══════════════════════════════════════════════════════════ */

/**
 * Prende testo libero e lo formatta/crea in Markdown
 * @param {string} testo        - Testo da formattare
 * @param {string} istruzioni   - Istruzioni aggiuntive opzionali
 * @param {string} provider     - id provider (claude, gemini, chatgpt, groq, locale)
 * @returns {Promise<string>}   - Testo in Markdown
 */
export async function formattaInMarkdown(testo, istruzioni = '', provider = null) {
  const prov = provider || _provider;

  const systemPrompt = `Sei un assistente che converte testo in Markdown ben formattato.
Regole FONDAMENTALI:
- Rispondi SOLO con il testo Markdown, senza spiegazioni né commenti
- Non aggiungere blocchi di codice con \`\`\`markdown
- Usa titoli (##, ###), elenchi (-, 1.), grassetto (**), corsivo (_), checklist (- [ ]) dove appropriato
- Mantieni il significato originale del testo
- Se il testo è già in Markdown, miglioralo e correggilo
- Rispondi in italiano`;

  const userPrompt = istruzioni
    ? `Formatta questo testo in Markdown.\nIstruzioni aggiuntive: ${istruzioni}\n\nTesto:\n${testo}`
    : `Formatta questo testo in Markdown:\n\n${testo}`;

  return chiamaProvider(prov, {
    system:      systemPrompt,
    messaggi:    [{ role: 'user', content: userPrompt }],
    maxToken:    2000,
    temperatura: 0.4,
    timeoutMs:   30000,
  });
}

/**
 * Ritorna il provider attivo e se ha una chiave configurata
 */
export async function getProviderStatus() {
  const provider = providerValido(await getImpostazione('providerAI', 'claude'));
  const p = PROVIDERS[provider];
  return {
    provider,
    hasKey: p.serveChiave ? !!(await getChiave(provider)) : true,
    label:  p.label,
    avatar: p.avatar,
  };
}

/* ─── Toggle Appunti / Internet ───────────────────────────── */

export function setUsaAppunti(val) {
  _usaAppunti = val;
  log(`Contesto appunti: ${val ? 'attivo' : 'disattivo'}`, 'ai');
}

export function setUsaInternet(val) {
  _usaInternet = val;
  log(`Conoscenza generale: ${val ? 'attiva' : 'disattiva'}`, 'ai');
}

export function getToggleState() {
  return { usaAppunti: _usaAppunti, usaInternet: _usaInternet };
}

/** Imposta il contesto automaticamente con tutti gli elementi */
export function setContenutoContenutoAuto(elementi) {
  if (_usaAppunti) {
    _contesto = elementi || [];
  }
}


/**
 * Assistente per un singolo elemento (es. un ticket): usa il provider scelto
 * nelle Impostazioni, con un contesto limitato a quell'elemento.
 */
export async function chiediAssistente(contesto, messaggi) {
  const system = `Sei l'assistente di Groviglio e stai aiutando l'utente su UN SOLO ticket/elemento, descritto qui sotto.
Rispondi in italiano, in modo concreto e breve. Usa il markdown. Non inventare dati che non sono nel ticket: se manca un'informazione, dillo.
Non hai accesso a internet: usi solo il ticket e la tua conoscenza generale.

${contesto}`;
  const prov = providerValido(await getImpostazione('providerAI', 'claude'));
  return chiamaProvider(prov, { system, messaggi, maxToken: 1500, temperatura: 0.5, timeoutMs: 60000 });
}
