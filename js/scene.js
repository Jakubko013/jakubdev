// Scene: a physically simulated volleyball net (front view) that the camera
// tilts over into a top-down court, where the career "rally" is played out.
// Canvas 2D + a tiny perspective camera. No dependencies.

const DEG = Math.PI / 180;
const NET = { half: 5.0, top: 2.43, h: 1.0, cell: 0.1, antenna: 4.5, post: 5.4 };
const NX = 101;
const NY = 11;
const COURT = { hw: 4.5, hl: 9, atk: 3 };
const BALL_R = 0.105 * 1.35;
const G = -9.81;

// Career rally: far half = the court he played on, near half = the web.
const STOPS = [
  { x: 0.4, z: 6.4, h: 0.85 },
  { x: -0.6, z: 0.9, h: 2.6 },
  { x: -3.4, z: 1.2, h: 3.35 },
  { x: 3.0, z: -6.6, h: BALL_R },
];
const APEX = [4.6, 4.1, null];
const SEG_N = 48;
// scroll phases (fractions of the pinned scroll)
const P_TILT0 = 0.045, P_TILT1 = 0.30, P_R0 = 0.32, P_R1 = 0.965;
// rally progress → path parameter s (0..3) with dwell at every touch
const RK = [[0, 0], [0.1, 0], [0.34, 1], [0.42, 1], [0.62, 2], [0.7, 2], [0.8, 3], [1, 3]];
// every word the canvas paints, per language
const TXT = {
  cs: {
    court: 'HŘIŠTĚ', web: 'WEB', tape: ['JAKUBDEV.NET', 'WEBY NA MÍRU'],
    stops: ['01  MČR juniorů', '02  Extraliga · Brno', '03  Wien · Superliga 2', '04  jakubdev.net'],
    calls: { net: 'Síť', point: 'Bod', under: 'Pod sítí' },
    code: ['<section id="kariera">', '  <h2>Kariéra v jedné výměně</h2>', '  <ol class="vymena">', '    <li>Příjem: MČR juniorů</li>',
      '    <li>Nahrávka: Extraliga</li>', '    <li>Útok: Wien, Superliga 2</li>', '  </ol>', '</section>',
      '<a href="kontakt.html">', '  Poptat web', '</a>'],
  },
  en: {
    court: 'COURT', web: 'WEB', tape: ['JAKUBDEV.NET', 'CUSTOM WEBSITES'],
    stops: ['01  Czech juniors', '02  Extraliga · Brno', '03  Wien · Superliga 2', '04  jakubdev.net'],
    calls: { net: 'Net', point: 'Point', under: 'Under the net' },
    code: ['<section id="career">', '  <h2>A career in one rally</h2>', '  <ol class="rally">', '    <li>Reception: Czech juniors</li>',
      '    <li>Set: Extraliga</li>', '    <li>Attack: Wien, Superliga 2</li>', '  </ol>', '</section>',
      '<a href="kontakt.html">', '  Get a website', '</a>'],
  },
};
let T = TXT[document.documentElement.lang === 'en' ? 'en' : 'cs'];
// label offsets per touch: [side (+1 right / -1 left), dy px]
const LABEL_WIDE = [[1, 0], [1, 14], [-1, -14], [-1, 0]];
const LABEL_NARROW = [[1, 0], [1, 14], [1, -16], [-1, 0]];
const ZONES = [[2, -3, 1.5], [3, 0, 1.5], [4, 3, 1.5], [1, -3, 6], [6, 0, 6], [5, 3, 6]];

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const pad2 = (n) => String(n).padStart(2, '0');

const INK = '242,241,236';
const BALL = '255,210,63';

export function initScene(scene) {
  const stage = scene.querySelector('[data-stage]');
  const hero = scene.querySelector('[data-hero]');
  const canvas = scene.querySelector('[data-canvas]');
  const player = scene.querySelector('[data-player]');
  const rally = scene.querySelector('[data-rally]');
  const stopEls = [...scene.querySelectorAll('[data-stop]')];
  const rallyCount = scene.querySelector('[data-rally-count]');
  const hudEl = scene.querySelector('[data-hud]');
  const hudYou = scene.querySelector('[data-hud-you]');
  const hudNet = scene.querySelector('[data-hud-net]');
  const hudSpeed = scene.querySelector('[data-hud-speed]');
  const hudCall = scene.querySelector('[data-hud-call]');
  const ctx = canvas && canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable');

  // ---------- state ----------
  const z = new Float32Array(NX * NY);
  const v = new Float32Array(NX * NY);
  const sx = new Float32Array(NX * NY);
  const sy = new Float32Array(NX * NY);
  const phase = new Float32Array(NX * NY);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) phase[j * NX + i] = i * 0.23 + j * 0.41;

  let W = 0, H = 0, dpr = 1, wide = false, mobile = false;
  let K0, K1, K2, F0 = 1, tapeH = 0.12;
  const anchor = { x: 0, y: 1.6, z: 1, sx: 0, sy: 0, depth: 1 };
  let P = 0, Ptarget = 0;
  let last = performance.now();
  const t0 = last;
  let introSkip = false;
  let raf = 0, inView = true, pageVisible = !document.hidden;
  let energy = 1;
  let fontsReady = false;
  const ptr = { x: 0, y: 0, nx: 0, ny: 0, px: 0, py: 0, over: false, net: null, hist: [], down: null };
  const balls = [];
  const flashes = [];
  const score = { you: 0, net: 0 };
  let shakeT = -1, passedImpact = false;
  let cam = null;
  let lastOverlay = '';

  // ---------- rally path (world samples) ----------
  const path = [];
  for (let k = 0; k < 3; k++) {
    const a = STOPS[k], b = STOPS[k + 1];
    for (let n = 0; n <= SEG_N; n++) {
      if (k > 0 && n === 0) continue;
      const u = n / SEG_N;
      let h;
      if (APEX[k] == null) h = (1 - u) * a.h + u * b.h - 0.4 * 4 * u * (1 - u);
      else h = (1 - u) * a.h + u * b.h + 4 * (APEX[k] - (a.h + b.h) / 2) * u * (1 - u);
      path.push({ x: lerp(a.x, b.x, u), y: h, z: lerp(a.z, b.z, u), s: k + u });
    }
  }
  const pathAt = (s) => {
    const f = clamp(s / 3) * (path.length - 1);
    const i = Math.min(path.length - 2, Math.floor(f));
    const t = f - i;
    const a = path[i], b = path[i + 1];
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
  };
  const rallyS = (r) => {
    for (let i = 1; i < RK.length; i++) {
      if (r <= RK[i][0]) {
        const [r0, s0] = RK[i - 1], [r1, s1] = RK[i];
        if (s0 === s1) return s0;
        const t = (r - r0) / (r1 - r0);
        return lerp(s0, s1, s1 === 3 ? t * t : easeInOut(t));
      }
    }
    return 3;
  };

  // ---------- ball sprite ----------
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 128;
  {
    const c = sprite.getContext('2d');
    const g = c.createRadialGradient(46, 40, 6, 64, 64, 64);
    g.addColorStop(0, '#FFF0B0'); g.addColorStop(0.45, '#FFD23F'); g.addColorStop(1, '#B98C00');
    c.fillStyle = g; c.beginPath(); c.arc(64, 64, 62, 0, Math.PI * 2); c.fill();
    c.save(); c.scale(128 / 24, 128 / 24);
    c.strokeStyle = 'rgba(107,79,0,.55)'; c.lineWidth = 0.9; c.lineCap = 'round';
    ['M12 12c.4-4.6 3.2-8 8-8.6', 'M9.6 10.2c.9-4.2 3.6-7.4 7.4-8.6', 'M12 12c-4.2-1.9-8.3-.9-10.9 2.6',
      'M13.2 14.4c-4-2.8-8.3-2.5-11.6.3', 'M12 12c3.7 2.7 4.6 7 2.7 10.9', 'M9.7 13.9c3.1 3.4 3.4 6.6 2.1 9.2']
      .forEach((d) => c.stroke(new Path2D(d)));
    c.restore();
  }

  // ---------- camera ----------
  function makeCam(K) {
    const cp = Math.cos(K.pitch), sp = Math.sin(K.pitch), cyw = Math.cos(K.yaw), syw = Math.sin(K.yaw);
    const f = [syw * cp, -sp, cyw * cp];
    const r = [cyw, 0, -syw];
    const u = [syw * sp, cp, cyw * sp];
    const C = [K.tx - f[0] * K.dist, K.ty - f[1] * K.dist, K.tz - f[2] * K.dist];
    const F = H / 2 / Math.tan(K.fov / 2);
    return { f, r, u, C, F, cx: W * K.cx + (K.ox || 0), cy: H * K.cy + (K.oy || 0) };
  }
  const out = { x: 0, y: 0, d: 0 };
  function proj(c, x, y, zz, o = out) {
    const dx = x - c.C[0], dy = y - c.C[1], dz = zz - c.C[2];
    const d = dx * c.f[0] + dy * c.f[1] + dz * c.f[2];
    const xc = dx * c.r[0] + dz * c.r[2];
    const yc = dx * c.u[0] + dy * c.u[1] + dz * c.u[2];
    const s = c.F / Math.max(d, 0.05);
    o.x = c.cx + xc * s; o.y = c.cy - yc * s; o.d = d;
    return o;
  }
  const mix = (A, B, t) => ({
    tx: lerp(A.tx, B.tx, t), ty: lerp(A.ty, B.ty, t), tz: lerp(A.tz, B.tz, t),
    dist: Math.exp(lerp(Math.log(A.dist), Math.log(B.dist), t)),
    pitch: lerp(A.pitch, B.pitch, t), yaw: lerp(A.yaw, B.yaw, t), fov: lerp(A.fov, B.fov, t),
    cx: lerp(A.cx, B.cx, t), cy: lerp(A.cy, B.cy, t),
  });

  function fit(K, box) {
    const pts = [[-COURT.hw, 0, -COURT.hl], [COURT.hw, 0, -COURT.hl], [COURT.hw, 0, COURT.hl], [-COURT.hw, 0, COURT.hl],
      [-NET.antenna, NET.top + 0.8, 0], [NET.antenna, NET.top + 0.8, 0], [STOPS[2].x, STOPS[2].h, STOPS[2].z],
      [-1.6, 0, COURT.hl + 1.75], [1.6, 0, COURT.hl + 1.75], [0, 0, -COURT.hl - 1.2]];
    const p = { x: 0, y: 0, d: 0 };
    for (let it = 0; it < 6; it++) {
      const c = makeCam(K);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const q of pts) { proj(c, q[0], q[1], q[2], p); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      const s = Math.max((x1 - x0) / box.w, (y1 - y0) / box.h);
      const mpp = K.dist / c.F;
      K.tx += ((x0 + x1) / 2 - c.cx) * mpp * Math.cos(K.yaw);
      K.tz -= ((y0 + y1) / 2 - c.cy) * mpp / Math.max(0.3, Math.sin(K.pitch));
      K.dist *= lerp(1, s, 0.85);
    }
  }

  function measure() {
    const rect = stage.getBoundingClientRect();
    W = Math.max(1, rect.width);
    H = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    wide = W >= 1024;
    mobile = W < 768;
    const cs = getComputedStyle(stage);
    const tape = parseFloat(cs.getPropertyValue('--tape')) || 0.6;
    const mesh = parseFloat(cs.getPropertyValue('--mesh')) || 0.17;
    const fov0 = 46 * DEG;
    F0 = H / 2 / Math.tan(fov0 / 2);
    const D0 = (F0 * NET.h) / (mesh * H);
    const Yc0 = NET.top + ((tape * H - H / 2) * D0) / F0;
    K0 = { tx: 0, ty: Yc0, tz: 0, dist: D0, pitch: 0, yaw: 0, fov: fov0, cx: 0.5, cy: 0.5 };
    tapeH = Math.max(0.12, (17 * D0) / F0);

    const navH = parseFloat(cs.getPropertyValue('--nav-h')) || 64;
    const head = rally.querySelector('.rally__head');
    const stopsBox = rally.querySelector('[data-stops]');
    let top, bottom, left, right;
    if (wide) {
      top = navH + 24; bottom = H - 24;
      left = Math.max(head.offsetLeft + head.offsetWidth, stopsBox.offsetLeft + stopsBox.offsetWidth) + 56;
      right = W - Math.max(24, W * 0.03);
    } else {
      const tallest = Math.max(...stopEls.map((el) => el.offsetHeight));
      top = head.offsetTop + head.offsetHeight + 14;
      bottom = stopsBox.offsetTop + stopsBox.offsetHeight - tallest - 14;
      left = 12; right = W - 12;
    }
    const box = { w: Math.max(120, right - left), h: Math.max(120, bottom - top) };
    K1 = { tx: 0, ty: 0, tz: 0, dist: 22, pitch: 55 * DEG, yaw: 0, fov: 38 * DEG, cx: (left + right) / 2 / W, cy: (top + bottom) / 2 / H };
    fit(K1, box);
    K2 = { ...K1, yaw: -9 * DEG, pitch: 59 * DEG };
    fit(K2, box);

    // player anchor: the point of the cut-out that crosses the tape
    const pcx = player.offsetLeft + player.offsetWidth / 2;
    const depth = D0 + 1;
    anchor.z = 1;
    anchor.x = ((pcx - W / 2) * depth) / F0;
    anchor.y = Yc0 - ((tape * H - H / 2) * depth) / F0;
    const c0 = makeCam(K0);
    const a = proj(c0, anchor.x, anchor.y, anchor.z, { x: 0, y: 0, d: 0 });
    anchor.sx = a.x; anchor.sy = a.y; anchor.depth = a.d;
    lastOverlay = '';
  }

  // ---------- net simulation ----------
  function simulate(time, steps) {
    const C2 = 0.24, DAMP = 0.984, REST = 0.0045;
    const amb = P < P_TILT1 ? 0.00007 : 0;
    for (let s = 0; s < steps; s++) {
      for (let j = 0; j < NY; j++) {
        const row = j * NX;
        for (let i = 1; i < NX - 1; i++) {
          const k = row + i;
          const zk = z[k];
          let lap = z[k - 1] + z[k + 1] - 2 * zk;
          let m = 1;
          if (j === 0) { lap += z[k + NX] - zk; m = 7; }
          else if (j === NY - 1) { lap += z[k - NX] - zk; m = 2.2; }
          else lap += z[k - NX] + z[k + NX] - 2 * zk;
          v[k] = (v[k] + (C2 * lap) / m - REST * zk + amb * Math.sin(time * 1.1 + phase[k])) * DAMP;
        }
      }
      for (let k = 0; k < z.length; k++) z[k] += v[k];
    }
    // hand pressing into the net
    if (ptr.net && P < P_TILT0 + 0.02) press(ptr.net.x, ptr.net.y, 0.07, 0.42, 0.06);
    let e = 0;
    for (let k = 0; k < z.length; k += 3) e += v[k] * v[k] + z[k] * z[k] * 0.02;
    energy = e;
  }
  function forNodes(x, y, R, fn) {
    const ci = (x + NET.half) / NET.cell, cj = (NET.top - y) / NET.cell, rc = R / NET.cell;
    const i0 = Math.max(1, Math.floor(ci - rc)), i1 = Math.min(NX - 2, Math.ceil(ci + rc));
    const j0 = Math.max(0, Math.floor(cj - rc)), j1 = Math.min(NY - 1, Math.ceil(cj + rc));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d2 = ((i - ci) ** 2 + (j - cj) ** 2) / (rc * rc);
      if (d2 < 1) fn(j * NX + i, (1 - d2) * (1 - d2), j);
    }
  }
  const press = (x, y, depth, R, rate) => forNodes(x, y, R, (k, f, j) => { z[k] += (depth * f * (j === 0 ? 0.3 : 1) - z[k]) * rate; });
  const kick = (x, y, amount, R) => forNodes(x, y, R, (k, f, j) => { v[k] += amount * f * (j === 0 ? 0.35 : 1); });

  // ---------- pointer ----------
  function toNet(px, py) {
    if (!cam) return null;
    const dx = (px - cam.cx) / cam.F, dy = (py - cam.cy) / cam.F;
    const d0 = cam.f[0] + cam.r[0] * dx - cam.u[0] * dy;
    const d1 = cam.f[1] - cam.u[1] * dy;
    const d2 = cam.f[2] + cam.r[2] * dx - cam.u[2] * dy;
    if (Math.abs(d2) < 1e-5) return null;
    const t = -cam.C[2] / d2;
    if (t <= 0) return null;
    return { x: cam.C[0] + d0 * t, y: cam.C[1] + d1 * t };
  }
  const inNet = (h) => h && Math.abs(h.x) < NET.half && h.y <= NET.top + 0.05 && h.y >= NET.top - NET.h - 0.05;
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const heroActive = () => P < P_TILT0 + 0.01;

  function onMove(e) {
    const [x, y] = local(e);
    const now = performance.now();
    ptr.hist.push([x, y, now]);
    while (ptr.hist.length > 2 && now - ptr.hist[0][2] > 120) ptr.hist.shift();
    const dxp = x - ptr.x, dyp = y - ptr.y;
    ptr.x = x; ptr.y = y;
    if (e.pointerType === 'mouse') { ptr.nx = (x / W) * 2 - 1; ptr.ny = (y / H) * 2 - 1; }
    if (!heroActive()) { ptr.net = null; return; }
    const h = toNet(x, y);
    ptr.net = inNet(h) ? h : null;
    if (ptr.net) {
      const sp = Math.min(Math.hypot(dxp, dyp), 60);
      kick(h.x, h.y, sp * 0.0007, 0.38);
    }
    wake();
  }
  function pointerSpeed() {
    const hst = ptr.hist;
    if (hst.length < 2) return 0;
    const a = hst[0], b = hst[hst.length - 1];
    const dt = Math.max(16, b[2] - a[2]);
    return Math.hypot(b[0] - a[0], b[1] - a[1]) / dt; // px per ms
  }
  function onDown(e) {
    if (!heroActive() || e.button > 0) return;
    const [x, y] = local(e);
    if (e.pointerType === 'mouse') spike(x, y, pointerSpeed());
    else ptr.down = { x, y, t: performance.now() };
  }
  function onUp(e) {
    const d = ptr.down; ptr.down = null;
    if (!d || !heroActive()) return;
    const [x, y] = local(e);
    if (Math.hypot(x - d.x, y - d.y) < 12 && performance.now() - d.t < 400) spike(x, y, 0.4 + Math.random() * 0.8);
  }
  function onLeave() { ptr.net = null; ptr.nx = 0; ptr.ny = 0; ptr.hist.length = 0; }

  function spike(x, y, speed) {
    const h = toNet(x, y);
    if (!h) return;
    const kmh = Math.round(clamp(58 + speed * 26, 58, 124));
    const vms = kmh / 3.6;
    const S = [cam.C[0] + cam.f[0] * 1.7 + 0.32, cam.C[1] + cam.f[1] * 1.7 - 0.42, cam.C[2] + cam.f[2] * 1.7];
    const T = [h.x, h.y, 0.001];
    const dist = Math.hypot(T[0] - S[0], T[1] - S[1], T[2] - S[2]);
    const tf = dist / vms;
    balls.push({
      p: S, prev: S.slice(),
      v: [(T[0] - S[0]) / tf, (T[1] - S[1]) / tf - 0.5 * G * tf, (T[2] - S[2]) / tf],
      age: 0, life: 2.4, crossed: false, rot: Math.random() * 6, spin: 14 + speed * 6, kmh,
    });
    hudSpeed.textContent = `${kmh} km/h`;
    wake();
  }
  let lastCall = null;
  function call(key, mine) {
    lastCall = key;
    hudCall.textContent = T.calls[key];
    hudCall.classList.add('is-flash');
    hudEl.classList.add('has-score');
    hudYou.textContent = pad2(score.you);
    hudNet.textContent = pad2(score.net);
    clearTimeout(call.t);
    call.t = setTimeout(() => hudCall.classList.remove('is-flash'), mine ? 900 : 600);
  }

  function updateBalls(dt) {
    for (let n = balls.length - 1; n >= 0; n--) {
      const b = balls[n];
      b.prev[0] = b.p[0]; b.prev[1] = b.p[1]; b.prev[2] = b.p[2];
      b.v[1] += G * dt;
      b.p[0] += b.v[0] * dt; b.p[1] += b.v[1] * dt; b.p[2] += b.v[2] * dt;
      b.rot += b.spin * dt;
      b.age += dt;
      if (!b.crossed && b.prev[2] < 0 && b.p[2] >= 0) {
        b.crossed = true;
        const a = -b.prev[2] / (b.p[2] - b.prev[2]);
        const cx = lerp(b.prev[0], b.p[0], a), cy = lerp(b.prev[1], b.p[1], a);
        if (Math.abs(cx) <= NET.half && cy <= NET.top + BALL_R * 0.5 && cy >= NET.top - NET.h - BALL_R * 0.5) {
          const strength = 0.03 + b.kmh * 0.00055;
          kick(cx, clamp(cy, NET.top - NET.h, NET.top), strength, 0.5);
          press(cx, clamp(cy, NET.top - NET.h, NET.top), 0.12, 0.3, 1);
          b.p[2] = -0.02;
          b.v = [b.v[0] * 0.12, Math.min(b.v[1] * 0.1, 0) - 0.6, -b.v[2] * 0.07];
          b.spin *= 0.3;
          flashes.push({ x: cx, y: cy, z: 0, age: 0 });
          score.net++; call('net');
        } else if (cy > NET.top) { score.you++; call('point', true); }
        else { score.net++; call('under'); }
      }
      if (b.p[1] < BALL_R) { b.p[1] = BALL_R; b.v[1] *= -0.42; b.v[0] *= 0.8; b.v[2] *= 0.8; b.spin *= 0.7; }
      if (b.age > b.life) balls.splice(n, 1);
    }
    for (let n = flashes.length - 1; n >= 0; n--) { flashes[n].age += dt; if (flashes[n].age > 0.5) flashes.splice(n, 1); }
  }

  // ---------- drawing ----------
  function setAffine(c, x, y, zz, ax, ay, unit) {
    // maps local (u, v) [in units of `unit` metres] to the plane spanned by ax / ay
    const p0 = proj(c, x, y, zz, { x: 0, y: 0, d: 0 });
    const p1 = proj(c, x + ax[0] * unit, y + ax[1] * unit, zz + ax[2] * unit, { x: 0, y: 0, d: 0 });
    const p2 = proj(c, x + ay[0] * unit, y + ay[1] * unit, zz + ay[2] * unit, { x: 0, y: 0, d: 0 });
    ctx.setTransform(dpr * (p1.x - p0.x), dpr * (p1.y - p0.y), dpr * (p2.x - p0.x), dpr * (p2.y - p0.y), dpr * p0.x, dpr * p0.y);
    return p0.d;
  }
  const FLOOR_U = [1, 0, 0], FLOOR_V = [0, 0, -1], NET_U = [1, 0, 0], NET_V = [0, -1, 0];
  const resetT = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  function line3(c, a, b, f = 1) {
    const p = proj(c, a[0], a[1], a[2], { x: 0, y: 0, d: 0 });
    const q = proj(c, lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f), { x: 0, y: 0, d: 0 });
    ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
  }

  function drawCourt(c, a, floorT, r, impact) {
    const hw = COURT.hw, hl = COURT.hl;
    // surfaces
    const quad = (x0, z0, x1, z1, style) => {
      ctx.beginPath();
      [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].forEach(([x, zz], i) => { const p = proj(c, x, 0, zz); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
      ctx.closePath(); ctx.fillStyle = style; ctx.fill();
    };
    quad(-hw - 3, -hl - 3, hw + 3, hl + 3, `rgba(${INK},${0.012 * a})`);
    quad(-hw, 0, hw, hl, `rgba(${BALL},${0.035 * a})`);
    quad(-hw, -hl, hw, 0, `rgba(${INK},${0.022 * a})`);

    // floor typography (painted on the court)
    if (fontsReady) {
      ctx.save();
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      ctx.font = '400 34px "Martian Mono", monospace';
      const codeA = clamp((floorT - 0.35) / 0.65);
      for (let i = 0; i < T.code.length; i++) {
        const zz = -1.1 - i * 0.68;
        let al = 0.14 * codeA;
        if (impact > 0) {
          const d = Math.hypot(STOPS[3].x - 0, STOPS[3].z - zz);
          al += 0.42 * impact * Math.exp(-((d - impact * 4) ** 2) / 6) + 0.12 * impact;
        }
        setAffine(c, -4.05, 0, zz, FLOOR_U, FLOOR_V, 0.01);
        ctx.fillStyle = `rgba(${INK},${al * a})`;
        ctx.fillText(T.code[i], 0, 0);
      }
      ctx.font = '600 46px "Martian Mono", monospace';
      for (const [n, x, zz] of ZONES) {
        setAffine(c, x + 0.95, 0, zz + 1.05, FLOOR_U, FLOOR_V, 0.01);
        ctx.fillStyle = `rgba(${INK},${0.3 * a})`;
        ctx.fillText(String(n), 0, 0);
      }
      ctx.font = '600 70px "Martian Mono", monospace';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '18px';
      ctx.textAlign = 'center';
      setAffine(c, 0, 0, hl + 1.0, FLOOR_U, FLOOR_V, 0.01);
      ctx.fillStyle = `rgba(${INK},${0.62 * a})`; ctx.fillText(T.court, 0, 0);
      setAffine(c, 0, 0, -hl - 0.45, FLOOR_U, FLOOR_V, 0.01);
      ctx.fillStyle = `rgba(${BALL},${(0.72 + 0.28 * impact) * a})`; ctx.fillText(T.web, 0, 0);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      ctx.restore();
      resetT();
    }

    // lines draw themselves
    const L = [
      [[-hw, 0, -hl], [-hw, 0, hl]], [[hw, 0, hl], [hw, 0, -hl]],
      [[-hw, 0, hl], [hw, 0, hl]], [[hw, 0, -hl], [-hw, 0, -hl]],
      [[-hw, 0, COURT.atk], [hw, 0, COURT.atk]], [[hw, 0, -COURT.atk], [-hw, 0, -COURT.atk]],
      [[-hw, 0, 0], [hw, 0, 0]],
    ];
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = `rgba(${INK},${0.6 * a})`;
    ctx.beginPath();
    L.forEach((l, i) => { const f = clamp(floorT * 1.5 - i * 0.07); if (f > 0) line3(c, l[0], l[1], easeOut(f)); });
    ctx.stroke();
    // free zone, dashed
    ctx.setLineDash([3, 6]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(${INK},${0.14 * a})`;
    ctx.beginPath();
    [[-hw - 3, -hl - 3], [hw + 3, -hl - 3], [hw + 3, hl + 3], [-hw - 3, hl + 3]].forEach((q, i, arr) => {
      const n = arr[(i + 1) % 4]; line3(c, [q[0], 0, q[1]], [n[0], 0, n[1]], clamp(floorT * 1.3 - 0.3));
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawNet(c, alpha, intro, time) {
    const zs = P < P_TILT1 ? lerp(3, 1, clamp((P - P_TILT0) / (P_TILT1 - P_TILT0))) : 1;
    for (let j = 0; j < NY; j++) {
      const y = NET.top - j * NET.cell;
      for (let i = 0; i < NX; i++) {
        const k = j * NX + i;
        const p = proj(c, -NET.half + i * NET.cell, y, z[k] * zs);
        sx[k] = p.x; sy[k] = p.y;
      }
    }
    const mid = proj(c, 0, NET.top - 0.5, 0, { x: 0, y: 0, d: 0 });
    const cellPx = (c.F * NET.cell) / mid.d;
    const stride = cellPx < 3.4 ? 2 : 1;
    const meshA = alpha * clamp((cellPx - 1.2) / 6, 0.22, 1);

    // intro: the net unrolls from the centre outward
    const reveal = easeOut(clamp(intro / 0.62));
    ctx.save();
    if (reveal < 1) {
      const lp = proj(c, -NET.half * reveal - 0.02, NET.top, 0, { x: 0, y: 0, d: 0 });
      const rp = proj(c, NET.half * reveal + 0.02, NET.top, 0, { x: 0, y: 0, d: 0 });
      ctx.beginPath(); ctx.rect(lp.x, -10, rp.x - lp.x, H + 20); ctx.clip();
    }
    const meshIn = clamp((intro - 0.12) / 0.5);

    // mesh
    ctx.lineWidth = dpr >= 2 ? 0.75 : 1;
    const lx = player.offsetLeft + player.offsetWidth / 2;
    const light = ctx.createRadialGradient(lx, mid.y - H * 0.1, 0, lx, mid.y - H * 0.1, Math.max(W, H) * 0.75);
    const ma = meshA * meshIn;
    light.addColorStop(0, `rgba(${INK},${0.42 * ma})`);
    light.addColorStop(0.45, `rgba(${INK},${0.26 * ma})`);
    light.addColorStop(1, `rgba(${INK},${0.12 * ma})`);
    ctx.strokeStyle = light;
    ctx.beginPath();
    for (let j = 1; j < NY - 1; j++) {
      const row = j * NX;
      ctx.moveTo(sx[row], sy[row]);
      for (let i = stride; i < NX; i += stride) ctx.lineTo(sx[row + i], sy[row + i]);
      if ((NX - 1) % stride) ctx.lineTo(sx[row + NX - 1], sy[row + NX - 1]);
    }
    for (let i = 0; i < NX; i += stride) {
      ctx.moveTo(sx[i], sy[i]);
      for (let j = 1; j < NY; j++) ctx.lineTo(sx[j * NX + i], sy[j * NX + i]);
    }
    ctx.stroke();

    // knots: tiny highlights where the cords cross
    if (stride === 1 && cellPx > 9) {
      const ks = dpr >= 2 ? 1.6 : 2;
      ctx.fillStyle = light;
      ctx.beginPath();
      for (let j = 1; j < NY; j++) for (let i = 1; i < NX - 1; i++) { const k = j * NX + i; ctx.rect(sx[k] - ks / 2, sy[k] - ks / 2, ks, ks); }
      ctx.fill();
    }

    // ripples catch the light
    if (energy > 1e-7 && stride === 1) {
      for (const [thr, al] of [[0.01, 0.34], [0.03, 0.7]]) {
        ctx.strokeStyle = `rgba(${INK},${al * meshA * meshIn})`;
        ctx.beginPath();
        for (let j = 0; j < NY; j++) for (let i = 0; i < NX - 1; i++) {
          const k = j * NX + i;
          if (Math.abs(z[k]) > thr || Math.abs(z[k + 1]) > thr) {
            if (j > 0) { ctx.moveTo(sx[k], sy[k]); ctx.lineTo(sx[k + 1], sy[k + 1]); }
            if (j < NY - 1) { ctx.moveTo(sx[k], sy[k]); ctx.lineTo(sx[k + NX], sy[k + NX]); }
          }
        }
        ctx.stroke();
      }
    }

    // bottom cord
    ctx.lineWidth = Math.max(1, (c.F * 0.012) / mid.d);
    ctx.strokeStyle = `rgba(${INK},${0.5 * alpha * meshIn})`;
    ctx.beginPath();
    const br = (NY - 1) * NX;
    ctx.moveTo(sx[br], sy[br]);
    for (let i = 1; i < NX; i++) ctx.lineTo(sx[br + i], sy[br + i]);
    ctx.stroke();

    // tape
    const th = tapeH / 2;
    ctx.beginPath();
    for (let i = 0; i < NX; i++) { const p = proj(c, -NET.half + i * NET.cell, NET.top + th, z[i] * zs); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }
    for (let i = NX - 1; i >= 0; i--) { const p = proj(c, -NET.half + i * NET.cell, NET.top - th, z[i] * zs); ctx.lineTo(p.x, p.y); }
    ctx.closePath();
    ctx.fillStyle = `rgba(${INK},${alpha})`;
    ctx.fill();
    if (fontsReady && cellPx > 3) {
      ctx.save();
      ctx.clip();
      ctx.font = `600 ${Math.round(tapeH * 100 * 0.46)}px "Martian Mono", monospace`;
      if ('letterSpacing' in ctx) ctx.letterSpacing = `${(tapeH * 100 * 0.16).toFixed(1)}px`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const sp = 1.9;
      const off = (time * 0.2) % (sp * 2);
      for (let n = -1; n < 8; n++) {
        const X = -NET.half - sp * 2 + off + n * sp;
        const ii = clamp(Math.round((X + NET.half) / NET.cell), 0, NX - 1);
        setAffine(c, X, NET.top - tapeH * 0.02, z[ii] * zs, NET_U, NET_V, 0.01);
        ctx.fillStyle = n % 2 ? 'rgba(11,11,12,.66)' : '#0b0b0c';
        ctx.fillText(T.tape[n % 2 ? 1 : 0], 0, 0);
      }
      ctx.restore();
      resetT();
    }
    ctx.restore();

    // antennas (striped) + cable + posts
    const antIn = easeOut(clamp((intro - 0.45) / 0.45));
    if (antIn > 0) {
      const lw = Math.max(2.5, (c.F * 0.034) / mid.d);
      ctx.lineWidth = lw; ctx.lineCap = 'butt';
      const y0 = NET.top - NET.h, len = (NET.h + 0.8) * antIn;
      for (const ax of [-NET.antenna, NET.antenna]) {
        const zi = Math.round((ax + NET.half) / NET.cell);
        for (let s = 0; s < 18; s++) {
          const a0 = s * 0.1, a1 = Math.min(len, a0 + 0.1);
          if (a1 <= a0) break;
          ctx.strokeStyle = s % 2 ? `rgba(46,46,52,${alpha})` : `rgba(${BALL},${alpha})`;
          ctx.beginPath();
          line3(c, [ax, y0 + a0, z[zi] * zs], [ax, y0 + a1, z[zi] * zs]);
          ctx.stroke();
        }
      }
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = `rgba(${INK},${0.5 * alpha * antIn})`;
      ctx.beginPath();
      for (const sgn of [-1, 1]) {
        line3(c, [sgn * NET.half, NET.top, 0], [sgn * NET.post, NET.top, 0]);
        line3(c, [sgn * NET.half, NET.top - NET.h, 0], [sgn * NET.post, NET.top - NET.h, 0]);
        line3(c, [sgn * NET.post, 0, 0], [sgn * NET.post, NET.top + 0.12, 0]);
      }
      ctx.stroke();
    }
  }

  function drawBall(c, x, y, zz, rot, alpha = 1, shadow = true) {
    if (shadow && alpha > 0.02) {
      const hgt = Math.max(0, y - BALL_R);
      const d = setAffine(c, x, 0.001, zz, FLOOR_U, FLOOR_V, BALL_R * (1 + hgt * 0.12));
      if (d > 0.1) {
        ctx.fillStyle = `rgba(0,0,0,${(0.55 / (1 + hgt * 0.6)) * alpha})`;
        ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
      }
      resetT();
    }
    const p = proj(c, x, y, zz, { x: 0, y: 0, d: 0 });
    if (p.d < 0.2) return;
    const r = (c.F * BALL_R) / p.d;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y); ctx.rotate(rot);
    ctx.shadowColor = 'rgba(255,210,63,.35)'; ctx.shadowBlur = r * 0.8;
    ctx.drawImage(sprite, -r, -r, r * 2, r * 2);
    ctx.restore();
  }

  function ring(c, x, zz, rad, stroke, fill) {
    setAffine(c, x, 0.002, zz, FLOOR_U, FLOOR_V, rad);
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2);
    resetT();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = 1.2; ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  function drawRally(c, a, s, impact, side) {
    // side: +1 far (behind the net), -1 near
    const upto = clamp(s / 3) * (path.length - 1);
    const inSide = (q) => (side > 0 ? q.z >= 0 : q.z < 0);
    // ground track
    ctx.setLineDash([2, 5]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(${INK},${0.3 * a})`;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= upto && i < path.length; i++) {
      const q = path[i];
      if (!inSide(q)) { started = false; continue; }
      const p = proj(c, q.x, 0, q.z);
      if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    // air path
    ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (let seg = 0; seg < 3; seg++) {
      ctx.strokeStyle = `rgba(${BALL},${(s < seg + 1 ? 0.95 : 0.5) * a})`;
      ctx.beginPath();
      started = false;
      for (let i = seg * SEG_N; i <= Math.min(upto, (seg + 1) * SEG_N); i++) {
        const q = path[i];
        if (!inSide(q)) { started = false; continue; }
        const p = proj(c, q.x, q.y, q.z);
        if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      }
      if (upto < (seg + 1) * SEG_N && upto > seg * SEG_N) {
        const q = pathAt(s);
        if (inSide(q)) { const p = proj(c, q.x, q.y, q.z); ctx.lineTo(p.x, p.y); }
      }
      ctx.stroke();
    }
    // touches: drop lines, rings, labels
    STOPS.forEach((st, k) => {
      if ((side > 0) !== (st.z >= 0)) return;
      const reached = s >= k - 0.001;
      const isLast = k === 3;
      if (reached && !isLast) {
        ctx.setLineDash([2, 4]); ctx.lineWidth = 1; ctx.strokeStyle = `rgba(${INK},${0.32 * a})`;
        ctx.beginPath(); line3(c, [st.x, 0, st.z], [st.x, st.h, st.z]); ctx.stroke(); ctx.setLineDash([]);
      }
      ring(c, st.x, st.z, isLast ? 0.55 : 0.42,
        `rgba(${reached ? (isLast ? BALL : INK) : INK},${(reached ? 0.8 : 0.18) * a})`,
        reached ? `rgba(${BALL},${(isLast ? 0.2 : 0.1) * a})` : null);
      if (reached && fontsReady) {
        const p = proj(c, st.x, 0, st.z, { x: 0, y: 0, d: 0 });
        ctx.font = '500 12px "Martian Mono", monospace';
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0.6px';
        ctx.textBaseline = 'middle';
        const place = (wide ? LABEL_WIDE : LABEL_NARROW)[k];
        const right = place[0] > 0;
        ctx.textAlign = right ? 'left' : 'right';
        const tx = p.x + place[0] * 18;
        p.y += place[1];
        const label = T.stops[k].toUpperCase();
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = `rgba(8,8,10,${0.72 * a})`;
        const bx = right ? tx - 6 : tx - tw - 6;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, p.y - 10, tw + 12, 20, 10); else ctx.rect(bx, p.y - 10, tw + 12, 20);
        ctx.fill();
        ctx.fillStyle = k === 3 ? `rgba(${BALL},${a})` : `rgba(${INK},${0.9 * a})`;
        ctx.fillText(label, tx, p.y + 0.5);
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      }
    });
    // landing shockwave
    if (side < 0 && impact > 0) {
      for (let n = 0; n < 3; n++) {
        const t = clamp(impact * 1.25 - n * 0.16);
        if (t <= 0 || t >= 1) continue;
        ring(c, STOPS[3].x, STOPS[3].z, 0.5 + easeOut(t) * 3.2, `rgba(${BALL},${(1 - t) * 0.7 * a})`);
      }
    }
  }

  // ---------- overlay (HTML) ----------
  function overlay(c, tilt, r, s) {
    const exit = clamp(tilt / 0.5);
    const a = proj(c, anchor.x, anchor.y, anchor.z, { x: 0, y: 0, d: 0 });
    const ps = clamp(anchor.depth / Math.max(a.d, 0.1), 0.2, 1.4);
    const po = 1 - smooth(clamp(tilt / 0.42));
    const enter = smooth(clamp((tilt - 0.72) / 0.28));
    let idx = 0;
    for (let k = 0; k < 4; k++) if (s >= k - 0.001) idx = k;
    const key = `${exit.toFixed(3)}|${(a.x - anchor.sx).toFixed(1)}|${(a.y - anchor.sy).toFixed(1)}|${ps.toFixed(3)}|${po.toFixed(3)}|${enter.toFixed(3)}|${idx}|${r.toFixed(3)}`;
    if (key === lastOverlay) return;
    lastOverlay = key;
    hero.style.setProperty('--exit', exit.toFixed(4));
    hero.toggleAttribute('data-exiting', exit > 0.001);
    hero.toggleAttribute('data-exited', exit > 0.995);
    player.style.setProperty('--px', `${(a.x - anchor.sx).toFixed(1)}px`);
    player.style.setProperty('--py', `${(a.y - anchor.sy).toFixed(1)}px`);
    player.style.setProperty('--ps', ps.toFixed(3));
    player.style.setProperty('--po', po.toFixed(3));
    rally.style.setProperty('--enter', enter.toFixed(4));
    rally.toggleAttribute('data-on', enter > 0.001);
    rally.style.setProperty('--rp', (enter > 0 ? clamp(0.04 + r * 0.96) : 0).toFixed(4));
    stopEls.forEach((el, k) => {
      el.classList.toggle('is-active', enter > 0.5 && k === idx);
      el.classList.toggle('is-past', k < idx);
    });
    rallyCount.textContent = pad2(idx + 1);
    canvas.style.cursor = tilt < 0.02 ? '' : 'default';
  }

  // ---------- frame ----------
  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const time = (now - t0) / 1000;
    const intro = introSkip ? 1 : clamp(time / 1.05);

    const dP = Ptarget - P;
    P = Math.abs(dP) < 1e-4 ? Ptarget : P + dP * (1 - Math.exp(-dt * 9));

    // pointer parallax (desktop, hero only)
    ptr.px += (ptr.nx - ptr.px) * (1 - Math.exp(-dt * 4));
    ptr.py += (ptr.ny - ptr.py) * (1 - Math.exp(-dt * 4));

    const tilt = easeInOut(clamp((P - P_TILT0) / (P_TILT1 - P_TILT0)));
    const r = clamp((P - P_R0) / (P_R1 - P_R0));
    let K = mix(K0, K1, tilt);
    if (r > 0) K = mix(K1, K2, smooth(r));
    const heroW = 1 - tilt;
    K.tx += ptr.px * 0.14 * heroW;
    K.ty -= ptr.py * 0.06 * heroW;
    // impact shake (time based, triggered once per pass)
    const s = r > 0 ? rallyS(r) : 0;
    if (s >= 3 && !passedImpact) { passedImpact = true; shakeT = now; }
    if (s < 2.95) passedImpact = false;
    if (shakeT > 0) {
      const st = (now - shakeT) / 1000;
      if (st < 0.5) { const m = 5 * Math.exp(-st * 9); K.ox = Math.sin(st * 70) * m; K.oy = Math.cos(st * 55) * m * 0.6; }
      else shakeT = -1;
    }
    cam = makeCam(K);

    if (tilt < 0.98) simulate(time, 2);
    updateBalls(dt);

    resetT();
    ctx.clearRect(0, 0, W, H);

    const floorT = clamp((tilt - 0.18) / 0.75);
    const impact = r > 0 ? clamp((r - 0.8) / 0.2) : 0;
    if (floorT > 0) drawCourt(cam, smooth(floorT), floorT, r, impact);

    const rallyA = smooth(clamp((tilt - 0.85) / 0.15));
    if (rallyA > 0) drawRally(cam, rallyA, s, impact, 1);
    for (const b of balls) if (b.p[2] >= 0) drawBall(cam, b.p[0], b.p[1], b.p[2], b.rot, clamp((b.life - b.age) / 0.4), false);

    drawNet(cam, 1, intro, time);

    for (const f of flashes) {
      const p = proj(cam, f.x, f.y, f.z, { x: 0, y: 0, d: 0 });
      const t = f.age / 0.5;
      const rad = (cam.F * (0.25 + t * 0.9)) / p.d;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
      g.addColorStop(0, `rgba(${BALL},${0.35 * (1 - t)})`); g.addColorStop(1, `rgba(${BALL},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.fill();
    }
    if (rallyA > 0) {
      drawRally(cam, rallyA, s, impact, -1);
      const q = pathAt(s);
      drawBall(cam, q.x, q.y, q.z, s * 5, rallyA, true);
    }
    for (const b of balls) if (b.p[2] < 0) drawBall(cam, b.p[0], b.p[1], b.p[2], b.rot, clamp((b.life - b.age) / 0.4), false);

    overlay(cam, tilt, r, s);

    const settling = Math.abs(Ptarget - P) > 1e-4;
    const alive = inView && pageVisible && (intro < 1 || settling || balls.length || flashes.length || shakeT > 0 || tilt < 0.98 || Math.abs(ptr.nx - ptr.px) > 0.002);
    if (alive) raf = requestAnimationFrame(frame);
  }
  function wake() { if (!raf && inView && pageVisible) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  function readScroll() {
    const r = scene.getBoundingClientRect();
    const total = r.height - stage.offsetHeight;
    Ptarget = total > 0 ? clamp(-r.top / total) : 0;
  }

  // ---------- wiring ----------
  measure();
  readScroll();
  P = Ptarget;
  if (P > 0.01) introSkip = true;
  stage.classList.add('is-live');
  document.documentElement.classList.add('scene-live');

  addEventListener('scroll', () => { readScroll(); wake(); }, { passive: true });
  let rz = 0;
  const onResize = () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { measure(); readScroll(); wake(); }); };
  if ('ResizeObserver' in window) new ResizeObserver(onResize).observe(stage); else addEventListener('resize', onResize);
  canvas.addEventListener('pointermove', onMove, { passive: true });
  canvas.addEventListener('pointerdown', onDown, { passive: true });
  canvas.addEventListener('pointerup', onUp, { passive: true });
  canvas.addEventListener('pointerleave', onLeave, { passive: true });
  canvas.addEventListener('pointercancel', () => { ptr.down = null; onLeave(); }, { passive: true });
  new IntersectionObserver(([e]) => { inView = e.isIntersecting; if (inView) wake(); }).observe(scene);
  document.addEventListener('visibilitychange', () => { pageVisible = !document.hidden; if (pageVisible) wake(); });
  // keyboard users landing on hero links while the camera is tilted: bring the hero back
  hero.addEventListener('focusin', () => { if (P > 0.02) window.scrollTo({ top: scene.offsetTop, behavior: 'auto' }); });

  document.addEventListener('langchange', (e) => {
    T = TXT[e.detail && e.detail.lang === 'en' ? 'en' : 'cs'];
    if (lastCall) hudCall.textContent = T.calls[lastCall];
    lastOverlay = '';
    wake();
  });

  if (document.fonts && document.fonts.load) {
    Promise.all([document.fonts.load('600 12px "Martian Mono"', 'JAKUBDEV.NET ĚŠČŘŽ'), document.fonts.load('400 12px "Martian Mono"', 'abc')])
      .then(() => { fontsReady = true; lastOverlay = ''; wake(); }, () => { fontsReady = true; wake(); });
  } else fontsReady = true;

  wake();
}
