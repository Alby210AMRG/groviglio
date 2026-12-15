/* ============================================================
   Groviglio – providers.js
   Registro unico dei provider AI: Claude, Gemini, ChatGPT, Groq,
   Locale (Ollama / LM Studio). Un solo punto per chiamate, elenco
   modelli e test di connessione.
   ============================================================ */

import { getImpostazione, setImpostazione } from './db.js';

/* ─── Registro ────────────────────────────────────────────── */
// chiaveSetting: dove sta la chiave API (mai esportata nel JSON)
// modelloSetting: dove sta il modello scelto
export const PROVIDERS = {
  claude: {
    id: 'claude', label: 'Claude', avatar: '🟠',
    chiaveSetting: 'apiKeyAnthropic', modelloSetting: 'modelloClaude',
    modelloDefault: 'claude-sonnet-5-5',
    link: 'https://console.anthropic.com', linkLabel: 'console.anthropic.com',
    placeholder: 'sk-ant-…', serveChiave: true,
  },
  gemini: {
    id: 'gemini', label: 'Gemini', avatar: '🔵',
    chiaveSetting: 'apiKeyGemini', modelloSetting: 'geminiModel',   // nome storico mantenuto
    modelloDefault: 'gemini-3.6-flash',
    link: 'https://aistudio.google.com', linkLabel: 'aistudio.google.com',
    placeholder: 'AIza…', serveChiave: true,
  },
  chatgpt: {
    id: 'chatgpt', label: 'ChatGPT', avatar: '🟢',
    chiaveSetting: 'apiKeyOpenAI', modelloSetting: 'modelloOpenAI',
    modelloDefault: 'gpt-6-luna',
    link: 'https://platform.openai.com', linkLabel: 'platform.openai.com',
    placeholder: 'sk-…', serveChiave: true,
  },
  groq: {
    id: 'groq', label: 'Groq (gratis)', avatar: '⚡',
    chiaveSetting: 'apiKeyGroq', modelloSetting: 'modelloGroq',
    modelloDefault: 'openai/gpt-oss-120b',     // 0.045: llama-3.3-70b-versatile non è più disponibile sul piano gratuito
    link: 'https://console.groq.com/keys', linkLabel: 'console.groq.com',
    placeholder: 'gsk_…', serveChiave: true,
  },
  locale: {
    id: 'locale', label: 'Locale (Ollama)', avatar: '💻',
    chiaveSetting: null, modelloSetting: 'localeModello',
    modelloDefault: '',
    urlSetting: 'localeUrl', urlDefault: 'http://localhost:11434',
    serveChiave: false,
  },
};

export const ELENCO_PROVIDER = Object.values(PROVIDERS);

/** Compatibilità: i vecchi salvataggi usavano solo claude/gemini/chatgpt */
export function providerValido(id) { return PROVIDERS[id] ? id : 'claude'; }

/* ─── Impostazioni del provider ───────────────────────────── */
export async function getChiave(id) {
  const p = PROVIDERS[id];
  return p?.chiaveSetting ? (await getImpostazione(p.chiaveSetting, '')) : '';
}

export async function getModello(id) {
  const p = PROVIDERS[id];
  if (!p) return '';
  return (await getImpostazione(p.modelloSetting, '')) || p.modelloDefault;
}

export async function setModello(id, modello) {
  const p = PROVIDERS[id];
  if (p) await setImpostazione(p.modelloSetting, modello);
}

export async function getUrlLocale() {
  const u = await getImpostazione(PROVIDERS.locale.urlSetting, '');
  return (u || PROVIDERS.locale.urlDefault).trim().replace(/\/+$/, '');
}

/** Elenco modelli salvato l'ultima volta (serve anche offline per riempire il menu) */
export async function getModelliSalvati(id) {
  const raw = await getImpostazione(`modelliCache_${id}`, '');
  try { return raw ? JSON.parse(raw) : []; } catch { return []; }
}

/* ─── Utilità di rete ─────────────────────────────────────── */
async function leggiErrore(r) {
  const e = await r.json().catch(() => ({}));
  return e.error?.message || e.error || e.message || `Errore HTTP ${r.status}`;
}

function messaggioRete(e, id) {
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return 'Nessuna risposta (timeout)';
  if (id === 'locale') {
    return 'Ollama non raggiungibile. Controlla che sia acceso e che OLLAMA_ORIGINS consenta questo sito (vedi Aiuto).';
  }
  if (id === 'groq') {
    return `Connessione a Groq non riuscita (${e.message}). Se persiste, Groq potrebbe bloccare le chiamate dal browser.`;
  }
  return e.message || 'Errore di rete';
}

const HEADER_CLAUDE = key => ({
  'Content-Type': 'application/json',
  'x-api-key': key,
  'anthropic-version': '2023-06-01',
  'anthropic-dangerous-direct-browser-access': 'true',
});

/** Base URL e header per i provider compatibili OpenAI (ChatGPT, Groq, Locale) */
async function configOpenAICompat(id) {
  if (id === 'chatgpt') {
    const k = await getChiave(id);
    return { base: 'https://api.openai.com/v1', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${k}` }, chiave: k };
  }
  if (id === 'groq') {
    const k = await getChiave(id);
    return { base: 'https://api.groq.com/openai/v1', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${k}` }, chiave: k };
  }
  // Locale: Ollama e LM Studio espongono entrambi /v1 compatibile OpenAI
  return { base: `${await getUrlLocale()}/v1`, headers: { 'Content-Type': 'application/json' }, chiave: 'n/a' };
}

/* ─── Chiamata unificata ──────────────────────────────────── */
/**
 * @param {string} id provider
 * @param {{system:string, messaggi:{role:string,content:string}[], maxToken?:number, temperatura?:number, timeoutMs?:number}} opz
 * @returns {Promise<string>}
 */
export async function chiamaProvider(id, opz, _ritentato = false) {
  const p = PROVIDERS[id];
  if (!p) throw new Error('Provider AI non configurato');
  try { return await chiamaProviderBase(id, opz); }
  catch (e) {
    // Modello ritirato o senza accesso: passo una volta al modello consigliato e riprovo (e lo ricordo)
    const attuale = await getModello(id);
    if (!_ritentato && p.modelloDefault && attuale !== p.modelloDefault && /does not exist|do not have access|model_not_found|decommission|not found|no longer (available|supported)/i.test(e.message || '')) {
      await setModello(id, p.modelloDefault);
      try { (await import('./logger.js')).log(`AI ${p.label}: il modello ${attuale} non è disponibile, passo a ${p.modelloDefault}`, 'sistema'); } catch (_) { /* il log non è essenziale */ }
      return chiamaProvider(id, opz, true);
    }
    throw e;
  }
}

async function chiamaProviderBase(id, opz) {
  const p = PROVIDERS[id];
  const { system, messaggi, maxToken = 4096, temperatura = 0.7, timeoutMs = 60000 } = opz;
  const modello = await getModello(id);
  if (!modello) {
    throw new Error(`Nessun modello scelto per ${p.label}. Vai in Impostazioni → Intelligenza Artificiale e premi "Aggiorna modelli".`);
  }
  const signal = AbortSignal.timeout(timeoutMs);

  try {
    if (id === 'claude') {
      const key = await getChiave(id);
      if (!key) throw new Error('Chiave API Claude non configurata');
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: HEADER_CLAUDE(key), signal,
        body: JSON.stringify({ model: modello, max_tokens: maxToken, system, messages: messaggi }),
      });
      if (!r.ok) throw new Error(await leggiErrore(r));
      const d = await r.json();
      return (d.content || []).map(b => b.text || '').join('').trim() || '(nessuna risposta)';
    }

    if (id === 'gemini') {
      const key = await getChiave(id);
      if (!key) throw new Error('Chiave API Gemini non configurata');
      const contents = messaggi.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modello}:generateContent?key=${key}`,
        {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents,
            generationConfig: { maxOutputTokens: Math.max(maxToken, 8192), temperature: temperatura },
          }),
        }
      );
      if (!r.ok) throw new Error(await leggiErrore(r));
      const d = await r.json();
      const parti = d.candidates?.[0]?.content?.parts || [];
      return parti.map(x => x.text || '').join('').trim() || '(nessuna risposta)';
    }

    // chatgpt, groq, locale: formato OpenAI
    const cfg = await configOpenAICompat(id);
    if (p.serveChiave && !cfg.chiave) throw new Error(`Chiave API ${p.label} non configurata`);
    const r = await fetch(`${cfg.base}/chat/completions`, {
      method: 'POST', headers: cfg.headers, signal,
      body: JSON.stringify({
        model: modello,
        // I modelli OpenAI recenti accettano solo max_completion_tokens
        ...(id === 'chatgpt' ? { max_completion_tokens: maxToken } : { max_tokens: maxToken, temperature: temperatura }),
        messages: [{ role: 'system', content: system }, ...messaggi],
      }),
    });
    if (!r.ok) throw new Error(await leggiErrore(r));
    const d = await r.json();
    return d.choices?.[0]?.message?.content?.trim() || '(nessuna risposta)';
  } catch (e) {
    if (e instanceof TypeError || e.name === 'TimeoutError' || e.name === 'AbortError') {
      throw new Error(messaggioRete(e, id));
    }
    throw e;
  }
}

/* ─── Elenco modelli ──────────────────────────────────────── */
/**
 * Chiede al provider i modelli disponibili con la chiave dell'utente,
 * li salva (per l'uso offline) e li restituisce [{id, label}].
 */
export async function aggiornaModelli(id) {
  const p = PROVIDERS[id];
  if (!p) throw new Error('Provider sconosciuto');
  let elenco = [];

  try {
    if (id === 'claude') {
      const key = await getChiave(id);
      if (!key) throw new Error('Inserisci prima la chiave API Claude');
      const r = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: HEADER_CLAUDE(key), signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(await leggiErrore(r));
      const d = await r.json();
      elenco = (d.data || []).map(m => ({ id: m.id, label: m.display_name ? `${m.display_name} (${m.id})` : m.id }));
    } else if (id === 'gemini') {
      const key = await getChiave(id);
      if (!key) throw new Error('Inserisci prima la chiave API Gemini');
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${key}`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(await leggiErrore(r));
      const d = await r.json();
      elenco = (d.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map(m => ({ id: m.name.replace(/^models\//, ''), label: m.displayName ? `${m.displayName} (${m.name.replace(/^models\//, '')})` : m.name.replace(/^models\//, '') }))
        .filter(m => /gemini|gemma/i.test(m.id));
    } else {
      const cfg = await configOpenAICompat(id);
      if (p.serveChiave && !cfg.chiave) throw new Error(`Inserisci prima la chiave API ${p.label}`);
      const r = await fetch(`${cfg.base}/models`, { headers: cfg.headers, signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(await leggiErrore(r));
      const d = await r.json();
      let ids = (d.data || []).map(m => m.id);
      if (id === 'chatgpt') ids = ids.filter(x => /^(gpt|o\d|chatgpt)/i.test(x) && !/(embedding|tts|whisper|dall|image|audio|realtime|transcribe|moderation|search)/i.test(x));
      if (id === 'groq') ids = ids.filter(x => !/(whisper|guard|tts|playai|distil-whisper)/i.test(x));
      elenco = ids.map(x => ({ id: x, label: x }));
    }
  } catch (e) {
    if (e instanceof TypeError || e.name === 'TimeoutError' || e.name === 'AbortError') throw new Error(messaggioRete(e, id));
    throw e;
  }

  elenco.sort((a, b) => a.id.localeCompare(b.id));
  if (!elenco.length) throw new Error('Il provider non ha restituito modelli utilizzabili');
  await setImpostazione(`modelliCache_${id}`, JSON.stringify(elenco));

  // Se il modello scelto non esiste più, passo al primo disponibile e lo segnalo
  const scelto = await getModello(id);
  let cambiato = null;
  if (scelto && !elenco.some(m => m.id === scelto)) {
    const consigliato = elenco.find(m => m.id === p.modelloDefault) || elenco[0];
    await setModello(id, consigliato.id);
    cambiato = consigliato.id;
  } else if (!scelto) {
    // Nessun modello ancora scelto (caso AI locale): propongo il primo disponibile
    await setModello(id, elenco[0].id);
  }
  return { elenco, cambiato };
}

/* ─── Test connessione ────────────────────────────────────── */
export async function testaProvider(id) {
  const p = PROVIDERS[id];
  if (p.serveChiave && !(await getChiave(id))) return { ok: false, msg: 'Chiave API non configurata' };
  try {
    const modello = await getModello(id);
    if (!modello) return { ok: false, msg: 'Nessun modello scelto: premi "Aggiorna modelli"' };
    await chiamaProvider(id, {
      system: 'Rispondi con una sola parola.',
      messaggi: [{ role: 'user', content: 'ping' }],
      maxToken: 16, timeoutMs: 15000,
    });
    return { ok: true, msg: `Connessione OK (${modello})` };
  } catch (e) {
    return { ok: false, msg: e.message };
  }
}
