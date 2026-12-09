/* ============================================================
   Groviglio – exportexcel.js
   Esporta TUTTI i ticket (Live + Storico) in un file Excel (.xlsx): un foglio per raccolta con tutti i campi,
   il diario, le date e lo stato. Il file .xlsx è costruito qui, senza librerie (zip “store” + XML).
   ============================================================ */
import { getElementiTutti, getImpostazione } from './db.js';
import { log } from './logger.js';

/* ─── ZIP minimale (senza compressione) ───────────────────── */
const TAB = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = TAB[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export function zip(file) {                       // file: [{nome, dati(Uint8Array)}]
  const enc = new TextEncoder(), parti = [], centrale = []; let off = 0;
  for (const f of file) {
    const nome = enc.encode(f.nome), crc = crc32(f.dati), n = f.dati.length;
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, nome.length, true);
    parti.push(new Uint8Array(h.buffer), nome, f.dati);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, nome.length, true); c.setUint32(42, off, true);
    centrale.push(new Uint8Array(c.buffer), nome);
    off += 30 + nome.length + n;
  }
  const dim = centrale.reduce((a, p) => a + p.length, 0);
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, file.length, true); e.setUint16(10, file.length, true); e.setUint32(12, dim, true); e.setUint32(16, off, true);
  return new Blob([...parti, ...centrale, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/* ─── Fogli ───────────────────────────────────────────────── */
const xml = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, 32000).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const lett = n => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const serie = v => {                               // data → numero seriale di Excel (con ora se presente)
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? v + 'T00:00:00' : v); if (isNaN(t)) return null;
  return t / 864e5 + 25569 - new Date(t).getTimezoneOffset() / 1440;
};
// celle: stringa | {n:numero} | {d:data(ISO)} 
function cella(v, r, c, stile) {
  const rif = lett(c) + (r + 1);
  if (v == null || v === '') return stile ? `<c r="${rif}" s="${stile}"/>` : '';
  if (typeof v === 'object' && v.d !== undefined) { const s = serie(v.d); return s == null ? '' : `<c r="${rif}" s="${/T\d/.test(v.d) ? 5 : 1}"><v>${s}</v></c>`; }
  if (typeof v === 'object' && v.n !== undefined) return `<c r="${rif}"><v>${v.n}</v></c>`;
  return `<c r="${rif}" t="inlineStr"${stile ? ` s="${stile}"` : ''}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
}
function foglio(intest, righe) {
  const larg = intest.map((h, i) => Math.min(60, Math.max(10, h.length + 2, ...righe.slice(0, 200).map(r => { const v = r[i]; return typeof v === 'string' ? Math.min(v.length, 60) : 12; }))));
  const tutte = [intest, ...righe];
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${larg.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${tutte.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => cella(v, ri, ci, ri === 0 ? 2 : (typeof v === 'string' && v.includes('\n') ? 3 : 0))).join('')}</row>`).join('')}</sheetData>
<autoFilter ref="A1:${lett(intest.length - 1)}${tutte.length}"/></worksheet>`;
}
const STILI = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF5B923"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** Valore leggibile di un campo del ticket */
function valoreCampo(c, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '';
  switch (c.tipo) {
    case 'selezione': return c.opzioni.find(o => o.id === v)?.label ?? '';
    case 'etichette': return (v || []).map(id => c.opzioni.find(o => o.id === id)?.label).filter(Boolean).join(', ');
    case 'data': return { d: String(v) };
    case 'casella': return v ? 'Sì' : 'No';
    default: return String(v);
  }
}
const dIt = s => { const t = new Date(s); return isNaN(t) ? String(s || '') : t.toLocaleDateString('it-IT'); };

/** Costruisce i fogli: {nome, intest, righe}[] */
export async function costruisciFogli() {
  const raccolte = (await getImpostazione('raccolte', [])) || [];
  const live = (await getElementiTutti()).filter(e => e.raccoltaId);
  const storico = (await (await import('./storico.js')).elencoStorico()).map(e => ({ ...e, _storico: true }));
  const tutti = [...live, ...storico];
  const fogli = [], usati = new Set();
  const nomeFoglio = n => { let b = String(n || 'Ticket').replace(/[\\/?*[\]:]/g, ' ').slice(0, 28).trim() || 'Ticket', x = b, i = 2; while (usati.has(x.toLowerCase())) x = `${b} ${i++}`; usati.add(x.toLowerCase()); return x; };
  const note = [];
  const defs = [...raccolte];
  const noti = new Set(raccolte.map(r => r.id));
  if (tutti.some(t => !noti.has(t.raccoltaId))) defs.push({ id: '__altri', nome: 'Altri', campi: [] });
  for (const r of defs) {
    const ticket = tutti.filter(t => r.id === '__altri' ? !noti.has(t.raccoltaId) : t.raccoltaId === r.id)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (!ticket.length && r.id === '__altri') continue;
    const intest = ['Posizione', 'Titolo', 'Aperto/Chiuso', 'Creato il', 'Ultima modifica', 'Chiuso il', 'Scadenza', ...r.campi.map(c => c.nome), 'Diario', 'Voci diario', 'Immagini', 'Id'];
    const righe = ticket.map(t => [
      t._storico ? 'Storico' : 'Live', t.titolo, t.completato ? 'Chiuso' : 'Aperto',
      { d: t.createdAt }, { d: t.updatedAt }, t.chiusoIl ? { d: t.chiusoIl } : '', t.scadenza ? { d: String(t.scadenza).split('T')[0] } : '',
      ...r.campi.map(c => valoreCampo(c, t.campi?.[c.id])),
      (t.diario || []).map(d => `${dIt(d.data)}: ${d.testo}`).join('\n'), { n: (t.diario || []).length }, { n: (t.immagini || []).length }, t.id,
    ]);
    fogli.push({ nome: nomeFoglio(r.nome), intest, righe });
  }
  if (!fogli.length) fogli.push({ nome: 'Ticket', intest: ['Titolo'], righe: [] });
  return fogli;
}

export async function esportaExcel() {
  const fogli = await costruisciFogli();
  const enc = new TextEncoder(), u = s => enc.encode(s);
  const file = [
    { nome: '[Content_Types].xml', dati: u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${fogli.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`) },
    { nome: '_rels/.rels', dati: u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { nome: 'xl/workbook.xml', dati: u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${fogli.map((f, i) => `<sheet name="${xml(f.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
    { nome: 'xl/_rels/workbook.xml.rels', dati: u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${fogli.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${fogli.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { nome: 'xl/styles.xml', dati: u(STILI) },
    ...fogli.map((f, i) => ({ nome: `xl/worksheets/sheet${i + 1}.xml`, dati: u(foglio(f.intest, f.righe)) })),
  ];
  const blob = zip(file), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `Groviglio-ticket-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  const tot = fogli.reduce((n, f) => n + f.righe.length, 0);
  log(`Esportati ${tot} ticket in Excel (${fogli.length} fogli)`, 'backup');
  return tot;
}
