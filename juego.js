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
  rayo:   { name: 'Rayo',   desc: 'Automático. Mantén presionado FUEGO.', color: '#22E1FF', dmg: 20,  rpm: 540, mag: 30, reload: 1700, auto: true,  spread: .034, aimSpread: .012, bars: [40, 95, 80], len: .46, br: .024 },
  chispa: { name: 'Chispa', desc: 'Pistola rápida y muy precisa.',        color: '#FFD23F', dmg: 46,  rpm: 260, mag: 12, reload: 1200, auto: false, spread: .020, aimSpread: .006, bars: [60, 60, 55], len: .30, br: .022 },
  trueno: { name: 'Trueno', desc: 'Cañón lento. Un solo tiro que duele.', color: '#FF3D9A', dmg: 150, rpm: 60,  mag: 4,  reload: 2300, auto: false, spread: .014, aimSpread: .003, bars: [100, 20, 30], len: .52, br: .04 },
};
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const store = {
  get(k, d) { try { const v = localStorage.getItem('pium.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pium.' + k, JSON.stringify(v)); } catch (e) { } },
};
const S = {            // preferencias guardadas
  nick: store.get('nick', ''), gun: store.get('gun', 'rayo'), boxes: store.get('boxes', true),
  sound: store.get('sound', true), gyroOff: store.get('gyroOff', 0), best: store.get('best', 0),
};
if (!GUNS[S.gun]) S.gun = 'rayo';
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
function noise({ d = .15, g = .2, at = 0, lp = 1800 }) {
  if (!S.sound) return; const c = actx(); if (!c) return;
  const n = Math.floor(c.sampleRate * d), buf = c.createBuffer(1, n, c.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = c.createBufferSource(), v = c.createGain(), fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp;
  s.buffer = buf; v.gain.value = g; s.connect(fl).connect(v).connect(c.destination); s.start(c.currentTime + at);
}
const SFX = {
  shot(k) { if (k === 'trueno') { tone({ f: 520, f2: 60, d: .34, type: 'sawtooth', g: .22 }); noise({ d: .25, g: .18 }); } else if (k === 'chispa') tone({ f: 1500, f2: 300, d: .13, type: 'square', g: .13 }); else tone({ f: 1100, f2: 240, d: .09, type: 'sawtooth', g: .11 }); },
  hit() { tone({ f: 1700, d: .05, type: 'sine', g: .2 }); },
  head() { tone({ f: 1900, d: .05, type: 'sine', g: .22 }); tone({ f: 2500, d: .08, type: 'sine', g: .22, at: .05 }); },
  hurt() { noise({ d: .18, g: .3, lp: 700 }); tone({ f: 150, f2: 70, d: .2, type: 'sawtooth', g: .16 }); },
  empty() { tone({ f: 220, d: .04, type: 'square', g: .08 }); },
  reload() { tone({ f: 500, d: .05, g: .08 }); tone({ f: 760, d: .06, g: .08, at: .12 }); },
  ready() { tone({ f: 900, f2: 1400, d: .09, type: 'sine', g: .12 }); },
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
  if (Vision.fake) return 'body';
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
    const hc = nose.v > .3 ? nose : { x: (le.x + re.x) / 2, y: (le.y + re.y) / 2 };
    if (dist2(p, hc) <= Math.max(ew * .8, sw * .34)) return 'head';
    const quad = [ls, rs, P(24), P(23)];
    let body = inPoly(p, quad);
    if (!body) for (let i = 0; i < 4; i++) if (segDist(p, quad[i], quad[(i + 1) % 4]) < sw * .15) { body = true; break; }
    if (!body && segDist(p, hc, { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 }) < sw * .2) body = true;   // cuello
    if (body) { best = 'body'; continue; }
    if (!best) for (const [a, b, mv] of LIMBS) { const A = P(a), B = P(b); if (A.v > mv && B.v > mv && segDist(p, A, B) < sw * .17) { best = 'limb'; break; } }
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
    const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(-1.5, 2.5, 1.5); R.cam.add(dl);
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
function box(w, h, d, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; }
function cyl(r1, r2, l, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, l, 20), m); o.rotation.x = Math.PI / 2; o.position.set(x, y, z); return o; }
function buildGun(key) {
  const G_ = GUNS[key], g = new THREE.Group(), col = new THREE.Color(G_.color);
  const dark = new THREE.MeshStandardMaterial({ color: 0x161b2e, metalness: .75, roughness: .3 });
  const mid = new THREE.MeshStandardMaterial({ color: 0x3d4870, metalness: .6, roughness: .38 });
  const white = new THREE.MeshStandardMaterial({ color: 0xeef2ff, metalness: .15, roughness: .45 });
  const glow = new THREE.MeshBasicMaterial({ color: col });
  const cell = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .75 });
  const L = G_.len, br = G_.br;
  const cap = (r, l, m, x, y, z, sy = 1) => { const o = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 16), m); o.rotation.x = Math.PI / 2; o.scale.set(1, 1, sy); o.position.set(x, y, z); return o; };
  g.add(box(.066, .078, L * .56, dark, 0, -.004, -L * .2));                // cuerpo
  g.add(cap(.04, L * .4, white, 0, .03, -L * .2, .8));                     // carcasa superior redondeada
  g.add(cyl(br * 1.5, br * 1.7, L * .3, mid, 0, .004, -L * .6));           // funda del cañón
  g.add(cyl(br, br, L * .5, dark, 0, .004, -L * .78));                     // cañón
  g.add(cyl(br * 1.5, br * 1.3, .035, dark, 0, .004, -L * 1.01));          // boca
  const ring = new THREE.Mesh(new THREE.TorusGeometry(br * 1.25, .005, 8, 28), glow); ring.position.set(0, .004, -L * 1.03); g.add(ring);
  for (let i = 0; i < 3; i++) g.add(cyl(br * 1.2, br * 1.2, .01, glow, 0, .004, -L * (.8 + i * .06)));   // bobinas
  for (const s of [-1, 1]) g.add(box(.004, .012, L * .42, glow, s * .0345, .004, -L * .2));                // líneas de energía
  g.add(cyl(.02, .02, L * .22, cell, 0, -.052, -L * .42));                 // celda de energía
  const grip = box(.048, .13, .058, dark, 0, -.095, .03); grip.rotation.x = -.3; g.add(grip);
  g.add(box(.012, .012, .09, mid, 0, -.05, -L * .1));                      // guardamonte
  g.add(box(.01, .026, .01, dark, 0, .07, -L * .36)); g.add(box(.007, .007, .007, glow, 0, .086, -L * .36));   // mira delantera
  g.add(box(.04, .022, .01, dark, 0, .066, .0));                           // mira trasera
  if (key === 'rayo') g.add(box(.05, .06, .08, dark, 0, -.01, .12));
  if (key === 'trueno') { g.add(cyl(br * .5, br * .5, L * .52, glow, 0, .004, -L * .76)); g.add(box(.08, .05, .08, mid, 0, -.02, .1)); }
  const mz = new THREE.Object3D(); mz.position.set(0, .004, -L * 1.05); g.add(mz); g.userData.muzzle = mz;
  const flash = new THREE.Mesh(new THREE.SphereGeometry(br * 2.6, 12, 8), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  flash.position.copy(mz.position); g.add(flash); g.userData.flash = flash;
  return g;
}
function setGun(key) {
  if (!R.ok) return;
  if (R.gun) R.holder.remove(R.gun);
  R.gun = buildGun(key); R.holder.add(R.gun);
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
function fireBeam(dir, color, key) {
  if (!R.ok) return;
  const from = R.gun.userData.muzzle.getWorldPosition(new THREE.Vector3());
  addBeam(from, new THREE.Vector3().copy(R.cam.position).addScaledVector(dir, 40), color, key === 'trueno' ? .03 : .012, key === 'trueno' ? 220 : 110);
  R.gun.userData.flash.material.opacity = 1;
  R.recoil = key === 'trueno' ? 1.6 : key === 'chispa' ? 1 : .55;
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
  nades: CFG.nades, nadeAt: 0, deadUntil: 0, invulnUntil: 0, tEnd: 0, deaths: 0, endAt: 0,
  foe: null, stats: null, wave: 0, kills: 0, waveAt: 0, pend: { d: 0, z: '' }, pendT: 0, onTarget: false,
};
const Lobby = { peers: new Map(), inRoom: false, helloT: 0, joinTs: 0, gid: '', started: false };
const newStats = () => ({ shots: 0, hits: 0, heads: 0, dmg: 0 });
const gun = () => GUNS[S.gun];
const nick = () => (S.nick || 'Jugador').slice(0, 12);

function updateHud() {
  const g = gun();
  $('hp-n').textContent = Math.max(0, Math.ceil(G.hp)); $('hp-bar').style.height = clamp(G.hp / CFG.maxHp * 100, 0, 100) + '%';
  document.querySelector('.bar.hp').classList.toggle('low', G.hp <= CFG.maxHp * .3);
  $('vig').classList.toggle('low', G.running && G.hp > 0 && G.hp <= CFG.maxHp * .3);
  $('am-n').textContent = G.reloadUntil ? '…' : G.ammo; $('am-bar').style.height = (G.reloadUntil ? 0 : G.ammo / g.mag * 100) + '%';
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
function setAim(on) { G.aim = on; $('b-aim').classList.toggle('act', on); $('cross').classList.toggle('aim', on); }

function resetLife(now) {
  G.hp = CFG.maxHp; G.ammo = gun().mag; G.reloadUntil = 0; G.nades = CFG.nades; G.nadeAt = 0; G.nextShot = 0; G.firing = false;
  G.invulnUntil = now + 1500; setAim(false);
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
function startReload(now) { if (G.reloadUntil || G.ammo >= gun().mag) return; G.reloadUntil = now + gun().reload; SFX.reload(); updateHud(); }
function shoot(now) {
  const g = gun();
  G.ammo--; G.stats.shots++; G.nextShot = now + 60000 / g.rpm; SFX.shot(S.gun); vibrate(S.gun === 'trueno' ? 45 : 14);
  const r = Math.sqrt(Math.random()) * (G.aim ? g.aimSpread : g.spread), a = Math.random() * 6.283, ox = Math.cos(a) * r, oy = Math.sin(a) * r;
  const dir = R.ok ? shotDir(ox, oy) : null;
  if (dir) fireBeam(dir, g.color, S.gun);
  if (G.mode === 'duel') {
    const W = cam.videoWidth || 1280, H = cam.videoHeight || 720;
    const z = zoneAt(W / 2 + ox * H, H / 2 + oy * H, now);
    if (z && G.foe && !G.foe.dead) {
      const dmg = Math.round(g.dmg * (z === 'head' ? CFG.headMult : z === 'limb' ? CFG.limbMult : 1));
      G.stats.hits++; G.stats.dmg += dmg; if (z === 'head') { G.stats.heads++; SFX.head(); } else SFX.hit();
      hitMark(z === 'head'); floatDmg(dmg, z === 'head' ? 'head' : '');
      G.pend.d += dmg; if (z === 'head') G.pend.z = 'head';
      G.foe.hp = Math.max(0, G.foe.hp - dmg);
    }
  } else if (G.mode === 'solo' && dir) {
    let best = null, bd = 1e9; const p = new THREE.Vector3();
    for (const d of R.drones) { if (d.dying) continue; dronePos(d, p); const ang = dir.angleTo(p.clone().normalize()); if (ang < Math.atan(.62 / d.dist) && d.dist < bd) { best = d; bd = d.dist; } }
    if (best) {
      best.hp -= g.dmg; G.stats.hits++; G.stats.dmg += g.dmg; hitMark(false); floatDmg(g.dmg); SFX.hit();
      if (best.hp <= 0) { best.dying = now; G.kills++; SFX.ko(); vibrate(60); }
    }
  }
  if (G.ammo <= 0) startReload(now);
  updateHud();
}
function throwNade(now) { if (!G.running || G.nades <= 0 || G.nadeAt || now < G.deadUntil) return; G.nades--; G.nadeAt = now + 1000; SFX.nade(); banner('¡Bomba de pulso!'); updateHud(); }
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
  P.children[0].children[0].textContent = nick() + ' (tú)'; P.children[0].children[1].textContent = 'Láser ' + gun().name + (Net.host ? ' · creó la sala' : '');
  P.children[1].children[0].textContent = foe && !full ? foe.n : 'Esperando rival…';
  P.children[1].children[1].textContent = foe && !full ? 'Láser ' + (GUNS[foe.g] || gun()).name + (foe.lob ? ' · listo' : ' · en partida') : 'Pásale el código de arriba';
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
  countdown(() => { const now = performance.now(); G.running = true; G.tEnd = now + dur * 1000; G.invulnUntil = 0; hint('Apunta la mira a tu rival y presiona FUEGO'); sendState(); });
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
  const zt = G.aim ? CFG.aimZoom : 1; R.zoom += (zt - R.zoom) * Math.min(1, dt * 14);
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
    if (G.reloadUntil && now >= G.reloadUntil) { G.reloadUntil = 0; G.ammo = gun().mag; SFX.ready(); updateHud(); }
    if (G.nadeAt && now >= G.nadeAt) boom(now);
    if ((G.firing || G.queued) && now >= G.nextShot && !G.reloadUntil && now >= G.deadUntil) {
      G.queued = false;
      if (G.ammo > 0) { shoot(now); if (!gun().auto) G.firing = false; } else { SFX.empty(); G.firing = false; startReload(now); }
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
    R.recoil = Math.max(0, R.recoil - dt * 9); R.reloadK += ((G.reloadUntil ? 1 : 0) - R.reloadK) * Math.min(1, dt * 10);
    const dead = now < G.deadUntil ? 1 : 0, sway = Math.sin(now / 520) * .004, t = R.aimK;
    R.gun.position.set((.21 + sway) * (1 - t), -.19 * (1 - t) - .135 * t - R.reloadK * .16 - dead * .5, -.6 * (1 - t) - .58 * t + R.recoil * .05);
    R.gun.rotation.set(.05 * (1 - t) + R.recoil * .09 - R.reloadK * .7, .2 * (1 - t), -.05 * (1 - t) + R.reloadK * .3);
    const fl = R.gun.userData.flash.material; fl.opacity = Math.max(0, fl.opacity - dt * 14);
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
  $('home-gun').textContent = gun().name; $('boxes-v').textContent = S.boxes ? 'sí' : 'no'; $('sound-v').textContent = S.sound ? 'sí' : 'no'; $('gyro-v').textContent = S.gyroOff ? '(+' + S.gyroOff * 90 + '°)' : '';
  $('gun-list').innerHTML = Object.entries(GUNS).map(([k, g]) => `<div class="gun ${k === S.gun ? 'sel' : ''}" data-gun="${k}" style="--gc:${g.color}"><h3>${g.name}</h3><p>${g.desc}</p>` +
    [['Daño', g.bars[0]], ['Cadencia', g.bars[1]], ['Cargador', g.bars[2]]].map(([n, v]) => `<div class="stat"><em>${n}</em><i><u style="width:${v}%"></u></i></div>`).join('') + '</div>').join('');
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
  tap('b-guns', () => show('guns')); tap('b-guns2', () => show('guns')); tap('b-how', () => show('how'));
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => b.dataset.go === 'back' ? goBack() : show(b.dataset.go)));
  $('gun-list').addEventListener('click', e => { const c = e.target.closest('[data-gun]'); if (!c) return; S.gun = c.dataset.gun; store.set('gun', S.gun); setGun(S.gun); refreshPrefs(); });
  tap('b-create', () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let c = ''; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)]; enterRoom(c, true); });
  tap('b-join', () => { const c = $('code-in').value.toUpperCase().replace(/[^A-Z]/g, ''); if (c.length !== 4) { toast('Escribe el código de 4 letras de la sala.'); return; } $('code-in').blur(); enterRoom(c, false); });
  $('code-in').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
  tap('b-leave', () => { leaveRoom(); });
  tap('b-start', () => { const foe = foePeer(); if (!foe || !foe.lob) return; Net.send('start', { gid: foe.id, dur: CFG.matchSecs }); startDuel(foe.id, CFG.matchSecs); });
  press($('b-fire'), () => { if (G.running) { G.firing = true; G.queued = true; } }, () => { G.firing = false; });
  press($('b-aim'), () => { if (G.running && performance.now() >= G.deadUntil) setAim(!G.aim); });
  press($('b-reload'), () => { if (G.running) startReload(performance.now()); });
  press($('b-nade'), () => throwNade(performance.now()));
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
