/* ============================================================
   Groviglio – cervello.js (0.048)
   Vista "Cervello": un cervello 3D stile Jarvis fatto di neuroni (i tuoi elementi) e sinapsi (i collegamenti).
   - Neuroni: appunti, idee, progetti, task, procedure e TUTTI i ticket (quelli chiusi sono più tenui).
   - Sinapsi: i collegamenti tra elementi e la gerarchia progetto → sottoelementi. Impulsi di luce corrono lungo le sinapsi.
   - Si ruota col dito/mouse, si ingrandisce con la rotella o pizzicando; un tocco su un neurone mostra la sua scheda.
   - Barra di domanda: Tic risponde e i neuroni che cita si illuminano, uniti da un percorso luminoso.
   - Sola lettura: la vista non modifica nessun dato.
   La libreria 3D (three.js, licenza MIT) è inclusa nell'app (js/vendor): funziona anche offline.
   ============================================================ */
import { getImpostazione } from './db.js';
import { elementiGerarchia, leggiMostra, impostaMostra } from './gerarchia.js';
import { codiceBreve, apriRisultato } from './apri.js';
import { mdSicuro } from './procedure.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* Tipi di neurone: colore (neon), etichetta, icona, dimensione base (unità del mondo 3D) */
const TIPI = {
  nota:          { col: '#4dd0e1', et: 'Appunti',      ico: '📝', dim: 0.030 },
  idea:          { col: '#ffd54f', et: 'Idee',         ico: '💡', dim: 0.030 },
  progetto:      { col: '#b388ff', et: 'Progetti',     ico: '📁', dim: 0.042 },
  macroprogetto: { col: '#ff80ab', et: 'Macroprogetti', ico: '🗂️', dim: 0.050 },
  task:          { col: '#69f0ae', et: 'Task',         ico: '✅', dim: 0.030 },
  ticket:        { col: '#ffab40', et: 'Ticket',       ico: '🎫', dim: 0.022 },
  procedura:     { col: '#82b1ff', et: 'Procedure',    ico: '📘', dim: 0.040 },
};
/* Zone del cervello dove si raggruppano i neuroni: centro (x,y,z) e dispersione; "sim" = specchiato sui due emisferi */
const ZONE = {
  nota:          { c: [0.00, 0.12, 0.62], s: 0.20 },
  idea:          { c: [0.38, 0.36, 0.30], s: 0.18, sim: true },
  progetto:      { c: [0.00, 0.46, -0.05], s: 0.22 },
  macroprogetto: { c: [0.00, 0.30, -0.10], s: 0.16 },
  task:          { c: [0.52, -0.02, -0.20], s: 0.20, sim: true },
  procedura:     { c: [0.55, -0.28, 0.28], s: 0.14, sim: true },
  ticket:        { c: [0.00, 0.05, -0.15], s: 0.56 },
};
const MAX_PUNTI_LEGGERO = 900;

/* ─── numeri pseudo-casuali ripetibili: ogni neurone ha sempre lo stesso posto ─── */
function hash(str) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); } return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0); }; }
function rng(seedStr) { const f = hash(String(seedStr)); let a = f(); return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = r => Math.sqrt(-2 * Math.log(Math.max(1e-9, r()))) * Math.cos(2 * Math.PI * r());

/* ─── forma del cervello: valore 0 (centro) … 1 (superficie); > 1 = fuori. Unione di tre ellissoidi:
   la corteccia (davanti più stretta, base appiattita) e i due lobi temporali; la fessura divide i due emisferi ─── */
function forma(x, y, z) {
  const alto = y > -0.12;
  if (alto && Math.abs(x) < 0.028) return 9;                                  // fessura tra i due emisferi
  const yy = y < -0.1 ? (y + 0.1) * 1.45 - 0.1 : y;                           // base appiattita
  const davanti = z > 0 ? 1 - 0.2 * z * z : 1;                                // polo frontale più stretto
  const corteccia = Math.sqrt((x / (0.78 * davanti)) ** 2 + ((yy - 0.08) / 0.6) ** 2 + (z / 1.0) ** 2);
  const lobo = Math.sqrt(((Math.abs(x) - 0.5) / 0.3) ** 2 + ((y + 0.3) / 0.2) ** 2 + ((z - 0.2) / 0.46) ** 2);
  return Math.min(corteccia, lobo);
}

/* Pieghe della corteccia (giri e solchi): valore tra -1 e 1 */
const pieghe = (x, y, z) => 0.6 * Math.sin(13 * x + 5 * z) * Math.sin(10 * y + 3 * x) + 0.4 * Math.sin(21 * z + 4 * y) * Math.sin(15 * x + 2 * z);

/* Nuvola di sfondo: la sagoma del cervello (corteccia a pieghe, cervelletto, tronco encefalico) */
function nuvolaSfondo(n, leggero) {
  const r = rng('sfondo'); const pos = []; const lum = []; let tent = 0;
  while (pos.length / 3 < n && tent++ < n * 80) {
    const x = (r() - 0.5) * 1.7, y = (r() - 0.5) * 1.4 - 0.05, z = (r() - 0.5) * 2.1;
    const e = forma(x, y, z); if (e > 1) continue;
    const f = pieghe(x, y, z); const q = (e + 0.05 * f - 0.80) / 0.2;           // guscio sottile, increspato dalle pieghe
    if (r() < (q > 0 ? Math.min(1, q) : 0.025)) { pos.push(x, y, z); lum.push(0.55 + 0.45 * (f * 0.5 + 0.5)); }
  }
  const nCer = leggero ? 140 : 520;
  for (let i = 0; i < nCer; i++) {                                              // cervelletto (a strisce)
    const u = r() * 2 - 1, t = r() * 2 * Math.PI, k = Math.sqrt(1 - u * u); const sh = 0.94 + 0.06 * Math.sin(u * 26);
    pos.push(0.4 * k * Math.cos(t) * sh, -0.5 + 0.2 * u * sh, -0.7 + 0.3 * k * Math.sin(t) * sh); lum.push(0.7);
  }
  const nTr = leggero ? 50 : 160;
  for (let i = 0; i < nTr; i++) { const y = -0.42 - r() * 0.55, a = r() * 6.283, d = 0.075 * Math.sqrt(r()); pos.push(d * Math.cos(a), y, -0.28 - (y + 0.42) * 0.25 + d * Math.sin(a)); lum.push(0.8); }
  return { pos: new Float32Array(pos), lum: new Float32Array(lum) };
}

/* Posizione di un neurone: dentro la sua zona del cervello */
function posizioneNeurone(id, tipo) {
  const r = rng(id); const z = ZONE[tipo] || ZONE.ticket; const lato = z.sim ? (r() < 0.5 ? -1 : 1) : 1;
  for (let k = 0; k < 40; k++) {
    let x = z.c[0] * lato + gauss(r) * z.s, y = z.c[1] + gauss(r) * z.s * 0.8, zz = z.c[2] + gauss(r) * z.s;
    if (Math.abs(x) < 0.05) x = (x < 0 ? -1 : 1) * 0.05;
    if (forma(x, y, zz) <= 0.97) return [x, y, zz];
  }
  return [0.35 * lato, 0.2, 0.1];
}

/* ─── Stato della scena (creata una sola volta) ─── */
let THREE = null, S = null, _rafId = 0;
const pref = (k, d) => { try { const v = localStorage.getItem('groviglio-cv-' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
const salvaPref = (k, v) => { try { localStorage.setItem('groviglio-cv-' + k, JSON.stringify(v)); } catch (_) { /* pazienza */ } };
function webglOk() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (_) { return false; } }

const VERT = `
  attribute float size; attribute float glow; attribute float vis; attribute vec3 col;
  uniform float uScala, uDim, uTempo, uAlfa; varying vec3 vC; varying float vA;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float tw = 1.0 + 0.12 * sin(uTempo * 2.0 + position.x * 9.0 + position.y * 7.0);
    gl_PointSize = max(2.0, size * tw * (1.0 + glow * 1.4) * uScala / -mv.z);
    vC = col; vA = vis * mix(uDim, 1.0, glow) * uAlfa;
  }`;
const FRAG = `
  varying vec3 vC; varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
    float a = pow(1.0 - d, 1.7); float nucleo = smoothstep(0.38, 0.0, d);
    gl_FragColor = vec4(vC * (1.0 + nucleo * 1.2), a * vA);
  }`;

function materialePunti(alfa) {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uScala: { value: 600 }, uDim: { value: 1 }, uTempo: { value: 0 }, uAlfa: { value: alfa } } });
}

/** Arco di sinapsi tra due punti: curva leggermente verso l'esterno, come un filamento */
function arco(a, b, seg = 10) {
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const l = Math.hypot(...m) || 1; const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const k = 1 + Math.min(0.5, dist * 0.35) / l;
  const c = [m[0] * k, m[1] * k, m[2] * k]; const out = new Float32Array((seg + 1) * 3);
  for (let i = 0; i <= seg; i++) { const t = i / seg, u = 1 - t; for (let j = 0; j < 3; j++) out[i * 3 + j] = u * u * a[j] + 2 * u * t * c[j] + t * t * b[j]; }
  return out;
}
const SEG = 10;

/* ─── Dati: neuroni e sinapsi ─── */
async function caricaDati() {
  const tutti = await elementiGerarchia();                       // i ticket hanno già il progetto (proprio o della raccolta)
  const procedure = ((await getImpostazione('procedure', [])) || []);
  const neuroni = [];
  for (const e of tutti) {
    const tipo = e.tipo === 'ticket' ? 'ticket' : (TIPI[e.tipo] ? e.tipo : 'nota');
    neuroni.push({ id: e.id, tipo, titolo: e.titolo || 'Senza titolo', el: e, chiuso: !!e.completato, codice: codiceBreve(e.id) });
  }
  for (const p of (Array.isArray(procedure) ? procedure : [])) neuroni.push({ id: p.id, tipo: 'procedura', titolo: p.titolo || 'Procedura', p, chiuso: false, codice: codiceBreve(p.id) });
  const perId = new Map(neuroni.map((n, i) => [n.id, i]));
  const sinapsi = []; const visti = new Set();
  const aggiungi = (a, b, tipo) => {
    const ia = perId.get(a), ib = perId.get(b); if (ia == null || ib == null || ia === ib) return;
    const k = ia < ib ? ia + '-' + ib : ib + '-' + ia; if (visti.has(k)) return; visti.add(k); sinapsi.push({ a: ia, b: ib, tipo });
  };
  for (const e of tutti) {
    for (const c of (e.collegamenti || [])) aggiungi(e.id, c, 'link');
    if (e.parentId) aggiungi(e.id, e.parentId, e.tipo === 'ticket' ? 'ticket-figlio' : 'gerarchia');
  }
  for (const p of (Array.isArray(procedure) ? procedure : [])) for (const pr of (p.progetti || [])) aggiungi(p.id, pr, 'gerarchia');   // procedure ↔ progetti
  const grado = new Array(neuroni.length).fill(0);
  for (const s of sinapsi) { grado[s.a]++; grado[s.b]++; }
  neuroni.forEach((n, i) => { n.grado = grado[i]; n.pos = posizioneNeurone(n.id, n.tipo); });
  // Ogni neurone con un progetto sta vicino a lui: i ticket di “Porrini” formano un grappolo attorno al macroprogetto “Porrini”
  const padre = new Map();
  for (const s of sinapsi) if (s.tipo !== 'link') { const A = neuroni[s.a], B = neuroni[s.b]; const rango = n => (n.tipo === 'macroprogetto' ? 0 : n.tipo === 'progetto' ? 1 : 2);
    const [p, f] = rango(A) < rango(B) ? [s.a, s.b] : (rango(A) > rango(B) ? [s.b, s.a] : [null, null]); if (p != null && !padre.has(f)) padre.set(f, p); }
  const profondita = i => { let d = 0, c = i; while (padre.has(c) && d < 8) { c = padre.get(c); d++; } return d; };
  [...padre.keys()].sort((a, b) => profondita(a) - profondita(b)).forEach(f => {
    const P = neuroni[padre.get(f)]; const N = neuroni[f]; const r = rng('f' + N.id); const sp = N.tipo === 'ticket' ? 0.15 : 0.11;
    for (let k = 0; k < 30; k++) {
      const q = [P.pos[0] + gauss(r) * sp, P.pos[1] + gauss(r) * sp * 0.8, P.pos[2] + gauss(r) * sp];
      if (Math.abs(q[0]) > 0.04 && forma(q[0], q[1], q[2]) <= 0.97) { N.pos = q; break; }
    }
  });
  return { neuroni, sinapsi, perId };
}

/* ─── Costruzione della scena ─── */
async function iniziaScena(box) {
  THREE = THREE || await import('./vendor/three.module.min.js');
  const canvas = box.querySelector('#cv-canvas');
  const tocco = window.matchMedia?.('(pointer: coarse)').matches;
  const leggero = pref('leggero', (navigator.deviceMemory || 8) <= 2 || (tocco && (navigator.hardwareConcurrency || 8) <= 4));
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 50); camera.position.set(0, 0.05, 3.6);
  const root = new THREE.Group(); scene.add(root);
  S = { box, canvas, renderer, scene, camera, root, leggero, rot: { yaw: -0.5, pitch: 0.18 }, zoom: 3.6, auto: pref('auto', true),
    dati: null, nodi: null, sfondo: null, linee: null, pensiero: null, pulsazioni: null, impulsi: [], hover: -1, scelto: -1, citati: new Set(),
    nascosti: new Set(), ultimaInterazione: 0, t0: performance.now(), tPrec: performance.now(), puntatori: new Map(), mosso: 0 };
  legaInterazione();
  new ResizeObserver(() => adatta()).observe(box);
  adatta();
}

function adatta() {
  if (!S) return; const w = S.box.clientWidth || 800, h = S.box.clientHeight || 600;
  S.renderer.setPixelRatio(S.leggero ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  S.renderer.setSize(w, h, false); S.camera.aspect = w / h; S.camera.updateProjectionMatrix();
  const scala = S.renderer.domElement.height / (2 * Math.tan((S.camera.fov * Math.PI / 180) / 2));
  for (const m of [S.nodi?.material, S.sfondo?.material, S.pulsazioni?.material]) if (m) m.uniforms.uScala.value = scala;
}

function costruisciOggetti() {
  const { neuroni, sinapsi } = S.dati;
  // ── nuvola di sfondo (la sagoma del cervello)
  if (S.sfondo) { S.root.remove(S.sfondo); S.sfondo.geometry.dispose(); S.sfondo.material.dispose(); }
  const nube = nuvolaSfondo(S.leggero ? MAX_PUNTI_LEGGERO : 5200, S.leggero); const bg = nube.pos; const nb = bg.length / 3;
  const gb = new THREE.BufferGeometry(); gb.setAttribute('position', new THREE.BufferAttribute(bg, 3));
  gb.setAttribute('size', new THREE.BufferAttribute(new Float32Array(nb).fill(S.leggero ? 0.016 : 0.013), 1));
  gb.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(nb), 1)); gb.setAttribute('vis', new THREE.BufferAttribute(new Float32Array(nb).fill(1), 1));
  const cb = new Float32Array(nb * 3); for (let i = 0; i < nb; i++) { const l = nube.lum[i]; cb[i * 3] = 0.14 * l; cb[i * 3 + 1] = 0.5 * l; cb[i * 3 + 2] = 0.78 * l; }
  gb.setAttribute('col', new THREE.BufferAttribute(cb, 3));
  S.sfondo = new THREE.Points(gb, materialePunti(0.7)); S.root.add(S.sfondo);

  // ── neuroni
  if (S.nodi) { S.root.remove(S.nodi); S.nodi.geometry.dispose(); S.nodi.material.dispose(); }
  const n = neuroni.length; const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), glow = new Float32Array(n), vis = new Float32Array(n).fill(1);
  const tmp = new THREE.Color();
  neuroni.forEach((nr, i) => {
    pos.set(nr.pos, i * 3); tmp.set(TIPI[nr.tipo].col); const dim = nr.chiuso ? 0.5 : 1;
    col[i * 3] = tmp.r * dim; col[i * 3 + 1] = tmp.g * dim; col[i * 3 + 2] = tmp.b * dim;
    size[i] = TIPI[nr.tipo].dim * (1 + Math.min(1.2, nr.grado * 0.18)) * (nr.chiuso ? 0.8 : 1);
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('col', new THREE.BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1)); g.setAttribute('glow', new THREE.BufferAttribute(glow, 1)); g.setAttribute('vis', new THREE.BufferAttribute(vis, 1));
  S.nodi = new THREE.Points(g, materialePunti(1)); S.nodi.frustumCulled = false; S.root.add(S.nodi);
  S.glowTarget = new Float32Array(n); S.colBase = col.slice();

  // ── sinapsi (archi) con colori che si accendono quando si evidenziano
  if (S.linee) { S.root.remove(S.linee); S.linee.geometry.dispose(); S.linee.material.dispose(); }
  S.archi = sinapsi.map(s => arco(neuroni[s.a].pos, neuroni[s.b].pos, SEG));
  const verts = new Float32Array(sinapsi.length * SEG * 6), cols = new Float32Array(sinapsi.length * SEG * 6);
  S.archi.forEach((a, k) => { for (let i = 0; i < SEG; i++) { verts.set(a.subarray(i * 3, i * 3 + 6), (k * SEG + i) * 6); } });
  const gl = new THREE.BufferGeometry(); gl.setAttribute('position', new THREE.BufferAttribute(verts, 3)); gl.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  S.linee = new THREE.LineSegments(gl, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  S.linee.frustumCulled = false; S.root.add(S.linee); coloraSinapsi();

  // ── percorso del "pensiero" (tra i neuroni citati)
  if (S.pensiero) { S.root.remove(S.pensiero); S.pensiero.geometry.dispose(); S.pensiero.material.dispose(); S.pensiero = null; }

  // ── impulsi di luce lungo le sinapsi
  if (S.pulsazioni) { S.root.remove(S.pulsazioni); S.pulsazioni.geometry.dispose(); S.pulsazioni.material.dispose(); S.pulsazioni = null; }
  S.impulsi = [];
  creaImpulsi();
  aggiornaStat();
}

/** Colore delle sinapsi: tenue di base, più viva se unisce un neurone citato / sotto il cursore / scelto */
function coloraSinapsi() {
  if (!S.linee) return; const { sinapsi, neuroni } = S.dati; const c = S.linee.geometry.attributes.color; const dim = S.citati.size > 0;
  const evid = new Set([...S.citati, ...(S.scelto >= 0 ? [S.scelto] : []), ...(S.hover >= 0 ? [S.hover] : [])]);
  sinapsi.forEach((s, k) => {
    const acceso = evid.has(s.a) || evid.has(s.b); const ca = new THREE.Color(TIPI[neuroni[s.a].tipo].col), cb = new THREE.Color(TIPI[neuroni[s.b].tipo].col);
    const nasc = S.nascosti.has(neuroni[s.a].tipo) || S.nascosti.has(neuroni[s.b].tipo);
    const base = nasc ? 0 : acceso ? 0.95 : (dim ? 0.07 : (s.tipo === 'ticket-figlio' ? 0.08 : 0.28));
    for (let i = 0; i < SEG; i++) for (let v = 0; v < 2; v++) {
      const t = (i + v) / SEG, o = ((k * SEG + i) * 2 + v) * 3; const f = base * (acceso ? 1 : 1);
      c.array[o] = (ca.r * (1 - t) + cb.r * t) * f; c.array[o + 1] = (ca.g * (1 - t) + cb.g * t) * f; c.array[o + 2] = (ca.b * (1 - t) + cb.b * t) * f;
    }
  });
  c.needsUpdate = true;
}

function creaImpulsi() {
  if (S.leggero) return;
  const { sinapsi } = S.dati; const base = Math.min(90, sinapsi.length * 2); const r = rng('impulsi' + sinapsi.length);
  for (let i = 0; i < base && sinapsi.length; i++) S.impulsi.push({ arco: S.archi[Math.floor(r() * sinapsi.length)], t: r(), v: 0.18 + r() * 0.3, tipo: 0 });
  rifaiImpulsi();
}
function rifaiImpulsi() {
  if (S.pulsazioni) { S.root.remove(S.pulsazioni); S.pulsazioni.geometry.dispose(); S.pulsazioni.material.dispose(); S.pulsazioni = null; }
  const n = S.impulsi.length; if (!n) return;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const col = new Float32Array(n * 3), size = new Float32Array(n), glow = new Float32Array(n).fill(0.4), vis = new Float32Array(n).fill(1);
  S.impulsi.forEach((p, i) => { const c = p.tipo ? [0.5, 1, 1] : [0.85, 0.95, 1]; col.set(c, i * 3); size[i] = p.tipo ? 0.03 : 0.018; });
  g.setAttribute('col', new THREE.BufferAttribute(col, 3)); g.setAttribute('size', new THREE.BufferAttribute(size, 1)); g.setAttribute('glow', new THREE.BufferAttribute(glow, 1)); g.setAttribute('vis', new THREE.BufferAttribute(vis, 1));
  S.pulsazioni = new THREE.Points(g, materialePunti(0.95)); S.pulsazioni.frustumCulled = false; S.root.add(S.pulsazioni); adatta();
}

function aggiornaStat() {
  const el = S.box.querySelector('#cv-stat'); const { neuroni, sinapsi } = S.dati;
  const visibili = neuroni.filter(n => !S.nascosti.has(n.tipo)).length;
  if (el) el.innerHTML = `<b>${visibili}</b> neuroni · <b>${sinapsi.length}</b> sinapsi${S.leggero ? ' · modo leggero' : ''}`;
}

/* ─── Evidenziazione: neuroni citati dall'AI, passaggio del mouse, selezione ─── */
function evidenzia() {
  if (!S?.nodi) return; const n = S.dati.neuroni.length;
  for (let i = 0; i < n; i++) S.glowTarget[i] = (S.citati.has(i) || i === S.scelto || i === S.hover) ? 1 : 0;
  S.nodi.material.uniforms.uDim.value = S.citati.size ? 0.16 : 1;
  coloraSinapsi();
}
function applicaFiltri() {
  const v = S.nodi.geometry.attributes.vis; S.dati.neuroni.forEach((n, i) => { v.array[i] = S.nascosti.has(n.tipo) ? 0 : 1; }); v.needsUpdate = true; coloraSinapsi(); aggiornaStat();
}

/** Disegna il percorso luminoso che unisce i neuroni citati (in ordine) e vi fa correre degli impulsi */
function disegnaPensiero(indici) {
  if (S.pensiero) { S.root.remove(S.pensiero); S.pensiero.geometry.dispose(); S.pensiero.material.dispose(); S.pensiero = null; }
  S.impulsi = S.impulsi.filter(p => !p.tipo);
  if (indici.length < 2) { rifaiImpulsi(); return; }
  const archi = []; for (let i = 0; i < indici.length - 1; i++) archi.push(arco(S.dati.neuroni[indici[i]].pos, S.dati.neuroni[indici[i + 1]].pos, SEG));
  const verts = new Float32Array(archi.length * SEG * 6); archi.forEach((a, k) => { for (let i = 0; i < SEG; i++) verts.set(a.subarray(i * 3, i * 3 + 6), (k * SEG + i) * 6); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  S.pensiero = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x66f6ff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
  S.pensiero.frustumCulled = false; S.root.add(S.pensiero);
  if (!S.leggero) archi.forEach(a => { for (let j = 0; j < 3; j++) S.impulsi.push({ arco: a, t: j / 3, v: 0.45, tipo: 1 }); });
  rifaiImpulsi();
}

/* ─── Interazione: ruotare, ingrandire, passare sopra, toccare un neurone ─── */
function legaInterazione() {
  const c = S.canvas;
  const inizio = () => { S.ultimaInterazione = performance.now(); };
  c.addEventListener('pointerdown', e => { c.setPointerCapture?.(e.pointerId); S.puntatori.set(e.pointerId, { x: e.clientX, y: e.clientY }); S.mosso = 0; inizio(); });
  c.addEventListener('pointermove', e => {
    const p = S.puntatori.get(e.pointerId);
    if (!p) { nascondiTip(); const i = trova(e.clientX, e.clientY); if (i !== S.hover) { S.hover = i; c.style.cursor = i >= 0 ? 'pointer' : 'grab'; evidenzia(); mostraTip(i, e.clientX, e.clientY); } else if (i >= 0) mostraTip(i, e.clientX, e.clientY); return; }
    inizio();
    if (S.puntatori.size === 2) {                                                                  // pizzico: zoom
      const [a, b] = [...S.puntatori.values()]; const prima = Math.hypot(a.x - b.x, a.y - b.y);
      const q = { x: e.clientX, y: e.clientY }; const altro = [...S.puntatori.entries()].find(([id]) => id !== e.pointerId)[1];
      const dopo = Math.hypot(q.x - altro.x, q.y - altro.y); if (prima > 0) S.zoom = Math.min(7, Math.max(1.3, S.zoom * (prima / dopo)));
      S.mosso += 10;
    } else {
      const dx = e.clientX - p.x, dy = e.clientY - p.y; S.mosso += Math.abs(dx) + Math.abs(dy);
      S.rot.yaw += dx * 0.006; S.rot.pitch = Math.max(-1.2, Math.min(1.2, S.rot.pitch + dy * 0.006));
    }
    p.x = e.clientX; p.y = e.clientY;
  });
  const fine = e => {
    const era = S.puntatori.has(e.pointerId); S.puntatori.delete(e.pointerId);
    if (era && S.puntatori.size === 0 && S.mosso < 8) { const i = trova(e.clientX, e.clientY); selezionaNeurone(i); }
  };
  c.addEventListener('pointerup', fine); c.addEventListener('pointercancel', e => { S.puntatori.delete(e.pointerId); });
  c.addEventListener('pointerleave', () => { nascondiTip(); if (S.hover !== -1) { S.hover = -1; evidenzia(); } });
  c.addEventListener('wheel', e => { e.preventDefault(); S.zoom = Math.min(7, Math.max(1.3, S.zoom * Math.exp(e.deltaY * 0.0012))); inizio(); }, { passive: false });
  c.addEventListener('dblclick', () => { S.rot.yaw = -0.5; S.rot.pitch = 0.18; S.zoom = 3.6; });
  c.style.cursor = 'grab'; c.style.touchAction = 'none';
}

/** Neurone più vicino al punto toccato (proiezione sullo schermo); a parità vince il più vicino alla camera */
function trova(cx, cy) {
  if (!S?.nodi) return -1; const r = S.canvas.getBoundingClientRect(); const x = cx - r.left, y = cy - r.top;
  S.root.updateMatrixWorld(); S.camera.updateMatrixWorld(); const v = new THREE.Vector3(); let meglio = -1, dMeglio = 1e9, zMeglio = 1e9;
  const soglia = S.leggero || window.matchMedia('(pointer: coarse)').matches ? 22 : 14;
  S.dati.neuroni.forEach((n, i) => {
    if (S.nascosti.has(n.tipo)) return; v.set(n.pos[0], n.pos[1], n.pos[2]).applyMatrix4(S.root.matrixWorld).project(S.camera);
    if (v.z > 1) return; const sx = (v.x * 0.5 + 0.5) * r.width, sy = (-v.y * 0.5 + 0.5) * r.height; const d = Math.hypot(sx - x, sy - y);
    if (d < soglia && (d < dMeglio - 2 || (Math.abs(d - dMeglio) <= 2 && v.z < zMeglio))) { meglio = i; dMeglio = d; zMeglio = v.z; }
  });
  return meglio;
}

function mostraTip(i, cx, cy) {
  const t = S.box.querySelector('#cv-tip'); if (!t || i < 0) return; const n = S.dati.neuroni[i]; const r = S.box.getBoundingClientRect();
  t.innerHTML = `${TIPI[n.tipo].ico} ${esc(n.titolo)}`; t.hidden = false; t.style.left = Math.min(r.width - 220, Math.max(8, cx - r.left + 14)) + 'px'; t.style.top = Math.max(8, cy - r.top - 34) + 'px';
}
function nascondiTip() { const t = S?.box.querySelector('#cv-tip'); if (t) t.hidden = true; }

function selezionaNeurone(i) {
  S.scelto = i; evidenzia(); const card = S.box.querySelector('#cv-card'); if (!card) return;
  if (i < 0) { card.hidden = true; return; }
  const n = S.dati.neuroni[i]; const T = TIPI[n.tipo]; const e = n.el;
  const righe = [];
  if (n.tipo === 'procedura') righe.push(`${(n.p.tag || []).map(esc).join(' · ') || 'Procedura'}${n.p.aiVisibile ? ' · 🤖 visibile all\'AI' : ''}`);
  else {
    righe.push(n.tipo === 'ticket' ? (n.chiuso ? 'Completato' : 'Aperto') : (e.completato ? 'Completato' : T.et.replace(/i$/, 'o')));
    if (e.scadenza) righe.push('scadenza ' + String(e.scadenza).slice(0, 10));
    if (e.priorita) righe.push('priorità ' + esc(e.priorita));
  }
  const col = S.dati.sinapsi.filter(s => s.a === i || s.b === i).length;
  card.innerHTML = `<div class="cv-card-t"><span class="cv-pallino" style="background:${T.col}"></span>${T.ico} ${esc(n.titolo)}</div>
    <div class="cv-card-s">${righe.join(' · ')}${col ? ` · ${col} ${col === 1 ? 'collegamento' : 'collegamenti'}` : ''}</div>
    <div class="cv-card-b"><button type="button" class="cv-bt cv-bt-p" id="cv-apri">Apri ↗</button><button type="button" class="cv-bt" id="cv-chiedi">Chiedi a Tic</button><button type="button" class="cv-bt" id="cv-chiudi-card" aria-label="Chiudi">✕</button></div>`;
  card.hidden = false;
  card.querySelector('#cv-apri').onclick = () => apriRisultato(n.tipo === 'procedura' ? { genere: 'procedura', p: n.p } : { genere: 'elemento', el: n.el });
  card.querySelector('#cv-chiudi-card').onclick = () => selezionaNeurone(-1);
  card.querySelector('#cv-chiedi').onclick = () => { const q = S.box.querySelector('#cv-q'); q.value = `Parlami di “${n.titolo}” [#${n.codice}] e di cosa è collegato`; q.focus(); };
}

/* ─── Domande a Tic ─── */
async function chiedi(testo) {
  const pannello = S.box.querySelector('#cv-risp'), corpo = S.box.querySelector('#cv-risp-c');
  pannello.hidden = false; corpo.innerHTML = '<span class="cv-pensa">⏳ Tic sta pensando…</span>';
  S.citati = new Set(); evidenzia(); disegnaPensiero([]);
  const invia = S.box.querySelector('#cv-invia'); invia.disabled = true;
  try {
    const { chiediTic } = await import('./ai.js');
    const r = await chiediTic(testo, '', 'SEI NEL "CERVELLO" DI GROVIGLIO, la vista in cui i neuroni sono gli elementi dell\'utente. Rispondi in modo breve (al massimo 8 righe) e cita OGNI elemento o procedura rilevante con il link groviglio://codice (il suo titolo come testo): i neuroni citati si illuminano nel cervello.');
    corpo.innerHTML = mdSicuro(r); import('./apri.js').then(m => m.preparaBottoni(corpo));
    const codici = [...r.matchAll(/groviglio:\/\/#?([0-9a-f]{4,12})|\[#([0-9a-f]{6})\]/gi)].map(m => (m[1] || m[2]).toLowerCase());
    const indici = []; for (const c of codici) { const i = S.dati.neuroni.findIndex(n => n.codice.startsWith(c)); if (i >= 0 && !indici.includes(i)) indici.push(i); }
    S.citati = new Set(indici); evidenzia(); disegnaPensiero(indici);
    const nota = document.createElement('div'); nota.className = 'cv-nota';
    nota.textContent = indici.length ? `✨ ${indici.length} ${indici.length === 1 ? 'neurone illuminato' : 'neuroni illuminati'}` : 'Nessun neurone citato in questa risposta.'; corpo.appendChild(nota);
    if (indici.length) centraSu(indici);
  } catch (e) {
    corpo.innerHTML = `<b>❌ Errore:</b> ${esc(e.message || 'errore sconosciuto')}`;
    (await import('./logger.js')).log(`Errore Cervello: ${e.message}`, 'errore');
  } finally { invia.disabled = false; }
}

/** Ruota il cervello in modo che il centro dei neuroni citati sia rivolto verso l'utente */
function centraSu(indici) {
  const c = indici.reduce((a, i) => { const p = S.dati.neuroni[i].pos; return [a[0] + p[0], a[1] + p[1], a[2] + p[2]]; }, [0, 0, 0]).map(v => v / indici.length);
  S.mira = { yaw: Math.atan2(-c[0], c[2]) || 0, pitch: Math.max(-0.6, Math.min(0.6, Math.atan2(c[1], Math.hypot(c[0], c[2]) || 1))) };
}

/* ─── Ciclo di disegno ─── */
function fotogramma(ora) {
  _rafId = 0;
  if (!S || !S.box.isConnected || !S.box.offsetParent) return;                       // vista non visibile: mi fermo (riparto quando riapri la vista)
  if (document.hidden) { _rafId = requestAnimationFrame(fotogramma); return; }
  const dt = Math.min(0.05, (ora - S.tPrec) / 1000); S.tPrec = ora; const t = (ora - S.t0) / 1000;
  if (S.mira) {                                                                       // animazione verso i neuroni citati
    const d = a => Math.atan2(Math.sin(a), Math.cos(a));
    S.rot.yaw += d(S.mira.yaw - S.rot.yaw) * Math.min(1, dt * 3); S.rot.pitch += (S.mira.pitch - S.rot.pitch) * Math.min(1, dt * 3);
    if (Math.abs(d(S.mira.yaw - S.rot.yaw)) < 0.01) S.mira = null;
  } else if (S.auto && S.puntatori.size === 0 && ora - S.ultimaInterazione > 1500 && S.scelto < 0 && !S.citati.size) S.rot.yaw += dt * 0.12;
  S.root.rotation.set(S.rot.pitch, S.rot.yaw, 0, 'XYZ'); S.camera.position.z += (S.zoom - S.camera.position.z) * Math.min(1, dt * 8);
  // dolce respiro dei neuroni evidenziati
  const gl = S.nodi.geometry.attributes.glow; let cambiato = false;
  for (let i = 0; i < gl.array.length; i++) { const d = S.glowTarget[i] - gl.array[i]; if (Math.abs(d) > 0.002) { gl.array[i] += d * Math.min(1, dt * 7); cambiato = true; } }
  if (cambiato) gl.needsUpdate = true;
  for (const m of [S.nodi.material, S.sfondo.material, S.pulsazioni?.material]) if (m) m.uniforms.uTempo.value = t;
  if (S.pulsazioni) {                                                                 // impulsi di luce lungo le sinapsi
    const pa = S.pulsazioni.geometry.attributes.position;
    S.impulsi.forEach((p, i) => { p.t += dt * p.v; if (p.t > 1) p.t -= 1; const f = p.t * SEG, k = Math.min(SEG - 1, Math.floor(f)), u = f - k, a = p.arco;
      for (let j = 0; j < 3; j++) pa.array[i * 3 + j] = a[k * 3 + j] * (1 - u) + a[(k + 1) * 3 + j] * u; });
    pa.needsUpdate = true;
  }
  S.renderer.render(S.scene, S.camera);
  _rafId = requestAnimationFrame(fotogramma);
}

/* ─── Pagina ─── */
export async function renderCervello() {
  const box = document.getElementById('cervello-container'); if (!box) return;
  if (!box.querySelector('#cv-canvas')) {
    box.innerHTML = `<div class="cv-wrap">
      <canvas id="cv-canvas" aria-label="Cervello 3D dei tuoi elementi"></canvas>
      <div class="cv-hud cv-sx"><div class="cv-titolo">CERVELLO</div><div class="cv-sotto" id="cv-stat">carico i neuroni…</div></div>
      <div class="cv-hud cv-dx">
        <button type="button" class="cv-bt" id="cv-rot" title="Rotazione automatica">⟳</button>
        <button type="button" class="cv-bt" id="cv-leggero" title="Modo leggero (meno effetti, per telefoni lenti)">⚡</button>
        <button type="button" class="cv-bt" id="cv-reset" title="Riporta la vista al centro">◎</button></div>
      <div class="cv-legenda" id="cv-leg"></div>
      <div class="cv-tip" id="cv-tip" hidden></div>
      <div class="cv-card" id="cv-card" hidden></div>
      <div class="cv-risp" id="cv-risp" hidden><div class="cv-risp-t"><span>✦ TIC</span><button type="button" class="cv-bt" id="cv-risp-x" aria-label="Chiudi la risposta">✕</button></div><div class="cv-risp-c pr-md" id="cv-risp-c"></div></div>
      <form class="cv-barra" id="cv-form" autocomplete="off"><input id="cv-q" type="text" placeholder="Chiedi al cervello… (es. cosa riguarda il reso del cliente Rossi?)" aria-label="Domanda a Tic"><button type="submit" class="cv-bt cv-bt-p" id="cv-invia">Chiedi</button></form>
      <div class="cv-fallback" id="cv-fallback" hidden>🧠 Il tuo dispositivo non supporta la grafica 3D (WebGL). Usa la <b>Mappa collegamenti</b>: mostra gli stessi collegamenti in 2D.</div></div>`;
  }
  if (!webglOk()) { box.querySelector('#cv-fallback').hidden = false; box.querySelector('#cv-canvas').hidden = true; box.querySelector('#cv-stat').textContent = 'WebGL non disponibile'; return; }
  try {
    if (!S || !S.box.isConnected || S.box !== box) { if (S) { cancelAnimationFrame(_rafId); S.renderer.dispose(); S = null; } await iniziaScena(box); legaControlli(box); }
    S.dati = await caricaDati(); S.hover = S.scelto = -1; S.citati = new Set();
    const mostra = await leggiMostra(); S.nascosti.delete('ticket'); S.nascosti.delete('task'); if (!mostra.ticket) S.nascosti.add('ticket'); if (!mostra.task) S.nascosti.add('task');
    costruisciOggetti(); legenda(); adatta(); applicaFiltri();
    box.querySelector('#cv-card').hidden = true;
    if (!_rafId) _rafId = requestAnimationFrame(fotogramma);
  } catch (e) {
    box.querySelector('#cv-stat').textContent = 'Errore: ' + (e.message || e);
    (await import('./logger.js')).log(`Cervello: ${e.message}`, 'errore');
  }
}

function legenda() {
  const leg = S.box.querySelector('#cv-leg'); const conta = {}; S.dati.neuroni.forEach(n => { conta[n.tipo] = (conta[n.tipo] || 0) + 1; });
  leg.innerHTML = Object.entries(TIPI).filter(([k]) => conta[k]).map(([k, T]) => `<button type="button" class="cv-chip ${S.nascosti.has(k) ? 'spento' : ''}" data-t="${k}" title="Mostra o nascondi: ${T.et}"><span class="cv-pallino" style="background:${T.col}"></span>${T.et} <b>${conta[k]}</b></button>`).join('');
  leg.querySelectorAll('.cv-chip').forEach(b => b.addEventListener('click', async () => {
    const k = b.dataset.t; S.nascosti.has(k) ? S.nascosti.delete(k) : S.nascosti.add(k); b.classList.toggle('spento'); applicaFiltri();
    if (k === 'ticket' || k === 'task') await impostaMostra({ [k]: !S.nascosti.has(k) });     // vale anche per Mappa, Albero e Tabella
  }));
}

function legaControlli(box) {
  const rot = box.querySelector('#cv-rot'), lg = box.querySelector('#cv-leggero');
  const aggiorna = () => { rot.classList.toggle('attivo', S.auto); lg.classList.toggle('attivo', S.leggero); rot.setAttribute('aria-pressed', S.auto); lg.setAttribute('aria-pressed', S.leggero); };
  rot.onclick = () => { S.auto = !S.auto; salvaPref('auto', S.auto); aggiorna(); };
  lg.onclick = () => { S.leggero = !S.leggero; salvaPref('leggero', S.leggero); aggiorna(); costruisciOggetti(); evidenzia(); applicaFiltri(); adatta(); };
  box.querySelector('#cv-reset').onclick = () => { S.rot.yaw = -0.5; S.rot.pitch = 0.18; S.zoom = 3.6; S.citati = new Set(); selezionaNeurone(-1); evidenzia(); disegnaPensiero([]); };
  box.querySelector('#cv-risp-x').onclick = () => { box.querySelector('#cv-risp').hidden = true; S.citati = new Set(); evidenzia(); disegnaPensiero([]); };
  box.querySelector('#cv-form').addEventListener('submit', e => { e.preventDefault(); const q = box.querySelector('#cv-q'); const t = q.value.trim(); if (!t) return; q.value = ''; chiedi(t); });
  aggiorna();
}

/** Solo per i test automatici */
export const _statoCervello = () => S;
