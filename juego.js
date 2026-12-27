// PIUM – Láser Tag AR. © 2026. Todos los derechos reservados.
import * as THREE from './vendor/three.module.min.js';
import { FilesetResolver, PoseLandmarker } from './vendor/vision_bundle.mjs';

/* ===================== configuración ===================== */
const Q = new URLSearchParams(location.search);
const DEBUG = Q.has('debug');
const CFG = {
  supaUrl: 'https://qekvgdgexxrvwoptoain.supabase.co',
  supaKey: 'sb_publishable_etpb56MgVSL9tWVBnijr6g_FpOBR__b',
  net: Q.get('net') || 'supabase',          // 'local' = pruebas en el mismo navegador
  matchSecs: +(Q.get('secs') || 180),
  maxHp: 500, respawnMs: 3000, nades: 2, nadeDmg: 150,
  headMult: 1.5, limbMult: 0.7, baseFov: 45, aimZoom: 1.7,
};
const GUNS = {
  fusil:    { name: 'Cóndor', kind: 'Fusil de asalto', desc: 'Automático y equilibrado. Rinde a cualquier distancia.', mode: 'auto', dmg: 24, rpm: 600, mag: 30, reload: 2100, spread: .03, aimSpread: .007, kick: .011, maxBloom: .05, zoom: 1.6, pellets: 1, r0: 8, r1: 16, minMult: .7, recoil: .7, bars: [55, 70, 80, 75] },
  subfusil: { name: 'Víbora', kind: 'Subfusil', desc: 'Ráfagas rapidísimas. Letal de cerca, flojo de lejos.', mode: 'auto', dmg: 15, rpm: 900, mag: 35, reload: 1700, spread: .04, aimSpread: .016, kick: .007, maxBloom: .06, zoom: 1.35, pellets: 1, r0: 4, r1: 9, minMult: .5, recoil: .4, bars: [35, 100, 40, 45] },
  franco:   { name: 'Halcón', kind: 'Francotirador', desc: 'Un tiro, un rival. MIRA abre la mira telescópica. Cerrojo lento.', mode: 'bolt', dmg: 260, head: 2, rpm: 40, mag: 5, reload: 2800, spread: .09, aimSpread: .0008, kick: 0, maxBloom: 0, zoom: 3.6, scope: true, pellets: 1, r0: 99, r1: 99, minMult: 1, recoil: 2.2, bars: [100, 10, 100, 100] },
  escopeta: { name: 'Toro', kind: 'Escopeta', desc: '8 perdigones por tiro. Arrasa de cerca. Se recarga cartucho por cartucho.', mode: 'pump', dmg: 22, rpm: 66, mag: 6, reload: 520, shells: true, spread: .065, aimSpread: .05, kick: 0, maxBloom: 0, zoom: 1.25, pellets: 8, r0: 2.5, r1: 6, minMult: .3, recoil: 2, bars: [90, 18, 20, 30] },
  pistola:  { name: 'Puma', kind: 'Pistola', desc: 'Arma secundaria. Rápida de sacar.', mode: 'semi', dmg: 38, rpm: 330, mag: 12, reload: 1300, spread: .022, aimSpread: .007, kick: .012, maxBloom: .04, zoom: 1.3, pellets: 1, r0: 5, r1: 10, minMult: .6, recoil: .9, secondary: true, bars: [45, 45, 50, 65] },
};
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const store = {
  get(k, d) { try { const v = localStorage.getItem('pium.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pium.' + k, JSON.stringify(v)); } catch (e) { } },
};
const S = {            // preferencias guardadas
  nick: store.get('nick', ''), gun: store.get('gun', 'fusil'), boxes: store.get('boxes', true),
  sound: store.get('sound', true), gyroOff: store.get('gyroOff', 0), best: store.get('best', 0),
};
if (!GUNS[S.gun] || GUNS[S.gun].secondary) S.gun = 'fusil';
const myId = Math.random().toString(36).slice(2, 10);
const RN = window.ReactNativeWebView || null;
const toRN = o => { try { RN && RN.postMessage(JSON.stringify(o)); } catch (e) { } };
const vibrate = ms => { if (RN) toRN({ t: 'vib', ms }); else try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { } };

/* ===================== interfaz básica ===================== */
const cam = $('cam');
let curScreen = 'home', prevScreen = 'home';
function show(name) {
  if (name !== curScreen) prevScreen = curScreen;
  curScreen = name;
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('on'));
  $('s-' + name).classList.add('on');
  if (name === 'pause' || name === 'result') $('s-game').classList.add('on');
  document.body.classList.toggle('menu', !['game', 'pause', 'result'].includes(name));
}
let toastT = 0;
function toast(msg, ms = 2600) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
function loading(msg) { $('loading').classList.toggle('on', !!msg); if (msg) $('loading-t').textContent = msg; }
function banner(msg) { const b = $('banner'); b.textContent = msg; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
let hintT = 0;
function hint(msg, ms = 4000) { const h = $('hint'); h.textContent = msg; h.classList.add('on'); clearTimeout(hintT); hintT = setTimeout(() => h.classList.remove('on'), ms); }
const errors = [];
function logErr(where, e) { const m = where + ': ' + (e && (e.message || e.name) || e); errors.push(m); if (errors.length > 6) errors.shift(); console.warn(m); }
window.addEventListener('error', e => logErr('error', e.message));
window.addEventListener('unhandledrejection', e => logErr('promesa', e.reason));

/* ===================== sonido (sintetizado) ===================== */
const AU = { ctx: null };
function actx() { if (!AU.ctx) { try { AU.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { } } if (AU.ctx && AU.ctx.state === 'suspended') AU.ctx.resume(); return AU.ctx; }
function tone({ f = 440, f2 = 0, d = .12, type = 'square', g = .16, at = 0 }) {
  if (!S.sound) return; const c = actx(); if (!c) return;
  const t = c.currentTime + at, o = c.createOscillator(), v = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + d);
  v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(.0008, t + d);
  o.connect(v).connect(c.destination); o.start(t); o.stop(t + d + .02);
}
function noise({ d = .15, g = .2, at = 0, lp = 1800, pow = 1 }) {
  if (!S.sound) return; const c = actx(); if (!c) return;
  const n = Math.floor(c.sampleRate * d), buf = c.createBuffer(1, n, c.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, pow);
  const s = c.createBufferSource(), v = c.createGain(), fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp;
  s.buffer = buf; v.gain.value = g; s.connect(fl).connect(v).connect(c.destination); s.start(c.currentTime + at);
}
const SFX = {
  shot(k) {
    if (k === 'franco') { noise({ d: .5, g: .55, lp: 2200, pow: 2.2 }); tone({ f: 110, f2: 38, d: .45, type: 'sine', g: .5 }); noise({ d: 1.1, g: .1, lp: 700, at: .08 }); }
    else if (k === 'escopeta') { noise({ d: .38, g: .6, lp: 1500, pow: 2 }); tone({ f: 90, f2: 35, d: .35, type: 'sine', g: .5 }); }
    else if (k === 'subfusil') { noise({ d: .09, g: .32, lp: 4200, pow: 3 }); tone({ f: 190, f2: 70, d: .07, type: 'square', g: .1 }); }
    else if (k === 'pistola') { noise({ d: .12, g: .4, lp: 3600, pow: 3 }); tone({ f: 170, f2: 60, d: .1, type: 'sine', g: .3 }); }
    else { noise({ d: .15, g: .42, lp: 3000, pow: 2.6 }); tone({ f: 140, f2: 48, d: .13, type: 'sine', g: .38 }); }
  },
  pump() { noise({ d: .06, g: .22, lp: 2500, at: .25 }); noise({ d: .07, g: .25, lp: 1800, at: .45 }); },
  bolt() { noise({ d: .05, g: .2, lp: 3000, at: .35 }); tone({ f: 900, d: .03, g: .06, at: .35 }); noise({ d: .06, g: .22, lp: 2200, at: .85 }); },
  shell() { noise({ d: .05, g: .2, lp: 2600 }); tone({ f: 320, d: .04, g: .05 }); },
  swap() { noise({ d: .09, g: .15, lp: 1500 }); },
  hit() { tone({ f: 1700, d: .05, type: 'sine', g: .2 }); },
  head() { tone({ f: 1900, d: .05, type: 'sine', g: .22 }); tone({ f: 2500, d: .08, type: 'sine', g: .22, at: .05 }); },
  hurt() { noise({ d: .18, g: .3, lp: 700 }); tone({ f: 150, f2: 70, d: .2, type: 'sawtooth', g: .16 }); },
  empty() { tone({ f: 220, d: .04, type: 'square', g: .08 }); },
  reload() { noise({ d: .05, g: .2, lp: 2500 }); noise({ d: .06, g: .24, lp: 2000, at: .55 }); },
  ready() { noise({ d: .04, g: .22, lp: 3500 }); tone({ f: 700, d: .03, g: .05, type: 'square' }); },
  beep() { tone({ f: 660, d: .12, type: 'sine', g: .2 }); },
  go() { tone({ f: 990, d: .35, type: 'sine', g: .22 }); },
  ko() { [523, 659, 784, 1047].forEach((f, i) => tone({ f, d: .12, type: 'square', g: .13, at: i * .07 })); },
  dead() { tone({ f: 400, f2: 60, d: .6, type: 'sawtooth', g: .2 }); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone({ f, d: .2, type: 'triangle', g: .2, at: i * .12 })); },
  lose() { [440, 370, 311, 220].forEach((f, i) => tone({ f, d: .25, type: 'triangle', g: .18, at: i * .16 })); },
  nade() { tone({ f: 300, f2: 1600, d: .9, type: 'sine', g: .12 }); },
  boom() { noise({ d: .5, g: .4, lp: 900 }); tone({ f: 120, f2: 40, d: .5, type: 'sine', g: .3 }); },
  charge() { tone({ f: 700, f2: 1500, d: .8, type: 'triangle', g: .05 }); },
};

/* ===================== cámara ===================== */
const Cam = { on: false, fail: '' };
async function startCamera() {
  if (Cam.on) return true;
  try {
    if (Q.get('video')) { cam.src = Q.get('video'); cam.loop = true; cam.muted = true; await cam.play(); Cam.on = true; return true; }
    const st = await Promise.race([
      navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }),
      new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('sin respuesta'), { name: 'Tiempo agotado' })), 20000)),
    ]);
    cam.srcObject = st; await cam.play(); Cam.on = true; Cam.fail = ''; return true;
  } catch (e) { Cam.fail = (e && e.name) || 'error'; logErr('cámara', e); return false; }
}

/* ===================== visión: detección de personas ===================== */
const Vision = { lm: null, ready: false, loading: null, poses: [], ts: 0, last: 0, delegate: '', n: 0, fpsT: 0, fps: 0, fake: false };
function initVision() {
  if (Vision.ready) return Promise.resolve(true);
  if (Vision.loading) return Vision.loading;
  Vision.loading = (async () => {
    try {
      const fs = await FilesetResolver.forVisionTasks('./vendor/wasm');
      const mk = delegate => PoseLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: './vendor/pose_landmarker_lite.task', delegate },
        runningMode: 'VIDEO', numPoses: 2, minPoseDetectionConfidence: .5, minPosePresenceConfidence: .5, minTrackingConfidence: .5,
      });
      const want = Q.get('delegate') || 'GPU';
      try { Vision.lm = await mk(want); Vision.delegate = want; }
      catch (e) { logErr('IA GPU', e); Vision.lm = await mk('CPU'); Vision.delegate = 'CPU'; }
      try {   // calentamiento: la primera detección compila la IA y tarda varios segundos
        const c = document.createElement('canvas'); c.width = 320; c.height = 180; c.getContext('2d').fillRect(0, 0, 320, 180);
        Vision.lm.detectForVideo(c, performance.now());
      } catch (e) { logErr('IA calentamiento', e); }
      Vision.ready = true; return true;
    } catch (e) { logErr('IA', e); Vision.loading = null; return false; }
  })();
  return Vision.loading;
}
function visionTick(now) {
  if (!Vision.ready || cam.readyState < 2 || !cam.videoWidth) return;
  if (now - Vision.last < 66) return;
  Vision.last = now;
  try {
    const r = Vision.lm.detectForVideo(cam, now);
    Vision.poses = r.landmarks || []; Vision.ts = now; Vision.n++;
    if (now - Vision.fpsT > 1000) { Vision.fps = Vision.n; Vision.n = 0; Vision.fpsT = now; }
  } catch (e) {
    logErr('detección', e);
    if (Vision.delegate === 'GPU' && !Vision.retried) {            // un intento en CPU si la GPU falla en caliente
      Vision.retried = true; Vision.ready = false; Vision.loading = null;
      Q.set('delegate', 'CPU'); initVision();
    }
  }
}
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function segDist(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy; let t = l ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l : 0; t = clamp(t, 0, 1); return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)); }
function inPoly(p, pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; }
const LIMBS = [[11, 13, .4], [13, 15, .4], [12, 14, .4], [14, 16, .4], [23, 25, .5], [25, 27, .5], [24, 26, .5], [26, 28, .5]];
function posesFresh(now) { return Vision.poses.length && now - Vision.ts < 450; }
/** ¿Qué zona del rival hay en el punto (px,py) del video? 'head' | 'body' | 'limb' | null */
function zoneAt(px, py, now) {
  if (Vision.fake) return { z: 'body', d: 3 };
  if (!posesFresh(now)) return null;
  const W = cam.videoWidth, H = cam.videoHeight, p = { x: px, y: py };
  let best = null;
  for (const lm of Vision.poses) {
    const P = i => ({ x: lm[i].x * W, y: lm[i].y * H, v: lm[i].visibility === undefined ? 1 : lm[i].visibility });
    const ls = P(11), rs = P(12), le = P(7), re = P(8), nose = P(0);
    let sw = (ls.v > .3 && rs.v > .3) ? dist2(ls, rs) : 0;
    const ew = (le.v > .3 && re.v > .3) ? dist2(le, re) : 0;
    if (sw < ew * 1.6) sw = ew * 2.3;                              // de frente los hombros miden ~2.3 orejas
    if (sw < 6) continue;
    const dm = clamp(.51 / (sw / H), .4, 40);                      // distancia aproximada en metros (hombros ~42 cm)
    const hc = nose.v > .3 ? nose : { x: (le.x + re.x) / 2, y: (le.y + re.y) / 2 };
    if (dist2(p, hc) <= Math.max(ew * .8, sw * .34)) return { z: 'head', d: dm };
    const quad = [ls, rs, P(24), P(23)];
    let body = inPoly(p, quad);
    if (!body) for (let i = 0; i < 4; i++) if (segDist(p, quad[i], quad[(i + 1) % 4]) < sw * .15) { body = true; break; }
    if (!body && segDist(p, hc, { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 }) < sw * .2) body = true;   // cuello
    if (body) { best = { z: 'body', d: dm }; continue; }
    if (!best) for (const [a, b, mv] of LIMBS) { const A = P(a), B = P(b); if (A.v > mv && B.v > mv && segDist(p, A, B) < sw * .17) { best = { z: 'limb', d: dm }; break; } }
  }
  return best;
}

/* ===================== 3D: arma, rayos y drones ===================== */
const R = { ok: false, zoom: 1, recoil: 0, beams: [], drones: [], reloadK: 0 };
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
function init3D() {
  try {
    R.renderer = new THREE.WebGLRenderer({ canvas: $('gl'), alpha: true, antialias: true, powerPreference: 'high-performance' });
    R.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    R.scene = new THREE.Scene();
    R.cam = new THREE.PerspectiveCamera(CFG.baseFov, innerWidth / innerHeight, .02, 100);
    R.scene.add(R.cam);
    R.scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x202840, 1.5));
    const dl = new THREE.DirectionalLight(0xffffff, 2.4); dl.position.set(-1.5, 2.5, 1.5); R.cam.add(dl);
    const dl2 = new THREE.DirectionalLight(0xbfd4ff, 1.1); dl2.position.set(2, .5, -1); R.cam.add(dl2);
    R.holder = new THREE.Group(); R.cam.add(R.holder);
    R.world = new THREE.Group(); R.scene.add(R.world);
    R.ok = true; setGun(S.gun); resize3D();
  } catch (e) { R.ok = false; logErr('3D', e); }
}
function resize3D() {
  const fx = $('fx'); fx.width = innerWidth; fx.height = innerHeight;
  if (!R.ok) return;
  R.renderer.setSize(innerWidth, innerHeight, false); R.cam.aspect = innerWidth / innerHeight; R.cam.updateProjectionMatrix();
}
/* --- modelos de armas (originales, hechos por código) ---
   Coordenadas de diseño: u = hacia adelante (cañón), v = arriba, x = derecha. */
const MAT = {};
function mats() {
  if (MAT.metal) return MAT;
  const M = (c, m, r) => new THREE.MeshStandardMaterial({ color: c, metalness: m, roughness: r });
  MAT.metal = M(0x2c3036, .55, .42); MAT.metal2 = M(0x444a53, .55, .36); MAT.black = M(0x14161a, .15, .62);
  MAT.wood = M(0x8a5426, .05, .5); MAT.wood2 = M(0x6a3d18, .05, .58); MAT.olive = M(0x5b6144, .05, .72);
  MAT.glove = M(0x1b1e22, .05, .85); MAT.sleeve = M(0x4b5a3a, 0, .95); MAT.brass = M(0xc9a04a, .7, .35);
  MAT.lens = new THREE.MeshBasicMaterial({ color: 0x48a8ff, transparent: true, opacity: .6 });
  return MAT;
}
function ext(pts, depth, mat, bevel = .0025) {       // perfil lateral con grosor
  const sh = new THREE.Shape(); pts.forEach(([u, v], i) => i ? sh.lineTo(u, v) : sh.moveTo(u, v)); sh.closePath();
  const d = Math.max(.001, depth - 2 * bevel);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 });
  geo.translate(0, 0, -d / 2);
  const m = new THREE.Mesh(geo, mat); m.rotation.y = Math.PI / 2; return m;
}
function tube(r, u0, u1, v, mat, x = 0, rFront = r, seg = 18) {   // cilindro a lo largo del cañón
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, rFront, Math.abs(u1 - u0), seg), mat);
  o.rotation.x = Math.PI / 2; o.position.set(x, v, -(u0 + u1) / 2); return o;
}
function bx(du, dv, dx, u, v, mat, x = 0) { const o = new THREE.Mesh(new THREE.BoxGeometry(dx, dv, du), mat); o.position.set(x, v, -u); return o; }
function limb(a, b, r, mat) {                        // a,b = [x, v, u]
  const A = new THREE.Vector3(a[0], a[1], -a[2]), B = new THREE.Vector3(b[0], b[1], -b[2]), d = B.clone().sub(A), len = d.length();
  const o = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 12), mat);
  o.position.copy(A).addScaledVector(d, .5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return o;
}
function hand(g, at, elbow, r = .034) {              // guante + antebrazo
  const m = mats();
  const palm = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), m.glove); palm.scale.set(1, 1.15, 1.25); palm.position.set(at[0], at[1], -at[2]); g.add(palm);
  const k = .32, wr = [at[0] + (elbow[0] - at[0]) * k, at[1] + (elbow[1] - at[1]) * k, at[2] + (elbow[2] - at[2]) * k];
  g.add(limb(at, wr, r * .92, m.glove)); g.add(limb(wr, elbow, r * 1.12, m.sleeve));
}
let flashTex = null;
function makeFlash(size) {
  if (!flashTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    const gr = x.createRadialGradient(64, 64, 2, 64, 64, 62); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,225,130,.95)'); gr.addColorStop(.6, 'rgba(255,140,30,.45)'); gr.addColorStop(1, 'rgba(255,90,0,0)');
    x.fillStyle = gr; x.beginPath();
    for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283, rr = i % 2 ? 22 : 62; x.lineTo(64 + Math.cos(a) * rr, 64 + Math.sin(a) * rr); }
    x.closePath(); x.fill(); x.beginPath(); x.arc(64, 64, 26, 0, 6.283); x.fill();
    flashTex = new THREE.CanvasTexture(c);
  }
  const mat = new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const f = new THREE.Group(), geo = new THREE.PlaneGeometry(size, size);
  const a = new THREE.Mesh(geo, mat); f.add(a);
  const b = new THREE.Mesh(geo, mat); b.rotation.y = Math.PI / 2; b.scale.set(1.6, .6, 1); b.position.z = -size * .45; f.add(b);
  const c2 = new THREE.Mesh(geo, mat); c2.rotation.x = Math.PI / 2; c2.scale.set(.6, 1.6, 1); c2.position.z = -size * .45; f.add(c2);
  f.visible = false; return f;
}
function buildGun(key, withHands = true) {
  const m = mats(), g = new THREE.Group(), ud = g.userData; let mz = [.6, 0];
  ud.stock = []; const stock = o => { ud.stock.push(o); g.add(o); };   // la culata se oculta al apuntar (queda detrás del ojo)
  if (key === 'fusil') {
    g.add(ext([[-.13, -.028], [.17, -.028], [.17, .03], [-.13, .03]], .044, m.metal));                         // cajón
    g.add(ext([[-.12, .03], [.15, .03], [.14, .046], [-.11, .046]], .038, m.metal2));                          // tapa
    g.add(ext([[.17, -.03], [.38, -.024], [.38, .012], [.17, .018]], .05, m.wood));                            // guardamano
    g.add(ext([[.17, .022], [.36, .02], [.36, .046], [.17, .048]], .036, m.wood2));
    g.add(tube(.0085, .38, .63, .0, m.metal)); g.add(tube(.0065, .36, .48, .034, m.metal));                   // cañón y tubo de gases
    g.add(bx(.02, .055, .016, .48, .018, m.metal)); g.add(tube(.0125, .63, .68, 0, m.metal, 0, .0115));       // bloque y bocacha
    g.add(bx(.014, .05, .01, .6, .03, m.metal)); g.add(bx(.004, .02, .003, .6, .064, m.metal));               // punto de mira
    g.add(bx(.03, .016, .028, .12, .054, m.metal));                                                            // alza
    g.add(ext([[.03, -.028], [.095, -.028], [.125, -.1], [.17, -.19], [.115, -.21], [.07, -.11]], .028, m.metal2));   // cargador curvo
    g.add(ext([[-.1, -.028], [-.05, -.028], [-.075, -.13], [-.125, -.12]], .032, m.wood2));                    // empuñadura
    g.add(bx(.08, .005, .018, -.01, -.068, m.metal)); g.add(bx(.005, .028, .006, -.02, -.046, m.metal));      // guardamonte y gatillo
    stock(ext([[-.13, .03], [-.13, -.022], [-.2, -.03], [-.38, -.085], [-.39, .018], [-.22, .034]], .038, m.wood));  // culata
    stock(bx(.012, .11, .042, -.392, -.034, m.black));
    mz = [.69, 0]; ud.hip = [.15, -.15, -.6, .02, .13, -.03]; ud.aim = [0, -.079, -.36]; ud.eject = [.03, .03, .05];
    if (withHands) { hand(g, [.012, -.085, -.09], [.1, -.26, -.42]); hand(g, [-.012, -.04, .27], [-.26, -.24, -.12]); }
  } else if (key === 'subfusil') {
    g.add(ext([[-.12, -.03], [.16, -.03], [.16, .036], [-.12, .036]], .042, m.black));                         // cuerpo
    g.add(bx(.22, .008, .02, .02, .042, m.metal)); for (let i = 0; i < 7; i++) g.add(bx(.012, .006, .022, -.07 + i * .03, .048, m.metal2));  // riel
    g.add(tube(.017, .16, .28, .004, m.metal)); g.add(tube(.008, .28, .32, .004, m.metal2));                  // funda y cañón
    g.add(ext([[.03, -.03], [.078, -.03], [.09, -.21], [.045, -.21]], .024, m.metal2));                        // cargador recto
    g.add(ext([[-.09, -.03], [-.045, -.03], [-.07, -.125], [-.115, -.115]], .03, m.black));                    // empuñadura
    g.add(ext([[.11, -.03], [.146, -.03], [.14, -.115], [.112, -.115]], .028, m.black));                       // empuñadura delantera
    g.add(bx(.07, .005, .018, -.01, -.068, m.metal));
    for (const s of [-1, 1]) stock(bx(.2, .01, .008, -.22, .018, m.metal, s * .016));                          // culata plegable
    stock(bx(.016, .1, .04, -.326, -.012, m.black));
    g.add(bx(.01, .022, .005, .13, .062, m.metal)); g.add(bx(.016, .02, .02, -.09, .06, m.metal));
    mz = [.325, .004]; ud.hip = [.14, -.145, -.52, .02, .13, -.03]; ud.aim = [0, -.077, -.34]; ud.eject = [.03, .03, .04];
    if (withHands) { hand(g, [.012, -.085, -.08], [.1, -.26, -.42]); hand(g, [-.008, -.085, .127], [-.26, -.25, -.14]); }
  } else if (key === 'franco') {
    g.add(ext([[-.42, -.075], [-.42, .025], [-.28, .046], [-.1, .03], [.3, .018], [.3, -.022], [0, -.035], [-.12, -.035], [-.3, -.07]], .046, m.olive));   // culata y guardamano
    g.add(ext([[-.13, -.03], [-.075, -.03], [-.1, -.115], [-.155, -.1]], .034, m.olive));                      // empuñadura
    g.add(bx(.014, .11, .05, -.424, -.026, m.black));
    g.add(tube(.017, -.1, .15, .036, m.metal)); g.add(tube(.0108, .15, .78, .036, m.metal, 0, .0088));        // cajón y cañón
    g.add(tube(.0155, .78, .85, .036, m.metal2));                                                              // freno de boca
    g.add(tube(.019, -.08, .16, .098, m.black)); g.add(tube(.02, .16, .25, .098, m.black, 0, .029)); g.add(tube(.025, -.15, -.08, .098, m.black, 0, .02));   // mira telescópica
    const lens = new THREE.Mesh(new THREE.CircleGeometry(.026, 20), m.lens); lens.position.set(0, .098, -.2505); lens.rotation.y = Math.PI; g.add(lens);
    const t1 = new THREE.Mesh(new THREE.CylinderGeometry(.011, .011, .022, 12), m.black); t1.position.set(0, .125, -.04); g.add(t1);
    const t2 = new THREE.Mesh(new THREE.CylinderGeometry(.011, .011, .022, 12), m.black); t2.rotation.z = Math.PI / 2; t2.position.set(.028, .098, -.04); g.add(t2);
    g.add(bx(.02, .034, .022, -.01, .066, m.metal)); g.add(bx(.02, .034, .022, .1, .066, m.metal));           // anillas
    const bh = new THREE.Mesh(new THREE.CylinderGeometry(.005, .005, .05, 8), m.metal2); bh.rotation.z = -1.1; bh.position.set(.036, .024, .07); g.add(bh);
    const bk = new THREE.Mesh(new THREE.SphereGeometry(.011, 10, 8), m.black); bk.position.set(.058, .012, .07); g.add(bk);                                    // cerrojo
    g.add(bx(.07, .045, .028, .03, -.052, m.metal));                                                           // cargador
    for (const s of [-1, 1]) g.add(tube(.005, .16, .3, -.032, m.metal, s * .014));                             // bípode plegado
    mz = [.86, .036]; ud.hip = [.15, -.17, -.68, .02, .13, -.03]; ud.aim = [0, -.1, -.5]; ud.eject = [.03, .04, .02];
    if (withHands) { hand(g, [.012, -.085, -.12], [.1, -.26, -.44]); hand(g, [-.012, -.045, .2], [-.26, -.24, -.16]); }
  } else if (key === 'escopeta') {
    g.add(ext([[-.1, -.03], [.14, -.03], [.14, .036], [-.1, .036]], .044, m.metal));                           // cajón
    g.add(tube(.0125, .14, .66, .018, m.metal)); g.add(tube(.0115, .14, .6, -.012, m.metal2));                // cañón y tubo cargador
    g.add(bx(.016, .058, .032, .58, .003, m.metal));
    const pump = tube(.0235, .22, .41, -.012, m.wood, 0, .0235, 10); g.add(pump); ud.pump = pump; ud.pumpZ = pump.position.z;   // corredera
    stock(ext([[-.1, .032], [-.1, -.03], [-.16, -.035], [-.2, -.1], [-.25, -.09], [-.23, -.04], [-.42, -.1], [-.43, .0], [-.25, .032]], .04, m.wood2));     // culata con empuñadura
    stock(bx(.012, .105, .044, -.432, -.05, m.black));
    g.add(bx(.07, .005, .018, -.03, -.066, m.metal)); g.add(bx(.005, .026, .006, -.04, -.046, m.metal));
    const bead = new THREE.Mesh(new THREE.SphereGeometry(.004, 8, 6), m.brass); bead.position.set(0, .034, -.65); g.add(bead);
    mz = [.67, .018]; ud.hip = [.15, -.15, -.62, .02, .13, -.03]; ud.aim = [0, -.047, -.38]; ud.eject = [.03, .03, .04];
    if (withHands) { hand(g, [.012, -.075, -.19], [.1, -.26, -.46]); hand(g, [-.006, -.04, .31], [-.26, -.24, -.1]); }
  } else {  // pistola
    g.add(ext([[-.1, .012], [.1, .012], [.1, .05], [-.095, .05]], .03, m.metal));                              // corredera
    g.add(ext([[-.1, .014], [.1, .014], [.1, -.006], [0, -.014], [-.1, -.014]], .028, m.black));               // armazón
    g.add(ext([[-.1, -.012], [-.045, -.012], [-.075, -.125], [-.135, -.115]], .03, m.black));                  // empuñadura
    g.add(bx(.062, .005, .014, -.008, -.056, m.black)); g.add(bx(.005, .042, .014, .022, -.035, m.black)); g.add(bx(.004, .024, .005, -.02, -.032, m.metal2));
    g.add(tube(.007, .1, .108, .032, m.metal2)); for (let i = 0; i < 6; i++) g.add(bx(.004, .03, .031, -.085 + i * .009, .032, m.metal2));   // cañón y estrías
    g.add(bx(.006, .008, .004, .09, .055, m.metal2)); g.add(bx(.008, .008, .02, -.088, .055, m.metal2));
    mz = [.112, .032]; ud.hip = [.12, -.085, -.58, .02, .1, -.02]; ud.aim = [0, -.06, -.42]; ud.eject = [.02, .05, 0];
    if (withHands) { hand(g, [.006, -.07, -.09], [.09, -.24, -.44], .033); hand(g, [-.016, -.08, -.075], [-.22, -.25, -.4], .033); }
  }
  const mo = new THREE.Object3D(); mo.position.set(0, mz[1], -mz[0]); g.add(mo); ud.muzzle = mo;
  const fl = makeFlash(key === 'escopeta' || key === 'franco' ? .2 : key === 'pistola' ? .11 : .15); fl.position.copy(mo.position); g.add(fl); ud.flash = fl;
  ud.mode = GUNS[key].mode; ud.key = key;
  return g;
}
function setGun(key) {
  if (!R.ok) return;
  if (R.gun) R.holder.remove(R.gun);
  R.gun = buildGun(key); R.holder.add(R.gun); R.gunKey = key;
  for (const o of R.gun.userData.stock) o.visible = false;       // en primera persona la culata queda detrás del ojo
}
/* miniaturas para la pantalla de armas */
const THUMB = {};
function makeThumbs() {
  if (THUMB.done) return;
  THUMB.done = true;
  try {
    const tr = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); tr.setSize(560, 230, false);
    for (const key of Object.keys(GUNS)) {
      const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xffffff, 0x39405c, 2.4));
      const dl = new THREE.DirectionalLight(0xffffff, 2.6); dl.position.set(2, 3, 1); sc.add(dl);
      const g = buildGun(key, false); sc.add(g);
      const b = new THREE.Box3().setFromObject(g), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
      const cm = new THREE.PerspectiveCamera(20, 560 / 230, .05, 30), t = Math.tan(THREE.MathUtils.degToRad(10));
      const dist = Math.max(sz.z / (2 * t * 560 / 230), sz.y / (2 * t)) * .78;
      cm.position.copy(c).add(new THREE.Vector3(1, .16, -.28).normalize().multiplyScalar(dist)); cm.lookAt(c);
      tr.render(sc, cm); THUMB[key] = tr.domElement.toDataURL('image/png');
    }
    tr.dispose(); try { tr.forceContextLoss(); } catch (e) { }
  } catch (e) { logErr('miniaturas', e); }
}
/* trazadoras, fogonazo y casquillos */
function fireFx(dirs, key) {
  if (!R.ok) return;
  const ud = R.gun.userData, from = ud.muzzle.getWorldPosition(new THREE.Vector3()), g = GUNS[key];
  dirs.slice(0, 5).forEach(dir => addBeam(from, new THREE.Vector3().copy(R.cam.position).addScaledVector(dir, 40), 0xffe9a8, key === 'franco' ? .012 : .006, key === 'franco' ? 160 : 70));
  ud.flash.visible = true; ud.flash.rotation.z = Math.random() * 6.283; ud.flash.scale.setScalar(.8 + Math.random() * .5); R.flashUntil = performance.now() + 55;
  R.recoil = g.recoil;
  if (g.mode === 'auto' || g.mode === 'semi') casing();
}
function casing() {
  if (!R.ok) return;
  const e = R.gun.userData.eject, m = new THREE.Mesh(R.caseGeo || (R.caseGeo = new THREE.CylinderGeometry(.004, .004, .016, 6)), mats().brass);
  m.position.copy(R.gun.position).add(new THREE.Vector3(e[0], e[1], -e[2]));
  m.userData = { v: new THREE.Vector3(rnd(.5, .9), rnd(.5, .9), rnd(-.1, .2)), t0: performance.now(), w: rnd(8, 16) };
  R.holder.add(m); (R.cases || (R.cases = [])).push(m);
}
const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
function addBeam(from, to, color, w = .012, life = 120) {
  if (!R.ok) return;
  const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }));
  const d = _v.copy(to).sub(from), len = d.length();
  m.position.copy(from).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(_up, d.normalize()); m.scale.set(w, len, w);
  m.userData = { t0: performance.now(), life }; R.scene.add(m); R.beams.push(m);
}
/** Dirección del disparo en el mundo. ox,oy = desvío en fracción del alto del video. */
function shotDir(ox, oy) {
  const t = 2 * Math.tan(THREE.MathUtils.degToRad(R.cam.fov) / 2);
  return new THREE.Vector3(ox * t, -oy * t, -1).normalize().applyQuaternion(R.cam.quaternion);
}
/* --- sensores de giro (modo Solo) --- */
const Ori = { a: 0, b: 90, g: 0, has: false, n: 0, yaw: 0, pitch: 0 };
window.addEventListener('deviceorientation', e => { if (e.alpha === null || e.beta === null) return; Ori.a = e.alpha; Ori.b = e.beta; Ori.g = e.gamma; Ori.has = true; Ori.n++; }, true);
const _zee = new THREE.Vector3(0, 0, 1), _eu = new THREE.Euler(), _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
function screenAngle() {
  let a = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (typeof window.orientation === 'number' ? window.orientation : (innerWidth > innerHeight ? 90 : 0));
  return (a + S.gyroOff * 90) % 360;
}
function applyOrientation() {
  if (!R.ok) return;
  if (G.mode !== 'solo') { R.cam.quaternion.identity(); return; }
  if (Ori.has) {
    const d = THREE.MathUtils.degToRad;
    _eu.set(d(Ori.b), d(Ori.a), -d(Ori.g), 'YXZ'); R.cam.quaternion.setFromEuler(_eu); R.cam.quaternion.multiply(_q1);
    R.cam.quaternion.multiply(_q0.setFromAxisAngle(_zee, -d(screenAngle())));
  } else { _eu.set(Ori.pitch, Ori.yaw, 0, 'YXZ'); R.cam.quaternion.setFromEuler(_eu); }
}
let drag = null;   // sin sensor: se mira arrastrando el dedo
window.addEventListener('pointerdown', e => { if (G.mode === 'solo' && !Ori.has && e.target.id === 's-game') drag = { x: e.clientX, y: e.clientY }; });
window.addEventListener('pointermove', e => { if (!drag) return; Ori.yaw += (e.clientX - drag.x) * .004; Ori.pitch = clamp(Ori.pitch + (e.clientY - drag.y) * .004, -1.2, 1.2); drag = { x: e.clientX, y: e.clientY }; });
window.addEventListener('pointerup', () => drag = null);
function camYaw() { _v.set(0, 0, -1).applyQuaternion(R.cam.quaternion); return Math.atan2(_v.x, -_v.z); }
/* --- drones --- */
function makeDrone(hp, yaw, pitch, dist) {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(.34, 1), new THREE.MeshStandardMaterial({ color: 0x2a1030, emissive: 0xff3d9a, emissiveIntensity: .9, metalness: .4, roughness: .35, flatShading: true }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.56, .035, 8, 32), new THREE.MeshBasicMaterial({ color: 0x22e1ff }));
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(.46, .02, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffd23f })); ring2.rotation.x = Math.PI / 2;
  const eye = new THREE.Mesh(new THREE.SphereGeometry(.12, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); eye.position.z = .3;
  g.add(core, ring, ring2, eye);
  const d = { g, core, ring, ring2, hp, max: hp, yaw, pitch, dist, vy: rnd(-.25, .25), ph: rnd(0, 6), nextFire: 0, charge: 0, dying: 0 };
  R.world.add(g); R.drones.push(d); return d;
}
function dronePos(d, out) { const cp = Math.cos(d.pitch); return out.set(Math.sin(d.yaw) * cp * d.dist, Math.sin(d.pitch) * d.dist, -Math.cos(d.yaw) * cp * d.dist); }
function clearDrones() { for (const d of R.drones) R.world.remove(d.g); R.drones.length = 0; }

/* ===================== red: salas en tiempo real ===================== */
const Net = {
  ch: null, code: '', host: false, status: 'off', onmsg: null, sb: null,
  async ensureLib() {
    if (CFG.net === 'local' || window.supabase) return true;
    await new Promise((ok, no) => { const s = document.createElement('script'); s.src = './vendor/supabase.js'; s.onload = ok; s.onerror = () => no(new Error('no cargó la librería de red')); document.head.appendChild(s); });
    return true;
  },
  async join(code, host) {
    this.leave(); this.code = code; this.host = host; this.status = 'connecting';
    if (CFG.net === 'local') {
      this.ch = new BroadcastChannel('pium-' + code); this.ch.onmessage = e => this.onmsg && this.onmsg(e.data); this.status = 'on'; return true;
    }
    await this.ensureLib();
    if (!this.sb) this.sb = window.supabase.createClient(CFG.supaUrl, CFG.supaKey, { auth: { persistSession: false, autoRefreshToken: false }, realtime: { params: { eventsPerSecond: 40 } } });
    return new Promise(res => {
      let done = false; const fin = v => { if (!done) { done = true; res(v); } };
      const ch = this.sb.channel('pium-sala-' + code, { config: { broadcast: { self: false, ack: false } } });
      ch.on('broadcast', { event: 'm' }, ({ payload }) => this.onmsg && this.onmsg(payload));
      ch.subscribe(st => { if (st === 'SUBSCRIBED') { this.status = 'on'; fin(true); } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') { this.status = 'error'; fin(false); } else if (st === 'CLOSED') this.status = 'off'; });
      this.ch = ch; setTimeout(() => fin(this.status === 'on'), 9000);
    });
  },
  send(t, d) {
    if (!this.ch || this.status !== 'on') return;
    const payload = Object.assign({ t, f: myId }, d || {});
    try { if (CFG.net === 'local') this.ch.postMessage(payload); else this.ch.send({ type: 'broadcast', event: 'm', payload }); } catch (e) { logErr('red', e); }
  },
  leave() {
    if (!this.ch) return;
    try { this.send('bye'); if (CFG.net === 'local') this.ch.close(); else this.sb.removeChannel(this.ch); } catch (e) { }
    this.ch = null; this.status = 'off'; this.code = '';
  },
};

/* ===================== estado del juego ===================== */
const G = {
  mode: null, running: false, paused: false, hp: CFG.maxHp, ammo: 0, reloadUntil: 0, firing: false, aim: false, nextShot: 0,
  nades: CFG.nades, nadeAt: 0, slot: 0, mags: [0, 0], bloom: 0, switchUntil: 0, deadUntil: 0, invulnUntil: 0, tEnd: 0, deaths: 0, endAt: 0,
  foe: null, stats: null, wave: 0, kills: 0, waveAt: 0, pend: { d: 0, z: '' }, pendT: 0, onTarget: false,
};
const Lobby = { peers: new Map(), inRoom: false, helloT: 0, joinTs: 0, gid: '', started: false };
const newStats = () => ({ shots: 0, hits: 0, heads: 0, dmg: 0 });
const gunKey = () => (G.mode && G.slot === 1) ? 'pistola' : S.gun;
const gun = () => GUNS[gunKey()];
const nick = () => (S.nick || 'Jugador').slice(0, 12);

function updateHud() {
  const g = gun();
  $('hp-n').textContent = Math.max(0, Math.ceil(G.hp)); $('hp-bar').style.height = clamp(G.hp / CFG.maxHp * 100, 0, 100) + '%';
  document.querySelector('.bar.hp').classList.toggle('low', G.hp <= CFG.maxHp * .3);
  $('vig').classList.toggle('low', G.running && G.hp > 0 && G.hp <= CFG.maxHp * .3);
  $('am-n').textContent = (G.reloadUntil && !g.shells) ? '…' : G.ammo; $('am-bar').style.height = ((G.reloadUntil && !g.shells) ? 0 : G.ammo / g.mag * 100) + '%';
  $('am-l').textContent = g.name.toUpperCase(); $('b-swap').classList.toggle('act', G.slot === 1);
  $('nade-n').textContent = G.nades; $('b-nade').classList.toggle('busy', G.nades <= 0 || !!G.nadeAt);
  $('b-reload').classList.toggle('busy', !!G.reloadUntil);
  if (G.mode === 'duel' && G.foe) {
    $('sc-me').textContent = G.foe.deaths; $('sc-foe').textContent = G.deaths;
    $('foe-hp').style.width = clamp(G.foe.hp / CFG.maxHp * 100, 0, 100) + '%';
  } else if (G.mode === 'solo') { $('sc-me').textContent = G.kills; $('sc-foe').textContent = G.wave; }
}
function fmtTime(ms) { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function floatDmg(n, cls) { const e = document.createElement('div'); e.className = 'fl ' + (cls || ''); e.textContent = n; e.style.setProperty('--x', rnd(-60, 60) + 'px'); $('floats').appendChild(e); setTimeout(() => e.remove(), 750); }
function hitMark(head) { const h = $('hitmark'); h.classList.remove('show', 'head'); void h.offsetWidth; h.classList.add('show'); if (head) h.classList.add('head'); }
function setAim(on) { G.aim = on; $('b-aim').classList.toggle('act', on); }

function resetLife(now) {
  G.hp = CFG.maxHp; G.slot = 0; G.mags = [GUNS[S.gun].mag, GUNS.pistola.mag]; G.ammo = G.mags[0]; G.bloom = 0; G.switchUntil = 0;
  G.reloadUntil = 0; G.nades = CFG.nades; G.nadeAt = 0; G.nextShot = 0; G.firing = false; G.queued = false;
  G.invulnUntil = now + 1500; setAim(false); if (R.gunKey !== S.gun) setGun(S.gun);
}
async function prepare(needVision) {
  loading('Preparando la cámara…');
  const okCam = await startCamera();
  if (!okCam && !DEBUG) { loading(''); toast(Cam.fail === 'NotAllowedError' ? 'Necesito permiso de cámara para jugar. Actívalo y vuelve a entrar.' : 'No pude abrir la cámara (' + Cam.fail + ').', 5000); return false; }
  if (needVision) {
    loading('Cargando la IA que detecta al rival…');
    const ok = await initVision();
    if (!ok && !DEBUG) { loading(''); toast('No pude cargar la IA. Revisa tu internet y vuelve a intentar.', 5000); return false; }
  }
  try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => { }); } catch (e) { }
  loading(''); return true;
}
function countdown(then) {
  const c = $('count'); let n = 3; c.classList.add('on'); c.textContent = n; SFX.beep();
  const iv = setInterval(() => { n--; if (n > 0) { c.textContent = n; SFX.beep(); } else if (n === 0) { c.textContent = '¡YA!'; SFX.go(); vibrate(120); } else { clearInterval(iv); c.classList.remove('on'); then(); } }, 800);
  G.countIv = iv;
}

/* ---------- disparo ---------- */
function startReload(now) {
  const g = gun(); if (G.reloadUntil || G.ammo >= g.mag || now < G.switchUntil) return;
  G.reloadUntil = now + g.reload; if (g.shells) SFX.shell(); else SFX.reload(); if (g.scope) setAim(false); updateHud();
}
function switchGun(now) {
  if (!G.running || now < G.deadUntil || now < G.switchUntil) return;
  G.mags[G.slot] = G.ammo; G.slot ^= 1; G.ammo = G.mags[G.slot];
  G.reloadUntil = 0; G.firing = false; G.queued = false; G.bloom = 0; G.nextShot = 0; G.switchUntil = now + 450;
  setAim(false); setGun(gunKey()); R.swK = 1; SFX.swap(); updateHud();
}
function falloff(g, d) { return d <= g.r0 ? 1 : d >= g.r1 ? g.minMult : 1 - (1 - g.minMult) * (d - g.r0) / (g.r1 - g.r0); }
function shoot(now) {
  const g = gun(), key = gunKey();
  G.ammo--; G.stats.shots++; G.nextShot = now + 60000 / g.rpm; SFX.shot(key); vibrate(g.recoil > 1.5 ? 60 : 16);
  const base = (G.aim ? g.aimSpread : g.spread) + G.bloom * (G.aim ? .5 : 1);
  G.bloom = Math.min(g.maxBloom, G.bloom + g.kick);
  const W = cam.videoWidth || 1280, H = cam.videoHeight || 720, dirs = [], dd = new Map(), p = new THREE.Vector3();
  let dmg = 0, head = false, hits = 0;
  for (let i = 0; i < g.pellets; i++) {
    const r = Math.sqrt(Math.random()) * base, a = Math.random() * 6.283, ox = Math.cos(a) * r, oy = Math.sin(a) * r;
    const dir = R.ok ? shotDir(ox, oy) : null; if (dir) dirs.push(dir);
    if (G.mode === 'duel') {
      const z = zoneAt(W / 2 + ox * H, H / 2 + oy * H, now);
      if (z && G.foe && !G.foe.dead) { hits++; if (z.z === 'head') head = true; dmg += g.dmg * (z.z === 'head' ? (g.head || CFG.headMult) : z.z === 'limb' ? CFG.limbMult : 1) * falloff(g, z.d); }
    } else if (G.mode === 'solo' && dir) {
      let best = null, bd = 1e9;
      for (const d of R.drones) { if (d.dying) continue; dronePos(d, p); if (dir.angleTo(p.normalize()) < Math.atan(.62 / d.dist) && d.dist < bd) { best = d; bd = d.dist; } }
      if (best) dd.set(best, (dd.get(best) || 0) + g.dmg * falloff(g, best.dist * .45));
    }
  }
  fireFx(dirs, key);
  if (hits) {
    dmg = Math.max(1, Math.round(dmg)); G.stats.hits++; G.stats.dmg += dmg; if (head) { G.stats.heads++; SFX.head(); } else SFX.hit();
    hitMark(head); floatDmg(dmg, head ? 'head' : ''); G.pend.d += dmg; if (head) G.pend.z = 'head'; G.foe.hp = Math.max(0, G.foe.hp - dmg);
  }
  for (const [d, v] of dd) {
    const n = Math.max(1, Math.round(v)); d.hp -= n; G.stats.hits++; G.stats.dmg += n; hitMark(false); floatDmg(n); SFX.hit();
    if (d.hp <= 0 && !d.dying) { d.dying = now; G.kills++; SFX.ko(); vibrate(60); }
  }
  if (g.mode === 'pump' || g.mode === 'bolt') { R.cycleAt = now + 160; R.cycleDur = Math.max(320, 60000 / g.rpm - 320); (g.mode === 'pump' ? SFX.pump : SFX.bolt)(); R.caseAt = now + 420; }
  if (G.ammo <= 0) startReload(now);
  updateHud();
}
function throwNade(now) { if (!G.running || G.nades <= 0 || G.nadeAt || now < G.deadUntil) return; G.nades--; G.nadeAt = now + 1000; SFX.nade(); banner('¡Granada!'); updateHud(); }
function boom(now) {
  G.nadeAt = 0; SFX.boom(); vibrate(160);
  $('fx').classList.add('boom'); R.boomAt = now;
  if (G.mode === 'duel') {
    if ((Vision.fake || posesFresh(now)) && G.foe && !G.foe.dead) { const d = CFG.nadeDmg; G.pend.d += d; G.stats.dmg += d; G.stats.hits++; hitMark(false); floatDmg(d); G.foe.hp = Math.max(0, G.foe.hp - d); }
  } else if (G.mode === 'solo' && R.ok) {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(R.cam.quaternion), p = new THREE.Vector3();
    for (const d of R.drones) { if (d.dying) continue; dronePos(d, p); if (f.angleTo(p.normalize()) < .7) { d.hp -= CFG.nadeDmg; if (d.hp <= 0) { d.dying = now; G.kills++; } } }
  }
  updateHud();
}
function takeDamage(d, now, by) {
  if (!G.running || now < G.deadUntil || now < G.invulnUntil || G.hp <= 0) return;
  G.hp -= d; SFX.hurt(); vibrate(90);
  const v = $('vig'); v.classList.add('hit'); setTimeout(() => v.classList.remove('hit'), 90);
  if (G.hp <= 0) {
    G.hp = 0; G.firing = false; setAim(false); SFX.dead(); vibrate(400);
    if (G.mode === 'duel') { G.deaths++; G.deadUntil = now + CFG.respawnMs; $('dead').classList.add('on'); Net.send('ko', { by }); sendState(); }
    else endSolo();
  }
  updateHud();
}

/* ---------- duelo ---------- */
function sendState() { Net.send('st', { hp: Math.max(0, Math.round(G.hp)), dead: performance.now() < G.deadUntil, deaths: G.deaths }); }
function sendHello() { Net.send('hello', { n: nick(), g: S.gun, h: Net.host, j: Lobby.joinTs, lob: curScreen === 'lobby' || curScreen === 'guns', gid: Lobby.gid }); }
function foePeer() {
  const arr = [...Lobby.peers.entries()].map(([id, p]) => Object.assign({ id }, p));
  if (Net.host) { arr.sort((a, b) => a.j - b.j); return arr.find(p => !p.h) || null; }
  return arr.find(p => p.h) || null;
}
function renderLobby() {
  if (!Lobby.inRoom) return;
  $('room-code').textContent = Net.code;
  const foe = foePeer(); if (Net.host) Lobby.gid = foe ? foe.id : '';
  const full = !Net.host && foe && foe.gid && foe.gid !== myId;
  const card = (cls, name, sub) => `<div class="pl ${cls}"><b></b><span></span></div>`;
  const P = $('players'); P.innerHTML = card('me') + card(foe && !full ? 'foe' : 'empty');
  P.children[0].children[0].textContent = nick() + ' (tú)'; P.children[0].children[1].textContent = GUNS[S.gun].kind + ' ' + GUNS[S.gun].name + (Net.host ? ' · creó la sala' : '');
  P.children[1].children[0].textContent = foe && !full ? foe.n : 'Esperando rival…';
  P.children[1].children[1].textContent = foe && !full ? (GUNS[foe.g] || GUNS[S.gun]).kind + ' ' + (GUNS[foe.g] || GUNS[S.gun]).name + (foe.lob ? ' · listo' : ' · en partida') : 'Pásale el código de arriba';
  let st = '';
  if (Net.status === 'connecting') st = 'Conectando…';
  else if (Net.status === 'error') st = 'No hay conexión con el servidor. Revisa tu internet.';
  else if (full) st = 'Esa sala ya está llena.';
  else if (Net.host) st = foe ? 'Rival conectado. Presiona INICIAR.' : 'Comparte el código con tu rival.';
  else st = foe ? 'Conectado. Espera a que inicien la partida.' : 'Buscando la sala ' + Net.code + '…';
  $('lobby-status').textContent = st;
  $('b-start').style.display = Net.host ? '' : 'none';
  $('b-start').disabled = !(Net.host && foe && foe.lob);
}
async function enterRoom(code, host) {
  if (!(await prepare(true))) return;
  Lobby.peers.clear(); Lobby.inRoom = true; Lobby.joinTs = Date.now(); Lobby.gid = ''; Lobby.started = false;
  $('lobby-choose').hidden = true; $('lobby-room').hidden = false; show('lobby');
  Net.code = code; Net.host = host; Net.status = 'connecting'; renderLobby();
  let ok = false; try { ok = await Net.join(code, host); } catch (e) { logErr('red', e); }
  if (!ok) Net.status = 'error'; else sendHello();
  renderLobby();
}
function leaveRoom() { Net.leave(); Lobby.inRoom = false; Lobby.peers.clear(); $('lobby-choose').hidden = false; $('lobby-room').hidden = true; }
Net.onmsg = m => {
  if (!m || m.f === myId) return;
  const now = performance.now();
  if (m.t === 'hello') { Lobby.peers.set(m.f, { n: String(m.n || 'Rival').slice(0, 12), g: m.g, h: !!m.h, j: +m.j || 0, lob: !!m.lob, gid: m.gid || '', last: now }); if (G.foe && G.foe.id === m.f) G.foe.last = now; if (curScreen === 'lobby') renderLobby(); return; }
  if (m.t === 'bye') { Lobby.peers.delete(m.f); if (G.mode === 'duel' && G.foe && G.foe.id === m.f && G.running) endDuel('left'); if (curScreen === 'lobby') renderLobby(); return; }
  if (m.t === 'start') { if (!Net.host && m.gid === myId && !Lobby.started) startDuel(m.f, +m.dur || CFG.matchSecs); return; }
  if (G.mode !== 'duel' || !G.foe || m.f !== G.foe.id) return;
  G.foe.last = now;
  if (m.t === 'hit') takeDamage(clamp(+m.d || 0, 0, 400), now, m.f);
  else if (m.t === 'st') { G.foe.hp = +m.hp; G.foe.dead = !!m.dead; G.foe.deaths = Math.max(G.foe.deaths, +m.deaths || 0); updateHud(); }
  else if (m.t === 'ko') { G.foe.dead = true; G.foe.hp = 0; G.foe.deaths++; banner('¡Eliminaste a ' + G.foe.n + '!'); SFX.ko(); vibrate(200); updateHud(); }
  else if (m.t === 'end') { if (G.running) endDuel('time'); }
};
function startDuel(foeId, dur) {
  const p = Lobby.peers.get(foeId); if (!p) return;
  Lobby.started = true; G.mode = 'duel'; G.running = false; G.paused = false; G.deaths = 0; G.stats = newStats(); G.pend = { d: 0, z: '' };
  G.foe = { id: foeId, n: p.n, g: p.g, hp: CFG.maxHp, dead: false, deaths: 0, last: performance.now() };
  $('n-me').textContent = nick(); $('n-foe').textContent = p.n; $('chip-foe').style.display = ''; $('dead').classList.remove('on');
  document.querySelector('.foe-hp').style.display = ''; clearDrones(); setGun(S.gun); resetLife(performance.now()); $('timer').textContent = fmtTime(dur * 1000); $('timer').classList.remove('end');
  show('game'); updateHud();
  countdown(() => { const now = performance.now(); G.running = true; G.tEnd = now + dur * 1000; G.invulnUntil = 0; hint('Apunta la mira a tu rival y presiona FUEGO · ⇄ cambia a la pistola', 5000); sendState(); });
}
function endDuel(why) {
  if (!G.running && why !== 'left') return;
  G.running = false; G.firing = false; setAim(false); clearInterval(G.countIv); $('count').classList.remove('on'); $('dead').classList.remove('on');
  if (Net.host && why === 'time') Net.send('end');
  sendState();
  setTimeout(() => {
    const mine = G.foe.deaths, theirs = G.deaths;
    let title = mine > theirs ? '¡GANASTE!' : mine < theirs ? 'PERDISTE' : 'EMPATE';
    if (why === 'left') title = 'RIVAL DESCONECTADO';
    (mine >= theirs ? SFX.win : SFX.lose)();
    showResult(title, `${nick()} ${mine} – ${theirs} ${G.foe.n}`);
    Lobby.started = false;
  }, why === 'left' ? 100 : 700);
}

/* ---------- solo ---------- */
async function startSolo() {
  if (!(await prepare(false))) return;
  G.mode = 'solo'; G.running = false; G.paused = false; G.stats = newStats(); G.wave = 0; G.kills = 0; G.foe = null; G.waveAt = 0;
  $('n-me').textContent = 'DRONES'; $('n-foe').textContent = 'OLEADA'; document.querySelector('.foe-hp').style.display = 'none'; $('dead').classList.remove('on');
  clearDrones(); setGun(S.gun); resetLife(performance.now()); $('timer').textContent = '∞'; $('timer').classList.remove('end');
  show('game'); updateHud();
  if (!R.ok) { toast('Este celular no pudo iniciar los gráficos 3D para el modo Solo.', 5000); }
  countdown(() => { G.running = true; G.invulnUntil = 0; nextWave(performance.now()); hint(Ori.has ? 'Gira con el celular para encontrar los drones' : 'Arrastra el dedo en la pantalla para mirar alrededor', 5000); });
}
function nextWave(now) {
  G.wave++; G.waveAt = 0; banner('OLEADA ' + G.wave);
  if (G.wave > 1) { G.hp = Math.min(CFG.maxHp, G.hp + 80); G.nades = Math.min(CFG.nades, G.nades + 1); }
  const n = Math.min(2 + G.wave, 7), hp = 50 + 15 * G.wave, span = Math.min(Math.PI, .9 + G.wave * .45), y0 = R.ok ? camYaw() : 0;
  for (let i = 0; i < n; i++) { const d = makeDrone(hp, y0 + rnd(-span, span), rnd(-.06, .5), rnd(5, 8.5)); d.nextFire = now + rnd(3200, 7000) + i * 500; }
  updateHud();
}
function soloTick(now, dt) {
  const p = new THREE.Vector3(), inv = _q.copy(R.cam.quaternion).invert(), hf = Math.atan(Math.tan(THREE.MathUtils.degToRad(R.cam.fov) / 2) * R.cam.aspect);
  let aL = false, aR = false, alive = 0;
  for (let i = R.drones.length - 1; i >= 0; i--) {
    const d = R.drones[i];
    if (d.dying) { const k = (now - d.dying) / 320; d.g.scale.setScalar(1 + k * 1.6); d.core.material.emissiveIntensity = 3; d.g.children.forEach(c => { if (c.material) { c.material.transparent = true; c.material.opacity = 1 - k; } }); if (k >= 1) { R.world.remove(d.g); R.drones.splice(i, 1); } continue; }
    alive++;
    if (G.running && !G.paused) { d.yaw += d.vy * dt; d.ph += dt * 1.6; }
    dronePos(d, p); p.y += Math.sin(d.ph) * .25; d.g.position.copy(p); d.g.lookAt(R.cam.position);
    d.ring.rotation.z += dt * 2; d.ring2.rotation.y += dt * 3;
    if (!G.running || G.paused) continue;
    if (!d.charge && now >= d.nextFire) { d.charge = now; SFX.charge(); }
    if (d.charge) {
      const k = (now - d.charge) / 900; d.core.material.emissive.setHex(0xffffff); d.core.material.emissiveIntensity = 1 + k * 3; d.g.scale.setScalar(1 + .25 * Math.sin(k * 20));
      const v = p.clone().applyQuaternion(inv); if (!(v.z < 0 && Math.abs(Math.atan2(v.x, -v.z)) < hf)) { if (v.x < 0) aL = true; else aR = true; }
      if (k >= 1) {
        d.charge = 0; d.nextFire = now + rnd(3500, 6500) - Math.min(1500, G.wave * 150); d.core.material.emissive.setHex(0xff3d9a); d.core.material.emissiveIntensity = .9; d.g.scale.setScalar(1);
        addBeam(p.clone(), R.cam.position.clone().add(new THREE.Vector3(0, -.25, 0).applyQuaternion(R.cam.quaternion)), 0xff4d5e, .03, 260);
        takeDamage(26 + G.wave * 2, now, 'drone');
      }
    }
  }
  $('arr-l').classList.toggle('on', aL); $('arr-r').classList.toggle('on', aR);
  if (G.running && !alive && !G.waveAt) { G.waveAt = now + 2200; if (G.wave) banner('¡Oleada superada!'); }
  if (G.running && G.waveAt && now >= G.waveAt) nextWave(now);
}
function endSolo() {
  G.running = false; $('arr-l').classList.remove('on'); $('arr-r').classList.remove('on');
  const rec = G.kills > S.best; if (rec) { S.best = G.kills; store.set('best', S.best); }
  SFX.lose();
  setTimeout(() => showResult(rec ? '¡NUEVO RÉCORD!' : 'FIN DE LA PARTIDA', `Oleada ${G.wave} · ${G.kills} drones destruidos · Récord: ${S.best}`), 900);
}
function showResult(title, score) {
  const s = G.stats, acc = s.shots ? Math.round(s.hits / s.shots * 100) : 0;
  $('res-title').textContent = title; $('res-score').textContent = score;
  $('res-stats').innerHTML = [['Disparos', s.shots], ['Precisión', acc + '%'], ['A la cabeza', s.heads], ['Daño', s.dmg]].map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join('');
  show('result');
}
function quitGame() {
  const m = G.mode; G.running = false; G.mode = null; G.firing = false; clearInterval(G.countIv); $('count').classList.remove('on'); $('dead').classList.remove('on'); $('vig').classList.remove('low'); clearDrones();
  if (m === 'duel') { leaveRoom(); }
  show('home');
}

/* ===================== bucle principal ===================== */
let lastT = performance.now(), boxT = 0;
function drawFx(now) {
  const c = $('fx'), x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height);
  if (R.boomAt) { const k = (now - R.boomAt) / 450; if (k < 1) { x.fillStyle = `rgba(255,255,255,${.75 * (1 - k)})`; x.fillRect(0, 0, c.width, c.height); } else R.boomAt = 0; }
  if (G.mode !== 'duel' || !S.boxes || !posesFresh(now) || !G.running) return;
  const W = cam.videoWidth, H = cam.videoHeight, sc = Math.max(c.width / W, c.height / H) * R.zoom;
  for (const lm of Vision.poses) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, n = 0;
    for (const i of [0, 7, 8, 11, 12, 13, 14, 23, 24, 25, 26]) { const l = lm[i]; if ((l.visibility === undefined ? 1 : l.visibility) < .5) continue; n++; x0 = Math.min(x0, l.x); x1 = Math.max(x1, l.x); y0 = Math.min(y0, l.y); y1 = Math.max(y1, l.y); }
    if (n < 3) continue;
    const pad = (x1 - x0) * .18 + .01; x0 -= pad; x1 += pad; y0 -= pad * 1.6; y1 += pad * .4;
    const X0 = c.width / 2 + (x0 * W - W / 2) * sc, X1 = c.width / 2 + (x1 * W - W / 2) * sc, Y0 = c.height / 2 + (y0 * H - H / 2) * sc, Y1 = c.height / 2 + (y1 * H - H / 2) * sc, L = Math.min(34, (X1 - X0) * .22);
    x.strokeStyle = G.onTarget ? '#FF4D5E' : 'rgba(255,61,154,.9)'; x.lineWidth = 3; x.lineCap = 'round'; x.beginPath();
    for (const [cx, cy, sx, sy] of [[X0, Y0, 1, 1], [X1, Y0, -1, 1], [X0, Y1, 1, -1], [X1, Y1, -1, -1]]) { x.moveTo(cx + sx * L, cy); x.lineTo(cx, cy); x.lineTo(cx, cy + sy * L); }
    x.stroke();
  }
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - lastT) / 1000); lastT = now;
  const inGame = ['game', 'pause', 'result'].includes(curScreen);
  if (G.mode === 'duel' && inGame) visionTick(now);
  // zoom de la mira
  const zt = G.aim ? gun().zoom : 1; R.zoom += (zt - R.zoom) * Math.min(1, dt * 14);
  cam.style.transform = Math.abs(R.zoom - 1) > .002 ? `scale(${R.zoom.toFixed(3)})` : '';
  if (G.running && !G.paused) {
    if (G.mode === 'duel') {
      const left = G.tEnd - now; $('timer').textContent = fmtTime(left); $('timer').classList.toggle('end', left < 15000);
      if (left <= 0 && Net.host) endDuel('time'); else if (left <= -2500) endDuel('time');
      if (G.deadUntil) { if (now >= G.deadUntil) { G.deadUntil = 0; $('dead').classList.remove('on'); resetLife(now); SFX.ready(); sendState(); updateHud(); } else $('dead-t').textContent = 'Reapareces en ' + Math.ceil((G.deadUntil - now) / 1000); }
      if (G.pend.d && now - G.pendT > 90) { Net.send('hit', { d: G.pend.d, z: G.pend.z }); G.pend = { d: 0, z: '' }; G.pendT = now; }
      if (now - (G.stT || 0) > 700) { G.stT = now; sendState(); }
      if (G.foe && now - G.foe.last > 10000) endDuel('left');
      const W = cam.videoWidth || 1, H = cam.videoHeight || 1, on = !!zoneAt(W / 2, H / 2, now) && G.foe && !G.foe.dead;
      if (on !== G.onTarget) { G.onTarget = on; $('cross').classList.toggle('on', on); }
    }
    { const g = gun();
      G.bloom = Math.max(0, G.bloom - dt * .11);
      const sp = (1 + ((G.aim ? g.aimSpread : g.spread) + G.bloom) * 15).toFixed(2); if (sp !== G.spCss) { G.spCss = sp; $('cross').style.setProperty('--sp', sp); }
      if (G.queued && G.reloadUntil && g.shells && G.ammo > 0) G.reloadUntil = 0;           // la escopeta puede disparar a media recarga
      if (G.reloadUntil && now >= G.reloadUntil) {
        if (g.shells) { G.ammo++; if (G.ammo < g.mag) { G.reloadUntil = now + g.reload; SFX.shell(); } else { G.reloadUntil = 0; SFX.ready(); } }
        else { G.reloadUntil = 0; G.ammo = g.mag; SFX.ready(); }
        updateHud();
      }
      if (G.ammo <= 0 && !G.reloadUntil && now >= G.switchUntil && now >= G.deadUntil) startReload(now);
      if (R.caseAt && now >= R.caseAt) { R.caseAt = 0; casing(); }
    }
    if (G.nadeAt && now >= G.nadeAt) boom(now);
    if ((G.firing || G.queued) && now >= G.nextShot && !G.reloadUntil && now >= G.deadUntil && now >= G.switchUntil) {
      G.queued = false;
      if (G.ammo > 0) { shoot(now); if (gun().mode !== 'auto') G.firing = false; } else { SFX.empty(); G.firing = false; startReload(now); }
    } else if (G.queued && (G.reloadUntil || now < G.deadUntil)) G.queued = false;
  }
  if (Lobby.inRoom && now - Lobby.helloT > 1200) {
    Lobby.helloT = now; sendHello();
    for (const [id, p] of Lobby.peers) if (now - p.last > 6000) Lobby.peers.delete(id);
    if (curScreen === 'lobby') renderLobby();
  }
  if (R.ok && inGame) {
    applyOrientation();
    const fov = CFG.baseFov / R.zoom; if (Math.abs(R.cam.fov - fov) > .01) { R.cam.fov = fov; R.cam.updateProjectionMatrix(); }
    const k = Math.tan(THREE.MathUtils.degToRad(fov) / 2) / Math.tan(THREE.MathUtils.degToRad(CFG.baseFov) / 2); R.holder.scale.setScalar(k);
    // pose del arma: cadera ↔ mira, retroceso, recarga y balanceo
    const a = G.aim ? 1 : 0; R.aimK = (R.aimK || 0) + (a - (R.aimK || 0)) * Math.min(1, dt * 12);
    R.recoil = Math.max(0, R.recoil - dt * (4 + R.recoil * 5)); R.reloadK += ((G.reloadUntil ? 1 : 0) - R.reloadK) * Math.min(1, dt * 10);
    const dead = now < G.deadUntil ? 1 : 0, sway = Math.sin(now / 520) * .003, t = R.aimK, ud = R.gun.userData, hp = ud.hip, ap = ud.aim;
    const cyc = R.cycleAt && now >= R.cycleAt ? clamp((now - R.cycleAt) / R.cycleDur, 0, 1) : 0, cy = cyc > 0 && cyc < 1 ? Math.sin(Math.PI * cyc) : 0; if (cyc >= 1) R.cycleAt = 0;
    R.swK = Math.max(0, (R.swK || 0) - dt * 3); const bolt = ud.mode === 'bolt' ? cy : 0;
    const low = R.reloadK * .17 + dead * .5 + R.swK * .32 + bolt * .03;
    R.gun.position.set((hp[0] + sway) * (1 - t) + ap[0] * t, hp[1] * (1 - t) + ap[1] * t - low, hp[2] * (1 - t) + ap[2] * t + R.recoil * .04);
    R.gun.rotation.set(hp[3] * (1 - t) + R.recoil * .06 - R.reloadK * .7 - R.swK * .7, hp[4] * (1 - t) + bolt * .12, hp[5] * (1 - t) + R.reloadK * .3 - bolt * .4);
    if (ud.pump) ud.pump.position.z = ud.pumpZ + (ud.mode === 'pump' ? cy * .08 : 0);
    if (ud.flash.visible && now >= R.flashUntil) ud.flash.visible = false;
    const scoped = !!(G.aim && gun().scope && R.zoom > gun().zoom * .55 && G.running);
    if (scoped !== R.scoped) { R.scoped = scoped; $('scope').classList.toggle('on', scoped); $('cross').style.visibility = scoped ? 'hidden' : ''; }
    R.gun.visible = !scoped;
    if (R.cases) for (let i = R.cases.length - 1; i >= 0; i--) { const c = R.cases[i], u = c.userData; u.v.y -= 4.5 * dt; c.position.addScaledVector(u.v, dt); c.rotation.x += u.w * dt; c.rotation.z += u.w * .6 * dt; if (now - u.t0 > 550) { R.holder.remove(c); R.cases.splice(i, 1); } }
    for (let i = R.beams.length - 1; i >= 0; i--) { const b = R.beams[i], kk = (now - b.userData.t0) / b.userData.life; if (kk >= 1) { R.scene.remove(b); b.material.dispose(); R.beams.splice(i, 1); } else b.material.opacity = 1 - kk; }
    if (G.mode === 'solo') soloTick(now, dt);
    R.renderer.render(R.scene, R.cam);
  }
  if (inGame && now - boxT > 33) { boxT = now; drawFx(now); }
}

/* ===================== botones ===================== */
function press(el, down, up) {
  el.addEventListener('pointerdown', e => { e.preventDefault(); actx(); el.classList.add('down'); try { el.setPointerCapture(e.pointerId); } catch (x) { } down && down(e); });
  const end = e => { if (!el.classList.contains('down')) return; el.classList.remove('down'); up && up(e); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
  el.addEventListener('contextmenu', e => e.preventDefault());
}
function tap(id, fn) { $(id).addEventListener('click', e => { actx(); fn(e); }); }
function refreshPrefs() {
  $('home-gun').textContent = GUNS[S.gun].name; $('boxes-v').textContent = S.boxes ? 'sí' : 'no'; $('sound-v').textContent = S.sound ? 'sí' : 'no'; $('gyro-v').textContent = S.gyroOff ? '(+' + S.gyroOff * 90 + '°)' : '';
  $('gun-list').innerHTML = Object.entries(GUNS).filter(([k, g]) => !g.secondary).map(([k, g]) => `<div class="gun ${k === S.gun ? 'sel' : ''}" data-gun="${k}">` +
    (THUMB[k] ? `<img src="${THUMB[k]}" alt="">` : '') + `<small>${g.kind}</small><h3>${g.name}</h3><p>${g.desc}</p>` +
    [['Daño', g.bars[0]], ['Cadencia', g.bars[1]], ['Alcance', g.bars[2]], ['Precisión', g.bars[3]]].map(([n, v]) => `<div class="stat"><em>${n}</em><i><u style="width:${v}%"></u></i></div>`).join('') + '</div>').join('');
}
function saveNick() { S.nick = $('nick').value.trim().slice(0, 12); store.set('nick', S.nick); }
function diagText() {
  return `v${window.PIUM_BUILD} · cámara ${cam.videoWidth}x${cam.videoHeight}${Cam.fail ? ' (' + Cam.fail + ')' : ''} · IA ${Vision.ready ? Vision.delegate + ' ' + Vision.fps + '/s' : 'no'} · 3D ${R.ok ? 'sí' : 'no'} · giro ${Ori.has ? 'sí' : 'no'} ${screenAngle()}° · red ${Net.status}` + (errors.length ? '\n' + errors.join('\n') : '');
}
function back() {
  if ($('loading').classList.contains('on')) return;
  if (curScreen === 'home') { toRN({ t: 'exit' }); return; }
  if (curScreen === 'game') { openPause(); return; }
  if (curScreen === 'pause') { closePause(); return; }
  if (curScreen === 'result') { quitGame(); return; }
  if (curScreen === 'guns' || curScreen === 'how') { goBack(); return; }
  if (curScreen === 'lobby') { leaveRoom(); show('home'); return; }
  show('home');
}
function goBack() { show(prevScreen === 'lobby' && Lobby.inRoom ? 'lobby' : 'home'); if (Lobby.inRoom) { sendHello(); renderLobby(); } }
function openPause() { if (G.mode === 'solo') G.paused = true; G.firing = false; $('diag').textContent = diagText(); show('pause'); G.pauseAt = performance.now(); }
function closePause() {
  if (G.mode === 'solo' && G.paused) { const d = performance.now() - G.pauseAt; G.paused = false; for (const dr of R.drones) { dr.nextFire += d; if (dr.charge) dr.charge += d; } if (G.reloadUntil) G.reloadUntil += d; if (G.waveAt) G.waveAt += d; }
  show('game');
}
function initUI() {
  $('nick').value = S.nick; $('ver').textContent = 'Versión de prueba ' + window.PIUM_BUILD;
  $('nick').addEventListener('change', saveNick); $('nick').addEventListener('blur', saveNick);
  tap('b-duel', () => { saveNick(); $('lobby-choose').hidden = false; $('lobby-room').hidden = true; show('lobby'); });
  tap('b-solo', () => { saveNick(); startSolo(); });
  const openGuns = () => { makeThumbs(); refreshPrefs(); show('guns'); };
  tap('b-guns', openGuns); tap('b-guns2', openGuns); tap('b-how', () => show('how'));
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => b.dataset.go === 'back' ? goBack() : show(b.dataset.go)));
  $('gun-list').addEventListener('click', e => { const c = e.target.closest('[data-gun]'); if (!c) return; S.gun = c.dataset.gun; store.set('gun', S.gun); if (!G.mode) setGun(S.gun); refreshPrefs(); });
  tap('b-create', () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let c = ''; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)]; enterRoom(c, true); });
  tap('b-join', () => { const c = $('code-in').value.toUpperCase().replace(/[^A-Z]/g, ''); if (c.length !== 4) { toast('Escribe el código de 4 letras de la sala.'); return; } $('code-in').blur(); enterRoom(c, false); });
  $('code-in').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
  tap('b-leave', () => { leaveRoom(); });
  tap('b-start', () => { const foe = foePeer(); if (!foe || !foe.lob) return; Net.send('start', { gid: foe.id, dur: CFG.matchSecs }); startDuel(foe.id, CFG.matchSecs); });
  press($('b-fire'), () => { if (G.running) { G.firing = true; G.queued = true; } }, () => { G.firing = false; });
  press($('b-aim'), () => { if (G.running && performance.now() >= G.deadUntil) setAim(!G.aim); });
  press($('b-reload'), () => { if (G.running) startReload(performance.now()); });
  press($('b-nade'), () => throwNade(performance.now()));
  press($('b-swap'), () => switchGun(performance.now()));
  tap('b-pause', openPause); tap('b-resume', closePause); tap('b-quit', quitGame);
  tap('b-boxes', () => { S.boxes = !S.boxes; store.set('boxes', S.boxes); refreshPrefs(); });
  tap('b-sound', () => { S.sound = !S.sound; store.set('sound', S.sound); refreshPrefs(); });
  tap('b-gyro', () => { S.gyroOff = (S.gyroOff + 1) % 4; store.set('gyroOff', S.gyroOff); refreshPrefs(); $('diag').textContent = diagText(); });
  tap('b-home', quitGame);
  tap('b-again', () => { if (G.mode === 'solo') startSolo(); else { G.mode = null; show('lobby'); sendHello(); renderLobby(); } });
  window.addEventListener('resize', resize3D);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { G.firing = false; if (G.mode === 'solo' && G.running && curScreen === 'game') openPause(); } });
  window.addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; if (e.key === ' ') { if (G.running) { G.firing = true; G.queued = true; } } if (e.key === 't' && DEBUG) Vision.fake = !Vision.fake; if (e.key === 'Escape') back(); });
  window.addEventListener('keyup', e => { if (e.key === ' ') G.firing = false; });
  refreshPrefs();
}
window.pium = { back, G, Vision, Net, R, S, Lobby, Ori, diag: diagText, takeDamage };
initUI(); init3D(); show('home'); requestAnimationFrame(frame);
