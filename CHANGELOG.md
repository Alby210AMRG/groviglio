# 📋 Changelog Groviglio

Tutte le modifiche rilevanti vengono documentate qui.  
Formato: `[versione] – data – descrizione`

---

## 0.053
- **Calendario:** toccando un giorno si apre la scheda del giorno con tutte le voci (ognuna a tendina, con «Apri» o «Modifica») e il pulsante «＋ Nuovo evento».
- **Dashboard:** sotto ogni elemento compare «🏛️ Macroprogetto › 📁 Progetto», anche quello ereditato dalla raccolta per i ticket.
- **Ticket:** «Entro il» è sempre visibile sotto il titolo (rosso se scaduto, giallo se oggi) e si cambia con un tocco.
- **Impostazioni → Campi e valori:** rinomina, unisci, elimina e aggiungi i valori dei campi a scelta (Vettore/Corriere, Stato…), con riepilogo e copia di sicurezza prima di unire o eliminare.
- **Impostazioni** ridisegnate: schede chiare con titolo leggibile e riepilogo a destra; su telefono il riepilogo va sotto il titolo.
- Il campo «Creazione» (arrivato da AnyType) torna nascosto: la data ufficiale è «Creato il…».

## 0.052
- **Dashboard su telefono:** toccando un blocco (Scaduti, Oggi, Prossimi 7 gg…) l'elenco si porta in vista invece di restare in fondo alla pagina; c'è anche il pulsante «↑ Blocchi» per tornare in alto.

## 0.051
- **Ticket su telefono:** nuova vista «Schede» (predefinita su mobile) con titolo, campi principali e pulsante «🔎 Traccia»; le azioni rare (Colonne, Campi, Excel…) stanno nel menu «⋯».
- **Link tracking per vettore:** per ogni vettore scegli se aprire il link, copiare il numero e aprire il link, o solo copiare il numero. BRT parte su «copia e apri MyBRT» (la ricerca pubblica non trova i numeri di Amazon/SendCloud). Nella stessa finestra c'è la verifica dei ticket senza link.
- **Elenco** sempre aggiornato all'apertura e a prova di elementi difettosi (prima poteva restare vuoto dopo molte ore); pulsante «Ricarica».
- **Procedure** spostata sotto «Appunti e progetti».
- Nei ticket nuovi il campo data «Creazione» parte da oggi.

## 0.050
- Task con **Macroprogetto** e **Progetto** a cascata nel dettaglio; dalla Tabella «Assegna al progetto…» sposta in blocco i task spuntati o quelli con una parola nel titolo.
- Impostazioni → nuova sezione **Obsolete (da rimuovere)**: ci sono «Importa da Anytype» (tolto anche dal pulsante delle Raccolte), ancora funzionante.
- Impostazioni → Sincronizzazione: contatore di letture e scritture Firestore di questo dispositivo (oggi e 7 giorni).
- Nuovo banner di aggiornamento: scheda elegante in basso a sinistra su desktop, barra rifatta su mobile, con «Novità» a scomparsa.

## 0.049
- Ticket, task e procedure fanno parte di Macroprogetti e Progetti: campo «📁 Progetto» nel dettaglio di ticket e task, progetti collegati nell'editor delle procedure.
- Impostazioni → «Raccolte e progetti»: collega una raccolta (es. Porrini) a un macroprogetto (es. Porrini Moda e Casa); tutti i suoi ticket, anche i futuri, ne fanno parte senza modificarli uno a uno.
- Spunte «🎫 Ticket / ✅ Task» in Cervello, Mappa, Albero, Tabella e Impostazioni: un'unica scelta condivisa.
- Cervello: ticket e task si raggruppano attorno al loro progetto; le procedure si uniscono ai loro progetti; filtrando un tipo spariscono anche i suoi collegamenti.

## 0.048
- **Cervello**: nuova vista 3D stile Jarvis (menu, sotto “Mappa collegamenti”). Ogni elemento è un neurone, ogni collegamento una sinapsi con impulsi di luce. Ci sono appunti, idee, progetti, task, procedure e tutti i ticket (quelli chiusi più tenui). Si ruota e si ingrandisce con dito o mouse; un tocco su un neurone mostra la scheda con “Apri”. Funziona anche offline (la libreria 3D è inclusa nell'app).
- **Cervello · domande**: la barra in basso invia la domanda a Tic; la risposta compare in un pannello e i neuroni citati si illuminano, uniti da un percorso luminoso. La vista non modifica nessun dato.
- **Cervello · opzioni**: filtri per tipo dalla legenda, rotazione automatica, “modo leggero” (meno effetti, per telefoni lenti) e pulsante per riportare la vista al centro. Se il dispositivo non supporta il 3D, un avviso rimanda alla Mappa.
- **Tic**: quando cita una procedura, un ticket, un task, un progetto o una nota, ora mostra un **bottone** che la apre, al posto di un link non funzionante.
- **Tic**: usa sempre gli appunti aggiornati (prima non vedeva quelli creati dopo l'avvio dell'app).
- **Procedure**: una procedura già salvata si apre in **anteprima** formattata (“Scrivi” per modificarla). L'elenco è fatto di blocchi tipo documento, con parole chiave, numero di passi e data.
- **Dettaglio elementi**: se un elemento è arrivato dopo l'avvio (sincronizzazione), il dettaglio si apre comunque.

## 0.047
- **Tic**: l'assistente AI è ora una bolla con il logo di Groviglio (quello stagionale) in basso a destra, sopra qualsiasi pagina. Un tocco apre una mini chat; la chat è la stessa di prima (stessi provider e stesso storico). Se hai aperto un **ticket o un task**, Tic risponde su quello (e lo dice: "Sto guardando…", con una spunta per escluderlo). Si **trascina** dove vuoi (la posizione resta su questo dispositivo), **doppio clic** per rimetterlo al suo posto, e si nasconde da Impostazioni › Aspetto › "Mostra Tic". Il pulsante AI della barra mobile apre Tic. La voce "Chat AI" è uscita dal menu: la chat a schermo intero si apre dal pulsante ⤢ di Tic.
- **Tools**: nuovo gruppo del menu, sotto "Appunti e progetti", con **Procedure**.
- **Procedure in Markdown**: titoli, elenchi, grassetto, liste di controllo, link e citazioni; nella finestra di modifica ci sono le schede ✏️ Scrivi e 👁️ Anteprima, e nell'elenco le procedure si vedono formattate. All'AI arriva il Markdown puro.

---

## 0.046
- **AI con Groq (piano gratuito)**: Groq ammette solo 8000 token al minuto in totale e la richiesta ne superava 8900 ("Request too large"). Ora, con Groq, il contesto inviato è limitato (procedure, appunti, calendario e ticket, in quest'ordine di priorità; lo storico della chat a 4 messaggi; risposta fino a 1200 token). Se un provider risponde ancora "richiesta troppo grande", l'app riprova una volta con un contesto dimezzato. Gli altri provider non cambiano.

---

## 0.045
- **Procedure**: nuova voce di menu dove scrivi le istruzioni (titolo, testo, parole chiave). Ogni procedura ha la spunta "visibile all'AI": l'assistente legge quelle spuntate (fino a circa 7000 caratteri, prima le più pertinenti alla domanda). Entrano nel backup e si sincronizzano con Firebase.
- **Ticket doppi**: premendo "Crea ticket" (o rinominando un ticket) l'app cerca lo stesso nome in Live (aperti e completati), Storico e Cestino e avvisa, con le scelte "Apri quello esistente", "Crea comunque" o "Annulla".
- **Copia layout** nelle raccolte: dispone colonne visibili, ordine, larghezze e ordinamento come in un'altra raccolta (campi abbinati per nome). Ogni raccolta ora ricorda il suo ordinamento.
- **Task**: mostrano data e ora di creazione e dell'ultima modifica; la descrizione è grande (min. 10 righe) e ridimensionabile.
- Dopo **Crea ticket** il dettaglio non si riapre più.
- **Elenco** appunti e progetti: legge sempre i dati aggiornati, quindi il numero accanto alla voce e l'elenco coincidono (note create altrove prima non comparivano finché non riaprivi l'app).
- **Groq**: il modello predefinito è ora `openai/gpt-oss-120b`, perché `llama-3.3-70b-versatile` non è più disponibile sul piano gratuito (errore "does not exist or you do not have access"). Se un modello scelto non esiste più, l'app passa da sola a quello consigliato e riprova.
- **Mappa collegamenti**: pulsanti più grandi (44 px) con simboli leggibili.

---

## 0.044
- **Condivisione di progetti e macroprogetti**: il pulsante 🤝 condivide anche tutti i sottoelementi (task, note, sottoprogetti, a ogni livello); la conferma dice quanti sono. Rendendo privato il progetto tornano privati i sottoelementi che erano nello stesso spazio.
- **Calendario animato (mobile)**: se per oggi c'è qualcosa (eventi, compleanni, scadenze), l'icona Calendario nella barra pulsa piano e mostra il totale del giorno.
- Nuova voce di menu **Novità**, prima di Impostazioni: elenca cosa è cambiato versione per versione, anche offline. Le versioni non ancora viste sono evidenziate e il menu mostra un pallino.
- **Barra mobile**: Dashboard · Calendario · ＋ · AI · Impostazioni, con il ＋ esattamente al centro (5 colonne uguali). Elenco e Mappa restano nel menu laterale.

---

## 0.043
- **Backup completo**: l'export JSON, il backup automatico (le 5 copie interne e il file nella cartella) e l'import comprendono ora anche lo **Storico** (ticket archiviati) e il **Cestino**, oltre a elementi, impostazioni e chat. I vecchi file senza queste parti si importano ancora.
- Fuori dal backup restano, di proposito: le chiavi API (hanno l'export cifrato) e i dati solo locali (Recenti, stato di sincronizzazione).

---

## 0.042
- **Nuovo ticket**: si apre una maschera vuota con il cursore sul titolo e i dettagli già aperti; il ticket esiste solo quando premi **Crea ticket** (Invio nel titolo fa lo stesso). **Annulla**, ✕ o un clic fuori lo scartano (con conferma se hai già scritto qualcosa), senza passare dal Cestino e senza sincronizzazione
- Il campo **"Creazione"** (data di creazione di Anytype, sempre vuota) viene nascosto anche dove era stato mostrato; la data vera è "Creato", che parte da oggi e si compila da sola
- **Preferiti** ☆: stella nel dettaglio di ticket, task, progetti, note e idee; voce di menu "Preferiti" sotto il Calendario. Si sincronizza con Firebase sui tuoi dispositivi
- **Recenti**: voce di menu con gli ultimi 60 elementi aperti (filtrabile per tipo), solo su questo dispositivo. Il nome "Storico" resta all'archivio dei ticket vecchi
- Menu: i task hanno un gruppo tutto loro con **Tutti i task**, **I miei task** e **In scadenza** (entro 7 giorni)

---

## 0.041
- **Logo stagionale**: in alto a sinistra (e nella scheda del browser) compare il logo di Natale dall'1 dicembre al 6 gennaio, poi torna quello normale. In Impostazioni › Aspetto › Logo si può scegliere: Automatico, sempre quello normale, sempre Natale. I loghi sono dentro l'app e funzionano offline. Per aggiungerne altri basta il file e una riga nell'elenco delle stagioni

---

## 0.040
- **Sincronizzazione**: corretto il "N modifiche in attesa di invio" che restava anche a sincronizzazione riuscita. Erano impostazioni mai salvate su questo dispositivo (link tracking, campi dei task): non c'era nulla da inviare, ma restavano in coda per sempre
- La Dashboard (passando il mouse sulla riga) e Registro › Diagnostica elencano ora **che cosa** è in attesa di invio, con i titoli

---

## 0.039
- **AI e ticket**: nella chat l'AI vede tutti i ticket aperti più i completati negli ultimi N giorni, con N scelto in Impostazioni › Intelligenza Artificiale › "Ticket visibili all'AI" (nessuno, solo aperti, 7/30/90/180 giorni, 1 anno; predefinito 30). Una riga per ticket, al massimo i 200 più recenti
- **Diario del ticket**: data, ora e autore stanno sopra la casella di testo (prima l'autore, soprattutto se è un'email lunga, finiva sopra il testo)

---

## 0.038
- **Colonne** dei ticket: il menu mostra tutte le colonne visibili, comprese Creato e Ultima modifica, e le frecce ▲▼ le spostano davvero (scambio con la colonna visibile vicina). Il Titolo resta sempre prima
- Tolto il pulsante **"Elimina i N visibili"** (si elimina solo dal dettaglio del ticket); "Azzera filtri" ha l'aspetto degli altri pulsanti
- **Backup automatico**: passando ad Automatico il popup "Backup disponibile" non compare più e la prima copia parte subito; lo stesso se cambi la frequenza
- **Registro**: nuova impostazione "giorni di conservazione" (default 90, pulizia all'avvio), tetto 1500 eventi e 500 modifiche; le sincronizzazioni senza novità non vengono più scritte; nuovi eventi (cambio versione, esporta/importa JSON e chiavi, reset database, archiviazione nello Storico, scollegamento Firebase, frequenza backup)
- **Ricerca in alto**: trova i task anche per commenti, attività della checklist, assegnatario ed etichette dei campi (prima non cercava nei tag né nelle etichette); un clic apre la maschera giusta (Task, Evento, Ticket)
- **AI**: per i task vede anche stato, assegnatario, priorità, scadenza, attività e ultimi commenti

---

## 0.037
- **Stato in blocco** corretto: la fonte è il flag "Completato" del ticket (la casella in tabella), non il campo OK? di Anytype; l'anteprima mostra anche qualche esempio per gruppo
- **Icona dell'app** più grande nella barra delle applicazioni: icone ritagliate senza margini (`app-*.png`) e versioni "maskable" separate. Windows può impiegare un po' ad aggiornarla: se resta piccola, disinstalla e reinstalla l'app
- I ticket nelle scadenze della Dashboard hanno l'icona 🎫 (prima ✅ dei task)
- Tolto l'errore "Spazio condiviso: Missing or insufficient permissions" quando non usi lo spazio condiviso
- **Statistiche ticket**: periodo "in un intervallo di date…" (Dal / Al) e riga con il periodo effettivo
- Alla chiusura della finestra le modifiche ancora in attesa vengono inviate subito a Firebase

---

## 0.036
- **Cestino** (menu, sopra Registro): ogni elemento eliminato (ticket, task, note, idee, progetti, eventi) resta qui per N giorni (Impostazioni › Backup e ripristino, default 30) e si può ripristinare. Con Firebase collegato il cestino è sincronizzato: ciò che elimini su un dispositivo compare nel cestino degli altri e un ripristino vale per tutti. Per gli elementi condivisi ripristina o svuota solo l'amministratore
- **Completato = Stato**: "Segna come completato", la casella in tabella e il Kanban impostano Stato = Completato (l'opzione viene creata se manca); riaprendo il ticket torna "In lavorazione"; scegliere Stato = Completato chiude il ticket
- **Dettaglio ticket**: i campi stanno in una sezione "Dettagli" a comparsa (chiusa all'apertura); Collegamenti, Diario e Immagini restano sempre visibili. Campi in griglia adattiva, pulsante "Apri tracking" accanto al numero
- Nascosti in automatico i campi importati da Anytype "OK?", "Creazione", "Origin" e "URL tracking" (si possono rimostrare da ⚙️ Campi)
- **Sposta ticket** in un'altra raccolta (📂 Sposta in…): i valori passano ai campi con lo stesso nome e tipo, con anteprima di cosa non ha corrispondenza
- **Stato in blocco** (Impostazioni › Ticket): "OK?" spuntato → Completato, altrimenti → In lavorazione, con anteprima e backup prima
- **Elimina filtrati** non funzionava (errore interno): corretto, ora si chiama "Elimina i N visibili", passa dal Cestino; aggiunto "Azzera filtri"
- **Backup automatico**: modalità Automatico con ultime 5 copie interne e, su PC Chrome/Edge, scrittura in una cartella scelta; nuova frequenza "Ogni 7 giorni"
- **Dashboard**: stato della sincronizzazione Firebase (ok / in attesa / errore) e orario dell'ultima sincronizzazione

---

## 0.035
- **Cronologia** in ogni elemento condiviso (ticket, task, appunti): chi ha cambiato cosa e quando, es. "Stato: Da fare → In corso"
- **Registro attività condivisa** (Registro › 👥 Attività condivisa): creazioni, modifiche, eliminazioni, condivisioni e aperture di ticket/task, con filtro per persona e tipo; un'apertura conta una volta ogni 10 minuti
- **Nuovo task**: ora si apre la maschera completa nel programma (non più una finestra di dialogo), con checklist, campi e scadenza
- **Campi dei task personalizzabili** (⚙️ Campi nella vista Task: testo, data, selezione, etichette, casella, link), validi per tutto lo spazio condiviso
- **Zona pericolosa**: per sbloccare il reset del database serve scrivere PERICOLO e attendere 10 secondi

## 0.034
- Nuova vista **Task**: lavagna Da fare · In corso · Fatto (trascina le schede), filtri "I miei task", condivisi e privati
- Ogni task ha assegnatario, priorità, scadenza, checklist con avanzamento, commenti con @menzioni e collegamenti; si può condividere nello spazio condiviso
- **Collegamenti** tra ticket, task, appunti e progetti: da ogni dettaglio, bidirezionali
- **Mappa collegamenti**: mostra anche i ticket, ma solo quelli collegati a qualcosa
- Commenti e diario si sommano quando due persone scrivono insieme

## 0.033
- Impostazioni più larghe e divise in sezioni: Backup e ripristino · Sincronizzazione e spazio condiviso · Ticket (link tracking, Excel, Anytype, Storico) · Registro e diagnostica (ora richiudibile come le altre)
- Sincronizzazione Firebase: pulsanti e testo a tutta larghezza, non più schiacciati
- ⚠️ Zona pericolosa: il Reset database ha una sezione sua
- "Dimensione dei dati": dopo il calcolo compare il pulsante ✕ Chiudi e Calcola diventa Ricalcola

## 0.032
- Spazio condiviso (Impostazioni › Sincronizzazione › 👥 Spazio condiviso): membri aggiunti per email, ruoli Amministratore e Utente, regole Firestore da incollare
- Si condividono singoli elementi (🔒/🤝 nel dettaglio) o intere raccolte di ticket (🤝 Condividi); il resto resta privato
- Se due persone modificano lo stesso elemento: per ogni campo vince l'ultima modifica; le note del diario si sommano
- L'Utente crea e modifica, l'amministratore elimina e toglie dalla condivisione
- Correzione: "Elimina filtrati" ora toglie i ticket anche dagli altri dispositivi

## 0.031
- Dashboard: blocchi raggruppati in "Scadenze" ed "Eventi e compleanni", sempre a righe piene (su telefono l'ultimo blocco dispari occupa tutta la riga)

## 0.030
- Diario dei ticket: ogni nota nuova registra ora e minuti e l'autore (nome in Impostazioni › Aspetto › Il tuo nome); le note importate restano con la sola data
- Campi "Done" e "OK" (serviti solo in Anytype) nascosti da ticket e tabella; si riattivano da ⚙️ Campi (interruttore "visibile")
- "Completato" spostato accanto a "Elimina ticket" (✅ Segna come completato / ↩️ Riapri ticket) con conferma, richiesta anche dalla casella in tabella

## 0.029
- Registro: nuova voce del menu (tolta dalle Impostazioni) con eventi filtrabili e ricercabili, ultime modifiche e diagnostica; rapporto da copiare o scaricare, senza chiavi né password
- Gli errori dell'app e le promesse non gestite finiscono da soli nel registro; messaggi ripetuti raggruppati; log da 500 voci; nuovo tipo "sync"
- Assistente AI: ora conosce compleanni, eventi e prossimi 30 giorni del calendario
- Logo più grande nel menu

## 0.028
- Calendario: vista mensile e prossimi 30 giorni con scadenze di ticket, note, idee e progetti, compleanni ed eventi liberi (ricorrenza annuale o mensile)
- Importazione compleanni da CSV (nome,data) senza doppioni; gli eventi si sincronizzano con Firebase
- Dashboard: blocchi "Eventi oggi" e "Eventi prossimi (30 gg)", cliccabili come gli altri
- Esportazione in Excel (.xlsx) di tutti i ticket, Live e Storico, con tutti i campi, un foglio per raccolta (Raccolte › Excel e Impostazioni › Backup e dati)

## 0.027
- Sincronizzazione Firebase: la configurazione del progetto (firebaseConfig) si incolla nelle Impostazioni e resta solo sul dispositivo; rimossa dal codice. Dopo l'aggiornamento serve ripetere l'accesso

## 0.026
- Sincronizzazione tra dispositivi con Firebase (Impostazioni › Backup e dati): accesso email/password, sincronizzazione automatica e manuale, vince la modifica più recente, cancellazioni propagate
- Si sincronizzano ticket, appunti, progetti, raccolte e link tracking; restano locali Storico, chat e chiavi API
- Dashboard: dimensione del Live su Firebase

## 0.025
- Statistiche: tempi di chiusura calcolati solo su date attendibili (chiusura in Groviglio o ultima voce del diario); andamento mensile corretto; la reimportazione da Anytype ricalcola le date di creazione
- Raccolte: nuova colonna "Ultima modifica"; l'ordinamento per colonna viene ricordato
- Tracking: link per vettore (Impostazioni › Link tracking) con numero cliccabile e pulsante "Apri tracking" nel ticket
- Rimossi i campi tecnici di Anytype (ID esadecimali, Source object, Import type) e non più importati
- Impostazioni: export/import cifrato (AES-256) di chiavi API e impostazioni locali; layout di "Dimensione dei dati" sistemato

## 0.024
- Nuova pagina Statistiche ticket (aperti/chiusi, tempo medio e mediana di chiusura, andamento mensile, età dei ticket aperti, distribuzione per campo)
- Ticket: data di chiusura registrata, campo "Assegnato a", immagini (compresse in WebP, anche incollando screenshot)
- Eliminando una voce di un campo (es. Tipo) si sceglie dove spostare i ticket che la usano
- Raccolte: "Elimina filtrati" con conferma; Storico: eliminazione definitiva
- L'import da Anytype non ricrea nel Live i ticket già archiviati e non cambia più la data di ultima modifica
- Compressione immagini migliorata (WebP, lato lungo 1600 px, sfondo bianco sui PNG trasparenti)
- Nuovo ticket: niente assistente AI finché non è creato; correzioni layout in Impostazioni e nella finestra ticket

## 0.023
- Storico locale (Impostazioni › Backup e dati): archivia i ticket chiusi non modificati da più di N giorni (standard 180), con anteprima, verifica e file di sicurezza; ricerca e "Riporta nel Live"
- Dashboard: riquadro Dati con peso del Live, dello Storico, spazio su Firebase (in arrivo) e avvisi
- Lo Storico resta solo su questo dispositivo (non incluso nell'export JSON)

## 0.022
- Assistente AI nel dettaglio di Note, Idee, Task, Progetti e Macroprogetti: vede solo l'elemento (progetto: tutto il progetto; macroprogetto: tutto l'albero)
- Etichette colorate: tavolozza di 8 colori al posto del cambio a rotazione (⚙️ Campi › clic sul pallino)

## 0.021
- Raccolte: vista Kanban (colonne per Stato o altro campo a scelta singola), drag & drop delle schede
- Elenco raggruppato per tipo, con sezioni comprimibili e contatori
- "Nuovo elemento": scelta in due sezioni (Ticket per raccolta / Appunti e progetti), senza tagli
- Mappa collegamenti: regioni colorate per tipo, hub più grandi, collegamenti curvi
- Assistente AI del ticket: il testo resta dentro il box
- Tolti dal menu i filtri per tipo (restano i filtri dentro l'Elenco)

## 0.020
- Ticket: assistente AI sul singolo ticket (riassumi, prossimo passo, bozza messaggio, domande libere; risposta copiabile o aggiungibile al diario)
- Chat AI: "Generale" rinominato "Conoscenza AI" (non cerca sul web)
- Raccolte: la barra di scorrimento verticale segue la pagina
- Menu ridotto: l'hamburger ora chiude davvero il menu anche col mouse sopra

## 0.019
- Menu laterale: si riduce alle sole icone (con descrizione al passaggio del mouse, si apre sopra al contenuto); l'icona hamburger è ora nel menu
- Raccolte: la tabella ticket usa tutta l'altezza, la barra verticale è in fondo alla pagina
- Font base più equilibrato (16px) e scritte piccole ingrandite, Impostazioni comprese
- Dashboard: filtro "Ticket" separato da "Task"

## 0.018
- Menu a sinistra diviso per aree (Oggi, Ticket, Appunti e progetti, Assistente) con icone nuove e distinte
- Tasto per mostrare/nascondere il menu (anche su PC, ricordato)
- Font Inter incluso nell'app (funziona offline) e dimensione predefinita più grande
- Ricerca in alto a sinistra: risultati su tutto, ticket compresi, da qualsiasi vista
- Box delle Impostazioni meno tondeggianti

## [0.017] – 2026-12-07

### ✨ Novità
- **Raccolte: colonne ridimensionabili** trascinando il bordo dell'intestazione (doppio clic = larghezza standard); le larghezze restano salvate per ogni raccolta.
- **Scorrimento orizzontale in alto e in basso** della tabella (sincronizzati), intestazione fissa e colonne “spunta + titolo” bloccate a sinistra: la tabella scorre dentro la pagina e la barra in basso è sempre raggiungibile.
- **Campo “Stato”** nelle raccolte da ticket (Aperto, In lavorazione, StandBy, In attesa cliente): per filtrare e ordinare. La chiusura resta la spunta “Completato”. Aggiunto da solo alle raccolte esistenti, dopo Priorità.
- **⚙️ Campi → cambio del tipo di un campo** (es. Etichette → Testo, Selezione → Etichette, Testo → Data…), con conversione dei valori già inseriti e conferma.
- **Impostazioni → Backup & Dati → Dimensione dei dati**: peso di ticket (aperti/chiusi), diario, appunti, immagini, chat e impostazioni, spazio usato dal browser e quanti ticket chiusi sono candidati allo storico (oltre 90 giorni / oltre 1 anno). Serve a pianificare Firebase e l'archiviazione.

## [0.016] – 2026-12-07

### 🐛 Fix
- **Ticket chiusi/aperti sbagliati dopo l'import**: non si indovina più dal nome. Nella finestra di import scegli tu la casella che significa “chiuso” (es. “OK?”), con il conteggio in diretta; la scelta viene ricordata.
- **Priorità doppie** (Low/Medium/High/Now accanto a Bassa/Media/Alta): ora c'è un solo elenco (Bassa, Media, Alta, Urgente). Vale per i prossimi import e per i dati già presenti (si uniscono da soli aprendo Raccolte).

### ✨ Novità
- **Import che aggiorna**: i ticket già presenti (stesso id di Anytype) vengono sovrascritti con i dati di Anytype, diario compreso; quelli creati solo in Groviglio non vengono toccati. Il riepilogo dice quanti sono nuovi e quanti aggiornati.
- Scheda ticket più grande (3 colonne di campi), campi di testo e diario che crescono in altezza col contenuto.
- Eliminare una voce del diario ora chiede conferma.

## [0.015] – 2026-12-07

### ✨ Novità
- **Raccolte → ☰ Colonne**: le colonne si possono ordinare con le frecce ▲▼ oltre ad accenderle/spegnerle; la scelta si salva da sola per ogni raccolta. I campi creati da un import compaiono subito come colonne.
- Import Anytype: lo spazio da esportare si sceglie **per nome** (es. “Porrini”) invece che per numero.

### 🐛 Fix
- Script Anytype: la lettura dell'elenco prosegue finché trova oggetti nuovi, senza dipendere dai flag di paginazione (l'export poteva fermarsi prima), e scrive quanti oggetti ha trovato.

## [0.014] – 2026-12-07

### ✨ Novità
- Import Anytype: campo **“Importa solo gli oggetti che contengono questo testo”** (cerca in titolo, valori delle proprietà e corpo) e conteggio in diretta di quanti oggetti verranno importati, quanti aperti e quanti chiusi.
- Il tipo “task” di Anytype viene proposto di default verso la prima Raccolta.

## [0.013] – 2026-12-07

### ✨ Novità
- **Import Anytype da file con l'API v2**: le chiavi create da Anytype sono sempre limitate agli spazi scelti e l'API v1 le rifiuta (“v1_not_available_for_scoped_keys”). Lo script ora usa la v2 (`/v2/spaces/…`) e l'import accetta sia il formato v1 sia quello v2 (proprietà come elenco o come mappa chiave→valore, corpo in Markdown). Il collegamento diretto resta sulla v1 e, con una chiave limitata, rimanda all'import da file.

## [0.012] – 2026-12-07

### 🐛 Fix
- Import Anytype: una chiave API **limitata a uno spazio** viene rifiutata dall'API v1 (“v1_not_available_for_scoped_keys”). Ora Groviglio lo riconosce e spiega di creare una chiave con accesso a tutti gli spazi.
- Script PowerShell racchiuso in un blocco `try/catch`: se c'è un errore si ferma, lo mostra in chiaro e **non crea più un file vuoto**.

## [0.011] – 2026-12-07

### 🐛 Fix
- Import Anytype da file: lo script ora gestisce anche le risposte dell'API in cui l'oggetto non è avvolto in `object` (prima il file poteva contenere solo voci vuote → “Il file non contiene oggetti”). L'import accetta più varianti di formato e, se il file è inutilizzabile, dice quante voci contiene e quali campi hanno.

## [0.010] – 2026-12-07

### 🐛 Fix
- **Banner “Aggiornamento disponibile” che ricompariva anche con l'ultima versione**: ora il banner compare solo se la versione online è diversa da quella installata (un service worker in attesa non basta più). Il messaggio indica le due versioni e il motivo è scritto nel Log eventi.
- Script di import Anytype: aggiunta una riga vuota finale perché PowerShell esegua subito il blocco incollato; spiegato cosa fare se resta il prompt `>>`.

### ✏️ Modifiche
- Logo, nome e sottotitolo in alto a sinistra più grandi.
- Il testo di `version.json` ora descrive davvero ogni rilascio.

## [0.009] – 2026-12-07

### ✨ Novità
- **Import Anytype da file** (alternativa al collegamento diretto, che il browser o Anytype possono bloccare): Groviglio prepara uno script PowerShell con la tua chiave, lo incolli in PowerShell sul PC e ottieni `anytype-export.json` sul Desktop, che poi scegli nella finestra di import. Stessa mappatura di campi e diario, stessa protezione dai doppioni.

## [0.008] – 2026-12-07

### 🐛 Fix
- **Import Anytype (errore 503 “Offline – risorsa non disponibile”)**: il service worker intercettava anche le chiamate verso altri siti e, quando fallivano, rispondeva lui con un finto 503. Ora lascia passare direttamente tutto ciò che non è di Groviglio (Anytype, Ollama/LM Studio locale, API Claude/Gemini/OpenAI/Groq) e le richieste non GET. Riguarda anche Groq e Ollama, che potevano essere colpiti dallo stesso problema.

### ✏️ Modifiche
- Sottotitolo cambiato da “Appunti a Grafo” a **“Il tuo secondo cervello”**.

## [0.007] – 2026-12-07

### 🐛 Fix
- Import Anytype: se l'API risponde con errore (es. 503) provo automaticamente le versioni precedenti dell'API e nel messaggio mostro quale chiamata è fallita e cosa ha risposto Anytype.

## [0.006] – 2026-12-07

### ✨ Novità
- **Import da Anytype** tramite la sua API locale (Impostazioni → Backup & Dati e pulsante “⬇️ Anytype” in Raccolte). Scegli lo spazio e dove mettere ogni tipo di oggetto (Note, Idee, Progetti, Task o una Raccolta).
- Le proprietà di Anytype diventano campi della raccolta (creati se mancano, con le voci colorate); le righe “gg/mm/aaaa - testo” diventano voci del diario.
- Import idempotente: ogni elemento tiene l'id di Anytype, rilanciarlo non crea doppioni.
- Indirizzo e chiave API di Anytype restano su questo dispositivo (non entrano nel backup).

### 🐛 Fix
- **I ticket delle Raccolte non venivano inclusi nell'export/backup JSON** (introdotto nella 0.004): ora ci sono.

## [0.005] – 2026-12-07

### 🔧 Modifiche
- Menu: **Raccolte** ora si trova subito sotto Dashboard.

## [0.004] – 2026-12-07

### ✨ Novità
- **Raccolte**: nuova voce di menu con elenchi di ticket a tabella e campi personalizzati (testo, testo lungo, data, selezione colorata, etichette multiple, casella, link).
- Schede **Aperti / Completati / Tutti**, ricerca, ordinamento cliccando le intestazioni, colonne a scelta, modifica diretta nelle celle (le voci nuove si creano scrivendo).
- Scheda ticket con **diario datato** e pulsante "+ aggiornamento".
- Gestione di campi e raccolte (aggiungi, rinomina, elimina, colori delle voci). Modello iniziale "Ticket" (Tipo, Priorità, Sito, Ingaggio, Persona, Vettore, Tracking, Entro il, Descrizione).
- La **Dashboard** include i ticket aperti: il campo "Entro il" ne determina la scadenza.
- I ticket non compaiono in Elenco, Grafo, Albero e Tabella.

## [0.003] – 2026-12-07

### 🐛 Fix
- **Banner di aggiornamento che tornava dopo "Aggiorna"**: il service worker scaricava i file nuovi passando dalla cache del browser, che per GitHub Pages può restare vecchia fino a 10 minuti. La nuova versione conteneva quindi codice della precedente e la versione non cambiava. Ora il download salta quella cache.
- Il pulsante "Aggiorna" aspetta fino a 8 secondi che il nuovo service worker sia pronto prima di ricaricare.

### ✨ Novità
- Versione dell'app visibile in alto a destra.

---

## [0.002] – 2026-12-07

### ✨ Nuove funzionalità
- **Dashboard scadenze**, ora schermata iniziale: blocchi Scaduti, Oggi, Prossimi 7 giorni, Più avanti e Task senza data. Un clic sul blocco mostra l'elenco, un clic su una riga apre l'elemento. Filtri per tipo (task, progetti, macroprogetti, note, idee).
- Gli elementi completati non compaiono; i blocchi Scaduti e Oggi hanno l'alone pulsante quando contengono qualcosa.
- Su telefono la prima voce della barra in basso è "Scadenze".

---

## [0.001] – 2026-12-07

Da questa versione la numerazione riparte da 0.001 e sale di 1 a ogni rilascio (0.002, 0.003...). Il banner di aggiornamento compare quando la versione online è diversa da quella installata.

### 🐛 Fix
- Schede dell'elenco: tolta la barra colorata laterale.
- Impostazioni: righe con chiave, modello e pulsanti ora su due livelli, senza colonne strette.

### Contiene anche il lavoro della ex 1.3.0


### ✨ Nuove funzionalità
- **Tema Bee** (chiaro e scuro) al posto di Dark/Light/Dracula: accento giallo, testo scuro sul giallo. Chi aveva Dracula passa al tema scuro.
- **Groq (gratis)** come nuovo provider AI.
- **AI locale** (Ollama / LM Studio): solo sul dispositivo dove gira, indirizzo non incluso nel backup.
- **Aggiorna modelli**: ogni provider chiede l'elenco dei modelli disponibili con la tua chiave e lo ricorda anche offline.
- **Test connessione** per ogni provider, con il modello in uso.
- Modelli predefiniti aggiornati: Claude Sonnet 5.5, Gemini 3.6 Flash, ChatGPT gpt-6-luna, Groq llama-3.3-70b-versatile.
- Help: spiegazione di Groq e Ollama.

### 🐛 Fix
- Barra laterale: i pulsanti "Filtra per tipo" risultavano tutti evidenziati insieme.

### 🔧 Tecnico
- Nuovo `js/providers.js`: registro unico dei provider (chiamate, modelli, test).
- Grafo: colori letti dal tema e ricolorati al cambio tema.
- `tools/precheck.mjs`: controllo prima del rilascio (sintassi, import/export, versioni allineate, asset del service worker).
- Le chiavi API, l'indirizzo locale e gli elenchi modelli non vengono mai esportati.

---

## [1.0.2] – 2025-01-03

### 🐛 Fix
- **Aggiornamento automatico senza consenso**: il SW chiamava `skipWaiting()` all'install e `controllerchange` ricaricava la pagina automaticamente. Ora il nuovo SW resta in stato "waiting" finché l'utente preme "Aggiorna" nel banner.
- **CSS mobile**: fix chip filtri che traboccavano, backup banner riposizionato, spaziature touch ottimizzate, safe area iPhone corretta.

### ✨ Nuove funzionalità
- **Log eventi** (250 voci): traccia tutte le azioni dell'app in Impostazioni
- **Ultime 10 modifiche**: accesso rapido agli elementi recentemente modificati
- **logger.js**: nuovo modulo dedicato a log e storia modifiche

### 🔧 Tecnico
- `sw.js`: rimosso `skipWaiting()` da install; aggiunto solo su messaggio esplicito `SKIP_WAITING`
- `app.js`: rimosso listener `controllerchange` con auto-reload
- `updater.js`: aggiornamento corretto — banner → utente clicca → SW aggiornato → reload
- `ui.js`: integrato `logModifica()` su crea/modifica/elimina

---

## [1.0.1] – 2025-01-02

### 🐛 Fix
- Primo tentativo fix CSS mobile (incompleto — risolto in 1.0.2)

---

## [1.0.0] – 2025-01-01

### 🎉 Prima versione beta

- PWA offline-first installabile su Android/iOS/PC
- Vista Elenco con filtri per tipo, priorità, tag
- Vista Grafo con Cytoscape.js (hover, focus mode, pannello nodo)
- Modal Crea/Modifica con editor Markdown, tag, priorità, immagini, collegamenti
- Chat AI multi-provider: Claude, Gemini, ChatGPT (API key utente)
- IndexedDB: CRUD completo, ricerca, filtri
- Export/Import JSON con merge intelligente
- Backup automatico con notifica banner
- Controllo aggiornamenti da GitHub via version.json
- 3 temi: Dark (default), Light, Dracula
- Font size 1X / 2X
- Service Worker Cache-First
- Deploy automatico su GitHub Pages via Actions

---

## Template per prossime versioni

```
## [X.Y.Z] – YYYY-MM-DD

### 🐛 Fix
-

### ✨ Nuove funzionalità
-

### 🔧 Tecnico
-

### ⚠️ Breaking changes
-
```

---

## [1.0.3] – 2025-01-04

### 🐛 Fix
- **Gemini**: aggiornato modello da `gemini-2.0-flash-exp` (deprecato) a `gemini-2.5-flash`
- **stato "null"**: il campo stato veniva salvato come stringa `"null"` invece di `null` per le Note

### ✨ Nuove funzionalità
- **Test connessione AI**: pulsante "🔌 Testa connessioni" nelle Impostazioni → verifica Claude, Gemini, ChatGPT con risposta in tempo reale
- Salvataggio automatico delle chiavi prima del test

### 🔧 Tecnico
- `js/ai.js`: modello Gemini aggiornato + funzioni `testaConnessioni()`, `_testaClaude()`, `_testaGemini()`, `_testaChatGPT()`
- `js/ui.js`: integrato pulsante test con spinner e risultati colorati; fix salvataggio stato

---

## [1.0.4] – 2025-01-05

### 🐛 Fix
- **Gemini**: modello aggiornato a `gemini-2.0-flash` (GA, disponibile a tutti)
- **Errori AI**: ora tracciati nel log eventi con tipo `errore`

### ✨ Nuove funzionalità
- **Banner aggiornamento live**: usa Page Visibility API + evento `online` → il banner appare anche senza riavviare l'app, con minimo 5 min tra un check e l'altro
- **Log eventi compatto**: tabella densa con icona, tipo colorato, messaggio, timestamp
- **Copia log**: pulsante "📋 Copia tutto" copia il log come testo negli appunti
- **Ultime modifiche a 250**: da 10 a 250, con badge colorati NUOVO/MOD/ELIMINATO
- **Toolbar Markdown**: 11 bottoni (Grassetto, Corsivo, H1, H2, Lista, Lista num., Checklist, Codice, Link, Citazione, ?)
- **Cheatsheet Markdown**: pannello collassabile con guida rapida per chi non conosce Markdown

### 🔧 Tecnico
- `updater.js`: aggiunto listener `visibilitychange` e `online`
- `logger.js`: render tabellare compatto, `logComeTesto()`, debounce persistenza, MAX_MOD=250
- `ai.js`: errori catchati e loggati con `log(...,'errore')`

---

## [1.0.5] – 2025-01-06

### ✨ Nuove funzionalità
- **Pulsante ✨ AI nell'editor Markdown**: apre un panel inline con:
  - Testo precompilato dall'editor (modificabile)
  - Campo istruzioni aggiuntive opzionale (es. "aggiungi titoli", "formatta come lista")
  - Indicatore provider attivo con avatar e stato chiave
  - Anteprima doppia: raw Markdown + rendering visuale
  - Azioni: ✅ Sostituisci / ➕ Aggiungi in fondo / 🔄 Rigenera / ✕ Annulla
- Errori AI nel panel loggati in log eventi con tipo `errore`

### 🔧 Tecnico
- `js/ai.js`: `formattaInMarkdown(testo, istruzioni, provider)` + `getProviderStatus()`
- `js/ui.js`: listener completo AI panel, gestione stati loading/error/success
- `css/app.css`: animazione panel, stili raw/preview, responsive mobile

---

## [1.0.6] – 2025-01-07

### 🐛 Fix critico
- **Note duplicate al salvataggio**: ogni apertura del modal aggiungeva un nuovo listener sul bottone Salva senza rimuovere quello precedente. Al 3° salvataggio → 3 note create simultaneamente.
  - **Soluzione 1**: clonazione del bottone Salva ad ogni apertura modal → elimina tutti i listener accumulati
  - **Soluzione 2**: guard `_staSalvando` anti-doppio-click → se il salvataggio è già in corso, i click successivi vengono ignorati
  - **Soluzione 3**: bottone disabilitato durante il salvataggio con feedback "⏳ Salvataggio…"
- Errori di salvataggio ora loggati nel log eventi

### 🔧 Tecnico aggiunto in REGOLE_ORO
- Mai aggiungere `addEventListener` su elementi DOM persistenti senza prima rimuovere i listener precedenti
- Usare sempre `cloneNode(true) + replaceChild` per reset listener su bottoni riutilizzati

---

## [1.1.0] – 2025-01-08

### ✨ Nuove funzionalità
- **Gerarchia elementi**: campo `parentId` su ogni elemento. Struttura: Macroprogetto → Progetto → Nota/Task/Idea
- **Vista Albero**: albero collassabile con drag & drop per spostare elementi, azioni rapide per tipo
- **Vista Tabella**: colonne Macroprogetto / Progetto / Titolo / Tipo / Priorità / Stato / Scadenza, ordinabile
- **Icon Picker**: 60+ emoji in 6 categorie (Lavoro, Progetto, Idee, Task, Natura, Personale) per personalizzare ogni elemento
- **Selettore Genitore**: campo "Genitore" nel form crea/modifica con ricerca e selezione
- **Breadcrumb in card**: le card mostrano il padre (es. "📁 Channel Engine ›")
- **Import .md**: bottone 📂 nella toolbar Markdown per importare file .md locali
- **Grafo migliorato**: archi gerarchici (solidi blu) distinti da collegamenti liberi (tratteggiati grigi)

### 🐛 Fix
- **Gemini**: tornato a `gemini-2.5-flash` (stesso modello che funziona in Amici FC)

### 🔧 Tecnico
- `db.js`: DB_VERSION → 2, indice `parentId`, `creaElemento` + `buildAlbero()`, `getElementiFigli()`
- `js/tree.js`: nuovo modulo vista albero con drag & drop
- `js/tableview.js`: nuovo modulo vista tabella ordinabile/filtrabile
- `js/icons.js`: libreria icone emoji con picker interattivo
- `ui.js`: integra tree, table, icon picker, parent selector, import .md, breadcrumb card
- `graph.js`: edge type `gerarchia` vs `libero` con stili distinti

### 📋 Aggiornamento REGOLE_ORO
- Mai aggiungere addEventListener su elementi DOM persistenti senza reset preventivo
- Per gerarchie in IndexedDB usare Adjacency List (parentId) — max 3 livelli in beta
