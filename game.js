// 屍撃 SHIGEKI — third-person zombie shooter.
// Zombies are the procedurally sculpted model from models/zombie, split into
// 11 jointed parts. Shot limbs tear off, kills blow the body apart.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODEL_URL = window.ZOMBIE_MODEL_URL || './zombie-parts.glb';
const V3 = THREE.Vector3;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const $ = (id) => document.getElementById(id);
const tmpV = new V3(), tmpV2 = new V3(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();

// ------------------------------------------------------------------ renderer & scene
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.45;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141c20);
scene.fog = new THREE.FogExp2(0x141c20, 0.028);
const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 200);
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

scene.add(new THREE.HemisphereLight(0x9fb4c4, 0x2a2018, 1.25));
const moon = new THREE.DirectionalLight(0xc4d4ff, 2.1);
moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 });
moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.03;
scene.add(moon, moon.target);

// ground
function noiseTexture(size, paint) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); paint(g, size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const groundTex = noiseTexture(512, (g, s) => {
  g.fillStyle = '#2b2a27'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 9000; i++) { const v = 30 + Math.random() * 30 | 0; g.fillStyle = `rgba(${v},${v - 2},${v - 5},${Math.random() * 0.5})`; g.fillRect(Math.random() * s, Math.random() * s, 2, 2); }
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(20,18,14,${Math.random() * 0.25})`; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 10 + Math.random() * 60, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(12,11,10,0.6)'; g.lineWidth = 1.2;
  for (let i = 0; i < 14; i++) { g.beginPath(); let x = Math.random() * s, y = Math.random() * s; g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += rand(-30, 30); y += rand(-30, 30); g.lineTo(x, y); } g.stroke(); }
});
groundTex.repeat.set(24, 24);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

// ------------------------------------------------------------------ level props (static AABBs + barrels)
const ARENA = 34;
const props = []; // {minX,maxX,minZ,maxZ,h}
let seed = 7; const srand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const concrete = new THREE.MeshStandardMaterial({ color: 0x6b6a64, roughness: 0.9 });
const crateMat = new THREE.MeshStandardMaterial({ color: 0x5a4630, roughness: 0.85 });
const carMat = new THREE.MeshStandardMaterial({ color: 0x2c2724, roughness: 0.7, metalness: 0.4 });
const rustMat = new THREE.MeshStandardMaterial({ color: 0x4a2a1a, roughness: 0.9, metalness: 0.3 });
function addBox(x, z, w, h, d, mat, rotY = 0, solid = true, y = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z); m.rotation.y = rotY; m.castShadow = m.receiveShadow = true; scene.add(m);
  if (solid) {
    const c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY)), hw = (w * c + d * s) / 2, hd = (w * s + d * c) / 2;
    props.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd, h: y + h });
  }
  return m;
}
function addCar(x, z, r) {
  addBox(x, z, 1.9, 0.9, 4.2, carMat, r, true, 0.25);
  const cab = addBox(x, z, 1.7, 0.6, 2.2, rustMat, r, false, 1.15);
  cab.position.x += Math.sin(r) * -0.3; cab.position.z += Math.cos(r) * -0.3;
  for (const [dx, dz] of [[-0.85, 1.3], [0.85, 1.3], [-0.85, -1.3], [0.85, -1.3]]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.25, 12), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 }));
    wh.rotation.z = Math.PI / 2; wh.rotation.y = r; wh.position.set(x + dx * Math.cos(r) + dz * Math.sin(r), 0.33, z - dx * Math.sin(r) + dz * Math.cos(r)); scene.add(wh);
  }
}
for (let i = 0; i < 64; i++) { // perimeter wall
  const a = (i / 64) * Math.PI * 2, r = ARENA + 2;
  addBox(Math.cos(a) * r, Math.sin(a) * r, 3.6, 2.6 + srand() * 1.2, 0.5, concrete, -a + Math.PI / 2, false);
}
[[6, 9, 0.3], [-9, -6, 1.2], [14, -10, 2.1], [-15, 12, 0.7], [2, -18, 1.6], [20, 8, 2.8]].forEach(([x, z, r]) => addCar(x, z, r));
for (let i = 0; i < 22; i++) {
  const a = srand() * Math.PI * 2, r = 5 + srand() * (ARENA - 8), x = Math.cos(a) * r, z = Math.sin(a) * r;
  if (Math.hypot(x, z) < 5) continue;
  if (srand() < 0.55) { const s = 0.8 + srand() * 0.5; addBox(x, z, s, s, s, crateMat, srand() * 3); if (srand() < 0.4) addBox(x, z, s * 0.8, s * 0.8, s * 0.8, crateMat, srand() * 3, false, s); }
  else addBox(x, z, 2.4, 0.9, 0.5, concrete, srand() * 3);
}
// street lamps
for (const [x, z] of [[-10, 2], [11, -3], [0, 16], [-4, -14], [18, 18], [-20, -18]]) {
  addBox(x, z, 0.16, 5, 0.16, concrete);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  head.position.set(x, 4.95, z); scene.add(head);
  const l = new THREE.PointLight(0xffb470, 30, 20, 1.6); l.position.set(x, 4.7, z); scene.add(l);
}
const solid = (x, z, r) => { // push a circle out of props, returns corrected [x,z]
  for (const p of props) {
    const cx = clamp(x, p.minX, p.maxX), cz = clamp(z, p.minZ, p.maxZ), dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-8) { const d = Math.sqrt(d2); x = cx + (dx / d) * r; z = cz + (dz / d) * r; }
      else { const opts = [[p.minX - r - x, 0], [p.maxX + r - x, 0], [0, p.minZ - r - z], [0, p.maxZ + r - z]].sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1])); x += opts[0][0]; z += opts[0][1]; }
    }
  }
  const d = Math.hypot(x, z); if (d > ARENA) { x *= ARENA / d; z *= ARENA / d; }
  return [x, z];
};

// explosive barrels
const barrelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 16);
const barrelMat = new THREE.MeshStandardMaterial({ color: 0x9c1d14, roughness: 0.55, metalness: 0.35 });
const barrels = [];
function spawnBarrels() {
  for (const b of barrels) scene.remove(b.mesh);
  barrels.length = 0;
  for (let i = 0; i < 9; i++) {
    let x, z; do { const a = Math.random() * 7, r = rand(6, ARENA - 4); x = Math.cos(a) * r; z = Math.sin(a) * r; [x, z] = solid(x, z, 0.5); } while (Math.hypot(x - player.pos.x, z - player.pos.z) < 6);
    const m = new THREE.Mesh(barrelGeo, barrelMat); m.position.set(x, 0.45, z); m.castShadow = m.receiveShadow = true; scene.add(m);
    barrels.push({ mesh: m, x, z, hp: 20, alive: true });
  }
}

// ------------------------------------------------------------------ audio (synthesised)
const sfx = (() => {
  let ctx, master, noise;
  const ensure = () => {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  };
  const burst = (dur, freq, q, vol, type = 'lowpass', sweep = 0, delay = 0) => {
    if (!ctx) return; const t = ctx.currentTime + delay; const s = ctx.createBufferSource(); s.buffer = noise; s.playbackRate.value = rand(0.9, 1.1);
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur); f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  };
  const tone = (dur, f0, f1, vol, type = 'sine', delay = 0) => {
    if (!ctx) return; const t = ctx.currentTime + delay; const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
  };
  return {
    ensure,
    rifle() { burst(0.16, 3200, 0.7, 0.55, 'lowpass', 500); tone(0.12, 160, 50, 0.6); burst(0.05, 6000, 1, 0.2, 'highpass'); },
    shotgun() { burst(0.42, 2400, 0.6, 0.9, 'lowpass', 180); tone(0.25, 120, 35, 0.9); burst(0.15, 900, 1, 0.3, 'bandpass', 0, 0.35); },
    empty() { tone(0.03, 1800, 1500, 0.15, 'square'); },
    reload() { burst(0.05, 2500, 3, 0.3, 'bandpass', 0, 0.1); burst(0.06, 1800, 3, 0.35, 'bandpass', 0, 0.55); },
    flesh() { burst(0.12, 700, 1.5, 0.35, 'lowpass', 200); },
    splat(v = 0.5) { burst(0.28, 500, 2, v, 'lowpass', 120); tone(0.12, 90, 40, v * 0.6, 'sine', 0.02); },
    crunch() { burst(0.18, 1600, 4, 0.35, 'bandpass', 600); burst(0.1, 3000, 2, 0.15, 'highpass', 0, 0.05); },
    boom() { burst(1.4, 1200, 0.5, 1.0, 'lowpass', 60); tone(0.9, 80, 25, 1.0); },
    hurt() { tone(0.18, 140, 70, 0.5, 'triangle'); burst(0.1, 400, 1, 0.3); },
    groan(vol) {
      if (!ctx || vol < 0.02) return; const t = ctx.currentTime, d = rand(0.8, 1.6);
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(rand(70, 110), t); o.frequency.linearRampToValueAtTime(rand(50, 80), t + d);
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = rand(5, 9); lg.gain.value = 8; lfo.connect(lg).connect(o.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = rand(400, 700); f.Q.value = 3;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(vol * 0.35, t + 0.2); g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(f).connect(g).connect(master); o.start(t); lfo.start(t); o.stop(t + d); lfo.stop(t + d);
    },
  };
})();

// ------------------------------------------------------------------ particles: blood, fire, decals, tracers
function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, '#fff'); gr.addColorStop(0.6, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c);
}
const DOT = dotTexture();
class Particles {
  constructor(n, mat, gravity, drag) {
    this.n = n; this.i = 0; this.pos = new Float32Array(n * 3).fill(-999); this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.gravity = gravity; this.drag = drag;
    this.geo = new THREE.BufferGeometry(); this.attr = new THREE.BufferAttribute(this.pos, 3); this.attr.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute('position', this.attr);
    this.points = new THREE.Points(this.geo, mat); this.points.frustumCulled = false; scene.add(this.points); this.onGround = null;
  }
  emit(p, v, spread, count, life = 1.2) {
    for (let k = 0; k < count; k++) {
      const i = this.i; this.i = (this.i + 1) % this.n;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.vel[i * 3] = v.x + rand(-spread, spread); this.vel[i * 3 + 1] = v.y + rand(-spread, spread); this.vel[i * 3 + 2] = v.z + rand(-spread, spread);
      this.life[i] = life * rand(0.6, 1.2);
    }
  }
  update(dt) {
    const P = this.pos, V = this.vel, L = this.life, dr = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.n; i++) {
      if (L[i] <= 0) continue;
      L[i] -= dt; const j = i * 3;
      V[j + 1] -= this.gravity * dt; V[j] *= dr; V[j + 1] *= dr; V[j + 2] *= dr;
      P[j] += V[j] * dt; P[j + 1] += V[j + 1] * dt; P[j + 2] += V[j + 2] * dt;
      if (P[j + 1] < 0.01 && this.gravity > 0) { if (this.onGround && Math.random() < 0.06) this.onGround(P[j], P[j + 2]); L[i] = 0; }
      if (L[i] <= 0) P[j + 1] = -999;
    }
    this.attr.needsUpdate = true;
  }
}
const blood = new Particles(5000, new THREE.PointsMaterial({ color: 0x6e0906, size: 0.055, map: DOT, alphaTest: 0.4, transparent: true, depthWrite: false }), 9.8, 0.6);
const mist = new Particles(1200, new THREE.PointsMaterial({ color: 0x8a0f0a, size: 0.22, map: DOT, transparent: true, opacity: 0.35, depthWrite: false }), 1.0, 4);
const flames = new Particles(1500, new THREE.PointsMaterial({ color: 0xff7a22, size: 0.5, map: DOT, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), -2.5, 2.5);
const sparks = new Particles(600, new THREE.PointsMaterial({ color: 0xffd28a, size: 0.05, map: DOT, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 9.8, 1);
const dust = new Particles(800, new THREE.PointsMaterial({ color: 0x6d675c, size: 0.15, map: DOT, transparent: true, opacity: 0.5, depthWrite: false }), 1.5, 3);

const decalGeo = new THREE.CircleGeometry(1, 10);
const decalMats = [0x3d0503, 0x520807, 0x2a0302].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0, transparent: true, opacity: 0.88, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
const decals = []; let decalIdx = 0;
function decal(x, z, size) {
  let m = decals[decalIdx];
  if (!m) { m = new THREE.Mesh(decalGeo, decalMats[decalIdx % 3]); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; scene.add(m); decals[decalIdx] = m; }
  decalIdx = (decalIdx + 1) % 220;
  m.position.set(x, 0.006 + Math.random() * 0.003, z); m.scale.set(size * rand(0.7, 1.3), size * rand(0.7, 1.3), 1); m.rotation.z = Math.random() * 7;
}
blood.onGround = (x, z) => decal(x, z, rand(0.04, 0.12));

const tracers = [];
for (let i = 0; i < 24; i++) {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  l.frustumCulled = false; l.visible = false; scene.add(l); tracers.push({ line: l, t: 0 });
}
let tracerIdx = 0;
function tracer(a, b) {
  const tr = tracers[tracerIdx]; tracerIdx = (tracerIdx + 1) % tracers.length;
  const p = tr.line.geometry.attributes.position; p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true;
  tr.t = 0.06; tr.line.visible = true;
}
const flashLight = new THREE.PointLight(0xffc070, 0, 9, 2); scene.add(flashLight);
const boomLight = new THREE.PointLight(0xff8030, 0, 22, 1.5); scene.add(boomLight);
const flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: DOT, color: 0xffd080, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
flashSprite.visible = false; scene.add(flashSprite);

// ------------------------------------------------------------------ zombie template
const PART_HP = { head: 45, torso: 140, pelvis: 110, upperArmL: 55, upperArmR: 55, foreArmL: 40, foreArmR: 40, thighL: 75, thighR: 75, shinL: 55, shinR: 55 };
const VITAL = new Set(['head', 'torso', 'pelvis']);
const DETACH_ORDER = ['foreArmL', 'foreArmR', 'upperArmL', 'upperArmR', 'head', 'shinL', 'shinR', 'thighL', 'thighR', 'torso', 'pelvis'];
const PART_JP = { head: '頭', upperArmL: '左腕', upperArmR: '右腕', foreArmL: '左手', foreArmR: '右手', thighL: '左脚', thighR: '右脚', shinL: '左すね', shinR: '右すね' };
function zombieMaterial(tint) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide, color: tint });
  // the inside of a torn-open part shows raw flesh
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.32, 0.025, 0.02) * (0.7 + 0.3 * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453));`);
  };
  m.customProgramCacheKey = () => 'zombie-flesh';
  return m;
}
const ZMATS = [0xffffff, 0xe8f2dc, 0xf2e2dc, 0xd9dfe8].map(zombieMaterial);
const gibGeo = new THREE.IcosahedronGeometry(1, 0);
const gibMats = [new THREE.MeshStandardMaterial({ color: 0x5c0a07, roughness: 0.35 }), new THREE.MeshStandardMaterial({ color: 0x7a1410, roughness: 0.4 }), new THREE.MeshStandardMaterial({ color: 0xcfc2a0, roughness: 0.5 })];
let template = null;

async function loadModel() {
  const res = await fetch(MODEL_URL); if (!res.ok) throw new Error('model ' + res.status);
  let buf;
  if (MODEL_URL.endsWith('.txt')) { const b64 = (await res.text()).trim(); buf = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer; }
  else buf = await res.arrayBuffer();
  const gltf = await new GLTFLoader().parseAsync(buf, '');
  template = gltf.scene.getObjectByName('pelvis');
  template.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingSphere(); o.castShadow = true; } });
}

// ------------------------------------------------------------------ debris (torn-off parts & gibs)
const debris = [];
function addDebris(obj, vel, spin, opts = {}) {
  obj.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(obj), center = box.getCenter(new V3()), r = Math.max(0.05, box.getSize(new V3()).length() / 2);
  const wrap = new THREE.Group(); wrap.position.copy(center); scene.add(wrap); wrap.attach(obj);
  const d = { wrap, vel: vel.clone(), spin: spin.clone(), r, rest: Math.min(r * 0.42, 0.14), age: 0, bleed: opts.bleed ?? 1.4, landed: false, gib: !!opts.gib };
  debris.push(d);
  while (debris.length > 110) removeDebris(debris[0]);
  return d;
}
function removeDebris(d) { scene.remove(d.wrap); debris.splice(debris.indexOf(d), 1); }
function spawnGibs(p, dir, n, power) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(gibGeo, gibMats[Math.random() < 0.2 ? 2 : (Math.random() * 2) | 0]);
    const s = rand(0.025, 0.06); m.scale.set(s * rand(0.6, 1.4), s * rand(0.6, 1.4), s * rand(0.6, 1.4)); m.castShadow = true;
    m.position.copy(p).add(tmpV.set(rand(-0.1, 0.1), rand(-0.1, 0.1), rand(-0.1, 0.1))); scene.add(m);
    const v = new V3(rand(-1, 1), rand(0.3, 1.4), rand(-1, 1)).multiplyScalar(power).addScaledVector(dir, power * 0.6);
    addDebris(m, v, new V3(rand(-15, 15), rand(-15, 15), rand(-15, 15)), { bleed: 0.4, gib: true });
  }
}
function updateDebris(dt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i], w = d.wrap; d.age += dt;
    d.vel.y -= 9.8 * dt; w.position.addScaledVector(d.vel, dt);
    const sp = d.spin.length(); if (sp > 1e-3) { tmpQ.setFromAxisAngle(tmpV.copy(d.spin).divideScalar(sp), sp * dt); w.quaternion.premultiply(tmpQ); }
    if (w.position.y < d.rest) {
      w.position.y = d.rest;
      if (d.vel.y < -1.2 && !d.gib) { sfx.splat(clamp(-d.vel.y * 0.06, 0.05, 0.4)); decal(w.position.x, w.position.z, rand(0.15, 0.35)); blood.emit(w.position, tmpV.set(0, 1.2, 0), 1.2, 12, 0.6); }
      if (d.vel.y < 0) d.vel.y *= -0.22; d.vel.x *= 0.62; d.vel.z *= 0.62; d.spin.multiplyScalar(0.6);
      if (!d.landed) { d.landed = true; if (!d.gib) decal(w.position.x, w.position.z, rand(0.2, 0.45)); }
    }
    const [nx, nz] = solid(w.position.x, w.position.z, d.r * 0.3);
    if (nx !== w.position.x || nz !== w.position.z) { d.vel.x *= -0.4; d.vel.z *= -0.4; w.position.x = nx; w.position.z = nz; }
    if (d.bleed > 0 && d.age < d.bleed) blood.emit(w.position, tmpV.copy(d.vel).multiplyScalar(0.3), 0.5, d.gib ? 1 : 3, 0.8);
    if (d.age > 16) { w.position.y -= dt * 0.15; if (d.age > 19) removeDebris(d); }
  }
}

// ------------------------------------------------------------------ zombies
const zombies = [];
class Zombie {
  constructor(x, z, speed, runner) {
    this.root = new THREE.Group(); this.root.position.set(x, 0, z); scene.add(this.root);
    this.body = template.clone(true); this.root.add(this.body);
    this.scale = rand(0.93, 1.07); this.root.scale.setScalar(this.scale);
    const mat = ZMATS[(Math.random() * ZMATS.length) | 0];
    this.parts = {};
    this.body.traverse((o) => {
      const n = o.userData.part; if (!n) return;
      o.material = mat; o.castShadow = true;
      this.parts[n] = { name: n, obj: o, hp: PART_HP[n], on: true, rest: o.quaternion.clone(), restPos: o.position.clone(),
        a: new V3().fromArray(o.userData.hitA), b: new V3().fromArray(o.userData.hitB), r: o.userData.hitR };
    });
    this.heading = Math.random() * 7; this.speed = speed; this.runner = runner; this.phase = Math.random() * 7;
    this.crawl = false; this.crawlT = 0; this.attackT = 0; this.attackCd = rand(0.3, 0.8); this.flinch = 0; this.flinchV = 0;
    this.recent = 0; this.groanT = rand(1, 6); this.dead = false; this.push = new V3(); this.rise = 0;
  }
  get pos() { return this.root.position; }
  setRot(p, x, y, z) { const P = this.parts[p]; if (!P || !P.on) return; tmpE.set(x, y, z); tmpQ.setFromEuler(tmpE); P.obj.quaternion.copy(P.rest).multiply(tmpQ); }
  update(dt) {
    if (this.dead) return;
    this.recent = Math.max(0, this.recent - dt * 120);
    // steer toward the player
    const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z, dist = Math.hypot(dx, dz);
    const want = Math.atan2(dx, dz); let dh = ((want - this.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    this.heading += clamp(dh, -dt * 2.5, dt * 2.5);
    const reach = this.crawl ? 0.9 : 1.05;
    let spd = this.crawl ? 0.35 : this.speed;
    if (this.flinch > 0.2) spd *= 0.2;
    if (this.rise < 1) { this.rise = Math.min(1, this.rise + dt * 0.8); spd *= this.rise; }
    const moving = dist > reach && player.alive;
    if (moving) { this.pos.x += Math.sin(this.heading) * spd * dt; this.pos.z += Math.cos(this.heading) * spd * dt; }
    this.pos.addScaledVector(this.push, dt); this.push.multiplyScalar(Math.exp(-dt * 6));
    [this.pos.x, this.pos.z] = solid(this.pos.x, this.pos.z, 0.3);
    this.root.rotation.y = this.heading;
    // attack
    this.attackCd -= dt;
    if (!moving && player.alive && this.attackT <= 0 && this.attackCd <= 0) { this.attackT = 1; this.attackCd = rand(1.0, 1.5); }
    if (this.attackT > 0) {
      const before = this.attackT; this.attackT -= dt * 1.6;
      if (before > 0.45 && this.attackT <= 0.45 && dist < reach + 0.45) damagePlayer(this.crawl ? 8 : 13, this);
    }
    this.groanT -= dt; if (this.groanT < 0) { this.groanT = rand(4, 10); sfx.groan(clamp(1 - dist / 25, 0, 1)); }
    // flinch spring
    this.flinchV += (-this.flinch * 60 - this.flinchV * 9) * dt; this.flinch += this.flinchV * dt;
    this.animate(dt, moving ? spd : 0);
  }
  animate(dt, spd) {
    const k = this.runner ? 2.2 : 1;
    this.phase += dt * (1.2 + spd * 2.2) * k;
    const s = Math.sin(this.phase), c = Math.cos(this.phase), t = performance.now() / 1000;
    const att = this.attackT > 0 ? Math.sin((1 - this.attackT) * Math.PI) : 0;
    const P = this.parts.pelvis;
    if (this.crawl) {
      this.crawlT = Math.min(1, this.crawlT + dt * 1.5);
      const e = this.crawlT;
      P.obj.position.y = P.restPos.y - 0.78 * e; P.obj.position.z = P.restPos.z - 0.25 * e;
      this.setRot('pelvis', 1.4 * e + s * 0.04, s * 0.1, 0);
      this.setRot('torso', 0.1 * e, s * 0.12, s * 0.06);
      this.setRot('head', -1.0 * e + Math.sin(t * 2) * 0.1, Math.sin(t * 1.3) * 0.2, 0.1);
      this.setRot('upperArmL', -1.2 * e + s * 0.7 - att, 0, 0); this.setRot('foreArmL', 0.3 - s * 0.3, 0, 0);
      this.setRot('upperArmR', -1.0 * e - s * 0.7 - att, 0, -0.2); this.setRot('foreArmR', -0.4 + s * 0.3, 0, 0);
      this.setRot('thighL', 0.1 + s * 0.08, 0, 0); this.setRot('thighR', -0.1 - s * 0.08, 0, 0);
      this.setRot('shinL', 0.4, 0, 0); this.setRot('shinR', 0.6, 0, 0);
      return;
    }
    const sway = spd > 0 ? 1 : 0.25;
    P.obj.position.y = P.restPos.y + Math.abs(s) * 0.03 * sway - 0.015;
    this.setRot('pelvis', 0.04, s * 0.1 * sway, s * 0.05 * sway);
    this.setRot('torso', 0.12 + Math.sin(this.phase * 2) * 0.03 + this.flinch - att * 0.15, -s * 0.1 * sway, -s * 0.07 * sway);
    this.setRot('head', -0.1 + Math.sin(t * 1.1 + this.phase) * 0.08 - this.flinch * 0.8, Math.sin(t * 0.7) * 0.15, Math.sin(this.phase * 0.5) * 0.12);
    this.setRot('upperArmL', Math.sin(this.phase + 1) * 0.12 * sway - att * 0.5, 0, 0);
    this.setRot('foreArmL', 0.05 + c * 0.08 * sway - att * 0.3, 0, 0);
    this.setRot('upperArmR', -s * 0.3 * sway - att * 1.4, 0, att * 0.2);
    this.setRot('foreArmR', -Math.max(0, s) * 0.3 * sway - att * 0.6, 0, 0);
    this.setRot('thighL', -s * 0.42 * sway, 0, 0);
    this.setRot('thighR', s * 0.42 * sway, 0, 0);
    this.setRot('shinL', Math.max(0, -c) * 0.7 * sway + 0.05, 0, 0);
    this.setRot('shinR', Math.max(0, c) * 0.7 * sway + 0.05, 0, 0);
  }
  // ray vs this zombie's hit capsules → {t, part}
  raycast(ro, rd, maxT) {
    if (this.dead) return null;
    tmpV.copy(this.pos).setY(this.crawl ? 0.25 : 1.0).sub(ro); const along = tmpV.dot(rd);
    if (along < -1 || along > maxT + 1 || tmpV.lengthSq() - along * along > 2.6) return null;
    let best = null;
    for (const n in this.parts) {
      const P = this.parts[n]; if (!P.on) continue;
      const inv = P.obj.matrixWorld.clone().invert();
      const lo = tmpV2.copy(ro).applyMatrix4(inv), ld = new V3().copy(rd).transformDirection(inv);
      const tl = capsule(lo, ld, P.a, P.b, P.r);
      if (tl < 0) continue;
      const hit = ld.multiplyScalar(tl).add(lo).applyMatrix4(P.obj.matrixWorld), t = hit.distanceTo(ro);
      if (t < maxT && (!best || t < best.t)) best = { t, part: n, point: hit };
    }
    return best;
  }
  hit(part, dmg, point, dir, force) {
    if (this.dead) return;
    const P = this.parts[part]; if (!P || !P.on) return;
    const mult = part === 'head' ? 2.2 : 1;
    P.hp -= dmg * mult; this.recent += dmg * mult;
    blood.emit(point, tmpV.copy(dir).multiplyScalar(2.5), 1.4, 16, 1);
    blood.emit(point, tmpV.copy(dir).multiplyScalar(-1.2), 1.0, 6, 0.8);
    mist.emit(point, tmpV.copy(dir).multiplyScalar(0.6), 0.4, 4, 0.5);
    sfx.flesh();
    this.flinchV += 3 + force * 0.6; this.push.addScaledVector(tmpV.copy(dir).setY(0), force * 0.5);
    if (P.hp > 0) return;
    if (VITAL.has(part)) this.kill(part, point, dir, force);
    else {
      this.sever(part, dir, force);
      addScore(25, `${PART_JP[part]}をもいだ`);
      if (part.startsWith('thigh') || part.startsWith('shin')) this.crawl = true;
    }
  }
  sever(part, dir, force) {
    const P = this.parts[part];
    const sub = []; P.obj.traverse((o) => { if (o.userData.part && this.parts[o.userData.part].on) sub.push(o.userData.part); });
    sub.forEach((n) => { this.parts[n].on = false; });
    const stump = P.obj.getWorldPosition(new V3());
    const v = new V3().copy(dir).multiplyScalar(force * 0.9).add(tmpV.set(rand(-1, 1), rand(1, 2.5), rand(-1, 1)));
    addDebris(P.obj, v, new V3(rand(-8, 8), rand(-8, 8), rand(-8, 8)), { bleed: 2.2 });
    blood.emit(stump, tmpV.set(0, 2, 0).addScaledVector(dir, 1.5), 1.6, 50, 1.2);
    mist.emit(stump, tmpV.set(0, 0.4, 0), 0.6, 12, 0.7);
    spawnGibs(stump, dir, 4, 2.5); sfx.crunch();
    this.stumps = this.stumps || []; this.stumps.push({ parent: P.obj.parent || this.body, local: P.restPos.clone(), t: 2.5 });
  }
  kill(part, point, dir, force) {
    if (this.dead) return; this.dead = true;
    const power = clamp(1.8 + this.recent / 35 + force * 0.5, 2, 11);
    const big = power > 4.5;
    const center = this.pos.clone().setY(this.crawl ? 0.3 : 1.1);
    for (const n of DETACH_ORDER) {
      const P = this.parts[n]; if (!P.on) continue; P.on = false;
      const pw = P.obj.getWorldPosition(new V3());
      const out = pw.clone().sub(point).setY(0).normalize().multiplyScalar(power * rand(0.5, 1));
      const v = out.addScaledVector(dir, power * (n === part ? 1.2 : 0.45)).add(tmpV.set(0, power * rand(0.25, 0.7) * (big ? 1 : 0.4), 0));
      if (n === part && part === 'head') v.y += 2.5;
      addDebris(P.obj, v, new V3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(power * 2.2), { bleed: big ? 2 : 1.2 });
    }
    blood.emit(center, tmpV.copy(dir).multiplyScalar(power * 0.5).setY(2), power * 0.55, big ? 260 : 90, 1.4);
    mist.emit(center, tmpV.copy(dir).multiplyScalar(0.8), 1.0, big ? 60 : 20, 0.9);
    spawnGibs(center, dir, big ? 18 : 7, power * 0.7);
    for (let i = 0; i < (big ? 10 : 4); i++) decal(center.x + rand(-1.4, 1.4), center.z + rand(-1.4, 1.4), rand(0.2, 0.6));
    sfx.splat(big ? 0.9 : 0.5); sfx.crunch();
    scene.remove(this.root);
    const headshot = part === 'head';
    game.kills++;
    addScore(100 + (headshot ? 60 : 0) + (big ? 80 : 0), big ? '粉砕！' : headshot ? 'ヘッドショット' : '撃破');
    showHit(true);
  }
  updateStumps(dt) {
    if (!this.stumps || this.dead) return;
    for (const s of this.stumps) {
      if (s.t <= 0) continue; s.t -= dt;
      const p = s.parent.localToWorld(tmpV2.copy(s.local));
      blood.emit(p, tmpV.set(rand(-0.5, 0.5), 0.8, rand(-0.5, 0.5)), 0.4, 2, 0.7);
    }
  }
}
// iq's ray-capsule intersection (rd normalised)
function capsule(ro, rd, pa, pb, r) {
  const ba = new V3().subVectors(pb, pa), oa = new V3().subVectors(ro, pa);
  const baba = ba.dot(ba), bard = ba.dot(rd), baoa = ba.dot(oa), rdoa = rd.dot(oa), oaoa = oa.dot(oa);
  const a = baba - bard * bard; let b = baba * rdoa - baoa * bard; let c = baba * oaoa - baoa * baoa - r * r * baba;
  let h = b * b - a * c;
  if (h >= 0) {
    const t = (-b - Math.sqrt(h)) / a, y = baoa + t * bard;
    if (y > 0 && y < baba) return t;
    const oc = y <= 0 ? oa : new V3().subVectors(ro, pb);
    b = rd.dot(oc); c = oc.dot(oc) - r * r; h = b * b - c;
    if (h > 0) return -b - Math.sqrt(h);
  }
  return -1;
}

// ------------------------------------------------------------------ player
const player = { pos: new V3(0, 0, 0), yaw: Math.PI, pitch: -0.08, hp: 100, alive: true, lastHurt: 0, vel: new V3(), walk: 0 };
const pmodel = (() => {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: 0x3b4236, roughness: 0.9 }), vest = new THREE.MeshStandardMaterial({ color: 0x23272a, roughness: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xb08868, roughness: 0.7 }), gunM = new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: 0.45, metalness: 0.6 });
  const box = (w, h, d, m, x, y, z, parent = g) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  const legs = [-1, 1].map((s) => { const hip = new THREE.Group(); hip.position.set(s * 0.1, 0.9, 0); g.add(hip); box(0.15, 0.82, 0.17, cloth, 0, -0.42, 0, hip); box(0.15, 0.1, 0.26, vest, 0, -0.86, 0.04, hip); return hip; });
  box(0.42, 0.56, 0.24, cloth, 0, 1.2, 0); box(0.44, 0.4, 0.28, vest, 0, 1.25, 0.01);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), skin); head.position.set(0, 1.62, 0.01); head.castShadow = true; g.add(head);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), vest); helm.position.set(0, 1.64, 0); g.add(helm);
  const arms = new THREE.Group(); arms.position.set(0, 1.42, 0); g.add(arms);
  box(0.11, 0.11, 0.42, cloth, 0.2, -0.06, 0.18, arms); box(0.11, 0.11, 0.42, cloth, -0.16, -0.08, 0.22, arms);
  const gun = new THREE.Group(); gun.position.set(0.08, -0.06, 0.38); arms.add(gun);
  box(0.06, 0.1, 0.62, gunM, 0, 0, 0.1, gun); box(0.04, 0.16, 0.06, gunM, 0, -0.1, 0.0, gun); box(0.05, 0.06, 0.2, gunM, 0, 0.0, -0.28, gun);
  const shotgun = box(0.07, 0.08, 0.5, new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.7 }), 0, -0.01, -0.02, gun); shotgun.visible = false;
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.02, 0.45); gun.add(muzzle);
  scene.add(g);
  return { g, legs, arms, gun, shotgun, muzzle };
})();

const WEAPONS = [
  { name: 'アサルトライフル', mag: 30, rate: 0.095, dmg: 24, pellets: 1, spread: 0.022, aim: 0.006, force: 2.2, reload: 1.8, auto: true, kick: 0.012, sound: 'rifle' },
  { name: 'ショットガン', mag: 7, rate: 0.75, dmg: 15, pellets: 10, spread: 0.075, aim: 0.055, force: 4.5, reload: 2.3, auto: false, kick: 0.05, sound: 'shotgun' },
];
const gun = { w: 0, ammo: [30, 7], cd: 0, reloading: 0, bloom: 0 };

function damagePlayer(n, from) {
  if (!player.alive) return;
  player.hp -= n; player.lastHurt = game.time; sfx.hurt(); shake(0.25);
  $('vignette').style.opacity = 1; setTimeout(() => { $('vignette').style.opacity = player.hp < 35 ? 0.55 : 0; }, 180);
  if (from) tmpV.subVectors(player.pos, from.pos).setY(0).normalize(), player.vel.addScaledVector(tmpV, 3);
  if (player.hp <= 0) { player.hp = 0; player.alive = false; endGame(); }
  updateHud();
}

// ------------------------------------------------------------------ input
const keys = new Set(); const mouse = { fire: false, aim: false };
let locked = false; const isTouch = matchMedia('(pointer: coarse)').matches;
addEventListener('keydown', (e) => {
  if (e.repeat) return; keys.add(e.code);
  if (game.state !== 'playing') return;
  if (e.code === 'KeyR') startReload();
  if (e.code === 'Digit1') swap(0); if (e.code === 'Digit2') swap(1);
  if (e.code === 'Escape' || e.code === 'KeyP') pause();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouse.fire = false; });
canvas.addEventListener('mousedown', (e) => {
  if (game.state !== 'playing') return;
  if (!locked && canvas.requestPointerLock) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch {} }
  if (e.button === 0) mouse.fire = true; if (e.button === 2) mouse.aim = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) { mouse.fire = false; gun.semiReady = true; } if (e.button === 2) mouse.aim = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  if (game.state !== 'playing' || isTouch) return;
  if (!locked && !(e.buttons & 3)) return; // without pointer lock: look while a button is held
  look(e.movementX, e.movementY, 0.0022);
});
addEventListener('wheel', (e) => { if (game.state === 'playing') swap(gun.w ^ 1); }, { passive: true });
document.addEventListener('pointerlockchange', () => {
  const was = locked; locked = document.pointerLockElement === canvas;
  if (was && !locked && game.state === 'playing') pause();
});
function look(dx, dy, s) {
  const z = mouse.aim ? 0.55 : 1;
  player.yaw -= dx * s * z; player.pitch = clamp(player.pitch - dy * s * z, -0.9, 0.75);
}
// touch controls
const touch = { stickId: null, sx: 0, sy: 0, mx: 0, my: 0, lookId: null, lx: 0, ly: 0 };
function bindHold(id, on, off) {
  const b = $(id);
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); on(); });
  b.addEventListener('pointerup', (e) => { e.preventDefault(); off && off(); });
  b.addEventListener('pointercancel', () => off && off());
}
bindHold('t-fire', () => { mouse.fire = true; }, () => { mouse.fire = false; gun.semiReady = true; });
bindHold('t-aim', () => { mouse.aim = !mouse.aim; });
bindHold('t-reload', () => startReload());
bindHold('t-swap', () => swap(gun.w ^ 1));
canvas.addEventListener('touchstart', (e) => {
  for (const t of e.changedTouches) {
    if (t.clientX < innerWidth * 0.45 && touch.stickId === null) { touch.stickId = t.identifier; touch.sx = t.clientX; touch.sy = t.clientY; touch.mx = touch.my = 0; }
    else if (touch.lookId === null) { touch.lookId = t.identifier; touch.lx = t.clientX; touch.ly = t.clientY; }
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === touch.stickId) { touch.mx = clamp((t.clientX - touch.sx) / 50, -1, 1); touch.my = clamp((t.clientY - touch.sy) / 50, -1, 1); $('knob').style.transform = `translate(${touch.mx * 35}px,${touch.my * 35}px)`; }
    if (t.identifier === touch.lookId) { look(t.clientX - touch.lx, t.clientY - touch.ly, 0.006); touch.lx = t.clientX; touch.ly = t.clientY; }
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === touch.stickId) { touch.stickId = null; touch.mx = touch.my = 0; $('knob').style.transform = ''; }
    if (t.identifier === touch.lookId) touch.lookId = null;
  }
});

// ------------------------------------------------------------------ shooting
function swap(w) {
  if (w === gun.w || gun.reloading > 0) return;
  gun.w = w; gun.cd = 0.35; pmodel.shotgun.visible = w === 1; sfx.reload(); updateHud();
}
function startReload() {
  const W = WEAPONS[gun.w];
  if (gun.reloading > 0 || gun.ammo[gun.w] === W.mag) return;
  gun.reloading = W.reload; sfx.reload(); updateHud();
}
const ray = { o: new V3(), d: new V3() };
function trace(o, d, maxT) {
  let best = { t: maxT, type: 'air' };
  if (d.y < 0) { const t = -o.y / d.y; if (t < best.t) best = { t, type: 'ground' }; }
  for (const p of props) { // slab test
    let t0 = 0, t1 = best.t; let ok = true;
    for (const [mn, mx, oo, dd] of [[p.minX, p.maxX, o.x, d.x], [0, p.h, o.y, d.y], [p.minZ, p.maxZ, o.z, d.z]]) {
      if (Math.abs(dd) < 1e-9) { if (oo < mn || oo > mx) { ok = false; break; } continue; }
      let a = (mn - oo) / dd, b = (mx - oo) / dd; if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) { ok = false; break; }
    }
    if (ok && t0 < best.t) best = { t: t0, type: 'prop' };
  }
  for (const b of barrels) {
    if (!b.alive) continue;
    tmpV.set(b.x - o.x, 0, b.z - o.z); const dh = Math.hypot(d.x, d.z) || 1e-6;
    const along = (tmpV.x * d.x + tmpV.z * d.z) / dh, perp2 = tmpV.lengthSq() - along * along;
    if (perp2 > 0.09) continue;
    const t = (along - Math.sqrt(0.09 - perp2)) / dh, y = o.y + d.y * t;
    if (t > 0 && t < best.t && y > 0 && y < 0.9) best = { t, type: 'barrel', barrel: b };
  }
  for (const z of zombies) { const h = z.raycast(o, d, best.t); if (h && h.t < best.t) best = { t: h.t, type: 'zombie', zombie: z, part: h.part }; }
  best.point = o.clone().addScaledVector(d, best.t);
  return best;
}
function fire() {
  const W = WEAPONS[gun.w];
  if (gun.reloading > 0 || gun.cd > 0) return;
  if (!W.auto && !gun.semiReady) return;
  if (gun.ammo[gun.w] <= 0) { sfx.empty(); gun.cd = 0.25; startReload(); return; }
  gun.semiReady = false; gun.ammo[gun.w]--; gun.cd = W.rate;
  sfx[W.sound](); shake(gun.w ? 0.35 : 0.08);
  const muzzle = pmodel.muzzle.getWorldPosition(new V3());
  flashLight.position.copy(muzzle); flashLight.intensity = gun.w ? 40 : 18;
  flashSprite.position.copy(muzzle); flashSprite.scale.setScalar(gun.w ? 0.5 : 0.32); flashSprite.visible = true; flashSprite.material.rotation = Math.random() * 6;
  const spread = (mouse.aim ? W.aim : W.spread) + gun.bloom;
  camera.getWorldDirection(ray.d);
  ray.o.copy(camera.position).addScaledVector(ray.d, camDist * 0.9);
  const hitZ = new Map();
  for (let i = 0; i < W.pellets; i++) {
    const d = ray.d.clone(); const a = Math.random() * 7, r = Math.sqrt(Math.random()) * spread;
    const right = tmpV2.crossVectors(d, camera.up).normalize(), up = new V3().crossVectors(right, d);
    d.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
    const h = trace(ray.o, d, 90);
    if (i < 4) tracer(muzzle, h.point);
    if (h.type === 'zombie') {
      const falloff = clamp(1.3 - h.t / 18, 0.35, 1.15);
      h.zombie.hit(h.part, W.dmg * falloff, h.point, d, W.force * falloff);
      hitZ.set(h.zombie, true);
    } else if (h.type === 'barrel') { h.barrel.hp -= W.dmg; sparks.emit(h.point, tmpV.copy(d).multiplyScalar(-2), 2, 8, 0.4); if (h.barrel.hp <= 0) explodeBarrel(h.barrel); }
    else if (h.type !== 'air') { sparks.emit(h.point, tmpV.copy(d).multiplyScalar(-1.5), 1.5, 4, 0.3); dust.emit(h.point, tmpV.set(0, 0.6, 0), 0.4, 3, 0.8); }
  }
  if (hitZ.size) showHit(false);
  gun.bloom = Math.min(gun.bloom + (gun.w ? 0.02 : 0.006), 0.05);
  player.pitch = clamp(player.pitch + W.kick * (mouse.aim ? 0.5 : 1), -0.9, 0.75); player.yaw += rand(-1, 1) * W.kick * 0.25;
  updateHud();
}
function explodeBarrel(b) {
  if (!b.alive) return; b.alive = false; scene.remove(b.mesh);
  const c = new V3(b.x, 0.5, b.z);
  props.forEach(() => {});
  sfx.boom(); shake(clamp(1.2 - c.distanceTo(player.pos) / 20, 0.2, 1));
  boomLight.position.copy(c).setY(1.5); boomLight.intensity = 400;
  flames.emit(c, tmpV.set(0, 2, 0), 3.5, 160, 0.8); sparks.emit(c, tmpV.set(0, 4, 0), 7, 120, 1.2); dust.emit(c, tmpV.set(0, 1, 0), 3, 80, 2);
  decal(b.x, b.z, 1.2);
  for (const z of [...zombies]) {
    const d = z.pos.distanceTo(c); if (d > 6) continue;
    const dir = new V3().subVectors(z.pos, c).setY(0.6).normalize(), dmg = 320 * (1 - d / 6) + 20;
    z.recent += dmg; z.kill('torso', c.clone(), dir, 9 * (1 - d / 6) + 2);
  }
  for (const d of debris) { const dd = d.wrap.position.distanceTo(c); if (dd < 6) d.vel.add(tmpV.subVectors(d.wrap.position, c).normalize().multiplyScalar(8 * (1 - dd / 6)).setY(5 * (1 - dd / 6))); }
  const pd = player.pos.distanceTo(c); if (pd < 4.5) damagePlayer(Math.round(45 * (1 - pd / 4.5)), null);
  for (const o of barrels) if (o.alive && Math.hypot(o.x - b.x, o.z - b.z) < 4) setTimeout(() => explodeBarrel(o), 150 + Math.random() * 200);
  addScore(0, '爆破！');
}

// ------------------------------------------------------------------ game flow & HUD
const game = { state: 'loading', wave: 0, kills: 0, score: 0, time: 0, toSpawn: 0, spawnT: 0, breakT: 0 };
let best = 0; try { best = Number(localStorage.getItem('shigeki-best')) || 0; } catch {}
$('best').textContent = best;
function addScore(n, label) {
  game.score += n; $('score').textContent = game.score; $('kills').textContent = game.kills;
  if (label) { const d = document.createElement('div'); d.textContent = n ? `${label} +${n}` : label; $('feed').prepend(d); setTimeout(() => d.remove(), 2400); while ($('feed').children.length > 5) $('feed').lastChild.remove(); }
}
let hitTimer;
function showHit(kill) { const h = $('hitmarker'); h.className = 'on' + (kill ? ' kill' : ''); clearTimeout(hitTimer); hitTimer = setTimeout(() => { h.className = kill ? 'kill' : ''; }, kill ? 160 : 70); }
function banner(text, sub, ms = 2200) { const b = $('banner'); b.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`; b.classList.add('on'); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('on'), ms); }
function updateHud() {
  const W = WEAPONS[gun.w];
  $('hp').textContent = Math.ceil(player.hp); $('hpbar').style.width = player.hp + '%';
  $('weapon').textContent = W.name; $('ammo').textContent = `${gun.ammo[gun.w]}`; $('reload').hidden = !(gun.reloading > 0);
  $('wave').textContent = game.wave;
}
let shakeAmt = 0; const shake = (a) => { shakeAmt = Math.max(shakeAmt, a); };

function nextWave() {
  game.wave++; game.toSpawn = 5 + game.wave * 3; game.spawnT = 1; spawnBarrels();
  banner(`第${game.wave}波`, `${game.toSpawn} 体接近中`); updateHud();
}
function spawnZombie() {
  let x, z, tries = 0;
  do { const a = Math.random() * Math.PI * 2, r = rand(ARENA * 0.6, ARENA - 1); x = Math.cos(a) * r; z = Math.sin(a) * r; [x, z] = solid(x, z, 0.4); tries++; }
  while (Math.hypot(x - player.pos.x, z - player.pos.z) < 16 && tries < 20);
  const runner = Math.random() < Math.min(0.06 * (game.wave - 1), 0.35);
  zombies.push(new Zombie(x, z, runner ? rand(2.3, 2.9) : rand(0.55, 0.95) + game.wave * 0.05, runner));
}
function clearWorld() {
  for (const z of zombies) scene.remove(z.root); zombies.length = 0;
  while (debris.length) removeDebris(debris[0]);
  for (const m of decals) if (m) m.position.y = -10;
}
function startGame() {
  sfx.ensure(); clearWorld();
  Object.assign(game, { state: 'playing', wave: 0, kills: 0, score: 0, time: 0, breakT: 0 });
  Object.assign(player, { hp: 100, alive: true, yaw: Math.PI, pitch: -0.08 }); player.pos.set(0, 0, 0);
  gun.ammo = [30, 7]; gun.w = 0; gun.reloading = 0; gun.cd = 0.3; pmodel.shotgun.visible = false;
  $('menu').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch; $('score').textContent = 0; $('kills').textContent = 0;
  $('vignette').style.opacity = 0;
  if (!isTouch && canvas.requestPointerLock) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch {} }
  nextWave(); updateHud();
}
function pause() {
  if (game.state !== 'playing') return;
  game.state = 'paused'; mouse.fire = false; keys.clear();
  if (document.pointerLockElement) document.exitPointerLock();
  $('menu-text').innerHTML = '一時停止中'; $('results').hidden = true; $('start').textContent = '再開する'; $('menu').hidden = false; $('touch').hidden = true;
}
function resume() {
  game.state = 'playing'; $('menu').hidden = true; $('touch').hidden = !isTouch; sfx.ensure();
  if (!isTouch && canvas.requestPointerLock) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch {} }
}
function endGame() {
  game.state = 'over'; mouse.fire = false;
  if (document.pointerLockElement) document.exitPointerLock();
  const rec = game.score > best; if (rec) { best = game.score; try { localStorage.setItem('shigeki-best', best); } catch {} }
  $('best').textContent = best;
  setTimeout(() => {
    $('menu-text').innerHTML = rec ? '<b style="color:var(--blood-hi)">新記録</b>　喰われた。' : '喰われた。';
    const r = $('results'); r.hidden = false;
    r.innerHTML = [['到達', `第${game.wave}波`], ['撃破', game.kills], ['得点', game.score], ['最高', best]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    $('start').textContent = 'もう一度'; $('menu').hidden = false; $('hud').hidden = true; $('touch').hidden = true;
  }, 1600);
}
$('start').addEventListener('click', () => { if (game.state === 'paused') resume(); else startGame(); });

// ------------------------------------------------------------------ main loop
let camDist = 3.3;
const camPos = new V3(), clock = new THREE.Clock();
function updatePlayer(dt) {
  const W = WEAPONS[gun.w];
  let fx = 0, fz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) fz += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) fz -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) fx -= 1; if (keys.has('KeyD') || keys.has('ArrowRight')) fx += 1;
  fx += touch.mx; fz -= touch.my;
  const len = Math.hypot(fx, fz); if (len > 1) { fx /= len; fz /= len; }
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const speed = mouse.aim ? 2.3 : sprint && fz > 0 ? 6.0 : 3.9;
  const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
  const mx = (sy * fz - cy * fx) * speed, mz = (cy * fz + sy * fx) * speed;
  if (player.alive) { player.pos.x += (mx + player.vel.x) * dt; player.pos.z += (mz + player.vel.z) * dt; }
  player.vel.multiplyScalar(Math.exp(-dt * 8));
  for (const z of zombies) { const dx = player.pos.x - z.pos.x, dz = player.pos.z - z.pos.z, d = Math.hypot(dx, dz); if (d < 0.6 && d > 1e-4) { player.pos.x += (dx / d) * (0.6 - d) * 0.5; player.pos.z += (dz / d) * (0.6 - d) * 0.5; } }
  [player.pos.x, player.pos.z] = solid(player.pos.x, player.pos.z, 0.35);
  // body
  const moving = Math.hypot(mx, mz) > 0.1 && player.alive;
  player.walk += dt * (moving ? speed * 2.4 : 0);
  const s = Math.sin(player.walk);
  pmodel.g.position.copy(player.pos); pmodel.g.position.y = moving ? Math.abs(s) * 0.04 : 0;
  pmodel.g.rotation.y = player.yaw;
  pmodel.legs[0].rotation.x = moving ? s * 0.6 : 0; pmodel.legs[1].rotation.x = moving ? -s * 0.6 : 0;
  pmodel.arms.rotation.x = -player.pitch * 0.9 + (gun.reloading > 0 ? 0.5 : 0);
  if (!player.alive) { pmodel.g.rotation.x = Math.min(pmodel.g.rotation.x + dt * 2, 1.4); return; }
  pmodel.g.rotation.x = 0;
  // gun
  gun.cd -= dt; gun.bloom = Math.max(0, gun.bloom - dt * 0.12);
  if (gun.reloading > 0) { gun.reloading -= dt; if (gun.reloading <= 0) { gun.ammo[gun.w] = W.mag; updateHud(); } }
  if (mouse.fire && game.state === 'playing') fire();
  if (!mouse.fire) gun.semiReady = true;
  if (game.time - player.lastHurt > 6 && player.hp < 100) { player.hp = Math.min(100, player.hp + dt * 4); if (Math.random() < 0.05) updateHud(); }
}
function updateCamera(dt) {
  const aim = mouse.aim && player.alive;
  camDist += ((aim ? 1.5 : 3.3) - camDist) * Math.min(1, dt * 10);
  camera.fov += ((aim ? 42 : 62) - camera.fov) * Math.min(1, dt * 10); camera.updateProjectionMatrix();
  const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw), cp = Math.cos(player.pitch), sp = Math.sin(player.pitch);
  const fwd = tmpV.set(sy * cp, sp, cy * cp), right = tmpV2.set(-cy, 0, sy);
  const shoulder = aim ? 0.55 : 0.8;
  camPos.copy(player.pos).setY(player.alive ? 1.75 : 0.8).addScaledVector(right, shoulder).addScaledVector(fwd, -camDist);
  if (camPos.y < 0.3) camPos.y = 0.3;
  camera.position.copy(camPos);
  if (shakeAmt > 0) { camera.position.x += rand(-1, 1) * shakeAmt * 0.06; camera.position.y += rand(-1, 1) * shakeAmt * 0.06; shakeAmt = Math.max(0, shakeAmt - dt * 2.5); }
  camera.lookAt(camPos.x + fwd.x, camPos.y + fwd.y, camPos.z + fwd.z);
  $('crosshair').style.setProperty('--s', `${6 + ((aim ? WEAPONS[gun.w].aim : WEAPONS[gun.w].spread) + gun.bloom) * 260}px`);
  moon.position.set(player.pos.x - 12, 25, player.pos.z + 10); moon.target.position.copy(player.pos);
}
function updateWaves(dt) {
  if (game.toSpawn > 0) {
    game.spawnT -= dt;
    if (game.spawnT <= 0 && zombies.length < 14) { spawnZombie(); game.toSpawn--; game.spawnT = rand(0.6, 1.8) / Math.min(2, 1 + game.wave * 0.1); }
  } else if (zombies.length === 0) {
    if (game.breakT === 0) { game.breakT = 4.5; banner('殲滅', `第${game.wave}波 突破`); addScore(game.wave * 100, `第${game.wave}波クリア`); }
    game.breakT -= dt; if (game.breakT <= 0) { game.breakT = 0; nextWave(); }
  }
}
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (game.state === 'playing' || game.state === 'over') {
    game.time += dt;
    updatePlayer(dt);
    for (let i = zombies.length - 1; i >= 0; i--) { const z = zombies[i]; z.update(dt); z.updateStumps(dt); if (z.dead) zombies.splice(i, 1); }
    for (let i = 0; i < zombies.length; i++) for (let j = i + 1; j < zombies.length; j++) { // separation
      const a = zombies[i].pos, b = zombies[j].pos, dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz);
      if (d < 0.65 && d > 1e-4) { const k = (0.65 - d) * 0.5 / d; a.x += dx * k; a.z += dz * k; b.x -= dx * k; b.z -= dz * k; }
    }
    if (game.state === 'playing') updateWaves(dt);
    updateDebris(dt);
    blood.update(dt); mist.update(dt); flames.update(dt); sparks.update(dt); dust.update(dt);
    for (const t of tracers) if (t.t > 0) { t.t -= dt; t.line.material.opacity = t.t / 0.06; if (t.t <= 0) t.line.visible = false; }
    flashLight.intensity *= Math.exp(-dt * 40); if (flashLight.intensity < 0.5) { flashLight.intensity = 0; flashSprite.visible = false; }
    boomLight.intensity *= Math.exp(-dt * 6);
    updateCamera(dt);
  } else if (game.state === 'menu' || game.state === 'loading') {
    // attract mode: slow orbit around a few idle zombies
    const t = performance.now() / 1000; game.time += dt;
    for (const z of zombies) z.animate(dt, 0.6);
    camera.position.set(Math.sin(t * 0.1) * 5.5, 1.6, Math.cos(t * 0.1) * 5.5); camera.lookAt(0, 1.1, 0);
    blood.update(dt);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ boot
if (isTouch) document.body.classList.add('touch-mode');
requestAnimationFrame(frame);
loadModel().then(() => {
  game.state = 'menu';
  for (let i = 0; i < 3; i++) { const z = new Zombie(rand(-1.5, 1.5), rand(-1.5, 1.5), 0, false); z.heading = Math.random() * 7; z.root.rotation.y = z.heading; zombies.push(z); }
  pmodel.g.visible = true; pmodel.g.position.set(0, 0, -50);
  $('start').disabled = false; $('start').textContent = isTouch ? 'タップで開始' : 'クリックで開始';
  window.__game = { game, zombies, player, debris, startGame, spawnZombie, fireOnce: () => { gun.semiReady = true; fire(); }, look };
}).catch((e) => { console.error(e); $('start').textContent = 'モデルの読み込みに失敗しました'; });
