/* Juice Dojo - start-up and bet replay (part of the game split from game.js; see game/core.js). */
"use strict";

/* ---------------------------------------------------------------- boot */
async function boot() {
  layout();
  addEventListener("resize", () => { buildHud(); fitHud(); fitAmounts(); layout(); });   // (fitHud: hud.js, the page scale, after the bar is rebuilt)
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
  FX.haze();                                              // the mist drifting through the room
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
