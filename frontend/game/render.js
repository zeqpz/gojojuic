/* Juice Dojo - the marquee bulbs, the petals, the frame loop and its governor, physics, and drawing the fx canvas (part of the game split from game.js; see game/core.js). */
"use strict";

/* ---------------------------------------------------------------- marquee bulbs */
// The casino hall's beam of bulbs chases like an old fruit machine's (owner, 2026-11-18: "the old 2000s fruit
// feel"): one soft light on each bulb painted in the art (assets/scene/casino.json, found by tools/pack_casino.py),
// placed through the same cover / centre-top fit as the wall, every third one lit in turn; faster while a win
// counts up and in the frenzy (CSS). Only their opacity animates, so it costs the compositor nothing to speak of.
let BULBS = null;
function placeBulbs() {
  const box = $("bulbs");
  if (!box || !BULBS) return;
  const tall = innerHeight > innerWidth, m = BULBS[tall ? "casino_tall" : "casino"];
  if (!m) return;
  const vw = innerWidth, vh = innerHeight, k = Math.max(vw / m.w, vh / m.h), ox = (vw - m.w * k) / 2;
  if (box.children.length !== m.bulbs.length) {
    box.innerHTML = "";
    m.bulbs.forEach((b, i) => { const el = document.createElement("i"); el.style.animationDelay = `${-(i % 3) * .44}s`; box.appendChild(el); });
  }
  m.bulbs.forEach(([fx, fy, fr], i) => {
    const el = box.children[i], d = fr * m.w * k * 10;
    Object.assign(el.style, { left: `${ox + fx * m.w * k}px`, top: `${fy * m.h * k}px`, width: `${d}px`, height: `${d}px` });
  });
}
fetch("assets/scene/casino.json").then(r => r.json()).then(j => { BULBS = j; placeBulbs(); }).catch(() => {});
addEventListener("resize", placeBulbs);
let winLights = 0;
function bulbsWin(ms = 2200) {               // the chase speeds up while a win comes in
  document.body.classList.add("winning");
  clearTimeout(winLights); winLights = setTimeout(() => document.body.classList.remove("winning"), ms);
}

/* ---------------------------------------------------------------- petals */
// Cherry blossom petals drifting down the dojo wall (on #petals inside #bg, so the camera carries them).
// They run on the scene's clock, so a slow-motion close-up slows them too. Cheap: 1x resolution, ~30 petals.
const petals = { cv: null, g: null, list: [], w: 0, h: 0 };
function petalsUpdate(dt) {
  if (!petals.cv) {
    petals.cv = $("petals"); if (!petals.cv) return;
    petals.g = petals.cv.getContext("2d");
  }
  if (petals.w !== W || petals.h !== H) { petals.w = petals.cv.width = W; petals.h = petals.cv.height = H; }
  const L = petals.list, n = Math.round(Math.min(34, 14 + W * H / 90000));
  const spawn = top => ({ x: Math.random() * W * 1.2 - W * .1, y: top ? -20 - Math.random() * 40 : Math.random() * H,
                          r: 5 + Math.random() * 6, vy: 28 + Math.random() * 34, sway: 20 + Math.random() * 40,
                          ph: Math.random() * 6.3, fs: 1.2 + Math.random() * 1.6, rot: Math.random() * 6.3, vr: (Math.random() - .5) * 2,
                          hue: Math.random() < .25 ? "#fff0f4" : Math.random() < .5 ? "#ffb8cc" : "#ff9fbb" });
  while (L.length < n) L.push(spawn(L.length > n / 2));
  const g2 = petals.g;
  g2.clearRect(0, 0, W, H);
  for (let i = L.length - 1; i >= 0; i--) {
    const p = L[i];
    p.ph += p.fs * dt; p.rot += p.vr * dt;
    p.y += p.vy * dt; p.x += (Math.cos(p.ph) * p.sway + 14) * dt;           // a light breeze from the left
    if (p.y > H + 20 || p.x > W + 40) { L[i] = spawn(true); continue; }
    const flip = Math.cos(p.ph * 1.3);                                      // tumbling: it narrows as it turns
    g2.save(); g2.translate(p.x, p.y); g2.rotate(p.rot); g2.scale(1, .35 + .65 * Math.abs(flip));
    g2.fillStyle = p.hue; g2.globalAlpha = .9;
    g2.beginPath(); g2.moveTo(0, -p.r); g2.quadraticCurveTo(p.r * .95, -p.r * .2, 0, p.r); g2.quadraticCurveTo(-p.r * .95, -p.r * .2, 0, -p.r); g2.fill();
    g2.strokeStyle = "rgba(150,40,70,.55)"; g2.lineWidth = 1; g2.stroke();  // the cartoon outline
    g2.restore();
  }
}

let last = performance.now();
let frameErr = "";
// The governor (lag pass 2, 2026-12-17): a slow average of the frame time; while it runs long (a slow laptop, a busy
// machine) the FX kit makes fewer loose particles, and it eases back up once frames are quick again. The picture's
// beats - cuts, rings, flashes, the camera - are untouched: only the dust thins out.
const gov = { avg: 1 / 60, q: 1 };
function govern(rdt) {
  if (document.hidden || rdt <= 0 || rdt >= .05) return;          // (a stalled or hidden frame says nothing)
  gov.avg += (rdt - gov.avg) * .05;
  const want = gov.avg > 1 / 30 ? .45 : gov.avg > 1 / 42 ? .7 : 1;
  const q = gov.q + (want - gov.q) * (want < gov.q ? .08 : .01);    // (down quickly, up slowly)
  if (Math.abs(q - gov.q) > .005) { gov.q = q; FX.setQuality(q); }
}
function frame(now) {
  // The next frame is asked for FIRST: the round's whole script waits on this loop now, so nothing thrown below may
  // ever stop it. (Before, one failed draw - a sprite that did not load - ended the loop for good: the picture froze
  // in whatever slow motion it was in.) A failing frame is logged once per kind of error and the canvas put right.
  requestAnimationFrame(frame);
  const rdt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  govern(rdt);
  flowStep(rdt);                              // the script's holds, then where time is heading, then the world
  timeStep(rdt);
  const dt = rdt * timeScale * speed() * (now < freezeUntil ? .04 : 1);
  simClock += dt;
  for (let i = simWaiters.length - 1; i >= 0; i--) if (simClock >= simWaiters[i].t) { simWaiters[i].res(); simWaiters.splice(i, 1); }
  try {
    step(dt, rdt);
    camUpdate(rdt);
    draw(rdt);   // (draw takes the real frame time: the bomb's swell and the lock flares run in real time)
  } catch (err) {
    const msg = String(err && err.message || err);
    if (msg !== frameErr) { frameErr = msg; console.error(err); }
    for (let i = 0; i < 24; i++) { g.restore(); gs.restore(); }   // (whatever save() the failed draw left open)
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  }
}

// Every body falls the same way: gravity, and quadratic air drag that settles it at its own terminal
// speed (vt). A wave's fruit start at that speed above the screen, so they enter already falling, keep
// their 4x4 shape through the board (their vt differ by a few %), then gravity takes over below it.
const G = 2600;
// The catch (owner, 2026-12-03): a formation with something to cut brakes onto its cells. Each fruit starts braking
// once it is as far above its cell (cy) as the brake will carry it, so it comes to rest on the cell, then sinks on
// at CATCH_V (times the wave's pace) until it is released.
const CATCH_V = 140, CATCH_R = 9;
// the catch has weight (visual pass, 2026-12-13): each fruit gives a little as it is stopped, then settles - a small
// swell and a decaying wobble (fruitScale), in real time so it reads the same in slow motion
function catchKick(f) {
  if (!state.skip && !REDUCED && f.kickT == null) { f.swellTarget = 1; f.kickT = performance.now() / 1000; f.kickA = .07; }
}
// a critically damped spring of one axis onto a target moving at tv, solved exactly over dt (steady at any step size;
// a drift of 80 px/s carries it ~3 px past before it settles - no overshoot to speak of, no sliding on)
function springTo(f, k, vk, tgt, tv, dt, W0 = 9) {
  const e0 = f[k] - tgt, v0 = f[vk] - tv, q = Math.exp(-W0 * dt), b = v0 + W0 * e0;
  f[k] = tgt + tv * dt + (e0 + b * dt) * q; f[vk] = tv + (v0 - W0 * b * dt) * q;
}
// A caught tossed fruit (waves.js TOSS_C) is held in formation: the formation sinks on as one (from rest at the top of
// the arcs to CATCH_V), and each fruit is sprung onto its place in it on both axes - the little sideways drift a throw
// still has at the top of its arc, or a knock from a flying half, is taken up and it settles back in line.
function holdStep(f, dt) {
  const hv = state.skip ? f.hv * .12 : f.hv, q = Math.exp(-CATCH_R * dt), iv0 = f.ivy;
  springTo(f, "x", "vx", f.hx, 0, dt);
  springTo(f, "y", "vy", f.iy, iv0, dt);
  f.iy += hv * dt + (iv0 - hv) * (1 - q) / CATCH_R; f.ivy = hv + (iv0 - hv) * q;
  f.vr += f.vx * .004 * dt; f.rot += f.vr * dt; f.spin += f.vs * dt; f.vr *= Math.max(0, 1 - .35 * dt);
  if (f.wobA) f.ph += f.wobF * dt;
}
function catchStep(f, dt) {
  if (f.cy == null || f.rel || f.tossed) return;     // (a tossed one is caught as it arrives: tossStep, holdStep)
  // (skip pressed while a formation is held: time runs fast again, so the hold sinks that much slower - the fruit stay
  // on their cells for the cuts that are still to come instead of sliding off the board)
  const hv = state.skip ? f.hv * .12 : f.hv;
  if (!f.caught && f.y >= f.cy - Math.max(0, f.vy - hv) / CATCH_R) { f.caught = true; catchKick(f); }
  if (f.caught) {
    f.vy = hv + (f.vy - hv) * Math.exp(-CATCH_R * dt);
    // ...and it holds its column (2026-12-17): a knock from a flying half is sprung back onto the cell instead of
    // sliding on (springTo, from where it was before this step's free move - integrate ran just before)
    if (f.hx != null) { f.x -= f.vx * dt; springTo(f, "x", "vx", f.hx, 0, dt); }
  }
}
function integrate(b, dt) {
  const gg = b.g || G, k = gg / (b.vt * b.vt);
  b.vy += (gg - k * b.vy * Math.abs(b.vy)) * dt;
  b.vx -= k * .6 * b.vx * Math.abs(b.vx) * dt;
  b.x += b.vx * dt; b.y += b.vy * dt;
  b.vr += b.vx * .004 * dt;                 // drifting sideways makes it roll that way
  b.rot += b.vr * dt; b.spin += b.vs * dt;
  b.vr *= Math.max(0, 1 - .35 * dt);
  if (b.wobA) b.ph += b.wobF * dt;          // the air rocks it a little as it falls
}
// A tossed fruit on its way up to its cell (waves.js dropBoard, TOSS_C): its place is computed from its throw, not
// stepped, so it is on its cell to the pixel when it gets there. It turns, rocks and comes forward to full size as it
// rises; at the top of its arc it is handed to the ordinary physics (and the catch) with the speed it has there.
function tossStep(f, dt) {
  const o = f.toss, t = simClock - f.dropAt;
  tossAt(f, Math.min(t, o.T));
  f.vr += f.vx * .004 * dt; f.rot += f.vr * dt; f.spin += f.vs * dt; f.vr *= Math.max(0, 1 - .35 * dt);
  if (f.wobA) f.ph += f.wobF * dt;
  const u = Math.min(1, t / o.T);
  f.zs = 1 - (1 - f.z0) * (1 - u) * (1 - u);
  if (f.entering && f.y < H + f.size * .45) { f.entering = false; SFX.pop && SFX.pop(); }   // as it shows at the bottom edge
  if (t >= o.T) {                           // the top of its arc, on its cell
    f.mode = "fall"; f.toss = null; f.zs = 1; f.entering = false;
    const rem = t - o.T;
    if (f.cy != null) { f.caught = true; f.iy = f.y; f.ivy = 0; catchKick(f); if (rem > 0) holdStep(f, rem); }   // caught
    else if (rem > 0) integrate(f, rem);                                                                         // or over the top and away
  }
}
function step(dt, rdt) {
  // each wave has a ghost of its formation, falling with the formation's own physics: the cutting is timed off it
  for (const b of world.blocks) {
    const k = G / (b.vt * b.vt);
    b.vy += (G - k * b.vy * Math.abs(b.vy)) * dt;
    b.off += b.vy * dt;
    for (let i = b.waits.length - 1; i >= 0; i--) if (b.off >= b.waits[i].at) { b.waits[i].res(); b.waits.splice(i, 1); }
    if (b.off > S * 2.4) for (const f of b.fruits) releaseOne(f);   // anything still in formation well under the board goes now
    if (b.off > H + S * 6) b.state = "gone";
  }
  for (const f of world.fruit) {
    if (f.mode === "wait") {                  // out of sight until its own moment
      if (simClock < f.dropAt) continue;
      f.entering = true;                       // spawned out of the frame: it comes in, no pop-in scale
      if (f.toss) f.mode = "toss";             // thrown up from under the frame...
      else { f.mode = "fall"; f.x = f.x0; f.y = f.y0; f.vx = f.vx0; f.vy = f.v0; continue; }   // ...or dropped from above it
    }
    if (f.mode === "toss") { tossStep(f, dt); continue; }
    if (f.entering && f.y > -f.size * .45) {  // its sound when it first shows at the top edge
      f.entering = false;
      SFX.pop && SFX.pop();                    // (no ring as it comes in: owner, 2026-11-17)
    }
    if (f.popAge != null && f.popAge < 1) f.popAge += dt;
    if (f.mode === "held") { f.rot += f.vr * rdt; f.spin += f.vs * rdt; continue; }
    if (f.delay > 0) { f.delay -= dt; continue; }
    if (f.caught && f.tossed && !f.rel) { holdStep(f, dt); continue; }   // held in formation
    integrate(f, dt);
    catchStep(f, dt);
  }
  world.blocks = world.blocks.filter(b => b.state !== "gone");
  collide();
  world.fruit = world.fruit.filter(f => !f.gone && (f.mode === "held" || f.mode === "wait" || (f.y < H + S * 2 && f.y > -H * 3 && f.x > -S * 3 && f.x < W + S * 3)));
  const born = [];
  for (const p of world.pieces) {
    if (p.hold > 0) {                       // an iai cut: the halves hang together (real time), then let go
      p.hold -= rdt * speed();
      if (p.hold > 0) continue;
      p.hold = 0; p.vx = p.gvx; p.vy = p.gvy;
      if (p.onGo) { const go = p.onGo; p.onGo = null; go(); }
    }
    p.age = (p.age || 0) + dt;
    if (p.age < OPEN_T) p.vr = p.vr0 * (p.age / OPEN_T) ** 2;   // it opens out of the cut before it starts to roll
    integrate(p, dt);
    if (p.split && p.age >= p.split.at) splitPiece(p, born);   // a second stroke: quarters, wedges, strips
    if (!p.sub && !p.glint && p.age >= OPEN_T * .85) {         // the fresh flesh catches the light as it turns to face us
      p.glint = true;
      if (!PHONE && !REDUCED && Math.random() < .6) world.cuts.push({ star: true, x: p.x - p.size * .12, y: p.y - p.size * .14, ang: .8, len: p.size * .3, col: "#fff6dc", age: 0, dur: .3 });
    }
  }
  if (born.length) world.pieces.push(...born);
  world.pieces = world.pieces.filter(p => !p.dead && p.y < H + S * 2);
  for (const d of world.drops) {
    d.vy += G * .85 * dt; d.vx *= 1 - 1.2 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt;
    if (d.life <= 0 && d.juice && !d.spray && !d.landed) { d.landed = true; if (Math.random() < .5 && d.y < H) FX.dropStain(d); }
  }
  for (const d of world.drips) {
    d.t += rdt;
    if (d.t >= d.dur) {           // settled: bake it into the wall
      gs.save(); gs.globalAlpha = .82; gs.drawImage(d.img, d.x - d.w / 2, d.y, d.w, d.h); gs.restore();
      d.done = true;
    }
  }
  world.drips = world.drips.filter(d => !d.done);
  for (const b of world.bursts) b.t += dt;
  world.bursts = world.bursts.filter(b => b.t < b.dur);
  for (const b of world.booms) b.t += rdt * speed();
  world.booms = world.booms.filter(b => b.t < b.dur);
  for (const r of world.runs) {
    const step = Math.min(r.len - r.d, r.v * dt);
    if (step > 0) {
      gs.save(); gs.globalAlpha = .3; gs.fillStyle = r.col;
      const n = Math.max(1, Math.ceil(step / 2));
      for (let i = 1; i <= n; i++) {
        const d = r.d + step * i / n, wx = r.x + Math.sin(r.wob + d * .05) * r.w * .4;
        gs.beginPath(); gs.arc(wx, r.y + d, r.w * (.5 + .25 * (1 - d / r.len)), 0, Math.PI * 2); gs.fill();
      }
      gs.restore();
      r.d += step;
      r.v *= Math.max(0, 1 - .9 * dt);
    }
    if (r.d >= r.len - .5 || r.v < 4) {
      gs.save(); gs.globalAlpha = .38; gs.fillStyle = r.col;
      gs.beginPath(); gs.arc(r.x + Math.sin(r.wob + r.d * .05) * r.w * .4, r.y + r.d + r.w * .4, r.w * 1.05, 0, Math.PI * 2); gs.fill();
      gs.restore();
      r.done = true;
    }
  }
  world.runs = world.runs.filter(r => !r.done);
  for (const m of world.mists) m.age += dt;
  world.mists = world.mists.filter(m => m.age < m.dur);
  for (const c of world.cuts) c.age += rdt * speed();
  world.cuts = world.cuts.filter(c => c.age < c.dur);
  world.drops = world.drops.filter(d => d.life > 0 && d.y < H + 40);
  for (const b of world.blades) b.age += rdt * speed();
  world.blades = world.blades.filter(b => b.age < b.dur + 0.25);
  for (const p of world.pops) p.age += rdt * speed();
  world.pops = world.pops.filter(p => p.age < p.dur);
  for (const r of world.rings) r.age += rdt * speed();
  world.rings = world.rings.filter(r => r.age < r.dur);
  for (const s of world.shocks) s.age += rdt * speed();
  world.shocks = world.shocks.filter(s => s.age < s.dur);
  for (const c of world.chains) c.age += rdt * speed();
  world.chains = world.chains.filter(c => c.age < c.dur);
  grade.danger += (grade.dangerTo - grade.danger) * (1 - Math.exp(-rdt * 5));
  grade.kick = Math.max(0, grade.kick - rdt * 3.2);
  grade.warm = Math.max(0, grade.warm - rdt * .55);
  shake = Math.max(0, shake - rdt * 3.2);
  FX.update(dt, rdt);
  // juice stains on the wall fade slowly
  stainFade += rdt;
  if (stainFade > 0.5) {         // (lag pass, 2026-11-18: one full-canvas pass every half second, same fade rate)
    stainFade = 0;
    gs.save(); gs.globalCompositeOperation = "destination-out"; gs.fillStyle = state.frenzy ? "rgba(0,0,0,0.09)" : "rgba(0,0,0,0.058)"; gs.fillRect(0, 0, W, H); gs.restore();   // (faster in the frenzy: a cut every wave)
  }
}
let stainFade = 0;

// Whole fruit and halves are round bodies with mass (size squared; a half weighs less): any two that meet
// are eased apart (60% of the overlap a frame, so a stack never jitters) and bounce softly (restitution .28),
// and a glancing hit sets them spinning. A half joins in once it has opened.
function collide() {
  const list = [];
  for (const f of world.fruit) if (!f.gone && f.mode !== "held" && f.mode !== "wait" && f.mode !== "toss" && !(f.delay > 0) && f.y > -S * 1.5 && f.y < H + S) list.push([f, f.size * .4, f.size * f.size]);
  // the hanging bomb is a body too, one nothing can move: the fruit falling onto it roll off round it
  for (const f of world.fruit) if (f.id === "BOMB" && f.mode === "held" && !f.gone) list.push([f, f.size * .42 * (f.drawScale || 1), 1e9]);
  for (const p of world.pieces) if (p.y > -S && p.y < H + S && p.age > OPEN_T) list.push([p, p.size * (p.sub ? .17 : .3), p.size * p.size * (p.sub ? .12 : .4)]);
  for (let i = 0; i < list.length; i++) {
    const [a, ra, ma] = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const [b, rb, mb] = list[j];
      if (a.half && b.half) continue;
      // (two fruit of one formation on their way in pass by each other: the entrance brings them together on their
      // own cells, and a knock on the way would leave one off its cell at the catch)
      if (a.mode === "fall" && b.mode === "fall" && a.wave === b.wave && !a.rel && !b.rel) continue;
      const dx = b.x - a.x, dy = b.y - a.y, rr = ra + rb;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, overlap = rr - d;
      const wa = mb / (ma + mb), wb = ma / (ma + mb);
      a.x -= nx * overlap * wa * .6; a.y -= ny * overlap * wa * .6;
      b.x += nx * overlap * wb * .6; b.y += ny * overlap * wb * .6;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy, rel = rvx * nx + rvy * ny;
      if (rel >= 0) continue;
      const jimp = -(1.28) * rel / (1 / ma + 1 / mb);
      a.vx -= jimp / ma * nx; a.vy -= jimp / ma * ny;
      b.vx += jimp / mb * nx; b.vy += jimp / mb * ny;
      const tang = (rvx * -ny + rvy * nx) / S;     // a glancing hit spins them
      a.vr += tang * 1.1; b.vr -= tang * 1.1;
      if (-rel > 220 && !(a.half && b.half)) SFX.bump();
    }
  }
}

const MB_N = 2, MB_SHUTTER = .9 / 60;   // motion blur: trailing copies, and how much of a frame they cover
let mbK = 0;
// A fruit's drawn scale on top of its size (cinematic pass, 2026-12-03), all in real time so it reads the same in slow
// motion: `swell` eases towards `swellTarget` (the bomb grows a little on every tick and stays grown), a tick `kick`
// (a quick rise, then a decaying wobble: overshoot and settle), and `prime` (the last moment before it goes: it
// over-swells and trembles). A fruit that has none of these is drawn at 1. The FX kit reads it as f.drawScale.
function fruitScale(f, rdt, now) {
  if (f.swellTarget == null && f.kickT == null) return 1;
  if (f.swell == null) f.swell = 1;
  if (f.swellTarget != null) f.swell += (f.swellTarget - f.swell) * (1 - Math.exp(-rdt * 9));
  let s = f.swell;
  if (f.kickT != null) {
    const t = now - f.kickT;
    if (t < .06) s += f.kickA * Math.sin(t / .06 * Math.PI / 2);
    else if (t < 1.2) s += f.kickA * Math.exp(-(t - .06) * 8) * Math.cos((t - .06) * 18);
  }
  if (f.primeT0 != null) { const p = Math.min(1, (now - f.primeT0) / f.primeDur); s += .3 * p * p; f.prime = p; }
  return s;
}
function draw(rdt = 0) {
  mbK = MB_SHUTTER * timeScale * speed() * (performance.now() < freezeUntil ? .04 : 1);   // (the blur follows the world's real speed)
  const nowS = performance.now() / 1000;
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.clearRect(0, 0, W, H);
  if (shake > 0) {                          // a smooth rumble, not a jitter: two sine waves per axis (owner, 2026-12-04)
    const A = 12 * shake;
    g.translate(A * (.65 * Math.sin(nowS * 43) + .35 * Math.sin(nowS * 71 + 1.7)), A * (.65 * Math.sin(nowS * 49 + .6) + .35 * Math.sin(nowS * 61 + 2.9)));
  }
  camApply(g);
  FX.drawRoom(g);                           // warm bokeh and dust in the light, behind everything
  for (const r of world.rings) {                // rings of bent air (bubble rings, below): the bend, then the film
    const k = r.age / r.dur, rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - k) ** 3), f = (1 - k) ** 1.4 * r.a;
    drawWarp(r.x, r.y, rad, Math.max(S * .06, rad * .07) * (.6 + r.w / 20), .035, f * .9);
    drawBubble(r.x, r.y, rad, f * Math.min(1, .3 + r.w / 16), r.col);
  }
  drawShocks(false);                           // the shockwaves bend the wall here, behind the fruit
  // the wet stains and the drips running down are on the board, so they are clipped to its planks too
  FX.drawWet(g);                             // wet stains catching the light, drying; running drips' beads
  FX.drawMists(g, world.mists);              // a soft puff of juice where a fruit was cut
  FX.drawSplash(g);                          // the splash of juice itself (photographed), behind the fruit
  g.globalAlpha = 1;
  let seams = 0;
  for (const p of world.pieces) {      // the halves: opening out of the cut, then rocking as they roll away
    if (p.sub) { shadowAt(p.x + S * .06, p.y + S * .1, p.size * .24); drawSub(p); continue; }
    let px = p.x, py = p.y;
    if (p.hold > 0) {                  // an iai cut, hanging together: in its last moments the halves start to slide
      const u = 1 - p.hold / p.hold0, sl = u * u * u * p.size * .08 * p.sgn;
      px += p.cdx * sl; py += p.cdy * sl;
      if (p.seam) seams++;
      else { drawFruit(g, p.id, p.side, 0, px, py, p.size, p.rot); continue; }   // (one shadow for the pair)
    }
    shadowAt(px + S * .08, py + S * .13, p.size * .4);
    if (p.age < OPEN_T) drawFruit(g, p.id, p.side, p.age / OPEN_T, px, py, p.size, p.rot);
    else drawFruit(g, p.id, "wob", p.spin, px, py, p.size, p.rot, 1, p.side === "openL");
  }
  if (seams) {                         // the iai seam: white-hot along the cut, flickering, brighter as it gives
    g.save(); g.globalCompositeOperation = "lighter"; g.lineCap = "round";
    for (const p of world.pieces) {
      if (!(p.hold > 0 && p.seam)) continue;
      const u = 1 - p.hold / p.hold0, R = p.size * .52, fl = (.75 + .25 * Math.sin(nowS * 53)) * (.6 + .4 * u);
      for (const [col, w, a] of [[p.col, p.size * .12, .3], [p.col, p.size * .05, .65], ["#ffffff", p.size * .018, 1]]) {
        g.strokeStyle = col; g.lineWidth = w; g.globalAlpha = a * fl;
        g.beginPath(); g.moveTo(p.x - p.cdx * R, p.y - p.cdy * R); g.lineTo(p.x + p.cdx * R, p.y + p.cdy * R); g.stroke();
      }
    }
    g.restore();
  }
  for (const d of world.drips) {      // a drip unrolling down the wall: shown down to its creeping head
    const k = 1 - Math.pow(1 - Math.min(1, d.t / d.dur), 2.6), sh = d.h * k;
    if (sh < 1) continue;
    g.save(); g.globalAlpha = .82;
    g.drawImage(d.img, 0, 0, d.img.width, d.img.height * k, d.x - d.w / 2, d.y, d.w, sh);
    g.restore();
  }
  // soft shadows on the wall behind the fruit, offset down-right: they are in front of it
  for (const f of world.fruit) {
    if (f.delay > 0 || f.mode === "wait") continue;
    f.drawScale = fruitScale(f, rdt, nowS) * (f.zs || 1);
    shadowAt(f.x + S * .1, f.y + S * .16, f.size * .52 * f.drawScale);
  }
  for (const f of world.fruit) {
    if (f.delay > 0 || f.mode === "wait") continue;
    FX.auraBack(g, f);                       // a special fruit's halo, rays, light streak (fxkit.js)
    // the tumble (crossfaded frames), the air's rocking tilt, and the little pop as it comes out of the top
    const pk = f.popAge == null ? 1 : Math.min(1, f.popAge / .16), popS = pk >= 1 ? 1 : .35 + .65 * (1 + 2.2 * Math.pow(pk - 1, 3) + 1.2 * Math.pow(pk - 1, 2));
    const frot = f.rot + (f.wobA ? Math.sin(f.ph) * f.wobA : 0), ds = f.drawScale || 1;
    // the primed bomb trembles where it hangs
    const jx = f.prime ? (Math.random() - .5) * S * .035 * f.prime : 0, jy = f.prime ? (Math.random() - .5) * S * .035 * f.prime : 0;
    // motion blur (owner, 2026-11-18): faint copies trail the fruit along the distance it covers in one frame's
    // shutter (less in slow motion), tumble included, so a fast fall smears softly instead of stepping
    if (f.mode !== "held") {
      const gx = f.vx * mbK, gy = f.vy * mbK, gsn = (f.vs || 0) * mbK;
      if (gx * gx + gy * gy > 9) for (let i = MB_N; i >= 1; i--) {
        const u = i / MB_N;
        drawFruit(g, f.id, "whole", f.spin - gsn * u, f.x - gx * u, f.y - gy * u, f.size * popS * ds, frot, .3 * (1 - u) + .12, false, false);
      }
    }
    drawFruit(g, f.id, "whole", f.spin, f.x + jx, f.y + jy, f.size * popS * ds, frot);
    if (f.flareT != null) {                  // the line lock: the fruit lit from inside in its own juice colour
      const k = Math.max(0, 1 - (nowS - f.flareT) / .5);
      if (k > 0) { g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = .55 * k; const r = f.size * ds * .62;
        g.drawImage(FX.sprite.glow(f.flareCol), f.x - r, f.y - r, r * 2, r * 2); g.restore(); }
    }
    FX.auraFront(g, f);                      // its twinkles, crackling arcs, spitting fuse
    if (f.id.startsWith("PW")) badge(g, f.x, f.y + f.size * .05, "x" + f.id.slice(2), f.size * .42 * ds);
  }
  drawChains();                              // the line lock's light joining a paying line, before the blade
  for (const b of world.bursts) drawSheet(b, b.img, FXMETA[b.key], false);
  // juice in flight: glossy lit drops stretched along their flight (the bomb's embers as streaks)
  FX.drawDrops(g, world.drops);
  g.globalAlpha = 1;
  FX.drawParts(g);                           // juice beads, chunks, seeds, smoke; glitter, sparks, embers, frost
  // cut flashes: a hot line across the fruit along the stroke, and a four-point glint
  g.save(); g.globalCompositeOperation = "lighter";
  for (const c of world.cuts) {
    const k = c.age / c.dur, a = 1 - k, len = c.len * (.6 + .6 * k);
    g.globalAlpha = c.star ? Math.sin(Math.PI * k) : a;
    if (!c.star) {                           // (a glint on its own: just the star)
      g.strokeStyle = "#fff"; g.lineWidth = 5 * (1 - k) + 1;
      g.beginPath(); g.moveTo(c.x - Math.cos(c.ang) * len, c.y - Math.sin(c.ang) * len); g.lineTo(c.x + Math.cos(c.ang) * len, c.y + Math.sin(c.ang) * len); g.stroke();
    }
    FX.glint(g, c.x, c.y, c.len * .9 * (1 - k * .4), c.col, c.ang + Math.PI / 4);
  }
  g.restore();
  for (const b of world.blades) drawBlade(b);
  for (const b of world.booms) drawSheet(b, FXIMG.boom, FXMETA.boom, true);
  drawShocks(true);                          // the shockwaves' film (the blast's, the combo's), over the fireball
  FX.drawTop(g);                             // burst flares and rays, lightning
  for (const p of world.pops) drawPop(p);
  if (cam.cine > .01) {                      // the close-up's vignette, in screen space
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .3, W / 2, H / 2, Math.hypot(W, H) * .6);
    vg.addColorStop(0, "rgba(8,3,1,0)"); vg.addColorStop(1, `rgba(8,3,1,${(.6 * cam.cine).toFixed(3)})`);
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
  }
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  FX.drawFore(g, { x: cam.x || W / 2, y: cam.y || H / 2, z: cam.ze || 1 });   // the out-of-focus lights near the lens
  drawGrade();
}
// the danger vignette (red, breathing in on every bomb tick) and the warm afterglow of the blast, in screen space
function drawGrade() {
  const d = Math.min(1, grade.danger * .75 + grade.kick * .45), w = grade.warm;
  if (d < .01 && w < .01) return;
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  const R0 = Math.min(W, H) * .28, R1 = Math.hypot(W, H) * .62;
  if (d >= .01) {
    const vg = g.createRadialGradient(W / 2, H / 2, R0, W / 2, H / 2, R1);
    vg.addColorStop(0, "rgba(90,0,0,0)"); vg.addColorStop(.6, `rgba(120,6,0,${(.3 * d).toFixed(3)})`); vg.addColorStop(1, `rgba(70,0,0,${(.78 * d).toFixed(3)})`);
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
  }
  if (w >= .01) {
    g.save(); g.globalCompositeOperation = "lighter";
    const wg = g.createRadialGradient(W / 2, H * .45, 0, W / 2, H * .45, R1);
    wg.addColorStop(0, `rgba(255,150,60,${(.22 * w).toFixed(3)})`); wg.addColorStop(1, `rgba(255,90,20,${(.1 * w).toFixed(3)})`);
    g.fillStyle = wg; g.fillRect(0, 0, W, H); g.restore();
  }
}
// a shockwave: a bright front ring and, behind it, a dark band of pressure (the air pushed away from the blast)
const shock = (x, y, r1, dur = .55, col = "#fff2c8", r0 = S * .3, delay = 0) => {
  world.shocks.push({ x, y, r0, r1, dur, col, age: -delay });
};
// a shockwave: a stronger, wider bend of the wall behind the fruit (front false), its film over the fireball (true)
function drawShocks(front) {
  for (const s of world.shocks) {
    if (s.age < 0) continue;
    const k = s.age / s.dur, e = 1 - (1 - k) ** 3, r = s.r0 + (s.r1 - s.r0) * e, f = (1 - k) ** 1.5;
    if (front) drawBubble(s.x, s.y, r, f * .55, s.col);
    else drawWarp(s.x, s.y, r, Math.max(S * .1, r * .1), .06, f);
  }
}

/* ---------------------------------------------------------------- bubble rings */
// (owner, 2026-12-17: the rings - the bomb's ticks above all - read as flat CSS circles: "realistic, barely visible,
// with blur, like how light looks in a bubble: warped and transparent".) A ring is a wave of bent air now. drawWarp:
// a band of the wall behind it (and its stains) magnified a few percent about the ring's centre, so the wall swells
// outward under it - behind the fruit. drawBubble: a soft soap-film rim over that - pale colour wandering round it,
// a bright crescent of light up-left and a faint one down-right, its inner edge a shade dark. Nothing is stroked.
const BUB = new Map(), BUB_RIM = .74, BUB_W = .085;   // the rim's radius and half-width, in the sprite's half-size
function bubbleSprite(col = "#ffffff") {
  let c = BUB.get(col);
  if (c) return c;
  const N = PHONE ? 160 : 256, h = N / 2, raw = document.createElement("canvas");
  raw.width = raw.height = N;
  const x = raw.getContext("2d"), img = x.createImageData(N, N), d = img.data;
  const n = parseInt(col.slice(1, 7), 16), tr = (n >> 16 & 255) / 255, tg = (n >> 8 & 255) / 255, tb = (n & 255) / 255;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = (i + .5 - h) / h, dy = (j + .5 - h) / h, u = (Math.hypot(dx, dy) - BUB_RIM) / BUB_W;
    if (u < -3.4 || u > 3.4) continue;
    const a = Math.atan2(dy, dx);
    const ph = 1.9 * u + 1.6 * Math.sin(2 * a + .6) + .8 * Math.sin(5 * a - 1.1);   // the film's thickness, wandering
    const fr = .62 + .1 * Math.cos(2.2 * ph) + .2 * tr, fg = .62 + .1 * Math.cos(2.2 * ph - 2.1) + .2 * tg, fb = .62 + .1 * Math.cos(2.2 * ph - 4.2) + .2 * tb;
    const la = Math.cos(a + 2.36);                                                   // the light, from up-left
    const lf = .24 * Math.exp(-u * u * 1.5);
    const ls = .85 * (Math.pow(Math.max(0, la), 7) * Math.exp(-(u + .3) * (u + .3) * 2.5) + .3 * Math.pow(Math.max(0, -la), 12) * Math.exp(-(u - .4) * (u - .4) * 2.5));
    const aL = Math.min(1, lf + ls), aD = .2 * Math.exp(-(u + 1.6) * (u + 1.6) * 2.2), A = aL + aD * (1 - aL);
    if (A < .004) continue;
    const w = ls / Math.max(1e-4, lf + ls), k = (i + j * N) * 4, m = 255 * aL / A;
    d[k] = Math.min(255, (fr * (1 - w) + w) * m); d[k + 1] = Math.min(255, (fg * (1 - w) + w) * m); d[k + 2] = Math.min(255, (fb * (1 - w) + w) * m);
    d[k + 3] = 255 * A;
  }
  x.putImageData(img, 0, 0);
  c = document.createElement("canvas"); c.width = c.height = N;
  const y = c.getContext("2d");
  if ("filter" in y) y.filter = `blur(${(N / 160).toFixed(1)}px)`;               // (soft: never a crisp line)
  y.drawImage(raw, 0, 0);
  BUB.set(col, c);
  return c;
}
function drawBubble(x, y, r, a, col) {
  if (a <= .005 || r <= 1) return;
  const R = r / BUB_RIM;
  g.save(); g.globalAlpha = Math.min(1, a); g.drawImage(bubbleSprite(col), x - R, y - R, R * 2, R * 2); g.restore();
}
function drawWarp(x, y, r, band, m, a) {
  const src = typeof dof !== "undefined" && dof.sharp;
  if (!src || PHONE || REDUCED || a <= .01 || gov.q < .6 || r < 4) return;
  a *= Math.max(.25, Math.min(1, 5 * S / r));          // (a wide one fades: it reaches the lanterns, not in the copy)
  for (const [bw, mm, aa] of [[1, .55, .5], [.45, 1, .8]]) {   // a wide soft bend, then a stronger narrow core
    const ro = r + band * bw, ri = Math.max(0, r - band * bw), z = 1 + m * mm;
    g.save();
    g.beginPath(); g.arc(x, y, ro, 0, Math.PI * 2); g.arc(x, y, ri, 0, Math.PI * 2, true); g.clip();
    g.globalAlpha = a * aa;
    g.translate(x * (1 - z), y * (1 - z)); g.scale(z, z);
    g.drawImage(src, 0, 0, W, H);
    g.drawImage(stain, 0, 0, W, H);
    g.restore();
  }
}
// The line lock's chain: a cord of light from fruit to fruit of a paying line (following them as they drift), drawn
// out from the first to the last as each one flares, then fading as the blade comes through.
function drawChains() {
  if (!world.chains.length) return;
  g.save(); g.globalCompositeOperation = "lighter"; g.lineCap = g.lineJoin = "round";
  for (const c of world.chains) {
    const pts = c.fruit.filter(Boolean).map(f => [f.x, f.y]);
    if (pts.length < 2) continue;
    const grow = Math.min(1, c.age / c.reach), fade = c.age > c.hold ? Math.max(0, 1 - (c.age - c.hold) / .25) : 1;
    const n = (pts.length - 1) * grow, last = Math.floor(n), u = n - last;
    const path = pts.slice(0, last + 1);
    if (last < pts.length - 1) path.push([pts[last][0] + (pts[last + 1][0] - pts[last][0]) * u, pts[last][1] + (pts[last + 1][1] - pts[last][1]) * u]);
    for (const [col, w, a] of [[c.col, S * .16, .3], [c.col, S * .07, .6], ["#ffffff", S * .022, .95]]) {
      g.strokeStyle = col; g.lineWidth = w; g.globalAlpha = a * fade;
      g.beginPath(); g.moveTo(path[0][0], path[0][1]); for (const q of path) g.lineTo(q[0], q[1]); g.stroke();
    }
  }
  g.restore();
}

// one frame of an FX sheet (Blender renders packed by tools/pack_splash.py), sized, turned and faded
function drawSheet(b, img, m, glow) {
  if (!img || !m || !img.complete || !img.naturalWidth) return;   // (not loaded, or failed to: nothing to draw)
  const k = Math.min(.999, b.t / b.dur), f = Math.floor(k * m.frames), C = m.cell;
  const sy = Math.floor(f / m.cols) * C;
  g.save();
  g.translate(b.x, b.y); g.rotate(b.ang || 0);
  g.globalAlpha = b.alpha == null ? 1 : b.alpha;
  if (b.smoke && k > .4) g.globalAlpha *= 1 - Math.pow((k - .4) / .6, .8) * .85;   // the smoke thins to a haze, never a black blot
  if (glow && k < .35) {                 // the fireball's first frames light the scene up
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = .5 * (1 - k / .35);
    g.drawImage(img, (f % m.cols) * C, sy, C, C, -b.size * .6, -b.size * .6, b.size * 1.2, b.size * 1.2);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
  }
  g.drawImage(img, (f % m.cols) * C, sy, C, C, -b.size / 2, -b.size / 2, b.size, b.size);
  g.restore();
}
// Lettering drawn on the canvas comes from sprites (lag pass 2, 2026-12-17): a stroked and gradient-filled word was
// set again every frame for every pop and badge, the heaviest thing per pixel on the fx canvas. Each word is set once,
// at a generous size (it is drawn up to 1.2x, under a camera at up to 1.8x), and stamped scaled after that.
const letterCache = new Map();
function letterSprite(text, col, px0, kind) {
  const key = kind + "|" + text + "|" + col + "|" + px0;
  let sp = letterCache.get(key);
  if (sp) return sp;
  const R = Math.min(3, DPR * 1.6), px = px0 * R, font = `${px}px "Gang of Three", Fredoka, sans-serif`;
  const c = document.createElement("canvas"), x = c.getContext("2d");
  x.font = font;
  const tw = x.measureText(text).width, lw = px * (kind === "badge" ? .22 : .26), pad = lw + px * .12;
  c.width = Math.ceil(tw + pad * 2); c.height = Math.ceil(px * 1.3 + pad * 2);
  x.font = font; x.textAlign = "center"; x.textBaseline = "middle"; x.lineJoin = "round";
  x.translate(c.width / 2, c.height / 2);
  x.lineWidth = lw; x.strokeStyle = kind === "badge" ? "#140a04" : "#1a0b04"; x.strokeText(text, 0, 0);
  if (kind === "badge") x.fillStyle = "#fff";
  else {
    const gr = x.createLinearGradient(0, -px * .5, 0, px * .5);
    gr.addColorStop(0, "#ffffff"); gr.addColorStop(.45, col); gr.addColorStop(1, shade(col, -.35));
    x.fillStyle = gr;
  }
  x.fillText(text, 0, 0);
  sp = { c, w: c.width / R, h: c.height / R, tw: tw / R };
  if (letterCache.size > 160) letterCache.delete(letterCache.keys().next().value);
  letterCache.set(key, sp);
  return sp;
}
function badge(ctx, x, y, text, px) {
  const sp = letterSprite(text, "#fff", 48, "badge"), k = px / 48;
  ctx.drawImage(sp.c, x - sp.w * k / 2, y - sp.h * k / 2, sp.w * k, sp.h * k);
}

function drawBlade(b) {
  // a katana stroke: a slightly curved arc (quadratic, bowed to one side), drawn from its fading tail to its
  // head as a ribbon that tapers to nothing at the tail - a cool outer glow added on top, a white-hot core
  const k = Math.min(1, b.age / b.dur), fade = b.age > b.dur ? Math.max(0, 1 - (b.age - b.dur) / .25) : 1;
  const head = k, tail = Math.max(0, k - .7);
  const P = b.path ? t => {               // a Catmull-Rom curve through every fruit of the line
    const q = b.path, n = q.length - 1, f = Math.min(n - 1e-6, Math.max(0, t * n)), i = Math.floor(f), u = f - i;
    const p0 = q[Math.max(0, i - 1)], p1 = q[i], p2 = q[i + 1], p3 = q[Math.min(n, i + 2)];
    const cr = (a0, a1, a2, a3) => .5 * (2 * a1 + (-a0 + a2) * u + (2 * a0 - 5 * a1 + 4 * a2 - a3) * u * u + (-a0 + 3 * a1 - 3 * a2 + a3) * u * u * u);
    return [cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])];
  } : t => {
    const u = 1 - t;
    return [u * u * b.x0 + 2 * u * t * b.cx + t * t * b.x1, u * u * b.y0 + 2 * u * t * b.cy + t * t * b.y1];
  };
  const N = 18, pts = [];
  const along = (h, t) => { pts.length = 0; for (let i = 0; i <= N; i++) pts.push(P(t + (h - t) * i / N)); };
  const ribbon = (w) => {
    const L = [], R = [];
    for (let i = 0; i <= N; i++) {
      const [x, y] = pts[i], [x2, y2] = pts[Math.min(N, i + 1)], [x1, y1] = pts[Math.max(0, i - 1)];
      let nx = -(y2 - y1), ny = x2 - x1; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
      const ww = w * Math.sin(Math.PI * Math.min(1, i / N * 1.08)) ** .7 * (i === N ? .4 : 1);
      L.push([x + nx * ww / 2, y + ny * ww / 2]); R.push([x - nx * ww / 2, y - ny * ww / 2]);
    }
    g.beginPath(); g.moveTo(...L[0]);
    for (const q of L) g.lineTo(...q);
    for (let i = R.length - 1; i >= 0; i--) g.lineTo(...R[i]);
    g.closePath(); g.fill();
  };
  // its afterimage first (owner, 2026-12-04: more detail): the same stroke a beat behind, wider and faint
  if (k < 1 && head > .14 && !REDUCED) {
    along(head - .12, Math.max(0, tail - .12));
    g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = .16 * fade; g.fillStyle = b.glow;
    ribbon(b.w * 2.4); g.restore();
  }
  along(head, tail);
  g.save();
  g.globalCompositeOperation = "lighter";
  g.globalAlpha = .45 * fade; g.fillStyle = b.glow; ribbon(b.w * 3.2);
  g.globalAlpha = .7 * fade; ribbon(b.w * 1.7);
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = fade; g.fillStyle = "#fff"; ribbon(b.w * .8);
  // a spark at the tip while it moves
  if (k < 1) {
    const [hx, hy] = pts[N];
    g.globalCompositeOperation = "lighter"; g.globalAlpha = fade;
    FX.bladeHead(g, b, hx, hy);
  }
  g.restore();
}

function drawPop(p) {
  const k = p.age / p.dur;
  const s = k < .15 ? .5 + k / .15 * .7 : 1.2 - Math.min(.2, (k - .15) * .6);
  g.save();
  g.globalAlpha = k > .7 ? 1 - (k - .7) / .3 : 1;
  g.translate(p.x, p.y - p.rise * k);
  g.scale(s, s);
  const sp = p.sp || (p.sp = letterSprite(p.text, p.col, Math.round(p.px), "pop")), tw = sp.tw;
  g.save(); g.globalAlpha *= .5; FX.textGlow(g, "#000000", tw * 1.35 + p.px * 1.2, p.px * 2.1); g.restore();   // (a soft dark pool: it reads over juice and sparks)
  g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha *= .38;
  FX.textGlow(g, p.col, tw * 1.4 + p.px, p.px * 2.3);
  g.restore();
  g.drawImage(sp.c, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
  g.restore();
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16), f = c => Math.max(0, Math.min(255, Math.round(c + (k < 0 ? c * k : (255 - c) * k))));
  return "#" + ((f(n >> 16) << 16) | (f((n >> 8) & 255) << 8) | f(n & 255)).toString(16).padStart(6, "0");
}
const pop = (x, y, text, col = "#fff", px = 34, dur = 1.1, rise = 50) => { world.pops.push({ x, y, text, col, px, dur, rise, age: 0 }); FX.sparkle(x, y, col, 8); };
const ring = (x, y, col, r0, r1, dur = .5, w = 8, a = 1) => world.rings.push({ x, y, col, r0, r1, dur, w, a, age: 0 });
