/* ============================================================
   Groviglio – dbsize.js
   Misura quanto pesano i dati salvati su questo dispositivo (IndexedDB), suddivisi per
   tipo. Serve a pianificare Firebase e lo "storico": quanto spazio si libera spostando
   i ticket chiusi più vecchi fuori dal database Live.
   ============================================================ */

import { openDB } from './db.js';

const enc = new TextEncoder();
const byteDi = x => enc.encode(JSON.stringify(x ?? null)).length;

/** Formatta un numero di byte in modo leggibile */
export function formatta(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(2)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function tutti(db, store) {
  return new Promise((ok, ko) => {
    const r = db.transaction(store, 'readonly').objectStore(store).getAll();
    r.onsuccess = () => ok(r.result || []);
    r.onerror = () => ko(r.error);
  });
}

/** Calcola le dimensioni. Le cifre sono stime della dimensione dei dati in formato JSON,
 *  non dello spazio fisico occupato dal browser (che è sempre un po' più grande). */
export async function calcolaDimensioni() {
  const db = await openDB();
  const [elementi, impostazioni, chat] = await Promise.all([tutti(db, 'elementi'), tutti(db, 'impostazioni'), tutti(db, 'chat')]);

  const gruppo = () => ({ n: 0, byte: 0 });
  const d = { ticket: gruppo(), ticketAperti: gruppo(), ticketChiusi: gruppo(), altri: gruppo(), diario: { voci: 0, byte: 0 },
    immagini: gruppo(), chat: gruppo(), impostazioni: gruppo(), archiviabili90: gruppo(), archiviabili365: gruppo() };

  const ora = Date.now(); const g90 = ora - 90 * 864e5; const g365 = ora - 365 * 864e5;
  for (const e of elementi) {
    const b = byteDi(e);
    const img = byteDi(e.immagini || []);
    if (img > 4) { d.immagini.n += (e.immagini || []).length; d.immagini.byte += img; }
    if (e.raccoltaId) {
      d.ticket.n++; d.ticket.byte += b;
      const g = e.completato ? d.ticketChiusi : d.ticketAperti; g.n++; g.byte += b;
      d.diario.voci += (e.diario || []).length; d.diario.byte += byteDi(e.diario || []);
      if (e.completato) {
        const t = Date.parse(e.chiusoIl || e.updatedAt || e.createdAt || '') || ora;
        if (t < g90) { d.archiviabili90.n++; d.archiviabili90.byte += b; }
        if (t < g365) { d.archiviabili365.n++; d.archiviabili365.byte += b; }
      }
    } else { d.altri.n++; d.altri.byte += b; }
  }
  d.chat.n = chat.length; d.chat.byte = byteDi(chat);
  d.impostazioni.n = impostazioni.length; d.impostazioni.byte = byteDi(impostazioni);
  d.totale = d.ticket.byte + d.altri.byte + d.chat.byte + d.impostazioni.byte;

  try { const s = await navigator.storage?.estimate?.(); if (s) d.browser = { uso: s.usage || 0, quota: s.quota || 0 }; } catch (_) { /* non disponibile */ }
  return d;
}

/** Riquadro HTML con il risultato */
export function htmlDimensioni(d) {
  const riga = (et, g, nota = '') => `<tr><td>${et}</td><td class="num">${g.n ?? g.voci}</td><td class="num">${formatta(g.byte)}</td><td class="nota">${nota}</td></tr>`;
  const arch = d.archiviabili90;
  return `<div class="dbsize">
    <table>
      <thead><tr><th>Dati</th><th class="num">Elementi</th><th class="num">Peso</th><th></th></tr></thead>
      <tbody>
        ${riga('🎫 Ticket (tutti)', d.ticket)}
        ${riga('&nbsp;&nbsp;↳ aperti', d.ticketAperti)}
        ${riga('&nbsp;&nbsp;↳ chiusi', d.ticketChiusi)}
        ${riga('&nbsp;&nbsp;↳ voci di diario', d.diario, 'incluse nei ticket')}
        ${riga('📝 Appunti, idee, progetti', d.altri)}
        ${riga('🖼️ Immagini e allegati', d.immagini, 'inclusi sopra')}
        ${riga('💬 Chat AI', d.chat)}
        ${riga('⚙️ Impostazioni', d.impostazioni)}
      </tbody>
      <tfoot><tr><td><strong>Totale dati</strong></td><td></td><td class="num"><strong>${formatta(d.totale)}</strong></td><td></td></tr></tfoot>
    </table>
    <p class="hint">Candidati allo <strong>storico</strong> (ticket chiusi non modificati da oltre 90 giorni): <strong>${arch.n}</strong> ticket, ${formatta(arch.byte)}.
      Oltre 1 anno: <strong>${d.archiviabili365.n}</strong> (${formatta(d.archiviabili365.byte)}).</p>
    ${d.browser ? `<p class="hint">Spazio usato dal browser per Groviglio: ${formatta(d.browser.uso)} su ${formatta(d.browser.quota)} disponibili (include cache e file dell'app).</p>` : ''}
    <p class="hint">Stime sul formato JSON dei dati. Servono per capire in anticipo quanto spazio e quante letture/scritture servono su Firebase.</p>
  </div>`;
}
