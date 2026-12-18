/* Juice Dojo - the meters on the wall, the side panels, the banner and win, a whole round (part of the game split from game.js; see game/core.js). */
"use strict";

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
  ({ x, y } = toScreen(x, y));                   // (the camera may be close in on it)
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
