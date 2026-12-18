/* Juice Dojo - cutting a fruit: juice, halves, the split styles, the blade's swipes and line slashes (part of the game split from game.js; see game/core.js). */
"use strict";

/* ---------------------------------------------------------------- slicing */
const FXIMG = {};   // the Blender FX sheets
let FXMETA = {};
function juice(x, y, col, n = 18, power = 1, dx = 0, dy = 0, id = null, vx = 0, vy = 0) {
  // the splash itself: real liquid, simulated and rendered in Blender (fxkit.js splash), as big as the fruit - with
  // it, fewer loose drops
  const fam = FX.juiceOf(id, col), size = S * ((id && SIZE[id]) || 1) * FRUIT_SCALE;
  const kind = FX.splash(x, y, fam, dx, dy, power, vx, vy, { size });
  juiceDrops(x, y, col, kind ? Math.round(n * .4) : n, power, dx, dy, id);
  world.mists.push({ x, y, col, r0: S * .15, r1: S * .9 * power, age: 0, dur: .55 });
  // the juice it throws at the wall behind (fxkit.js stain): a splat to match the splash - along the stroke for a
  // fan - landing a moment later, wet and lit at first, drying; a run or two creeping down from it. The wall's stains
  // fade slowly (see step).
  FX.stain(x, y, col, power, fam, kind || null, Math.atan2(dy, dx), size);
}
// juice in flight only (no stain, no mist): the drops and a fine spray (each one of the juice's photographed drops)
function juiceDrops(x, y, col, n = 18, power = 1, dx = 0, dy = 0, id = null) {
  const fam = FX.juiceOf(id, col);
  for (let i = 0; i < n; i++) {
    // most of the juice sprays along the stroke and out of the cut, some everywhere
    const along = Math.random() < .6, a = along ? Math.atan2(dy, dx) + (Math.random() - .5) * 1.4 + (Math.random() < .5 ? Math.PI / 2 : -Math.PI / 2) * .6
                                                  : Math.random() * Math.PI * 2;
    const v = (160 + Math.random() * 620) * power;
    world.drops.push({ x, y, vx: Math.cos(a) * v + dx * 220, vy: Math.sin(a) * v - 140 + dy * 220,
                       r: 1.6 + Math.random() ** 2 * 5.5 * power, col, fam, life: .45 + Math.random() * .6, juice: true });
  }
  for (let i = 0; i < (fam ? 6 : 14) * power; i++) {     // and a fine spray, fast and short-lived
    const a = Math.random() * Math.PI * 2, v = (500 + Math.random() * 700) * power;
    world.drops.push({ x, y, vx: Math.cos(a) * v + dx * 200, vy: Math.sin(a) * v - 60 + dy * 200, r: .6 + Math.random() * .8, col, fam,
                       life: .18 + Math.random() * .25, juice: true, spray: true });
  }
}

// A cut fruit comes apart in 3D: its two halves start as the whole fruit, split along the stroke and swing open
// (the Blender openR / openL frames, OPEN_T long) as they fly apart, then rock on their backs as they roll away.
const OPEN_T = .24;
// How a fruit comes apart (owner, 2026-12-04: "more different ways fruits can be sliced than just in half"):
//   half      the two Blender halves swing open and roll away (as before)
//   iai       the blade passes and nothing happens - the fruit hangs whole with a white-hot seam for a heartbeat (real
//             time, so it reads in slow motion), the halves slide off each other along the cut, then burst apart
//   quarters  the halves open, then a second flick of the blade splits each across: four half-moons
//   wedges    each opened half is chopped into three wedges by two flicks: six pieces, like a cut orange
//   chop      each opened half is chopped into three strips
// The later cuts clip the halves' own rendered flesh face (the "wob" frames: the face of the half, rind and all),
// so every piece shows real flesh; a thin wet line marks each new cut. Specials (stars, peaches, frost, bomb) keep
// their halves and their own burst. Skip and reduced motion always cut in half. A line picks its style from its own
// cells and count (lineStyle), so a replay of the same round cuts the same way.
const SPLIT_N = { quarters: 2, wedges: 3, chop: 3 };
const PLAIN = new Set(["SC", "PW2", "PW3", "PW5", "PW10", "FRZ", "BOMB"]);
function slice(f, dirx, diry, style = "half") {
  if (!f || f.gone) return;
  f.gone = true;
  const l = Math.hypot(dirx, diry) || 1, dx = dirx / l, dy = diry / l;
  const m = META.fruit[SPRITE(f.id)] || {}, col = m.juice || "#fff";
  if (state.skip || REDUCED || PLAIN.has(f.id)) style = "half";
  if (PHONE && (style === "wedges" || style === "chop")) style = "quarters";   // (fewer pieces on a phone)
  const iai = style === "iai", hold = iai ? .3 + Math.random() * .08 : 0;
  const rot = Math.atan2(dy, dx) - Math.PI / 2;    // the sprites' cut line (their local y) along the stroke
  const pair = [];
  if (m.clips && m.clips.openR) for (const s of [1, -1]) {
    // the right half (local +x) goes off to the stroke's right, the left half to its left; an iai cut's halves also
    // slide along the cut, the upper one off the lower
    const ox = dy * s, oy = -dx * s, v = S * (2.4 + Math.random() * .9) * (iai ? 1.15 : 1), vs = 4.5 + Math.random() * 3;
    const shear = iai ? s * S * 1.3 : 0;
    const vx = f.vx * .5 + ox * v + dx * (90 + shear), vy = f.vy * .55 + oy * v - 120 + dy * shear;
    const p = { id: f.id, half: true, side: s > 0 ? "openR" : "openL", age: 0, vt: 1500, g: f.g, x: f.x, y: f.y,
                vx: iai ? 0 : vx, vy: iai ? 0 : vy, gvx: vx, gvy: vy,
                rot, vr: 0, vr0: s * (2 + Math.random() * 3), spin: -vs * OPEN_T, vs, size: f.size,
                hold, hold0: hold, cdx: dx, cdy: dy, sgn: s, col, seam: iai && s > 0,
                split: SPLIT_N[style] ? { kind: style, at: OPEN_T + .03 + Math.random() * .06 } : null };
    world.pieces.push(p); pair.push(p);
  }
  const burst = () => {
    juice(f.x, f.y, col, iai ? 26 : 22, (f.id === "JM" ? 2 : 1) * (iai ? 1.25 : 1), dx, dy, f.id, f.vx, f.vy);
    FX.cut(f, dx, dy);                       // beads, chunks, seeds, sparkles; a special fruit's burst
    SFX.squish(f.id);
    // (the juice that flew at the camera and stuck to the glass is gone: owner, 2026-12-17)
  };
  world.cuts.push({ x: f.x, y: f.y, ang: Math.atan2(dy, dx), len: f.size * (iai ? .75 : .6), col, age: 0, dur: iai ? .32 : .22 });
  if (iai && pair.length) {
    juiceDrops(f.x, f.y, col, 5, .45, dx, dy, f.id);   // a thin spray as the blade passes; the rest when it comes apart
    pair[0].onGo = () => { burst(); FX.glowFlash(f.x, f.y, col, f.size * 2.4, .3, .55); };
  } else burst();
}
// The pieces a split half becomes, in the half's own frame (its flesh disc centred on 0,0, radius rd): a clip
// polygon, its centre of mass (where it is drawn from), and the new cut edges (each a wet line). n=2/3 sectors cut
// through the centre (quarters / wedges); chop: three parallel strips.
function splitShapes(kind, rd, a0) {
  const B = rd * 1.9, out = [];
  if (kind === "chop") {
    const a = rd * .3, h = Math.sqrt(rd * rd - a * a), c = Math.cos(a0), s = Math.sin(a0);
    const P = (u, v) => [u * c - v * s, u * s + v * c];
    for (const [u0, u1, uc] of [[-B, -a, -(a + (rd - a) * .42)], [-a, a, 0], [a, B, a + (rd - a) * .42]]) {
      const edges = [];
      for (const u of [u0, u1]) if (Math.abs(u) < B) edges.push([...P(u, -h), ...P(u, h)]);
      out.push({ poly: [P(u0, -B), P(u1, -B), P(u1, B), P(u0, B)], c: P(uc, 0), edges });
    }
    return out;
  }
  const n = kind === "wedges" ? 3 : 2, span = Math.PI * 2 / n, d = 4 * rd * Math.sin(span / 2) / (3 * span);
  for (let i = 0; i < n; i++) {
    const s0 = a0 + i * span, s1 = s0 + span, poly = [[0, 0]];
    for (let j = 0; j <= 3; j++) { const a = s0 + span * j / 3; poly.push([Math.cos(a) * B, Math.sin(a) * B]); }
    const mid = (s0 + s1) / 2;
    out.push({ poly, c: [Math.cos(mid) * d, Math.sin(mid) * d],
               edges: [s0, s1].map(a => [0, 0, Math.cos(a) * rd, Math.sin(a) * rd]) });
  }
  return out;
}
function splitPiece(p, born) {
  p.dead = true;
  const rd = p.size * .41, a0 = Math.random() * Math.PI, c = Math.cos(p.rot), s = Math.sin(p.rot);
  const dark = shade(p.col, -.5);
  for (const sh of splitShapes(p.split.kind, rd, a0)) {
    const wx = sh.c[0] * c - sh.c[1] * s, wy = sh.c[0] * s + sh.c[1] * c, dl = Math.hypot(wx, wy) || 1;
    const v = S * (1.3 + Math.random() * .8);
    born.push({ id: p.id, half: true, sub: true, side: p.side, age: OPEN_T + .01, vt: 1500, g: p.g, x: p.x + wx, y: p.y + wy,
                vx: p.vx * .7 + wx / dl * v, vy: p.vy * .7 + wy / dl * v - S * .5, rot: p.rot, vr: p.vr * .5 + (Math.random() - .5) * 9,
                spin: p.spin, vs: p.vs * .6, size: p.size, poly: sh.poly, cx: sh.c[0], cy: sh.c[1], edges: sh.edges, col: p.col, dark });
  }
  // the second stroke: a quick flick of the blade across each new cut, a flash, a little juice
  const cuts = p.split.kind === "chop" ? [a0 + Math.PI / 2] : p.split.kind === "wedges" ? [a0, a0 + Math.PI * 2 / 3] : [a0];
  for (const a of cuts) {
    const wa = a + p.rot, ux = Math.cos(wa), uy = Math.sin(wa), R = p.size * .62;
    world.blades.push({ x0: p.x - ux * R, y0: p.y - uy * R, x1: p.x + ux * R, y1: p.y + uy * R, cx: p.x, cy: p.y, path: null, dur: .08, age: 0, glow: "#dff4ff", w: 6 });
    world.cuts.push({ x: p.x, y: p.y, ang: wa, len: p.size * .45, col: p.col, age: 0, dur: .18 });
    juiceDrops(p.x, p.y, p.col, 7, .55, ux, uy, p.id);
  }
  SFX.chop();
}
// a split piece: the half's flesh face clipped to its shape, a wet line along each new cut
function drawSub(p) {
  g.save();
  g.translate(p.x, p.y); g.rotate(p.rot); g.translate(-p.cx, -p.cy);
  g.beginPath(); g.moveTo(p.poly[0][0], p.poly[0][1]); for (const q of p.poly) g.lineTo(q[0], q[1]); g.closePath();
  g.clip();
  drawFruit(g, p.id, "wob", p.spin, 0, 0, p.size, 0, 1, p.side === "openL");
  const lw = Math.max(1, p.size * .016);
  g.lineCap = "round";
  for (const [x0, y0, x1, y1] of p.edges) {
    g.globalAlpha = .6; g.strokeStyle = p.dark; g.lineWidth = lw * 1.6;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.globalAlpha = .55; g.strokeStyle = "#fff"; g.lineWidth = lw * .6;   // the wet glint beside it
    g.beginPath(); g.moveTo(x0 - lw, y0 - lw); g.lineTo(x1 - lw, y1 - lw); g.stroke();
  }
  g.restore();
}
// A line's cut style, from its own cells, count and fruit (no randomness: a replay cuts the same way). Heavy lines
// (4 of a kind, watermelon, pineapple) get the showier cuts.
function lineStyle(e, w, idx) {
  let h = 2166136261;
  const last = w.cells[w.cells.length - 1];
  for (const v of [e.n || 0, idx, w.count, w.cells[0][0], w.cells[0][1], last[0], last[1], w.sym.charCodeAt(0), w.sym.charCodeAt(1) || 0])
    h = Math.imul(h ^ v, 16777619);
  const u = ((h >>> 0) % 1000) / 1000;
  if (w.count >= 4 || w.sym === "H1" || w.sym === "H2") return u < .4 ? "iai" : u < .7 ? "wedges" : "quarters";
  return u < .4 ? "half" : u < .65 ? "quarters" : u < .82 ? "chop" : "wedges";
}

async function swipe(x0, y0, x1, y1, ms, glow = "#7fd4ff", w = 14, path = null) {
  // bow the stroke a little to one side, like a wrist flick
  const bow = (Math.random() < .5 ? -1 : 1) * Math.hypot(x1 - x0, y1 - y0) * (.06 + Math.random() * .06);
  const nl = Math.hypot(x1 - x0, y1 - y0) || 1;
  const cx = (x0 + x1) / 2 - (y1 - y0) / nl * bow, cy = (y0 + y1) / 2 + (x1 - x0) / nl * bow;
  const b = { x0, y0, x1, y1, cx, cy, path, dur: ms / 1000, age: 0, glow, w };
  world.blades.push(b);
  SFX.swoosh();
  await sleep(ms);
}

/* slash a line of cells: the blade enters before the first and leaves after the last */
async function slashLine(cells, glow, style = "half") {
  const fr = cells.map(([r, c]) => world.fruit.find(o => o.r === r && o.c === c && !o.gone && o.wave === curWave));
  const ms = 100 + 20 * cells.length;
  // aim where each fruit will be when the blade reaches it (they keep falling while it travels)
  // (the blade runs in real time; in slow motion the fruit only move timeScale as far meanwhile - and if time is
  // still easing towards its target, about half way between the two)
  const tsAim = tsc.k < 1 ? (timeScale + tsc.to) / 2 : timeScale;
  const at = (i, t) => (t *= tsAim, fr[i] ? { x: fr[i].x + fr[i].vx * t, y: fr[i].y + fr[i].vy * t + .5 * (fr[i].g || G) * t * t } : cell(...cells[i]));
  let pts = cells.map((_, i) => at(i, 0));
  for (let pass = 0; pass < 2; pass++) {
    const a = pts[0], b = pts[pts.length - 1], len = Math.hypot(b.x - a.x, b.y - a.y) + S * 1.6;
    pts = cells.map((_, i) => at(i, ((Math.hypot(pts[i].x - a.x, pts[i].y - a.y) + S * .8) / len) * ms / 1000));
  }
  const a = pts[0], b = pts[pts.length - 1];
  const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  const x0 = a.x - ux * S * .8, y0 = a.y - uy * S * .8, x1 = b.x + ux * S * .8, y1 = b.y + uy * S * .8;
  const blade = swipe(x0, y0, x1, y1, ms, glow, 14, [[x0, y0], ...pts.map(q => [q.x, q.y]), [x1, y1]]);
  // the blade's tip reaches the i-th fruit at its point on the curve: (i + 1) / (points - 1) of the stroke
  const segs = pts.length + 1;
  pts.forEach((p, i) => {
    const prev = i ? pts[i - 1] : { x: x0, y: y0 }, nx = pts[i + 1] || { x: x1, y: y1 };
    later((i + 1) / segs * ms, () => slice(fr[i], nx.x - prev.x, nx.y - prev.y, style));   // (on the blade's own clock)
  });
  await blade;
}
