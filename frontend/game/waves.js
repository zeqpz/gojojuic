/* Juice Dojo - one wave: the drop and its entrances, the catch, power fruit, lines, stars, side fruit, bombs (part of the game split from game.js; see game/core.js). */
"use strict";

/* ---------------------------------------------------------------- a wave */
let curWave = 0;
const fruitAt = (fruits, r, c) => fruits.find(o => o.r === r && o.c === c);
// Every fruit of a wave is thrown up onto its own cell from under the bottom edge (the toss, below), so the 4x4
// comes together on the board at one moment (the cut). A bomb wave and a skipped round instead drop in from above
// as a block: each fruit's drop time solved backwards from its own fall time (fallTime), gravity with its own air
// drag. After the cut nothing is done to them: they fall and leave the screen one by one.
function fallTime(dy, v0, vt, g) {
  const k = g / (vt * vt), h = 1 / 240;
  let y = 0, v = v0, t = 0;
  while (y < dy && t < 6) { v += (g - k * v * Math.abs(v)) * h; y += v * h; t += h; }
  return t;
}
// The toss (owner, 2026-12-17: "instead of them unrealistically just getting pushed into the middle ... predict exactly
// where every fruit should come from for them to all be tossed differently from the sides slightly then all line up
// perfectly naturally with good trajectory predictions"). Every fruit is thrown up from just under the bottom edge, a
// little out to one side, on a true ballistic arc - gravity and a light air drag, nothing steering it - and the throw
// is solved backwards from where it has to be: the top of its arc is exactly its cell, at exactly the moment the
// formation lines up. Linear drag has a closed form, so where a fruit is at any moment is computed from its throw, not
// stepped (render.js tossStep): it gets there to the pixel at any frame rate, and the 4x4 is square as it hangs.
//   up/down (down +): v(t) = g/c + (v0 - g/c) e^-ct     y(t) = y0 + (g/c) t + (v0 - g/c) (1 - e^-ct) / c
//   sideways:         vx(t) = vx0 e^-kt                 x(t) = x0 + vx0 (1 - e^-kt) / k
// At the top of the arc v(T) = 0, so v0 = (g/c)(1 - e^cT), and the height it rises in T is (g/c)((e^cT - 1)/c - T):
// the flight time comes from how far below its cell it is thrown from (tossTime), the sideways throw from how far
// out it starts (it is still drifting a little that way at the top, as a real throw is; the catch takes that up).
// Each wave picks a pattern: `dx` is how far out to the side a fruit is thrown from, in cells; `w` (0..1) how soft
// its throw (a softer, floatier one goes up sooner and hangs longer), so they leave at different moments and still
// all arrive together. A bomb wave and a skipped round still drop in from above as a block.
const TOSS_C = .3, TOSS_K = 1.7;            // the air drag up/down and sideways (1/s)
const tossRise = (T, g, c) => (g / c) * ((Math.exp(c * T) - 1) / c - T);
function tossTime(h, g, c) {
  let lo = 0, hi = 8;
  for (let i = 0; i < 44; i++) { const m = (lo + hi) / 2; if (tossRise(m, g, c) < h) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
// where a tossed fruit is, and how it is moving, t seconds after it was thrown
function tossAt(f, t) {
  const o = f.toss, ec = Math.exp(-o.c * t), ek = Math.exp(-o.k * t), vi = o.g / o.c;
  f.x = o.x0 + o.vx0 * (1 - ek) / o.k; f.vx = o.vx0 * ek;
  f.y = o.y0 + vi * t + (o.vy0 - vi) * (1 - ec) / o.c; f.vy = vi + (o.vy0 - vi) * ec;
}
const ENTRANCES = [
  (r, c, R) => ({ w: R(), dx: (R() - .5) * 2.2 }),                                                    // scatter
  (r, c, R) => ({ w: Math.abs(c - 1.5) / 1.5, dx: (c - 1.5) * (.9 + R() * .3) }),                     // the outside first
  (r, c, R) => ({ w: 1 - Math.abs(c - 1.5) / 1.5, dx: (c - 1.5) * (.45 + R() * .25) }),               // the middle first
  (r, c, R, side) => ({ w: side > 0 ? c / 3 : (3 - c) / 3, dx: -side * (1 + R() * .5) }),              // a sweep in from one side
  (r, c, R, side) => ({ w: (side > 0 ? r + c : r + 3 - c) / 6, dx: (c - 1.5) * .6 }),                 // a diagonal
  (r, c, R) => ({ w: (r + c) % 2 ? 1 : 0, dx: ((r + c) % 2 ? 1 : -1) * (.6 + R() * .3) }),             // a checker, in two beats
  (r, c, R) => ({ w: (3 - r) / 3, dx: (r % 2 ? 1 : -1) * (.8 + R() * .3) }),                           // rows, crossing
];
function dropBoard(e, catchIt = false) {
  curWave++;
  // a frenzy no longer races (owner, 2026-12-17: "the bonus goes way to fast like its unwatchable"): the book's pace
  // climbs .025 a wave, which had the frenzy at 1.7x (gravity 2.9x) by wave 22 and every throw over in half a second.
  // Frenzy waves keep near the base game's pace, rising only a little over the run, so each throw can be followed.
  const pace = e.frenzy ? Math.min(1.12, 1 + (e.pace - 1) * .3) : Math.min(1.7, e.pace);
  const FALL = .95;  // overall fall speed: 10% slower (owner, 2026-11-18), then a touch quicker (2026-12-04: "slightly faster")
  const g = 720 * (H / 786) * pace * pace * FALL * FALL;   // a touch floaty: they fall a little slower than real   // so the bottom row is still on screen when the last fruit pops
  const jobs = (e.power || []).length + (e.wins || []).length + ((e.scatters || []).length >= 3 ? 1 : 0) + (e.bomb ? 2 : 0);
  const work = .1 + jobs * .08;
  const fruits = [];
  // The 4x4 comes together as one square formation (owner, 2026-12-03: "closer together and more in a square"): each
  // fruit is tossed so the top of its arc is its own cell at the cut (conv: see TOSS_C). A bomb wave or a skipped
  // round instead comes down as a block, every fruit spawned one fall-length above its cell, its drop time solved
  // backwards. Once released they fall at their own speeds. A wave with something to cut is caught (catchIt): a tossed
  // fruit is caught at the top of its arc and held in formation (render.js holdStep), which sinks on slowly (CATCH_V)
  // while it is played, until releaseBoard() lets it go.
  const reach = GY + 3.5 * S + S * .9 + S * .75 * 1.25;   // one fall-length: the bottom row from just above the frame
  const conv = !state.skip && !e.bomb && !REDUCED;
  const R = Math.random, ent = ENTRANCES[Math.floor(R() * ENTRANCES.length)], side = R() < .5 ? -1 : 1;
  // the throw's pull: strong enough that the top row (the highest climb) gets there in tTop
  const tTop = (e.frenzy ? 1.1 : 1.05) / pace, c0 = TOSS_C;
  const gT = (H + S * .95 - cell(0, 0).y) * c0 / ((Math.exp(c0 * tTop) - 1) / c0 - tTop);
  for (let r = 3; r >= 0; r--) {
    const rowJ = (Math.random() - .5) * S * .03;            // the row as a whole sags or leads a touch
    for (const c of [0, 1, 2, 3]) {
      const id = e.board[r][c], p = cell(r, c), size = S * (SIZE[id] || 1) * FRUIT_SCALE;
      const light = (SIZE[id] || 1) < .95;
      const ty = p.y + rowJ + (Math.random() - .5) * S * .04;
      const f = { id, r, c, wave: curWave, mode: "wait", g,
                  vt: 1000 * pace * FALL * (.99 + Math.random() * .02),
                  vtOwn: 1000 * Math.sqrt(SIZE[id] || 1) * pace * FALL * (.98 + Math.random() * .04),
                  dropAt: 0, ty,
                  x0: p.x + (Math.random() - .5) * S * .03, y0: ty - reach,
                  vx0: (Math.random() - .5) * 12 * FALL, v0: (125 + Math.random() * 10) * pace * FALL,
                  cy: catchIt ? ty : null, hv: CATCH_V * pace * FALL,
                  x: p.x, y: -S * 3, vx: 0, vy: 0,
                  // a calmer tumble (owner, 2026-11-18: the spin was hard on the eyes): slower turns, less rocking
                  rot: (Math.random() - .5) * .3, vr: (Math.random() - .5) * 1.1, spin: Math.random() * 7,
                  vs: (Math.random() < .5 ? -1 : 1) * (.9 + Math.random() * 1.3),
                  ph: Math.random() * 6.3, wobA: (light ? .07 : .035) * (.7 + Math.random() * .6), wobF: 2.2 + Math.random() * 1.4,
                  size, delay: 0,
                  glow: id === "SC" ? "#ffd84a" : id === "BOMB" ? "#ff3b2b" : id === "FRZ" ? "#c8f0ff" : null };
      if (id.startsWith("PW")) f.glow = { PW2: "#5ab4ff", PW3: "#c56bff", PW5: "#ff6a3a", PW10: "#ffd700" }[id];
      f.hx = f.x0;                                         // its column: where a caught fruit is held (catchStep)
      if (conv) {                                          // thrown up onto its cell (see TOSS_C above)
        const o = ent(r, c, R, side), w = Math.max(0, Math.min(1, o.w * .85 + R() * .15));
        const gi = gT * (1.12 - .24 * w) * (.97 + R() * .06), ci = c0 * (.8 + R() * .4), ki = TOSS_K * (.9 + R() * .2);
        const y0 = H + size * .62 + S * .12, T = tossTime(y0 - ty, gi, ci);   // from just out of sight under the frame
        // out to the side by the pattern - but no further than leaves it drifting at most ~0.6 cells/s at the top: a
        // short, low throw (the bottom rows) goes up almost straight, a long one can come in from well out to the side
        const lim = .6 * S * (Math.exp(ki * T) - 1) / ki, dxp = Math.max(-lim, Math.min(lim, o.dx * S * 1.35));
        const x0 = Math.max(-size * .3, Math.min(W + size * .3, f.x0 + dxp));
        f.toss = { T, g: gi, c: ci, k: ki, x0, y0, vx0: (f.x0 - x0) * ki / (1 - Math.exp(-ki * T)), vy0: (gi / ci) * (1 - Math.exp(ci * T)) };
        f.tossed = true; f.g = gi;                        // (over the top it falls under the same pull it was thrown against)
        f.need = T;
        f.z0 = .8 + R() * .08 - w * .06;                  // (thrown from nearer the floor: it comes forward as it rises)
        f.zs = f.z0;
      }
      fruits.push(f);
      world.fruit.push(f);
    }
  }
  const need = fruits.map(f => f.need != null ? f.need : fallTime(f.ty - f.y0, f.v0, f.vt, g));
  const cut = simClock + .03 + Math.max(...need);            // when the formation sits on the board
  fruits.forEach((f, i) => { f.dropAt = cut - need[i]; f.lt1 = cut; delete f.ty; delete f.need; });
  SFX.throw();
  const blk = { fruits, released: false };
  // the blade strikes as the formation reaches the board; the next wave waits until this one has mostly fallen away.
  // `near`: a beat before it gets there, when the slow motion starts so the catch is already slow when it lands;
  // `clear`: a released formation gets this long to fall away before the next one may come down on it.
  return { fruits, blk, hang: untilSim(cut), near: untilSim(cut - .1), through: untilSim(cut + work + .36 / (pace * FALL)),
           clear: () => untilSim(simClock + .22 / (pace * FALL)) };
}
function releaseOne(f) { f.rel = true; if (f.vtOwn) f.vt = f.vtOwn; }
function releaseBoard(fruits, blk) { blk.released = true; for (const f of fruits) releaseOne(f); }   // (they fall on by themselves)

async function playWave(e) {
  setWave(e);
  if (e.frenzy && !state.skip) SFX.clack();
  // a wave with something to cut is caught on the board; the lines' slow motion starts a beat before it lands, so the
  // formation is already slow as it settles dead in the middle (owner, 2026-12-03: "slow down more and catch earlier")
  const sc0 = e.scatters || [];
  const catchIt = !state.skip && !e.bomb && (e.wins.length > 0 || (e.power || []).length > 0 || sc0.length >= 2);
  // (2026-12-17, "add more slow mo": the frenzy's lines .3 -> .2)
  const slowTo = e.frenzy ? .2 : .1;
  // The peach strike (owner, 2026-12-17: "when multipliers are hit slow them down - if there's a line, when the
  // multiplier hits instead of when the line hits"): a wave with a multiplier peach lands at full speed; the camera
  // leans in on the peach as the blade comes, and on contact time all but stops - a hit-stop, a shockwave, the x
  // value bursting out of it - and stays slow: through the lines it multiplies, or a beat on its own when there are none.
  const peachCine = catchIt && !state.skip && (e.power || []).some(p => p.kind === "mult");
  const { fruits, blk, hang, near, through, clear } = dropBoard(e, catchIt);
  // The frenzy's edge (owner, 2026-12-04: "something to make players feel more edge"): while a wave comes down, the
  // screen's edges darken red by that wave's real bomb chance (the heat gauge's number), and from half the cap on a
  // heartbeat sounds as it lands. A safe landing lets the breath out in a warm glow; a bomb wave carries on from here
  // into its own tension beat. Nothing is faked: the darker it gets, the likelier a bomb really is.
  const heat = e.frenzy && !state.skip && !REDUCED ? Math.min(1, (e.bombChance || 0) / .2) : 0;
  if (heat > .15) {
    grade.dangerTo = .1 + .4 * heat;
    if (heat > .5) near.then(() => SFX.heartbeat(Math.round(heat * 3)));
  }
  if (catchIt && e.wins.length && sc0.length < 2 && !peachCine) {
    await near;
    timeSlow(slowTo, 300, !e.frenzy);
    SFX.music.duck(e.frenzy ? .75 : .5, 500);
    ring(W / 2, GY + 2 * S, "#ffe2a8", S * .6, S * 4.4, .7, 3, .28);   // time slows: a ripple out of the board
  }
  await hang;
  if (heat > .15 && !e.bomb) { grade.dangerTo = 0; grade.warm = Math.max(grade.warm, .2 * heat); }
  // the wave reaches the board: a soft bloom of the room's light behind it (the diagonal sheen that ran across the
  // board went 2026-12-17, owner: "get rid of whatever the shine / glare that goes over the board")
  if (!state.skip) {
    FX.glowFlash(W / 2, GY + 2 * S, e.frenzy ? "#ffae42" : "#ffe2a8", S * 6.5, .5, e.frenzy ? .22 : .3);
  }
  if (e.frenzy) { frenzyStats.waves = e.n + 1; frenzyStats.best = Math.max(frenzyStats.best, e.waveWin || 0);
                  frenzyStats.peaches += (e.power || []).filter(p => p.kind === "mult").length; }
  if (e.bomb) {
    await bombWave(e, fruits, blk);
    return;
  }
  const sc = e.scatters || [];
  let starsCut = false;
  // (lines to cut after the stars: the close-up hands over to theirs without time going back to speed in between)
  if (sc.length >= 2 && !state.skip) starsCut = await starCinematic(sc, fruits, e.wins.length ? slowTo : 1);
  else if (sc.length) {
    SFX.chime(sc.length);
    for (const [r, c] of sc) { const f = fruitAt(fruits, r, c); ring(f.x, f.y, "#ffd84a", S * .3, S * .8, .6, 6); FX.ping(f); }
  }
  // power fruit first: sliced, and their effect flies to the frenzy panel. Multiplier peaches are per wave
  // (owner, 2026-11-18): this wave's peaches add up on the panel and multiply this wave's lines only.
  let wm = 0;
  const peachAt = [];
  for (const p of (e.power || [])) {
    const [r, c] = p.cell, f = fruitAt(fruits, r, c);
    const q = { x: f.x, y: f.y };
    const big = peachCine && p.kind === "mult";
    if (big) {                                        // the camera leans in on the peach before the blade comes
      const first = !peachAt.length;
      camFocus([f], { z: e.frenzy ? 1.6 : 1.8, roll: (Math.random() < .5 ? -1 : 1) * (e.frenzy ? .02 : .032) });
      if (first) { SFX.music.duck(.6, 400); await sleep(e.frenzy ? 220 : 260); }
      else await sleep(120);
    }
    await swipe(f.x - S * .7, f.y + S * .5, f.x + S * .7, f.y - S * .5, big ? 130 : 110, p.kind === "mult" ? "#b9a2ff" : "#bff0ff", big ? 20 : 16);
    q.x = f.x; q.y = f.y;
    if (big) {                                        // contact: time all but stops
      hitStop(e.frenzy ? 80 : 120);
      timeSlow(e.frenzy ? .1 : .05, 120);
      camPunch(.07); shake = Math.max(shake, .3);
      shock(q.x, q.y, S * 2.8, .75, "#bfe4ff", S * .25);
      FX.glowFlash(q.x, q.y, "#9ad7ff", S * 3.6, .55, .6);
    }
    slice(f, 1, -.7);
    if (p.kind === "mult") {
      // (one peach's figure at a time: the last one's hurries out, so two big figures never stack - 2026-12-17)
      for (const o of world.pops) if (o.peach && o.age < o.dur * .82) o.age = o.dur * .82;
      pop(q.x, q.y, `x${p.value}`, "#bfe4ff", S * (big ? .72 : .55), big ? 1.5 : 1.1, 70);
      world.pops[world.pops.length - 1].peach = true;
      ring(q.x, q.y, "#9ad7ff", S * .2, S * (big ? 1.9 : 1.4), big ? .8 : .55, 10);
      if (big) ring(q.x, q.y, "#ffffff", S * .1, S * 1.1, .45, 4, .7);
      SFX.power();
      wm += p.value; peachAt.push(q);
      const now = wm;
      flyTo(q.x, q.y, $("fsMult"), `x${p.value}`, "#9ad7ff");
      later(540, () => paintMult(now, true));
    } else {
      pop(q.x, q.y, T("BOMB CHANCE RESET"), "#d8f6ff", S * .3, 1.3, 70);
      SFX.freeze();
      frost();
      later(520, () => setBomb(p.bombChance, true));
    }
    await sleep(big ? (e.frenzy ? 440 : 520) : 40);   // (a peach: held on its burst in slow motion)
  }
  if (peachCine && !e.wins.length) {                  // no line to multiply: the moment was the peach's alone
    camFocus(null); SFX.music.duck(1, 700);
    await timeBack(520);
  }
  // the paying lines
  const glow = e.frenzy ? "#ffb347" : "#7fd4ff";
  const lineFruit = w => w.cells.map(([r, c]) => fruitAt(fruits, r, c));
  // The line lock (cinematic pass, 2026-12-03; raters: "poor animations"): before the blade, each fruit of the line
  // kicks and flares in its own juice colour one after another on a rising tick, and a cord of light joins them.
  const lockLine = async (w, step) => {
    if (state.skip || REDUCED) return;
    const fr = lineFruit(w).filter(Boolean);
    if (!fr.length) return;
    const juiceOf = f => ((META.fruit[SPRITE(f.id)] || {}).juice) || "#ffe36b";
    world.chains.push({ fruit: fr, col: juiceOf(fr[0]), age: 0, reach: fr.length * step / 1000 / speed(), hold: fr.length * step / 1000 / speed() + .3, dur: 2 });
    for (let i = 0; i < fr.length; i++) {
      const f = fr[i], now = performance.now() / 1000;
      f.swellTarget = 1; f.kickT = now; f.kickA = .16; f.flareT = now; f.flareCol = juiceOf(f);
      FX.lockOn(f, f.flareCol);
      SFX.lockTick(i);
      await sleep(step);
    }
  };
  const heavy = w => w.count >= 4 || w.sym === "H1" || w.sym === "H2";
  const cutLine = async (w, overlap) => {
    const ends = [w.cells[0], w.cells[w.cells.length - 1]].map(([r, c]) => fruitAt(fruits, r, c) || cell(r, c));
    const mid = { x: (ends[0].x + ends[1].x) / 2, y: (ends[0].y + ends[1].y) / 2 };
    const style = lineStyle(e, w, e.wins.indexOf(w));
    if (style === "iai" && !state.skip && !REDUCED) {   // the iai: a thin glint runs the whole line first, the blade rings
      SFX.iai();
      world.cuts.push({ x: mid.x, y: mid.y, ang: Math.atan2(ends[1].y - ends[0].y, ends[1].x - ends[0].x), len: Math.max(W, H) * .55, col: "#fff2d0", age: 0, dur: .3 });
    }
    const cutting = slashLine(w.cells, glow, style);
    await sleep(55);                                  // the next line starts while this blade is still out
    if (heavy(w)) { hitStop(55); camPunch(.035); shake = Math.max(shake, .25); }   // a heavy cut lands: a few frames' freeze
    const e2 = [w.cells[0], w.cells[w.cells.length - 1]].map(([r, c]) => fruitAt(fruits, r, c));
    const px = e2.every(Boolean) ? (e2[0].x + e2[1].x) / 2 : mid.x, py = e2.every(Boolean) ? (e2[0].y + e2[1].y) / 2 : mid.y;
    pop(px, py - S * .2, fmt(fromHundredths(w.win)), "#ffe36b", Math.max(22, S * .3), 1.2, 40);
    SFX.coin(w.count);
    SFX.music.cue("line", { i: e.wins.indexOf(w), n: w.count });
    if (!overlap) await cutting; else return cutting;
  };
  // Cinematic: the world drops into slow motion and the camera closes in. Up to 3 lines in the base game get
  // a close-up each, cut one after another; more lines, or any line in the frenzy (50 waves of it), get one
  // shorter wide shot of every paying fruit with the lines cut overlapping as before. Skip plays it straight.
  const cine = e.wins.length && !state.skip;
  if (cine) {
    const solo = !e.frenzy && e.wins.length <= 3;
    if (Math.abs(tsc.to - slowTo) > .01) {            // (not already slowing as it landed; or easing up from a peach's stop)
      timeSlow(slowTo, 300, !e.frenzy);
      SFX.music.duck(e.frenzy ? .75 : .5, 500);
    }
    // one gentle push-in on everything that pays, held for the whole wave (owner, 2026-12-04: the camera panning
    // from line to line was annoying); the lines are picked out and cut in turn inside that one shot. A little
    // quicker than before ("gameplay slightly faster"); an iai line waits for its fruit to come apart.
    const iaiWait = w => (lineStyle(e, w, e.wins.indexOf(w)) === "iai" && !REDUCED ? 260 : 0);
    camFocus(e.wins.flatMap(lineFruit), { z: CAM_Z, roll: (Math.random() < .5 ? -1 : 1) * (e.frenzy ? .008 : .014) });
    if (solo) {
      await sleep(220);
      for (let i = 0; i < e.wins.length; i++) {
        await lockLine(e.wins[i], 62);                // each fruit picked out, then the blade
        await cutLine(e.wins[i]);
        await sleep(Math.max(i < e.wins.length - 1 ? 110 : 170, iaiWait(e.wins[i])));   // hold on the juice in slow motion
      }
    } else {
      await sleep(e.frenzy ? 170 : 200);
      // every paying line picked out at once (each line's fruit one after another), then the blades
      await Promise.all(e.wins.map(w => lockLine(w, e.frenzy ? 40 : 45)));
      const cuts = [];
      for (const w of e.wins) cuts.push(await cutLine(w, true));
      await Promise.all(cuts);
      await sleep(Math.max(e.frenzy ? 60 : 150, ...e.wins.map(iaiWait)));
    }
    camFocus(null);
    SFX.music.duck(1, 800);
    await timeBack(420, !e.frenzy);
  } else {
    for (const w of e.wins) await cutLine(w);
  }
  if (e.combo > 1) {
    pop(W / 2, GY - S * .05, `${e.wins.length} ${T("LINE COMBO")}  x${e.combo}`, "#ff9a3c", Math.max(26, S * .34), 1.4, 20);
    SFX.combo(e.combo, e.wins.length);
    // the combo lands (cinematic pass): a ring of light out of the board, a punch, a thump
    if (!state.skip) {
      shock(W / 2, GY + 2 * S, S * (e.combo > 2 ? 4.6 : 3.6), .55, e.combo > 2 ? "#ff7ab0" : "#ffb347", S * .4);
      FX.glowFlash(W / 2, GY + 2 * S, e.combo > 2 ? "#ff7ab0" : "#ffb347", S * 5, .45, .35);
      camPunch(e.combo > 2 ? .06 : .04); shake = Math.max(shake, e.combo > 2 ? .45 : .32);
    }
  }
  if (wm > 0) {                                       // the peaches either multiplied this wave's lines or fizzled
    if (e.wins.length) {
      pop(W / 2, GY + S * .45, `${T("LINES")} x${wm}`, "#9ad7ff", Math.max(28, S * .44), 1.4, 40);
      ring(W / 2, GY + S * .45, "#9ad7ff", S * .3, S * 2.2, .6, 10);
      if (!state.skip) { camPunch(.045); FX.glowFlash(W / 2, GY + S * .45, "#9ad7ff", S * 3, .4, .4); }
    } else {
      for (const q of peachAt) pop(q.x, q.y + S * .4, T("NO LINE"), "#9aa6b2", Math.max(16, S * .2), .9, 30);
    }
    later(e.wins.length ? 1300 : 700, () => paintMult(1));
  }
  // 3+ star fruit: they burst and the frenzy is on (unless the star cinematic already cut them)
  if (sc.length >= 3 && !starsCut) {
    for (const [r, c] of sc) {
      const f = fruitAt(fruits, r, c);
      swipe(f.x - S * .6, f.y - S * .6, f.x + S * .6, f.y + S * .6, 110, "#ffd84a", 18);
      later(55, () => slice(f, 1, 1));
      await sleep(70);
    }
  }
  if (e.waveWin > 0) { addWin(e.total); SFX.music.cue("win", { lines: e.wins.length, combo: e.combo }); }
  setCombo(e);
  releaseBoard(fruits, blk);                          // the rest drop out one at a time
  await through;                                      // the next wave can start falling in behind this one
  if (catchIt) await clear();                         // (a caught formation leaves from the middle: give it room)
  if (e.side && e.side.length) sideFruit(e);
  await sleep(e.frenzy ? 20 : 50);
}

// The bonus icons (golden star fruit), cinematic (owner, 2026-11-18): the world nearly stops, the camera closes
// in on the stars and the music drops away under a filter; each star lights up on a heartbeat, the beats coming
// faster and faster. Two stars is a tease - so close - and time comes back. Three or more: a riser builds, a beat
// of silence, then one hard hit - flash, taiko, impact, every star cut at once, a gong - and back to speed for
// the lines and the frenzy. Returns whether it cut the stars. (Skip plays the plain version.)
async function starCinematic(sc, fruits, stay = 1) {
  const stars = sc.map(([r, c]) => fruitAt(fruits, r, c)).filter(Boolean);
  if (!stars.length) return false;
  const big = stars.length >= 3;
  SFX.music.duck(big ? .35 : .6, 900);
  SFX.music.cue("tension", { on: true });          // a low drone holds under the stars
  timeSlow(big ? .06 : .12, 420);
  cam.maxZ = big ? 1.6 : 1.45;
  camFocus(stars, { roll: (Math.random() < .5 ? -1 : 1) * .024 });
  await sleep(700);                                   // the camera glides in
  const gaps = big ? [620, 470, 360, 280, 230, 200] : [640, 520];
  for (let i = 0; i < stars.length; i++) {
    const f = stars[i];
    SFX.heartbeat(i); SFX.starPing(i);
    f.swellTarget = 1; f.kickT = performance.now() / 1000; f.kickA = .14;   // each star jumps as it lights its slot
    ring(f.x, f.y, "#ffd84a", S * .25, S * (1 + i * .15), .8, 8);
    FX.ping(f); FX.sparkle(f.x, f.y, "#ffe27a", 10);
    shake = Math.min(.45, .08 + i * .07);
    if (big && i === 1) SFX.riser();                  // the build starts under the second beat
    await sleep(gaps[Math.min(i, gaps.length - 1)]);
  }
  if (!big) {                                         // a tease: two stars, time comes back
    await sleep(260);
    cam.maxZ = CAM_Z;
    SFX.music.cue("tension", { on: false });
    // `stay`: the lines' own slow motion follows, so time eases across to it instead of running up to speed and back
    if (stay < 1) { SFX.music.duck(.5, 900); await tweenTime(stay, 500); }
    else { camFocus(null); SFX.music.duck(1, 1200); await timeBack(700); }
    return false;
  }
  SFX.music.duck(0, 300); SFX.music.cue("tension", { on: false });   // a beat of silence...
  await sleep(380);
  const fl = $("flash");                              // ...and the hit
  fl.style.transition = "none"; fl.style.opacity = ".85";
  requestAnimationFrame(() => { fl.style.transition = "opacity .6s ease-out"; fl.style.opacity = "0"; });
  SFX.impact(); SFX.taiko(); shake = .8;
  hitStop(70); camPunch(.06);
  { const cx = stars.reduce((a, f) => a + f.x, 0) / stars.length, cy = stars.reduce((a, f) => a + f.y, 0) / stars.length;
    shock(cx, cy, S * 5, .6, "#ffe27a", S * .5); }
  stars.forEach((f, i) => {
    swipe(f.x - S * .7, f.y - S * .7, f.x + S * .7, f.y + S * .7, 90, "#ffd84a", 20);
    later(30 + i * 25, () => { slice(f, 1, 1); ring(f.x, f.y, "#fff2b0", S * .2, S * 1.6, .7, 12); });
  });
  later(160, () => SFX.gong());
  await sleep(650);                                   // the juice hangs in the air
  cam.maxZ = CAM_Z;
  if (stay < 1) { SFX.music.duck(.5, 1200); await tweenTime(stay, 600); }
  else { camFocus(null); SFX.music.duck(1, 1500); await timeBack(800); }
  return true;
}

function sideFruit(e) {
  e.side.forEach((s, i) => {
    const fromL = s.from === "L";
    const y = GY + S * (0.3 + Math.random() * 3.4);
    const f = { id: s.sym, r: -1, c: -1, wave: -1, vt: 2200, x: fromL ? -S : W + S, y, vx: (fromL ? 1 : -1) * (W * .9 + Math.random() * 200),
                vy: -500 - Math.random() * 300, rot: 0, vr: (Math.random() - .5) * 6, spin: Math.random() * 7, vs: 5, size: S * .85 * (SIZE[s.sym] || 1) * FRUIT_SCALE, delay: i * 0.07 };
    world.fruit.push(f);
    later(420 + i * 70 + Math.random() * 120, () => {
      if (f.gone) return;
      swipe(f.x - S * .5, f.y + S * .4, f.x + S * .5, f.y - S * .4, 90, "#ffb347", 10);
      slice(f, 1, -.8);
      SFX.music.cue("side");
      pop(f.x, f.y, fmt(fromHundredths(s.win)), "#ffe9a8", Math.max(16, S * .2), .8, 30);
    });
  });
}

// One tick of the bomb's tension beat (cinematic pass, 2026-12-03; owner: "while ticking it should swell and pulse,
// expand a little with each tick"): it kicks up and settles a little bigger than before, its red glow flares and runs
// hotter, the fuse throws a burst of sparks, the red vignette breathes in, the frame thumps and punches in a touch.
function bombTick(b, i, n) {
  const k = (i + 1) / n, now = performance.now() / 1000;
  b.swellTarget = 1 + .05 * (i + 1);                 // ends ~25% bigger than it fell in
  b.kickA = .1 + .06 * k; b.kickT = now; b.tickAt = now;
  b.heat = k;
  SFX.heartbeat(i); SFX.bombTick(i);
  FX.fuseBurst(b, 10 + i * 4);
  ring(b.x, b.y, "#ff3b2b", b.size * .45 * b.swellTarget, S * (1.05 + i * .25), .7, 8 + i * 2);
  grade.dangerTo = .25 + .6 * k; grade.kick = 1;
  shake = Math.min(.45, .07 + i * .08);
  camPunch(.02 + .012 * i);
  METERS.tick();
}
async function bombWave(e, fruits, blk) {
  const [r, c] = e.bomb, b = fruitAt(fruits, r, c);
  SFX.fuse();
  // Cinematic (owner, 2026-11-18): the bomb falls in the formation in place of a fruit; time nearly stops and
  // the camera glides in on it while the fuse fizzes; it swells and pulses on every heartbeat, faster and faster,
  // the music drains away to a beat of silence while it over-swells, trembling white-hot - then the blade catches it
  // and it goes off. Skip plays the short version.
  const cine = !state.skip;
  b.swell = 1; b.swellTarget = 1;
  // it hangs where it reached the board (held: no more falling, a slow turn) - in the frenzy the waves fall fast
  // enough that, left to fall while the camera glides in, it was under the HUD bar by its first tick (QA, 2026-12-03)
  b.mode = "held"; b.vx = b.vy = 0; b.vr *= .3; b.vs = Math.sign(b.vs || 1) * .45;
  if (cine) {
    SFX.music.duck(.3, 700);
    SFX.music.cue("tension", { on: true });
    timeSlow(.07, 380);
    cam.maxZ = 1.7;
    camFocus([b], { roll: (Math.random() < .5 ? -1 : 1) * .03 });
    await sleep(620);                                 // the camera settles on the bomb
    const gaps = [560, 440, 340, 260, 200];
    for (let i = 0; i < gaps.length; i++) {
      bombTick(b, i, gaps.length);
      if (i === 1) SFX.riser();
      await sleep(gaps[i]);
    }
    SFX.music.duck(0, 250); SFX.music.cue("tension", { on: false });
    b.primeT0 = performance.now() / 1000; b.primeDur = .34 / speed(); b.heat = 1;   // a beat of silence: it primes...
    grade.dangerTo = 1; SFX.bombPrime();
    await sleep(340);
  } else {
    for (let i = 0; i < 2; i++) { bombTick(b, i + 3, 5); await sleep(170); }
  }
  await swipe(b.x - S * 1.4, b.y - S * .3, b.x + S * .1, b.y + S * .05, 140, "#ff8a7a", 16);
  const p = { x: b.x, y: b.y }, big = b.size * (b.drawScale || 1);
  b.gone = true;
  grade.dangerTo = 0; grade.danger *= .3; grade.kick = 0; grade.warm = 1;
  if (cine) {                                         // ...and back out with the blast: a fast release, a punch
    cam.maxZ = CAM_Z; cam.fast = true; camFocus(null);
  }
  timeBack(260);                                      // (the one tween: nothing left running to pull time back down)
  hitStop(80);
  camPunch(.08);
  SFX.boom(); SFX.impact(); SFX.music.cue("bomb");
  const fl = $("flash");                              // a short white-out: the shockwaves read through it by 150 ms
  fl.style.transition = "none"; fl.style.opacity = "1";
  requestAnimationFrame(() => { fl.style.transition = "opacity .38s cubic-bezier(.2,.7,.3,1)"; fl.style.opacity = "0"; });
  shake = 1.2;
  ring(p.x, p.y, "#fff", S * .3, S * 4, .7, 26);
  ring(p.x, p.y, "#ffb347", S * .2, S * 3, .55, 16);
  shock(p.x, p.y, S * 5.5, .6, "#fff2c8", big * .4);
  shock(p.x, p.y, S * 8, .9, "#ffb347", big * .4, .08);
  world.booms.push({ x: p.x, y: p.y - S * .3, size: S * 6.2, t: 0, dur: 1.2, smoke: true });
  FX.boom(p.x, p.y);
  for (let i = 0; i < 40; i++) {           // embers: hot sparks thrown out and falling
    const a = Math.random() * Math.PI * 2, v = 300 + Math.random() * 900;
    world.drops.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 250, r: 1.5 + Math.random() * 2.8,
                       col: Math.random() < .5 ? "#ffd27a" : "#ff7a12", life: .5 + Math.random() * .8 });
  }
  for (let i = 0; i < 9; i++) {            // pieces of the bomb's iron shell
    const a = Math.random() * Math.PI * 2, v = 500 + Math.random() * 700;
    world.drops.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 300, r: 4 + Math.random() * 6,
                       col: "#22232b", life: .9 + Math.random() * .6 });
  }
  // a scorch on the wood where it went off
  gs.save(); const sg = gs.createRadialGradient(p.x, p.y, 0, p.x, p.y, S * 1.5);
  sg.addColorStop(0, "rgba(15,8,4,.55)"); sg.addColorStop(1, "rgba(15,8,4,0)");
  gs.fillStyle = sg; gs.beginPath(); gs.arc(p.x, p.y, S * 1.5, 0, Math.PI * 2); gs.fill(); gs.restore();
  for (const f of fruits) {
    if (f.gone) continue;
    f.vt *= 2.6;
    const dx = f.x - p.x, dy = f.y - p.y, d = Math.hypot(dx, dy) || 1;
    f.vx = dx / d * (900 + Math.random() * 500); f.vy = dy / d * (900 + Math.random() * 500) - 300; f.vr *= 4;
  }
  blk.released = true;
  banner(T("BOOM!"), T("The frenzy is over"), "bomb");
  if (cine) later(700, () => SFX.music.duck(1, 1600));
  await sleep(1300);
  hideBanner();
}
