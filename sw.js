/* ============================================================
   Groviglio – Service Worker v1.0.2
   Fix: aggiornamento solo su consenso utente (no auto-reload)
   ============================================================ */

const CACHE_NAME = 'groviglio-v0.049';
const STATIC_ASSETS = [
  '/groviglio/',
  '/groviglio/index.html',
  '/groviglio/css/app.css',
  '/groviglio/js/db.js',
  '/groviglio/js/app.js',
  '/groviglio/js/ui.js',
  '/groviglio/js/graph.js',
  '/groviglio/js/ai.js',
  '/groviglio/js/providers.js',
  '/groviglio/js/dashboard.js',
  '/groviglio/js/raccolte.js',
  '/groviglio/js/anytype.js',
  '/groviglio/js/dbsize.js',
  '/groviglio/js/assistente.js',
  '/groviglio/js/storico.js',
  '/groviglio/js/cifratura.js',
  '/groviglio/js/sync.js',
  '/groviglio/js/calendario.js',
  '/groviglio/js/task.js',
  '/groviglio/js/collegamenti.js',
  '/groviglio/js/cronologia.js',
  '/groviglio/js/registro.js',
  '/groviglio/js/cestino.js',
  '/groviglio/js/exportexcel.js',
  '/groviglio/js/immagini.js',
  '/groviglio/js/statistiche.js',
  '/groviglio/fonts/inter-latin-wght-normal.woff2',
  '/groviglio/fonts/inter-latin-ext-wght-normal.woff2',
  '/groviglio/js/export.js',
  '/groviglio/js/backup.js',
  '/groviglio/js/updater.js',
  '/groviglio/js/tree.js',
  '/groviglio/js/tableview.js',
  '/groviglio/js/icons.js',
  '/groviglio/js/logger.js',
  '/groviglio/js/logo.js',
  '/groviglio/js/preferiti.js',
  '/groviglio/js/backupcompleto.js',
  '/groviglio/js/apri.js', '/groviglio/js/gerarchia.js',
  '/groviglio/js/cervello.js',
  '/groviglio/js/vendor/three.module.min.js',
  '/groviglio/js/novita.js',
  '/groviglio/js/procedure.js',
  '/groviglio/js/tic.js',
  '/groviglio/CHANGELOG.md',
  '/groviglio/manifest.json',
  '/groviglio/icons/icon-192.png',
  '/groviglio/icons/favicon.ico',
  '/groviglio/icons/icon-512.png',
  '/groviglio/icons/stagioni/natale-96.png',
  '/groviglio/icons/stagioni/natale-192.png',
  '/groviglio/icons/stagioni/natale-512.png',
  'https://unpkg.com/cytoscape@3.28.1/dist/cytoscape.min.js',
  'https://cdn.jsdelivr.net/npm/marked/marked.min.js',
];

// ─── Install ───────────────────────────────────────────────
self.addEventListener('install', event => {
  console.log('[SW] Installazione', CACHE_NAME);
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(
        STATIC_ASSETS.map(url =>
          // cache:'reload' salta la cache HTTP del browser: senza, GitHub Pages
          // può restituire file vecchi (fino a 10 minuti) e la nuova versione
          // conterrebbe codice della precedente.
          cache.add(new Request(url, { cache: 'reload' })).catch(err =>
            console.warn('[SW] Cache fallita per:', url, err)
          )
        )
      )
    ).then(() => {
      console.log('[SW] Installazione completata — in attesa di attivazione');
      // ⚠️ NON chiamare skipWaiting() qui
      // Il nuovo SW rimane in stato "waiting" finché l'utente conferma
    })
  );
});

// ─── Activate ──────────────────────────────────────────────
self.addEventListener('activate', event => {
  console.log('[SW] Attivazione...');
  event.waitUntil(
    caches.keys().then(cacheNames =>
      Promise.all(
        cacheNames
          .filter(name => name !== CACHE_NAME)
          .map(name => {
            console.log('[SW] Elimino vecchia cache:', name);
            return caches.delete(name);
          })
      )
    ).then(() => {
      console.log('[SW] Attivo — prendo controllo dei client');
      return self.clients.claim();
    })
  );
});

// ─── Fetch ─────────────────────────────────────────────────
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Intercetta solo http/https — salta chrome-extension e altri schemi
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Solo richieste GET: tutto il resto (POST delle chat AI, ecc.) passa direttamente
  if (event.request.method !== 'GET') return;

  // Richieste verso altri siti → NON intercettare. Vale per le API AI (Claude, Gemini, OpenAI,
  // Groq), per Ollama/LM Studio e per Anytype (127.0.0.1 / localhost): se le intercettassimo
  // e fallissero risponderemmo noi con un finto "503 Offline". Fanno eccezione solo le
  // librerie caricate da CDN, che si tengono in cache per l'uso offline.
  const CDN = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
  if (url.origin !== self.location.origin && !CDN.includes(url.hostname)) return;

  // version.json → Network-First (per rilevare aggiornamenti)
  if (url.pathname.endsWith('version.json')) {
    event.respondWith(networkFirst(event.request));
    return;
  }

  // Tutto il resto → Cache-First
  event.respondWith(cacheFirst(event.request));
});

// ─── Strategie cache ───────────────────────────────────────
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const stessaOrigine = new URL(request.url).origin === self.location.origin;
    const response = await fetch(request, stessaOrigine ? { cache: 'no-cache' } : undefined);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response('Offline – risorsa non disponibile', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    return cached || new Response('{}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

// ─── Messaggi dall'app ──────────────────────────────────────
// L'app manda SKIP_WAITING solo quando l'utente preme "Aggiorna"
self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') {
    console.log('[SW] Aggiornamento confermato dall\'utente');
    self.skipWaiting();
  }
});
