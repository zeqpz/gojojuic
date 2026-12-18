/* Juice Dojo - the sound: the recorded takes, the synth fallback, the music director (part of the game split from game.js; see game/core.js). */
"use strict";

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
    // Recorded takes (tools/sfx/full.py, 2026-12-17: these were oscillators, "too synthetic"); each keeps its old
    // synthesised sound only as a stand-in until the takes have loaded.
    clack() {      // hyoshigi: two hard wooden clappers
      if (sample("clack", { jitter: .03 })) return;
      const j = 1 + (Math.random() - .5) * .06;
      tone(1180 * j, .07, .22, "sine", 0, .97); tone(2630 * j, .045, .12, "sine", 0, .97); noise(.025, 5200, 3000, 1.4, .28); },
    // a piece's second cut: a short wet snick (quiet: a line of wedges plays several at once)
    chop() {
      if (sample("chop", { jitter: .08 })) return;
      const j = 1 + (Math.random() - .5) * .12; noise(.05, 5600 * j, 2400, 1.6, .14); noise(.07, 1400 * j, 500, 1.2, .1); },
    // the iai beat: the blade's ring in the silence before the fruit comes apart
    iai() {
      sample("sword_draw", { rate: 1.35, jitter: .03, gain: .7 });
      if (sample("blade_ring", { jitter: .02 })) return;
      tone(2480, .5, .05, "sine", .02, 1.003); tone(3720, .35, .025, "sine", .02, 1.002); },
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
    // the multiplier hit: a big drum, a struck bronze bell and a crash cymbal, recorded (the music's synthesised bells and the old
    // power-up sweep made it sound synthetic - owner, 2026-12-17); the bells only stand in until the takes load
    power() {
      if (sample("multiplier", { jitter: .02 })) return;
      music.cue("mult"); tone(440, .35, .16, "sawtooth", 0, 3); tone(880, .3, .08, "sine", .05, 2); },
    freeze() {
      music.cue("frost");
      if (sample("frost")) return; noise(.6, 6000, 9000, 4, .2, "highpass"); [2637, 3136, 3520].forEach((f, i) => tone(f, .5, .05, "sine", i * .07)); },
    fuse() {
      if (sample("fuse", { jitter: 0 })) return; noise(.6, 5000, 7000, 6, .12, "bandpass"); },
    // the bomb's tick: a heavy timer's metal click, a step higher every tick
    bombTick(i = 0) {
      const j = 1 + i * .07;
      if (sample("bomb_tick", { rate: j, jitter: 0, take: 0 })) return;     // one timer, so one take
      tone(1900 * j, .045, .16, "square", 0, .92); noise(.03, 6500, 4000, 2, .3); tone(82, .22, .45, "sine", 0, .6); },
    // the last moment before it goes: the fuse flaring up, under the silence
    bombPrime() {
      if (sample("bomb_prime", { jitter: 0 })) return;
      noise(.36, 1800, 9500, 1.6, .22, "highpass"); tone(240, .36, .07, "sawtooth", 0, 2.6); },
    // the line lock: a wooden temple block per fruit, a step up the scale each one (one take, so the steps are a tune)
    lockTick(i = 0) {
      const st = [0, 2, 4, 7, 9, 12][Math.min(i, 5)];
      if (sample("lock_tick", { rate: Math.pow(2, st / 12), jitter: 0, take: 0 })) return;
      const f = 880 * Math.pow(2, st / 12); tone(f, .09, .09, "triangle", 0, 1.01); tone(f * 2, .05, .04, "sine"); },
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
