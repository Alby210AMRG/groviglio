// Controllo pre-rilascio Groviglio: node tools/precheck.mjs
// Verifica sintassi JS, import/export tra moduli, versioni allineate, asset del service worker.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const errori = [];
const err = m => errori.push(m);
const leggi = p => fs.readFileSync(path.join(root, p), 'utf8');

// 1. Sintassi di ogni file JS
const jsFiles = fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f).concat(['sw.js']);
for (const f of jsFiles) {
  try { execFileSync('node', ['--check', '--input-type=module', path.join(root, f)], { stdio: 'pipe' }); }
  catch {
    try { execFileSync('node', ['--check', path.join(root, f)], { stdio: 'pipe' }); }
    catch (e) { err(`Sintassi non valida in ${f}: ${String(e.stderr || e.message).split('\n').slice(0, 4).join(' ')}`); }
  }
}

// 2. Import/export: ogni nome importato deve esistere nel modulo di origine
const exportsDi = {};
for (const f of jsFiles.filter(f => f.startsWith('js/'))) {
  const t = leggi(f); const set = new Set();
  for (const m of t.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) set.add(m[1]);
  for (const m of t.matchAll(/export\s*\{([^}]*)\}/g)) m[1].split(',').forEach(x => { const n = x.trim().split(/\s+as\s+/).pop(); if (n) set.add(n); });
  exportsDi[f] = set;
}
for (const f of jsFiles.filter(f => f.startsWith('js/'))) {
  const t = leggi(f);
  for (const m of t.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](\.\/[^'"]+)['"]/g)) {
    const target = 'js/' + m[2].replace('./', '');
    if (!exportsDi[target]) { err(`${f}: modulo importato inesistente ${m[2]}`); continue; }
    for (const raw of m[1].split(',')) {
      const nome = raw.trim().split(/\s+as\s+/)[0];
      if (nome && !exportsDi[target].has(nome)) err(`${f}: importa '${nome}' che ${m[2]} non esporta`);
    }
  }
}

// 3. Versioni allineate
const vJson = JSON.parse(leggi('version.json')).version;
const vUpd = (leggi('js/updater.js').match(/VERSION_LOCALE\s*=\s*'([^']+)'/) || [])[1];
const vSw = (leggi('sw.js').match(/CACHE_NAME\s*=\s*'groviglio-v([^']+)'/) || [])[1];
if (!(vJson === vUpd && vUpd === vSw)) err(`Versioni non allineate: version.json=${vJson} updater.js=${vUpd} sw.js=${vSw}`);

// 4. Asset locali del service worker: devono esistere, e ogni file js deve essere elencato
const sw = leggi('sw.js');
const assets = [...sw.matchAll(/'(\/groviglio\/[^']*)'/g)].map(m => m[1]);
for (const a of assets) {
  const rel = a.replace('/groviglio/', '');
  if (rel && !fs.existsSync(path.join(root, rel))) err(`sw.js elenca un file mancante: ${a}`);
}
for (const f of jsFiles.filter(f => f.startsWith('js/'))) if (!assets.includes('/groviglio/' + f)) err(`sw.js non include ${f}`);

console.log(errori.length ? '❌ CONTROLLO FALLITO\n- ' + errori.join('\n- ') : `✅ Controllo superato (versione ${vJson}, ${jsFiles.length} file JS)`);
process.exit(errori.length ? 1 : 0);
