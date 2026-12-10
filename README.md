# 🦊 Groviglio – Il tuo secondo cervello

> PWA offline-first per gestire **ticket, appunti, idee e progetti**, collegati tra loro in una mappa a grafo, con assistente AI e sincronizzazione tra dispositivi.

**🌐 App live:** https://Alby210AMRG.github.io/groviglio  
**Versione attuale:** vedi [`version.json`](version.json) · **Novità:** [`CHANGELOG.md`](CHANGELOG.md)

---

## ✨ Funzionalità

| Area | Cosa fa |
|---|---|
| 🎫 **Raccolte ticket** | Tabelle con campi personalizzati (selezione, etichette colorate, date, link…), vista Kanban, diario datato, immagini, scadenze, "Assegnato a", colonne ordinabili/ridimensionabili con ordinamento ricordato |
| 🩺 **Registro** | Eventi e errori con filtri, ultime modifiche, diagnostica con rapporto da condividere |
| 📊 **Export Excel** | Tutti i ticket (Live e Storico) con tutti i campi in un .xlsx, un foglio per raccolta |
| 📅 **Calendario** | Mese + prossimi 30 giorni: scadenze di ticket, note e progetti, compleanni (import CSV) ed eventi con ricorrenza |
| 📊 **Statistiche ticket** | Aperti/chiusi, tempo medio di chiusura, scaduti, andamento ultimi 12 mesi, distribuzione per campo |
| 🔎 **Tracking spedizioni** | Link per vettore (UPS, DHL, GLS, BRT…) configurabile; il numero nel ticket diventa cliccabile |
| 📝 **Appunti, idee, progetti** | Markdown, tag, priorità, allegati, collegamenti tra elementi |
| 🧠 **Mappa dei collegamenti** | Grafo "a cervello" a regioni colorate (Cytoscape.js), zoom, pan, focus su un nodo |
| 📋 **Elenco / Albero / Tabella** | Raggruppato per tipo, filtri, ricerca istantanea |
| 🤖 **Assistente AI** | Chat con Claude, Gemini, ChatGPT o Ollama; consultazione diretta dentro ticket, note e progetti |
| ☁️ **Sincronizzazione** | Firebase (email/password): più dispositivi allineati, vince la modifica più recente |
| 🗄️ **Storico locale** | Archivia i ticket chiusi da tempo fuori dal Live (restano sul dispositivo) |
| 📥 **Import da Anytype** | Importazione ticket con aggiornamento per ID |
| 💾 **Backup** | Export/import JSON, merge intelligente, backup automatico con promemoria, export **cifrato** (AES-256) di chiavi API |
| 📶 **Offline-first** | Service Worker + IndexedDB: funziona senza internet |
| 📱 **Installabile** | PWA per Android, iOS e PC |
| 🎨 **Temi** | Scuro (predefinito), chiaro, Dracula; caratteri 1X/2X |

---

## 📲 Installazione

Apri https://Alby210AMRG.github.io/groviglio e attendi il caricamento completo, poi:

- **PC (Chrome/Edge):** icona di installazione nella barra degli indirizzi, oppure menu ⋮ › *Installa Groviglio*
- **Android (Chrome):** menu ⋮ › *Installa app*
- **iPhone/iPad (Safari):** Condividi › *Aggiungi alla schermata Home*

Dopo il primo caricamento l'app funziona anche senza rete.

---

## ☁️ Sincronizzazione Firebase (facoltativa)

Ogni utente usa **il proprio progetto Firebase** gratuito (piano Spark): nessuna chiave è scritta nel codice.

**Creare il progetto (5 minuti)**
1. Su [console.firebase.google.com](https://console.firebase.google.com) crea un progetto (Analytics non serve).
2. **Authentication** › Inizia › abilita **Email/password** › scheda *Users* › aggiungi il tuo utente.
3. **Firestore Database** › Crea database (modalità produzione, regione europea) › scheda **Regole**, incolla e pubblica:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents {
    match /utenti/{uid}/{documento=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```
4. Impostazioni progetto › *Le tue app* › icona **`</>` (Web)** › registra l'app e copia il blocco `firebaseConfig`.

**Collegare Groviglio**  
Impostazioni › Backup e dati › Sincronizzazione Firebase › **Accedi**: incolla il `firebaseConfig`, poi email e password. La configurazione resta solo sul dispositivo (si può portare su un altro con *Chiavi API cifrate*).

**Cosa si sincronizza**
- Sì: ticket, appunti, progetti, raccolte, link tracking (collezioni `elementi` e `impostazioni` sotto `utenti/{uid}`).
- No: Storico, chat, chiavi API.
- Vince la modifica più recente; le cancellazioni si propagano; archiviare nello Storico toglie la voce anche dal Live su Firebase.

---

### 👥 Spazio condiviso (dalla 0.032)
Più persone possono lavorare sugli stessi ticket, task e appunti, mentre il resto resta privato.
1. In Firebase › Authentication crea un utente (email e password) per ogni persona.
2. In Firestore › Regole incolla le regole che trovi in Groviglio: Impostazioni › Sincronizzazione › **👥 Spazio condiviso** › "Regole di Firestore" › Copia, poi Pubblica. Includono anche lo spazio privato di ogni utente.
3. Chi amministra preme **Crea spazio condiviso** e aggiunge le email dei membri. Gli altri accedono con la propria email e vedono lo spazio in automatico.
4. Si condivide un singolo elemento (pulsante 🔒/🤝 nel dettaglio) o un'intera raccolta di ticket (pulsante 🤝 Condividi).
- **Amministratore:** gestisce i membri, elimina e toglie dalla condivisione. **Utente:** crea e modifica.
- Se due persone cambiano lo stesso elemento, per ogni campo vince l'ultima modifica; le note del diario si sommano.

## 🤖 Configurazione AI

Nelle Impostazioni inserisci la tua API key:

| Provider | Dove ottenerla |
|---|---|
| Claude | [console.anthropic.com](https://console.anthropic.com) |
| Gemini | [aistudio.google.com](https://aistudio.google.com) |
| ChatGPT | [platform.openai.com](https://platform.openai.com) |
| Ollama | locale, nessuna chiave |

Le chiavi sono salvate **solo su questo dispositivo** (IndexedDB), restano fuori dal backup JSON e vengono inviate solo al provider scelto.

---

## 🚀 Deploy

Automatico su GitHub Pages tramite GitHub Actions: ogni push su `main` pubblica l'app.  
Setup: Settings › Pages › Source: **GitHub Actions** (workflow `.github/workflows/`).

### Rilasciare una nuova versione
1. Aggiorna `version.json` (versione e `changelog`), `CACHE_NAME` in `sw.js` e `VERSION_LOCALE` in `js/updater.js` con lo stesso numero
2. Aggiungi i nuovi file JS a `STATIC_ASSETS` in `sw.js`
3. Esegui `node tools/precheck.mjs` (controlla allineamento versioni e file)
4. Aggiorna `CHANGELOG.md`, poi push su `main`
5. L'app avvisa da sola gli utenti dell'aggiornamento

Regole di lavoro e errori da non ripetere: [`REGOLE_ORO.md`](REGOLE_ORO.md).

---

## 📁 Struttura

```
groviglio/
├── index.html · manifest.json · sw.js · version.json
├── css/app.css            # design system (temi)
├── js/
│   ├── app.js             # avvio
│   ├── db.js              # IndexedDB (elementi, impostazioni, chat)
│   ├── ui.js              # viste, menu, impostazioni, modali
│   ├── raccolte.js        # ticket: tabella, Kanban, campi, tracking
│   ├── statistiche.js     # statistiche ticket
│   ├── registro.js        # registro eventi e diagnostica
│   ├── calendario.js      # calendario, eventi e compleanni
│   ├── exportexcel.js     # export ticket in .xlsx
│   ├── graph.js · tree.js · tableview.js   # mappa, albero, tabella
│   ├── dashboard.js · dbsize.js            # dashboard e dimensione dati
│   ├── storico.js         # archivio locale
│   ├── sync.js            # sincronizzazione Firebase
│   ├── cifratura.js       # export/import cifrato chiavi
│   ├── anytype.js         # import da Anytype
│   ├── ai.js · assistente.js · providers.js # AI
│   ├── immagini.js        # compressione immagini
│   ├── export.js · backup.js · updater.js · logger.js · icons.js
├── tools/precheck.mjs     # controllo pre-rilascio
└── fonts/ · icons/
```

---

## 🗺️ Prossimi passi

- [ ] Prova della sincronizzazione su più dispositivi reali
- [ ] Soglia di avviso e archiviazione assistita per il limite gratuito di Firebase
- [ ] Test con Ollama
- [ ] Sub-task nei progetti

---

*Fatto con 🦊 e tanta passione*
