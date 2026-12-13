/* ============================================================
   Groviglio – novita.js (0.044)
   Voce di menu "Novità": elenco delle modifiche versione per versione, letto da CHANGELOG.md
   (che il service worker tiene in cache, quindi funziona anche offline).
   Le versioni mai viste dall'utente sono evidenziate e il menu mostra un pallino finché non apre la pagina.
   ============================================================ */
import { getImpostazione, setImpostazione } from './db.js';
import { VERSION_LOCALE } from './updater.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Markdown minimo: **grassetto**, `codice` */
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>');

/** Legge il CHANGELOG: [{versione, voci:[testo]}] dalla più recente */
export function leggiChangelog(testo) {
  const out = []; let cur = null;
  for (const riga of String(testo).split(/\r?\n/)) {
    const h = riga.match(/^##\s+\[?(\d+\.\d+\.\d+|\d+\.\d+)\]?/);
    if (h) { cur = { versione: h[1], voci: [] }; out.push(cur); continue; }
    const b = riga.match(/^\s*[-*]\s+(.*)/);
    if (b && cur) cur.voci.push(b[1]);
    else if (cur && /^\s{2,}\S/.test(riga) && cur.voci.length) cur.voci[cur.voci.length - 1] += ' ' + riga.trim();
  }
  return out.filter(v => v.voci.length);   // l'ordine è quello del file: dalla più recente (le prime versioni usavano un'altra numerazione)
}

async function carica() {
  try { const r = await fetch('CHANGELOG.md', { cache: 'no-cache' }); if (r.ok) return leggiChangelog(await r.text()); } catch (_) { /* offline: provo la cache */ }
  try { const r = await caches.match('CHANGELOG.md') || await caches.match('/groviglio/CHANGELOG.md'); if (r) return leggiChangelog(await r.text()); } catch (_) { /* nessuna cache */ }
  return [];
}

export async function renderNovita() {
  const box = document.getElementById('novita-container'); if (!box) return;
  box.innerHTML = '<div class="nv-vuoto">Carico le novità…</div>';
  const visto = await getImpostazione('novitaVista');
  const lista = await carica();
  // "nuove" = quelle prima dell'ultima versione vista (nel file sono dalla più recente); se non ho mai aperto la pagina, solo la prima
  const iVisto = lista.findIndex(v => v.versione === visto);
  const nNuove = iVisto >= 0 ? iVisto : (visto ? 0 : 1);
  if (!lista.length) { box.innerHTML = `<div class="nv-vuoto">Elenco non disponibile (offline e non ancora in cache). Versione installata: ${esc(VERSION_LOCALE)}.</div>`; return; }
  box.innerHTML = `<div class="nv-pagina"><h2 class="nv-titolo">✨ Novità di Groviglio</h2>
    <p class="nv-sotto">Versione installata: <strong>${esc(VERSION_LOCALE)}</strong>. Qui trovi cosa è cambiato da una versione all'altra.</p>` +
    lista.map((v, i) => {
      const nuova = i < nNuove;
      return `<section class="nv-ver${nuova ? ' nv-nuova' : ''}"><h3>${esc(v.versione)}${v.versione === VERSION_LOCALE ? ' <span class="nv-chip">installata</span>' : ''}${nuova ? ' <span class="nv-chip nv-chip-new">nuova</span>' : ''}</h3>
        <ul>${v.voci.map(t => `<li>${md(t)}</li>`).join('')}</ul></section>`;
    }).join('') + '</div>';
  await setImpostazione('novitaVista', VERSION_LOCALE);
  aggiornaPallino();
}

/** Pallino sul menu "Novità" se la versione installata è più recente dell'ultima vista */
export async function aggiornaPallino() {
  const visto = await getImpostazione('novitaVista');
  document.querySelectorAll('[data-view="novita"]').forEach(el => el.classList.toggle('ha-novita', visto !== VERSION_LOCALE));
}
