/* ============================================================
   Groviglio – backupcompleto.js (0.043)
   Il backup contiene TUTTO quello che c'è nell'app, non solo il Live:
   • elementi (ticket, task, progetti, note, idee, eventi) con immagini, diari, checklist, commenti, collegamenti
   • impostazioni (raccolte e campi, campi dei task, link tracking, preferiti, …) e chat
   • Storico (ticket archiviati)         → chiave "storico"
   • Cestino (elementi eliminati)        → chiave "cestino"
   Restano fuori solo, di proposito: le chiavi API (hanno il loro export cifrato) e dati che esistono solo su questo
   dispositivo (Recenti, stato della sincronizzazione). I file vecchi senza "storico"/"cestino" si importano lo stesso.
   ============================================================ */
import { esportaDB, importaDB } from './db.js';
import { elencoStorico, importaStorico } from './storico.js';
import { elencoCestino, importaCestino } from './cestino.js';

export async function esportaCompleto() {
  const d = await esportaDB();
  d.version = '1.2.0';
  d.storico = await elencoStorico();
  d.cestino = await elencoCestino();
  return d;
}

export async function importaCompleto(dati) {
  const stats = await importaDB(dati);
  stats.storico = Array.isArray(dati.storico) ? await importaStorico(dati.storico) : 0;
  stats.cestino = Array.isArray(dati.cestino) ? await importaCestino(dati.cestino) : 0;
  return stats;
}
