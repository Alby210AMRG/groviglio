/* ============================================================
   Groviglio – cifratura.js
   Esporta/importa chiavi API e impostazioni locali in un file cifrato con una password.
   AES-256-GCM (WebCrypto) con chiave derivata da PBKDF2-SHA256 (250.000 iterazioni).
   Il file non contiene nulla in chiaro: senza la password non è leggibile.
   ============================================================ */
import { getImpostazioni, setImpostazione, soloLocale } from './db.js';
import { mostraToast } from './ui.js';

const ITER = 250000;
const b64 = u8 => btoa(String.fromCharCode(...u8));
const deb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function chiaveDa(password, sale) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: sale, iterations: ITER, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function cifra(oggetto, password) {
  const sale = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await chiaveDa(password, sale);
  const dati = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(oggetto)));
  return { formato: 'groviglio-cifrato-v1', kdf: 'PBKDF2-SHA256', iter: ITER, sale: b64(sale), iv: b64(iv), dati: b64(new Uint8Array(dati)) };
}

export async function decifra(file, password) {
  if (file?.formato !== 'groviglio-cifrato-v1') throw new Error('Non è un file cifrato di Groviglio.');
  const k = await chiaveDa(password, deb64(file.sale));
  try {
    const chiaro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deb64(file.iv) }, k, deb64(file.dati));
    return JSON.parse(new TextDecoder().decode(chiaro));
  } catch (_) { throw new Error('Password sbagliata o file danneggiato.'); }
}

/** Scarica chiavi API e impostazioni “solo locali” cifrate */
export async function esportaChiaviCifrate() {
  const pw = prompt('Scegli una password per cifrare le chiavi (min. 8 caratteri). Senza non potrai riaprire il file.');
  if (pw == null) return;
  if (pw.length < 8) { mostraToast('Password troppo corta (almeno 8 caratteri)', 'error'); return; }
  const tutte = await getImpostazioni();
  const locali = Object.fromEntries(Object.entries(tutte).filter(([k]) => soloLocale(k) && !k.startsWith('modelliCache_') && (!k.startsWith('sync') || k === 'syncConfig')));
  const file = await cifra({ esportatoIl: new Date().toISOString(), impostazioni: locali }, pw);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
  a.download = `groviglio_chiavi_cifrate_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  mostraToast(`🔐 Esportate ${Object.keys(locali).length} impostazioni locali (cifrate)`, 'success');
}

/** Legge un file cifrato e ripristina chiavi e impostazioni locali */
export function importaChiaviCifrate() {
  const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
  input.onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const pw = prompt('Password del file cifrato:'); if (pw == null) return;
      const dati = await decifra(JSON.parse(await f.text()), pw);
      let n = 0;
      for (const [k, v] of Object.entries(dati.impostazioni || {})) if (soloLocale(k)) { await setImpostazione(k, v); n++; }
      mostraToast(`🔐 Ripristinate ${n} impostazioni locali. Ricarico…`, 'success');
      setTimeout(() => location.reload(), 1200);
    } catch (err) { mostraToast('❌ ' + err.message, 'error'); }
  };
  input.click();
}
