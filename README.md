# Juice Dojo

An original fruit-slicing slot for [Stake Engine](https://stake-engine.com), built on the workflow and HUD of
[zeqpz/orleans](https://github.com/zeqpz/orleans) and the skills/agents in [zeqpz/workflow](https://github.com/zeqpz/workflow).

## How it plays

- **Base spin = one wave.** A 4x4 formation of fruit falls through the dojo as real bodies (gravity + quadratic air
  drag, so each settles at its own terminal speed; collisions with mass and spin). As it passes through the board the
  blade slices every paying line, halves and juice fly, and the rest falls on out the bottom, bumping into whatever is
  in the way. 10 lines (4 rows, 4 columns, 2 diagonals) pay **both ways**: 3 or 4 of a kind from either end. 3+ lines in
  one wave is a combo (x2, 5+ lines x3). **No bombs in the base game.**
- **Fruit Frenzy** (3+ golden star fruit): up to **50 waves**, faster as it goes, richer in high fruit. Any wave may
  carry a **bomb** in place of one fruit: 3.5% on the first wave, +0.4% each wave, capped at 20%. A bomb ends the
  frenzy (wins are kept) after a slow-motion camera close-up. Multiplier peaches (x2/x3/x5/x10) are **per wave**:
  the peaches in a wave add up and multiply that wave's line wins only; with no line they do nothing, and nothing
  carries over. Frost grapes knock the bomb chance back to its start; side fruit pays every wave; clearing all 50
  brings the Gold Melon finale.
- **Bonus Buy** (orleans' 3-card shop): **Fruit Frenzy 77x**, **Xtreme Frenzy 265x** (peaches in almost every wave, often two,
  always x3/x5/x10; bomb 1.8% +0.15%/wave), **Bonus Boost 1.25x per spin** (toggle; Frenzy 1.6x as likely).
- RTP 96.70% in all four modes, max win 5,000x. Base hit rate 31.9%, frenzy ~1 in 193 spins (1 in ~120 boosted).

## Layout

| Path | What |
|---|---|
| `math/juice_math.py` | The whole math model: simulates books and writes `math/publish_files` (books, LUTs, index.json). `stats` for a quick estimate, `sim` to publish. LUT weights pin RTP to exactly 0.967. |
| `frontend/index.html`, `game/*.js` | The game: canvas physics, blade, juice, frenzy, finale, bet replay, resume. Split by concern (2026-12-17) into classic scripts loaded in order: `core` (globals, layout, fruit sheets), `world` (clocks, slow motion, camera), `render` (frame loop, frame-time governor, physics, drawing), `slicing`, `waves`, `frenzy`, `round`, `ui` (HUD, bonus shop), `sfx`, `intro`, `boot`. A file's own top-level code may only use what earlier files declare. |
| `frontend/bonus.css` | **The orleans bonus UI, identical**: the Bonus Buy shop, the bonus intro and the in-bonus counter plate, extracted the same way; Juice Dojo overrides at the end. |
| `frontend/hud.css`, `hud.js` | **The orleans HUD with Shark Drift's bar** (HUD v4, 2026-12-04): every orleans rule that styles `.bottom` and its pop-ups, extracted from the live orleans page in cascade order, plus its `placePop`, `spinArrows` and page-fit scaling (`--fit`, `--hs`); `buildHud` is zeqpz/sharkdrift's (the bar with a pointed left end, the spin hexagon standing proud of its right end, menu / sound and Rapid / Auto as separate glass tabs - SVG gradients and clips, no filter), warmed to the dojo's lacquer and gold (`HUD_GLASS`), with its rules in the override block at the end of `hud.css`. Restyle in overrides, don't hand-edit the extracted block. |
| `frontend/rgs.js`, `mock_rgs.py` | RGS client and local mock RGS (from orleans; port 8766). |
| `tools/blender/fruitkit.py` (+ `fruits_more.py`) | Procedural 3D fruit in Blender 5.2 (Cycles), in an old-casino / fish-table style: lacquer clear coat, hard highlights, coloured rim lights, polished gold specials; halves are real bisected geometry with a glossy INSIDE material on the cut. Renders a 64-frame tumble, a 24-frame rocking half and the 8-frame slice-open clips. |
| `tools/pack_sprites.py` | Packs the Blender frames into one WebP sheet per fruit (`frontend/assets/fruit/`) + `meta.json`, and `art/blender/contact.png`. |
| `tools/sfx/jd.py`, `jd_spec.py`, `accents.py` | Sound effects: OpenRouter Seed Audio takes (prompts in `jd_spec.py`) cut, cleaned and mastered with fallslotsga's sfx tools -> `frontend/assets/sfx/*.ogg` + `sfx.json` (24 sets, 67 takes: a slice per fruit, swoosh, drop, bump, fuse, boom, frenzy_start, multiplier, frost, combo x3 rising, line_win, big_win, coin_tick). `game/*.js` plays a different take each time with a pitch nudge; synth fallback. Run `fallslotsga/.venv python tools/sfx/jd.py all`. |
| `tools/gen_art.py`, `tools/orimg.py` | OpenRouter image generation (background, logo, 2D references). Key: `%USERPROFILE%\.juicedojo\openrouter-key.txt`, else `Documents\gamdevkey.txt`; never printed. |
| `tools/gen_scene.py`, `pack_casino.py`, `pack_features.py` | The scene: a glossy 2000s fruit-machine casino hall (CASINO jobs: red lacquer, gold dragon pillars, sunburst, a beam of marquee bulbs) and two silk lanterns -> `frontend/assets/scene/casino*.webp`, `lantern2.webp`; `casino.json` holds the painted bulbs' positions, which `placeBulbs()` lights as chase lights (faster during wins and the frenzy). Also the features screen's plate + icons -> `assets/features/`. (The older cartoon wall / outdoor art is still generated by the same script; `pack_scene.py` packs the outdoor set.) |
| Performance | Nothing on screen animates a CSS filter or a background position (they repaint every frame): glows breathe by opacity. Fruit sheets are drawn once onto the canvas at load so the GPU has them before the first wave; other touch screens load `assets/fruit/m/` (3/4 size, 144 px cells). |
| Phone tier (`window.MOBILE` / `html.mob`, set in `index.html`) | iPhones and phones: the phone sheets `assets/fruit/s/` (`tools/pack_phone_sheets.py`: 128 px cells, every other tumble frame, crossfaded; own `meta.json`), music streamed through one `<audio>` element into the Web Audio graph, effects decoded mono at 32 kHz, a smaller particle pool / fewer lit stains / half-size ray fans (`fxkit.js`), no Bonus-button canvas, no fruit rain or turning rays on the win screen, and no filters, blend modes or idle CSS animations (`cine.css`). iPhone 12 profile (Falcos `mem_trace.js`): board 411 -> 209 MB, bonus peak 530 -> 286 MB. |
| Cinematic pass (`cine.css`, `game/*.js` bombTick / lockLine / METERS / slashWipe, `fxkit.js` fuseBurst / lockOn / drawFore) | The bomb's tension beat: it hangs, swells and kicks on every tick (`fruitScale`), its glow and fuse run hotter, a red vignette breathes in, then primes trembling white-hot; the blast has a hit-stop, two shockwaves, a camera punch, a smoke ring and hanging embers. Line lock (each paying fruit flares in its juice colour on a rising tick, joined by a cord of light, then the blade), hit-stop and camera punch on heavy cuts and combos, a katana slash wipe into and out of the frenzy, foreground out-of-focus lights moving 1.4x with the camera. The catch (`dropBoard`, `catchStep`): the 4x4 falls as one square block, and a wave with something to cut brakes onto its cells dead in the middle of the board and sinks on slowly while the slow motion (10% base, 30% frenzy, starting just before it lands) plays its lines. The frenzy's meters on the wall (`#meters`): wave track (to the Gold Melon) and bomb-chance gauge, fitted above the board on narrow screens (`fitMeters`); the frenzy's waves / peaches / best wave under the total win. Icons: `tools/pack_meter_icons.py` (frames of the fruit renders). |
| Cut styles, juice in the eye, calmer camera (`game/*.js` slice / splitPiece / lineStyle / lensShot, 2026-12-04) | Five ways a fruit comes apart, picked per line from its cells and count (a replay cuts the same way): the two halves (as before); **iai** - the blade passes, the fruit hangs whole with a white-hot seam for a heartbeat, the halves slide off each other and burst; **quarters**, **wedges** and **chop** - the opened halves are split again by a flick of the blade into half-moons, three wedges or three strips, clipped from the halves' own rendered flesh face. Heavy lines (4 of a kind, watermelon, pineapple) get iai / wedges / quarters. Juice now and then flies at the camera and hits the glass (a blink of its colour, the splat punching out with droplets round it, clinging and fading within ~3 s; five at most, two on a phone, never sliding down the screen). The camera makes one gentle push-in per wave (1.3x at most, no pans from line to line, a smooth shake). The frenzy's edges darken red by each wave's real bomb chance, with a heartbeat from half the cap; a sheen runs across each formation as it lands; a slash wipe cuts into the big win. Rounds a little quicker (fall 5% faster, shorter holds). Phone tier: quarters instead of wedges / strips, small unblurred lens splats. |
| Opening (`game/*.js` runIntro / runFeatures) | As zeqpz/orleans: the black-and-white SMUKIEZ ident (letters + sounds from orleans, `assets/intro_letters`, `assets/sfx/intro`) while loading, then the Juice Dojo title over three ninja plates that explain the game, CLICK TO PLAY. |
| Cinematics (`game/*.js` cam, starCinematic) | Slow motion and a gentle push-in on line wins; the star fruit (bonus icons) get a heartbeat-timed close-up, three or more a riser, a beat of silence and one hit. |
| `tools/sfx/gen_music.py`, `pack_music.py` | Lyria 3 music: calm ninja loops for the base game and the frenzy, cut to whole bars; key / BPM / beat grid in `assets/music/music.json`. `SFX.music.cue()` plays in-key koto / bell / drone stingers on that grid for stars, lines, combos, wins, big wins, the bonus and the bomb. |
| `tools/sfx/gen_sfx2.py`, `remaster.py` | Seed Audio takes for the cinematic set; `remaster.py` rebuilds every effect crisp at 48 kHz (bandwidth extension + EQ) from `art/raw/audio/sfx_orig/`. |

## Run

```
python -m venv .venv && .venv\Scripts\python -m pip install zstandard numpy scipy soundfile pillow
.venv\Scripts\python.exe frontend/mock_rgs.py
```
then http://localhost:8766/index.html?sessionID=test&rgs_url=http://localhost:8766&lang=en&device=desktop
(the first start unpacks the books into `math/mock_cache/`, ~12 s).

Rebuild art: `blender -b --factory-startup --python tools/blender/fruitkit.py -- all build,render` (~3 min), then
`python tools/pack_sprites.py`. Live: in the Blender MCP session `exec` fruitkit.py and call `gallery()`.

Rebuild math: `python math/juice_math.py sim --base 300000 --bonus 60000` (~10 min), delete `math/mock_cache/`,
restart the mock. Keep `frontend/rules.js` (pays, frenzy numbers) in step with the constants in `juice_math.py`.
