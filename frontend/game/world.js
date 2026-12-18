/* Juice Dojo - the world's lists, the clocks (flow and sim), slow motion and hit-stop, the cinematic camera (part of the game split from game.js; see game/core.js). */
"use strict";

/* ---------------------------------------------------------------- world */
const world = { fruit: [], pieces: [], drops: [], blades: [], pops: [], rings: [], blocks: [], mists: [], cuts: [], runs: [], drips: [], bursts: [], booms: [],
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
  cam.track = null; cam.maxZ = CAM_Z; cam.rollTo = 0;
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
// (2026-12-17, "more cinematic camera": 1.4, and a lean on the close-ups)
const CAM_Z = 1.4;
// `roll` (owner, 2026-12-17: "more cinematic camera"): a close-up may lean the frame a degree or two (camFocus(list,
// { roll })). It eases in and out with the push-in itself - none at the full view - so the room never shows a corner.
const cam = { x: 0, y: 0, z: 1, track: null, cine: 0, css: "", maxZ: CAM_Z, punch: 0, fast: false, ze: 1, roll: 0, rollTo: 0, rot: 0 };
const camPunch = k => { if (!state.skip && !REDUCED) cam.punch = Math.min(.09, cam.punch + k * .6); };
function camFocus(list, { z = 0, roll = 0 } = {}) {
  if (list && list.some(Boolean) && !cam.track) SFX.camWhoosh();   // (the whoosh only when the camera starts to move)
  cam.track = list ? list.filter(Boolean).map(f => ({ f, x: f.x, y: f.y })) : null;
  if (cam.track && !cam.track.length) cam.track = null;
  if (z) cam.maxZ = z;
  if (!cam.track) cam.maxZ = CAM_Z;                 // (letting go: the next close-up starts from the usual push-in)
  cam.rollTo = cam.track && !REDUCED ? roll : 0;
}
// where a point of the scene is on the screen through the camera (DOM pop-ups that start on a fruit)
function toScreen(x, y) {
  const dx = (x - cam.x) * cam.ze, dy = (y - cam.y) * cam.ze, c = Math.cos(cam.rot), s = Math.sin(cam.rot);
  return cam.ze === 1 && !cam.rot ? { x, y } : { x: W / 2 + dx * c - dy * s, y: H / 2 + dx * s + dy * c };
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
  // the lean eases with the zoom (none at the full view)
  cam.roll += (cam.rollTo - cam.roll) * (1 - Math.exp(-rdt * 2.2));
  if (Math.abs(cam.roll) < 1e-4 && !cam.rollTo) cam.roll = 0;
  cam.rot = cam.roll * Math.max(0, Math.min(1, (cam.z - 1) / .22));
  // keep the view inside the room: never show past the edges of the wall (a leaning view reaches a little further)
  const ca = Math.abs(Math.cos(cam.rot)), sa = Math.abs(Math.sin(cam.rot));
  const hw = (W * ca + H * sa) / (2 * cam.z), hh = (W * sa + H * ca) / (2 * cam.z);
  tx = Math.min(W - hw, Math.max(hw, tx)); ty = Math.min(H - hh, Math.max(hh, ty));
  cam.x += (tx - cam.x) * ep; cam.y += (ty - cam.y) * ep;
  cam.x = Math.min(W - hw, Math.max(hw, cam.x)); cam.y = Math.min(H - hh, Math.max(hh, cam.y));
  cam.cine += ((cam.track ? 1 : 0) - cam.cine) * (1 - Math.exp(-rdt * 6));
  if (!cam.track && Math.abs(cam.z - 1) < .001) { cam.z = 1; cam.x = W / 2; cam.y = H / 2; cam.fast = false; }
  cam.punch = cam.punch < .0008 ? 0 : cam.punch * Math.exp(-rdt * 7.5);
  cam.ze = cam.z * (1 + cam.punch);   // (a punch only ever zooms in, about the view's centre: it stays inside the room)
  if (dof.cv) {                       // the soft wall comes up as the camera closes in (depth of field)
    const op = Math.round(Math.min(.85, Math.max(0, (cam.ze - 1.05) / .3)) * cam.cine * 40) / 40;
    if (op !== dof.op) { dof.op = op; dof.cv.style.opacity = op; }
  }
  // the wall moves exactly with the scene (its stains are painted on it); what hangs in front moves a touch more
  const key = cam.ze === 1 && !cam.rot ? "" : `${cam.x.toFixed(1)},${cam.y.toFixed(1)},${cam.ze.toFixed(4)},${cam.rot.toFixed(4)}`;
  if (key !== cam.css) {
    cam.css = key;
    for (const [el, f] of CAM_LAYERS()) {
      if (!key) { el.style.transform = ""; continue; }
      const z = 1 + (cam.ze - 1) * f, cx = W / 2 + (cam.x - W / 2) * f, cy = H / 2 + (cam.y - H / 2) * f;
      el.style.transformOrigin = "0 0";
      el.style.transform = cam.rot
        ? `translate(${(W / 2).toFixed(1)}px, ${(H / 2).toFixed(1)}px) rotate(${(cam.rot * f).toFixed(5)}rad) scale(${z.toFixed(4)}) translate(${(-cx).toFixed(2)}px, ${(-cy).toFixed(2)}px)`
        : `translate(${(W / 2 - cx * z).toFixed(2)}px, ${(H / 2 - cy * z).toFixed(2)}px) scale(${z.toFixed(4)})`;
    }
  }
}
// the page's layers the camera moves, and how much: the wall and its stains exactly with the scene, what hangs in
// front a touch more (and the haze in front of the fruit more again, index.html #haze)
let camLayers = null;
const CAM_LAYERS = () => camLayers || (camLayers = [[$("bg"), 1], [stain, 1], [$("mid"), 1.15], [$("haze"), 1.3], [$("hazeFront"), 1.6]].filter(([el]) => el));
const camApply = ctx => {
  if (cam.ze === 1 && !cam.rot) return;
  ctx.translate(W / 2, H / 2); if (cam.rot) ctx.rotate(cam.rot); ctx.scale(cam.ze, cam.ze); ctx.translate(-cam.x, -cam.y);
};
