/* ============================================================
   Groviglio – apri.js (0.048)
   Bottoni che aprono un elemento o una procedura citati dall'assistente (Tic e chat).
   L'AI riceve per ogni elemento un codice breve "[#abc123]" (i primi 6 caratteri dell'id) e lo cita con un link
   "groviglio://abc123". mdSicuro() trasforma questi link in bottoni (classe .gv-btn, attributo data-gv);
   qui sotto un unico ascoltatore apre la maschera giusta: ticket, task, evento, nota/idea/progetto o procedura.
   ============================================================ */
import { getElementiTutti, getImpostazione } from './db.js';

/** Codice breve di un id (usato nel contesto dato all'AI e nei link) */
export const codiceBreve = id => String(id || '').replace(/-/g, '').slice(0, 6).toLowerCase();

/** Cerca per codice: prima gli elementi (il più recente se il codice è ambiguo), poi le procedure */
export async function trovaPerCodice(codice) {
  const c = String(codice || '').toLowerCase().replace(/[^0-9a-f]/g, '');
  if (c.length < 4) return null;
  const el = (await getElementiTutti()).filter(e => codiceBreve(e.id).startsWith(c))
    .sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0))[0];
  if (el) return { genere: 'elemento', el };
  const pr = (await getImpostazione('procedure', [])) || [];
  const p = (Array.isArray(pr) ? pr : []).find(x => codiceBreve(x.id).startsWith(c));
  return p ? { genere: 'procedura', p } : null;
}

/** Apre il risultato nella sua maschera (stessa logica della ricerca in alto) */
export async function apriRisultato(r) {
  if (!r) return false;
  if (r.genere === 'procedura') {
    window.UI?.navigaA?.('procedure');
    const m = await import('./procedure.js'); await m.apriProcedura(r.p.id); return true;
  }
  const e = r.el;
  if (e.raccoltaId) { const m = await import('./raccolte.js'); await m.apriTicket(e.id); }
  else if (e.tipo === 'task') { const m = await import('./task.js'); await m.apriTask(e.id); }
  else if (e.tipo === 'evento') { const m = await import('./calendario.js'); await m.apriVoce(e.id, 'evento'); }
  else window.UI?.apriDettaglio?.(e.id);
  return true;
}

export async function apriPerCodice(codice) {
  const r = await trovaPerCodice(codice);
  if (!r) { import('./ui.js').then(u => u.mostraToast?.('Elemento non trovato (forse è stato eliminato)', 'error')).catch(() => {}); return false; }
  return apriRisultato(r);
}

/** Etichetta con icona per tipo, per i bottoni (risolta dopo il rendering) */
const ICONE = { nota: '📝', idea: '💡', progetto: '📁', macroprogetto: '🗂️', task: '✅', evento: '📅' };
export function iconaDi(r) {
  if (!r) return '🔗';
  if (r.genere === 'procedura') return '📘';
  return r.el.raccoltaId ? '🎫' : (ICONE[r.el.tipo] || '🔗');
}

async function arricchisci(btn) {
  if (btn.dataset.gvOk) return; btn.dataset.gvOk = '1';
  const r = await trovaPerCodice(btn.dataset.gv);
  if (!r) { btn.classList.add('gv-morto'); btn.title = 'Elemento non trovato'; return; }
  btn.dataset.gvIco = iconaDi(r);
  if (btn.dataset.gvVuoto) btn.textContent = r.genere === 'procedura' ? r.p.titolo : (r.el.titolo || 'Senza titolo');
}
/** Dopo aver mostrato una risposta: metto l'icona giusta su ogni bottone */
export function preparaBottoni(radice) { radice?.querySelectorAll?.('.gv-btn').forEach(arricchisci); }

document.addEventListener('click', ev => {
  const b = ev.target.closest?.('.gv-btn'); if (!b) return;
  ev.preventDefault(); ev.stopPropagation();
  apriPerCodice(b.dataset.gv);
}, true);
