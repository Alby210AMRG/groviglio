/* ============================================================
   Groviglio – anytype.js
   Import da Anytype tramite la sua API locale (solo dal PC su cui Anytype è aperto).
   - L'URL e la chiave API si salvano come le altre chiavi (anytypeUrl, apiKeyAnytype):
     restano su questo dispositivo e NON entrano nel backup JSON.
   - Import "idempotente": ogni elemento tiene l'id originale di Anytype, quindi
     rilanciare l'import non crea doppioni (quelli già presenti vengono saltati).
   - Le righe del corpo "gg/mm/aaaa - testo" diventano voci del diario.
   ============================================================ */

import { getImpostazione, setImpostazione, getElemento, creaElemento, aggiornaElemento, getElementiTutti } from './db.js';
import { log } from './logger.js';

const URL_DEFAULT = 'http://127.0.0.1:31009';
const VERSIONE_API = '2025-11-08';
const PALETTE = 8;
const uid = () => crypto.randomUUID();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Proprietà di sistema di Anytype: non sono campi del ticket */
const PROP_SISTEMA = new Set([
  'name', 'id', 'type', 'created_date', 'last_modified_date', 'last_opened_date', 'added_date',
  'creator', 'last_modified_by', 'links', 'backlinks', 'icon', 'cover', 'source', 'layout',
  'is_archived', 'archived', 'etag', 'blocks', 'is_favorite', 'is_hidden', 'is_deleted', 'resolved_layout', 'size_in_bytes',
]);

/** Proprietà tecniche di Anytype (ID esadecimali, “Source object”, “Import type”…): non sono campi del ticket */
export const campoTecnico = nome => /^[0-9a-f]{24}$/i.test(String(nome || '').trim()) || /^(source object|import type)$/i.test(String(nome || '').trim());

/* ─── Chiamate all'API ────────────────────────────────────── */
export class ErroreAnytype extends Error {
  constructor(msg, tipo) { super(msg); this.tipo = tipo; }
}

const MSG_CHIAVE_LIMITATA = 'Le chiavi create da Anytype sono limitate agli spazi scelti e l\'API v1 (usata dal collegamento diretto) non le accetta. Usa “Importa da file”, che utilizza l\'API v2.';

/* Versioni dell'API da provare, dalla più recente. Si ricorda l'ultima che ha funzionato. */
const VERSIONI = [VERSIONE_API, '2025-05-20', null];
let _versioneOk = null;

async function chiama(base, chiave, percorso) {
  const tentativi = _versioneOk !== undefined && _versioneOk !== null ? [_versioneOk] : VERSIONI;
  let ultimo = null;
  for (const ver of tentativi) {
    let r;
    try {
      const headers = { Authorization: `Bearer ${chiave}` };
      if (ver) headers['Anytype-Version'] = ver;
      r = await fetch(base.replace(/\/$/, '') + percorso, { headers });
    } catch (e) {
      throw new ErroreAnytype('Impossibile raggiungere Anytype.', 'rete');
    }
    if (r.ok) { _versioneOk = ver; return r.json(); }

    let corpo = ''; try { corpo = (await r.text()).slice(0, 300); } catch (_) { /* ignora */ }
    if (r.status === 401 || r.status === 403) {
      if (corpo.toLowerCase().includes('origin')) throw new ErroreAnytype('Anytype rifiuta questo sito (origine non autorizzata).', 'origine');
      if (corpo.toLowerCase().includes('scoped')) throw new ErroreAnytype(MSG_CHIAVE_LIMITATA, 'chiave');
      throw new ErroreAnytype('Chiave API non valida o revocata.', 'chiave');
    }
    // 503/400/404/406: può dipendere dalla versione dell'API richiesta → provo la successiva
    ultimo = new ErroreAnytype(
      `Anytype ha risposto con errore ${r.status} a ${percorso.split('?')[0]} (versione API ${ver || 'nessuna'}).${corpo ? ' Dettaglio: ' + corpo : ''}`, 'http');
  }
  throw ultimo;
}

/** Scorre tutte le pagine di una lista (limit/offset) */
async function tutte(base, chiave, percorso) {
  const out = []; let offset = 0;
  for (;;) {
    const sep = percorso.includes('?') ? '&' : '?';
    const j = await chiama(base, chiave, `${percorso}${sep}limit=100&offset=${offset}`);
    const dati = j.data || [];
    out.push(...dati);
    if (!j.pagination?.has_more || !dati.length) break;
    offset += dati.length;
  }
  return out;
}

/* ─── Lettura dei valori delle proprietà ──────────────────── */
export function valoreProp(p) {
  if (!p) return null;
  switch (p.format) {
    case 'text':         return p.text ?? null;
    case 'number':       return p.number ?? null;
    case 'select':       return nomeDa(p.select);
    case 'multi_select': return (p.multi_select || []).map(nomeDa).filter(Boolean);
    case 'date':         return p.date ? String(p.date).slice(0, 10) : null;
    case 'checkbox':     return !!p.checkbox;
    case 'url':          return p.url ?? null;
    case 'email':        return p.email ?? null;
    case 'phone':        return p.phone ?? null;
    default:             return undefined;      // oggetti, file: non importati
  }
}
const vuoto = v => v == null || v === '' || (Array.isArray(v) && !v.length);

const normalizza = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/* ─── Normalizzazione: l'API v2 non ha lo stesso formato della v1 ─ */
const FORMATI = ['text', 'number', 'select', 'multi_select', 'date', 'checkbox', 'url', 'email', 'phone'];
const nomeDa = x => (x == null) ? null : (typeof x === 'string' ? x : (x.name ?? x.label ?? x.key ?? x.id ?? null));
const bella = k => { const t = String(k).replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };

function inferisciProp(key, val) {
  const p = { key, name: bella(key) };
  if (typeof val === 'boolean') { p.format = 'checkbox'; p.checkbox = val; }
  else if (typeof val === 'number') { p.format = 'number'; p.number = val; }
  else if (Array.isArray(val)) { p.format = 'multi_select'; p.multi_select = val.map(x => ({ name: nomeDa(x) })).filter(x => x.name); }
  else if (val && typeof val === 'object') { p.format = 'select'; p.select = { name: nomeDa(val) }; }
  else if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(val)) { p.format = 'date'; p.date = val; }
  else if (typeof val === 'string' && /^https?:\/\//.test(val)) { p.format = 'url'; p.url = val; }
  else { p.format = 'text'; p.text = val == null ? null : String(val); }
  return p;
}

/** Porta le proprietà (array stile v1 oppure mappa chiave→valore stile v2) al formato interno */
export function normalizzaProprieta(props) {
  if (!props) return [];
  if (!Array.isArray(props)) return Object.entries(props).filter(([, v]) => v != null).map(([k, v]) => inferisciProp(k, v));
  return props.filter(Boolean).map(p => {
    const key = p.key || p.id || p.name;
    const f = p.format || FORMATI.find(x => p[x] !== undefined);
    if (f && p[f] !== undefined) return { ...p, key, name: (p.name && p.name !== key) ? p.name : bella(key), format: f };
    if (p.value !== undefined) { const q = inferisciProp(key, p.value); if (p.name && p.name !== key) q.name = p.name; return q; }
    return { ...p, key, name: p.name || bella(key), format: f };
  });
}

function estraiMarkdown(md) {
  if (md == null) return '';
  const t = String(md).trim();
  if (t.startsWith('{')) { try { const j = JSON.parse(t); return j.markdown ?? j.md ?? j.content ?? j.body ?? ''; } catch (_) { /* è testo */ } }
  return String(md);
}

/** Qualsiasi voce del file (v1, v2, avvolta in {object}) → oggetto interno */
export function normalizzaOggetto(e) {
  if (!e || typeof e !== 'object') return null;
  if (e.object) e = e.object;
  const comp = e.completo ? (e.completo.object || e.completo) : null;
  const base = comp ? { ...(e.riga || {}), ...comp } : (e.riga ? { ...e.riga } : { ...e });
  const t = base.type;
  const tipo = (t && typeof t === 'object') ? { key: t.key || t.id || '?', name: t.name || t.key || '?' }
             : (typeof t === 'string' ? { key: t, name: t } : { key: '?', name: 'Senza tipo' });
  return {
    ...base,
    id: base.id || e.id,
    name: base.name || base.title || '',
    type: tipo,
    archived: !!(base.archived || base.is_archived),
    properties: normalizzaProprieta(base.properties || base.details),
    markdown: e.md != null ? estraiMarkdown(e.md) : (base.markdown || ''),
  };
}

/* ─── Corpo → descrizione + diario ────────────────────────── */
/** Righe "gg/mm/aaaa - testo" → voci di diario; le righe senza data che seguono
 *  una voce ne sono la continuazione; quelle prima della prima data sono la descrizione. */
export function analizzaCorpo(md) {
  const diario = []; const descr = [];
  const re = /^\s*(?:[-*]\s+)?(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s*[-–—:]\s*(.*)$/;
  for (const riga of String(md || '').split(/\r?\n/)) {
    const m = riga.match(re);
    if (m) {
      let [, g, me, a, testo] = m;
      if (a.length === 2) a = '20' + a;
      const data = `${a}-${me.padStart(2, '0')}-${g.padStart(2, '0')}`;
      diario.push({ id: uid(), data, testo: testo.trim(), creato: new Date().toISOString() });
    } else if (diario.length && riga.trim()) {
      diario[diario.length - 1].testo += '\n' + riga.trim();
    } else if (!diario.length) {
      descr.push(riga);
    }
  }
  return { diario, descrizione: descr.join('\n').trim() };
}

/* ─── Raccolte: abbinamento delle proprietà ai campi ──────── */
const TIPO_DA_FORMATO = { select: 'selezione', multi_select: 'etichette', date: 'data', checkbox: 'casella', url: 'link' };
const ALIAS = { entro: /^(entro il|scadenza|data scadenza|due date|due)$/ };

function trovaCampo(r, nome) {
  const n = normalizza(nome);
  let c = r.campi.find(x => normalizza(x.nome) === n);
  if (!c && ALIAS.entro.test(n)) c = r.campi.find(x => x.scadenza);
  return c;
}

/* Priorità: in Anytype sono in inglese (Low/Medium/High/Now). In Groviglio c'è UN solo elenco,
   quindi le voci equivalenti si fondono in Bassa / Media / Alta / Urgente. */
const SIN_PRIORITA = { low: 'Bassa', medium: 'Media', high: 'Alta', now: 'Urgente', bassa: 'Bassa', media: 'Media', alta: 'Alta', urgente: 'Urgente' };
const COLORE_PRIORITA = { Bassa: 4, Media: 3, Alta: 1, Urgente: 7 };
const èPriorita = c => normalizza(c.nome) === 'priorita';

function idOpzione(c, label) {
  let l = String(label);
  let colore = c.opzioni.length % PALETTE;
  if (èPriorita(c) && SIN_PRIORITA[l.toLowerCase().trim()]) { l = SIN_PRIORITA[l.toLowerCase().trim()]; colore = COLORE_PRIORITA[l]; }
  let o = c.opzioni.find(x => x.label.toLowerCase() === l.toLowerCase());
  if (!o) { o = { id: uid(), label: l, colore }; c.opzioni.push(o); }
  return o.id;
}

/** Unisce le priorità doppie già presenti (Low/Medium/High/Now → Bassa/Media/Alta/Urgente)
 *  nei ticket e nell'elenco delle voci. Si può rilanciare senza danni. */
export async function unificaPriorita() {
  const raccolte = (await getImpostazione('raccolte', [])) || [];
  if (!raccolte.length) return 0;
  const tutti = await getElementiTutti();
  let cambiati = 0, defs = false;
  for (const r of raccolte) {
    const c = r.campi.find(x => èPriorita(x) && x.tipo === 'selezione');
    if (!c) continue;
    const doppie = c.opzioni.filter(o => { const g = SIN_PRIORITA[o.label.toLowerCase().trim()]; return g && g !== o.label; });
    for (const o of doppie) {
      const target = idOpzione(c, o.label);
      for (const t of tutti) {
        if (t.raccoltaId === r.id && t.campi?.[c.id] === o.id) { await aggiornaElemento(t.id, { campi: { ...t.campi, [c.id]: target } }); cambiati++; }
      }
      c.opzioni = c.opzioni.filter(x => x.id !== o.id);
      defs = true;
    }
  }
  if (defs) await setImpostazione('raccolte', raccolte);
  return cambiati;
}

const RE_CHIUSO = /(chius|complet|fatt|risolt|done|closed)/i;

/** Tutto il testo di un oggetto (titolo, valori delle proprietà, corpo): serve al filtro “solo se contiene…” */
export function testoOggetto(o) {
  const v = (o.properties || []).map(p => { const x = valoreProp(p); return Array.isArray(x) ? x.join(' ') : (x == null || x === undefined ? '' : String(x)); });
  return [o.name, ...v, o.markdown].join(' \n ').toLowerCase();
}

/** Un ticket è chiuso quando la casella scelta dall'utente (es. “OK?”) è spuntata. Nessuna ipotesi sui nomi. */
export function chiusoAnytype(o, chiaveChiuso) {
  if (!chiaveChiuso) return false;
  return (o.properties || []).some(p => p.format === 'checkbox' && p.key === chiaveChiuso && valoreProp(p) === true);
}

/** Caselle (checkbox) trovate negli oggetti: candidate a indicare “chiuso” */
export function caselleCandidate(oggetti) {
  const m = new Map();
  for (const o of oggetti) for (const p of o.properties || []) {
    if (p.format !== 'checkbox' || PROP_SISTEMA.has(p.key)) continue;
    const e = m.get(p.key) || { key: p.key, nome: p.name || p.key, veri: 0 };
    if (valoreProp(p) === true) e.veri++;
    m.set(p.key, e);
  }
  return [...m.values()];
}

/** Costruisce i dati del ticket dal documento Anytype */
export function costruisciTicket(ogg, r, md, chiaveChiuso) {
  const campi = {}; const completato = chiusoAnytype(ogg, chiaveChiuso); let scadenza = null;
  const nuoviCampi = [];

  for (const p of ogg.properties || []) {
    if (PROP_SISTEMA.has(p.key) || campoTecnico(p.name || p.key) || campoTecnico(p.key)) continue;
    const v = valoreProp(p);
    if (v === undefined || vuoto(v)) continue;
    const nome = p.name || p.key;
    if (chiaveChiuso && p.key === chiaveChiuso) continue;     // è il “chiuso”: non diventa un campo

    let c = trovaCampo(r, nome);
    if (!c) {
      c = { id: uid(), nome, tipo: TIPO_DA_FORMATO[p.format] || (p.format === 'text' && String(v).length > 120 ? 'lungo' : 'testo') };
      if (c.tipo === 'selezione' || c.tipo === 'etichette') c.opzioni = [];
      if (c.tipo === 'data' && /entro|scad|due/i.test(nome) && !r.campi.some(x => x.scadenza)) c.scadenza = true;
      r.campi.push(c); nuoviCampi.push(c);
    }
    let val;
    switch (c.tipo) {
      case 'selezione': val = idOpzione(c, Array.isArray(v) ? v[0] : v); break;
      case 'etichette': val = (Array.isArray(v) ? v : [v]).map(x => idOpzione(c, x)); break;
      case 'data':      val = typeof v === 'string' ? v.slice(0, 10) : null; break;
      case 'casella':   val = !!v; break;
      default:          val = Array.isArray(v) ? v.join(', ') : String(v);
    }
    campi[c.id] = val;
    if (c.scadenza && val) scadenza = val;
  }

  // Corpo del documento: descrizione + diario
  const { diario, descrizione } = analizzaCorpo(md);
  const cd = r.campi.find(x => x.tipo === 'lungo' && /descr/i.test(x.nome));
  if (cd && descrizione && !campi[cd.id]) campi[cd.id] = descrizione;

  return { campi, diario, completato, scadenza, nuoviCampi };
}

/* ─── Script di riserva (PowerShell) ──────────────────────────
   Legge Anytype dal PC e salva anytype-export.json sul Desktop. Si incolla nella finestra
   PowerShell (nessun problema di permessi di esecuzione). La chiave resta sul PC. */
const SCRIPT_MODELLO = `try {
  $ErrorActionPreference = 'Stop'
  $base = 'http://127.0.0.1:31009'
  $key = '@@CHIAVE@@'
  function Leggi($percorso, [switch]$Testo) {
    $h = @{ Authorization = "Bearer $key" }
    $r = Invoke-WebRequest -UseBasicParsing -Uri ($base + $percorso) -Headers $h
    $t = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
    if ($Testo) { return $t }
    return ($t | ConvertFrom-Json)
  }
  function Elenco($j) {
    foreach ($c in 'data', 'objects', 'spaces', 'items') { if ($j.$c) { return @($j.$c) } }
    return @()
  }
  $spazi = Elenco (Leggi '/v2/spaces')
  if ($spazi.Count -eq 0) { throw 'Anytype non ha restituito nessuno spazio (controlla i permessi della chiave).' }
  for ($i = 0; $i -lt $spazi.Count; $i++) { Write-Host ("[{0}] {1}" -f ($i + 1), $spazi[$i].name) }
  $nome = '@@SPAZIO@@'
  $spazio = $null
  foreach ($sp in $spazi) { if ($sp.name -eq $nome) { $spazio = $sp; break } }
  if (-not $spazio) { foreach ($sp in $spazi) { if ($sp.name -like ('*' + $nome + '*')) { $spazio = $sp; break } } }
  if (-not $spazio) { throw ("Nessuno spazio si chiama '" + $nome + "'. Spazi disponibili: " + (($spazi | ForEach-Object { $_.name }) -join ', ')) }
  Write-Host ("Esporto lo spazio: " + $spazio.name)
  $righe = @(); $visti = @{}; $off = 0
  do {
    $j = Leggi ("/v2/spaces/{0}/objects?limit=100&offset={1}" -f $spazio.id, $off)
    $pag = Elenco $j
    $nuovi = 0
    foreach ($x in $pag) { if (-not $visti.ContainsKey($x.id)) { $visti[$x.id] = 1; $righe += $x; $nuovi++ } }
    $off += $pag.Count
    Write-Host ("Elenco: " + $righe.Count + " oggetti")
  } while ($nuovi -gt 0)
  if ($righe.Count -eq 0) { throw 'Lo spazio non contiene oggetti.' }
  $voci = @(); $k = 0
  foreach ($o in $righe) {
    $k++; Write-Host ("Leggo {0}/{1}" -f $k, $righe.Count)
    $compl = $null; $md = $null
    try { $compl = Leggi ("/v2/spaces/{0}/objects/{1}" -f $spazio.id, $o.id) } catch { }
    try { $md = Leggi ("/v2/spaces/{0}/objects/{1}?format=md" -f $spazio.id, $o.id) -Testo } catch { }
    $voci += [pscustomobject]@{ id = $o.id; riga = $o; completo = $compl; md = $md }
  }
  $out = [ordered]@{ formato = 'groviglio-anytype-v2'; spazio = $spazio.name; oggetti = $voci }
  $json = ConvertTo-Json -InputObject $out -Depth 30 -Compress
  $file = Join-Path ([Environment]::GetFolderPath('Desktop')) 'anytype-export.json'
  [IO.File]::WriteAllText($file, $json, (New-Object Text.UTF8Encoding $false))
  Write-Host ("Fatto! " + $voci.Count + " oggetti. File creato: " + $file) -ForegroundColor Green
} catch {
  Write-Host 'ERRORE - il file NON e stato creato:' -ForegroundColor Red
  Write-Host $_.Exception.Message
  if ($_.ErrorDetails) { Write-Host $_.ErrorDetails.Message }
}

`;

/** Script pronto da incollare: chiave e numero dello spazio sono già inseriti (niente Read-Host,
 *  che in PowerShell può mangiarsi le righe incollate dopo). */
export function scriptPS(chiave, nomeSpazio) {
  const q = t => String(t || '').replace(/'/g, "''");
  return SCRIPT_MODELLO.replace('@@CHIAVE@@', () => q(chiave)).replace('@@SPAZIO@@', () => q(nomeSpazio));
}

/* ═══════════════════════════════════════════════════════════
   FINESTRA DI IMPORT
═══════════════════════════════════════════════════════════ */
const DEST_BASE = [
  ['ignora', 'Non importare'], ['nota', 'Note'], ['idea', 'Idee'], ['progetto', 'Progetti'], ['task', 'Task'],
];

export async function apriImportAnytype() {
  document.getElementById('rac-overlay')?.remove();
  const ov = document.createElement('div');
  ov.id = 'rac-overlay'; ov.className = 'rac-overlay';
  ov.innerHTML = '<div class="rac-modale rac-modale-campi" role="dialog" aria-modal="true"></div>';
  document.body.appendChild(ov);
  const m = ov.querySelector('.rac-modale');
  const chiudi = () => ov.remove();
  ov.addEventListener('mousedown', e => { if (e.target === ov) chiudi(); });

  const stato = { base: await getImpostazione('anytypeUrl', URL_DEFAULT), chiave: await getImpostazione('apiKeyAnytype', '') };
  const testa = t => `<div class="rac-m-testa"><strong class="rac-m-titolo-fisso">${t}</strong><button type="button" class="btn btn-ghost" data-x>✕</button></div>`;
  const chiusura = () => m.querySelector('[data-x]')?.addEventListener('click', chiudi);

  /* Passo 1: collegamento */
  const passoCollega = (errore) => {
    m.innerHTML = `${testa('⬇️ Importa da Anytype')}
      <div class="rac-m-corpo">
        <p class="rac-m-info">Anytype deve essere <strong>aperto su questo PC</strong>. La chiave si crea in Anytype → Impostazioni → API Keys, e resta salvata solo su questo dispositivo.</p>
        <div class="rac-f"><label class="rac-f-nome">Indirizzo</label><input class="form-input" id="at-url" value="${esc(stato.base)}"></div>
        <div class="rac-f"><label class="rac-f-nome">Chiave API</label><input class="form-input" id="at-key" type="password" autocomplete="off" value="${esc(stato.chiave)}"></div>
        ${errore || ''}
        <div><button type="button" class="btn btn-primary" id="at-vai">Collega e leggi</button>
          <button type="button" class="btn btn-secondary" id="at-file">📄 Non si collega? Importa da file</button></div>
      </div>`;
    chiusura();
    m.querySelector('#at-file').addEventListener('click', passoFile);
    m.querySelector('#at-vai').addEventListener('click', async () => {
      stato.base = m.querySelector('#at-url').value.trim() || URL_DEFAULT;
      stato.chiave = m.querySelector('#at-key').value.trim();
      if (!stato.chiave) return;
      await setImpostazione('anytypeUrl', stato.base);
      await setImpostazione('apiKeyAnytype', stato.chiave);
      m.querySelector('#at-vai').disabled = true; m.querySelector('#at-vai').textContent = 'Leggo…';
      try {
        const spazi = await tutte(stato.base, stato.chiave, '/v1/spaces');
        if (!spazi.length) throw new ErroreAnytype('Non ho trovato nessuno spazio in Anytype.', 'http');
        passoSpazio(spazi);
      } catch (e) { passoCollega(messaggioErrore(e)); }
    });
  };

  /* Alternativa: file creato dallo script sul PC */
  const passoFile = () => {
    m.innerHTML = `${testa('📄 Importa da file di Anytype')}
      <div class="rac-m-corpo">
        <ol class="rac-m-info" style="margin-left:18px">
          <li>Apri Anytype sul PC e crea la chiave API (Impostazioni → API Keys).</li>
          <li>Crea in Anytype una chiave API con accesso (anche solo in lettura) allo spazio da importare, usala solo per questo import e revocala subito dopo. Inseriscila qui sotto e premi “Copia script”, apri <strong>PowerShell</strong> (menu Start → scrivi PowerShell), incolla e premi Invio.</li>
          <li>Se in fondo vedi <code>&gt;&gt;</code> senza che succeda nulla, premi Invio ancora una volta: lo script parte. Alla fine scrive “Fatto!” col percorso del file (se il tuo Desktop è sincronizzato con OneDrive, il file è lì).</li>
          <li>Sul Desktop compare <code>anytype-export.json</code>. Lo script scrive quale spazio sta esportando e quanti oggetti trova: controlla che il numero sia quello che ti aspetti.</li>
          <li>Scegli qui sotto quel file.</li>
        </ol>
        <div class="rac-f"><label class="rac-f-nome">Chiave API</label><input class="form-input" id="at-key2" type="password" autocomplete="off" value="${esc(stato.chiave)}"></div>
        <div class="rac-f"><label class="rac-f-nome">Nome dello spazio da esportare</label><input class="form-input" id="at-n" placeholder="Es. Porrini" value="Porrini"></div>
        <div><button type="button" class="btn btn-secondary" id="at-copia">📋 Copia script</button></div>
        <div class="rac-f"><label class="rac-f-nome">File anytype-export.json</label><input type="file" id="at-input" accept=".json,application/json"></div>
        <div id="at-stato" class="rac-m-info"></div>
        <div><button type="button" class="btn btn-ghost" id="at-indietro">← Indietro</button></div>
      </div>`;
    chiusura();
    m.querySelector('#at-indietro').addEventListener('click', () => passoCollega());
    m.querySelector('#at-copia').addEventListener('click', async () => {
      const st = m.querySelector('#at-stato');
      const testo = scriptPS(m.querySelector('#at-key2').value.trim(), m.querySelector('#at-n').value);
      stato.chiave = m.querySelector('#at-key2').value.trim();
      if (stato.chiave) await setImpostazione('apiKeyAnytype', stato.chiave);
      try { await navigator.clipboard.writeText(testo); st.textContent = 'Script copiato: incollalo in PowerShell e premi Invio.'; }
      catch (_) { st.innerHTML = '<textarea class="form-input" rows="8" readonly style="width:100%">' + esc(testo) + '</textarea>Selezionalo, copialo e incollalo in PowerShell.'; }
    });
    m.querySelector('#at-input').addEventListener('change', async (e) => {
      const st = m.querySelector('#at-stato'); const f = e.target.files[0]; if (!f) return;
      try {
        const j = JSON.parse((await f.text()).replace(/^\uFEFF/, ''));
        // Tollero varianti: lista diretta, chiavi diverse, oggetti avvolti in {object: …}
        const grezzi = Array.isArray(j) ? j : (j.oggetti || j.objects || j.data || []);
        const lista = (Array.isArray(grezzi) ? grezzi : [grezzi]).map(normalizzaOggetto);
        const oggetti = lista.filter(o => o && o.id && !o.archived);
        if (!oggetti.length) {
          const vuoti = lista.filter(o => !o).length;
          const esempio = lista.find(o => o && typeof o === 'object');
          throw new Error(`il file ha ${lista.length} voci, ${vuoti} vuote, ${lista.length - vuoti} senza id`
            + (esempio ? ` (campi della prima: ${Object.keys(esempio).slice(0, 8).join(', ')})` : '')
            + `. Campi principali del file: ${Object.keys(j || {}).slice(0, 6).join(', ') || 'nessuno'}`);
        }
        passoTipi(null, oggetti);
      } catch (err) { st.textContent = 'File non valido: ' + err.message; }
    });
  };

  /* Passo 2: spazio e destinazione dei tipi */
  const passoSpazio = (spazi) => {
    m.innerHTML = `${testa('⬇️ Importa da Anytype')}
      <div class="rac-m-corpo">
        <div class="rac-f"><label class="rac-f-nome">Spazio</label>
          <select class="toolbar-select" id="at-spazio">${spazi.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></div>
        <div><button type="button" class="btn btn-primary" id="at-leggi">Leggi gli oggetti</button></div>
        <div id="at-stato" class="rac-m-info"></div>
      </div>`;
    chiusura();
    m.querySelector('#at-leggi').addEventListener('click', async () => {
      const sid = m.querySelector('#at-spazio').value;
      const st = m.querySelector('#at-stato');
      m.querySelector('#at-leggi').disabled = true;
      try {
        st.textContent = 'Leggo gli oggetti…';
        const oggetti = (await tutte(stato.base, stato.chiave, `/v1/spaces/${encodeURIComponent(sid)}/objects`)).filter(o => !o.archived);
        passoTipi(sid, oggetti);
      } catch (e) { st.innerHTML = messaggioErrore(e); m.querySelector('#at-leggi').disabled = false; }
    });
  };

  const passoTipi = async (sid, oggetti) => {
    const raccolte = (await getImpostazione('raccolte', [])) || [];
    const conteggio = new Map();
    for (const o of oggetti) {
      const k = o.type?.key || '?'; const e = conteggio.get(k) || { nome: o.type?.name || k, n: 0 };
      e.n++; conteggio.set(k, e);
    }
    const opzioni = [...DEST_BASE.map(([v, l]) => [v, l]), ...raccolte.map(r => ['r:' + r.id, `Raccolta: ${r.nome}`])];
    const predefinita = (k, nome) => {
      if (/ticket|task|reso|rma|spediz|reclam/i.test(nome + ' ' + k) && raccolte[0]) return 'r:' + raccolte[0].id;
      if (/^(note|page|nota)$/i.test(k) || /^note?$/i.test(nome)) return 'nota';
      return 'ignora';
    };
    // Tipi interni di Anytype (spazio, tipi, proprietà…) non si propongono
    const interni = /^(space|space_view|participant|object_type|type|relation|property|tag|template|dashboard|chat|chat_derived)$/i;
    const righe = [...conteggio.entries()].filter(([k]) => !interni.test(k));

    const cand = caselleCandidate(oggetti);
    const salvata = await getImpostazione('anytypeChiusoKey', null);
    const chiusoDefault = (cand.find(c => c.key === salvata)
      || cand.find(c => /^ok\??$/i.test(c.key) || /^ok\??$/i.test(c.nome))
      || cand.find(c => /done|fatt|complet|chius/i.test(c.key + ' ' + c.nome)) || {}).key || '';

    m.innerHTML = `${testa('⬇️ Dove metto ciascun tipo?')}
      <div class="rac-m-corpo">
        <p class="rac-m-info">Ho trovato ${oggetti.length} oggetti. Scegli la destinazione per ogni tipo. <strong>Attenzione:</strong> i ticket già presenti in Groviglio (stesso id di Anytype) vengono <strong>sovrascritti</strong> con i dati di Anytype. Quelli creati solo in Groviglio non si toccano.</p>
        ${righe.map(([k, e]) => `<div class="rac-campo-testa"><span style="flex:1"><strong>${esc(e.nome)}</strong> <span class="rac-m-info">(${e.n})</span></span>
          <select class="toolbar-select" data-tipo="${esc(k)}">${opzioni.map(([v, l]) => `<option value="${esc(v)}" ${v === predefinita(k, e.nome) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`).join('')}
        <div class="rac-f"><label class="rac-f-nome">Importa solo gli oggetti che contengono questo testo (facoltativo)</label>
          <input class="form-input" id="at-filtro" placeholder="Es. Porrini"></div>
        <div class="rac-f"><label class="rac-f-nome">Quando un ticket è chiuso?</label>
          <select class="toolbar-select" id="at-chiuso">
            <option value="">Nessuna casella: tutti i ticket restano aperti</option>
            ${cand.map(c => `<option value="${esc(c.key)}" ${c.key === chiusoDefault ? 'selected' : ''}>Casella «${esc(c.nome)}» spuntata = chiuso (${c.veri} spuntati)</option>`).join('')}
          </select></div>
        <div id="at-conta" class="rac-m-info"></div>
        <div><button type="button" class="btn btn-primary" id="at-importa">Importa</button></div>
        <div id="at-stato" class="rac-m-info"></div>
      </div>`;
    chiusura();
    const leggiMappa = () => { const mp = {}; m.querySelectorAll('[data-tipo]').forEach(x => { mp[x.dataset.tipo] = x.value; }); return mp; };
    const scelti = () => {
      const mp = leggiMappa(); const f = m.querySelector('#at-filtro').value.trim().toLowerCase();
      return oggetti.filter(o => (mp[o.type?.key || '?'] || 'ignora') !== 'ignora' && (!f || testoOggetto(o).includes(f)));
    };
    const aggiornaConta = () => {
      const kc = m.querySelector('#at-chiuso').value; const l = scelti(); const chiusi = l.filter(o => chiusoAnytype(o, kc)).length;
      m.querySelector('#at-conta').innerHTML = `Verranno importati <strong>${l.length}</strong> oggetti, di cui <strong>${chiusi}</strong> chiusi e <strong>${l.length - chiusi}</strong> aperti.`;
    };
    m.querySelectorAll('[data-tipo]').forEach(x => x.addEventListener('change', aggiornaConta));
    m.querySelector('#at-filtro').addEventListener('input', aggiornaConta);
    m.querySelector('#at-chiuso').addEventListener('change', aggiornaConta);
    aggiornaConta();
    m.querySelector('#at-importa').addEventListener('click', async () => {
      const mappa = leggiMappa(); const filtro = m.querySelector('#at-filtro').value.trim().toLowerCase();
      const chiaveChiuso = m.querySelector('#at-chiuso').value;
      await setImpostazione('anytypeChiusoKey', chiaveChiuso || null);
      m.querySelector('#at-importa').disabled = true;
      const st = m.querySelector('#at-stato');
      try {
        const es = await eseguiImport(stato.base, stato.chiave, sid, oggetti, mappa, raccolte, filtro, chiaveChiuso, (t) => { st.textContent = t; });
        m.innerHTML = `${testa('✅ Import completato')}
          <div class="rac-m-corpo">
            <p>Nuovi <strong>${es.nuovi}</strong> · aggiornati <strong>${es.aggiornati}</strong> · non importati <strong>${es.ignorati}</strong>${es.saltati ? ` · già nello Storico <strong>${es.saltati}</strong>` : ''}${es.errori ? ` · errori <strong>${es.errori}</strong>` : ''}.</p>
            ${es.campiNuovi.length ? `<p class="rac-m-info">Campi creati: ${esc(es.campiNuovi.join(', '))}.</p>` : ''}
            <div><button type="button" class="btn btn-primary" data-x2>Chiudi</button></div>
          </div>`;
        chiusura(); m.querySelector('[data-x2]').addEventListener('click', () => { chiudi(); document.querySelector('.nav-item.active')?.click(); });
      } catch (e) { st.innerHTML = messaggioErrore(e); m.querySelector('#at-importa').disabled = false; }
    });
  };

  passoCollega();
}

function messaggioErrore(e) {
  if (e?.tipo === 'rete') {
    return `<div class="rac-campo-riga"><strong>Non riesco a parlare con Anytype.</strong>
      <ol class="rac-m-info" style="margin:8px 0 0 18px">
        <li>Controlla che Anytype sia aperto su questo PC e l'indirizzo sia corretto.</li>
        <li>Se è aperto, Anytype sta probabilmente bloccando questo sito. Autorizzalo una volta: in Windows apri il menu Start, cerca “variabili d'ambiente”, aggiungi per il tuo utente la variabile <code>ANYTYPE_API_ALLOWED_ORIGINS</code> con valore <code>https://alby210amrg.github.io</code>, poi chiudi del tutto Anytype e riaprilo.</li>
        <li>Se il browser chiede il permesso di accedere ai dispositivi della rete locale, consentilo.</li>
        <li>Se non funziona, usa <strong>“Importa da file”</strong> qui sotto: non dipende dal browser.</li>
      </ol></div>`;
  }
  if (e?.tipo === 'origine') return `<div class="rac-campo-riga"><strong>${esc(e.message)}</strong><div class="rac-m-info">Aggiungi la variabile <code>ANYTYPE_API_ALLOWED_ORIGINS</code> = <code>https://alby210amrg.github.io</code> e riavvia Anytype.</div></div>`;
  return `<div class="rac-campo-riga"><strong>${esc(e?.message || 'Errore sconosciuto')}</strong></div>`;
}

/* ─── Esecuzione ──────────────────────────────────────────── */
async function eseguiImport(base, chiave, sid, oggetti, mappa, raccolte, filtro, chiaveChiuso, progresso) {
  const es = { nuovi: 0, aggiornati: 0, saltati: 0, ignorati: 0, errori: 0, campiNuovi: [] };
  const lavoro = oggetti.filter(o => (mappa[o.type?.key || '?'] || 'ignora') !== 'ignora' && (!filtro || testoOggetto(o).includes(filtro)));
  es.ignorati = oggetti.length - lavoro.length;
  let fatti = 0;
  // I ticket già archiviati nello Storico non vengono ricreati nel Live
  let inStorico = new Set();
  try { inStorico = new Set((await (await import('./storico.js')).elencoStorico()).map(e => e.id)); } catch (_) { /* nessuno Storico */ }

  for (const o of lavoro) {
    progresso(`Importo… ${++fatti}/${lavoro.length}`);
    try {
      if (inStorico.has(o.id)) { es.saltati++; continue; }
      const esistente = await getElemento(o.id);
      // Il corpo (markdown) arriva solo dal singolo oggetto
      let completo = o;
      if (sid) try { completo = (await chiama(base, chiave, `/v1/spaces/${encodeURIComponent(sid)}/objects/${encodeURIComponent(o.id)}`)).object || o; }
      catch (_) { /* uso i dati della lista */ }
      const md = completo.markdown || '';
      const dest = mappa[o.type?.key || '?'];
      const creato = valoreData(completo, 'created_date') || undefined;
      const modif = valoreData(completo, 'last_modified_date') || undefined;

      if (dest.startsWith('r:')) {
        const r = raccolte.find(x => x.id === dest.slice(2));
        const t = costruisciTicket(completo, r, md, chiaveChiuso);
        for (const c of t.nuoviCampi) {
          if (!es.campiNuovi.includes(c.nome)) es.campiNuovi.push(c.nome);
          if (!(r.colonne || []).includes(c.id)) r.colonne = [...(r.colonne || []), c.id];   // subito visibili in tabella
        }
        const dati = {
          titolo: completo.name || 'Senza titolo', raccoltaId: r.id,
          campi: t.campi, diario: t.diario, completato: t.completato, scadenza: t.scadenza,
          stato: t.completato ? 'fatto' : 'da_fare',
          chiusoIl: t.completato ? (modif || creato || null) : null,
          chiusoOrigine: t.completato ? 'import' : null,
        };
        // updatedAt resta quello di Anytype (serve a decidere cosa archiviare)
        if (esistente) { await aggiornaElemento(o.id, { ...dati, tipo: 'task', ...(creato ? { createdAt: creato } : {}), updatedAt: modif || esistente.updatedAt }); es.aggiornati++; continue; }
        await creaElemento({ id: o.id, tipo: 'task', ...dati, createdAt: creato, updatedAt: modif || creato });
      } else {
        const tag = (completo.properties || []).filter(p => p.format === 'multi_select' && /^tags?$/i.test(p.name || p.key)).flatMap(p => valoreProp(p) || []);
        if (esistente) { await aggiornaElemento(o.id, { titolo: completo.name || 'Senza titolo', descrizione: md, tag }); es.aggiornati++; continue; }
        await creaElemento({
          id: o.id, tipo: dest, titolo: completo.name || 'Senza titolo', descrizione: md, tag,
          createdAt: creato, updatedAt: modif || creato,
        });
      }
      es.nuovi++;
    } catch (e) { es.errori++; log(`Import Anytype: errore su “${o.name}”: ${e.message}`, 'errore'); }
  }
  await setImpostazione('raccolte', raccolte);     // salva eventuali campi/voci nuovi
  await unificaPriorita();                          // una sola lista di priorità
  log(`Import Anytype: ${es.nuovi} nuovi, ${es.aggiornati} aggiornati, ${es.errori} errori`, 'sistema');
  return es;
}

function valoreData(ogg, chiave) {
  const p = (ogg.properties || []).find(x => x.key === chiave);
  if (!p) return null;
  let v = p.date ?? p.value ?? null;
  if (v == null) return null;
  // PowerShell 5 scrive le date come "/Date(1700000000000)/": le riconosco
  const m = typeof v === 'string' && v.match(/Date\((-?\d+)/);
  if (m) v = Number(m[1]);
  if (typeof v === 'number' && v < 1e11) v *= 1000;      // secondi → millisecondi
  const d = new Date(v);
  return isNaN(d) ? null : d.toISOString();
}
