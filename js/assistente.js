/**
 * assistente.js — Assistente AI "chiuso" su un elemento (nota, progetto, macroprogetto).
 *
 * L'AI vede SOLO il contesto che gli passiamo:
 *  - nota          → quella nota
 *  - progetto      → il progetto e tutto ciò che sta sotto
 *  - macroprogetto → il macroprogetto e tutto il suo albero
 * Usa il provider scelto nelle Impostazioni. Non cerca sul web.
 */
import { chiediAssistente } from './ai.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX_DESC = 1500, MAX_TOTALE = 14000;

const riga = (el, rientro = '') =>
  `${rientro}- [${el.tipo}] ${el.titolo}` +
  `${el.stato ? ` · stato: ${el.stato}` : ''}${el.priorita ? ` · priorità: ${el.priorita}` : ''}${el.scadenza ? ` · scadenza: ${el.scadenza}` : ''}` +
  `${(el.tags || []).length ? ` · tag: ${el.tags.join(', ')}` : ''}` +
  `${el.descrizione ? `\n${rientro}  ${String(el.descrizione).slice(0, MAX_DESC).replace(/\n/g, '\n' + rientro + '  ')}` : ''}`;

/** Costruisce il testo di contesto per l'elemento scelto (e i suoi discendenti). */
export function contestoElemento(el, tutti) {
  const figli = id => tutti.filter(e => e.parentId === id);
  const nome = id => tutti.find(e => e.id === id)?.titolo;
  let testo = `ELEMENTO: ${riga(el)}`;
  const coll = (el.collegamenti || []).map(nome).filter(Boolean);
  if (coll.length) testo += `\nCollegato a: ${coll.join(', ')}`;
  if (el.tipo === 'progetto' || el.tipo === 'macroprogetto') {
    const righe = [];
    const visita = (id, lv, visti) => {
      for (const f of figli(id)) {
        if (visti.has(f.id)) continue; visti.add(f.id);
        righe.push(riga(f, '  '.repeat(lv))); visita(f.id, lv + 1, visti);
      }
    };
    visita(el.id, 1, new Set([el.id]));
    if (righe.length) {
      let sotto = righe.join('\n');
      if (sotto.length > MAX_TOTALE) sotto = sotto.slice(0, MAX_TOTALE) + '\n… (contenuto tagliato per lunghezza)';
      testo += `\n\nCONTENUTO SOTTO "${el.titolo}" (progetti, task, note, idee):\n${sotto}`;
    } else testo += '\n\n(Nessun elemento sotto questo ' + el.tipo + ')';
  }
  return testo;
}

const AZIONI = {
  nota:          [['📋 Riassumi', 'Riassumi questa nota in modo chiaro e breve.'], ['💡 Idee', 'Dammi idee concrete per sviluppare questa nota.'], ['✏️ Migliora', 'Riscrivi il testo della nota in modo più chiaro e ordinato.']],
  idea:          [['📋 Riassumi', 'Riassumi questa idea.'], ['💡 Sviluppa', 'Come potrei sviluppare questa idea? Dammi passi concreti.']],
  progetto:      [['📋 Stato del progetto', 'Fai il punto sul progetto: cosa è fatto, cosa manca, cosa è in ritardo.'], ['➡️ Prossimi passi', 'Quali sono i prossimi passi più importanti per questo progetto?'], ['⚠️ Rischi', 'Quali rischi o punti deboli vedi in questo progetto?']],
  macroprogetto: [['📋 Visione d’insieme', 'Dammi una visione d’insieme del macroprogetto e dei suoi progetti.'], ['🎯 Priorità', 'Cosa dovrei fare per primo nel macroprogetto e perché?'], ['⚠️ Rischi', 'Quali rischi o punti deboli vedi in questo macroprogetto?']],
  task:          [['➡️ Come procedo', 'Come posso portare avanti questa attività? Elenca i passi.']],
};

export function htmlAssistente(el) {
  const ambito = el.tipo === 'macroprogetto' ? 'tutto il macroprogetto' : el.tipo === 'progetto' ? 'tutto il progetto' : 'questo elemento';
  const az = AZIONI[el.tipo] || AZIONI.nota;
  return `<details class="rac-ai" id="ai-el">
    <summary>🤖 Assistente AI su ${esc(ambito)}</summary>
    <div class="rac-ai-azioni">${az.map(([l, q]) => `<button type="button" class="btn btn-ghost" data-ai="${esc(q)}">${l}</button>`).join('')}</div>
    <div class="rac-ai-chat" id="ai-el-chat"></div>
    <div class="rac-ai-input">
      <textarea class="form-input" id="ai-el-q" rows="2" placeholder="Chiedi qualcosa… (Invio per inviare). L'AI vede solo ${esc(ambito)}."></textarea>
      <button type="button" class="btn btn-primary" id="ai-el-invia">Invia</button>
    </div>
  </details>`;
}

/**
 * Collega la chat al pannello. getContesto() è chiamata a ogni domanda (dati sempre aggiornati);
 * onAggiungi(testo) salva una risposta nella descrizione dell'elemento.
 */
export function collegaAssistente(root, getContesto, onAggiungi) {
  const box = root.querySelector('#ai-el-chat'), q = root.querySelector('#ai-el-q');
  if (!box || !q) return;
  const cronologia = [];
  const chiedi = async domanda => {
    domanda = (domanda || '').trim(); if (!domanda) return;
    cronologia.push({ role: 'user', content: domanda });
    box.insertAdjacentHTML('beforeend', `<div class="rac-ai-msg utente">${esc(domanda)}</div>`);
    const att = document.createElement('div'); att.className = 'rac-ai-msg'; att.textContent = '⏳ sto pensando…'; box.appendChild(att);
    try {
      const ris = await chiediAssistente(await getContesto(), cronologia.slice(-10));
      cronologia.push({ role: 'assistant', content: ris });
      att.innerHTML = (window.marked ? window.marked.parse(ris) : esc(ris)) +
        '<div class="rac-ai-msg-az"><button type="button" class="btn btn-ghost" data-copia>📄 Copia</button><button type="button" class="btn btn-ghost" data-aggiungi>＋ Aggiungi alla descrizione</button></div>';
      att.querySelector('[data-copia]').onclick = () => navigator.clipboard?.writeText(ris);
      att.querySelector('[data-aggiungi]').onclick = async e => { await onAggiungi(ris); e.target.textContent = '✓ Aggiunto'; e.target.disabled = true; };
    } catch (e) {
      cronologia.pop();
      att.textContent = '⚠️ ' + (e?.message || 'Errore dell’AI') + ' — controlla provider e chiave in Impostazioni.';
    }
    att.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  root.querySelectorAll('[data-ai]').forEach(b => b.addEventListener('click', () => chiedi(b.dataset.ai)));
  const invia = () => { const t = q.value; q.value = ''; chiedi(t); };
  root.querySelector('#ai-el-invia').addEventListener('click', invia);
  q.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); invia(); } });
}
