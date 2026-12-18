/* Juice Dojo - the HUD: figures and their fit, buttons, autoplay, volume, the bonus shop (part of the game split from game.js; see game/core.js). */
"use strict";

/* ---------------------------------------------------------------- HUD wiring */
function fitFigure(el, text) {   // orleans: long figures step down a size
  el.classList.toggle("long", text.length > 12 && text.length <= 16);
  el.classList.toggle("vlong", text.length > 16);
}
/* Balance / Win / Bet always share one size (owner, 2026-11-18): each sits in an equal, fixed column (hud.css), and
   --valk on the bar shrinks all three amounts together just enough that the longest fits its own column. Runs on
   every change of any amount (count-ups included, via MutationObserver, before paint) and on every resize. */
const HUD_VALS = ["balance", "roundWin", "betVal"];
let hudRoom = null, hudRoomW = 0, hudRoomH = 0;
// (lag pass 2: it is asked on every tick of a counting figure; it measures - a forced layout - only when a figure's
// length in characters or the window changed: a digit more or less is what moves the fit, and 4% of slack covers
// one digit drawn wider than another)
let fitKey = "";
function fitAmounts() {
  const bar = document.querySelector(".hudbar");
  if (!bar) return;
  const key = HUD_VALS.map(id => { const el = $(id); return el ? el.textContent.length : 0; }).join(",") + "|" + innerWidth + "x" + innerHeight;
  if (key === fitKey && hudRoom) return;
  fitKey = key;
  const cur = parseFloat(bar.style.getPropertyValue("--valk")) || 1;
  let k = 1;
  if (!hudRoom || hudRoomW !== innerWidth || hudRoomH !== innerHeight) {   // (the columns change only with the window)
    hudRoomW = innerWidth; hudRoomH = innerHeight;
    hudRoom = HUD_VALS.map(id => {
      const el = $(id), box = el && el.parentElement;
      if (!box) return 0;
      const cs = getComputedStyle(box);
      return box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    });
    if (hudRoom.some(r => !r)) hudRoom = null;     // (not laid out yet: measure again next time)
  }
  for (let i = 0; i < HUD_VALS.length; i++) {
    const el = $(HUD_VALS[i]);
    if (!el || !el.scrollWidth) continue;
    const room = hudRoom ? hudRoom[i] : 0;
    const need = el.scrollWidth / cur * 1.04 + 2;   // the width at full size (+2 for the text shadow)
    if (room > 0 && need > room) k = Math.min(k, room / need);
  }
  k = Math.max(.3, Math.floor(k * 1000) / 1000);
  if (Math.abs(k - cur) > .001) bar.style.setProperty("--valk", k);
}
{
  const mo = new MutationObserver(fitAmounts);
  for (const id of HUD_VALS) { const el = $(id); if (el) mo.observe(el, { childList: true, characterData: true, subtree: true }); }
  const bar = document.querySelector(".hudbar");
  const refit = () => { fitKey = ""; hudRoom = null; fitAmounts(); };   // (the bar itself changed size: measure afresh)
  if (bar && window.ResizeObserver) new ResizeObserver(refit).observe(bar);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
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
