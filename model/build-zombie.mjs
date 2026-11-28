// Procedural "realistic" zombie sculpt.
// The body is defined as a signed distance field (bones, muscles, face, torn
// clothes, wounds), meshed with surface nets, then vertex-painted (mottled
// skin, veins, bruises, blood, grime) with baked ambient occlusion.
// Output: a single binary glTF (zombie.glb). No dependencies.
//
//   node model/build-zombie.mjs [out.glb] [voxelSizeMeters] [--parts]
//
// --parts writes a game-ready version split into 13 body parts, one glTF node
// per part with its pivot at the joint (pelvis > torso > head/arms, pelvis >
// legs) and a hit capsule for each part stored in the node extras.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ARGS = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const PARTS = process.argv.includes('--parts');
const OUT = ARGS[0] ?? fileURLToPath(new URL(PARTS ? './zombie-parts.glb' : './zombie.glb', import.meta.url));
const STEP = Number(ARGS[1] ?? (PARTS ? 0.0085 : 0.0045));

// ---------------------------------------------------------------- math utils
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
function smax(a, b, k) { return -smin(-a, -b, k); }

function hash3(x, y, z) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash3(xi, yi, zi), b = hash3(xi + 1, yi, zi), c = hash3(xi, yi + 1, zi), d = hash3(xi + 1, yi + 1, zi);
  const e = hash3(xi, yi, zi + 1), f = hash3(xi + 1, yi, zi + 1), g = hash3(xi, yi + 1, zi + 1), h = hash3(xi + 1, yi + 1, zi + 1);
  return mix(mix(mix(a, b, ux), mix(c, d, ux), uy), mix(mix(e, f, ux), mix(g, h, ux), uy), uz);
}
function fbm(x, y, z, oct = 4) {
  let s = 0, amp = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { s += amp * vnoise(x, y, z); n += amp; x = x * 2.03 + 17.1; y = y * 2.03 + 3.7; z = z * 2.03 + 9.2; amp *= 0.5; }
  return s / n;
}

// distance to a capsule whose radius tapers from r1 (at a) to r2 (at b)
function cap(px, py, pz, ax, ay, az, bx, by, bz, r1, r2) {
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (r1 + (r2 - r1) * h);
}
// ellipsoid (iq's bound approximation)
function ell(px, py, pz, cx, cy, cz, rx, ry, rz) {
  const x = px - cx, y = py - cy, z = pz - cz;
  const k0 = Math.sqrt((x / rx) ** 2 + (y / ry) ** 2 + (z / rz) ** 2);
  const k1 = Math.sqrt((x / (rx * rx)) ** 2 + (y / (ry * ry)) ** 2 + (z / (rz * rz)) ** 2);
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
function norm(v) { const l = len3(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

// ---------------------------------------------------------------- materials
const SKIN = 0, SHIRT = 1, PANTS = 2, SHOE = 3, BONE = 4, FLESH = 5, TEETH = 6, EYE = 7, DARK = 8;

// ---------------------------------------------------------------- rig (meters, y up, face +z)
// head frame
const HC = [0.02, 1.635, 0.15];
const yaw = -0.18, pitch = 0.06, roll = 0.24;
const R = (() => {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch), cz = Math.cos(roll), sz = Math.sin(roll);
  const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];
  const Rx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]];
  const Rz = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]];
  const mul = (A, B) => A.map((r, i) => B[0].map((_, j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  return mul(mul(Ry, Rx), Rz);
})();
const headToWorld = (x, y, z) => [
  HC[0] + R[0][0] * x + R[0][1] * y + R[0][2] * z,
  HC[1] + R[1][0] * x + R[1][1] * y + R[1][2] * z,
  HC[2] + R[2][0] * x + R[2][1] * y + R[2][2] * z,
];
const JAW = 0.32, JAWC = Math.cos(JAW), JAWS = Math.sin(JAW), JHY = -0.015, JHZ = 0.005;

const NECK_A = [0, 1.47, 0.085], NECK_B = headToWorld(0, -0.05, -0.02);
const SCM = [-1, 1].map((s) => [headToWorld(s * 0.05, -0.045, -0.015), [s * 0.022, 1.468, 0.13]]);

// arms
const S_L = [0.185, 1.44, 0.07], E_L = [0.25, 1.31, 0.32], W_L = [0.23, 1.27, 0.56];
const S_R = [-0.185, 1.42, 0.06], E_R = [-0.235, 1.16, 0.0], W_R = [-0.24, 0.93, 0.07];
// legs
const H_L = [0.09, 0.93, 0.0], K_L = [0.11, 0.52, 0.07], A_L = [0.12, 0.095, 0.02];
const H_R = [-0.09, 0.93, -0.01], K_R = [-0.11, 0.5, -0.05], A_R = [-0.12, 0.12, -0.17];

// hands: list of capsules [ax,ay,az,bx,by,bz,r1,r2]
function buildHand(W, fwd, up, thumbSide, curl) {
  const f = norm(fwd); const s0 = norm(thumbSide); const u = norm(cross(s0, f)); const s = cross(f, u);
  const at = (a, b, c) => [W[0] + s[0] * a + u[0] * b + f[0] * c, W[1] + s[1] * a + u[1] * b + f[1] * c, W[2] + s[2] * a + u[2] * b + f[2] * c];
  const caps = [];
  // flat palm from 3 capsules
  for (const o of [0.022, 0.0, -0.02]) { const a = at(o * 0.6, 0, 0.005), b = at(o * 1.15, -0.002, 0.078); caps.push([...a, ...b, 0.016, 0.0125]); }
  const fingers = [[0.025, 1.0], [0.008, 1.1], [-0.009, 1.02], [-0.025, 0.8]];
  fingers.forEach(([off, sc], fi) => {
    let p = at(off, 0, 0.085); let th = 0; let r = 0.0092 - fi * 0.0005;
    const segs = [0.042, 0.027, 0.02];
    segs.forEach((L, si) => {
      th += curl[si] + (hash3(fi, si, 7) - 0.5) * 0.3;
      const dir = [f[0] * Math.cos(th) - u[0] * Math.sin(th), f[1] * Math.cos(th) - u[1] * Math.sin(th), f[2] * Math.cos(th) - u[2] * Math.sin(th)];
      const q = [p[0] + dir[0] * L * sc, p[1] + dir[1] * L * sc, p[2] + dir[2] * L * sc];
      caps.push([...p, ...q, r, r * 0.86]); p = q; r *= 0.86;
    });
  });
  // thumb
  let p = at(0.028, -0.008, 0.018);
  const td = norm([s[0] * 0.55 + f[0] * 0.8 - u[0] * 0.35, s[1] * 0.55 + f[1] * 0.8 - u[1] * 0.35, s[2] * 0.55 + f[2] * 0.8 - u[2] * 0.35]);
  let q = [p[0] + td[0] * 0.04, p[1] + td[1] * 0.04, p[2] + td[2] * 0.04]; caps.push([...p, ...q, 0.013, 0.01]);
  const td2 = norm([td[0] * 0.7 + f[0] * 0.5 - u[0] * 0.3, td[1] * 0.7 + f[1] * 0.5 - u[1] * 0.3, td[2] * 0.7 + f[2] * 0.5 - u[2] * 0.3]);
  const q2 = [q[0] + td2[0] * 0.03, q[1] + td2[1] * 0.03, q[2] + td2[2] * 0.03]; caps.push([...q, ...q2, 0.01, 0.0078]);
  return caps;
}
const HAND_L = buildHand(W_L, [0.05, -0.25, 1], [0, 1, 0], [-1, 0, 0], [0.35, 0.75, 0.55]);
const HAND_R = buildHand(W_R, [0.02, -1, 0.1], [-1, 0, 0], [0, 0, 1], [0.25, 0.5, 0.4]);
const handBound = (caps) => { let c = [0, 0, 0]; caps.forEach((k) => { c[0] += k[0]; c[1] += k[1]; c[2] += k[2]; }); return c.map((v) => v / caps.length); };
const HB_L = handBound(HAND_L), HB_R = handBound(HAND_R);

// right bare foot toes
const TOES_R = [];
for (let i = 0; i < 5; i++) {
  const x = -0.105 - i * 0.012, base = [x, 0.03, -0.045 + Math.abs(i - 1) * -0.004];
  TOES_R.push([...base, x - 0.002, 0.018, -0.012 - i * 0.004 - (i === 0 ? 0 : 0.004), i === 0 ? 0.013 : 0.0085, i === 0 ? 0.011 : 0.0072]);
}

// teeth
const UPPER_TEETH = [], LOWER_TEETH = [];
for (let i = -4; i <= 4; i++) {
  if (i === -3 || i === 2) continue;
  const a = i * 0.165, h = hash3(i, 3, 3);
  UPPER_TEETH.push([0.034 * Math.sin(a), -0.049 - h * 0.002, 0.06 + 0.034 * Math.cos(a), 0.0044, 0.0062 + h * 0.002, 0.0035]);
}
for (let i = -4; i <= 4; i++) {
  if (i === 1 || i === -4) continue;
  const a = i * 0.17, h = hash3(i, 5, 1);
  LOWER_TEETH.push([0.029 * Math.sin(a), -0.05 + h * 0.002, 0.053 + 0.029 * Math.cos(a), 0.0038, 0.0055 + h * 0.0015, 0.0032]);
}

const WOUND = [0.1, 1.22, 0.11], BITE = [-0.04, 1.535, 0.12];

// ---------------------------------------------------------------- the SDF
let D, M, WM = false;
function add(d, m, k) { if (WM && d < D) M = m; D = k > 0 ? smin(D, d, k) : Math.min(D, d); }
function carve(d, k, m) { const nd = k > 0 ? smax(D, -d, k) : Math.max(D, -d); if (WM && m >= 0 && -d >= D - 0.0015) M = m; D = nd; }
const capA = (x, y, z, A, B, r1, r2) => cap(x, y, z, A[0], A[1], A[2], B[0], B[1], B[2], r1, r2);
function handD(x, y, z, caps, hb) {
  if (len3(x - hb[0], y - hb[1], z - hb[2]) > 0.2) return len3(x - hb[0], y - hb[1], z - hb[2]) - 0.1;
  let d = 1e9;
  for (const c of caps) d = smin(d, cap(x, y, z, c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7]), 0.008);
  return d;
}

function sdf(x, y, z) {
  D = 1e9; M = SKIN;
  // ---- torso (gaunt, hunched)
  add(ell(x, y, z, 0, 1.12, 0.01, 0.135, 0.13, 0.09), SKIN, 0);
  add(capA(x, y, z, [0, 1.0, -0.005], [0, 1.22, 0.025], 0.118, 0.125), SKIN, 0.05);
  add(ell(x, y, z, 0, 1.33, 0.045, 0.172, 0.15, 0.103), SKIN, 0.06);
  add(ell(x, y, z, 0, 1.38, -0.03, 0.13, 0.12, 0.065), SKIN, 0.05);
  add(cap(x, y, z, -0.17, 1.425, 0.05, 0.17, 1.445, 0.06, 0.05, 0.05), SKIN, 0.06);
  add(cap(x, y, z, 0.085, 1.475, 0.06, 0, 1.52, 0.085, 0.04, 0.032), SKIN, 0.04);
  add(cap(x, y, z, -0.085, 1.465, 0.055, 0, 1.52, 0.085, 0.04, 0.032), SKIN, 0.04);
  // sunken belly under the ribcage
  carve(ell(x, y, z, 0, 1.14, 0.125, 0.085, 0.06, 0.035), 0.04, -1);
  // rib ridges on the flanks / chest
  const ribZone = sstep(1.17, 1.24, y) * (1 - sstep(1.42, 1.47, y)) * sstep(0.03, 0.09, Math.abs(x));
  if (ribZone > 0) D -= ribZone * 0.0032 * (0.5 + 0.5 * Math.sin((y - 0.015 * Math.abs(x) * 10) * 82));
  // collarbones
  add(cap(x, y, z, 0.02, 1.462, 0.13, 0.15, 1.468, 0.09, 0.0095, 0.009), SKIN, 0.012);
  add(cap(x, y, z, -0.02, 1.458, 0.13, -0.15, 1.452, 0.085, 0.0095, 0.009), SKIN, 0.012);
  const torsoD = D;

  // ---- neck (stringy tendons)
  add(capA(x, y, z, NECK_A, NECK_B, 0.046, 0.04), SKIN, 0.03);
  for (const [a, b] of SCM) add(capA(x, y, z, a, b, 0.011, 0.012), SKIN, 0.012);
  add(cap(x, y, z, 0.006, 1.49, 0.12, 0.012, 1.55, 0.135, 0.011, 0.009), SKIN, 0.015); // larynx

  // ---- arms
  add(ell(x, y, z, S_L[0] + 0.01, S_L[1] + 0.005, S_L[2], 0.052, 0.05, 0.05), SKIN, 0.03);
  add(ell(x, y, z, S_R[0] - 0.01, S_R[1] + 0.005, S_R[2], 0.052, 0.05, 0.05), SKIN, 0.03);
  const uaL = capA(x, y, z, S_L, E_L, 0.042, 0.031), uaR = capA(x, y, z, S_R, E_R, 0.042, 0.031);
  add(uaL, SKIN, 0.025); add(uaR, SKIN, 0.025);
  add(capA(x, y, z, E_L, W_L, 0.033, 0.024), SKIN, 0.015); add(capA(x, y, z, E_R, W_R, 0.033, 0.024), SKIN, 0.015);
  add(ell(x, y, z, mix(E_L[0], W_L[0], 0.25), mix(E_L[1], W_L[1], 0.25) + 0.006, mix(E_L[2], W_L[2], 0.25), 0.036, 0.03, 0.06), SKIN, 0.02);
  add(ell(x, y, z, mix(E_R[0], W_R[0], 0.25) - 0.004, mix(E_R[1], W_R[1], 0.25), mix(E_R[2], W_R[2], 0.25), 0.032, 0.06, 0.034), SKIN, 0.02);
  add(handD(x, y, z, HAND_L, HB_L), SKIN, 0.012);
  add(handD(x, y, z, HAND_R, HB_R), SKIN, 0.012);

  // ---- pelvis & legs
  const pel = ell(x, y, z, 0, 0.97, -0.01, 0.16, 0.11, 0.105);
  add(pel, SKIN, 0.05);
  const thL = capA(x, y, z, H_L, K_L, 0.078, 0.05), thR = capA(x, y, z, H_R, K_R, 0.078, 0.05);
  const caL = smin(capA(x, y, z, K_L, A_L, 0.047, 0.032), ell(x, y, z, mix(K_L[0], A_L[0], 0.28), mix(K_L[1], A_L[1], 0.28), mix(K_L[2], A_L[2], 0.28) - 0.022, 0.042, 0.075, 0.042), 0.02);
  const caR = smin(capA(x, y, z, K_R, A_R, 0.047, 0.032), ell(x, y, z, mix(K_R[0], A_R[0], 0.28), mix(K_R[1], A_R[1], 0.28), mix(K_R[2], A_R[2], 0.28) - 0.022, 0.042, 0.075, 0.042), 0.02);
  add(thL, SKIN, 0.04); add(thR, SKIN, 0.04);
  add(caL, SKIN, 0.02); add(caR, SKIN, 0.02);
  add(ell(x, y, z, K_L[0], K_L[1] + 0.005, K_L[2] + 0.035, 0.03, 0.03, 0.02), SKIN, 0.02);
  add(ell(x, y, z, K_R[0], K_R[1] + 0.005, K_R[2] + 0.035, 0.03, 0.03, 0.02), SKIN, 0.02);
  // right bare foot, dragged on its toes
  add(cap(x, y, z, A_R[0], A_R[1] - 0.02, A_R[2], -0.125, 0.034, -0.05, 0.03, 0.026), SKIN, 0.02);
  add(ell(x, y, z, A_R[0], A_R[1] - 0.025, A_R[2] - 0.035, 0.028, 0.03, 0.03), SKIN, 0.02); // heel
  for (const t of TOES_R) add(cap(x, y, z, t[0], t[1], t[2], t[3], t[4], t[5], t[6], t[7]), SKIN, 0.006);
  const legsD = Math.min(pel, smin(smin(thL, caL, 0.03), smin(thR, caR, 0.03), 0.02));

  // ---- head (in head-local frame)
  const dx = x - HC[0], dy = y - HC[1], dz = z - HC[2];
  const lx = R[0][0] * dx + R[1][0] * dy + R[2][0] * dz;
  const ly = R[0][1] * dx + R[1][1] * dy + R[2][1] * dz;
  const lz = R[0][2] * dx + R[1][2] * dy + R[2][2] * dz;
  const headNear = len3(lx, ly, lz) < 0.2;
  if (headNear) {
    add(ell(lx, ly, lz, 0, 0.025, -0.005, 0.074, 0.088, 0.098), SKIN, 0.03);
    add(ell(lx, ly, lz, 0, -0.008, 0.035, 0.062, 0.072, 0.068), SKIN, 0.03);
    add(cap(lx, ly, lz, -0.044, 0.028, 0.082, 0.044, 0.028, 0.082, 0.013, 0.013), SKIN, 0.02);
    add(ell(lx, ly, lz, 0.047, -0.013, 0.062, 0.018, 0.013, 0.02), SKIN, 0.018);
    add(ell(lx, ly, lz, -0.047, -0.013, 0.062, 0.018, 0.013, 0.02), SKIN, 0.018);
    add(ell(lx, ly, lz, 0, -0.035, 0.066, 0.037, 0.022, 0.04), SKIN, 0.02);
    // lower jaw, hanging open
    const jy = ly - JHY, jz = lz - JHZ;
    const cy = jy * JAWC + jz * JAWS + JHY, cz = -jy * JAWS + jz * JAWC + JHZ;
    add(cap(lx, cy, cz, 0.05, -0.03, -0.005, 0.02, -0.07, 0.07, 0.016, 0.017), SKIN, 0.02);
    add(cap(lx, cy, cz, -0.05, -0.03, -0.005, -0.02, -0.07, 0.07, 0.016, 0.017), SKIN, 0.02);
    add(ell(lx, cy, cz, 0, -0.072, 0.08, 0.024, 0.02, 0.02), SKIN, 0.02);
    // hollow cheeks & temples
    carve(ell(lx, ly, lz, 0.068, -0.045, 0.06, 0.018, 0.02, 0.024), 0.02, -1);
    carve(ell(lx, ly, lz, -0.068, -0.045, 0.06, 0.018, 0.02, 0.024), 0.02, -1);
    carve(ell(lx, ly, lz, 0.082, 0.03, 0.035, 0.01, 0.018, 0.018), 0.02, -1);
    carve(ell(lx, ly, lz, -0.082, 0.03, 0.035, 0.01, 0.018, 0.018), 0.02, -1);
    // nose with rotted tip & nostrils
    add(cap(lx, ly, lz, 0, 0.016, 0.097, 0, -0.022, 0.112, 0.0075, 0.012), SKIN, 0.012);
    carve(len3(lx - 0.007, ly + 0.028, lz - 0.105) - 0.0048, 0.003, DARK);
    carve(len3(lx + 0.007, ly + 0.028, lz - 0.105) - 0.0048, 0.003, DARK);
    carve(len3(lx - 0.012, ly + 0.006, lz - 0.113) - 0.009, 0.004, FLESH);
    // ears (right one torn)
    add(ell(lx, ly, lz, 0.077, 0.0, -0.008, 0.011, 0.028, 0.018), SKIN, 0.008);
    add(ell(lx, ly, lz, -0.077, 0.0, -0.008, 0.011, 0.028, 0.018), SKIN, 0.008);
    carve(ell(lx, ly, lz, 0.08, -0.004, -0.008, 0.006, 0.02, 0.012), 0.004, DARK);
    carve(ell(lx, ly, lz, -0.08, -0.004, -0.008, 0.006, 0.02, 0.012), 0.004, DARK);
    carve(len3(lx + 0.082, ly - 0.025, lz + 0.012) - 0.014, 0.003, FLESH);
    // deep eye sockets
    carve(ell(lx, ly, lz, 0.032, 0.006, 0.09, 0.021, 0.016, 0.02), 0.01, DARK);
    carve(ell(lx, ly, lz, -0.032, 0.006, 0.09, 0.021, 0.016, 0.02), 0.01, DARK);
    // mouth cavity
    carve(ell(lx, ly, lz, 0, -0.064, 0.088, 0.03, 0.016, 0.036), 0.006, DARK);
  }

  // ---- skin surface detail: wrinkles, sagging lumps
  const n1 = fbm(x * 22, y * 22, z * 22, 3);
  D += (n1 - 0.5) * 0.0045 + (vnoise(x * 90, y * 90, z * 90) - 0.5) * 0.0008;

  if (headNear) {
    add(len3(lx - 0.032, ly - 0.004, lz - 0.075) - 0.0115, EYE, 0);
    add(len3(lx + 0.032, ly - 0.002, lz - 0.075) - 0.0115, EYE, 0);
    // heavy, drooping eyelids
    for (const sx of [1, -1]) {
      add(ell(lx, ly, lz, sx * 0.032, 0.0115, 0.077, 0.0165, 0.0085, 0.0125), SKIN, 0.004);
      add(ell(lx, ly, lz, sx * 0.032, -0.0105, 0.076, 0.0155, 0.0055, 0.0115), SKIN, 0.004);
    }
    for (const t of UPPER_TEETH) add(ell(lx, ly, lz, t[0], t[1], t[2], t[3], t[4], t[5]), TEETH, 0.001);
    const jy = ly - JHY, jz = lz - JHZ;
    const cy = jy * JAWC + jz * JAWS + JHY, cz = -jy * JAWS + jz * JAWC + JHZ;
    for (const t of LOWER_TEETH) add(ell(lx, cy, cz, t[0], t[1], t[2], t[3], t[4], t[5]), TEETH, 0.001);
  }

  // ---- shirt: torn, filthy, offset over the torso
  let shirt = torsoD - 0.009;
  shirt = Math.min(shirt, ell(x, y, z, 0, 1.42, 0.03, 0.2, 0.06, 0.1));
  // sleeves cut along the arm with frayed edges
  let slL = uaL - 0.011, slR = uaR - 0.011;
  if (slL < 0.05) {
    const t = ((x - S_L[0]) * (E_L[0] - S_L[0]) + (y - S_L[1]) * (E_L[1] - S_L[1]) + (z - S_L[2]) * (E_L[2] - S_L[2])) / 0.288;
    slL = Math.max(slL, t - 0.1 - (fbm(y * 40, z * 40, 1, 3) - 0.5) * 0.06);
  }
  if (slR < 0.05) {
    const t = ((x - S_R[0]) * (E_R[0] - S_R[0]) + (y - S_R[1]) * (E_R[1] - S_R[1]) + (z - S_R[2]) * (E_R[2] - S_R[2])) / 0.27;
    slR = Math.max(slR, t - 0.22 - (fbm(1, y * 40, z * 40, 3) - 0.5) * 0.06);
  }
  shirt = smin(shirt, Math.min(slL, slR), 0.02);
  if (shirt < 0.05) {
    shirt += (fbm(x * 9, y * 30, z * 9, 3) - 0.5) * 0.008; // vertical folds
    shirt = Math.max(shirt, 0.935 + (fbm(x * 18, 0, z * 18, 3) - 0.5) * 0.08 - y); // ragged hem
    shirt = Math.max(shirt, 0.105 - len3(x, (y - 1.53) * 1.2, z - 0.1)); // neckline
    shirt = Math.max(shirt, (fbm(x * 7 + 5, y * 7, z * 7, 4) - 0.64) * 0.25); // holes
    shirt = Math.max(shirt, 0.085 + (vnoise(x * 50, y * 50, z * 50) - 0.5) * 0.03 - len3(x - WOUND[0], y - WOUND[1], z - WOUND[2]));
    add(shirt, SHIRT, 0);
  }

  // ---- trousers (right leg ripped off below the knee)
  let pants = legsD - 0.013;
  if (pants < 0.05) {
    pants += (fbm(x * 30, y * 12, z * 30, 3) - 0.5) * 0.007;
    pants = Math.max(pants, y - 1.02 - (vnoise(x * 30, 0, z * 30) - 0.5) * 0.015);
    pants = Math.max(pants, (x > 0 ? 0.135 : 0.43) + (fbm(x * 40, 2, z * 40, 3) - 0.5) * (x > 0 ? 0.02 : 0.08) - y);
    pants = Math.max(pants, (fbm(x * 9 + 11, y * 9, z * 9, 4) - 0.7) * 0.25);
    add(pants, PANTS, 0);
  }
  // ---- left boot
  if (x > 0 && y < 0.2) {
    let boot = smin(cap(x, y, z, 0.12, 0.05, -0.045, 0.13, 0.045, 0.15, 0.05, 0.043), cap(x, y, z, 0.12, 0.05, -0.01, A_L[0], A_L[1] + 0.03, A_L[2], 0.05, 0.043), 0.03);
    boot += (vnoise(x * 80, y * 80, z * 80) - 0.5) * 0.002;
    add(boot, SHOE, 0);
  }

  // ---- wounds
  const wd = len3(x - WOUND[0], y - WOUND[1], z - WOUND[2]);
  if (wd < 0.12) {
    carve(wd - 0.047 - (fbm(x * 35, y * 35, z * 35, 3) - 0.5) * 0.03, 0.006, FLESH);
    for (const ry of [1.255, 1.215, 1.175]) add(cap(x, y, z, 0.045, ry, 0.085, 0.16, ry - 0.016, 0.05, 0.0068, 0.0058) + (vnoise(x * 120, y * 120, z * 120) - 0.5) * 0.0015, BONE, 0.004);
    add(ell(x, y, z, 0.095, 1.19, 0.075, 0.028, 0.02, 0.022) + (fbm(x * 60, y * 60, z * 60, 2) - 0.5) * 0.008, FLESH, 0.008);
  }
  const bd = len3((x - BITE[0]) * 0.9, y - BITE[1], z - BITE[2]);
  if (bd < 0.08) carve(bd - 0.016 - (fbm(x * 60, y * 60, z * 60, 2) - 0.5) * 0.012, 0.004, FLESH);
  const fd = len3(x + 0.215, y - 1.24, z - 0.05); // gouge in the right upper arm
  if (fd < 0.08) carve(ell(x, y, z, -0.222, 1.24, 0.05, 0.016, 0.03, 0.022) - (fbm(x * 60, y * 60, z * 60, 2) - 0.5) * 0.01, 0.004, FLESH);

  // flat on the ground
  D = Math.max(D, -y);
  return D;
}
function sdfMat(x, y, z) { WM = true; const d = sdf(x, y, z); WM = false; return [d, M]; }

// ---------------------------------------------------------------- sampling (coarse→fine band)
const BX = [-0.42, 0.42], BY = [-0.01, 1.82], BZ = [-0.3, 0.78];
const t0 = Date.now();
const CS = STEP * 6;
const cnx = Math.ceil((BX[1] - BX[0]) / CS) + 2, cny = Math.ceil((BY[1] - BY[0]) / CS) + 2, cnz = Math.ceil((BZ[1] - BZ[0]) / CS) + 2;
const coarse = new Float32Array(cnx * cny * cnz);
for (let k = 0; k < cnz; k++) for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++)
  coarse[i + cnx * (j + cny * k)] = sdf(BX[0] + i * CS, BY[0] + j * CS, BZ[0] + k * CS);
const nx = Math.ceil((BX[1] - BX[0]) / STEP) + 1, ny = Math.ceil((BY[1] - BY[0]) / STEP) + 1, nz = Math.ceil((BZ[1] - BZ[0]) / STEP) + 1;
const grid = new Float32Array(nx * ny * nz);
const BAND = CS * 1.2 + 0.012;
let fullEvals = 0;
for (let k = 0; k < nz; k++) {
  const z = BZ[0] + k * STEP, ck = Math.round((k * STEP) / CS);
  for (let j = 0; j < ny; j++) {
    const y = BY[0] + j * STEP, cj = Math.round((j * STEP) / CS);
    for (let i = 0; i < nx; i++) {
      const x = BX[0] + i * STEP, ci = Math.round((i * STEP) / CS);
      const c = coarse[ci + cnx * (cj + cny * ck)];
      if (Math.abs(c) > BAND) { grid[i + nx * (j + ny * k)] = c; continue; }
      grid[i + nx * (j + ny * k)] = sdf(x, y, z); fullEvals++;
    }
  }
}
console.log(`grid ${nx}x${ny}x${nz}, ${fullEvals} fine evals, ${((Date.now() - t0) / 1000).toFixed(1)}s`);

// ---------------------------------------------------------------- surface nets
const cellIdx = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
const pos = [];
const G = (i, j, k) => grid[i + nx * (j + ny * k)];
const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
const cv = new Float64Array(8);
for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
  let mask = 0;
  for (let c = 0; c < 8; c++) { const v = G(i + CORNERS[c][0], j + CORNERS[c][1], k + CORNERS[c][2]); cv[c] = v; if (v < 0) mask |= 1 << c; }
  if (mask === 0 || mask === 255) continue;
  let sx = 0, sy = 0, sz = 0, n = 0;
  for (const [a, b] of EDGES) {
    if ((cv[a] < 0) === (cv[b] < 0)) continue;
    const t = cv[a] / (cv[a] - cv[b]);
    sx += CORNERS[a][0] + (CORNERS[b][0] - CORNERS[a][0]) * t;
    sy += CORNERS[a][1] + (CORNERS[b][1] - CORNERS[a][1]) * t;
    sz += CORNERS[a][2] + (CORNERS[b][2] - CORNERS[a][2]) * t; n++;
  }
  cellIdx[i + (nx - 1) * (j + (ny - 1) * k)] = pos.length / 3;
  pos.push(BX[0] + (i + sx / n) * STEP, BY[0] + (j + sy / n) * STEP, BZ[0] + (k + sz / n) * STEP);
}
const C = (i, j, k) => cellIdx[i + (nx - 1) * (j + (ny - 1) * k)];
const tris = [];
const posArr = pos;
function quad(a, b, c, d, flip) {
  if (a < 0 || b < 0 || c < 0 || d < 0) return;
  if (flip) { const t = b; b = d; d = t; }
  const dd = (p, q) => (posArr[p * 3] - posArr[q * 3]) ** 2 + (posArr[p * 3 + 1] - posArr[q * 3 + 1]) ** 2 + (posArr[p * 3 + 2] - posArr[q * 3 + 2]) ** 2;
  if (dd(a, c) < dd(b, d)) tris.push(a, b, c, a, c, d); else tris.push(a, b, d, b, c, d);
}
for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
  const v0 = G(i, j, k) < 0;
  if (i < nx - 2 && v0 !== (G(i + 1, j, k) < 0)) quad(C(i, j - 1, k - 1), C(i, j, k - 1), C(i, j, k), C(i, j - 1, k), !v0);
  if (j < ny - 2 && v0 !== (G(i, j + 1, k) < 0)) quad(C(i - 1, j, k - 1), C(i - 1, j, k), C(i, j, k), C(i, j, k - 1), !v0);
  if (k < nz - 2 && v0 !== (G(i, j, k + 1) < 0)) quad(C(i - 1, j - 1, k), C(i, j - 1, k), C(i, j, k), C(i - 1, j, k), !v0);
}
const nV = pos.length / 3;
console.log(`mesh ${nV} verts, ${tris.length / 3} tris`);

// ---------------------------------------------------------------- normals, projection, paint, AO
function grad(x, y, z, e) {
  const gx = sdf(x + e, y, z) - sdf(x - e, y, z), gy = sdf(x, y + e, z) - sdf(x, y - e, z), gz = sdf(x, y, z + e) - sdf(x, y, z - e);
  const l = len3(gx, gy, gz) || 1; return [gx / l, gy / l, gz / l];
}
function bloodAt(x, y, z, lx, ly, lz) {
  let b = 0;
  // drooling from the mouth down the chin, neck and shirt front
  const drip = sstep(0.045, 0.0, Math.abs(x - 0.01 - (vnoise(y * 25, 0, 3) - 0.5) * 0.03)) * sstep(1.05, 1.3, y) * (1 - sstep(1.6, 1.65, y)) * sstep(0.04, 0.1, z);
  b = Math.max(b, drip * sstep(0.35, 0.6, fbm(x * 30, y * 6, z * 30, 3)));
  if (Math.abs(lx) < 0.05 && ly < -0.03 && lz > 0.03) b = Math.max(b, sstep(0.05, 0.0, Math.abs(lx)) * sstep(-0.03, -0.07, ly) * 0.9);
  const near = (c, r) => sstep(r, r * 0.35, len3(x - c[0], y - c[1], z - c[2]));
  b = Math.max(b, near(WOUND, 0.14) * sstep(0.3, 0.55, fbm(x * 20, y * 20, z * 20, 3)));
  b = Math.max(b, near(BITE, 0.08) * sstep(0.25, 0.5, fbm(x * 25, y * 25, z * 25, 3)));
  // stain running down from the wound
  b = Math.max(b, sstep(0.06, 0.0, Math.abs(x - 0.1 - (vnoise(y * 20, 1, 1) - 0.5) * 0.06)) * sstep(0.9, 1.0, y) * (1 - sstep(1.2, 1.25, y)) * sstep(0.04, 0.08, z) * sstep(0.3, 0.55, fbm(x * 25, y * 8, z * 25, 3)));
  b = Math.max(b, near(HB_L, 0.12) * sstep(0.4, 0.62, fbm(x * 25, y * 25, z * 25, 3)));
  return clamp(b, 0, 1);
}
function paint(x, y, z, m) {
  const dx = x - HC[0], dy = y - HC[1], dz = z - HC[2];
  const lx = R[0][0] * dx + R[1][0] * dy + R[2][0] * dz, ly = R[0][1] * dx + R[1][1] * dy + R[2][1] * dz, lz = R[0][2] * dx + R[1][2] * dy + R[2][2] * dz;
  let c;
  const g = fbm(x * 5, y * 5, z * 5, 4), g2 = fbm(x * 18 + 3, y * 18, z * 18, 4), g3 = fbm(x * 60, y * 60, z * 60, 3);
  switch (m) {
    case SKIN: {
      c = [mix(0.46, 0.58, g), mix(0.54, 0.58, g), mix(0.42, 0.4, g)];
      const mot = 0.78 + 0.35 * g2; c = c.map((v) => v * mot);
      const bru = sstep(0.6, 0.72, fbm(x * 3 + 9, y * 3, z * 3, 4)) * 0.75;
      c = c.map((v, i) => mix(v, [0.34, 0.25, 0.33][i], bru));
      const vein = 1 - sstep(0.0, 0.035, Math.abs(fbm(x * 14 + 1, y * 14, z * 14, 2) - 0.5));
      c = c.map((v, i) => mix(v, [0.27, 0.32, 0.38][i], vein * 0.55));
      const lividity = sstep(1.0, 0.75, y) * 0.35 + (len3(x - W_R[0], y - W_R[1], z - W_R[2]) < 0.18 ? 0.35 : 0);
      c = c.map((v, i) => mix(v, [0.36, 0.27, 0.36][i], lividity));
      const ring = sstep(0.04, 0.012, Math.min(len3(lx - 0.032, ly - 0.002, lz - 0.085), len3(lx + 0.032, ly - 0.002, lz - 0.085)));
      c = c.map((v, i) => mix(v, [0.16, 0.11, 0.12][i], ring * 0.85));
      const dirt = sstep(0.55, 0.8, fbm(x * 8 + 4, y * 8, z * 8, 4)) * 0.6 + sstep(0.35, 0.0, y) * 0.4;
      c = c.map((v, i) => mix(v, [0.26, 0.22, 0.16][i], dirt));
      // thin, patchy hair on the scalp
      if (len3(lx, ly, lz) < 0.14 && ly > 0.03 && lz < 0.085) {
        const hair = sstep(0.03, 0.07, ly) * sstep(0.35, 0.55, fbm(lx * 25, ly * 25, lz * 25, 4)) * (0.55 + 0.45 * vnoise(lx * 400, ly * 60, lz * 400));
        c = c.map((v, i) => mix(v, [0.09, 0.08, 0.07][i], hair));
      }
      break;
    }
    case SHIRT: {
      c = [0.6, 0.55, 0.43].map((v) => v * (0.82 + 0.22 * g3));
      const grime = sstep(0.3, 0.7, g2) * 0.85;
      c = c.map((v, i) => mix(v, [0.38, 0.33, 0.24][i], grime));
      c = c.map((v, i) => mix(v, [0.45, 0.4, 0.3][i], sstep(1.1, 0.95, y) * 0.6));
      break;
    }
    case PANTS: {
      c = [0.2, 0.24, 0.3].map((v) => v * (0.8 + 0.35 * g3));
      c = c.map((v, i) => mix(v, [0.3, 0.25, 0.17][i], sstep(0.55, 0.1, y) * sstep(0.3, 0.6, g2) + 0.25 * sstep(0.6, 0.8, g)));
      break;
    }
    case SHOE: c = [0.13, 0.1, 0.075].map((v) => v * (0.8 + 0.4 * g3)); c = c.map((v, i) => mix(v, [0.3, 0.25, 0.17][i], sstep(0.45, 0.75, g2))); break;
    case BONE: c = [0.84, 0.78, 0.64].map((v) => v * (0.8 + 0.25 * g3)); break;
    case FLESH: c = [mix(0.24, 0.55, g3), mix(0.025, 0.11, g3), mix(0.03, 0.09, g3)]; c = c.map((v, i) => mix(v, [0.62, 0.5, 0.25][i], sstep(0.72, 0.85, g2) * 0.6)); break;
    case TEETH: c = [0.72, 0.64, 0.45].map((v) => v * (0.75 + 0.3 * g3)); c = c.map((v, i) => mix(v, [0.3, 0.2, 0.12][i], sstep(-0.045, -0.051, ly) * 0.0 + sstep(0.6, 0.8, g2) * 0.5)); break;
    case EYE: {
      // milky, clouded eyes with a faint grey iris
      const ex = lx > 0 ? lx - 0.032 : lx + 0.032;
      const ir = len3(ex, ly - 0.003, 0);
      c = [0.6, 0.6, 0.5].map((v) => v * (0.9 + 0.12 * g3));
      c = c.map((v, i) => mix(v, [0.55, 0.6, 0.6][i], sstep(0.0065, 0.004, ir) * 0.7));
      c = c.map((v, i) => mix(v, [0.62, 0.28, 0.25][i], sstep(0.4, 0.7, fbm(lx * 300, ly * 300, lz * 300, 2)) * sstep(0.006, 0.012, ir) * 0.6));
      break;
    }
    default: c = [0.1, 0.035, 0.035]; break;
  }
  if (m === SKIN || m === SHIRT || m === PANTS || m === TEETH) {
    const b = bloodAt(x, y, z, lx, ly, lz);
    const fresh = fbm(x * 40, y * 40, z * 40, 2);
    c = c.map((v, i) => mix(v, mix([0.2, 0.03, 0.025][i], [0.42, 0.05, 0.04][i], fresh), b * (m === SHIRT ? 0.92 : 0.8)));
  }
  return c;
}

const positions = new Float32Array(nV * 3), normals = new Float32Array(nV * 3), colors = new Uint8Array(nV * 4), mats = new Uint8Array(nV);
const toLin = (v) => Math.pow(clamp(v, 0, 1), 2.2);
for (let v = 0; v < nV; v++) {
  let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
  for (let it = 0; it < 2; it++) { const d = sdf(x, y, z); const n = grad(x, y, z, STEP * 0.5); x -= n[0] * d; y -= n[1] * d; z -= n[2] * d; }
  const n = grad(x, y, z, 0.0012);
  const [, m] = sdfMat(x - n[0] * 0.0008, y - n[1] * 0.0008, z - n[2] * 0.0008);
  // baked ambient occlusion from the distance field
  let occ = 0, w = 1;
  for (let i = 1; i <= 6; i++) { const h = 0.004 + 0.014 * i; occ += (h - sdf(x + n[0] * h, y + n[1] * h, z + n[2] * h)) * w; w *= 0.62; }
  const ao = clamp(1 - 2.2 * occ, 0.15, 1);
  const cav = clamp(0.75 + 0.25 * ao, 0, 1);
  const c = paint(x, y, z, m);
  positions.set([x, y, z], v * 3); normals.set(n, v * 3);
  colors[v * 4] = Math.round(toLin(c[0] * ao * cav) * 255); colors[v * 4 + 1] = Math.round(toLin(c[1] * ao * cav) * 255);
  colors[v * 4 + 2] = Math.round(toLin(c[2] * ao * cav) * 255); colors[v * 4 + 3] = 255;
  mats[v] = m;
}
console.log(`painted, ${((Date.now() - t0) / 1000).toFixed(1)}s`);

// ---------------------------------------------------------------- game version: split into body parts
if (PARTS) {
  const lerp3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  const NECK_MID = lerp3(NECK_A, NECK_B, 0.45);
  const CROWN = headToWorld(0, 0.07, 0.0);
  const TIP_L = [W_L[0] + 0.01, W_L[1] - 0.05, W_L[2] + 0.19], TIP_R = [W_R[0] + 0.01, W_R[1] - 0.19, W_R[2] + 0.02];
  const TOE_L = [0.13, 0.045, 0.15], TOE_R = [-0.125, 0.03, -0.04];
  // name, parent, pivot, classification segment + radius, hit capsule (world, rest pose)
  const P = [
    { name: 'pelvis', parent: null, pivot: [0, 0.97, 0], seg: [[0, 0.9, 0], [0, 1.5, 0.08]], r: 0.15, hit: [[-0.06, 0.95, 0], [0.06, 0.95, 0], 0.13] },
    { name: 'torso', parent: 'pelvis', pivot: [0, 1.03, 0], seg: null, r: 0, hit: [[0, 1.12, 0.01], [0, 1.4, 0.04], 0.17] },
    { name: 'head', parent: 'torso', pivot: NECK_MID, seg: [NECK_MID, CROWN], r: 0.085, hit: [NECK_MID, CROWN, 0.1] },
    { name: 'upperArmL', parent: 'torso', pivot: S_L, seg: [lerp3(S_L, E_L, 0.15), E_L], r: 0.045, hit: [S_L, E_L, 0.055] },
    { name: 'foreArmL', parent: 'upperArmL', pivot: E_L, seg: [E_L, TIP_L], r: 0.04, hit: [E_L, TIP_L, 0.05] },
    { name: 'upperArmR', parent: 'torso', pivot: S_R, seg: [lerp3(S_R, E_R, 0.15), E_R], r: 0.045, hit: [S_R, E_R, 0.055] },
    { name: 'foreArmR', parent: 'upperArmR', pivot: E_R, seg: [E_R, TIP_R], r: 0.04, hit: [E_R, TIP_R, 0.05] },
    { name: 'thighL', parent: 'pelvis', pivot: H_L, seg: [lerp3(H_L, K_L, 0.22), K_L], r: 0.07, hit: [H_L, K_L, 0.085] },
    { name: 'shinL', parent: 'thighL', pivot: K_L, seg: [K_L, TOE_L], r: 0.05, hit: [K_L, TOE_L, 0.07] },
    { name: 'thighR', parent: 'pelvis', pivot: H_R, seg: [lerp3(H_R, K_R, 0.22), K_R], r: 0.07, hit: [H_R, K_R, 0.085] },
    { name: 'shinR', parent: 'thighR', pivot: K_R, seg: [K_R, TOE_R], r: 0.05, hit: [K_R, TOE_R, 0.07] },
  ];
  const segDist = (x, y, z, a, b) => cap(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], 0, 0);
  const partOf = new Uint8Array(nV);
  for (let v = 0; v < nV; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    let best = 0, bs = Infinity;
    P.forEach((p, i) => { if (!p.seg) return; const sc = segDist(x, y, z, p.seg[0], p.seg[1]) / p.r; if (sc < bs) { bs = sc; best = i; } });
    if (best === 0 && y > 1.03) best = 1; // spine: pelvis below the waist, torso above
    partOf[v] = best;
  }
  const nodes = [], meshes = [], acc = [], views = [], bufs = []; let off = 0;
  const view = (arr, target) => {
    const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (b.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: off, byteLength: b.length, target }); bufs.push(b, Buffer.alloc(pad)); off += b.length + pad; return views.length - 1;
  };
  const world = Object.fromEntries(P.map((p) => [p.name, p.pivot]));
  P.forEach((p, pi) => {
    const remap = new Map(), pos = [], nor = [], col = [], idx = [];
    for (let t = 0; t < tris.length; t += 3) {
      if (partOf[tris[t]] !== pi) continue;
      for (let k = 0; k < 3; k++) {
        const v = tris[t + k];
        let n = remap.get(v);
        if (n === undefined) {
          n = pos.length / 3; remap.set(v, n);
          pos.push(positions[v * 3] - p.pivot[0], positions[v * 3 + 1] - p.pivot[1], positions[v * 3 + 2] - p.pivot[2]);
          nor.push(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
          col.push(colors[v * 4], colors[v * 4 + 1], colors[v * 4 + 2], 255);
        }
        idx.push(n);
      }
    }
    const pa = new Float32Array(pos), mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pa.length; i++) { mn[i % 3] = Math.min(mn[i % 3], pa[i]); mx[i % 3] = Math.max(mx[i % 3], pa[i]); }
    acc.push({ bufferView: view(pa, 34962), componentType: 5126, count: pa.length / 3, type: 'VEC3', min: mn, max: mx });
    acc.push({ bufferView: view(new Float32Array(nor), 34962), componentType: 5126, count: pa.length / 3, type: 'VEC3' });
    acc.push({ bufferView: view(new Uint8Array(col), 34962), componentType: 5121, normalized: true, count: pa.length / 3, type: 'VEC4' });
    acc.push({ bufferView: view(new Uint32Array(idx), 34963), componentType: 5125, count: idx.length, type: 'SCALAR' });
    const a0 = acc.length - 4;
    meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: a0, NORMAL: a0 + 1, COLOR_0: a0 + 2 }, indices: a0 + 3, material: 0 }] });
    const parentPivot = p.parent ? world[p.parent] : [0, 0, 0];
    const rel = (q) => [q[0] - p.pivot[0], q[1] - p.pivot[1], q[2] - p.pivot[2]];
    nodes.push({ name: p.name, mesh: pi, translation: [p.pivot[0] - parentPivot[0], p.pivot[1] - parentPivot[1], p.pivot[2] - parentPivot[2]],
      extras: { part: p.name, hitA: rel(p.hit[0]), hitB: rel(p.hit[1]), hitR: p.hit[2], tris: idx.length / 3 } });
    console.log(`  ${p.name.padEnd(10)} ${idx.length / 3} tris`);
  });
  P.forEach((p, i) => { const kids = P.map((q, j) => (q.parent === p.name ? j : -1)).filter((j) => j >= 0); if (kids.length) nodes[i].children = kids; });
  const gl = {
    asset: { version: '2.0', generator: 'build-zombie.mjs --parts' }, scene: 0, scenes: [{ nodes: [0] }], nodes, meshes,
    materials: [{ name: 'zombie', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.7 } }],
    buffers: [{ byteLength: off }], bufferViews: views, accessors: acc,
  };
  let js = Buffer.from(JSON.stringify(gl)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const bn = Buffer.concat(bufs), hd = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  hd.writeUInt32LE(0x46546c67, 0); hd.writeUInt32LE(2, 4); hd.writeUInt32LE(12 + 8 + js.length + 8 + bn.length, 8);
  jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); bh.writeUInt32LE(bn.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  writeFileSync(OUT, Buffer.concat([hd, jh, js, bh, bn]));
  console.log(`wrote ${OUT} (${(off / 1e6).toFixed(2)} MB)`);
  process.exit(0);
}

// ---------------------------------------------------------------- split by surface finish, write GLB
const BUCKET = (m) => (m === EYE || m === FLESH || m === TEETH || m === DARK || m === BONE ? 0 : m === SKIN ? 1 : 2);
const groups = [[], [], []];
for (let t = 0; t < tris.length; t += 3) {
  const a = tris[t], b = tris[t + 1], c = tris[t + 2];
  const bs = [BUCKET(mats[a]), BUCKET(mats[b]), BUCKET(mats[c])];
  const pick = bs[0] === bs[1] || bs[0] === bs[2] ? bs[0] : bs[1];
  groups[pick].push(a, b, c);
}
const materialsDef = [
  { name: 'wet', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.28 } },
  { name: 'skin', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.74 } },
  { name: 'cloth', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.95 } },
];
const chunks = []; let offset = 0; const bufferViews = []; const accessors = [];
function pushView(arr, target) {
  const bytes = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  const pad = (4 - (bytes.length % 4)) % 4;
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
  chunks.push(bytes, Buffer.alloc(pad)); offset += bytes.length + pad; return bufferViews.length - 1;
}
const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < nV; i++) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], positions[i * 3 + a]); mx[a] = Math.max(mx[a], positions[i * 3 + a]); }
accessors.push({ bufferView: pushView(positions, 34962), componentType: 5126, count: nV, type: 'VEC3', min: mn, max: mx });
accessors.push({ bufferView: pushView(normals, 34962), componentType: 5126, count: nV, type: 'VEC3' });
accessors.push({ bufferView: pushView(colors, 34962), componentType: 5121, normalized: true, count: nV, type: 'VEC4' });
const primitives = [];
groups.forEach((g, gi) => {
  if (!g.length) return;
  accessors.push({ bufferView: pushView(new Uint32Array(g), 34963), componentType: 5125, count: g.length, type: 'SCALAR' });
  primitives.push({ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: accessors.length - 1, material: gi });
});
const gltf = {
  asset: { version: '2.0', generator: 'build-zombie.mjs (procedural SDF sculpt)' },
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'Zombie' }],
  meshes: [{ name: 'Zombie', primitives }], materials: materialsDef,
  buffers: [{ byteLength: offset }], bufferViews, accessors,
};
let json = Buffer.from(JSON.stringify(gltf)); json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const bin = Buffer.concat(chunks);
const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
writeFileSync(OUT, Buffer.concat([header, jh, json, bh, bin]));
console.log(`wrote ${OUT} (${(offset / 1e6).toFixed(1)} MB), ${((Date.now() - t0) / 1000).toFixed(1)}s total`);
