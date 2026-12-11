// =====================================================================================================
// avatars.js — Suzhou-Exact Architectural 1:1 Scale Figure + Curved Sight-Cone & Dynamic Trail
// Default: Exact Suzhou Homecoming sleek Klein-blue capsule figure (delicate gallery proportions)
// Extras : Naiwa (1.38 m), Thanos (1.95 m), Custom 1:1 Standee + GLB Loader
// =====================================================================================================
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { merge } from '../geo.js';
import { flowLines } from './graphics.js';
import { injectNight } from './nightlight.js';

export const AVATAR_THEMES = [
  { id: 'klein-capsule',  name: '克莱因蓝 · 苏州原版 (1.68m)', short: '克莱因蓝' },
  { id: 'naiwa',          name: '奶蛙 · 呆萌彩蛋 (1.38m)',     short: '奶蛙' },
  { id: 'thanos',         name: '灭霸 · 紫薯金手套 (1.96m)',   short: '灭霸' },
  { id: 'custom-standee', name: '自定义 1:1 沙盘立牌 (1.68m)', short: '自定义立牌' },
];

// Quadratic corner fillet (adapted from baiyue-gongguan/js/w/showcase_route.js)
// Ensures both the walking figure and the floor circulation ribbon glide around silky architectural curves.
export function smoothPoly(P, r = 0.55, n = 8) {
  if (!P || P.length < 3) return (P || []).map(p => [...p]);
  const out = [[...P[0]]];
  for (let i = 1; i < P.length - 1; i++) {
    const [ax, az] = P[i - 1], [bx, bz] = P[i], [cx, cz] = P[i + 1];
    const l1 = Math.hypot(bx - ax, bz - az), l2 = Math.hypot(cx - bx, cz - bz);
    if (l1 < 1e-4 || l2 < 1e-4) continue;
    const rr = Math.min(r, l1 * 0.42, l2 * 0.42);
    const p0 = [bx - (bx - ax) / l1 * rr, bz - (bz - az) / l1 * rr];
    const p2 = [bx + (cx - bx) / l2 * rr, bz + (cz - bz) / l2 * rr];
    for (let k = 0; k <= n; k++) {
      const t = k / n, u = 1 - t;
      out.push([
        u * u * p0[0] + 2 * u * t * bx + t * t * p2[0],
        u * u * p0[1] + 2 * u * t * bz + t * t * p2[1],
      ]);
    }
  }
  out.push([...P[P.length - 1]]);
  return out;
}

// Obstacle-verified 1F curved circulation paths (public homecoming spine + master suite corridor)
export const DEFAULT_TOUR_ROUTE = [
  {
    pts: smoothPoly([
      [5.78, 6.45], [5.78, 2.55], [3.60, 2.35],
      [3.60, 0.45], [3.60, -1.78], [3.45, -3.35],
      [3.35, -5.15], [3.35, -6.70], [7.05, -6.70], [7.05, -5.25],
    ], 0.58, 8),
  },
  {
    pts: smoothPoly([
      [3.60, 2.35], [-5.80, 2.38], [-7.05, 2.38], [-8.55, 1.85], [-9.25, -0.55],
    ], 0.52, 8),
  },
];

function stripGeo(g) {
  const q = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(q.attributes)) if (!['position', 'normal'].includes(k)) q.deleteAttribute(k);
  return q;
}

function addMesh(parent, geos, mat, { cast = true, recv = true, name = 'avatar-part' } = {}) {
  const arr = (Array.isArray(geos) ? geos : [geos]).filter(Boolean).map(stripGeo);
  if (!arr.length) return null;
  const g = arr.length === 1 ? arr[0] : merge(arr);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = cast; m.receiveShadow = recv; m.name = name;
  parent.add(m);
  return m;
}

function makeMat(nightU, color, roughness = 0.52, metalness = 0.04, extra = {}, hookNight = true) {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  if (hookNight && nightU) injectNight(m, nightU);
  return m;
}

// Ultra-delicate Suzhou hairline scale ring + whisper-soft GLSL FOV Sight Wedge (max alpha 0.14)
function buildFootCue(color = '#002FA7', ringRadius = 0.22, withCone = true) {
  const g = new THREE.Group(); g.name = 'avatar-ring';
  const mLine = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.36, depthWrite: false, side: THREE.DoubleSide });
  const r1 = new THREE.Mesh(new THREE.RingGeometry(ringRadius - 0.008, ringRadius, 48).rotateX(-Math.PI / 2), mLine);
  r1.position.y = 0.014;
  g.add(r1);

  if (withCone) {
    // Pure GLSL feathered radial sight-wedge (guaranteed whisper-soft <= 0.14 alpha, zero hard edges!)
    const R = 1.65;
    const coneGeo = new THREE.PlaneGeometry(R * 2, R * 2).rotateX(-Math.PI / 2);
    const coneMat = new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(color) }, uAlpha: { value: 1.0 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `varying vec2 vXZ; void main() { vXZ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uCol; uniform float uAlpha; varying vec2 vXZ;
      void main() {
        float r = length(vXZ) / ${R.toFixed(2)};
        if (r < 0.14 || r > 1.0) discard;
        // Forward direction is +Z local heading
        float ang = abs(atan(vXZ.x, vXZ.y));
        float halfCone = 0.48; // ~55 deg total sight cone
        float edge = 1.0 - smoothstep(halfCone * 0.55, halfCone, ang);
        float rad = pow(1.0 - smoothstep(0.14, 1.0, r), 1.85);
        float rim = exp(-abs(r - 0.96) * 28.0) * 0.22 * edge;
        float a = (edge * rad * 0.14 + rim * 0.18) * uAlpha;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uCol, a);
      }`,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = 0.011;
    cone.name = 'flows';
    cone.renderOrder = 3;
    cone.userData.isCone = true;
    g.add(cone);
  }
  return g;
}

// -----------------------------------------------------------------------------------------------------
// 1. EXACT Suzhou Homecoming Klein-Blue Figure (sleek CapsuleGeometry + SphereGeometry, NO bulky plinth)
//    Directly replicates suzhou-homecoming/js/w/graphics.js `figures()` with delicate flat-scale polish
// -----------------------------------------------------------------------------------------------------
function buildKleinCapsule(nightU, h = 1.66) {
  const g = new THREE.Group();
  const M = makeMat(nightU, '#002FA7', 0.44, 0.03, { emissive: '#001552', emissiveIntensity: 0.08 });
  const r = 0.138;
  const headR = 0.105;
  const neckGap = 0.042; // tight 4.2 cm architectural neck gap (was 27.6 cm!)
  const footPad = 0.02;
  const bodyTop = h - headR * 2 - neckGap;
  const bodyLen = Math.max(0.2, bodyTop - footPad - r * 2);
  const body = new THREE.CapsuleGeometry(r, bodyLen, 8, 20);
  body.scale(1.0, 1.0, 0.72);
  body.translate(0, footPad + r + bodyLen * 0.5, 0);

  const head = new THREE.SphereGeometry(headR, 20, 16);
  head.translate(0, h - headR, 0);

  addMesh(g, [body, head], M, { name: 'avatar-body' });
  g.add(buildFootCue('#002FA7', 0.22, true));
  return g;
}

// -----------------------------------------------------------------------------------------------------
// 2. Naiwa (奶蛙 / Naifrog · 精致紧凑版 1.38m)
// -----------------------------------------------------------------------------------------------------
function buildNaiwa(nightU, h = 1.38) {
  const g = new THREE.Group();
  const s = h / 1.62;
  const Myellow = makeMat(nightU, '#ffd038', 0.50, 0.02);
  const Mbelly  = makeMat(nightU, '#f5e4be', 0.56, 0.02);
  const MeyeG   = makeMat(nightU, '#93c88e', 0.34, 0.02);
  const Mpupil  = makeMat(nightU, '#0d1012', 0.12, 0.06);
  const Mmouth  = makeMat(nightU, '#6d573a', 0.55, 0.02);
  const Mbrown  = makeMat(nightU, '#7b6641', 0.58, 0.03);
  const Mshine  = makeMat(nightU, '#ffffff', 0.10, 0.0, { emissive: '#ffffff', emissiveIntensity: 0.45 }, false);

  const mainProf = [
    [0.001, 0.34], [0.23, 0.35], [0.355, 0.44], [0.405, 0.58],
    [0.395, 0.74], [0.345, 0.90], [0.275, 1.05], [0.215, 1.19],
    [0.185, 1.32], [0.172, 1.44], [0.145, 1.535], [0.095, 1.595],
    [0.042, 1.616], [0.001, 1.62],
  ].map(([r, y]) => new THREE.Vector2(r * s, y * s));
  const body = new THREE.LatheGeometry(mainProf, 36);
  body.scale(1.0, 1.0, 1.04);

  const belly = new THREE.SphereGeometry(0.31 * s, 26, 20)
    .scale(0.88, 1.00, 0.52).rotateX(-0.24).translate(0, 0.72 * s, 0.275 * s);
  const armL  = new THREE.CapsuleGeometry(0.072 * s, 0.34 * s, 8, 14).rotateZ(-0.24).translate(-0.345 * s, 0.77 * s, 0.04 * s);
  const armR  = new THREE.CapsuleGeometry(0.072 * s, 0.34 * s, 8, 14).rotateZ( 0.24).translate( 0.345 * s, 0.77 * s, 0.04 * s);
  const handL = new THREE.SphereGeometry(0.078 * s, 14, 12).scale(0.90, 1.10, 0.85).translate(-0.398 * s, 0.545 * s, 0.055 * s);
  const handR = new THREE.SphereGeometry(0.078 * s, 14, 12).scale(0.90, 1.10, 0.85).translate( 0.398 * s, 0.545 * s, 0.055 * s);
  const fingers = [];
  for (const side of [-1, 1]) for (const dz of [-0.032, 0.002, 0.036]) {
    fingers.push(new THREE.CapsuleGeometry(0.018 * s, 0.052 * s, 5, 8).rotateZ(side * 0.15).translate(side * 0.396 * s, 0.472 * s, (0.055 + dz) * s));
  }
  const legL  = new THREE.CylinderGeometry(0.118 * s, 0.064 * s, 0.34 * s, 16).rotateZ(0.06).translate(-0.175 * s, 0.23 * s, 0.01 * s);
  const legR  = new THREE.CylinderGeometry(0.118 * s, 0.064 * s, 0.34 * s, 16).rotateZ(-0.06).translate( 0.175 * s, 0.23 * s, 0.01 * s);
  const footL = new THREE.SphereGeometry(0.115 * s, 16, 12).scale(1.05, 0.42, 1.38).rotateY(-0.22).translate(-0.195 * s, 0.042 * s, 0.085 * s);
  const footR = new THREE.SphereGeometry(0.115 * s, 16, 12).scale(1.05, 0.42, 1.38).rotateY( 0.22).translate( 0.195 * s, 0.042 * s, 0.085 * s);
  const toes = [];
  for (const side of [-1, 1]) for (const [dx, yaw] of [[-0.055, -0.35], [0, 0], [0.055, 0.35]]) {
    toes.push(new THREE.CapsuleGeometry(0.025 * s, 0.075 * s, 5, 10).rotateX(Math.PI / 2).rotateY(side * 0.18 + yaw).translate((side * 0.20 + dx) * s, 0.032 * s, 0.215 * s));
  }
  const tail  = new THREE.ConeGeometry(0.075 * s, 0.24 * s, 14).rotateX(-Math.PI * 0.36).translate(0, 0.35 * s, -0.39 * s);
  const eyeGL = new THREE.SphereGeometry(0.068 * s, 18, 14).scale(0.98, 1.05, 0.78).rotateY(-0.38).translate(-0.114 * s, 1.48 * s, 0.122 * s);
  const eyeGR = new THREE.SphereGeometry(0.068 * s, 18, 14).scale(0.98, 1.05, 0.78).rotateY( 0.38).translate( 0.114 * s, 1.48 * s, 0.122 * s);
  const pupL  = new THREE.SphereGeometry(0.040 * s, 14, 12).scale(0.94, 1.04, 0.68).rotateY(-0.38).translate(-0.128 * s, 1.485 * s, 0.156 * s);
  const pupR  = new THREE.SphereGeometry(0.040 * s, 14, 12).scale(0.94, 1.04, 0.68).rotateY( 0.38).translate( 0.128 * s, 1.485 * s, 0.156 * s);
  const shL   = new THREE.SphereGeometry(0.013 * s, 8, 8).translate(-0.118 * s, 1.504 * s, 0.180 * s);
  const shR   = new THREE.SphereGeometry(0.013 * s, 8, 8).translate( 0.138 * s, 1.504 * s, 0.180 * s);
  const slit  = new THREE.CapsuleGeometry(0.010 * s, 0.105 * s, 4, 8).rotateZ(Math.PI / 2).translate(0, 1.385 * s, 0.190 * s);

  addMesh(g, [body, armL, armR, legL, legR, tail], Myellow, { name: 'avatar-body' });
  addMesh(g, belly, Mbelly, { name: 'avatar-belly' });
  addMesh(g, [handL, handR, ...fingers, footL, footR, ...toes], Mbrown, { name: 'avatar-paws' });
  addMesh(g, [eyeGL, eyeGR], MeyeG, { name: 'avatar-eyegreen', cast: false });
  addMesh(g, [pupL, pupR], Mpupil, { name: 'avatar-pupil', cast: false });
  addMesh(g, [shL, shR], Mshine, { name: 'avatar-shine', cast: false });
  addMesh(g, slit, Mmouth, { name: 'avatar-mouth', cast: false });
  g.add(buildFootCue('#d4a317', 0.30, false));
  return g;
}

// -----------------------------------------------------------------------------------------------------
// 3. Thanos (灭霸 · 1.96 m Purple Titan w/ Glowing Infinity Gauntlet — EP08 灭建国 tease)
// -----------------------------------------------------------------------------------------------------
function buildThanos(nightU, h = 1.96) {
  const g = new THREE.Group();
  const s = h / 2.10;
  const Mskin  = makeMat(nightU, '#7e5ea6', 0.56, 0.04);
  const Mchin  = makeMat(nightU, '#65468c', 0.62, 0.04);
  const Marmor = makeMat(nightU, '#272c40', 0.42, 0.38);
  const Mgold  = makeMat(nightU, '#d6a63e', 0.28, 0.74);
  const Meye   = makeMat(nightU, '#1c1824', 0.25, 0.05);

  const bootL = new THREE.CylinderGeometry(0.108 * s, 0.118 * s, 0.46 * s, 16).translate(-0.155 * s, 0.23 * s, 0.01 * s);
  const bootR = new THREE.CylinderGeometry(0.108 * s, 0.118 * s, 0.46 * s, 16).translate( 0.155 * s, 0.23 * s, -0.01 * s);
  const footL = new THREE.BoxGeometry(0.18 * s, 0.10 * s, 0.30 * s).translate(-0.155 * s, 0.05 * s, 0.05 * s);
  const footR = new THREE.BoxGeometry(0.18 * s, 0.10 * s, 0.30 * s).translate( 0.155 * s, 0.05 * s, 0.03 * s);
  const thigL = new THREE.CylinderGeometry(0.128 * s, 0.106 * s, 0.48 * s, 16).translate(-0.155 * s, 0.70 * s, 0);
  const thigR = new THREE.CylinderGeometry(0.128 * s, 0.106 * s, 0.48 * s, 16).translate( 0.155 * s, 0.70 * s, 0);
  const kneeL = new THREE.BoxGeometry(0.12 * s, 0.13 * s, 0.09 * s).translate(-0.155 * s, 0.47 * s, 0.095 * s);
  const kneeR = new THREE.BoxGeometry(0.12 * s, 0.13 * s, 0.09 * s).translate( 0.155 * s, 0.47 * s, 0.085 * s);
  const pelvis = new THREE.CylinderGeometry(0.24 * s, 0.22 * s, 0.20 * s, 20).scale(1.18, 1.0, 0.72).translate(0, 0.98 * s, 0);
  const chestProf = [[0.21, 1.04], [0.25, 1.24], [0.33, 1.54], [0.31, 1.68], [0.16, 1.74], [0.001, 1.74]].map(([r, y]) => new THREE.Vector2(r * s, y * s));
  const chest = new THREE.LatheGeometry(chestProf, 24); chest.scale(1.12, 1.0, 0.68);
  const belt = new THREE.CylinderGeometry(0.255 * s, 0.255 * s, 0.095 * s, 20).scale(1.16, 1.0, 0.74).translate(0, 1.07 * s, 0);
  const chestPl = new THREE.BoxGeometry(0.42 * s, 0.28 * s, 0.36 * s).translate(0, 1.48 * s, 0.045 * s);
  const collar  = new THREE.TorusGeometry(0.175 * s, 0.042 * s, 10, 22).rotateX(Math.PI / 2).scale(1.08, 1.0, 0.92).translate(0, 1.71 * s, 0);
  const pauldL  = new THREE.SphereGeometry(0.165 * s, 16, 12).scale(1.25, 0.82, 1.10).rotateZ(0.25).translate(-0.37 * s, 1.62 * s, 0);
  const pauldR  = new THREE.SphereGeometry(0.165 * s, 16, 12).scale(1.25, 0.82, 1.10).rotateZ(-0.25).translate( 0.37 * s, 1.62 * s, 0);
  const uArmR = new THREE.CapsuleGeometry(0.096 * s, 0.28 * s, 6, 14).rotateZ(-0.16).translate(0.41 * s, 1.40 * s, 0);
  const fArmR = new THREE.CapsuleGeometry(0.088 * s, 0.28 * s, 6, 14).rotateZ(-0.08).rotateX(-0.18).translate(0.44 * s, 1.08 * s, 0.06 * s);
  const fistR = new THREE.SphereGeometry(0.095 * s, 14, 12).translate(0.45 * s, 0.90 * s, 0.09 * s);
  const uArmL = new THREE.CapsuleGeometry(0.098 * s, 0.26 * s, 6, 14).rotateZ(0.24).rotateX(-0.25).translate(-0.40 * s, 1.41 * s, 0.05 * s);
  const gauntFore = new THREE.CylinderGeometry(0.108 * s, 0.096 * s, 0.32 * s, 16).rotateX(Math.PI * 0.34).rotateZ(0.12).translate(-0.42 * s, 1.24 * s, 0.24 * s);
  const gauntFist = new THREE.BoxGeometry(0.175 * s, 0.165 * s, 0.185 * s).rotateX(-0.15).translate(-0.42 * s, 1.28 * s, 0.42 * s);
  const neck  = new THREE.CylinderGeometry(0.105 * s, 0.128 * s, 0.12 * s, 16).translate(0, 1.76 * s, 0);
  const skull = new THREE.SphereGeometry(0.152 * s, 22, 16).scale(0.96, 1.12, 1.02).translate(0, 1.94 * s, 0.01 * s);
  const jaw   = new THREE.BoxGeometry(0.22 * s, 0.15 * s, 0.22 * s).translate(0, 1.84 * s, 0.04 * s);
  const brow  = new THREE.BoxGeometry(0.24 * s, 0.048 * s, 0.09 * s).translate(0, 1.97 * s, 0.13 * s);
  const chinRidges = [-0.052, -0.018, 0.018, 0.052].map(cx => new THREE.BoxGeometry(0.014 * s, 0.095 * s, 0.03 * s).translate(cx * s, 1.815 * s, 0.152 * s));
  const eyeL = new THREE.SphereGeometry(0.019 * s, 8, 8).translate(-0.055 * s, 1.935 * s, 0.148 * s);
  const eyeR = new THREE.SphereGeometry(0.019 * s, 8, 8).translate( 0.055 * s, 1.935 * s, 0.148 * s);

  addMesh(g, [thigL, thigR, pelvis, chest], Marmor, { name: 'avatar-armor' });
  addMesh(g, [bootL, bootR, footL, footR, kneeL, kneeR, belt, chestPl, collar, pauldL, pauldR, gauntFore, gauntFist], Mgold, { name: 'avatar-gold' });
  addMesh(g, [uArmR, fArmR, fistR, uArmL, neck, skull, jaw, brow], Mskin, { name: 'avatar-skin' });
  addMesh(g, chinRidges, Mchin, { name: 'avatar-chin', cast: false });
  addMesh(g, [eyeL, eyeR], Meye, { name: 'avatar-eyes', cast: false });

  const stones = [
    ['#a855f7', -0.475, 1.37, 0.455], ['#3b82f6', -0.435, 1.375, 0.465], ['#ef4444', -0.395, 1.375, 0.465],
    ['#f97316', -0.355, 1.37, 0.455], ['#22c55e', -0.335, 1.30, 0.405], ['#facc15', -0.415, 1.375, 0.395],
  ];
  for (const [hex, sx, sy, sz] of stones) {
    const sm = new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 1.55, roughness: 0.15, metalness: 0.1 });
    addMesh(g, new THREE.OctahedronGeometry(hex === '#facc15' ? 0.026 * s : 0.019 * s, 1).translate(sx * s, sy * s, sz * s), sm, { name: 'avatar-stone', cast: false, recv: false });
  }
  g.add(buildFootCue('#7c3aed', 0.34, false));
  return g;
}

// -----------------------------------------------------------------------------------------------------
// 4. Custom 1:1 Architectural Standee (defaults to crisp 2D silhouette, accepts ANY PNG/JPG)
// -----------------------------------------------------------------------------------------------------
function makeDefaultStandeeTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 1024;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, 512, 1024);
  c.fillStyle = '#fcfbf8'; c.strokeStyle = '#002FA7'; c.lineWidth = 6;
  c.beginPath(); c.roundRect(72, 24, 368, 976, 18); c.fill(); c.stroke();
  c.fillStyle = '#1b202b';
  c.beginPath(); c.arc(256, 148, 48, 0, Math.PI * 2); c.fill();
  c.beginPath();
  c.moveTo(180, 232); c.quadraticCurveTo(256, 206, 332, 232);
  c.lineTo(354, 480); c.lineTo(324, 486); c.lineTo(312, 315);
  c.lineTo(318, 610); c.lineTo(292, 920); c.lineTo(264, 920);
  c.lineTo(256, 640); c.lineTo(248, 920); c.lineTo(220, 920);
  c.lineTo(194, 610); c.lineTo(200, 315); c.lineTo(188, 486);
  c.lineTo(158, 480); c.closePath(); c.fill();
  c.save(); c.translate(324, 420); c.rotate(0.24); c.fillStyle = '#002FA7'; c.fillRect(-14, -120, 28, 240); c.restore();
  c.fillStyle = '#002FA7'; c.font = '600 26px system-ui, -apple-system, sans-serif'; c.textAlign = 'center';
  c.fillText('1:1 SCALE · 1.66M', 256, 972);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

function buildCustomStandee(nightU, customTex = null, h = 1.66) {
  const g = new THREE.Group();
  const tex = customTex || makeDefaultStandeeTexture();
  const aspect = tex.image && tex.image.height ? (tex.image.width / tex.image.height) : 0.5;
  const cardH = h;
  const cardW = Math.min(1.05, Math.max(0.50, cardH * aspect));
  const Mplinth = makeMat(nightU, '#002FA7', 0.42, 0.08);
  addMesh(g, [
    new THREE.CylinderGeometry(0.20, 0.22, 0.020, 28).translate(0, 0.010, 0),
    new THREE.BoxGeometry(cardW * 0.70, 0.032, 0.038).translate(0, 0.030, 0),
  ], Mplinth, { name: 'avatar-base' });
  const Mcard = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.15, roughness: 0.55, metalness: 0.02, side: THREE.DoubleSide });
  if (nightU) injectNight(Mcard, nightU);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(cardW, cardH), Mcard);
  plane.position.set(0, 0.032 + cardH / 2, 0);
  plane.castShadow = true; plane.receiveShadow = true; plane.name = 'avatar-standee';
  g.add(plane, buildFootCue('#002FA7', 0.28, false));
  return g;
}

export function buildAvatarFigure(themeId = 'klein-capsule', { nightUniforms = null, customTexture = null } = {}) {
  switch (themeId) {
    case 'naiwa':          return buildNaiwa(nightUniforms, 1.38);
    case 'thanos':         return buildThanos(nightUniforms, 1.96);
    case 'custom-standee': return buildCustomStandee(nightUniforms, customTexture, 1.66);
    case 'klein-capsule':
    default:               return buildKleinCapsule(nightUniforms, 1.66);
  }
}

// Build a smooth continuous floor ribbon carrying arc-length `u` so a GLSL breathing-flow shader can march along it!
function buildFlowRibbon(paths, y, width = 0.062) {
  const pos = [], uv = [];
  for (const P of paths) {
    const pts = P.pts || P;
    if (!pts || pts.length < 2) continue;
    let dist = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      if (L < 1e-4) continue;
      const nx = (-dz / L) * (width / 2), nz = (dx / L) * (width / 2);
      const d0 = dist, d1 = dist + L;
      const v0 = [a[0] + nx, y, a[1] + nz], v1 = [a[0] - nx, y, a[1] - nz];
      const v2 = [b[0] + nx, y, b[1] + nz], v3 = [b[0] - nx, y, b[1] - nz];
      pos.push(...v0, ...v2, ...v1, ...v1, ...v2, ...v3);
      uv.push(d0, 0, d1, 0, d0, 1, d0, 1, d1, 0, d1, 1);
      dist = d1;
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

function makeFlowShaderMat(colorHex, { dash = 0.34, gap = 0.24, speed = 0.45, baseAlpha = 0.30, pulseAmp = 0.22 } = {}) {
  const period = dash + gap;
  const duty = dash / period;
  return new THREE.ShaderMaterial({
    uniforms: {
      uCol: { value: new THREE.Color(colorHex) },
      uT: { value: 0 },
      uPeriod: { value: period },
      uDuty: { value: duty },
      uSpeed: { value: speed },
      uBaseA: { value: baseAlpha },
      uPulse: { value: pulseAmp },
    },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uCol; uniform float uT; uniform float uPeriod; uniform float uDuty;
    uniform float uSpeed; uniform float uBaseA; uniform float uPulse; varying vec2 vUv;
    void main() {
      // Marching architectural dash + smooth travelling breath wave along path arc-length vUv.x
      float ph = fract((vUv.x - uT * uSpeed) / uPeriod);
      float seg = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(uDuty - 0.08, uDuty, ph));
      float wave = 0.5 + 0.5 * sin(vUv.x * 1.1 - uT * 2.2);
      float across = 1.0 - smoothstep(0.32, 0.50, abs(vUv.y - 0.5));
      float a = seg * across * (uBaseA + uPulse * wave);
      if (a < 0.008) discard;
      gl_FragColor = vec4(uCol, a);
    }`,
  });
}

export function createAvatarController(scene, { y0 = 0.004, nightUniforms = null, onDirty = () => {} } = {}) {
  const root = new THREE.Group();
  root.name = 'avatar-stage';
  scene.add(root);

  let figGroup = null;
  let routeMesh = null;
  let trailMesh = null;
  let curTheme = null;
  let curPos = [3.45, -2.95];
  let curHeading = 0;
  let showRoute = false;
  let customTex = null;

  // Dual-layer breathing architectural circulation ribbons (per 白膜3D展示内容选题路线!)
  const routeMat = makeFlowShaderMat('#002FA7', { dash: 0.30, gap: 0.26, speed: 0.32, baseAlpha: 0.22, pulseAmp: 0.14 });
  const trailMat = makeFlowShaderMat('#002FA7', { dash: 0.42, gap: 0.14, speed: 0.72, baseAlpha: 0.62, pulseAmp: 0.26 });

  function rebuildRoute() {
    if (routeMesh) { root.remove(routeMesh); routeMesh.geometry?.dispose?.(); routeMesh = null; }
    if (!showRoute) return;
    const g = buildFlowRibbon(DEFAULT_TOUR_ROUTE, y0 + 0.013, 0.064);
    if (!g) return;
    routeMesh = new THREE.Mesh(g, routeMat);
    routeMesh.name = 'flows'; routeMesh.castShadow = false; routeMesh.receiveShadow = false; routeMesh.renderOrder = 3;
    root.add(routeMesh);
  }

  function setActiveTrail(pts) {
    if (trailMesh) { root.remove(trailMesh); trailMesh.geometry?.dispose?.(); trailMesh = null; }
    if (!pts || pts.length < 2) { onDirty(); return; }
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (total < 0.12) { onDirty(); return; }
    const g = buildFlowRibbon([{ pts }], y0 + 0.018, 0.082);
    if (!g) { onDirty(); return; }
    trailMesh = new THREE.Mesh(g, trailMat);
    trailMesh.name = 'flows'; trailMesh.castShadow = false; trailMesh.receiveShadow = false; trailMesh.renderOrder = 4;
    root.add(trailMesh);
    onDirty();
  }

  function step(dt) {
    if (!showRoute && !trailMesh) return false;
    routeMat.uniforms.uT.value += dt;
    trailMat.uniforms.uT.value += dt;
    return true;
  }

  function setTheme(themeId) {
    if (figGroup) { root.remove(figGroup); figGroup = null; }
    curTheme = themeId || null;
    if (!curTheme || curTheme === 'none' || curTheme === 'off') {
      onDirty();
      return;
    }
    figGroup = buildAvatarFigure(curTheme, { nightUniforms, customTexture: customTex });
    figGroup.position.set(curPos[0], y0, curPos[1]);
    figGroup.rotation.y = curHeading;
    root.add(figGroup);
    onDirty();
  }

  const gltfLoader = new GLTFLoader();
  function loadGLB(url, targetHeight = 1.66) {
    gltfLoader.load(url, gltf => {
      if (figGroup) { root.remove(figGroup); figGroup = null; }
      const wrap = new THREE.Group();
      const model = gltf.scene;
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3(); box.getSize(size);
      const ctr = new THREE.Vector3(); box.getCenter(ctr);
      const sc = size.y > 0.001 ? targetHeight / size.y : 1;
      model.scale.setScalar(sc);
      model.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);
      model.traverse(o => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) if (m && nightUniforms && m.isMeshStandardMaterial) injectNight(m, nightUniforms);
      });
      wrap.add(model, buildFootCue('#002FA7', 0.28, false));
      wrap.position.set(curPos[0], y0, curPos[1]);
      wrap.rotation.y = curHeading;
      figGroup = wrap;
      curTheme = 'custom-glb';
      root.add(figGroup);
      onDirty();
    });
  }

  function setStandeeImage(url) {
    const loader = new THREE.TextureLoader();
    loader.load(url, tex => {
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      customTex = tex;
      setTheme('custom-standee');
    });
  }

  function setPose(x, z, headingRad = curHeading) {
    curPos = [x, z];
    curHeading = headingRad;
    if (figGroup) {
      figGroup.position.set(x, y0, z);
      figGroup.rotation.y = headingRad;
    }
    onDirty();
  }

  function setBob(dy = 0) {
    if (!figGroup) return;
    for (const c of figGroup.children) if (c.name !== 'avatar-ring') c.position.y = dy;
  }

  // Smooth fade-out during dive-into-interior ("俯冲附身") handoff
  function setAlpha(a = 1) {
    if (!figGroup) return;
    const vis = a > 0.02;
    figGroup.visible = vis;
    figGroup.traverse(o => {
      if (!o.isMesh || !o.material) return;
      if (o.userData.isCone && o.material.uniforms?.uAlpha) {
        o.material.uniforms.uAlpha.value = a;
        return;
      }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.userData._baseOp === undefined) m.userData._baseOp = m.opacity ?? 1;
        m.transparent = a < 0.99 || m.userData._baseOp < 1;
        m.opacity = m.userData._baseOp * a;
      }
    });
  }

  function setRouteVisible(v) {
    showRoute = !!v;
    rebuildRoute();
    onDirty();
  }

  return {
    root,
    themes: AVATAR_THEMES,
    get theme() { return curTheme; },
    get pos() { return curPos; },
    get heading() { return curHeading; },
    get routeVisible() { return showRoute; },
    setTheme,
    setStandeeImage,
    loadGLB,
    setPose,
    setBob,
    setAlpha,
    setRouteVisible,
    setActiveTrail,
    step,
  };
}
