/* ============================================================
   Groviglio – logo.js
   Logo stagionale: il logo in alto a sinistra cambia da solo nei periodi dell'anno.
   I file dei loghi stanno DENTRO l'app (icons/stagioni/) e vengono salvati nella cache offline: non si scarica nulla da internet.
   Per aggiungere un logo: copiare i file in icons/stagioni/, elencarlo in STAGIONI e in sw.js (STATIC_ASSETS).
   Impostazione “logoModo”: 'auto' (per data, predefinito) | 'standard' (sempre quello normale) | id di una stagione (sempre quella).
   ============================================================ */

import { getImpostazione, setImpostazione } from './db.js';

/** da/a sono 'MM-GG', inclusi; se da > a il periodo passa l'anno (es. 1 dic → 6 gen) */
export const STAGIONI = [
  { id: 'natale', nome: 'Natale', icona: '🎄', file: 'natale', da: '12-01', a: '01-06' },
];

const STANDARD = '/groviglio/icons/icon-192.png';
const FAVICON  = '/groviglio/icons/icon-96.png?v=1.1.5';
const urlStagione = (s, n) => `/groviglio/icons/stagioni/${s.file}-${n}.png`;

const mmgg = d => String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export function stagioneDelGiorno(d = new Date()) {
  const g = mmgg(d);
  return STAGIONI.find(s => s.da <= s.a ? (g >= s.da && g <= s.a) : (g >= s.da || g <= s.a)) || null;
}

/** Quale logo si vede in questo momento (null = quello normale) */
export async function stagioneAttiva() {
  const modo = await getImpostazione('logoModo', 'auto');
  if (modo === 'standard') return null;
  if (modo === 'auto') return stagioneDelGiorno();
  return STAGIONI.find(s => s.id === modo) || null;
}

/** Sostituisce il logo del menu, l'icona della schermata iniziale e quella della scheda del browser */
export async function applicaLogo() {
  const s = await stagioneAttiva().catch(() => null);
  document.querySelectorAll('.sidebar-logo img, .splash-logo').forEach(img => {
    img.src = s ? urlStagione(s, 192) : STANDARD;
    img.classList.toggle('logo-stagione', !!s);
    img.alt = s ? `Groviglio – ${s.nome}` : 'Groviglio';
  });
  const fav = document.querySelector('link[rel="icon"][sizes="32x32"]');
  if (fav) fav.href = s ? urlStagione(s, 96) : FAVICON;
  document.documentElement.dataset.logo = s ? s.id : '';
  import('./tic.js').then(t => t.aggiornaLogoTic()).catch(() => {});
}

export async function setLogoModo(modo) {
  await setImpostazione('logoModo', modo);
  await applicaLogo();
}
