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
 *
 * Split by concern (2026-12-17) into game/*.js, loaded in order by index.html as classic scripts sharing
 * one global scope: core, world, render, slicing, waves, frenzy, round, ui, sfx, intro, boot. A file may
 * use what an earlier one declares at any time; what a later one declares only once the page has loaded
 * (inside functions and handlers), never in its own top-level code.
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
// Safari, and every browser on an iPhone or iPad (all WebKit underneath: CriOS, FxiOS and EdgiOS carry no "Chrome")
const WEBKIT = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent);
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
  dofPaint();                                              // (the soft copy of the wall, at the new size)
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
  for (const c of ["#ffffff", "#ff3b2b", "#9ad7ff", "#bfe4ff", "#ffd84a", "#ffe2a8", "#fff2b0", "#ffb347", "#ff7ab0", "#ffe27a", "#fff2c8"]) bubbleSprite(c);
  // the parchment the bonus card and the win screen are written on: fetched with the game, not when the card comes up
  // (on a slow line the card stood for seconds as dark ink on a dark wall until its paper arrived)
  loadImg(new Image(), "assets/win/paper.webp");
  const stains = FX.loadStains();            // the wall residue's list (tools/blender/juice_wall.py; its pictures load behind)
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
  // ...and keep them on the GPU (lag pass 2, 2026-12-17). Chrome draws an <img> or a plain ImageBitmap into the canvas
  // through its image cache, which keeps a copy per mip level: as the camera leans in and out, and as fruit drift in
  // small and grow, a whole sheet was re-scaled inside a frame, and ~214 MB of sheets is more than the cache keeps, so
  // they were also dropped and decoded again (frames of 70-200 ms; 100+ ms each at 4x CPU throttle, several in a row).
  // A sheet decoded from its bytes and drawn once into a GPU canvas becomes a texture: drawn from that, nothing is
  // decoded or scaled again. Chromium only; WebKit keeps the <img> (there a bitmap is a second decoded copy on a
  // phone's tight memory, and every iOS browser is WebKit), and other engines keep the decoded bitmap.
  const bitmaps = !WEBKIT && !!window.createImageBitmap, gpu = bitmaps && /Chrome|Chromium/.test(navigator.userAgent) && !!window.OffscreenCanvas;
  const onGpu = bm => {
    if (!gpu) return bm;
    try {
      const oc = new OffscreenCanvas(bm.width, bm.height), x = oc.getContext("2d");
      x.drawImage(bm, 0, 0);
      const t = oc.transferToImageBitmap();
      bm.close();
      return t;
    } catch (e) { return bm; }
  };
  // the juice splashes (Blender liquid sims, tools/blender/juice_splash.py: one grey atlas for every juice) and the
  // photographed flesh (tools/gen_chunks.py): after the fruit, so they don't share the line with them, and not waited
  // for - each becomes a GPU texture as it lands (they are scaled every frame), and until then a cut throws the old beads
  FX.loadJuice(im => bitmaps ? fetch(im.src).then(r => r.blob()).then(b => createImageBitmap(b)).then(onGpu) : Promise.resolve(im));
  await Promise.all(Object.entries(SHEETS).map(([id, im]) => bitmaps
    ? fetch(im.src).then(r => r.blob()).then(b => createImageBitmap(b)).then(bm => { SHEETS[id] = onGpu(bm); }, () => im.decode && im.decode().catch(() => 0))
    : (im.decode ? im.decode().catch(() => 0) : 0)));
  try {
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = .01;
    for (const im of [...Object.values(SHEETS), ...Object.values(FXIMG)]) if (im && (im.complete !== false)) g.drawImage(im, 0, 0, 2, 2);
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
