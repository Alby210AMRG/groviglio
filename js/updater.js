/* ============================================================
   Groviglio – updater.js v1.0.4
   Banner aggiornamento anche con app attiva (Visibility API)
   ============================================================ */

import { log } from './logger.js';

export const VERSION_LOCALE = '0.050';
const VERSION_URL = 'https://raw.githubusercontent.com/Alby210AMRG/groviglio/main/version.json';

let _bannerEl = null;
let _ultimoCheck = 0;
const CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 ora

export function initUpdater() {
  _bannerEl = document.getElementById('update-banner');
  if (!_bannerEl) return;

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistration().then(reg => {
      // Un service worker "in attesa" non basta per mostrare il banner: conta la versione online.
      // (Se è uguale a quella installata non c'è nulla da aggiornare e il banner non deve comparire.)
      if (reg?.waiting) {
        log('Service worker in attesa: verifico la versione online', 'sistema');
        controllaAggiornamento();
      }
      reg?.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            log('Nuovo service worker installato: verifico la versione online', 'sistema');
            controllaAggiornamento();
          }
        });
      });
    });

    // Ricarica SOLO dopo conferma utente
    let aspettandoRicarica = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (aspettandoRicarica) window.location.reload();
    });

    window._applicaAggiornamento = async () => {
      aspettandoRicarica = true;
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        reg.waiting.postMessage('SKIP_WAITING');
      } else {
        // Nessun SW in attesa: chiedo al browser di cercarne uno nuovo e aspetto fino a 8 secondi
        try { await reg?.update(); } catch (e) { /* offline: procedo comunque */ }
        for (let i = 0; i < 16 && !reg?.waiting; i++) await new Promise(r => setTimeout(r, 500));
        if (reg?.waiting) {
          reg.waiting.postMessage('SKIP_WAITING');
        } else {
          // Ultima risorsa: svuoto SOLO la cache dell'app (mai IndexedDB) e ricarico
          await caches.keys().then(k => Promise.all(k.map(c => caches.delete(c))));
          window.location.reload();
        }
      }
    };
  }

  // Bottoni banner
  document.getElementById('update-aggiorna')?.addEventListener('click', () => {
    log('Utente ha confermato aggiornamento', 'sistema');
    window._applicaAggiornamento?.();
  });
  const dopo = () => { _bannerEl.classList.remove('visible'); log('Utente ha rimandato aggiornamento', 'sistema'); };
  document.getElementById('update-chiudi')?.addEventListener('click', dopo);
  document.getElementById('update-dopo')?.addEventListener('click', dopo);
  document.getElementById('update-novita-btn')?.addEventListener('click', e => {
    const box = document.getElementById('update-novita'); const apri = box.hidden;
    box.hidden = !apri; e.currentTarget.setAttribute('aria-expanded', String(apri)); e.currentTarget.textContent = apri ? '✨ Novità ▴' : '✨ Novità';
  });

  // ── Controllo versione ──────────────────────────────────
  // 1. Al boot (dopo 3s)
  setTimeout(controllaAggiornamento, 3000);

  // 2. Ogni ora (app in background o attiva)
  setInterval(controllaAggiornamento, CHECK_INTERVAL_MS);

  // 3. Page Visibility API: controlla quando l'utente torna sull'app
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const ora = Date.now();
      // Evita check troppo frequenti (min 5 minuti tra un check e l'altro)
      if (ora - _ultimoCheck > 5 * 60 * 1000) {
        controllaAggiornamento();
      }
    }
  });

  // 4. Evento online: ricontrolla quando si riacquisisce connessione
  window.addEventListener('online', () => {
    setTimeout(controllaAggiornamento, 2000);
  });
}

async function controllaAggiornamento() {
  if (!navigator.onLine) return;
  _ultimoCheck = Date.now();

  try {
    const response = await fetch(VERSION_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return;

    const dati = await response.json();
    const remota = dati.version;
    const changelog = dati.changelog || '';

    if (isVersionePiuRecente(remota, VERSION_LOCALE)) {
      log(`Nuova versione rilevata: online ${remota}, installata ${VERSION_LOCALE}`, 'sistema');
      mostraBannerAggiornamento(changelog, remota);
      const reg = await navigator.serviceWorker?.getRegistration();
      reg?.update();
    }
  } catch (err) {
    console.log('[Updater] Check fallito:', err.message);
  }
}

/* Schema versioni: 0.001, 0.002, 0.003... (un'unità a ogni rilascio).
   Il banner compare quando la versione remota è DIVERSA da quella installata,
   così funziona anche passando dalla vecchia numerazione (1.2.0) alla nuova. */
function isVersionePiuRecente(remota, locale) {
  return String(remota).trim() !== String(locale).trim();
}

function mostraBannerAggiornamento(changelog = '', versione = '') {
  if (!_bannerEl) return;
  const msgEl = _bannerEl.querySelector('#update-msg');
  if (msgEl) msgEl.textContent = `La versione ${versione || 'nuova'} è pronta per essere installata (hai la ${VERSION_LOCALE}).`;
  // Novità: l'elenco completo dal CHANGELOG online; se non è raggiungibile, la frase breve di version.json
  const box = _bannerEl.querySelector('#update-novita'); const btn = _bannerEl.querySelector('#update-novita-btn');
  const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const breve = () => { box.innerHTML = `<ul><li>${esc(changelog || 'Miglioramenti e correzioni.')}</li></ul>`; };
  if (box) { box.hidden = true; if (btn) { btn.textContent = '✨ Novità'; btn.setAttribute('aria-expanded', 'false'); } breve();
    fetch(VERSION_URL.replace('version.json', 'CHANGELOG.md'), { cache: 'no-store' }).then(r => r.ok ? r.text() : '').then(t => {
      const m = t.match(new RegExp('## ' + String(versione).replace(/\./g, '\\.') + '\\s*\\n([\\s\\S]*?)(?=\\n## |$)'));
      const righe = m ? m[1].split('\n').filter(l => l.trim().startsWith('- ')).map(l => l.trim().slice(2)) : [];
      if (righe.length) box.innerHTML = '<ul>' + righe.map(r => `<li>${esc(r).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')}</li>`).join('') + '</ul>';
    }).catch(() => {});
  }
  _bannerEl.classList.add('visible');
}

export const VERSIONE_LOCALE = VERSION_LOCALE;
