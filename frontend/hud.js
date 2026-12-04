/* The HUD's shape and glass (HUD v4, 2026-12-04: the owner's "make the HUD better, copy the bottom hud layout from the
   shark game"): zeqpz/sharkdrift's buildHud, its colours warmed for the dojo's red lacquer and gold. The bar with its
   pointed left end, the spin hexagon standing proud of its right end, menu and sound stacked on the left and Rapid and
   Auto on the right - each its own shape of shaded see-through glass. The page fit (fitHud), placePop and spinArrows
   below are orleans' own, unchanged. */
const $ = id => document.getElementById(id);
// The glass's paint: [offset, colour, opacity] stops, each run from the top of the shape that uses it to its foot. Black
// / grey / white about half see-through like Shark Drift's, the grey a touch warm so the red wall shows through as
// lacquer rather than as mud; the rim and the highlight are a warm candle-white, the lit tab (Rapid on, Auto running)
// the dojo's gold.
const HUD_GLASS = {
  hudBody:   [[0, "#968f88", .48], [.3, "#58524d", .47], [.6, "#28231f", .52], [1, "#0b0806", .6]],     // grey at the top to black at the foot
  hudBodyHi: [[0, "#b2aaa1", .54], [.3, "#6d665f", .52], [.6, "#3a332d", .56], [1, "#110c09", .64]],    // under the pointer / open / a round playing
  hudBodyOn: [[0, "#fff6dc", .97], [.5, "#ffd772", .95], [1, "#e0960f", .95]],                          // lit: Rapid on, Auto running
  hudHi:     [[0, "#fff1d2", .24], [.22, "#fff1d2", .07], [.42, "#fff1d2", 0]],                          // inside the upper edge
  hudLo:     [[.5, "#000000", 0], [.8, "#000000", .12], [1, "#000000", .24]],                            // inside the lower edge
  hudRim:    [[0, "#ffe7b4", .55], [.5, "#ffe2a6", .24], [1, "#ffdc98", .12]],                           // the rim, brighter at the top
};
// The HUD's shape: the bar with its pointed left end, the spin hexagon standing proud of its right end, and the four
// tabs hugging them - their inner edges run parallel to the faces they sit against, G units clear, and each pair
// stacks into a chevron pointing outward. Design units (the tabs' band is 128 high); the frame takes its size from
// them (--hud-fw / --hud-fh, x --hs in the stylesheet) and every piece is placed in % of the frame. Rebuilt when a
// phone turns, since the bar runs shorter upright. The spin hexagon is its own shape, taller than the bar and standing
// proud of it (it overhangs the tabs' band above and below), and the bar's right end is cut to run a gap clear of its
// left faces. Every shape is a stack of see-through glass (glass(), below): a soft shadow and a dark edge outside it,
// a body shaded light to dark from its top to its foot, a shadow inside its lower edge, a highlight inside its upper
// edge and a thin light rim - gradients and paths only (no filter), the same on a phone.
function buildHud() {
  const frame = document.querySelector(".hudframe");
  if (!frame) return;
  const upright = matchMedia("(max-width: 1100px) and (orientation: portrait)").matches;
  const T60 = Math.sqrt(3), S60 = Math.sqrt(3) / 2;
  const M = 4, H = 128, TOP = M, BOT = M + H, CY = M + H / 2;   // the tabs' band; M: room for the rim
  const HH = 156, HS = HH / T60;                   // the spin hexagon: its height and half-width (a regular hexagon)
  const BH = 100, BT = CY - BH / 2, BB = CY + BH / 2;   // the bar, its top and bottom
  const LEN = upright ? 520 : 720;                 // the bar's straight run
  const G = 6, GX = G / S60, TW = 72, TG = 6;      // tab gap (square to the face), its run across, tab width, gap within a pair
  const run = (BH / 2) / T60;                      // the pointed end's reach
  const Y1 = CY - TG / 2, Y2 = CY + TG / 2;
  const X0 = M + TW + GX - (CY - Y1) / T60;        // the bar's point: the left tabs' outer corner lands on M
  const XI = X0 + run + LEN;                       // where the bar's top and bottom edges end, a gap short of the hexagon
  const HX = XI + GX - run + HS;                   // the hexagon's centre: its left faces run G clear of the bar's end
  const li = y => X0 + Math.abs(CY - y) / T60 - GX;      // the left tabs' inner edge
  const ri = y => HX + HS - Math.abs(y - CY) / T60 + GX; // the right tabs' inner edge
  const FW = ri(Y1) + TW + M, FH = BOT + M;
  const tabs = {
    menuBtn:  [[li(TOP) - TW, TOP], [li(TOP), TOP], [li(Y1), Y1], [li(Y1) - TW, Y1]],
    audioBtn: [[li(Y2) - TW, Y2], [li(Y2), Y2], [li(BOT), BOT], [li(BOT) - TW, BOT]],
    rapidBtn: [[ri(TOP), TOP], [ri(TOP) + TW, TOP], [ri(Y1) + TW, Y1], [ri(Y1), Y1]],
    autoBtn:  [[ri(Y2), Y2], [ri(Y2) + TW, Y2], [ri(BOT) + TW, BOT], [ri(BOT), BOT]],
  };
  const body = [[X0, CY], [X0 + run, BT], [XI, BT], [HX - HS - GX, CY], [XI, BB], [X0 + run, BB]];
  const hex = [[HX - HS / 2, CY - HH / 2], [HX + HS / 2, CY - HH / 2], [HX + HS, CY], [HX + HS / 2, CY + HH / 2], [HX - HS / 2, CY + HH / 2], [HX - HS, CY]];
  const n2 = v => +v.toFixed(2);
  // a polygon with its corners rounded (radius per corner, or one for all)
  const round = (pts, rad) => {
    let d = "";
    pts.forEach(([vx, vy], i) => {
      const [px, py] = pts[(i + pts.length - 1) % pts.length], [nx, ny] = pts[(i + 1) % pts.length];
      const ax = px - vx, ay = py - vy, bx = nx - vx, by = ny - vy;
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      const ang = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb))));
      const r = Array.isArray(rad) ? rad[i] : rad;
      const t = Math.min(r / Math.tan(ang / 2), la / 2, lb / 2), rr = t * Math.tan(ang / 2);
      const sweep = ax * by - ay * bx < 0 ? 1 : 0;
      d += `${i ? "L" : "M"}${n2(vx + ax / la * t)} ${n2(vy + ay / la * t)}A${n2(rr)} ${n2(rr)} 0 0 ${sweep} ${n2(vx + bx / lb * t)} ${n2(vy + by / lb * t)}`;
    });
    return d + "Z";
  };
  // the same polygon drawn d units inside itself (each edge moved in square to itself, neighbours re-met): the
  // highlight and the inner shadow run there, so their strokes never cross the shape's own edge
  const inset = (pts, dd) => {
    let area = 0;
    pts.forEach(([x, y], i) => { const [nx, ny] = pts[(i + 1) % pts.length]; area += x * ny - nx * y; });
    const s = area > 0 ? 1 : -1;   // y runs down: a positive area turns clockwise on screen, its inside on the right
    const lines = pts.map(([x, y], i) => {
      const [nx, ny] = pts[(i + 1) % pts.length], l = Math.hypot(nx - x, ny - y), ux = (nx - x) / l, uy = (ny - y) / l;
      return { px: x - s * uy * dd, py: y + s * ux * dd, ux, uy };
    });
    return lines.map((b, i) => {
      const a = lines[(i + lines.length - 1) % lines.length];
      const cr = a.ux * b.uy - a.uy * b.ux;
      if (Math.abs(cr) < 1e-6) return [b.px, b.py];
      const t = ((b.px - a.px) * b.uy - (b.py - a.py) * b.ux) / cr;
      return [a.px + a.ux * t, a.py + a.uy * t];
    });
  };
  const less = (rad, dd) => Array.isArray(rad) ? rad.map(r => Math.max(2, r - dd)) : Math.max(2, rad - dd);
  const pct = (v, of) => (v / of * 100).toFixed(4) + "%";
  const put = (el, x, y, w, h) => {
    if (!el) return;
    el.style.left = pct(x, FW); el.style.top = pct(y, FH); el.style.width = pct(w, FW); el.style.height = pct(h, FH);
  };
  frame.style.setProperty("--hud-fw", n2(FW));
  frame.style.setProperty("--hud-fh", n2(FH));
  const NS = "http://www.w3.org/2000/svg";
  const mk = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  // The glass's paint, defined once in the bar's own SVG (which always shows) and shared by every shape. A state
  // (hover, open, on, armed) swaps which gradient a layer uses in the stylesheet, never the gradient itself.
  const bar = frame.querySelector(".hudglass");
  if (!bar) return;
  if (!bar.querySelector("defs.gdefs")) {
    const defs = mk("defs", { class: "gdefs" }, bar);
    for (const [id, stops] of Object.entries(HUD_GLASS)) {
      const g = mk("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
      for (const [o, c, a] of stops) mk("stop", { offset: o, "stop-color": c, "stop-opacity": a }, g);
    }
  }
  let layers = bar.querySelector(":scope > g.gl");
  if (!layers) layers = mk("g", { class: "gl" }, bar);
  // One shape's stack, into `host` (a <g>): the outside (clipped to everything BUT the shape, so nothing darkens the
  // glass itself) - three offset copies for a soft shadow, the dark edge and, for the spin, its glow - then the body,
  // the inner shadow, the highlight, an inset plate (the spin) and the rim.
  const glass = (host, key, pts, rad, plate) => {
    host.replaceChildren();
    const d = round(pts, rad);
    const defs = mk("defs", {}, host);
    const cp = mk("clipPath", { id: "hudOut-" + key }, defs);
    mk("path", { d: `M-400 -400H${n2(FW + 400)}V${n2(FH + 400)}H-400Z` + d, "clip-rule": "evenodd" }, cp);
    const out = mk("g", { class: "gout", "clip-path": `url(#hudOut-${key})` }, host);
    mk("path", { class: "gsh", d, transform: "translate(0 7)" }, out);
    mk("path", { class: "gsh", d, transform: "translate(0 4.6)" }, out);
    mk("path", { class: "gsh", d, transform: "translate(0 2.3)" }, out);
    mk("path", { class: "ged", d }, out);
    if (plate) mk("path", { class: "ggl", d }, out);
    mk("path", { class: "gbd", d }, host);
    mk("path", { class: "glo", d: round(inset(pts, 7.5), less(rad, 7.5)) }, host);   // half its stroke (7) short of the edge
    mk("path", { class: "ghl", d: round(inset(pts, 4), less(rad, 4)) }, host);       // half its stroke (3.5) short of the edge
    if (plate) mk("path", { class: "gpl", d: round(inset(pts, plate), less(rad, plate * .6)) }, host);
    mk("path", { class: "grm", d }, host);
  };
  bar.setAttribute("viewBox", `0 0 ${n2(FW)} ${n2(FH)}`);
  glass(layers, "bar", body, [16, 10, 9, 9, 9, 10]);
  // the spin hexagon: a sibling of the bar's SVG in the frame (so a replay, which has no Spin, keeps the empty plate),
  // the same frame-wide coordinates; an inset plate inside it gives the button its depth
  const hexSvg = frame.querySelector(".spinglass");
  if (hexSvg) {
    hexSvg.setAttribute("viewBox", `0 0 ${n2(FW)} ${n2(FH)}`);
    let g = hexSvg.querySelector(":scope > g.gl");
    if (!g) g = mk("g", { class: "gl" }, hexSvg);
    glass(g, "spin", hex, 15, 17);
  }
  for (const [id, pts] of Object.entries(tabs)) {
    const btn = $(id);
    if (!btn) continue;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    put(btn, x, y, w, h);
    let svg = btn.querySelector(":scope > svg.tabglass");
    if (!svg) {
      svg = mk("svg", { class: "tabglass", "aria-hidden": "true", focusable: "false" });
      mk("g", { class: "gl" }, svg);
      btn.prepend(svg);
    }
    svg.setAttribute("viewBox", `${n2(x)} ${n2(y)} ${n2(w)} ${n2(h)}`);
    glass(svg.firstChild, id, pts, 10);
  }
  // the readouts between the point and the hexagon (whose left corner reaches `run` into the bar)
  put(frame.querySelector(".hudbar"), X0 + run + 2, BT, LEN - run - 16, BH);
  put(frame.querySelector(".spinwrap"), HX - HS, CY - HH / 2, 2 * HS, HH);
  frame.style.setProperty("--hex-ox", pct(HX, FW));   // the hexagon kicks about its own centre (the press)
  frame.style.setProperty("--hex-oy", pct(CY, FH));
}
// Juice Dojo: the HUD layer is scaled exactly the way orleans scales its whole page (fitApp there).
// Orleans lays its page out ~1140 wide and 1440 tall (+138 per unit the bar is raised), fits it to the
// window (--fit), and raises the bar (--hs) so it reads at ~0.72 of full-HD size, at most x1.5 and never
// wider than the screen. #app here is that page's foot: W / fit wide, scaled by fit from its corner.
const PAGE_W = 1140, PAGE_H = 1440, BAR_H = 138;
function fitHud() {
  const W = innerWidth, H = innerHeight;
  if (W < 40 || H < 40) return;
  const app = document.getElementById("app"), root = document.documentElement.style;
  const f = document.querySelector(".hudframe");
  const natW = (parseFloat(f && f.style.getPropertyValue("--hud-fw")) || 1030);
  const fitAt = hs => Math.max(.05, Math.min(1, W / PAGE_W, H / (PAGE_H + (hs - 1) * BAR_H)));
  let fit = fitAt(1);
  let hs = Math.min(1.5, Math.max(1, .72 / fit));
  hs = Math.max(1, Math.min(hs, (W / fit - 40) / natW));
  fit = fitAt(hs);
  if (natW * hs > W / fit - 40) { hs = Math.max(1, (W / fit - 40) / natW); fit = fitAt(hs); }
  root.setProperty("--hs", hs.toFixed(3));
  root.setProperty("--fit", fit.toFixed(4));
  app.style.width = (W / fit) + "px";
  app.style.transform = `scale(${fit.toFixed(4)})`;
}
buildHud();
fitHud();
addEventListener("resize", fitHud);
matchMedia("(max-width: 1100px) and (orientation: portrait)").addEventListener?.("change", buildHud);



// ---- from orleans: pop-ups placed over their tab (+ the v4 hexagon clearance), and the spin arrows' slow turn ----
const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)").matches;
function placePop(pop, btn, dx = 0) {   // dx: a layout-px nudge sideways, for two pops over one button
  const row = document.querySelector(".bottom");
  if (!row || !pop || !btn) return;
  const rr = row.getBoundingClientRect(), br = btn.getBoundingClientRect();
  const k = rr.width / Math.max(1, row.offsetWidth);
  const pr = pop.getBoundingClientRect(), half = pr.width / 2;
  // A pop marked data-side="left" (the volume panel: the speaker tab sits under the menu tab,
  // so from above its pointer could only land on the menu) stands beside the HUD instead, level
  // with its tab, the pointer on the tab's outer side - wherever there is room for it there,
  // which also keeps it off the board. Without the room it rises over the tab as usual.
  const frame = btn.closest(".hudframe");
  if (pop.dataset.side === "left" && frame) {
    const fr = frame.getBoundingClientRect(), s0 = pr.width / Math.max(1, pop.offsetWidth);
    const gap = 16 * k * s0;
    if (fr.left - rr.left - 10 * k >= pr.width + gap) {
      pop.classList.add("side");
      const by = br.top + br.height / 2;
      const foot = Math.min(by + pr.height / 2, fr.bottom);         // level with the tab, never below the HUD
      const left = ((fr.left - gap - half - rr.left) / k) + "px";   // its centre (the pop is centred on `left`)
      const bottom = ((rr.bottom - foot) / k) + "px";
      const ay = Math.max(18, Math.min(pop.offsetHeight - 18, (by - (foot - pr.height)) / Math.max(.01, s0))).toFixed(1) + "px";
      if (pop.style.left !== left) pop.style.left = left;
      if (pop.style.bottom !== bottom) pop.style.bottom = bottom;
      if (pop.style.getPropertyValue("--ay") !== ay) pop.style.setProperty("--ay", ay);
      return;
    }
  }
  pop.classList.remove("side");
  // Centre on the button, then pull back inside the bar. The three-line button sits at the
  // very left edge and its pop-up is three buttons wide, so centred alone puts the first one
  // off the side of the screen.
  const margin = 10 * k;
  const lo = rr.left + half + margin, hi = rr.right - half - margin;
  let cx = br.left + br.width / 2 + dx * k;
  if (lo <= hi) cx = Math.max(lo, Math.min(hi, cx));
  const left = ((cx - rr.left) / k) + "px";
  // Rise clear of the button, and of anything stacked over it that the pop would land on.
  // A button inside an already-open pop-up sits above the whole bar, so this resolves to
  // "10px over the button" for it and to "10px over the tallest thing in the way" otherwise.
  //
  // Only things in the bar's own flow count. The pop-ups hang off the bar as children of it,
  // so measuring them here makes each one clear the other: open one, and the next frame
  // lifts it past the first, and the frame after that lifts it again. That is a runaway -
  // it put both of them a hundred thousand pixels off the top of the screen.
  let top = br.top;
  for (const el of row.children) {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;   // a hidden child is a 0x0 box at the page origin
    const pos = getComputedStyle(el).position;
    if (pos === "absolute" || pos === "fixed") continue;   // an overlay, not part of the bar
    if (r.right > cx - half && r.left < cx + half) top = Math.min(top, r.top);
  }
  // (HUD v4) the spin hexagon stands proud of the bar's top: a pop over it clears it too
  const hexBox = row.querySelector(".hudframe .spinwrap");
  if (hexBox) {
    const r = hexBox.getBoundingClientRect();
    if (r.height && r.right > cx - half && r.left < cx + half) top = Math.min(top, r.top);
  }
  const bottom = ((rr.bottom - top) / k + 14) + "px";   // clear of the bar by its pointer's length
  if (pop.style.left !== left) pop.style.left = left;        // only write on a real move, so
  if (pop.style.bottom !== bottom) pop.style.bottom = bottom;  // the tracker costs reads only
  // the pointer on the pop's foot sits over the button even where the pop was pulled aside
  // (--ax, in the pop's own px: its rect carries its scale)
  const s = pr.width / Math.max(1, pop.offsetWidth), w = pop.offsetWidth;
  const ax = Math.max(24, Math.min(w - 24, (br.left + br.width / 2 - (cx - half)) / Math.max(.01, s))).toFixed(1) + "px";
  if (pop.style.getPropertyValue("--ax") !== ax) pop.style.setProperty("--ax", ax);
}
const spinArrows = (() => {
  const TURN = 3000;   // ms per revolution
  let raf = 0, t0 = 0, angle = 0, winding = null;
  const put = () => { const b = $("spinBtn"); if (b) b.style.setProperty("--arrows", angle.toFixed(2) + "deg"); };
  const tick = now => {
    if (winding) {
      const p = Math.min(1, (now - winding.t0) / winding.ms);
      angle = winding.from + (winding.to - winding.from) * (1 - Math.pow(1 - p, 3));
      put();
      if (p >= 1) { winding = null; angle = 0; put(); raf = 0; return; }
    } else {
      angle = Math.max(0, now - t0) / TURN * 360;
      put();
    }
    raf = requestAnimationFrame(tick);
  };
  return {
    start() {
      if (REDUCED_MOTION || (raf && !winding)) return;   // already turning
      winding = null;
      t0 = performance.now() + 800;                       // after the press's quick turn
      if (!raf) raf = requestAnimationFrame(tick);
    },
    stop() {
      if (!raf || winding) return;
      const to = Math.ceil(angle / 360) * 360;            // on to the next upright
      winding = { from: angle, to, t0: performance.now(), ms: Math.max(250, (to - angle) / 360 * TURN * .6) };
    },
  };
})();
