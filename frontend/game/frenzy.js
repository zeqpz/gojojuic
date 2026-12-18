/* Juice Dojo - the frenzy: its rooms, depth of field, the way in and out, the bonus card, the finale (part of the game split from game.js; see game/core.js). */
"use strict";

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
  $("bg").insertBefore(el, $("bgBlur") || $("bulbs"));      // (the newest room lies over the one it fades in on)
  warmRoom(name).then(() => { if (roomNow !== name) return; el.hidden = false; void el.offsetWidth; el.classList.add("on"); dofPaint(); });
}

/* ---------------------------------------------------------------- depth of field */
// A soft copy of the wall (2026-12-17, "more blur ... make the game feel more 3D"): the wall as it stands - the red
// hall, with the room's plate over it when one is up - drawn at a quarter size and blurred, once per room and window
// size, and faded in over the wall as the camera closes in (camUpdate), so a close-up shows the fruit sharp in front
// of a soft wall. Never blurred live: a CSS blur on the moving wall would be redone every frame. Not on a phone.
const dof = { cv: null, key: "", base: null, op: -1, sharp: null };
function dofPaint() {
  const cv = $("bgBlur");
  if (!cv || PHONE || REDUCED || !W) return;
  const baseSrc = `assets/scene/casino${matchMedia("(orientation: portrait)").matches ? "_tall" : ""}.webp`;
  const plate = roomNow && ROOMS[roomNow] ? $(ROOMS[roomNow][0]) : null, up = plate && !plate.hidden && plate.naturalWidth ? plate : null;
  const key = `${baseSrc}|${up ? up.dataset.src : ""}|${W}x${H}`;
  if (key === dof.key) return;
  if (!dof.base || dof.base.dataset.src !== baseSrc) { dof.base = new Image(); dof.base.dataset.src = baseSrc; loadImg(dof.base, baseSrc); }
  const paint = () => {
    if (!dof.base.naturalWidth) return;
    dof.key = key; dof.cv = cv;
    const w = Math.max(2, Math.round(W / 4)), h = Math.max(2, Math.round(H / 4)), pad = 6, x = cv.getContext("2d");
    cv.width = w; cv.height = h;
    // object-fit: cover, anchored centre top, like the wall itself - drawn a little past the edges so the blur has
    // picture to reach into there instead of darkening the rim
    const cover = im => {
      const sc = Math.max((w + pad * 2) / im.naturalWidth, (h + pad) / im.naturalHeight), dw = im.naturalWidth * sc, dh = im.naturalHeight * sc;
      x.drawImage(im, (w - dw) / 2, 0, dw, dh);
    };
    x.fillStyle = "#1a0605"; x.fillRect(0, 0, w, h);
    if ("filter" in x) x.filter = "blur(2.4px)";          // (about 10 px on the screen)
    cover(dof.base);
    if (up) cover(up);
    x.filter = "none";
    // ...and the same wall, sharp, at half size: what the bubble rings bend (render.js drawWarp)
    const sw = Math.max(2, Math.round(W / 2)), sh = Math.max(2, Math.round(H / 2));
    const sc = dof.sharp || (dof.sharp = document.createElement("canvas")), y = sc.getContext("2d");
    sc.width = sw; sc.height = sh;
    const cover2 = im => {
      const k = Math.max(sw / im.naturalWidth, sh / im.naturalHeight), dw = im.naturalWidth * k, dh = im.naturalHeight * k;
      y.drawImage(im, (sw - dw) / 2, 0, dw, dh);
    };
    y.fillStyle = "#1a0605"; y.fillRect(0, 0, sw, sh);
    cover2(dof.base);
    if (up) cover2(up);
  };
  if (dof.base.complete && dof.base.naturalWidth) paint(); else dof.base.addEventListener("load", paint, { once: true });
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
