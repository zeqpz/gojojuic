/* Juice Dojo - the game.
 *
 * A round is a list of events from the RGS (math/juice_math.py writes them):
 *   wave        a 4x4 board of fruit thrown up through the dojo. Each fruit flies a real ballistic arc
 *               whose apex is its cell; at the apex time slows right down (the board "hangs"), the blade
 *               slashes every paying line (3-4 in a row from the line's start), halves and juice fly,
 *               then time snaps back and everything falls out the bottom. A wave with a BOMB explodes.
 *   frenzyStart / frenzyEnd   Fruit Frenzy: faster waves, side fruit, multiplier peaches, frost grapes
 *   finale      the Gold Melon, slashed `hits` times
 *   finalWin    the round total
 * Amounts in events are hundredths of the bet. The fruit are 3D toon renders from Blender
 * (tools/blender/fruitkit.py): a 16-frame tumble per fruit and per half (assets/fruit/<ID>.webp).
 */
"use strict";

const T = s => (RGS.social ? s.replace(/\bBet\b/g, "Play").replace(/\bBuy\b/g, "Get").replace(/\bbet\b/g, "play")
                              .replace(/\bbuy\b/g, "get").replace(/\bBonus Buy\b/g, "Bonus").replace(/\bCost\b/g, "Price")
                              .replace(/\bPayout\b/g, "Win") : s);
const UNIT = RGS.UNIT;
const MAX_WIN = 5000;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
// the phone tier (index.html): half-frame fruit sheets, music streamed, mono 32 kHz effects, no extra canvases
const PHONE = !!window.MOBILE;
const NAME = { H1: "Watermelon", H2: "Pineapple", H3: "Dragon Fruit", H4: "Coconut", L1: "Orange", L2: "Apple",
               L3: "Lemon", L4: "Kiwi", SC: "Star Fruit", BOMB: "Bomb", PW2: "x2 Peach", PW3: "x3 Peach",
               PW5: "x5 Peach", PW10: "x10 Peach", FRZ: "Frost Grapes", JM: "Gold Melon" };
// on-screen size of each fruit, as a share of a cell (a watermelon is big, a kiwi is small)
const SIZE = { H1: 1.18, H2: 1.12, H3: 1.08, H4: 1.0, L1: .94, L2: .94, L3: .92, L4: .86, SC: 1.0, BOMB: .98,
               PW2: 1.0, PW3: 1.0, PW5: 1.0, PW10: 1.04, FRZ: 1.02, JM: 2.6 };
const SPRITE = id => (id === "PW10" ? "PW5" : id);
// the falling fruit are drawn at this share of a cell so there is clear space around each one
const FRUIT_SCALE = .74;

const state = {
  bets: [], betIdx: 0, playing: false, auto: 0, autoPick: 10, turbo: false, skip: false,
  mode: "base", roundWin: 0, frenzy: false, replay: false,
};
const bet = () => state.bets[state.betIdx] || UNIT;
const fmt = a => RGS.money(a);
const fromHundredths = h => Math.round(h * bet() / 100);
let modeCost = { base: 1, bonus: 77, extremebonus: 265, boost: 1.25 };

/* ---------------------------------------------------------------- canvases */
const fx = $("fx"), stain = $("stain");
const g = fx.getContext("2d"), gs = stain.getContext("2d");
let W = 0, H = 0, DPR = 1, S = 120, GX = 0, GY = 0, BOARD = { x: 0, y: 0, w: 0, h: 0 };
function layout() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  for (const c of [fx, stain]) { c.width = Math.round(W * DPR); c.height = Math.round(H * DPR); }
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  gs.setTransform(DPR, 0, 0, DPR, 0, 0);
  const hud = document.querySelector(".bottom").getBoundingClientRect();
  document.documentElement.style.setProperty("--hud-h", Math.round(H - hud.top) + "px");
  const portrait = H > W * 1.05;
  const top = portrait ? Math.max(90, H * 0.14) : Math.max(70, H * 0.13);
  const bottom = hud.top - (portrait ? 70 : 24);
  S = Math.max(56, Math.min((bottom - top) / 4.25, (portrait ? W * 0.94 : W * 0.5) / 4, 175));
  GX = W / 2 - 2 * S;
  GY = top + Math.max(0, (bottom - top - 4 * S) / 2);
  // (the juice can splash anywhere on the wood wall: no board, no clip - owner, 2026-11-18)
  const b = $("board");
  Object.assign(b.style, { left: GX + "px", top: GY + "px", width: 4 * S + "px", height: 4 * S + "px" });
  // the frenzy counter is painted on the wall beside the board; on a narrow screen, in the two top corners
  const rs = document.documentElement.style, side = GX;
  document.documentElement.classList.toggle("narrow", side < 130);   // (the meters take the two top corners)
  if (side >= 130) {
    const cw = Math.min(side * .86, 280);
    rs.setProperty("--wcw", cw + "px");
    rs.setProperty("--wl", (side - cw) / 2 + "px");
    rs.setProperty("--wr", (GX + 4 * S + (side - cw) / 2) + "px");
    rs.setProperty("--wtop", (GY + S * .35) + "px");
  } else {
    const cw = Math.min(W * .34, 220);
    rs.setProperty("--wcw", cw + "px");
    rs.setProperty("--wl", W * .03 + "px");
    rs.setProperty("--wr", (W * .97 - cw) + "px");
    rs.setProperty("--wtop", Math.max(6, GY - S * .9) + "px");
  }
  fitMeters();
}
const cell = (r, c) => ({ x: GX + (c + 0.5) * S, y: GY + (r + 0.5) * S });

/* ---------------------------------------------------------------- sprites */
const SHEETS = {};
let META = null;
async function loadArt(progress) {
  // the lettering's typeface, before any canvas pop or badge is drawn with it
  const font = document.fonts ? document.fonts.load('40px "Gang of Three"').catch(() => 0) : 0;
  // A phone takes the phone sheets (assets/fruit/s, tools/pack_phone_sheets.py: 128 px cells, every other frame of the
  // tumble, crossfaded): ~61 MB decoded for all fifteen against ~126 MB for the 3/4-size set (iPhone 12 profile,
  // 2026-12-03). They have their own meta (frame lists, fuse track); other touch screens keep the 3/4-size set.
  META = await (await fetch(PHONE ? "assets/fruit/s/meta.json" : "assets/fruit/meta.json")).json();
  FX.warm();                                 // the glows, flares and rays the FX kit stamps, built while it loads
  // the parchment the bonus card and the win screen are written on: fetched with the game, not when the card comes up
  // (on a slow line the card stood for seconds as dark ink on a dark wall until its paper arrived)
  loadImg(new Image(), "assets/win/paper.webp");
  const stains = FX.loadStains();            // the wall stains' layers (tools/stain_layers.py)
  // (the lens splats' gloss is read back from the pixels once per splat - at load, never mid-wave)
  for (let i = 1; i <= 4; i++) { const im = new Image(); im.onload = () => glintsOf(im); loadImg(im, `assets/fx/splat${i}.webp`); SPLATS.push(im); }
  for (let i = 1; i <= 4; i++) { const im = new Image(); loadImg(im, `assets/fx/drip${i}.webp`); DRIPS.push(im); }
  try {
    FXMETA = await (await fetch("assets/fx/fx.json")).json();
    for (const k of Object.keys(FXMETA)) {
      if (k.startsWith("burst")) continue;   // (the big burst splash is retired: the stain on the wall says it)
      const im = new Image(); loadImg(im, `assets/fx/${k}.webp`); FXIMG[k] = im;
    }
  } catch (e) { FXMETA = {}; }
  const ids = Object.keys(META.fruit);
  // phones and tablets take the 3/4-size sheets (assets/fruit/m, 144 px cells): the full set is ~230 MB once
  // decoded, too much for a phone's GPU memory (lag pass, owner 2026-11-18); a fruit there is drawn ~150 px anyway
  const phone = !PHONE && (/[?&]device=mobile/.test(location.search) || (matchMedia && matchMedia("(pointer: coarse)").matches));
  const dir = PHONE ? "assets/fruit/s/" : phone ? "assets/fruit/m/" : "assets/fruit/";
  if (phone) META.cell = Math.round(META.cell * .75);
  let done = 0;
  await Promise.all(ids.map(id => new Promise(res => {
    const img = new Image();
    img.onload = () => { SHEETS[id] = img; done++; progress(done / ids.length); res(); };
    loadImg(img, dir + `${id}.webp`, 2, () => { done++; progress(done / ids.length); res(); });   // (gives up after 3 tries)
  })));
  // decode up front, then draw every sheet (and the FX sprites) once onto the fx canvas so each one is already
  // uploaded to the GPU before the first wave: a sheet's first draw stalled a frame by 60-150 ms (lag pass)
  await Promise.all(Object.values(SHEETS).map(i => i.decode ? i.decode().catch(() => 0) : 0));
  try {
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = .01;
    for (const im of [...Object.values(SHEETS), ...Object.values(FXIMG), ...SPLATS, ...DRIPS]) if (im && (im.complete !== false)) g.drawImage(im, 0, 0, 2, 2);
    g.restore(); g.clearRect(0, 0, 4, 4);
  } catch (e) { /* (a sheet that failed to load) */ }
  await font;
  await stains;
}
// One fruit from its sheet (tools/pack_sprites.py). clip: "whole" (or false) - the 32-frame tumble, t = the turn in
// radians; "wob" (or true) - a half rocking on its back, t = the rocking phase in radians; "openR" / "openL" - a half
// opening out of the cut, t = 0..1. Between two frames it crossfades, so even a slow turn never steps.
const clipOf = c => c === true ? "wob" : (c === false || c == null) ? "whole" : c;
function drawFruit(ctx, id, clip, t, x, y, size, rot, alpha = 1, flip = false, fade = true) {
  const sid = SPRITE(id), img = SHEETS[sid], m = META && META.fruit[sid];
  if (!img || !m || !m.clips) return;
  const name = clipOf(clip), cl = m.clips[name] || m.clips.whole;
  if (!cl) return;
  const [first, n] = cl, loop = name === "whole" || name === "wob", C = META.cell, cols = META.cols;
  const u = loop ? ((t / (Math.PI * 2)) % 1 + 1) % 1 * n : Math.max(0, Math.min(1, t)) * (n - 1);
  const i0 = Math.min(n - 1, Math.floor(u)), fr = u - i0, i1 = loop ? (i0 + 1) % n : Math.min(n - 1, i0 + 1);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  if (flip) ctx.scale(-1, 1);
  const k = size * 1.06;   // the render frames the fruit at ~89% of the tile
  const tile = (i, a) => {
    const q = first + i;
    ctx.globalAlpha = a;
    ctx.drawImage(img, (q % cols) * C, Math.floor(q / cols) * C, C, C, -k / 2, -k / 2, k, k);
  };
  tile(i0, alpha);
  if (fade && fr > .02 && i1 !== i0) tile(i1, alpha * fr);
  ctx.restore();
}
// the soft shadow a fruit throws on the wall, drawn once and stamped
const SHADOW = (() => {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d"), rg = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, "rgba(25,12,4,.34)"); rg.addColorStop(.6, "rgba(25,12,4,.16)"); rg.addColorStop(1, "rgba(25,12,4,0)");
  x.fillStyle = rg; x.fillRect(0, 0, 128, 128);
  return c;
})();
const shadowAt = (x, y, r) => g.drawImage(SHADOW, x - r, y - r, r * 2, r * 2);

/* ---------------------------------------------------------------- lettering */
// Fruit Ninja's typeface (Gang of Three, see fn.css): one word as its stacked outline, fill and sheen layers.
// cls: the colour (gold, red, pink, violet, white) and any extras (shine, num, ...); attrs go on the outer span.
const escHTML = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function fnHTML(text, cls = "gold", attrs = "") {
  const t = escHTML(text);
  return `<span class="fnt ${cls}"${attrs ? " " + attrs : ""}><span class="fo">${t}</span>` +
         `<span class="ff" aria-hidden="true">${t}</span><span class="fs" aria-hidden="true">${t}</span></span>`;
}

/* ---------------------------------------------------------------- world */
const world = { fruit: [], pieces: [], drops: [], blades: [], pops: [], rings: [], blocks: [], mists: [], cuts: [], runs: [], lens: [], drips: [], bursts: [], booms: [],
                shocks: [], chains: [], sweeps: [] };
let timeScale = 1, simClock = 0, shake = 0;
// Hit-stop (cinematic pass, 2026-12-03): a heavy cut or the blast freezes the world for a few frames (the blade, the
// flashes and the camera keep moving), the beat that makes a hit land. Never in skip, never with reduced motion.
let freezeUntil = 0;
function hitStop(ms) { if (!state.skip && !REDUCED) freezeUntil = Math.max(freezeUntil, performance.now() + ms); }
// The screen's grade: a red danger vignette that breathes in while the bomb ticks, and a warm glow after the blast
const grade = { danger: 0, dangerTo: 0, kick: 0, warm: 0 };
const speed = () => (state.skip ? 3.2 : state.turbo ? 1.7 : 1);
const simWaiters = [];
const untilSim = t => new Promise(res => simWaiters.push({ t, res }));
// One clock for the round's script (slow-motion pass, 2026-12-13). Every hold in a round - sleep(), later(), the time
// tween below - runs on the frame loop's own clock (`flowClock`: real frame time x speed()), the very frames the fruit
// move in. Before, the holds were wall-clock timers while the world was frame-driven, so a hitch or a hidden tab let
// the script run ahead of the fruit it was about to cut; now a stalled frame stalls both, and pressing skip or turbo
// shortens a hold that is already running (the old timers kept the length they were started with).
let flowClock = 0;
const flowWaiters = [];
const sleep = ms => new Promise(res => flowWaiters.push({ t: flowClock + ms / 1000, res }));
const later = (ms, fn) => { flowWaiters.push({ t: flowClock + ms / 1000, res: fn }); };
function flowStep(rdt) {
  flowClock += rdt * speed();
  let due = null;
  for (let i = flowWaiters.length - 1; i >= 0; i--) if (flowClock >= flowWaiters[i].t) (due || (due = [])).push(flowWaiters.splice(i, 1)[0]);
  if (!due) return;
  due.sort((a, b) => a.t - b.t);
  for (const w of due) { try { w.res(); } catch (err) { console.error(err); } }
}
let GRAV = 2400;

// Slow motion: ONE tween, stepped by the frame loop. tweenTime(to, ms) only sets where time is heading; a later call
// takes over from wherever time is now (and lets go of whoever was waiting on the earlier one). Before, every call ran
// its own requestAnimationFrame loop writing timeScale, so two of them - the catch's slow-down and the line close-up's,
// the star close-up's release and the lines', the blast's release and its hard reset - fought frame by frame: time
// flickered, sped back up after it had settled, or snapped 0.07 -> 1 -> 0.12 at the bomb.
const tsc = { from: 1, to: 1, k: 1, dur: .001, res: [] };
function tweenTime(to, ms) {
  if (state.skip) to = 1;                              // a skipped round never slows
  for (const r of tsc.res.splice(0)) r();
  tsc.from = timeScale; tsc.to = to; tsc.k = 0; tsc.dur = Math.max(.001, ms / 1000);
  return new Promise(res => tsc.res.push(res));
}
function timeStep(rdt) {
  if (state.skip) {                                    // skip lets go of slow motion and the close-up at once
    if (tsc.to !== 1) tweenTime(1, 140);
    if (cam.track) { cam.track = null; cam.fast = true; }
  }
  if (tsc.k >= 1) return;
  tsc.k = Math.min(1, tsc.k + rdt * speed() / tsc.dur);
  // braking is sharp then soft (time snaps into slow motion and settles); the way back winds up from rest and eases
  // into full speed, so neither end of a slow-motion beat has a step in it
  const k = tsc.k, e = tsc.to < tsc.from ? 1 - (1 - k) * (1 - k) : k * k * (3 - 2 * k);
  timeScale = k >= 1 ? tsc.to : tsc.from + (tsc.to - tsc.from) * e;
  if (tsc.k >= 1) for (const r of tsc.res.splice(0)) r();
}
// into slow motion and back out: the whoosh sounds only when time really changes gear (it used to double up when
// the catch and the close-up both asked, and to sound "back to speed" after a slow-down that never happened)
function timeSlow(to, ms, sfx = true) {
  if (state.skip) return Promise.resolve();
  if (sfx && tsc.to > .5) SFX.slowIn();
  return tweenTime(to, ms);
}
function timeBack(ms, sfx = true) {
  if (sfx && tsc.to < .5 && !state.skip) SFX.slowOut();
  return tweenTime(1, ms);
}
// Whatever a round left behind - slow motion, a close-up, the red vignette, the ducked music, the drone - is let go
// here: at the end of every round and when one fails half way (before, an error left the game in slow motion for good).
function resetCine() {
  for (const r of tsc.res.splice(0)) r();
  tsc.to = 1; tsc.k = 1; timeScale = 1;
  freezeUntil = 0;
  cam.track = null; cam.maxZ = CAM_Z;
  grade.dangerTo = 0; grade.kick = 0;
  try { SFX.music.duck(1, 600); SFX.music.cue("tension", { on: false }); } catch (err) { /* sound not up yet */ }
}

/* ---------------------------------------------------------------- cinematic camera */
// One camera for the whole scene: the fx canvas is drawn through it, and the wall (#bg) and the stains
// (#stain) get the same transform in CSS, so the room zooms as one. camFocus(list) frames a set of fruit
// (followed as they fall; a sliced one is held at where it was cut), camFocus(null) eases back to the full
// view. `cine` (0..1) fades in a vignette while a close-up is on. (Owner, 2026-11-18: line close-ups.)
// `punch` (cinematic pass): a quick extra zoom on a hit that springs back by itself; `fast`: the next release eases
// out quickly (the blast throws the camera back out); `ze`: the zoom actually shown (z with the punch on top).
// Calmer camera (owner, 2026-12-04: "make camera movement less annoying"): a gentle push-in (1.3x at most, was 1.6), one
// framing per wave instead of a pan from line to line, slower easing, half the punch, and a smooth shake (two sine
// waves per axis) in place of the random jitter. The bomb and the stars keep their own (bigger) close-ups.
const CAM_Z = 1.3;
const cam = { x: 0, y: 0, z: 1, track: null, cine: 0, css: "", maxZ: CAM_Z, punch: 0, fast: false, ze: 1 };
const camPunch = k => { if (!state.skip && !REDUCED) cam.punch = Math.min(.07, cam.punch + k * .6); };
function camFocus(list) {
  if (list && list.some(Boolean) && !cam.track) SFX.camWhoosh();   // (the whoosh only when the camera starts to move)
  cam.track = list ? list.filter(Boolean).map(f => ({ f, x: f.x, y: f.y })) : null;
  if (cam.track && !cam.track.length) cam.track = null;
}
function camUpdate(rdt) {
  let tx = W / 2, ty = H / 2, tz = 1;
  if (cam.track) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const t of cam.track) {
      if (!t.f.gone && t.f.mode !== "wait") { t.x = t.f.x; t.y = t.f.y; }
      x0 = Math.min(x0, t.x); x1 = Math.max(x1, t.x); y0 = Math.min(y0, t.y); y1 = Math.max(y1, t.y);
    }
    tz = Math.max(1, Math.min(cam.maxZ, W / (x1 - x0 + S * 3.2), H / (y1 - y0 + S * 3)));
    tx = (x0 + x1) / 2; ty = (y0 + y1) / 2;
    // a push-in leans towards what it frames instead of centring on it, so the board never swings across the screen
    const lean = cam.maxZ > CAM_Z ? 1 : .55;
    tx = W / 2 + (tx - W / 2) * lean; ty = H / 2 + (ty - H / 2) * lean;
  }
  // gentle easing in and out (owner, 2026-11-18 and 2026-12-04: slower and smoother); a fast release after the blast
  const ez = 1 - Math.exp(-rdt * (cam.fast && !cam.track ? 9 : 2.4)), ep = 1 - Math.exp(-rdt * (cam.fast && !cam.track ? 10 : 2.8));
  cam.z += (tz - cam.z) * ez;
  // keep the view inside the room: never show past the edges of the wall
  const hw = W / (2 * cam.z), hh = H / (2 * cam.z);
  tx = Math.min(W - hw, Math.max(hw, tx)); ty = Math.min(H - hh, Math.max(hh, ty));
  cam.x += (tx - cam.x) * ep; cam.y += (ty - cam.y) * ep;
  cam.x = Math.min(W - hw, Math.max(hw, cam.x)); cam.y = Math.min(H - hh, Math.max(hh, cam.y));
  cam.cine += ((cam.track ? 1 : 0) - cam.cine) * (1 - Math.exp(-rdt * 6));
  if (!cam.track && Math.abs(cam.z - 1) < .001) { cam.z = 1; cam.x = W / 2; cam.y = H / 2; cam.fast = false; }
  cam.punch = cam.punch < .0008 ? 0 : cam.punch * Math.exp(-rdt * 7.5);
  cam.ze = cam.z * (1 + cam.punch);   // (a punch only ever zooms in, about the view's centre: it stays inside the room)
  // the wall moves exactly with the scene (its stains are painted on it); what hangs in front moves a touch more
  const key = cam.ze === 1 ? "" : `${cam.x.toFixed(1)},${cam.y.toFixed(1)},${cam.ze.toFixed(4)}`;
  if (key !== cam.css) {
    cam.css = key;
    for (const [el, f] of [[$("bg"), 1], [stain, 1], [$("mid"), 1.15]]) {
      if (!key) { el.style.transform = ""; continue; }
      const z = 1 + (cam.ze - 1) * f, cx = W / 2 + (cam.x - W / 2) * f, cy = H / 2 + (cam.y - H / 2) * f;
      el.style.transformOrigin = "0 0";
      el.style.transform = `translate(${(W / 2 - cx * z).toFixed(2)}px, ${(H / 2 - cy * z).toFixed(2)}px) scale(${z.toFixed(4)})`;
    }
  }
}
const camApply = ctx => { if (cam.ze !== 1) { ctx.translate(W / 2, H / 2); ctx.scale(cam.ze, cam.ze); ctx.translate(-cam.x, -cam.y); } };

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
function frame(now) {
  // The next frame is asked for FIRST: the round's whole script waits on this loop now, so nothing thrown below may
  // ever stop it. (Before, one failed draw - a sprite that did not load - ended the loop for good: the picture froze
  // in whatever slow motion it was in.) A failing frame is logged once per kind of error and the canvas put right.
  requestAnimationFrame(frame);
  const rdt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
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
function catchStep(f, dt) {
  if (f.cy == null || f.rel) return;
  // (skip pressed while a formation is held: time runs fast again, so the hold sinks that much slower - the fruit stay
  // on their cells for the cuts that are still to come instead of sliding off the board)
  const hv = state.skip ? f.hv * .12 : f.hv;
  if (!f.caught && f.y >= f.cy - Math.max(0, f.vy - hv) / CATCH_R) {
    f.caught = true;
    // the catch has weight (visual pass, 2026-12-13): each fruit gives a little as it is stopped, then settles - a small
    // swell and a decaying wobble (fruitScale), in real time so it reads the same in slow motion
    if (!state.skip && !REDUCED && f.kickT == null) { f.swellTarget = 1; f.kickT = performance.now() / 1000; f.kickA = .07; }
  }
  if (f.caught) f.vy = hv + (f.vy - hv) * Math.exp(-CATCH_R * dt);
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
      f.mode = "fall";
      f.x = f.x0; f.y = f.y0; f.vx = f.vx0; f.vy = f.v0;
      f.entering = true;                       // spawned above the frame: it falls in, no pop-in scale
      continue;
    }
    if (f.entering && f.y > -f.size * .45) {  // its sound when it first shows at the top edge
      f.entering = false;
      SFX.pop && SFX.pop();                    // (no ring as it comes in: owner, 2026-11-17)
    }
    if (f.popAge != null && f.popAge < 1) f.popAge += dt;
    if (f.mode === "held") { f.rot += f.vr * rdt; f.spin += f.vs * rdt; continue; }
    if (f.delay > 0) { f.delay -= dt; continue; }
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
  for (const L of world.lens) {
    if (L.age < 0) {                         // still flying at the camera (in the scene's slow motion, a third at least)
      L.t += rdt * Math.max(.34, timeScale) * speed();
      if (L.t >= L.fly) { L.age = 0; SFX.lensHit(); }
      continue;
    }
    L.age += rdt;
    L.y += L.vy * rdt; L.vy = Math.min(16, L.vy + 9 * rdt);         // it clings, and sags a little
    for (const t of L.trails) t.len = Math.min(t.max, t.len + t.v * rdt);
  }
  world.lens = world.lens.filter(L => L.age < L.dur);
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
  for (const s of world.sweeps) s.t += rdt * speed();
  world.sweeps = world.sweeps.filter(s => s.t < s.dur);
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
  for (const f of world.fruit) if (!f.gone && f.mode !== "held" && f.mode !== "wait" && !(f.delay > 0) && f.y > -S * 1.5 && f.y < H + S) list.push([f, f.size * .4, f.size * f.size]);
  // the hanging bomb is a body too, one nothing can move: the fruit falling onto it roll off round it
  for (const f of world.fruit) if (f.id === "BOMB" && f.mode === "held" && !f.gone) list.push([f, f.size * .42 * (f.drawScale || 1), 1e9]);
  for (const p of world.pieces) if (p.y > -S && p.y < H + S && p.age > OPEN_T) list.push([p, p.size * (p.sub ? .17 : .3), p.size * p.size * (p.sub ? .12 : .4)]);
  for (let i = 0; i < list.length; i++) {
    const [a, ra, ma] = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const [b, rb, mb] = list[j];
      if (a.half && b.half) continue;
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
  for (const r of world.rings) {
    const k = r.age / r.dur;
    g.save(); g.globalAlpha = (1 - k) * r.a; g.strokeStyle = r.col; g.lineWidth = r.w * (1 - k) + 1;
    g.beginPath(); g.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * (1 - (1 - k) ** 3), 0, Math.PI * 2); g.stroke(); g.restore();
  }
  // the wet stains and the drips running down are on the board, so they are clipped to its planks too
  FX.drawWet(g);                             // wet stains catching the light, drying; running drips' beads
  FX.drawMists(g, world.mists);              // a soft puff of juice where a fruit was cut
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
    f.drawScale = fruitScale(f, rdt, nowS);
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
  for (const sw of world.sweeps) drawSweep(sw);   // the sheen across a formation as it lands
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
  drawShocks();                              // the blast's shockwaves (and the combo's), over the fireball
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
  if (world.lens.length) { g.setTransform(DPR, 0, 0, DPR, 0, 0); drawLens(); }
}
// A band of warm light running diagonally across the board as a formation lands (a sheen on lacquer), clipped to the
// board: one gradient rectangle a frame while it runs
function drawSweep(sw) {
  const k = sw.t / sw.dur, x0 = GX - S * .3, y0 = GY - S * .3, w = S * 4.6, c = x0 - w * .25 + w * 1.5 * k;
  g.save();
  g.beginPath(); g.rect(x0, y0, w, w); g.clip();
  g.globalCompositeOperation = "lighter"; g.globalAlpha = .2 * Math.sin(Math.PI * k);
  g.translate(c, y0 + w / 2); g.rotate(.45);
  const gr = g.createLinearGradient(-S * .55, 0, S * .55, 0);
  gr.addColorStop(0, "rgba(255,236,190,0)"); gr.addColorStop(.5, "rgba(255,236,190,1)"); gr.addColorStop(1, "rgba(255,236,190,0)");
  g.fillStyle = gr; g.fillRect(-S * .55, -w, S * 1.1, w * 2);
  g.restore();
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
  world.shocks.push({ x, y, r0, r1, dur, col, age: -delay, dark: false });
  world.shocks.push({ x, y, r0, r1: r1 * 1.18, dur: dur * 1.3, col, age: -delay - .04, dark: true });
};
function drawShocks() {
  for (const s of world.shocks) {
    if (s.age < 0) continue;
    const k = s.age / s.dur, e = 1 - (1 - k) ** 3, r = s.r0 + (s.r1 - s.r0) * e;
    g.save();
    if (s.dark) { g.globalAlpha = .32 * (1 - k); g.strokeStyle = "#1e0a02"; g.lineWidth = S * .55 * (1 - k) + 2; }
    else { g.globalCompositeOperation = "lighter"; g.globalAlpha = .9 * (1 - k) ** 1.5; g.strokeStyle = s.col; g.lineWidth = S * .24 * (1 - k) + 2; }
    g.beginPath(); g.arc(s.x, s.y, r, 0, Math.PI * 2); g.stroke();
    if (!s.dark) { g.globalAlpha *= .8; g.strokeStyle = "#ffffff"; g.lineWidth = Math.max(1, S * .06 * (1 - k)); g.stroke(); }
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
function badge(ctx, x, y, text, px) {
  ctx.save();
  ctx.font = `${px}px "Gang of Three", Fredoka, sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineWidth = px * .22; ctx.strokeStyle = "#140a04"; ctx.lineJoin = "round";
  ctx.strokeText(text, x, y); ctx.fillStyle = "#fff"; ctx.fillText(text, x, y);
  ctx.restore();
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
  g.font = `${p.px}px "Gang of Three", Fredoka, sans-serif`;
  g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  const tw = g.measureText(p.text).width;
  g.save(); g.globalAlpha *= .5; FX.textGlow(g, "#000000", tw * 1.35 + p.px * 1.2, p.px * 2.1); g.restore();   // (a soft dark pool: it reads over juice and sparks)
  g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha *= .38;
  FX.textGlow(g, p.col, tw * 1.4 + p.px, p.px * 2.3);
  g.restore();
  g.lineWidth = p.px * .26; g.strokeStyle = "#1a0b04"; g.strokeText(p.text, 0, 0);
  const gr = g.createLinearGradient(0, -p.px * .5, 0, p.px * .5);
  gr.addColorStop(0, "#ffffff"); gr.addColorStop(.45, p.col); gr.addColorStop(1, shade(p.col, -.35));
  g.fillStyle = gr; g.fillText(p.text, 0, 0);
  g.restore();
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16), f = c => Math.max(0, Math.min(255, Math.round(c + (k < 0 ? c * k : (255 - c) * k))));
  return "#" + ((f(n >> 16) << 16) | (f((n >> 8) & 255) << 8) | f(n & 255)).toString(16).padStart(6, "0");
}
const pop = (x, y, text, col = "#fff", px = 34, dur = 1.1, rise = 50) => { world.pops.push({ x, y, text, col, px, dur, rise, age: 0 }); FX.sparkle(x, y, col, 8); };
const ring = (x, y, col, r0, r1, dur = .5, w = 8, a = 1) => world.rings.push({ x, y, col, r0, r1, dur, w, a, age: 0 });

/* ---------------------------------------------------------------- slicing */
const SPLATS = [], DRIPS = [], FXIMG = {};   // glossy greyscale juice (OpenRouter) and the Blender FX sheets
let FXMETA = {};
const tintCache = new Map(), glintCache = new Map();
// the bright specular parts of a grey liquid sprite, as a white layer of their own (computed once per sprite)
function glintsOf(src) {
  if (glintCache.has(src)) return glintCache.get(src);
  const c = document.createElement("canvas");
  c.width = src.naturalWidth; c.height = src.naturalHeight;
  const x = c.getContext("2d");
  x.drawImage(src, 0, 0);
  let ok = true;
  try {
    const d = x.getImageData(0, 0, c.width, c.height), a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      const l = (a[i] * .3 + a[i + 1] * .59 + a[i + 2] * .11) / 255;
      const k = Math.max(0, Math.min(1, (l - .86) / .12));
      a[i] = a[i + 1] = a[i + 2] = 255; a[i + 3] = a[i + 3] * k;
    }
    x.putImageData(d, 0, 0);
  } catch (e) { ok = false; }
  glintCache.set(src, ok ? c : null);
  return ok ? c : null;
}
function tinted(src, col) {
  if (!src || !src.complete || !src.naturalWidth) return null;
  let m = tintCache.get(src);
  if (!m) { m = new Map(); tintCache.set(src, m); }
  if (m.has(col)) return m.get(col);
  const c = document.createElement("canvas");
  c.width = src.naturalWidth; c.height = src.naturalHeight;
  const x = c.getContext("2d");
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = "multiply"; x.fillStyle = col; x.fillRect(0, 0, c.width, c.height);   // colour x the liquid's shading
  x.globalCompositeOperation = "destination-in"; x.drawImage(src, 0, 0);                           // back to its own outline
  x.globalCompositeOperation = "source-over";
  const gl = glintsOf(src);
  if (gl) { x.globalAlpha = .9; x.drawImage(gl, 0, 0); }                                           // and its gloss on top
  m.set(col, c);
  return c;
}
const tintedSplat = (i, col) => tinted(SPLATS[i], col);
function juice(x, y, col, n = 18, power = 1, dx = 0, dy = 0) {
  juiceDrops(x, y, col, n, power, dx, dy);
  world.mists.push({ x, y, col, r0: S * .15, r1: S * .9 * power, age: 0, dur: .55 });
  // the stain it leaves on the wall (fxkit.js): the juice soaking into the wood, wet and lit at first, drying; a run
  // or two creeping down from it. The wall's stains fade slowly (see step).
  FX.stain(x, y, col, power);
}
// juice in flight only (no stain, no mist): the drops and a fine spray
function juiceDrops(x, y, col, n = 18, power = 1, dx = 0, dy = 0) {
  for (let i = 0; i < n; i++) {
    // most of the juice sprays along the stroke and out of the cut, some everywhere
    const along = Math.random() < .6, a = along ? Math.atan2(dy, dx) + (Math.random() - .5) * 1.4 + (Math.random() < .5 ? Math.PI / 2 : -Math.PI / 2) * .6
                                                  : Math.random() * Math.PI * 2;
    const v = (160 + Math.random() * 620) * power;
    world.drops.push({ x, y, vx: Math.cos(a) * v + dx * 220, vy: Math.sin(a) * v - 140 + dy * 220,
                       r: 1.6 + Math.random() ** 2 * 5.5 * power, col, life: .45 + Math.random() * .6, juice: true });
  }
  for (let i = 0; i < 14 * power; i++) {     // and a fine spray, fast and short-lived
    const a = Math.random() * Math.PI * 2, v = (500 + Math.random() * 700) * power;
    world.drops.push({ x, y, vx: Math.cos(a) * v + dx * 200, vy: Math.sin(a) * v - 60 + dy * 200, r: .6 + Math.random() * .8, col,
                       life: .18 + Math.random() * .25, juice: true, spray: true });
  }
}

// Juice in the eye (owner, 2026-12-04: "splatters that get on your camera almost as if juice is hitting you in the
// eye"): a drop leaves the cut and flies AT the camera - small and far at first, growing fast as it comes (it keeps
// the scene's slow motion, but never slower than a third) - and hits the glass: a flash, the splat punching out
// past its size and settling, a ring of satellite droplets flung out round it. Then it clings, out of focus, a wet
// rim and a glint on it, sags a few pixels and fades within two seconds. Small and few, never more than five at once
// (two on a phone), one every 0.38 s at most, kept above the HUD; it never slides down the screen (the old big
// splash was taken off for that, owner 2026-11-18).
let lensNext = 0;
function lensShot(x, y, col, power = 1) {
  if (state.skip || REDUCED || !W) return;
  const now = performance.now();
  if (now < lensNext || world.lens.length >= (PHONE ? 2 : 5)) return;
  lensNext = now + 380;
  const sx = W / 2 + (x - cam.x) * cam.ze, sy = H / 2 + (y - cam.y) * cam.ze;   // where the cut is on screen
  const R = (95 + Math.random() * 85) * power * Math.max(.55, Math.min(1.2, Math.min(W, H) / 760));
  const bx = W / 2, by = GY + 2 * S;                    // it flies out from the board towards the viewer
  let tx = sx + (sx - bx) * .55 + (Math.random() - .5) * W * .26, ty = sy + (sy - by) * .45 + (Math.random() - .5) * H * .22;
  tx = Math.max(R * .7, Math.min(W - R * .7, tx)); ty = Math.max(R * .7, Math.min(GY + 4 * S - R * .4, ty));
  const r = Math.random;
  world.lens.push({ col, sx: Math.max(0, Math.min(W, sx)), sy: Math.max(0, Math.min(H, sy)), x: tx, y: ty, R, t: 0, fly: .16 + r() * .08, age: -1,
                    ang: r() * 6.3, splat: Math.floor(r() * 4), dur: 2.2 + r() * .8, vy: 0,
                    dots: Array.from({ length: PHONE ? 5 : 8 + Math.floor(r() * 6) }, () => ({ a: r() * 6.3, d: .62 + r() ** 1.6 * .95, r: .025 + r() * .06, el: 1.2 + r() * 1.8 })),
                    trails: r() < .5 ? [{ dx: (r() - .5) * R * .5, w: R * (.05 + r() * .05), len: 0, max: R * (.25 + r() * .5), v: 14 + r() * 22 }] : [] });
}
// the splat as it sits on the lens: the juice render, tinted, softened (out of focus) and kept small; built once per
// splat and colour
const lensCache = new Map();
function lensSprite(i, col) {
  const key = i + col;
  if (lensCache.has(key)) return lensCache.get(key);
  const src = SPLATS[i];
  if (!src || !src.complete || !src.naturalWidth) return null;
  // tinted at its own small size (not through the full-size tint cache: ~0.5 MB a colour there, 0.16 MB here)
  const n = PHONE ? 128 : 200, mk = () => { const c = document.createElement("canvas"); c.width = c.height = n; return [c, c.getContext("2d")]; };
  const k = n * .84 / Math.max(src.naturalWidth, src.naturalHeight), w = src.naturalWidth * k, h = src.naturalHeight * k, ox = (n - w) / 2, oy = (n - h) / 2;
  const [t, tx] = mk();
  tx.drawImage(src, ox, oy, w, h);
  tx.globalCompositeOperation = "multiply"; tx.fillStyle = col; tx.fillRect(0, 0, n, n);   // colour x the liquid's shading
  tx.globalCompositeOperation = "destination-in"; tx.drawImage(src, ox, oy, w, h);         // back to its own outline
  tx.globalCompositeOperation = "source-over";
  // shaded like a thick drop lit from the top left (visual pass, 2026-12-13): a pale sheen high and left, a darker
  // belly low and right, and a bright rim on the lit edge (the shape less a copy of itself nudged away from the light)
  tx.globalCompositeOperation = "source-atop";
  const sg = tx.createLinearGradient(n * .2, n * .14, n * .84, n * .9);
  sg.addColorStop(0, "rgba(255,255,255,.3)"); sg.addColorStop(.42, "rgba(255,255,255,0)"); sg.addColorStop(.56, "rgba(0,0,0,0)"); sg.addColorStop(1, "rgba(0,0,0,.44)");
  tx.fillStyle = sg; tx.fillRect(0, 0, n, n);
  const [rm, rx] = mk();
  rx.drawImage(t, 0, 0); rx.globalCompositeOperation = "destination-out"; rx.drawImage(t, n * .013, n * .017);
  rx.globalCompositeOperation = "source-in"; rx.fillStyle = "#fff"; rx.fillRect(0, 0, n, n);
  tx.globalCompositeOperation = "lighter"; tx.globalAlpha = .55; tx.drawImage(rm, 0, 0);
  tx.globalCompositeOperation = "source-over"; tx.globalAlpha = 1;
  const gl = glintsOf(src);
  if (gl) { tx.globalAlpha = .9; tx.drawImage(gl, ox, oy, w, h); }                       // and its gloss on top
  if (PHONE || !("filter" in tx)) { lensCache.set(key, t); return t; }
  const [c, x] = mk();                                     // out of focus: a soft copy, the sharp one faint over it
  x.filter = "blur(1.4px)"; x.drawImage(t, 0, 0); x.filter = "none"; x.globalAlpha = .55; x.drawImage(t, 0, 0);
  lensCache.set(key, c);
  return c;
}
function drawLens() {
  const drop = FX.sprite.droplet, glow = FX.sprite.glow;
  for (const L of world.lens) {
    if (L.age < 0) {                           // in flight towards the lens: it grows as it comes
      const k = Math.min(1, L.t / L.fly), e = k * k, x = L.sx + (L.x - L.sx) * e, y = L.sy + (L.y - L.sy) * e, r = L.R * (.03 + .3 * k * k * k);
      g.globalAlpha = .95; g.drawImage(drop(L.col), x - r, y - r, r * 2, r * 2);
      g.globalCompositeOperation = "lighter"; g.globalAlpha = .3 * k;
      g.drawImage(glow(L.col), x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4);
      g.globalCompositeOperation = "source-over";
      continue;
    }
    const a = L.age, s = a < .09 ? .55 + .55 * Math.sin(a / .09 * Math.PI / 2) : 1.1 - .1 * Math.min(1, (a - .09) / .14);
    const fade = 1 - Math.max(0, (a - L.dur * .55) / (L.dur * .45)), R = L.R * s;
    if (a < .16) {                             // the hit: the whole view blinks the juice's colour, a flash where it lands
      const k = 1 - a / .16;
      g.globalAlpha = .1 * k; g.fillStyle = L.col; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = "lighter"; g.globalAlpha = .55 * k;
      g.drawImage(glow(L.col), L.x - R * 1.5, L.y - R * 1.5, R * 3, R * 3);
      g.globalAlpha = .35 * k; g.drawImage(glow("#fff2d0"), L.x - R * .7, L.y - R * .7, R * 1.4, R * 1.4);
      g.globalCompositeOperation = "source-over";
    }
    g.fillStyle = L.col;
    for (const t of L.trails) {                // a short run below it
      g.globalAlpha = .4 * fade;
      g.fillRect(L.x + t.dx - t.w / 2, L.y, t.w, t.len);
      g.beginPath(); g.arc(L.x + t.dx, L.y + t.len, t.w * .8, 0, Math.PI * 2); g.fill();
    }
    for (const d of L.dots) {                  // the droplets flung out round it, stretched along their flight
      const dd = d.d * L.R * Math.min(1, s * 1.05), x = L.x + Math.cos(d.a) * dd, y = L.y + Math.sin(d.a) * dd, r = d.r * L.R;
      g.globalAlpha = .72 * fade;
      g.beginPath(); g.ellipse(x, y, r * d.el, r, d.a, 0, Math.PI * 2); g.fill();
      g.globalAlpha = .5 * fade; g.drawImage(drop(L.col), x - r * .7, y - r * .7, r * 1.4, r * 1.4);
    }
    const st = lensSprite(L.splat, L.col);
    if (st) {
      const sh = lensSprite(L.splat, "#000000");           // its shadow on the scene behind the glass, low and right
      if (sh) { g.save(); g.translate(L.x + R * .045, L.y + R * .07); g.rotate(L.ang); g.globalAlpha = .26 * fade; g.drawImage(sh, -R, -R, R * 2, R * 2); g.restore(); }
      g.save(); g.translate(L.x, L.y); g.rotate(L.ang);
      g.globalAlpha = .86 * fade; g.drawImage(st, -R, -R, R * 2, R * 2);
      g.restore();
    }
    // the light catching the wet juice on the glass: a soft glint up and left of its heart
    g.globalCompositeOperation = "lighter"; g.globalAlpha = .45 * fade;
    g.drawImage(glow("#fff2d0"), L.x - R * .45, L.y - R * .4, R * .42, R * .24);
    g.globalCompositeOperation = "source-over";
  }
  g.globalAlpha = 1;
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
    juice(f.x, f.y, col, iai ? 26 : 22, (f.id === "JM" ? 2 : 1) * (iai ? 1.25 : 1), dx, dy);
    FX.cut(f, dx, dy);                       // beads, chunks, seeds, sparkles; a special fruit's burst
    SFX.squish(f.id);
    // now and then the juice comes straight at the camera (owner, 2026-12-04): the big and heavy cuts more often
    const lensP = style === "iai" ? .55 : style === "wedges" ? .45 : f.id === "H1" || f.id === "JM" ? .3 : style === "half" ? .08 : .18;
    if (Math.random() < lensP) lensShot(f.x, f.y, col, f.id === "JM" ? 1.3 : 1);
  };
  world.cuts.push({ x: f.x, y: f.y, ang: Math.atan2(dy, dx), len: f.size * (iai ? .75 : .6), col, age: 0, dur: iai ? .32 : .22 });
  if (iai && pair.length) {
    juiceDrops(f.x, f.y, col, 5, .45, dx, dy);   // a thin spray as the blade passes; the rest when it comes apart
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
    juiceDrops(p.x, p.y, p.col, 7, .55, ux, uy);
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

/* ---------------------------------------------------------------- a wave */
let curWave = 0;
const fruitAt = (fruits, r, c) => fruits.find(o => o.r === r && o.c === c);
// Every fruit of a wave is dropped on its own from just above the top edge, from rest-ish, and falls under
// gravity with its own air drag (a bigger fruit falls a touch faster), a little sideways drift and a rocking
// tilt. Each one's drop time is solved backwards from its own fall time, so that the wave passes through
// the board around one moment (the cut) - the lower rows leave first - but every fruit is a fraction of a
// second early or late, so the 4x4 streams through loose rather than as a block. After the cut nothing is
// done to them: they keep falling and leave the screen one by one.
function fallTime(dy, v0, vt, g) {
  const k = g / (vt * vt), h = 1 / 240;
  let y = 0, v = v0, t = 0;
  while (y < dy && t < 6) { v += (g - k * v * Math.abs(v)) * h; y += v * h; t += h; }
  return t;
}
function dropBoard(e, catchIt = false) {
  curWave++;
  const pace = Math.min(1.7, e.pace * (e.frenzy ? 1.1 : 1));
  const FALL = .95;  // overall fall speed: 10% slower (owner, 2026-11-18), then a touch quicker (2026-12-04: "slightly faster")
  const g = 720 * (H / 786) * pace * pace * FALL * FALL;   // a touch floaty: they fall a little slower than real   // so the bottom row is still on screen when the last fruit pops
  const jobs = (e.power || []).length + (e.wins || []).length + ((e.scatters || []).length >= 3 ? 1 : 0) + (e.bomb ? 2 : 0);
  const work = .1 + jobs * .08;
  const fruits = [];
  // The 4x4 comes down as one square formation (owner, 2026-12-03: "closer together and more in a square while
  // still falling somewhat dynamic"): every fruit spawns out of sight above the frame exactly one fall-length above
  // its own cell, so the rows come in stacked as a block; they share one terminal speed while in formation, and a
  // small jitter in place, speed, drift and tilt keeps it reading as real fruit. Each drop time is still solved
  // backwards, so at the cut every fruit is on its own cell. Once released they fall at their own speeds again.
  // A wave with something to cut is caught (catchIt): each fruit brakes onto its cell, the formation settles dead
  // in the middle of the board and sinks on slowly (CATCH_V) while it is played, until releaseBoard() lets it go.
  const reach = GY + 3.5 * S + S * .9 + S * .75 * 1.25;   // one fall-length: the bottom row from just above the frame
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
      fruits.push(f);
      world.fruit.push(f);
    }
  }
  const need = fruits.map(f => fallTime(f.ty - f.y0, f.v0, f.vt, g));
  const cut = simClock + .03 + Math.max(...need);            // when the formation sits on the board
  fruits.forEach((f, i) => { f.dropAt = cut - need[i]; delete f.ty; });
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
  const slowTo = e.frenzy ? .3 : .1;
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
  if (catchIt && e.wins.length && sc0.length < 2) {
    await near;
    timeSlow(slowTo, 300, !e.frenzy);
    SFX.music.duck(e.frenzy ? .75 : .5, 500);
    ring(W / 2, GY + 2 * S, "#ffe2a8", S * .6, S * 4.4, .7, 3, .28);   // time slows: a ripple out of the board
  }
  await hang;
  if (heat > .15 && !e.bomb) { grade.dangerTo = 0; grade.warm = Math.max(grade.warm, .2 * heat); }
  // the wave reaches the board: a soft bloom of the room's light behind it, and a sheen runs across the formation
  if (!state.skip) {
    FX.glowFlash(W / 2, GY + 2 * S, e.frenzy ? "#ffae42" : "#ffe2a8", S * 6.5, .5, e.frenzy ? .22 : .3);
    if (!REDUCED) world.sweeps.push({ t: 0, dur: e.frenzy ? .4 : .55 });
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
    await swipe(f.x - S * .7, f.y + S * .5, f.x + S * .7, f.y - S * .5, 110, p.kind === "mult" ? "#b9a2ff" : "#bff0ff", 16);
    q.x = f.x; q.y = f.y;
    slice(f, 1, -.7);
    if (p.kind === "mult") {
      pop(q.x, q.y, `x${p.value}`, "#bfe4ff", S * .55, 1.1, 70);
      ring(q.x, q.y, "#9ad7ff", S * .2, S * 1.4, .55, 10);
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
    await sleep(40);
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
    if (tsc.to > slowTo + .01) {                      // (not already slowing as it landed: a wave caught without the early slow-down)
      timeSlow(slowTo, 300, !e.frenzy);
      SFX.music.duck(e.frenzy ? .75 : .5, 500);
    }
    // one gentle push-in on everything that pays, held for the whole wave (owner, 2026-12-04: the camera panning
    // from line to line was annoying); the lines are picked out and cut in turn inside that one shot. A little
    // quicker than before ("gameplay slightly faster"); an iai line waits for its fruit to come apart.
    const iaiWait = w => (lineStyle(e, w, e.wins.indexOf(w)) === "iai" && !REDUCED ? 260 : 0);
    camFocus(e.wins.flatMap(lineFruit));
    if (solo) {
      await sleep(220);
      for (let i = 0; i < e.wins.length; i++) {
        await lockLine(e.wins[i], 62);                // each fruit picked out, then the blade
        await cutLine(e.wins[i]);
        await sleep(Math.max(i < e.wins.length - 1 ? 110 : 170, iaiWait(e.wins[i])));   // hold on the juice in slow motion
      }
    } else {
      await sleep(e.frenzy ? 110 : 200);
      // every paying line picked out at once (each line's fruit one after another), then the blades
      await Promise.all(e.wins.map(w => lockLine(w, e.frenzy ? 34 : 45)));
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
      const f0 = e.wins.flatMap(lineFruit).find(Boolean);   // and the juice flies at the camera
      if (f0) { const jc = ((META.fruit[SPRITE(f0.id)] || {}).juice) || "#ffd23a"; lensNext = 0; lensShot(f0.x, f0.y, jc, e.combo > 2 ? 1.2 : 1); }
    }
  }
  if (wm > 0) {                                       // the peaches either multiplied this wave's lines or fizzled
    if (e.wins.length) {
      pop(W / 2, GY + S * .45, `${T("LINES")} x${wm}`, "#9ad7ff", Math.max(28, S * .4), 1.3, 40);
      ring(W / 2, GY + S * .45, "#9ad7ff", S * .3, S * 2.2, .6, 10);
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
  cam.maxZ = big ? 1.55 : 1.4;
  camFocus(stars);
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
    camFocus([b]);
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

/* ---------------------------------------------------------------- frenzy */
let frenzyWin = 0;
// what the frenzy did, for the summary line under the total win (cinematic pass): waves survived, multiplier
// peaches sliced, the best single wave (hundredths of the bet, as the events carry it)
const frenzyStats = { waves: 0, peaches: 0, best: 0, xtreme: false };
// Which room the hall is (index.html: the regraded plates inside #bg): "" the red hall, "indigo" Fruit Frenzy,
// "magenta" Xtreme Frenzy, "gold" the win screens. A plate is fetched and decoded before it fades in over the wall, so
// it never pops in half-loaded; one that is no longer shown is hidden again once it has faded (not kept decoded).
const ROOMS = { indigo: ["roomIndigo", "hall_frenzy"], magenta: ["roomMagenta", "hall_xtreme"], gold: ["roomGold", "hall_win"] };
const roomWarm = {}, introWall = {};
let roomNow = "";
// a picture loaded AND decoded before anything shows it (so it is whole on the frame it appears, never a late arrival);
// resolves either way - a plate that cannot be had leaves the red hall up
const pictureReady = (im, src) => new Promise(res => {
  im.addEventListener("load", () => { if (im.decode) im.decode().then(res, res); else res(); }, { once: true });
  loadImg(im, src, 2, res);
});
// A room's plate is the <img> itself, fetched once into the very element that shows it (a CSS background was asked for
// again when first shown, and came late behind the sounds on a slow line). The frenzy rooms also keep a copy for the
// bonus card to stand in (bonusIntro). Asked for again only when the screen has turned (the tall plate).
function warmRoom(name) {
  if (!ROOMS[name]) return Promise.resolve();
  const el = $(ROOMS[name][0]), src = `assets/scene/${ROOMS[name][1]}${matchMedia("(orientation: portrait)").matches ? "_tall" : ""}.webp`;
  if (!el) return Promise.resolve();
  if (el.dataset.src !== src) {
    el.dataset.src = src;
    roomWarm[name] = pictureReady(el, src);
    if (name !== "gold") { const w = new Image(); w.alt = ""; introWall[name] = w; pictureReady(w, src); }
  }
  return roomWarm[name];
}
addEventListener("resize", () => { if (roomNow) warmRoom(roomNow); });
function setRoom(name) {
  roomNow = name;
  if (name) document.body.dataset.room = name; else delete document.body.dataset.room;
  for (const k of Object.keys(ROOMS)) {
    const el = $(ROOMS[k][0]);
    if (!el || k === name || el.hidden) continue;
    el.classList.remove("on");
    setTimeout(() => { if (!el.classList.contains("on")) el.hidden = true; }, 800);
  }
  if (!name) return;
  const el = $(ROOMS[name][0]);
  if (!el) return;
  $("bg").insertBefore(el, $("bulbs"));                     // (the newest room lies over the one it fades in on)
  warmRoom(name).then(() => { if (roomNow !== name) return; el.hidden = false; void el.offsetWidth; el.classList.add("on"); });
}
const hexRGB = hex => { const n = parseInt(hex.slice(1, 7), 16); return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`; };
// The cut (index.html #cut): two lacquer leaves stand shut along the blade's own line, glowing at the seam, while the
// scene behind them changes (`under`), then slip apart and fall away. Resolves as they start to part.
function cutLeaves(ang, col, under, hold = 190, open = 520) {
  const el = $("cut");
  return new Promise(res => {
    const change = () => { if (under) { try { under(); } catch (err) { console.error(err); } } };
    if (!el) { change(); res(); return; }
    el.style.setProperty("--ca", (ang * 180 / Math.PI).toFixed(2) + "deg");
    el.style.setProperty("--cc", hexRGB(col));
    el.style.setProperty("--cd", (open / 1000 / speed()).toFixed(3) + "s");
    el.className = "on shut";
    later(70, change);
    later(hold, () => { el.className = "on open"; res(); });
    later(hold + open + 40, () => { if (el.className === "on open") el.className = ""; });
  });
}
// A katana stroke across the whole screen, a flash, and the screen comes apart along the stroke: the cut into the
// frenzy, back out of it, and into a big win. `under` changes the scene while the leaves are shut. (Skip and reduced
// motion change the scene straight away.)
async function slashWipe(col = "#ffd84a", under = null) {
  if (state.skip || REDUCED) { if (under) under(); return; }
  SFX.swordDraw(); SFX.swoosh();
  // (through the middle of the screen, so the leaves meet on the blade's line)
  const d = H * (.3 + Math.random() * .06) * (Math.random() < .5 ? 1 : -1), x0 = -S * 1.5, x1 = W + S * 1.5, y0 = H / 2 + d, y1 = H / 2 - d;
  const w = swipe(x0, y0, x1, y1, 230, col, Math.max(26, S * .32));
  let parted = null;
  later(150, () => {
    const fl = $("flash");
    fl.style.transition = "none"; fl.style.opacity = ".8";
    requestAnimationFrame(() => { fl.style.transition = "opacity .45s ease-out"; fl.style.opacity = "0"; });
    shake = Math.max(shake, .35); camPunch(.05);
    shock(W / 2, H / 2, Math.hypot(W, H) * .6, .55, col, S * .5);
    parted = cutLeaves(Math.atan2(y1 - y0, x1 - x0), col, under);
  });
  await w;
  await sleep(20);
  if (parted) await parted;
  await sleep(120);
}
// Into and out of the frenzy's room: everything that changes with it, done in one go under the cut
function enterFrenzy(e) {
  document.body.classList.add("frenzy");
  document.body.classList.toggle("xf", !!e.xtreme);
  setRoom(e.xtreme ? "magenta" : "indigo");
  fitMeters();
  FX.setFrenzy(e.xtreme ? 2 : 1);
  const card = $("fsCard");
  card.classList.remove("leaving");
  card.classList.toggle("x", !!e.xtreme);
  paintFs(0, e.maxWaves || 50, e.mult || 1, e.bombChance || .05);
  card.classList.add("on");
}
function leaveFrenzy() {
  document.body.classList.remove("frenzy", "xf");
  setRoom("");
  fitMeters();
  FX.setFrenzy(0);
  frostOff();
  const card = $("fsCard");
  if (card.classList.contains("on")) {
    card.classList.add("leaving");
    setTimeout(() => card.classList.remove("on", "leaving"), 380);
  }
}
async function frenzyStart(e) {
  state.frenzy = true;
  frenzyWin = 0;
  Object.assign(frenzyStats, { waves: 0, peaches: 0, best: 0, xtreme: !!e.xtreme });
  METERS.wave(1, e.maxWaves || 50);
  SFX.gong(); SFX.taiko();
  SFX.music.cue("bonusStart");
  setTimeout(() => SFX.music.play("frenzy", 2.6), 600);
  warmRoom(e.xtreme ? "magenta" : "indigo");              // (fetched while the blade is still crossing)
  const intro = bonusIntro(e);
  // the cut: behind the shut leaves the hall becomes the frenzy's room and the bonus card comes up, so the leaves part
  // on the card already standing in the new room
  await slashWipe(e.xtreme ? "#ff6ab0" : "#ffd84a", () => { enterFrenzy(e); intro.show(); });
  await intro.done;
}

// The bonus lands (orleans' bonusIntro, in our paint): the game fades to black, the wall comes up with the
// FRUIT FRENZY lettering (XTREME FRENZY for the bought Xtreme), the waves on offer and how it works, and the
// player's click (or Space / Enter) takes them in: black again, then the frenzy with its counter plate.
// Autoplay holds long enough to read and goes on by itself.
function bonusHow(e) {
  const x = !!e.xtreme;
  return `<p><strong>${T("How the frenzy works")}</strong></p>` +
    `<p>${T("Waves keep falling, faster and faster, for up to")} <b>50</b>. ${T("Every wave may carry a")} <b>${T("bomb")}</b>: ` +
    `${T("the chance starts at")} <b>${+((e.bombChance || .035) * 100).toFixed(1)}%</b> ${T("and rises a little every wave. A bomb ends the frenzy - everything you won is kept.")}</p>` +
    `<p><b>${T("Multiplier peaches")}</b> ${x ? "(x3, x5, x10)" : "(x2, x3, x5, x10)"} ${T("fall in with the fruit: if their wave slices a line, the peaches multiply that wave's line wins. Frost grapes knock the bomb chance back down. Side fruit pays every wave.")}</p>` +
    `<p>${T("Survive all 50 waves to slice the")} <b>${T("Gold Melon")}</b>.</p>`;
}
function bonusIntro(e) {
  const x = !!e.xtreme;
  const wrap = document.createElement("div");
  wrap.className = "bonusintro" + (x ? " x" : "");
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-label", x ? "Xtreme Frenzy" : "Fruit Frenzy");
  wrap.innerHTML =
    `<div class="wall"></div>` +                         // (its picture: the room's own plate, put in below)
    `<div class="inner"><div class="bstack">` +
      `<div class="blogo">${fnHTML(x ? "Xtreme Frenzy" : "Fruit Frenzy", x ? "pink shine" : "red shine")}</div>` +
      `<div class="byou">${fnHTML(T("Up to"), "white")}</div>` +
      `<div class="bnum" aria-label="${e.maxWaves || 50}"><i class="brays" aria-hidden="true"></i><div class="bfig">${numeralRow(String(e.maxWaves || 50))}</div></div>` +
      `<div class="bfs">${fnHTML(T("Frenzy waves"), "gold")}</div>` +
      `<div class="bhow">${bonusHow(e)}</div>` +
      `<div class="bcont">${T("Click or press Space to continue")}</div>` +
    `</div></div>`;
  let phase = 0, hold = null, resolve;
  const done = new Promise(r => { resolve = r; });
  const stack = wrap.querySelector(".bstack");
  const plate = introWall[x ? "magenta" : "indigo"];
  if (plate) wrap.querySelector(".wall").appendChild(plate);
  const fit = () => stack.style.setProperty("--fit", Math.min(1, wrap.clientHeight * .94 / Math.max(1, stack.offsetHeight)).toFixed(3));
  const onKey = ev => { if (ev.code !== "Space" && ev.code !== "Enter") return; ev.preventDefault(); ev.stopPropagation(); go(); };
  const go = () => {
    if (phase !== 1) return;
    phase = 2;
    clearTimeout(hold);
    document.removeEventListener("keydown", onKey, true);
    removeEventListener("resize", fit);
    SFX.tick();
    // the card lifts away and the lights come up on the very room it stood in (the same plate, live behind it): no
    // trip through black any more
    wrap.classList.add("leave");
    setTimeout(() => {
      wrap.classList.remove("black");
      setTimeout(() => { wrap.remove(); resolve(); }, 460);
    }, 380);
  };
  // show(): called under the cut's shut leaves - the card is simply there when they part, its lettering landing
  const show = () => {
    if (phase !== 0) return;
    document.body.appendChild(wrap);
    fit();
    if (document.fonts) document.fonts.ready.then(fit);
    addEventListener("resize", fit);
    wrap.addEventListener("click", go);
    document.addEventListener("keydown", onKey, true);
    wrap.classList.add("now", "black", "up");              // (.now: no fade-in, the leaves are the transition)
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.remove("now")));
    setTimeout(() => {
      phase = 1;
      if (state.auto > 0 || state.replay) hold = setTimeout(go, 3200 / speed());
    }, 420);
  };
  return { show, done };
}
async function frenzyEnd(e) {
  if (e.reason !== "bomb") { banner(T("ALL 50 WAVES!"), ""); await sleep(1400); hideBanner(); }
  await sleep(300);
  state.frenzy = false;
  state.hadFrenzy = true;
  SFX.music.cue("bonusEnd");
  SFX.music.play("base", 2.8);
  await slashWipe("#ffe9a8", leaveFrenzy);            // the cut back out of the frenzy: the red hall behind the leaves
  await sleep(300);
}
async function finale(e) {
  banner("GOLD MELON", T("slice it!"));
  await sleep(1000);
  hideBanner();
  const x = W / 2, y = GY + 2 * S;
  const m = { id: "JM", r: -1, c: -1, wave: -1, mode: "held", vt: 1800, x, y: -S * 2, vx: 0, vy: 0, rot: 0, vr: .4, spin: 0, vs: 1.2, size: S * SIZE.JM, delay: 0, glow: "#ffd700" };
  world.fruit.push(m);
  // drop in and hover
  const t0 = performance.now(), from = m.y;
  await new Promise(res => { const st = () => { const k = Math.min(1, (performance.now() - t0) / (600 / speed())); m.y = from + (y - from) * (1 - (1 - k) ** 3); m.vy = 0; k < 1 ? requestAnimationFrame(st) : res(); }; st(); });
  let acc = 0;
  for (let i = 0; i < e.hits; i++) {
    const a = Math.random() * Math.PI, dx = Math.cos(a) * S * 1.6, dy = Math.sin(a) * S * 1.2;
    swipe(x - dx, y - dy, x + dx, y + dy, 90, "#ffd84a", 14);
    acc += e.perHit;
    juice(x + (Math.random() - .5) * S, y + (Math.random() - .5) * S, "#ff3b4e", 8, .8);
    pop(x + (Math.random() - .5) * S * 1.6, y - S * (0.6 + Math.random() * .6), fmt(fromHundredths(e.perHit)), "#ffe36b", Math.max(16, S * .2), .7, 40);
    m.vr = Math.min(6, m.vr + .3); shake = Math.min(.35, shake + .08);
    SFX.hit(i);
    await sleep(Math.max(55, 150 - i * 4));
  }
  m.mode = "fall";
  slice(m, 1, 0);
  frenzyWin += e.win;
  addWin(e.total);
  pop(x, y, fmt(fromHundredths(e.win)), "#ffd84a", Math.max(36, S * .55), 1.8, 60);
  await sleep(1200);
}

function frost() { $("frost").style.opacity = "1"; }
function frostOff() { $("frost").style.opacity = "0"; }

/* ---------------------------------------------------------------- the meters on the wall */
// (Cinematic pass, 2026-12-03; Engine raters: "limited gameplay depth".) What the math already does, made visible:
//   star collector  base game: a slot lights for each golden star fruit in the wave; three = Fruit Frenzy
//   combo ladder    a drop for each line sliced this wave; x2 at 3 lines, x3 at 5 (the math's combo)
//   wave track      frenzy: wave n of 50 on a rail to the Gold Melon
//   bomb gauge      frenzy: the wave's real bomb chance (the event's bombChance, to its 20% cap); frost grapes ice it
// Only classes and two custom properties change (cine.css draws them); nothing here animates at idle.
const METERS = (() => {
  const q = id => document.getElementById(id);
  const bump = el => { if (!el) return; el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); };
  let coolT = 0;
  return {
    wave(n, max) {
      const n2 = q("mWaveN"), w = q("mWave"); if (!w) return;
      n2.textContent = n;
      w.querySelector("small").textContent = "/" + max;
      w.style.setProperty("--p", Math.max(.02, Math.min(1, n / max)).toFixed(3));
    },
    heat(p, reset = false) {
      const h = q("mHeat"); if (!h) return;
      q("mHeatP").textContent = (+(p * 100).toFixed(1)) + "%";
      h.style.setProperty("--c", (1 - Math.max(.04, Math.min(1, p / .2))).toFixed(3));
      h.classList.toggle("hot", p >= .12);
      if (reset) { h.classList.add("cool"); bump(h); clearTimeout(coolT); coolT = setTimeout(() => h.classList.remove("cool"), 1600 / speed()); }
    },
    tick() { const h = q("mHeat"); if (!h) return; h.classList.remove("tick"); void h.offsetWidth; h.classList.add("tick"); },
  };
})();
// In the top-corner layout (html.narrow) a meter column has to end above the board: it moves up towards the top
// edge, then shrinks to fit, down to 75%, and steps aside when it would have to shrink further (Engine's Popout S,
// 400x225, has no room above the board). Runs from layout() and when the frenzy changes what the column holds.
// (A function declaration: layout() runs before METERS exists.)
function fitMeters() {
  const m = document.getElementById("meters"); if (!m) return;
  const narrow = document.documentElement.classList.contains("narrow");
  for (const col of m.querySelectorAll(".mcol")) {
    col.style.scale = ""; col.style.top = ""; col.classList.remove("mhide");
    if (!narrow) continue;
    const h = col.offsetHeight, room = GY - 4 - col.offsetTop;
    if (!h || h <= room) continue;
    const top = Math.max(6, GY - 4 - h);
    col.style.top = top + "px";
    const k = (GY - 4 - top) / h;
    if (k >= .999) continue;
    if (k >= .75) col.style.scale = k.toFixed(3); else col.classList.add("mhide");
  }
}

/* ---------------------------------------------------------------- side panels */
function paintFs(done, total, mult, bombP) {
  const m = $("fsMult"), was = m.dataset.v;
  m.dataset.v = mult;
  m.innerHTML = numeralRowWhite("x" + mult);
  if (was != null && was !== String(mult) && done > 0) { m.classList.remove("bump"); void m.offsetWidth; m.classList.add("bump"); }
  setBomb(bombP);
}
function setBomb(p, reset = false) {
  METERS.heat(p, reset);                    // (the bomb gauge, cinematic pass)
  const el = $("fsBomb");
  if (!el) return;                          // (the bomb chance is no longer shown on the wall's counter)
  el.innerHTML = numeralRowWhite(Math.round(p * 100) + "%");
  el.classList.toggle("hot", p >= .15);
  el.classList.toggle("cool", reset);
  if (reset) { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
}
function paintMult(v, bump = false) {
  const m = $("fsMult");
  if (!m || m.dataset.v === String(v)) return;
  m.dataset.v = v;
  m.innerHTML = numeralRowWhite("x" + v);
  if (bump) { m.classList.remove("bump"); void m.offsetWidth; m.classList.add("bump"); }
}
function setWave(e) {
  if (!e.frenzy) { frostOff(); return; }
  paintFs(e.n + 1, e.maxWaves || 50, 1, e.bombChance || 0);   // the multiplier is this wave's peaches only
  METERS.wave(e.n + 1, e.maxWaves || 50);
}
function setCombo(e) {
  if (e.frenzy) {
    frenzyWin += e.waveWin;
    if ((e.power || []).some(p => p.kind === "frost")) later(1400, frostOff);
  }
}
function flyTo(x, y, el, text, col) {
  const d = document.createElement("div");
  d.className = "winpop";
  d.textContent = text;
  Object.assign(d.style, { left: x + "px", top: y + "px", fontSize: Math.max(22, S * .35) + "px", color: col, translate: "-50% -50%", transition: `left .55s cubic-bezier(.5,0,.3,1), top .55s cubic-bezier(.5,0,.3,1), opacity .2s .5s` });
  document.body.appendChild(d);
  const r = el.getBoundingClientRect();
  requestAnimationFrame(() => requestAnimationFrame(() => { d.style.left = r.left + r.width / 2 + "px"; d.style.top = r.top + r.height / 2 + "px"; d.style.opacity = "0"; }));
  setTimeout(() => { d.remove(); el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }, 560 / speed());
}

/* ---------------------------------------------------------------- banner, win */
function banner(big, sub, cls = "") {
  const b = $("banner");
  $("bannerBig").innerHTML = fnHTML(big, cls === "bomb" ? "red shine" : "gold shine");
  $("bannerSub").textContent = sub;
  b.className = "banner show " + cls;
}
function hideBanner() { const b = $("banner"); if (b.classList.contains("show")) b.className = b.className.replace("show", "hide"); }
let shownWin = 0;
// a figure mid-count shows whole cents (whole units for a 0-decimal currency), never sub-cent digits
const cents = a => { const step = Math.pow(10, 6 - (({ JPY: 0, IDR: 0, KRW: 0, VND: 0, CLP: 0 })[RGS.state.currency] ?? 2)); return Math.round(a / step) * step; };
function addWin(totalHundredths) {
  const target = fromHundredths(totalHundredths);
  const from = shownWin, t0 = performance.now(), dur = 500;
  shownWin = target;
  if (target > from) bulbsWin();
  const el = $("roundWin");
  $("winStat").classList.toggle("zero", target <= 0);
  const st = () => {
    const k = Math.min(1, (performance.now() - t0) / dur);
    el.textContent = fmt(k < 1 ? cents(from + (target - from) * k) : target);
    if (k < 1) requestAnimationFrame(st);
  };
  st();
  el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop");
}
/* ---------------------------------------------------------------- the round */
async function playEvents(events) {
  const fs = events.find(e => e.type === "frenzyStart");  // a frenzy is coming this round: its room is asked for now
  if (fs) warmRoom(fs.xtreme ? "magenta" : "indigo");
  for (const e of events) {
    if (e.type === "wave") await playWave(e);
    else if (e.type === "frenzyStart") await frenzyStart(e);
    else if (e.type === "finale") await finale(e);
    else if (e.type === "frenzyEnd") await frenzyEnd(e);
  }
  await sleep(500);
}

async function spin(mode = "base") {
  if (mode === "base" && state.boost && modeCost.boost > 0) mode = "boost";
  if (state.playing) { state.skip = true; return; }
  SFX.swordDraw();
  const cost = Math.round(bet() * (modeCost[mode] || 1));
  if (cost > RGS.state.balance) { notice(T("Not enough balance for this bet.")); stopAuto(); return; }
  state.playing = true; state.skip = false; state.mode = mode;
  setButtons(false);
  shownWin = 0; $("roundWin").textContent = fmt(0); $("winStat").classList.add("zero");
  const sb = $("spinBtn");
  sb.classList.remove("spun"); void sb.offsetWidth; sb.classList.add("spun", "armed");
  spinArrows.start();
  let d;
  try {
    d = await RGS.play(bet(), mode);
  } catch (err) {
    state.playing = false; setButtons(true); $("spinBtn").classList.remove("armed");
    handleError(err);
    stopAuto();
    return;
  }
  showBalance(RGS.state.balance, true);
  const rnd = d.round || {};
  await runRound(rnd);
}

// The win screen a round has earned: always after a frenzy (with its summary), and for a spin that pays more than
// OVER_BOARD_AT times the bet (that one is cut into with the katana stroke; the frenzy's own cut has just played).
async function winScreenFor(payout, stake) {
  const hadFrenzy = !!state.hadFrenzy;
  state.hadFrenzy = false;
  const summary = hadFrenzy ? [[T("Waves"), String(frenzyStats.waves)], [T("Peaches"), String(frenzyStats.peaches)],
                               [T("Best wave"), fmt(fromHundredths(frenzyStats.best))]] : null;
  if (!(payout > 0 && (hadFrenzy || payout > OVER_BOARD_AT * stake))) return;
  // (a fault in the win screen must never leave the round open: the spin button would stay dead)
  try { await totalWinScreen(payout, { total: hadFrenzy, summary, cut: !hadFrenzy }); } catch (err) { console.error(err); setRoom(""); document.body.classList.remove("winup"); }
}
async function runRound(rnd) {
  const events = rnd.events || rnd.state || [];
  try { await playEvents(events); } catch (e) { console.error(e); }
  resetCine();
  const payout = rnd.payout != null ? rnd.payout : Math.round((rnd.payoutMultiplier || 0) * (rnd.amount || bet()));
  await winScreenFor(payout, rnd.amount || bet());
  try { await RGS.endRound(); } catch (err) { handleError(err); }
  showBalance(RGS.state.balance);
  state.playing = false; state.skip = false;
  $("spinBtn").classList.remove("armed");
  spinArrows.stop();
  setButtons(true);
  if (state.auto > 0) {
    state.auto--;
    paintAuto();
    if (state.auto > 0) setTimeout(() => spin("base"), 350);
  }
}

/* ---------------------------------------------------------------- HUD wiring */
function fitFigure(el, text) {   // orleans: long figures step down a size
  el.classList.toggle("long", text.length > 12 && text.length <= 16);
  el.classList.toggle("vlong", text.length > 16);
}
/* Balance / Win / Bet always share one size (owner, 2026-11-18): each sits in an equal, fixed column (hud.css), and
   --valk on the bar shrinks all three amounts together just enough that the longest fits its own column. Runs on
   every change of any amount (count-ups included, via MutationObserver, before paint) and on every resize. */
const HUD_VALS = ["balance", "roundWin", "betVal"];
function fitHud() {
  const bar = document.querySelector(".hudbar");
  if (!bar) return;
  const cur = parseFloat(bar.style.getPropertyValue("--valk")) || 1;
  let k = 1;
  for (const id of HUD_VALS) {
    const el = $(id), box = el && el.parentElement;
    if (!box || !el.scrollWidth) continue;
    const cs = getComputedStyle(box);
    const room = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const need = el.scrollWidth / cur + 2;          // the width at full size (+2 for the text shadow)
    if (room > 0 && need > room) k = Math.min(k, room / need);
  }
  k = Math.max(.3, Math.floor(k * 1000) / 1000);
  if (Math.abs(k - cur) > .001) bar.style.setProperty("--valk", k);
}
{
  const mo = new MutationObserver(fitHud);
  for (const id of HUD_VALS) { const el = $(id); if (el) mo.observe(el, { childList: true, characterData: true, subtree: true }); }
  const bar = document.querySelector(".hudbar");
  if (bar && window.ResizeObserver) new ResizeObserver(fitHud).observe(bar);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitHud);
}
function showBalance(a) {
  const el = $("balance");
  el.textContent = fmt(a);
  fitFigure(el, fmt(a));
  $("balanceLbl").innerHTML = `${T("Balance")}<span class="cur">${RGS.currencyName()}</span>`;
}
function refreshBet() {
  const boost = !!state.boost && modeCost.boost > 0, shown = Math.round(bet() * (boost ? modeCost.boost : 1));
  $("betVal").textContent = fmt(shown);
  fitFigure($("betVal"), fmt(shown));
  const st = $("betVal").closest(".hudstat");
  if (st) { st.classList.toggle("boost", boost); const l = st.querySelector(".lbl"); if (l) l.textContent = boost ? T("Boost") : T("Bet"); }
  if (!state.playing && !shownWin) $("roundWin").textContent = fmt(0);
  try { sessionStorage.setItem("juicedojo.bet", String(bet())); } catch (e) { /* ignore */ }
  paintBonus();
  setButtons(!state.playing);
}
function setButtons(on) {
  $("spinBtn").textContent = on ? T("Spin") : T("Skip >>");
  $("betUp").disabled = !on || state.betIdx >= state.bets.length - 1;
  $("betDown").disabled = !on || state.betIdx <= 0;
  $("bonusBtn").disabled = !on || state.replay;
  $("autoBtn").disabled = !(on || state.auto > 0);
}
function notice(msg) {
  const n = $("notice");
  n.textContent = msg; n.classList.add("on");
  clearTimeout(n._t); n._t = setTimeout(() => n.classList.remove("on"), 2600);
}
function handleError(err) {
  const code = err && err.code;
  if (code === "ERR_IPB") return notice(T("Not enough balance for this bet."));
  if (code === "ERR_IS" || code === "ERR_ATE") return fatal("Session expired", "Your session has ended. Reload the game to continue.");
  notice((err && err.message) || "Something went wrong - please try again.");
}
function fatal(title, msg) {
  $("errorTitle").textContent = title; $("errorMsg").textContent = msg; $("errorWrap").hidden = false;
}
$("errorRetry").onclick = () => location.reload();

$("spinBtn").onclick = () => { SFX.unlock(); spin("base"); };
$("betUp").onclick = () => { if (state.betIdx < state.bets.length - 1) { state.betIdx++; refreshBet(); SFX.bet(true); } };
$("betDown").onclick = () => { if (state.betIdx > 0) { state.betIdx--; refreshBet(); SFX.bet(false); } };
$("rapidBtn").onclick = () => {
  state.turbo = !state.turbo;
  $("rapidBtn").classList.toggle("on", state.turbo);
  $("rapidBtn").setAttribute("aria-pressed", state.turbo);
  SFX.toggle();
};
document.addEventListener("keydown", e => {
  if (e.code === "Space" && !e.repeat && document.activeElement.tagName !== "BUTTON" && $("bonusWrap").hidden && $("infoWrap").hidden && !document.querySelector(".bonusintro")
      && !$("intro") && !document.querySelector(".features")) {   // (not under the opening screens)
    e.preventDefault(); if (!state.replay) spin("base");
  }
});

// pop-ups over the bar use orleans' own placePop (hud.js)
function togglePop(id, btn) {
  const p = $(id), open = p.hidden;
  for (const q of ["autoPop", "volPop"]) $(q).hidden = true;
  $("audioBtn").classList.remove("open");
  if (open) { p.hidden = false; placePop(p, btn); if (id === "volPop") btn.classList.add("open"); }
}
document.addEventListener("pointerdown", e => {
  if (!e.target.closest(".hudpop, #autoBtn, #audioBtn")) { $("autoPop").hidden = true; $("volPop").hidden = true; $("audioBtn").classList.remove("open"); }
});

// auto play
function paintAuto() {
  const n = $("autoN");
  n.hidden = !(state.auto > 0);
  n.textContent = state.auto;
  $("autoBtn").classList.toggle("on", state.auto > 0);
}
function stopAuto() { state.auto = 0; paintAuto(); }
$("autoBtn").onclick = () => {
  if (state.auto > 0) { stopAuto(); SFX.autoStop(); return; }
  $("autoBet").textContent = fmt(bet());
  togglePop("autoPop", $("autoBtn"));
};
for (const b of document.querySelectorAll("#autoOpts button")) b.onclick = () => {
  state.autoPick = +b.dataset.n;
  for (const o of document.querySelectorAll("#autoOpts button")) { o.classList.toggle("on", o === b); o.setAttribute("aria-pressed", o === b); }
};
$("autoYes").onclick = () => { $("autoPop").hidden = true; state.auto = state.autoPick; paintAuto(); SFX.autoStart(); if (!state.playing) spin("base"); };

// volume
const vol = { sfx: 80, music: 60 };
try { Object.assign(vol, JSON.parse(localStorage.getItem("juicedojo.vol") || "{}")); } catch (e) { /* ignore */ }
// the music was replaced with calm themes (owner, 2026-11-18): a slider muted for the old ones comes back up once
try { if (localStorage.getItem("juicedojo.musicv") !== "2") { if (vol.music < 20) vol.music = 60; localStorage.setItem("juicedojo.musicv", "2"); localStorage.setItem("juicedojo.vol", JSON.stringify(vol)); } } catch (e) { /* ignore */ }
function paintVol() {
  for (const [k, bar, num] of [["sfx", "sfxBar", "sfxNum"], ["music", "musicBar", "musicNum"]]) {
    $(bar).style.setProperty("--v", vol[k] + "%"); $(num).textContent = vol[k]; $(bar).setAttribute("aria-valuenow", vol[k]);
  }
  $("audioBtn").classList.toggle("off", vol.sfx === 0 && vol.music === 0);
  SFX.setVolume(vol.sfx / 100, vol.music / 100);
}
for (const [k, bar] of [["sfx", "sfxBar"], ["music", "musicBar"]]) {
  const el = $(bar);
  const set = x => { const r = el.getBoundingClientRect(), was = vol[k]; vol[k] = Math.round(Math.max(0, Math.min(1, (x - r.left) / r.width)) * 100); paintVol(); if (Math.floor(was / 5) !== Math.floor(vol[k] / 5)) SFX.sliderTick(); try { localStorage.setItem("juicedojo.vol", JSON.stringify(vol)); } catch (e) { /* */ } };
  el.addEventListener("pointerdown", e => { el.setPointerCapture(e.pointerId); el.classList.add("dragging"); set(e.clientX); });
  el.addEventListener("pointermove", e => { if (el.hasPointerCapture(e.pointerId)) set(e.clientX); });
  el.addEventListener("pointerup", () => el.classList.remove("dragging"));
  el.addEventListener("keydown", e => { if (e.key === "ArrowRight" || e.key === "ArrowUp") { vol[k] = Math.min(100, vol[k] + 5); paintVol(); } if (e.key === "ArrowLeft" || e.key === "ArrowDown") { vol[k] = Math.max(0, vol[k] - 5); paintVol(); } });
}
$("audioBtn").onclick = () => { SFX.unlock(); togglePop("volPop", $("audioBtn")); };
/* The HUD's sounds, as zeqpz/orleans (owner, 2026-11-18): a tick when a mouse pointer arrives on a button, a click
   under every press, the menus' open / close swish (watched on the panels themselves, so the button, Escape and a
   click outside all sound the same), the bonus buy's pop, and a hum while the pointer rests on the Bonus button. */
{
  let over = null, lastHover = 0;
  document.addEventListener("pointerover", ev => {
    if (ev.pointerType && ev.pointerType !== "mouse") return;
    const b = ev.target.closest && ev.target.closest("button");
    if (b === over) return;
    over = b;
    if (!b || b.disabled || b.id === "bonusBtn") return;
    const t = performance.now();
    if (t - lastHover < 60) return;
    lastHover = t;
    SFX.uiHover();
  });
  document.addEventListener("pointerdown", ev => {
    const b = ev.button === 0 && ev.target.closest && ev.target.closest("button");
    if (b && !b.disabled && b.id !== "spinBtn") SFX.uiClick();
  }, true);
  const watch = (id, open, close) => {
    const el = $(id);
    if (!el) return;
    let was = el.hidden;
    new MutationObserver(() => { if (el.hidden === was) return; was = el.hidden; (was ? close : open)(); })
      .observe(el, { attributes: true, attributeFilter: ["hidden"] });
  };
  watch("infoWrap", () => SFX.menuOpen(), () => SFX.menuClose());
  watch("bonusWrap", () => { SFX.menuOpen(); SFX.capPop(); }, () => SFX.menuClose());
  watch("autoPop", () => SFX.menuOpen(), () => SFX.menuClose());
  watch("volPop", () => SFX.menuOpen(), () => SFX.menuClose());
  const bb = $("bonusBtn");
  let stopHum = null;
  const endHum = () => { if (stopHum) { stopHum(); stopHum = null; } };
  bb.addEventListener("pointerenter", ev => { if (ev.pointerType && ev.pointerType !== "mouse") return; if (!bb.disabled && !stopHum) stopHum = SFX.hold("hoverLoop"); });
  bb.addEventListener("pointerleave", endHum);
  bb.addEventListener("pointerdown", endHum);
  addEventListener("blur", endHum);
  document.addEventListener("visibilitychange", () => { if (document.hidden) endHum(); });
}

// rules
$("menuBtn").onclick = () => { $("rulesBody").innerHTML = RULES.html({ T, fmt, bet: bet(), cost: modeCost.bonus, xcost: modeCost.extremebonus, boost: modeCost.boost, social: RGS.social }); RULES.paint(SHEETS, META, drawFruit); $("infoWrap").hidden = false; };
$("infoClose").onclick = () => { $("infoWrap").hidden = true; };
$("infoWrap").addEventListener("pointerdown", e => { if (e.target === $("infoWrap")) $("infoWrap").hidden = true; });

// bonus shop
// The shop's cards (orleans' format), in order. A mode the RGS does not offer shows no card.
const BUYS = [
  { mode: "bonus", key: "frenzy", title: "Fruit Frenzy", desc: "Up to 50 waves until a bomb. Peaches multiply their wave's lines.", heat: 3, acc: "#F2B230", icon: "assets/bonus/icon_frenzy.webp" },
  { mode: "extremebonus", key: "xfrenzy", title: "Xtreme Frenzy", desc: "Starts at x3. Peaches x3 or more, bombs climb slower.", heat: 5, acc: "#ff5fa2", icon: "assets/bonus/icon_xfrenzy.webp", x: true },
  // Bonus Boost is not a buy: it is switched on, and every base spin after it is a boosted one (spin)
  { mode: "boost", key: "boost", title: "Bonus Boost", desc: "Every spin 1.6x as likely to land Fruit Frenzy.", heat: 2, acc: "#F2B230", toggle: true },
];
// the Boost card's banner mark: "1.6x" in vector, as orleans draws it
const BOOST_MARK = `<svg class="bs16" viewBox="0 0 200 110" aria-hidden="true">
  <g transform="rotate(-7 100 58)">
    <text class="glow" x="100" y="80" text-anchor="middle" font-size="78" fill="none" stroke="#F2B230" stroke-width="14" opacity=".35" style="filter:blur(6px)">1.6x</text>
    <text x="100" y="80" text-anchor="middle" font-size="78" fill="#F2B230" stroke="#000" stroke-width="11">1.6x</text>
    <path d="M62 84 q3 16 0 22 a4 4 0 0 0 8 0 q-3 -6 0 -22z M128 86 q2 10 0 14 a3.4 3.4 0 0 0 7 0 q-2 -4 0 -14z" fill="#F2B230" stroke="#000" stroke-width="3"/>
    <text x="100" y="80" text-anchor="middle" font-size="78" fill="none" stroke="#fff" stroke-width="1.6" opacity=".55" transform="translate(-2 -3)">1.6x</text>
  </g></svg>`;
const fmtMult = c => (Math.round(c * 100) / 100).toString();
let bshopArmed = null, bshopArmT = 0;
function bshopCard(o) {
  const card = document.createElement("div");
  card.className = "bscard" + (o.x ? " x" : "") + (o.toggle ? " tog" : "");
  card.dataset.mode = o.mode;
  card.style.setProperty("--acc", o.acc);
  const ban = document.createElement("div");
  ban.className = "bsban";
  if (o.toggle) { ban.classList.add("boostban"); ban.innerHTML = BOOST_MARK; }
  const art = new Image();
  art.className = "bsart"; art.alt = ""; art.draggable = false;
  art.onload = () => ban.classList.add("art");
  art.onerror = () => art.remove();
  art.src = `assets/bonus/banner_${o.key}.webp`;
  ban.append(art);
  if (o.icon) {
    const ic = new Image();
    ic.className = "bsico"; ic.alt = ""; ic.draggable = false; ic.src = o.icon;
    ban.append(ic);
  }
  card.append(ban);
  card.insertAdjacentHTML("beforeend",
    `<div class="bsbody"><div class="bspips">${Array.from({ length: 5 }, (_, i) => `<i class="${i < o.heat ? "on" : ""}"></i>`).join("")}</div>` +
    `<div class="bsttl"></div><div class="bsdesc"></div><div class="bsmax"></div></div>` +
    `<div class="bsfoot"><div class="bsprice"></div><div class="bsx"></div><button type="button" class="bsget"></button></div>`);
  card.querySelector(".bsttl").textContent = T(o.title);
  card.querySelector(".bsdesc").textContent = T(o.desc);
  card.querySelector(".bsget").addEventListener("click", () => bshopGet(o));
  return card;
}
function bshopGet(o) {
  if (o.toggle) {   // Bonus Boost: on or off for the spins that follow
    state.boost = !state.boost;
    SFX.toggle();
    refreshBet();
    return;
  }
  if (bshopArmed !== o.mode) {   // the first press asks; the second, within a few seconds, buys
    bshopArmed = o.mode;
    clearTimeout(bshopArmT);
    bshopArmT = setTimeout(() => { bshopArmed = null; paintBonus(); }, 4000);
    SFX.tick();
    paintBonus();
    return;
  }
  bshopArmed = null; clearTimeout(bshopArmT);
  closeBonus();
  SFX.unlock();
  SFX.buyConfirm();
  spin(o.mode);
}
function paintBonus() {
  const wrap = $("bonusWrap");
  if (!wrap || wrap.hidden) return;
  const row = $("bshopRow");
  const live = BUYS.filter(o => modeCost[o.mode] > 0);
  if (row.dataset.modes !== live.map(o => o.mode).join()) {
    row.replaceChildren(...live.map(bshopCard));
    row.dataset.modes = live.map(o => o.mode).join();
  }
  for (const card of row.children) {
    const o = BUYS.find(x => x.mode === card.dataset.mode), cost = modeCost[o.mode], price = Math.round(cost * bet());
    const over = price > RGS.state.balance, btn = card.querySelector(".bsget"), armed = bshopArmed === o.mode;
    card.querySelector(".bsprice").textContent = fmt(price);
    card.querySelector(".bsx").textContent = o.toggle ? T(`${fmtMult(cost)}× per spin`) : T(`${fmtMult(cost)}× bet`);
    card.querySelector(".bsmax").textContent = T("Max win") + " x" + MAX_WIN.toLocaleString("en-US");
    if (o.toggle) {
      card.classList.toggle("on", !!state.boost);
      btn.classList.toggle("lit", !!state.boost);
      btn.setAttribute("aria-pressed", String(!!state.boost));
      btn.textContent = state.boost ? T("On") : T("Activate");
      btn.disabled = false;
      continue;
    }
    card.classList.toggle("on", armed);
    btn.classList.toggle("armed", armed && !over);
    btn.textContent = over ? T("Low balance") : armed ? T("Confirm") : T("Get");
    btn.disabled = over;
  }
  $("bonusTitle").textContent = T("Bonus Buy");
  $("bshopPlayLbl").textContent = T("Play");
  $("bshopBal").textContent = fmt(RGS.state.balance);
  $("bonusBetVal").textContent = fmt(bet());
  $("bonusBetUp").disabled = state.betIdx >= state.bets.length - 1;
  $("bonusBetDown").disabled = state.betIdx <= 0;
}
function closeBonus() {
  $("bonusWrap").hidden = true;
  $("bonusBtn").classList.remove("open");
}
function openBonus() {
  if (state.replay || !RGS.state.authenticated || state.playing) return;
  if (!$("bonusWrap").hidden) { closeBonus(); return; }
  $("autoPop").hidden = true; $("volPop").hidden = true;
  $("bonusWrap").hidden = false;
  $("bonusBtn").classList.add("open");
  bshopArmed = null;
  paintBonus();
  fitBonus();
}
// a short window: the whole shop shrinks to fit rather than running off the screen (orleans' fitBonus)
function fitBonus() {
  const pop = document.querySelector("#bonusWrap .bonuspop"), panel = document.querySelector("#bonusWrap .bshop");
  if (!pop || !panel || $("bonusWrap").hidden) return;
  const k = Math.min((innerHeight - 28) / (panel.offsetHeight + 12), (innerWidth - 28) / (panel.offsetWidth + 12));
  pop.style.scale = k < 1 ? k.toFixed(3) : "";
}
addEventListener("resize", fitBonus);
$("bonusBtn").onclick = () => { SFX.unlock(); openBonus(); };
$("bonusClose").onclick = () => closeBonus();
$("bonusBetUp").onclick = () => $("betUp").onclick();
$("bonusBetDown").onclick = () => $("betDown").onclick();
$("bonusWrap").addEventListener("click", e => { if (e.target === $("bonusWrap")) closeBonus(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("bonusWrap").hidden) closeBonus(); });

/* ---------------------------------------------------------------- sound: synthesised, no files */
const SFX = (() => {
  let ac = null, out = null, sv = .8, noiseBuf = null;
  const ensure = () => {
    if (ac) return ac;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      // a phone runs its audio at 32 kHz: every decoded effect and synthesised note is a third smaller than at 48
      if (PHONE) { try { ac = new AC({ sampleRate: 32000 }); } catch (e) { ac = null; } }
      if (!ac) ac = new AC();
      out = ac.createGain(); out.gain.value = sv; out.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { ac = null; }
    return ac;
  };
  const noise = (dur, f0, f1, q, gain, type = "bandpass", t = 0) => {
    if (!ensure() || sv <= 0) return;
    const now = ac.currentTime + t, s = ac.createBufferSource(), f = ac.createBiquadFilter(), gn = ac.createGain();
    s.buffer = noiseBuf; f.type = type; f.Q.value = q;
    const ny = ac.sampleRate / 2 - 50;           // (the phone's 32 kHz context tops out at 16 kHz)
    f.frequency.setValueAtTime(Math.min(ny, f0), now); f.frequency.exponentialRampToValueAtTime(Math.min(ny, Math.max(30, f1)), now + dur);
    gn.gain.setValueAtTime(0.0001, now); gn.gain.exponentialRampToValueAtTime(gain, now + Math.min(.02, dur / 4)); gn.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    s.connect(f); f.connect(gn); gn.connect(out); s.start(now, Math.random() * .5); s.stop(now + dur + .05);
  };
  const tone = (freq, dur, gain = .2, type = "sine", t = 0, slide = 1) => {
    if (!ensure() || sv <= 0) return;
    const now = ac.currentTime + t, o = ac.createOscillator(), gn = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, now); o.frequency.exponentialRampToValueAtTime(freq * slide, now + dur);
    gn.gain.setValueAtTime(0.0001, now); gn.gain.exponentialRampToValueAtTime(gain, now + .01); gn.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(gn); gn.connect(out); o.start(now); o.stop(now + dur + .05);
  };
  // The generated sets (tools/sfx/jd.py -> assets/sfx/sfx.json): each name a few takes; a play picks a take
  // other than the last one and nudges its pitch, so a burst of slices never sounds like one sample.
  const bank = {}, lastTake = {};
  let manifest = null;
  // on a phone a stereo effect is folded to mono as it decodes (half the memory; a phone's speaker is all but mono)
  function mono(buf) {
    if (!PHONE || !buf || buf.numberOfChannels < 2) return buf;
    const m = ac.createBuffer(1, buf.length, buf.sampleRate), d = m.getChannelData(0), L = buf.getChannelData(0), R = buf.getChannelData(1);
    for (let i = 0; i < d.length; i++) d[i] = (L[i] + R[i]) * .5;
    return m;
  }
  async function loadBank(only = null) {
    if (!ensure()) return;
    if (!manifest) { try { manifest = await (await fetch("assets/sfx/sfx.json")).json(); } catch (e) { return; } }
    await Promise.all(Object.entries(manifest).filter(([name]) => (only ? only.includes(name) : true) && !bank[name]).map(async ([name, m]) => {
      bank[name] = { bufs: [], vol: 0 };          // (claimed: a second load never decodes it twice)
      const bufs = await Promise.all(m.files.map(async f => {
        try { return mono(await ac.decodeAudioData(await (await fetch("assets/" + f)).arrayBuffer())); } catch (e) { return null; }
      }));
      bank[name] = { bufs: bufs.filter(Boolean), vol: m.vol == null ? 1 : m.vol };
    }));
  }
  function sample(name, { rate = 1, jitter = .04, gain = 1, take = null } = {}) {
    const set = bank[name];
    if (!ac || !set || !set.bufs.length || sv <= 0) return false;
    let i = take;
    if (i == null) {
      i = Math.floor(Math.random() * set.bufs.length);
      if (set.bufs.length > 1 && i === lastTake[name]) i = (i + 1) % set.bufs.length;
    }
    i = Math.min(i, set.bufs.length - 1);
    lastTake[name] = i;
    const src = ac.createBufferSource(), gn = ac.createGain();
    src.buffer = set.bufs[i];
    src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter) * (state.skip ? 1.12 : 1);
    gn.gain.value = set.vol * gain;
    src.connect(gn); gn.connect(out);
    src.start();
    return true;
  }
  const SLICE = id => (id && id.startsWith("PW") ? "slice_PW" : "slice_" + id);
  let unlocked = false;
  let comboStep = 0;
  // Music (tools/sfx/gen_music.py + pack_music.py, Lyria 3; owner, 2026-11-18: "relaxing, ninja like", and the
  // music should change with the bonus icons, the lines, every kind of win and the bonus). Two calm loops - base and
  // frenzy - cut to whole bars, crossfaded at the bonus. Over them a music director plays in-key stingers on the
  // track's own beat grid (assets/music/music.json: key, mode, BPM): a koto (Karplus-Strong, tuned with an allpass)
  // and a temple bell (inharmonic partials), synthesised at the device's rate so they are crisp, through a soft
  // hall reverb; a low tension pad under the star fruit; swells for big wins; a tape-stop for the bomb.
  // Everything follows the HUD's music slider; a cinematic can duck the loop (gently: quieter, a little darker).
  const music = (() => {
    let mv = .6, bus = null, lp = null, duckG = null, swellG = null, cur = null, want = null, loading = null, meta = {};
    let instIn = null, verbIn = null, pad = null;
    const bufs = {}, kotoCache = {}, bellCache = {};
    const PENTA = { minor: [0, 3, 5, 7, 10], major: [0, 2, 4, 7, 9] };
    const lpTop = () => Math.min(20000, ac.sampleRate / 2 - 50);   // open = 20 kHz, or the phone's 16 kHz ceiling
    const graph = () => {
      if (bus || !ensure()) return !!bus;
      bus = ac.createGain(); bus.gain.value = mv; bus.connect(ac.destination);
      swellG = ac.createGain(); swellG.gain.value = 1; swellG.connect(bus);
      // the loop: low-pass (open) -> duck -> swell -> bus
      lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = lpTop(); lp.Q.value = .5;
      duckG = ac.createGain(); duckG.gain.value = 1;
      lp.connect(duckG); duckG.connect(swellG);
      // the stingers: a little body EQ, straight to the bus (never ducked), and a send into the hall
      const body = ac.createBiquadFilter(); body.type = "peaking"; body.frequency.value = 320; body.gain.value = 2.5; body.Q.value = .9;
      const air = ac.createBiquadFilter(); air.type = "highshelf"; air.frequency.value = 5000; air.gain.value = 2;
      instIn = ac.createGain(); instIn.gain.value = .55;
      instIn.connect(body); body.connect(air); air.connect(bus);
      const verb = ac.createConvolver(); verb.buffer = hall(2.6);
      verbIn = ac.createGain(); verbIn.gain.value = .7;
      verbIn.connect(verb); verb.connect(bus);
      return true;
    };
    function hall(dur) {                          // a soft, dark hall: decaying noise that darkens as it fades
      const sr = ac.sampleRate, n = Math.floor(sr * dur), b = ac.createBuffer(2, n, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = b.getChannelData(ch); let y = 0;
        for (let i = 0; i < n; i++) {
          const k = i / n, a = .62 - .54 * k;
          y += a * ((Math.random() * 2 - 1) - y);
          d[i] = y * Math.exp(-4.2 * k) * (i < sr * .012 ? i / (sr * .012) : 1);
        }
      }
      return b;
    }
    // a koto note: Karplus-Strong, plucked a seventh of the way along, fractional delay by an allpass so it is in tune
    function koto(freq) {
      const key = Math.round(freq * 10);
      if (kotoCache[key]) return kotoCache[key];
      const sr = ac.sampleRate, dur = Math.min(2.6, .9 + 220 / freq), len = Math.floor(sr * dur);
      const buf = ac.createBuffer(1, len, sr), out = buf.getChannelData(0);
      const Ld = sr / freq - .5, N = Math.max(2, Math.floor(Ld)), fr = Ld - N, C = (1 - fr) / (1 + fr);
      const line = new Float32Array(N), pos = Math.max(1, Math.round(N / 7));
      let l = 0;
      for (let i = 0; i < N; i++) { l += .6 * ((Math.random() * 2 - 1) - l); line[i] = l; }
      for (let i = N - 1; i >= pos; i--) line[i] -= .85 * line[i - pos];
      const g = Math.pow(.001, 1 / (dur * freq));
      let idx = 0, last = 0, apX = 0, apY = 0, pk = 0;
      for (let n = 0; n < len; n++) {
        const c = line[idx];
        out[n] = c; pk = Math.max(pk, Math.abs(c));
        const avg = .5 * (c + last) * g; last = c;
        const ap = C * avg + apX - C * apY; apX = avg; apY = ap;
        line[idx] = ap; if (++idx === N) idx = 0;
      }
      const fo = Math.floor(sr * .08);
      for (let n = 0; n < len; n++) out[n] = out[n] / (pk || 1) * .9 * (n > len - fo ? (len - n) / fo : 1);
      return (kotoCache[key] = buf);
    }
    // a temple bell (rin): a few inharmonic partials, each with its own decay; the fundamental beats slowly
    function bell(freq) {
      const key = Math.round(freq * 10);
      if (bellCache[key]) return bellCache[key];
      const sr = ac.sampleRate, dur = 2.4, len = Math.floor(sr * dur), buf = ac.createBuffer(1, len, sr), d = buf.getChannelData(0);
      const parts = [[1, .55, 2.3], [1.0025, .35, 2.0], [2.76, .3, 1.3], [5.40, .14, .8], [8.93, .07, .45]];
      for (const [r, a, t60] of parts) {
        if (freq * r > sr * .45) continue;
        const w = 2 * Math.PI * freq * r / sr, cw = Math.cos(w), sw = Math.sin(w), dk = Math.exp(-Math.log(1000) / (t60 * sr));
        let re = Math.cos(Math.random() * 6.28), im = Math.sqrt(1 - re * re), amp = a;
        for (let n = 0; n < len; n++) { const nr = re * cw - im * sw; im = re * sw + im * cw; re = nr; d[n] += amp * im; amp *= dk; }
      }
      const at = Math.floor(sr * .002);
      let pk = 0; for (let n = 0; n < len; n++) { if (n < at) d[n] *= n / at; pk = Math.max(pk, Math.abs(d[n])); }
      for (let n = 0; n < len; n++) d[n] = d[n] / pk * .85;
      return (bellCache[key] = buf);
    }
    const key = () => meta[cur ? cur.name : want] || meta.base || { tonic: 2, mode: "minor", bpm: 80 };
    // scale degree -> Hz: the pentatonic of the music's key (relative major / minor share its notes), from tonic 4
    function hz(deg, oct = 0, m = key()) {
      const sc = PENTA[m.mode] || PENTA.minor, o = Math.floor(deg / 5), d = ((deg % 5) + 5) % 5;
      return 440 * Math.pow(2, (60 + m.tonic + sc[d] + 12 * (o + oct) - 69) / 12);
    }
    // the next 1/div of a beat on the loop's grid (so a stinger lands in time with the music), or now
    function onGrid(div = 4) {
      const t = ac.currentTime + .015, m = key();
      if (!cur || !m.quantize || mv < .02 || state.skip) return t;
      const q = 60 / m.bpm / div;
      return cur.t0 + Math.ceil((t - cur.t0) / q) * q;
    }
    function note(buf, t, gain = .5, pan = 0, send = .3) {
      const s = ac.createBufferSource(), g = ac.createGain();
      s.buffer = buf; g.gain.value = gain;
      s.connect(g);
      if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(instIn); }
      else g.connect(instIn);
      if (send > 0) { const sg = ac.createGain(); sg.gain.value = send; g.connect(sg); sg.connect(verbIn); }
      s.start(t);
    }
    const run = (degs, t, step, gain = .42, oct = 0, panW = .35) =>
      degs.forEach((d, i) => note(koto(hz(d, oct)), t + i * step, gain * (1 - i * .04), (i / Math.max(1, degs.length - 1) - .5) * panW * 2));
    function swell(db, up = .4, hold = .6, down = 2.5) {
      const t = ac.currentTime, p = swellG.gain;
      p.cancelScheduledValues(t); p.setValueAtTime(p.value, t);
      p.linearRampToValueAtTime(Math.pow(10, db / 20), t + up); p.setValueAtTime(Math.pow(10, db / 20), t + up + hold);
      p.linearRampToValueAtTime(1, t + up + hold + down);
    }
    function padOn() {                            // a low, quiet drone on the tonic and fifth, breathing slowly
      if (pad) return;
      const t = ac.currentTime, out = ac.createGain(), f = ac.createBiquadFilter();
      f.type = "lowpass"; f.frequency.value = 900; f.Q.value = .7;
      out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(.16, t + 1.2);
      f.connect(out); out.connect(bus); const sg = ac.createGain(); sg.gain.value = .5; out.connect(sg); sg.connect(verbIn);
      const oscs = [];
      for (const [deg, det] of [[0, -4], [0, 5], [3, -3], [3, 4], [0, 0]]) {
        const o = ac.createOscillator(); o.type = deg === 0 && det === 0 ? "sine" : "triangle";
        o.frequency.value = hz(deg, deg === 0 && det === 0 ? -2 : -1); o.detune.value = det;
        const g = ac.createGain(); g.gain.value = deg === 0 && det === 0 ? .5 : .22;
        o.connect(g); g.connect(f); o.start(t); oscs.push(o);
      }
      const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = .18; lg.gain.value = 260;
      lfo.connect(lg); lg.connect(f.frequency); lfo.start(t); oscs.push(lfo);
      pad = { out, oscs };
    }
    function padOff(fade = 1.6) {
      if (!pad) return;
      const t = ac.currentTime, p = pad; pad = null;
      p.out.gain.cancelScheduledValues(t); p.out.gain.setValueAtTime(p.out.gain.value, t); p.out.gain.linearRampToValueAtTime(0, t + fade);
      p.oscs.forEach(o => o.stop(t + fade + .1));
    }
    // every koto and bell note a cue can ask for, in a track's key, synthesised ahead a few at a time while the
    // page is idle - so a cue never stalls a frame (the first test spent 210 ms making notes on the spot)
    const warmed = {};
    function prewarm(role) {
      const m = meta[role];
      if (!m || warmed[role]) return;
      warmed[role] = true;
      const jobs = [];
      for (let d = -5; d <= 16; d++) jobs.push(() => koto(hz(d, 0, m)));
      for (const d of [-5, 0, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 14, 16]) jobs.push(() => bell(hz(d, 0, m)));
      const idle = window.requestIdleCallback || (f => setTimeout(f, 30));
      const step = () => { for (let i = 0; i < 3 && jobs.length; i++) jobs.shift()(); if (jobs.length) idle(step); };
      idle(step);
    }
    const load = () => loading || (loading = (async () => {
      try { meta = await (await fetch("assets/music/music.json")).json(); } catch (e) { meta = {}; }
      if (!PHONE) await Promise.all(["base", "frenzy"].map(async n => {   // (a phone streams them: see playStream)
        try { bufs[n] = await ac.decodeAudioData(await (await fetch(`assets/music/${n}.ogg`)).arrayBuffer()); } catch (e) { /* none */ }
      }));
      prewarm("base");
    })());
    // The phone tier: the two loops are streamed through one <audio> element into the same graph (a decoded 2.5-min
    // stereo loop is ~55 MB of float samples; the pair were most of the 176 MB of audio the iPhone 12 profile held).
    // One element, one MediaElementSource, so a change of loop fades the element down, swaps its source and fades up.
    // iOS only lets media start from a press: any later press restarts a loop that should be playing and is not.
    let stream = null;
    function streamEl() {
      if (stream) return stream;
      const el = new Audio();
      el.loop = true; el.preload = "auto"; el.setAttribute("playsinline", "");
      const g = ac.createGain(); g.gain.value = 0;
      try { ac.createMediaElementSource(el).connect(g); g.connect(lp); } catch (e) { /* (no graph: plays straight out) */ }
      stream = { el, g };
      const kick = () => { if (cur && cur.stream && el.paused && mv > 0) el.play().catch(() => {}); };
      for (const ev of ["pointerup", "touchend", "click", "keydown"]) addEventListener(ev, kick, { capture: true, passive: true });
      return stream;
    }
    async function playStream(name, fade) {
      const { el, g } = streamEl();
      if (cur && cur.name === name) return;
      const out = cur ? fade / 2 : 0, t = ac.currentTime;
      if (cur) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + out); }
      cur = { name, stream: true, t0: t + out };
      if (out) await new Promise(r => setTimeout(r, out * 1000));
      if (want !== name) return;
      el.src = `assets/music/${name}.ogg`;
      const t1 = ac.currentTime;
      g.gain.cancelScheduledValues(t1); g.gain.setValueAtTime(0, t1); g.gain.linearRampToValueAtTime(1, t1 + fade / 2);
      cur.t0 = t1;
      el.play().then(() => { if (cur && cur.name === name) cur.t0 = ac.currentTime - el.currentTime; }).catch(() => { /* (waits for a press) */ });
      prewarm(name);
    }
    async function play(name, fade = 2.2) {
      want = name;
      if (!graph()) return;
      // (on a phone the loop starts at once, inside the press that asked for it - iOS will not start it later)
      if (PHONE) { load(); if (!(cur && cur.name === name)) await playStream(name, fade); return; }
      await load();
      if (want !== name || !bufs[name] || (cur && cur.name === name)) return;
      const t = ac.currentTime + .05;
      if (cur) { const o = cur; o.g.gain.cancelScheduledValues(t); o.g.gain.setValueAtTime(o.g.gain.value, t); o.g.gain.linearRampToValueAtTime(0, t + fade); o.src.stop(t + fade + .1); }
      const src = ac.createBufferSource(), g = ac.createGain();
      src.buffer = bufs[name]; src.loop = true;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + fade);
      src.connect(g); g.connect(lp); src.start(t);
      cur = { name, src, g, t0: t };
      prewarm(name);
    }
    function duck(level, ms = 600) {             // 1 = open; lower = quieter and a little darker (never muffled)
      if (!bus) return;
      const t = ac.currentTime, d = Math.max(.03, ms / 1000 / speed());
      for (const [p, v] of [[duckG.gain, Math.max(0, level)], [lp.frequency, level >= .99 ? lpTop() : Math.min(lpTop(), 2200 + 15000 * level * level)]]) {
        p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(v, t + d);
      }
    }
    // the director: what each moment does to the music
    function cue(type, a = {}) {
      if (!graph() || mv <= 0) return;
      const m = key(), beat = 60 / (m.bpm || 80);
      switch (type) {
        case "star": {                           // each bonus icon rings a bell, a step higher than the last
          const i = a.i || 0, t = onGrid(2);
          note(bell(hz([0, 2, 3, 4, 5, 7][Math.min(i, 5)], 1)), t, .5, (i % 2 ? .25 : -.25), .55);
          note(koto(hz([0, 2, 3, 4, 5, 7][Math.min(i, 5)])), t, .3, 0, .3);
          break;
        }
        case "tension": a.on ? padOn() : padOff(); break;
        case "line": {                           // a koto run as long as the line, each line starting higher
          const i = a.i || 0, n = Math.max(3, Math.min(5, a.n || 3));
          run(Array.from({ length: n }, (_, k) => i + k), onGrid(4), beat / 4, .4);
          break;
        }
        case "combo": {                          // a quick glissando up and a bell on top
          const c = a.c || 2, t = onGrid(4), degs = Array.from({ length: 5 + c * 2 }, (_, k) => 2 + k);
          run(degs, t, beat / 8, .34, 0, .5);
          note(bell(hz(degs[degs.length - 1], 0)), t + degs.length * beat / 8, .45, 0, .6);
          swell(1.5, .3, .4, 1.5);
          break;
        }
        case "win": {                            // any win settles on the tonic and fifth, an octave apart
          const t = onGrid(2), big = (a.lines || 1) >= 3;
          note(koto(hz(0, -1)), t, .38, -.2, .35); note(koto(hz(3, -1)), t + .03, .3, .2, .35);
          note(koto(hz(5, -1)), t + .06, .26, 0, .35);
          if (big) note(bell(hz(5, 0)), t + beat / 2, .35, 0, .6);
          break;
        }
        case "side": note(koto(hz(5 + Math.floor(Math.random() * 5))), onGrid(4), .2, Math.random() - .5, .4); break;
        case "mult": { const t = onGrid(4); note(bell(hz(5, 1)), t, .35, -.2, .5); note(bell(hz(7, 1)), t + beat / 4, .35, .2, .5); break; }
        case "frost": { const t = onGrid(4); [7, 9, 11].forEach((d, k) => note(bell(hz(d, 1)), t + k * beat / 6, .18, (k - 1) * .4, .7)); break; }
        case "bigwin": {                         // the loop swells, a two-octave sweep, a bell over it all
          const t = onGrid(2);
          swell(3, .5, 1.2, 3);
          run(Array.from({ length: 11 }, (_, k) => k), t, beat / 8, .36, -1, .6);
          note(bell(hz(10, 0)), t + 11 * beat / 8, .55, 0, .7);
          break;
        }
        case "bonusStart": {                     // the base fades under a slow rising arpeggio and a deep bell
          prewarm("frenzy");
          const t = ac.currentTime + .05;
          note(bell(hz(0, -1)), t, .6, 0, .8);
          run([0, 2, 3, 5, 7, 8, 10], t + .25, beat / 3, .36, 0, .6);
          padOff(.8);
          break;
        }
        case "bonusEnd": {                       // back home: a falling phrase that comes to rest
          const t = onGrid(1);
          run([10, 8, 7, 5, 3, 2, 0], t, beat / 4, .36, 0, .5);
          note(bell(hz(0, 0)), t + 7 * beat / 4, .5, 0, .8);
          break;
        }
        case "bomb": {                           // the music stumbles like a tape stopping, then comes back
          if (!cur) break;
          if (!cur.src) { duck(.2, 120); setTimeout(() => duck(1, 1600), 900); break; }   // (a streamed loop: a hard duck)
          const t = ac.currentTime, r = cur.src.playbackRate;
          r.cancelScheduledValues(t); r.setValueAtTime(1, t); r.linearRampToValueAtTime(.5, t + .45); r.linearRampToValueAtTime(1, t + 2.2);
          cur.t0 += .45 * .25 + 1.75 * .25;      // the time it lost while slowed: keeps the beat grid true
          duck(.25, 120); setTimeout(() => duck(1, 1600), 900);
          break;
        }
      }
    }
    return { play, duck, cue, setVolume(v) { mv = v; if (bus) bus.gain.value = v; },
             debug: () => ({ mv, graph: !!bus, playing: cur && cur.name, want, ctx: ac && ac.state, kotos: Object.keys(kotoCache).length, bells: Object.keys(bellCache).length, pad: !!pad }) };
  })();
  return {
    unlock() { ensure(); if (ac && ac.state === "suspended") ac.resume(); if (!unlocked) { unlocked = true; loadBank(); } music.play(state.frenzy ? "frenzy" : "base"); },
    // the SMUKIEZ ident's sounds (from zeqpz/orleans): decoded first, and only played into audio the page was already
    // allowed to start (a launched iframe with autoplay) - never queued into a suspended context to burst out later
    warmIdent() {
      try { if (navigator.getAutoplayPolicy && navigator.getAutoplayPolicy("audiocontext") === "disallowed") return Promise.resolve(); } catch (e) { /* */ }
      if (!ensure()) return Promise.resolve();
      return loadBank(["introWhoosh", "introHit", "introShimmer", "introOut", "landBrick"]);
    },
    ident(name, rate = 1) { if (ac && ac.state === "running") sample(name, { rate, jitter: 0 }); },
    loadBank,
    music,
    loaded: () => Object.fromEntries(Object.entries(bank).map(([k, v]) => [k, v.bufs.length])),
    setVolume(s, m) { sv = s; if (out) out.gain.value = s; if (m != null) music.setVolume(m); },
    // the cinematic set (tools/sfx/gen_sfx2.py), each with a synth stand-in until it loads
    slowIn() { sample("slowmo_in", { jitter: .02 }) || tone(220, .8, .14, "sine", 0, .35); },
    slowOut() { sample("slowmo_out", { jitter: .02 }) || tone(110, .5, .1, "sine", 0, 3); },
    heartbeat(i = 0) { sample("heartbeat", { rate: 1 + i * .04, jitter: .01, gain: 1 + i * .08 }) || (tone(55, .18, .5, "sine", 0, .7), tone(50, .16, .4, "sine", .2, .7)); },
    starPing(i = 0) { music.cue("star", { i }); sample("star_ping", { gain: .35, jitter: .02 }); },   // the bell is in key; the sparkle on top
    riser() { sample("riser", { jitter: 0 }) || noise(1.8, 300, 6000, 1.2, .25); },
    impact() { sample("impact", { jitter: .02 }) || (noise(1, 700, 40, .6, .9, "lowpass"), tone(55, .9, .6, "sine", 0, .5)); },
    taiko() { sample("taiko", { jitter: .03 }) || tone(80, .6, .6, "sine", 0, .6); },
    gong() { sample("gong", { jitter: .02 }) || [196, 293, 415].forEach(f => tone(f, 2.5, .07, "triangle")); },
    camWhoosh() { sample("cam_whoosh", { jitter: .06 }); },
    swordDraw() { sample("sword_draw", { jitter: .05 }); },
    // synthesised: crisp at the device's rate (the generated takes were dull thuds)
    clack() {      // hyoshigi: two hard wooden modes and a click
      const j = 1 + (Math.random() - .5) * .06;
      tone(1180 * j, .07, .22, "sine", 0, .97); tone(2630 * j, .045, .12, "sine", 0, .97); noise(.025, 5200, 3000, 1.4, .28); },
    // a piece's second cut: a short wet snick (quiet: a line of wedges plays several at once)
    chop() { const j = 1 + (Math.random() - .5) * .12; noise(.05, 5600 * j, 2400, 1.6, .14); noise(.07, 1400 * j, 500, 1.2, .1); },
    // juice hitting the lens: a soft wet slap close to the ear
    lensHit() { const j = 1 + (Math.random() - .5) * .14; noise(.08, 2200 * j, 520, 1.1, .3); tone(150 * j, .07, .16, "sine", 0, .55); noise(.03, 6200, 3800, 2, .08, "bandpass", .03); },
    // the iai beat: the blade's ring in the silence before the fruit comes apart
    iai() { sample("sword_draw", { rate: 1.35, jitter: .03, gain: .7 }); tone(2480, .5, .05, "sine", .02, 1.003); tone(3720, .35, .025, "sine", .02, 1.002); },
    // the HUD's sounds, from zeqpz/orleans (owner, 2026-11-18): click, hover tick, menus, bonus buy, toggles
    uiClick() {
      if (sample("uiClick", { jitter: .03 })) return;
      const j = 1 + (Math.random() - .5) * .08;   // (a small wooden tick until the takes load)
      tone(1650 * j, .028, .07, "sine", 0, .9); noise(.018, 4200, 2600, 1.8, .1); },
    uiHover() { if (ac && ac.state === "running") sample("uiHover", { jitter: .03 }); },   // a hover never opens the audio
    menuOpen() { sample("menuOpen", { jitter: .02 }); sample("swishIn", { jitter: .04 }); },
    menuClose() { sample("menuClose", { jitter: .02 }); sample("swishOut", { jitter: .04 }); },
    capPop() { sample("capPop", { jitter: .03 }); },
    buyConfirm() { sample("buyConfirm", { jitter: 0 }); },
    toggle() { sample("toggle", { jitter: .02 }); },
    sliderTick() { sample("sliderTick", { jitter: .05 }); },
    autoStart() { sample("autoStart", { jitter: 0 }); },
    autoStop() { sample("autoStop", { jitter: 0 }); },
    bet(up = true) { sample("bet", { rate: up ? 1.06 : .94, jitter: .01 }) || tone(up ? 1200 : 900, .04, .06, "square"); },
    // a loop that lasts as long as it is held (the Bonus button's hover hum); returns the function that fades it
    hold(name) {
      const set = bank[name];
      if (!ac || ac.state !== "running" || !set || !set.bufs.length || sv <= 0) return () => {};
      const src = ac.createBufferSource(), gn = ac.createGain(), t = ac.currentTime;
      src.buffer = set.bufs[0]; src.loop = true;
      gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(set.vol, t + .12);
      src.connect(gn); gn.connect(out); src.start(t);
      return () => { const t2 = ac.currentTime; gn.gain.cancelScheduledValues(t2); gn.gain.setValueAtTime(gn.gain.value, t2); gn.gain.linearRampToValueAtTime(0, t2 + .18); src.stop(t2 + .2); };
    },
    swoosh() { sample("swoosh", { jitter: .08 }) || noise(.16, 3800, 900, 1.2, .35); },
    throw() { sample("drop", { gain: .8 }) || noise(.35, 300, 900, .8, .12, "lowpass"); },
    squish(id) {
      if (sample(SLICE(id), { jitter: .05 })) return; const lo = id && id.startsWith("H") ? 1 : 1.3; noise(.18, 1600 * lo, 300, 1.5, .5); tone(180 * lo, .12, .12, "sine", 0, .5); },
    coin(n) {      // the coins: a crisp tick (the line's tune is the music director's koto run)
      if (sample("coin_tick", { rate: 1 + .05 * Math.max(0, n - 3), gain: 1.1 })) return; tone(2400, .05, .06, "square"); },
    combo(c, lines = 3) { music.cue("combo", { c, lines }); },
    chime(n) { for (let i = 0; i < n; i++) setTimeout(() => music.cue("star", { i }), i * 140); },
    power() {
      music.cue("mult");
      if (sample("multiplier")) return; tone(440, .35, .16, "sawtooth", 0, 3); tone(880, .3, .08, "sine", .05, 2); },
    freeze() {
      music.cue("frost");
      if (sample("frost")) return; noise(.6, 6000, 9000, 4, .2, "highpass"); [2637, 3136, 3520].forEach((f, i) => tone(f, .5, .05, "sine", i * .07)); },
    fuse() {
      if (sample("fuse", { jitter: 0 })) return; noise(.6, 5000, 7000, 6, .12, "bandpass"); },
    // the bomb's tick (cinematic pass): a hard metal click over a low thump, a step higher every tick
    bombTick(i = 0) {
      const j = 1 + i * .07;
      tone(1900 * j, .045, .16, "square", 0, .92); noise(.03, 6500, 4000, 2, .3); tone(82, .22, .45, "sine", 0, .6); },
    // the last moment before it goes: a hiss rising to a scream, under the silence
    bombPrime() { noise(.36, 1800, 9500, 1.6, .22, "highpass"); tone(240, .36, .07, "sawtooth", 0, 2.6); },
    // the line lock: a bright wooden tick per fruit, a step up the scale each one
    lockTick(i = 0) { const f = 880 * Math.pow(2, [0, 2, 4, 7, 9, 12][Math.min(i, 5)] / 12); tone(f, .09, .09, "triangle", 0, 1.01); tone(f * 2, .05, .04, "sine"); },
    boom() {
      if (sample("boom", { jitter: .02 })) return; noise(1.2, 900, 40, .6, 1.0, "lowpass"); tone(70, .8, .6, "sine", 0, .4); },
    fanfare() {
      if (sample("frenzy_start", { jitter: 0 })) return; [392, 523, 659, 784, 1047].forEach((f, i) => { tone(f, .3, .14, "square", i * .1); tone(f / 2, .3, .1, "triangle", i * .1); }); },
    coinShower() {
      if (sample("big_win", { jitter: 0 })) return; for (let i = 0; i < 14; i++) tone(1500 + Math.random() * 1500, .14, .06, "triangle", i * .06); },
    hit(i) {
      if (sample("slice_JM", { rate: 1 + Math.min(.35, i * .012), jitter: .03 })) return; noise(.12, 2400 + i * 60, 600, 2, .35); tone(300 + i * 25, .08, .08, "square"); },
    pop() { sample("bump", { rate: 1.6 + Math.random() * .4, gain: .35, jitter: .1 }); },
    tick() {
      if (sample("coin_tick")) return; tone(1200, .04, .06, "square"); },
    bump() {
      if (sample("bump", { jitter: .1, gain: .9 })) return; noise(.07, 500, 200, 1, .18, "lowpass"); },
  };
})();

/* ---------------------------------------------------------------- the Bonus button's FX */
// Sparkles twinkling about the BONUS lettering, a few at a time round its edge (the lightning it had is gone:
// owner, 2026-11-17) - drawn on a small canvas over the button, on while a spin plays too.
(function bonusFx() {
  const btn = $("bonusBtn"), cv = btn && btn.querySelector(".bfx");
  if (!cv || REDUCED || PHONE) return;              // (a phone: no second canvas, nothing ticking at idle)
  const cx = cv.getContext("2d");
  const bolts = [], stars = [];
  let next = .4, lastT = performance.now();
  const jag = (x0, y0, x1, y1, rough, depth) => {   // midpoint displacement
    if (depth === 0) return [[x0, y0], [x1, y1]];
    const mx = (x0 + x1) / 2 + (Math.random() - .5) * rough, my = (y0 + y1) / 2 + (Math.random() - .5) * rough;
    return [...jag(x0, y0, mx, my, rough / 2, depth - 1).slice(0, -1), ...jag(mx, my, x1, y1, rough / 2, depth - 1)];
  };
  const tick = now => {
    if (now - lastT < 31) { requestAnimationFrame(tick); return; }   // (lag pass: twinkles at 30 fps)
    const dt = Math.min(.08, (now - lastT) / 1000); lastT = now;
    const dpr = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    if (!w) { cx.clearRect(0, 0, cv.width, cv.height); requestAnimationFrame(tick); return; }   // (it sparkles on while a spin plays)
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, w, h);
    next -= dt;
    if (next <= 0) {   // a little cluster of twinkles somewhere on the lettering's edge (no lightning: owner, 2026-11-17)
      next = .35 + Math.random() * 1.1;
      const a = Math.random() * Math.PI * 2, rx = w * .27, ry = h * .19;
      const x0 = w / 2 + Math.cos(a) * rx, y0 = h / 2 + Math.sin(a) * ry;
      for (let i = 0; i < 3; i++) stars.push({ x: x0 + (Math.random() - .5) * 40, y: y0 + (Math.random() - .5) * 28, age: 0, dur: .5 + Math.random() * .4, r: 5 + Math.random() * 6 });
    }
    if (Math.random() < dt * 3) stars.push({ x: w * (.2 + Math.random() * .6), y: h * (.3 + Math.random() * .4), age: 0, dur: .6 + Math.random() * .6, r: 4 + Math.random() * 6 });
    cx.lineCap = "round"; cx.lineJoin = "round";
    for (const bo of bolts) {
      bo.age += dt;
      const k = bo.age / bo.dur, on = k < .25 || (k > .45 && k < .7);   // it flickers: on, off, on, gone
      if (!on) continue;
      for (const [col, wd, blur] of [["rgba(255,200,60,.6)", 14, 26], ["rgba(255,236,150,.9)", 7, 12], ["#ffffff", 3.4, 6]]) {
        cx.strokeStyle = col; cx.lineWidth = wd; cx.shadowColor = "#ffcf3a"; cx.shadowBlur = blur;
        for (const path of [bo.pts, bo.fork]) {
          if (!path) continue;
          cx.beginPath(); cx.moveTo(...path[0]); for (const q of path) cx.lineTo(...q); cx.stroke();
        }
      }
    }
    cx.shadowBlur = 0;
    for (const st of stars) {   // four-point twinkles
      st.age += dt;
      const k = st.age / st.dur, a = Math.sin(Math.PI * Math.min(1, k)), r = st.r * (.6 + a * .8);
      cx.globalAlpha = a; cx.fillStyle = "#fff6c8";
      cx.beginPath();
      for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4, rr = i % 2 ? r * .22 : r * 1.6; cx.lineTo(st.x + Math.cos(an) * rr, st.y + Math.sin(an) * rr); }
      cx.closePath(); cx.fill();
    }
    cx.globalAlpha = 1;
    for (let i = bolts.length - 1; i >= 0; i--) if (bolts[i].age > bolts[i].dur) bolts.splice(i, 1);
    for (let i = stars.length - 1; i >= 0; i--) if (stars[i].age > stars[i].dur) stars.splice(i, 1);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();

/* ---------------------------------------------------------------- the opening */
// The studio ident (owner, 2026-11-18: as zeqpz/orleans): the black-and-white SMUKIEZ wordmark (see .intro). It starts
// once its letters are decoded and its sounds are ready (the sounds 400 ms at most), plays its beats with sound where
// the page may already play audio and silently where it may not, then holds while the loading bar fills. Loading
// (art + the RGS) is what ends it - never sooner than the ident has played. Returns { progress(0..1), finish() }.
const INTRO_SIZE = [2736, 1160];
const INTRO_PIECES = { S: [322, 236, 275, 372], M: [615, 246, 388, 362], U: [1021, 240, 325, 368], K: [1364, 236, 283, 372], i: [1665, 245, 119, 363],
                       E: [1802, 245, 292, 363], Z: [2112, 244, 301, 364], swash: [532, 656, 1877, 184], tm: [2417, 242, 125, 73], glow: [-110, -110, 2956, 1380] };
const INTRO_DROP = ["S", "M", "U", "K", "i", "E", "Z"];
let introDone = Promise.resolve();
function runIntro(loaded) {
  const wrap = $("intro"), fill = $("introFill"), word = $("introWord"), pieceEl = {};
  let done = false, settle;
  introDone = new Promise(r => { settle = r; });
  const timers = [], after = (ms, fn) => timers.push(setTimeout(fn, ms)), wait = ms => new Promise(r => setTimeout(r, ms));
  const IDENT = 3300;                                     // ms the ident needs before it may hand over
  const place = (el, [x, y, w, h]) => Object.assign(el.style, { left: (x / INTRO_SIZE[0] * 100) + "%", top: (y / INTRO_SIZE[1] * 100) + "%",
                                                                width: (w / INTRO_SIZE[0] * 100) + "%", height: (h / INTRO_SIZE[1] * 100) + "%" });
  place(word.querySelector(".iwglow"), INTRO_PIECES.glow);
  for (const [k, box] of Object.entries(INTRO_PIECES)) {
    if (k === "glow") continue;
    const im = new Image();
    im.className = "iwl"; im.alt = ""; im.draggable = false; im.src = `assets/intro_letters/${k}.webp`;
    place(im, box); word.appendChild(im); pieceEl[k] = im;
  }
  let beganAt = performance.now();
  const finish = () => {
    if (done) return;
    done = true;
    timers.forEach(clearTimeout);
    if (REDUCED) { wrap.classList.add("gone"); setTimeout(() => wrap.remove(), 700); settle(); return; }
    SFX.ident("introOut");
    wrap.classList.add("out");                            // the word lifts away
    setTimeout(() => { wrap.classList.add("gone"); settle(); }, 520);   // and the screen fades through black
    setTimeout(() => wrap.remove(), 1300);
  };
  if (REDUCED) {
    wrap.classList.add("static");
    loaded.then(() => after(600, finish));
  } else {
    const grain = wrap.querySelector(".intrograin");      // film grain: a tile of noise, shuffled by the stylesheet
    const c = document.createElement("canvas"); c.width = c.height = 160;
    const g2 = c.getContext("2d"), px = g2.createImageData(160, 160);
    for (let i = 0; i < px.data.length; i += 4) { const v = Math.random() * 255; px.data[i] = px.data[i + 1] = px.data[i + 2] = v; px.data[i + 3] = 255; }
    g2.putImageData(px, 0, 0);
    grain.style.backgroundImage = `url(${c.toDataURL()})`;
    const mark = Promise.all([...wrap.querySelectorAll(".introword img")].map(i => i.decode ? i.decode().catch(() => {}) : Promise.resolve()));
    const ready = Promise.all([Promise.race([mark, wait(2500)]), Promise.race([SFX.warmIdent(), wait(400)])]);
    ready.then(() => { if (done) return; beganAt = performance.now(); wrap.classList.add("go"); dropLetters(); });
    Promise.all([loaded, ready]).then(() => after(Math.max(0, IDENT - (performance.now() - beganAt)), finish));
  }
  after(20000, finish);                                   // a piece that never answers must not hold the game shut

  // each letter falls out of the dark (stretched by its speed), lands squashed, bounces and settles, one after
  // another, a tick on each landing a step higher; the last lands on the hit (a bloom, a nudge of the whole word);
  // then the swash sweeps in, the glow comes up and the TM pops on with the shimmer
  function dropLetters() {
    const STAGGER = 105, FALL = 980, LAND = .42;
    const drop = -(innerHeight * .75 + word.getBoundingClientRect().top);
    const keys = [
      { offset: 0, transform: `translateY(${drop.toFixed(0)}px) scale(.94, 1.12)`, opacity: 1, easing: "cubic-bezier(.5, 0, .9, .55)" },
      { offset: LAND, transform: "translateY(0) scale(1.2, .7)", easing: "cubic-bezier(.2, .7, .4, 1)" },
      { offset: .6, transform: "translateY(-11%) scale(.95, 1.07)", easing: "cubic-bezier(.5, 0, .8, .5)" },
      { offset: .74, transform: "translateY(0) scale(1.08, .9)", easing: "cubic-bezier(.2, .7, .4, 1)" },
      { offset: .85, transform: "translateY(-2.5%) scale(.99, 1.02)", easing: "cubic-bezier(.5, 0, .8, .5)" },
      { offset: .93, transform: "translateY(0) scale(1.02, .98)" },
      { offset: 1, transform: "none", opacity: 1 },
    ];
    let t = 120;
    INTRO_DROP.forEach((k, i) => {
      const el = pieceEl[k], last = i === INTRO_DROP.length - 1;
      after(t, () => el.animate(keys, { duration: FALL, fill: "both" }).finished.then(() => el.classList.add("flat"), () => {}));
      after(t + FALL * LAND, () => {
        SFX.ident("landBrick", .82 + i * .07);
        if (last) {
          SFX.ident("introHit");
          const fl = wrap.querySelector(".introflash"); fl.classList.remove("on"); void fl.offsetWidth; fl.classList.add("on");
          word.animate([{ transform: "none" }, { transform: "translateY(1.2%) scale(1.03)" }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.2, .9, .3, 1)" });
        }
      });
      t += STAGGER;
    });
    const landed = 120 + (INTRO_DROP.length - 1) * STAGGER + FALL * LAND;
    after(landed + 140, () => {
      SFX.ident("introWhoosh");
      pieceEl.swash.animate([{ clipPath: "inset(0 100% 0 0)", opacity: 1 }, { clipPath: "inset(0 0 0 0)", opacity: 1 }],
                            { duration: 420, easing: "cubic-bezier(.5, 0, .2, 1)", fill: "both" }).finished.then(() => pieceEl.swash.classList.add("flat"), () => {});
    });
    after(landed + 520, () => word.querySelector(".iwglow").classList.add("up"));
    after(landed + 760, () => {
      pieceEl.tm.animate([{ opacity: 0, transform: "translateY(40%) scale(.6)" }, { opacity: 1, transform: "none" }],
                         { duration: 360, delay: 160, easing: "cubic-bezier(.2, .9, .3, 1.4)", fill: "both" }).finished.then(() => pieceEl.tm.classList.add("flat"), () => {});
      after(520, () => SFX.ident("introShimmer"));
    });
  }
  return { progress: p => { fill.style.width = (Math.max(0, Math.min(1, p)) * 100).toFixed(1) + "%"; }, finish };
}

// The plates arrive as one stack in the middle of their row - fanned a few degrees, the middle one on top - and are
// dealt out to their places, eased, a beat apart (on translate/rotate, added over their own drift).
function fanPlates(wrap) {
  if (REDUCED || !Element.prototype.animate) return;
  const row = wrap.querySelector(".fboxes"), plates = [...wrap.querySelectorAll(".fbox")];
  const rr = row.getBoundingClientRect(), cx = rr.left + rr.width / 2, cy = rr.top + rr.height / 2, mid = (plates.length - 1) / 2;
  plates.forEach((el, i) => {
    const r = el.getBoundingClientRect(), dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
    if (i === Math.round(mid)) el.style.zIndex = "1";
    el.animate([{ translate: `${dx.toFixed(1)}px ${dy.toFixed(1)}px`, rotate: `${((i - mid) * 7).toFixed(1)}deg` }, { translate: "0px 0px", rotate: "0deg" }],
               { duration: 950, delay: 300 + i * 110, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "backwards", composite: "add" })
      .finished.then(() => { el.style.zIndex = ""; }, () => {});
  });
}
// The plates in 3D: --mx/--my (where the pointer is across and down a plate, -.5...5) and --glare (0..1), eased every
// frame while anything still moves; the CSS turns them into the tilt, the sliding shadow and sheen. Touch never tilts.
function tiltPlates(plates) {
  if (REDUCED) return { stop() {} };
  const tilts = [];
  let raf = 0, stopped = false;
  const step = () => {
    raf = 0;
    if (stopped) return;
    let moving = false;
    for (const p of tilts) {
      p.x += (p.tx - p.x) * .16; p.y += (p.ty - p.y) * .16; p.g += (p.tg - p.g) * .14;
      if (Math.abs(p.tx - p.x) + Math.abs(p.ty - p.y) + Math.abs(p.tg - p.g) > .002) moving = true;
      else { p.x = p.tx; p.y = p.ty; p.g = p.tg; }
      p.el.style.setProperty("--mx", p.x.toFixed(4)); p.el.style.setProperty("--my", p.y.toFixed(4)); p.el.style.setProperty("--glare", p.g.toFixed(3));
    }
    if (moving) raf = requestAnimationFrame(step);
  };
  const wake = () => { if (!raf && !stopped) raf = requestAnimationFrame(step); };
  const clamp = v => Math.max(-.5, Math.min(.5, v));
  plates.forEach(el => {
    const p = { el, x: 0, y: 0, g: 0, tx: 0, ty: 0, tg: 0 };
    tilts.push(p);
    el.addEventListener("pointermove", e => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect(); if (!r.width) return;
      p.tx = clamp((e.clientX - r.left) / r.width - .5); p.ty = clamp((e.clientY - r.top) / r.height - .5); p.tg = 1; wake();
    });
    el.addEventListener("pointerleave", () => { p.tx = p.ty = p.tg = 0; wake(); });
  });
  return { stop() { stopped = true; if (raf) cancelAnimationFrame(raf); } };
}
// The features screen (owner, 2026-11-18: orleans' three plates, ninja style): the title and three plates that say how
// the game plays, over the dojo wall with the game faded out beneath. A click (or Space / Enter) anywhere goes in - and
// is the press that lets the music and sound start. Resolves once the game is showing.
function runFeatures() {
  return new Promise(resolve => {
    document.body.classList.add("features-up", "features-fade");
    const wrap = document.createElement("div");
    wrap.className = "features";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-label", T("How the game works"));
    const box = (img, title, text) => `<div class="fbox"><div class="fin"><div class="ficon"><img src="assets/features/${img}.webp" alt="" draggable="false"></div>` +
                                      `<h3>${fnHTML(title, "gold")}</h3><p>${text}</p></div></div>`;
    wrap.innerHTML =
      `<img class="ftitle" src="assets/logo.webp" alt="Juice Dojo" draggable="false">` +
      `<div class="fboxes">` +
        box("lines", T("Slice the lines"),
            T("Every spin drops a <b>4 x 4</b> wave of fruit. <b>10</b> lines - rows, columns and diagonals - pay <b>both ways</b> for <b>3</b> or <b>4</b> of a kind. Slice <b>3</b> or more lines in one wave for a <b>x2</b> combo, <b>5</b> or more for <b>x3</b>.")) +
        box("frenzy", T("Fruit Frenzy"),
            T("<b>3</b> or more golden star fruit start up to <b>50</b> faster waves in a row. Side fruit pays on every wave, and surviving all <b>50</b> slices the <b>Gold Melon</b>.")) +
        box("bomb", T("Peaches & bombs"),
            T("Multiplier peaches - <b>x2</b> to <b>x10</b> - multiply the lines of the wave they fall in. A bomb can fall in any frenzy wave in place of a fruit: it ends the frenzy, but everything won is kept. Frost grapes knock the bomb chance back down.")) +
      `</div>` +
      `<div class="fcont"><span class="fhit"><span class="ftxt">${T("Click to play")}</span></span></div>`;
    document.body.appendChild(wrap);
    // the title, the plates and CLICK TO PLAY together fit the window: shrunk as one when they are taller (--ffit)
    const fit = () => {
      if (!wrap.isConnected) return removeEventListener("resize", fit);
      // each plate's title shrinks to its panel when it is wider (PEACHES & BOMBS was clipped at the edges)
      for (const h of wrap.querySelectorAll(".fbox h3")) {
        h.style.fontSize = "";
        const word = h.firstElementChild, k = h.parentElement.clientWidth / Math.max(1, word.offsetWidth);
        if (k < 1) h.style.fontSize = `calc(8.6cqw * ${(k * .96).toFixed(3)})`;
      }
      wrap.style.setProperty("--ffit", "1");
      for (let i = 0; i < 3; i++) {
        const have = wrap.clientHeight, need = wrap.scrollHeight;
        if (need <= have + 1) break;
        const k = parseFloat(wrap.style.getPropertyValue("--ffit")) || 1;
        wrap.style.setProperty("--ffit", Math.max(.3, k * have / need * .985).toFixed(3));
      }
    };
    fit(); addEventListener("resize", fit);
    const title = wrap.querySelector(".ftitle");
    if (!title.complete) title.addEventListener("load", fit, { once: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    const tilt = tiltPlates([...wrap.querySelectorAll(".fbox"), wrap.querySelector(".fcont .fhit")]);
    requestAnimationFrame(() => { fanPlates(wrap); wrap.classList.add("up"); });
    let done = false;
    const go = () => {
      if (done || !wrap.classList.contains("up")) return;
      done = true;
      document.removeEventListener("keydown", onKey, true);
      SFX.unlock();                                       // the press that lets sound start
      SFX.swordDraw();
      wrap.classList.add("gone");                         // the plates fade out
      document.body.classList.remove("features-up");     // and the game fades in beneath them
      setTimeout(() => { tilt.stop(); wrap.remove(); document.body.classList.remove("features-fade"); resolve(); }, 800);
    };
    const onKey = e => { if (e.code !== "Space" && e.code !== "Enter") return; e.preventDefault(); e.stopPropagation(); go(); };
    document.addEventListener("keydown", onKey, true);
    wrap.addEventListener("click", go);
  });
}

/* ---------------------------------------------------------------- boot */
async function boot() {
  layout();
  addEventListener("resize", () => { buildHud(); fitHud(); layout(); });
  requestAnimationFrame(frame);
  let loadedOk;
  const loaded = new Promise(r => { loadedOk = r; });
  const intro = runIntro(loaded);
  const art = loadArt(k => intro.progress(k * .6));
  const rp = RGS.replayParams();
  state.replay = rp.replay;
  if (rp.replay) document.body.classList.add("replay");
  try {
    if (!rp.replay) await RGS.authenticate();
  } catch (err) {
    await art;
    intro.finish(); await introDone;
    return fatal("Can't connect", (err && err.message) || "The game server could not be reached.");
  }
  intro.progress(.8);
  await art;
  intro.progress(1);
  for (const m of (RGS.state.config && RGS.state.config.gameModes) || []) modeCost[m.mode] = m.costMultiplier;
  state.bets = RGS.betLevels();
  const def = (RGS.state.config && RGS.state.config.defaultBetLevel) || UNIT;
  let want = def;
  try { const s = +sessionStorage.getItem("juicedojo.bet"); if (s) want = s; } catch (e) { /* ignore */ }
  state.betIdx = Math.max(0, state.bets.findIndex(b => b >= want));
  if (state.bets[state.betIdx] !== want) state.betIdx = Math.max(0, state.bets.indexOf(def));
  showBalance(RGS.state.balance);
  paintVol(); paintAuto(); refreshBet();
  loadedOk();
  await introDone;
  // the other rooms' plates (~350 KB in all) are fetched once the game is up, so a cut never opens on a room still
  // loading. Not on a phone: three more decoded pictures it may never show - there a room is fetched when its round
  // comes (playEvents, the win screen), and fades in a moment after the cut if it is late.
  if (!PHONE) (window.requestIdleCallback || (f => setTimeout(f, 800)))(() => { for (const k of Object.keys(ROOMS)) warmRoom(k); });
  if (rp.replay) return runReplay(rp);                    // (a replay link: straight to its window)
  await runFeatures();
  // a round left open by a disconnect is finished first
  const open = RGS.state.round;
  if (open && open.active) {
    notice(T("Finishing your last round…"));
    state.playing = true; setButtons(false);
    await runRound(open);
  }
}

async function runReplay(rp) {
  $("replayWrap").hidden = false;
  $("replayMeta").textContent = `${rp.mode} · ${T("bet")} ${RGS.money(rp.amount * UNIT, rp.currency)}`;
  try {
    const d = await RGS.replay(rp);
    state.bets = [Math.round(rp.amount * UNIT) || UNIT]; state.betIdx = 0;
    // (the owner's rule: the word "cost" never shows on screen)
    $("replayStatus").textContent = `${T("Payout")}: ${(d.payoutMultiplier || 0).toFixed(2)}x · ${T("Price")} ${d.costMultiplier || 1}x`;
    $("replayPlay").hidden = false;
    $("replayPlay").onclick = async () => {
      SFX.unlock();
      $("replayWrap").hidden = true;
      state.playing = true; state.skip = false; setButtons(false);
      try { await playEvents(d.state); } catch (e) { console.error(e); }
      resetCine();
      const pay = Math.round((d.payoutMultiplier || 0) * bet());
      // (the replay ends on the very win screen the round ended on, not a stand-in banner)
      try { await winScreenFor(pay, bet()); } catch (e) { console.error(e); }
      state.playing = false; state.skip = false;
      $("replayResult").hidden = false;
      $("replayResult").textContent = `${T("Win")}: ${fmt(pay)} (${(d.payoutMultiplier || 0).toFixed(2)}x)`;
      $("replayPlay").textContent = T("Play again");
      $("replayWrap").hidden = false;
    };
  } catch (err) {
    $("replayStatus").textContent = T("This round could not be loaded.");
  }
}

boot();
