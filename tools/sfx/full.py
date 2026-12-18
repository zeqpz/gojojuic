"""Juice Dojo sound pass 3 (full band), end to end and self-contained: prompts and levels in full_spec.py.

  python tools/sfx/full.py gen    [name ...]   # Seed Audio 1.5 takes as 44.1 kHz MP3 -> %TEMP%/juicedojo_sfx_full/raw
  python tools/sfx/full.py cut    [name ...]   # every take: high-pass, its event cut out, cleaned, levelled -> cand/
  python tools/sfx/full.py pick   [name ...]   # the `keep` best per set, one per take -> picks.json (MANUAL wins)
  python tools/sfx/full.py final  [name ...]   # mono OGG Vorbis 44.1 kHz -> frontend/assets/sfx + sfx.json
  python tools/sfx/full.py sheet  [name ...]   # spectrogram contact sheet of the picks -> %TEMP%/.../sheet_<n>.png
  python tools/sfx/full.py all    [name ...]   # gen cut pick final sheet

Nothing is synthesised or "excited": the takes are only high-passed, cut, cleaned of their own bed, levelled and
limited. Key: %USERPROFILE%/.juicedojo/openrouter-key.txt (never printed). Seed Audio 1.5 costs ~$0.0025 per second of
audio. Python: numpy, scipy, soundfile (libsndfile >= 1.1 reads MP3), Pillow for the sheet."""
import concurrent.futures as cf
import glob, io, json, os, sys, time, urllib.error, urllib.request
import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import maximum_filter1d, minimum_filter1d

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import full_spec as FS  # noqa: E402

W = os.path.join(os.environ.get("TEMP", "/tmp"), "juicedojo_sfx_full")
RAW, CAND = os.path.join(W, "raw"), os.path.join(W, "cand")
OUT = os.path.join(ROOT, "frontend", "assets", "sfx")
MANIFEST = os.path.join(OUT, "sfx.json")
SR = 44100
MODEL = "bytedance-seed/seed-audio-1-5"
KEY = os.path.join(os.environ.get("USERPROFILE", os.path.expanduser("~")), ".juicedojo", "openrouter-key.txt")
CEIL_DB = -1.5
# hand picks after listening / looking: name -> ["<take>_<event>", ...] (cand file stems)
MANUAL = {
    "slice_H3": ["4_1", "2_0", "3_2"],          # (3_0, a flat wash, scored second)
    "slice_L1": ["5_1", "5_0", "3_0"],          # (2_0 / 4_1: a noisy bed)
    "chop": ["3_0", "5_0", "4_0"],              # the sharpest snicks (a short take's bed hardly matters), within 2 dB
    "bomb_tick": ["5_1", "6_0", "4_0"],         # single clicks (1_0 / 2_0 / 3_1 ratchet); sfx.js plays take 0 only
    "slice_JM": ["6_0", "2_2", "1_0"],          # (3_0 sat 3 dB under the others)
    "slice_H4": ["6_0", "4_2", "3_0"],          # (5_0: 1.6 dB short of the target)
    "slice_FRZ": ["4_0", "3_0", "1_1"],         # (6_1: 3 dB under, and a 0.39 s stub)
    "star_ping": ["2_2", "4_2"],                # (3_0: 4 dB under)
}


# ------------------------------------------------------------------ OpenRouter
def _req(path, body=None, timeout=240):
    req = urllib.request.Request("https://openrouter.ai/api/v1" + path, method="POST" if body else "GET",
                                 data=None if body is None else json.dumps(body).encode("utf-8"))
    req.add_header("Authorization", "Bearer " + open(KEY, encoding="utf-8").read().strip())
    req.add_header("X-Title", "juice dojo sfx")
    if body is not None:
        req.add_header("Content-Type", "application/json")
    return urllib.request.urlopen(req, timeout=timeout)


def usage():
    try:
        with _req("/key") as r:
            return float(json.load(r)["data"]["usage"])
    except Exception:
        return None


def speech(text):
    last = None
    for a in range(4):                  # Seed Audio turns a few requests away at random: ask again
        try:
            with _req("/audio/speech", {"model": MODEL, "input": text, "response_format": "mp3"}) as r:
                return r.read(), r.headers.get("Content-Type", "")
        except urllib.error.HTTPError as e:
            last = f"HTTP {e.code}: {e.read()[:300]!r}"
            if e.code in (401, 402, 403):
                break
        except Exception as e:
            last = repr(e)
        time.sleep(3 + 4 * a)
    raise RuntimeError(last)


def load(path):
    y, sr = sf.read(path, always_2d=True)
    if sr != SR:
        g = np.gcd(SR, sr)
        y = signal.resample_poly(y, SR // g, sr // g, axis=0)
    return y


def gen(names):
    os.makedirs(RAW, exist_ok=True)
    names = [p for n in names for p in ([l[0] for l in FS.S[n]["layers"]] if "layers" in FS.S[n] else [n])]
    work = [(n, t) for n in names for t in range(1, FS.S[n]["n"] + 1)
            if not os.path.exists(os.path.join(RAW, f"{n}_{t}.mp3"))]
    u0 = usage()
    print(f"{len(work)} takes to make", flush=True)

    def one(job):
        n, t = job
        try:
            b, ct = speech(FS.prompt(n))
        except Exception as e:
            return n, t, f"ERR {str(e)[:200]}", 0
        p = os.path.join(RAW, f"{n}_{t}.mp3")
        open(p + ".part", "wb").write(b)
        try:
            y, sr = sf.read(io.BytesIO(b))
        except Exception as e:
            return n, t, f"ERR unreadable {ct} {e}", 0
        os.replace(p + ".part", p)
        return n, t, f"{len(y) / sr:.2f}s {sr}Hz", len(y) / sr

    secs = errs = 0
    with cf.ThreadPoolExecutor(6) as ex:
        for i, (n, t, r, d) in enumerate(ex.map(one, work), 1):
            secs += d
            if r.startswith("ERR"):
                errs += 1
                print(f"[{i}/{len(work)}] {n}_{t}: {r}", flush=True)
    u1 = usage()
    cost = f"${u1 - u0:.3f} on the key" if u0 is not None and u1 is not None else "cost unknown"
    print(f"{errs} errors, {secs:.0f}s of audio, {cost}", flush=True)


# ------------------------------------------------------------------ levels and dynamics
def k_weight(x):
    """BS.1770 pre-filter + RLB high-pass (bilinear, any rate)."""
    f0, G, Q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    K = np.tan(np.pi * f0 / SR); Vh = 10 ** (G / 20); Vb = Vh ** 0.4996667741545416
    a0 = 1 + K / Q + K * K
    b1 = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0]
    a1 = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    f0, Q = 38.13547087602444, 0.5003270373238773
    K = np.tan(np.pi * f0 / SR)
    a2 = [1, 2 * (K * K - 1) / (1 + K / Q + K * K), (1 - K / Q + K * K) / (1 + K / Q + K * K)]
    return signal.lfilter([1, -2, 1], a2, signal.lfilter(b1, a1, x, axis=0), axis=0)


def mmax(x):
    """Momentary-max loudness (400 ms windows, 100 ms hop), LUFS: the level of a short sound's loudest moment."""
    x = x if x.ndim > 1 else x[:, None]
    y = k_weight(x)
    blk, hop = int(.4 * SR), int(.1 * SR)
    if len(y) < blk:
        y = np.vstack([y, np.zeros((blk - len(y), y.shape[1]))])
    ms = [(y[i:i + blk] ** 2).mean(0).sum() for i in range(0, len(y) - blk + 1, hop)]
    return float(-0.691 + 10 * np.log10(max(ms) + 1e-15))


def limit(y, ceil_db=CEIL_DB, look=.0015, rel=.06, blk=32):
    """Look-ahead peak limiter (mono)."""
    ceil = 10 ** (ceil_db / 20)
    need = np.minimum(1, ceil / np.maximum(np.abs(y), 1e-12))
    n = max(1, int(look * SR))
    g = minimum_filter1d(need, 2 * n + 1, mode="nearest")
    nb = -(-len(g) // blk)
    bmin = np.pad(g, (0, nb * blk - len(g)), constant_values=1).reshape(nb, blk).min(1)
    r = np.exp(-blk / (rel * SR))
    out = np.empty(nb); v = 1.0
    for i in range(nb):
        v = bmin[i] if bmin[i] < v else r * v + (1 - r) * bmin[i]
        out[i] = v
    out = np.minimum(np.repeat(out, blk)[:len(g)], g)
    out = np.convolve(np.pad(out, (n, n), mode="edge"), np.ones(n) / n, mode="same")[n:-n]
    return np.clip(y * out, -ceil, ceil)


def env_db(m, win):
    n = max(1, int(win * SR))
    e = np.sqrt(signal.convolve(m ** 2, np.ones(n) / n, mode="same")) + 1e-12
    return 20 * np.log10(e / e.max())


def bed_db(m):
    """The take's own noise bed (dB re its loudest 20 ms). A ringing tail is not a bed, so it is read where there is no
    sound: the stretch before the first onset (Seed Audio usually leaves one), else the quietest 2% of 20 ms frames."""
    n = int(.02 * SR); k = len(m) // n
    r = np.sqrt((m[:k * n].reshape(k, n) ** 2).mean(1)) + 1e-12
    d = 20 * np.log10(r / r.max())
    on = int(np.argmax(d > -30))
    if on >= 5:
        return float(np.median(d[:on - 1]))
    return float(np.percentile(d, 2))


def attack(m, a, b):
    """Where a hit really starts, ahead of any lead-in: the first moment within 6 dB of the loudest point of [a, b),
    backed up to the valley in the 80 ms before it (the bottom of its attack)."""
    n = int(.002 * SR)
    e = 20 * np.log10(np.sqrt(signal.convolve(m[a:b] ** 2, np.ones(n) / n, mode="same")) + 1e-9)
    c = int(np.argmax(e > e.max() - 6))
    lo = max(0, c - int(.08 * SR))
    v = lo + int(np.argmin(e[lo:c + 1]))
    return a + max(0, v - int(.001 * SR))


def denoise(y, bed):
    """Spectral gate against the take's own quiet frames (only for a take with an audible bed): Wiener-style gain,
    floored at -18 dB and smoothed over time so nothing warbles."""
    m = y.mean(1)
    f, t, Z = signal.stft(y.T, SR, nperseg=1024, noverlap=768)
    P = (np.abs(Z) ** 2).mean(0)
    fr = (P.sum(0))
    q = fr <= np.percentile(fr, 15)
    if q.sum() < 4:
        return y
    N = P[:, q].mean(1, keepdims=True)
    G = np.maximum(10 ** (-18 / 20), 1 - 1.6 * N / (P + 1e-20)) ** .5
    G = signal.lfilter([.35], [1, -.65], G, axis=1)                 # ~10 ms smoothing
    _, out = signal.istft(Z * G[None], SR, nperseg=1024, noverlap=768)
    return out.T[:len(m)]


def expand(m, thr_db, ratio=3.0):
    """Downward expander under thr (dB re peak): the bed between and after the events sinks away."""
    a, r = np.exp(-1 / (.002 * SR)), np.exp(-1 / (.06 * SR))
    x = np.abs(m); e = np.empty_like(x); v = 0.0
    xs = signal.lfilter([1 - a], [1, -a], x)                         # fast attack follower, then a slow release
    for i in range(0, len(x), 64):
        seg = xs[i:i + 64].max()
        v = seg if seg > v else r ** 64 * v + (1 - r ** 64) * seg
        e[i:i + 64] = v
    d = 20 * np.log10(e / (np.abs(m).max() + 1e-12) + 1e-12)
    g = np.where(d < thr_db, 10 ** ((d - thr_db) * (ratio - 1) / 20), 1.0)
    return np.maximum(g, 1e-4)


# ------------------------------------------------------------------ cutting
def groups(d, thr, gap):
    act = d > thr
    edges = np.flatnonzero(np.diff(np.concatenate([[0], act.astype(np.int8), [0]])))
    segs = [[int(a), int(b)] for a, b in edges.reshape(-1, 2)]
    out = []
    for s in segs:
        if out and s[0] - out[-1][1] < gap * SR:
            out[-1][1] = s[1]
        else:
            out.append(s)
    return [(a, b, float(d[a:b].max())) for a, b in out]


def retriggers(m, a, b, rise=12, after=.06):
    """Later strikes inside [a, b): the level above 250 Hz jumping >= `rise` dB within 20 ms to within 30 dB of the
    peak (above 250 Hz: a drum's low boom ripples a short level meter by many dB each cycle; a strike's attack is
    bright). Returns the valley before each jump."""
    n = int(.005 * SR)
    hp = signal.sosfilt(signal.butter(2, 250, "highpass", fs=SR, output="sos"), m[a:b])
    e = 20 * np.log10(np.sqrt(signal.convolve(hp ** 2, np.ones(n) / n, mode="same")) + 1e-9)
    e -= e.max()
    w = int(.02 * SR)
    if len(e) <= 3 * w:                                           # (a blip: no room for a second strike)
        return []
    lo = minimum_filter1d(e, w, origin=(w - 1) // 2)              # the minimum over the 20 ms before each sample
    prev = maximum_filter1d(e, 2 * w, origin=(2 * w - 1) // 2)    # the loudest of the 40 ms before ...
    prev = np.concatenate([np.full(w, 99.0), prev[:-w]])          # ... ending 20 ms back (before this attack)
    hits = np.flatnonzero((e - lo >= rise) & (e > -24) & (e - prev >= 4))
    out, last = [], int(after * SR)
    for i in hits:
        if i >= last:
            v = max(0, i - w) + int(np.argmin(e[max(0, i - w):i + 1]))
            out.append(a + v)
            last = i + int(after * SR)
    return out


def transient(z):
    """How much the loudest 2 ms stands out over the sound's typical level (dB): a crack or crunch scores high, a
    flat wash of noise low."""
    n = int(.002 * SR)
    e = np.sqrt(signal.convolve(z ** 2, np.ones(n) / n, mode="same")) + 1e-9
    act = e > e.max() * 10 ** (-30 / 20)
    return round(float(20 * np.log10(e.max() / np.median(e[act]))), 1)


def fade(y, ms_in, ms_out):
    y = y.copy()
    a, b = min(len(y) // 3, max(1, int(ms_in / 1000 * SR))), min(len(y) // 2, max(1, int(ms_out / 1000 * SR)))
    y[:a] *= np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    y[-b:] *= np.cos(np.linspace(0, np.pi / 2, b)) ** 2
    y[0] = y[-1] = 0
    return y


def cut_take(name, path):
    """All usable events of one take -> [(y mono levelled, info)]."""
    s = FS.S[name]
    mn, mx = s["dur"]
    raw = load(path)
    if len(raw) < int(.05 * SR) or np.abs(raw).max() < 1e-3:
        return []
    clip = float((np.abs(raw) > .99).mean())
    y = raw - raw.mean(0)
    y = signal.sosfiltfilt(signal.butter(4, s["hp"], "highpass", fs=SR, output="sos"), y, axis=0)
    m0 = y.mean(1)
    bed = bed_db(m0)
    den = bed > -52
    if den:
        y = denoise(y, bed)
    m = y.mean(1)
    d = env_db(m, .005)
    res = []
    if s["mode"] == "window":
        L = int(mx * SR); d50 = env_db(m, .05); hop = int(.02 * SR)
        best = None
        for a in range(0, max(1, len(m) - L), hop):
            w = d50[a:a + L]
            if w.min() < -30:
                continue
            sc = w.std() - .15 * w.mean()
            if best is None or sc < best[0]:
                best = (sc, a)
        if best is None:
            return []
        evs = [(best[1], best[1] + L, 0.0, False)]
    elif s["mode"] == "peak":
        top = int(np.argmax(env_db(m, s.get("pkw", .02))))         # (pkw: a short window finds a transient)
        a, b = max(0, top - int(s["pre"] * SR)), min(len(m), top + int(s["post"] * SR))
        z = m[a:b].copy(); k = top - a
        z[:k] *= np.linspace(0, 1, k) ** 2                           # swells in, falls away fast
        z[k:] *= np.linspace(1, 0, len(z) - k) ** 1.6
        pk = 20 * np.log10(np.abs(z).max() + 1e-12)
        z = limit(z * 10 ** (min(s["M"] - mmax(z), CEIL_DB + 4 - pk) / 20))
        Z = np.abs(np.fft.rfft(z)) ** 2; f = np.fft.rfftfreq(len(z), 1 / SR)
        return [(z, dict(file=f"{os.path.basename(path)[len(name) + 1:-4]}_0", dur=round(len(z) / SR, 3), M=round(mmax(z), 1),
                         short=round(s["M"] - mmax(z), 1), bed=round(bed, 1), den=den, clip=clip, trunc=False,
                         capped=False, hf10=round(float(10 * np.log10(Z[f > 10000].sum() / Z.sum() + 1e-20)), 1),
                         hf14=round(float(10 * np.log10(Z[f > 14000].sum() / Z.sum() + 1e-20)), 1),
                         cen=round(float((f * Z).sum() / Z.sum()), 0), at=round(a / SR, 3), trans=transient(z)))]
    else:
        gs = groups(d, -34, s["gap"])
        if s["mode"] == "one":
            evs = []
            for i, (ga, gb, gp) in enumerate(gs):
                nx = gs[i + 1][0] if i + 1 < len(gs) else len(m)
                st = [ga] + (retriggers(m, ga, gb, after=s.get("after", .06)) if name in FS.SPLIT else [])
                for k, x in enumerate(st):                          # each strike its own event, ending at the next
                    en = st[k + 1] if k + 1 < len(st) else gb
                    evs.append((x, en, float(d[x:en].max()), st[k + 1] if k + 1 < len(st) else nx))
            evs = [e for e in evs if e[2] > -8][:4]                  # the first strong ones: each a candidate
        else:
            if not gs:
                return []
            a0 = next(g[0] for g in gs if g[2] > -20)
            evs = [(a0, max(g[1] for g in gs), 0.0, len(m))]
        evs = [(a, b, pk, nxt) for a, b, pk, nxt in evs]
    for k, ev in enumerate(evs):
        a, b = ev[0], ev[1]
        nxt = ev[3] if len(ev) > 3 and ev[3] is not False else len(m)
        if s["mode"] != "window":
            if s.get("attack"):                                      # a hit: from its steepest attack, no lead-in
                top = a + int(np.argmax(d[a:b]))                     # the steepest rise up to its loudest moment
                a = attack(m, a, min(len(m), top + int(.05 * SR)))
            else:
                j = a                                                # back to where it really starts
                while j > 0 and a - j < .03 * SR and d[j - 1] > -50:
                    j -= 1
                a = max(0, j - int(.001 * SR))
            e = b                                                   # its tail, down to -54 dB, short of the next
            while e < min(len(m), nxt - int(.005 * SR)) and d[e] > -54:
                e += 1
            b = e
        trunc = b >= len(m) - int(.01 * SR) and d[-int(.02 * SR):].max() > -30
        z = m[a:b].copy()
        capped = len(z) > mx * SR
        if capped:
            z = z[:int(mx * SR)]
        if len(z) < mn * .8 * SR:
            continue
        g = expand(z, max(bed, -70) + 10) if s["mode"] != "window" else 1.0
        z = fade(z * g, 15 if s["mode"] == "window" else 1.5, s["fout"])
        pk = 20 * np.log10(np.abs(z).max() + 1e-12)
        gain = min(s["M"] - mmax(z), CEIL_DB + 4 - pk)                # to the target, at most 4 dB into the limiter
        z = limit(z * 10 ** (gain / 20))
        Z = np.abs(np.fft.rfft(z)) ** 2; f = np.fft.rfftfreq(len(z), 1 / SR)
        info = dict(file=f"{os.path.basename(path)[len(name) + 1:-4]}_{k}", dur=round(len(z) / SR, 3),
                    M=round(mmax(z), 1), short=round(s["M"] - mmax(z), 1), bed=round(bed, 1), den=den,
                    clip=clip, trunc=bool(trunc), capped=bool(capped),
                    hf10=round(float(10 * np.log10(Z[f > 10000].sum() / Z.sum() + 1e-20)), 1),
                    hf14=round(float(10 * np.log10(Z[f > 14000].sum() / Z.sum() + 1e-20)), 1),
                    cen=round(float((f * Z).sum() / Z.sum()), 0), at=round(a / SR, 3), trans=transient(z))
        res.append((z, info))
    return res


def cut(names):
    db_p = os.path.join(W, "cand.json")
    db = json.load(open(db_p)) if os.path.exists(db_p) else {}
    names = [p for n in names for p in ([l[0] for l in FS.S[n]["layers"]] if "layers" in FS.S[n] else [n])]
    for name in names:
        d = os.path.join(CAND, name)
        os.makedirs(d, exist_ok=True)
        for old in glob.glob(os.path.join(d, "*.wav")):
            os.remove(old)
        db[name] = []
        takes = sorted(glob.glob(os.path.join(RAW, f"{name}_*.mp3")), key=lambda p: int(p.rsplit("_", 1)[1][:-4]))
        for p in takes:
            for z, info in cut_take(name, p):
                sf.write(os.path.join(d, info["file"] + ".wav"), z, SR, subtype="FLOAT")
                db[name].append(info)
        print(f"{name:13s} {len(takes)} takes -> {len(db[name])} candidates", flush=True)
    json.dump(db, open(db_p, "w"), indent=0)


# ------------------------------------------------------------------ picking
def layer(name, db, picks):
    """A layered set: the i-th pick of every part, each from its attack, offset and gained (dB, each part first at
    the same loudness), summed, cut to the set's length and levelled like any take."""
    s = FS.S[name]
    d = os.path.join(CAND, name)
    os.makedirs(d, exist_ok=True)
    db[name], out = [], []
    for i in range(s["keep"]):
        parts = []
        for part, off, gdb in s["layers"]:
            if not picks.get(part):
                print(f"{name}: no picks for {part}"); return
            f = picks[part][i % len(picks[part])]
            y = sf.read(os.path.join(CAND, part, f + ".wav"))[0]
            y = y * 10 ** ((gdb + FS.S[part]["M"] - mmax(y)) / 20)
            parts.append((int(off * SR), y, f))
        n = min(max(o + len(y) for o, y, _ in parts), int(s["dur"][1] * SR))
        z = np.zeros(n)
        for o, y, _ in parts:
            z[o:o + len(y)] += y[:n - o]
        z = fade(z, 1, s["fout"])
        pk = 20 * np.log10(np.abs(z).max() + 1e-12)
        z = limit(z * 10 ** (min(s["M"] - mmax(z), CEIL_DB + 4 - pk) / 20))
        f = "+".join(p[2] for p in parts)
        sf.write(os.path.join(d, f + ".wav"), z, SR, subtype="FLOAT")
        Z = np.abs(np.fft.rfft(z)) ** 2; fr = np.fft.rfftfreq(len(z), 1 / SR)
        db[name].append(dict(file=f, dur=round(len(z) / SR, 3), M=round(mmax(z), 1), short=0, bed=-99, den=False,
                             clip=0, trunc=False, capped=False, cen=round(float((fr * Z).sum() / Z.sum()), 0), at=0,
                             hf10=round(float(10 * np.log10(Z[fr > 10000].sum() / Z.sum() + 1e-20)), 1),
                             hf14=round(float(10 * np.log10(Z[fr > 14000].sum() / Z.sum() + 1e-20)), 1), pen=0))
        out.append(f)
    picks[name] = out
    print(f"{name:13s} layered: " + "  ".join(out), flush=True)


def pick(names):
    db = json.load(open(os.path.join(W, "cand.json")))
    pk_p = os.path.join(W, "picks.json")
    picks = json.load(open(pk_p)) if os.path.exists(pk_p) else {}
    names = [p for n in names for p in ([l[0] for l in FS.S[n]["layers"]] + [n] if "layers" in FS.S[n] else [n])]
    for name in names:
        if "layers" in FS.S[name]:
            layer(name, db, picks)
            continue
        s, cs = FS.S[name], db.get(name, [])
        if not cs:
            print(f"{name:13s} NO CANDIDATES"); continue
        med = np.median([np.log2(c["cen"] + 1) for c in cs])
        for c in cs:
            p = 0.0
            p += 3 if c["clip"] > 2e-4 else 0                        # the generator clipped: distorted
            p += max(0, c["bed"] + 60) / 4                           # an audible bed
            p += 3 if c["trunc"] else 0                              # the take ends mid-sound
            p += .8 if c["capped"] else 0
            p += max(0, c["short"] - 1.5) / 2                        # too peaky to reach the level
            p += 1.5 * abs(np.log2(c["cen"] + 1) - med)              # unlike the rest of the set
            p += max(0, -c["hf10"] - 30) / 10 if s["hp"] >= 100 else 0   # a bright sound with no top: dull take
            p += .3 * int(c["file"].split("_")[1])                   # a take's first event before its repeats
            if name.startswith("slice_"):                            # a slice wants a crack / crunch, not a wash
                p += max(0, 13 - c.get("trans", 13)) / 2
            c["pen"] = round(p, 2)
        chosen = list(MANUAL.get(name, []))
        for c in sorted(cs, key=lambda c: c["pen"]):
            if len(chosen) >= s["keep"]:
                break
            if c["file"] not in chosen and c["file"].split("_")[0] not in {x.split("_")[0] for x in chosen}:
                chosen.append(c["file"])
        for c in sorted(cs, key=lambda c: c["pen"]):                 # too few takes: a second event of one
            if len(chosen) >= s["keep"]:
                break
            if c["file"] not in chosen:
                chosen.append(c["file"])
        picks[name] = chosen
        by = {c["file"]: c for c in cs}
        print(f"{name:13s} " + "  ".join(f"{f} {by[f]['dur']:.2f}s M{by[f]['M']} hf10 {by[f]['hf10']} bed {by[f]['bed']}"
                                          f" pen {by[f]['pen']}" for f in chosen), flush=True)
    json.dump(picks, open(pk_p, "w"), indent=1)
    json.dump(db, open(os.path.join(W, "cand.json"), "w"), indent=0)


# ------------------------------------------------------------------ shipping
def _pitch(y, st):
    if st == 0:
        return y
    r = 2 ** (st / 12)
    return np.interp(np.arange(int(len(y) / r)) * r, np.arange(len(y)), y)


def _ogg(path, y):
    y = np.concatenate([y, np.zeros(int(.01 * SR))])                 # the codec's ringing lands in silence
    for _ in range(4):
        try:
            sf.write(path, y, SR, format="OGG", subtype="VORBIS", compression_level=.15)
        except TypeError:
            sf.write(path, y, SR, format="OGG", subtype="VORBIS")
        d, _ = sf.read(path)
        pk = 20 * np.log10(np.abs(d).max() + 1e-12)
        if pk <= -1.0:
            return
        y = y * 10 ** ((-1.1 - pk) / 20)


def final(names):
    picks = json.load(open(os.path.join(W, "picks.json")))
    man = json.load(open(MANIFEST))
    for name in [n for n in names if n not in FS.PARTS]:
        s = FS.S[name]
        ys = [sf.read(os.path.join(CAND, name, f + ".wav"))[0] for f in picks.get(name, [])]
        if not ys:
            print(f"{name:13s} NOTHING PICKED"); continue
        if s.get("steps"):
            ys = [_pitch(ys[0], st) for st in s["steps"]]
        for old in glob.glob(os.path.join(OUT, f"{name}_*.ogg")):
            if old[len(os.path.join(OUT, name)) + 1:-4].isdigit():
                os.remove(old)
        files = []
        for i, y in enumerate(ys, 1):
            _ogg(os.path.join(OUT, f"{name}_{i}.ogg"), y)
            files.append(f"sfx/{name}_{i}.ogg")
        man[name] = {"files": files, "vol": s["vol"]}
        print(f"{name:13s} -> {len(files)} files", flush=True)
    for name in FS.RETIRED:
        if name in man:
            for f in man.pop(name)["files"]:
                p = os.path.join(OUT, f[4:])
                if os.path.exists(p):
                    os.remove(p)
            print(f"{name:13s} retired (never played)")
    json.dump({k: man[k] for k in sorted(man)}, open(MANIFEST, "w"), indent=1)


# ------------------------------------------------------------------ review
def _spec_img(y, w, h):
    from PIL import Image
    f, t, Z = signal.stft(y, SR, nperseg=1024, noverlap=1024 - max(16, len(y) // w))
    D = 20 * np.log10(np.abs(Z) + 1e-9)
    D = np.clip((D - (D.max() - 80)) / 80, 0, 1)[::-1]
    img = Image.fromarray((D * 255).astype(np.uint8)).resize((w, h))
    a = np.asarray(img).astype(float) / 255
    rgb = np.stack([np.clip(a * 1.6, 0, 1), np.clip(a * 1.6 - .5, 0, 1) ** 1.2, np.clip(.5 - abs(a - .4) * 2, 0, 1) + np.clip(a - .8, 0, 1) * 3], -1)
    return Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8))


def sheet(names, per=12):
    from PIL import Image, ImageDraw
    picks = json.load(open(os.path.join(W, "picks.json")))
    db = {n: {c["file"]: c for c in v} for n, v in json.load(open(os.path.join(W, "cand.json"))).items()}
    rows = [(n, f) for n in names for f in picks.get(n, [])]
    for page in range(0, len(rows), per):
        chunk = rows[page:page + per]
        cw, ch = 560, 150
        im = Image.new("RGB", (cw * 2, ch * ((len(chunk) + 1) // 2)), (8, 8, 12))
        dr = ImageDraw.Draw(im)
        for i, (n, f) in enumerate(chunk):
            y = sf.read(os.path.join(CAND, n, f + ".wav"))[0]
            x0, y0 = (i % 2) * cw, (i // 2) * ch
            im.paste(_spec_img(y, cw - 6, ch - 22), (x0 + 3, y0 + 19))
            for khz in (5, 10, 15, 20):                               # frequency guides
                yy = y0 + 19 + int((1 - khz * 1000 / (SR / 2)) * (ch - 22))
                dr.line([(x0 + 3, yy), (x0 + 12, yy)], fill=(120, 200, 255))
            c = db[n][f]
            dr.text((x0 + 4, y0 + 3), f"{n} {f}  {c['dur']:.2f}s  M{c['M']}  >10k {c['hf10']}  >14k {c['hf14']}  bed {c['bed']}  tr {c.get('trans', '')}",
                    fill=(235, 235, 235))
        p = os.path.join(W, f"sheet_{page // per + 1}.png")
        im.save(p)
        print(p)


def main():
    step, names = sys.argv[1], sys.argv[2:] or list(FS.S)
    bad = [n for n in names if n not in FS.S]
    if bad:
        sys.exit(f"unknown: {bad}")
    if step == "all":
        gen(names); cut(names); pick(names); final(names); sheet(names)
    else:
        globals()[step](names)


if __name__ == "__main__":
    main()
