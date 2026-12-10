/* ============================================================
   Groviglio – cronologia.js
   Cronologia delle modifiche di un elemento condiviso (chi, quando, cosa) e testi leggibili
   per il registro attività dello spazio condiviso.
   ============================================================ */
import { getElemento } from './db.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ETICHETTE = { titolo: 'Titolo', stato: 'Stato', completato: 'Completato', assegnato: 'Assegnato a', priorita: 'Priorità', scadenza: 'Scadenza', tag: 'Tag', icona: 'Icona' };
const VALORI = { da_fare: 'Da fare', in_corso: 'In corso', fatto: 'Fatto', true: 'sì', false: 'no', alta: 'Alta', media: 'Media', bassa: 'Bassa' };
const fmt = v => (v === '' || v == null) ? '(vuoto)' : (VALORI[v] ?? (String(v).includes('@') ? String(v).split('@')[0] : v));
export const chiBreve = c => c ? String(c).split('@')[0] : 'qualcuno';
export const quando = iso => new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Testo di una singola modifica, es. “Stato: Da fare → In corso” */
export function descriviVoce(v) {
  switch (v.k) {
    case 'diario+': return 'ha aggiunto una nota al diario';
    case 'commenti+': return 'ha scritto un commento';
    case 'descrizione': return 'ha modificato la descrizione';
    case 'collegamenti': return `collegamenti ${v.a}`;
    case 'checklist': return `checklist ${v.da} → ${v.a}`;
  }
  const nome = v.k.startsWith('campi.') ? (v.n || 'campo') : (ETICHETTE[v.k] || v.k);
  return `${nome}: ${fmt(v.da)} → ${fmt(v.a)}`;
}
const TIPI = { crea: ['➕', 'ha creato'], modifica: ['✏️', 'ha modificato'], elimina: ['🗑️', 'ha eliminato'], apre: ['👁️', 'ha aperto'], condivide: ['🤝', 'ha condiviso'], privato: ['🔒', 'ha reso privato'] };
export const iconaAttivita = t => TIPI[t]?.[0] || '•';
export const verboAttivita = t => TIPI[t]?.[1] || t;
export const dettaglioAttivita = r => (r.voci || []).map(descriviVoce).join(' · ');

/** Disegna in `box` la cronologia dell'elemento (solo se è condiviso) */
export async function montaCronologia(box, id) {
  const el = await getElemento(id);
  if (!box) return;
  if (!el?.spazio) { box.innerHTML = ''; return; }
  const l = [...(el.cron || [])].reverse().slice(0, 40);
  box.innerHTML = `<details class="cron"><summary><strong>🕘 Cronologia</strong> <span class="rac-m-info">${(el.cron || []).length ? `${(el.cron || []).length} modifiche` : 'nessuna modifica registrata'}</span></summary>
    <div class="cron-lista">${l.map(v => `<div class="cron-riga"><span class="cron-chi">✍️ ${esc(chiBreve(v.c))}</span><span class="cron-q">${esc(quando(v.q))}</span><span>${esc(descriviVoce(v))}</span></div>`).join('') || '<div class="rac-m-info">Le modifiche fatte da ora in poi compariranno qui.</div>'}</div></details>`;
}
