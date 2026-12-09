/* ============================================================
   Groviglio – immagini.js
   Compressione delle immagini prima di salvarle nel database.
   - ridimensiona (lato lungo max 1600 px: leggibile anche per foto di pacchi/danni)
   - WebP qualità 0.8 se il browser lo permette, altrimenti JPEG 0.8
   - sfondo bianco per i PNG trasparenti (JPEG non ha trasparenza)
   - se l'immagine compressa pesa più dell'originale, tiene l'originale
   ============================================================ */

const LATO_MAX = 1600;
const QUALITA = 0.8;

let _webp = null;
function supportaWebP() {
  if (_webp === null) {
    try { _webp = document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'); } catch { _webp = false; }
  }
  return _webp;
}

const leggi = file => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(file); });

/** Comprime un File/Blob immagine. Ritorna { data, byteOriginali, byteFinali } */
export async function comprimiImmagine(file) {
  const originale = await leggi(file);
  if (/image\/(gif|svg)/.test(file.type)) return { data: originale, byteOriginali: file.size, byteFinali: file.size };   // animate/vettoriali: non toccarle
  const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = originale; });
  let w = img.naturalWidth, h = img.naturalHeight;
  const k = Math.min(1, LATO_MAX / Math.max(w, h));
  w = Math.round(w * k); h = Math.round(h * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);          // niente fondo nero sui PNG trasparenti
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const compressa = c.toDataURL(supportaWebP() ? 'image/webp' : 'image/jpeg', QUALITA);
  // base64 pesa ~4/3 dei byte reali: confronto i due testi
  if (k === 1 && compressa.length >= originale.length) return { data: originale, byteOriginali: file.size, byteFinali: file.size };
  return { data: compressa, byteOriginali: file.size, byteFinali: Math.round(compressa.length * 0.75) };
}

/** Testo "1,2 MB → 180 KB" per i messaggi */
export function risparmio(r) {
  const f = b => b < 1024 * 1024 ? Math.round(b / 1024) + ' KB' : (b / 1024 / 1024).toFixed(1) + ' MB';
  return `${f(r.byteOriginali)} → ${f(r.byteFinali)}`;
}
