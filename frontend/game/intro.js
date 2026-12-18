/* Juice Dojo - the Bonus button's sparkle, the studio ident and the opening plates (part of the game split from game.js; see game/core.js). */
"use strict";

/* ---------------------------------------------------------------- the Bonus button's FX */
// Sparkles twinkling about the BONUS lettering, a few at a time round its edge (the lightning it had is gone:
// owner, 2026-11-17) - drawn on a small canvas over the button, on while a spin plays too.
(function bonusFx() {
  const btn = $("bonusBtn"), cv = btn && btn.querySelector(".bfx");
  if (!cv || REDUCED || PHONE) return;              // (a phone: no second canvas, nothing ticking at idle)
  const cx = cv.getContext("2d");
  const stars = [];
  let next = .4, lastT = performance.now(), w = 0, h = 0, drawn = false;
  // (lag pass 2: the size is read when it changes, never per frame - clientWidth in the loop forced a style and layout
  // pass on every tick while the camera rewrote the page's transforms, 3.4 s of a 50 s frenzy at 4x CPU throttle)
  const size = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    w = cv.clientWidth; h = cv.clientHeight;
    if (w && cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  if (window.ResizeObserver) new ResizeObserver(size).observe(cv); else addEventListener("resize", size);
  size();
  const tick = now => {
    requestAnimationFrame(tick);
    if (now - lastT < 31) return;                    // (lag pass: twinkles at 30 fps)
    const dt = Math.min(.08, (now - lastT) / 1000); lastT = now;
    // hidden (a win screen, the frenzy's rooms, a tab in the background): nothing is drawn, nothing new starts
    if (!w || document.hidden || document.body.classList.contains("winup") || state.frenzy) {
      if (drawn) { cx.clearRect(0, 0, w || cv.width, h || cv.height); drawn = false; }
      stars.length = 0; return;
    }
    next -= dt;
    if (next <= 0) {   // a little cluster of twinkles somewhere on the lettering's edge (no lightning: owner, 2026-11-17)
      next = .35 + Math.random() * 1.1;
      const a = Math.random() * Math.PI * 2, rx = w * .27, ry = h * .19;
      const x0 = w / 2 + Math.cos(a) * rx, y0 = h / 2 + Math.sin(a) * ry;
      for (let i = 0; i < 3; i++) stars.push({ x: x0 + (Math.random() - .5) * 40, y: y0 + (Math.random() - .5) * 28, age: 0, dur: .5 + Math.random() * .4, r: 5 + Math.random() * 6 });
    }
    if (Math.random() < dt * 3) stars.push({ x: w * (.2 + Math.random() * .6), y: h * (.3 + Math.random() * .4), age: 0, dur: .6 + Math.random() * .6, r: 4 + Math.random() * 6 });
    if (!stars.length && !drawn) return;
    cx.clearRect(0, 0, w, h);
    cx.fillStyle = "#fff6c8";
    for (const st of stars) {   // four-point twinkles
      st.age += dt;
      const k = st.age / st.dur, a = Math.sin(Math.PI * Math.min(1, k)), r = st.r * (.6 + a * .8);
      cx.globalAlpha = a;
      cx.beginPath();
      for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4, rr = i % 2 ? r * .22 : r * 1.6; cx.lineTo(st.x + Math.cos(an) * rr, st.y + Math.sin(an) * rr); }
      cx.closePath(); cx.fill();
    }
    cx.globalAlpha = 1;
    drawn = stars.length > 0;
    for (let i = stars.length - 1; i >= 0; i--) if (stars[i].age > stars[i].dur) stars.splice(i, 1);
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
