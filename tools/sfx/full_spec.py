"""Juice Dojo sound pass 3, full band (owner, 2026-12-17: "the sound effects are bad and need to be redone, sound
muffled and too synthetic, especially the multiplier hits").

Why the earlier passes fell short:
  - Seed Audio 1.0 was asked for raw PCM, which it renders at 24 kHz: nothing above ~11 kHz (muffled).
  - remaster.py then re-made a top end with a saturating "exciter" - distortion, not air (synthetic fizz).
  - The special slices had numpy-synthesised accents mixed on (a zap, a sparkle, coins), and the bomb tick, line lock,
    hyoshigi, second cut and the iai's blade ring were oscillators in the page.
This pass asks Seed Audio 1.5 for MP3, which it delivers at 44.1 kHz with real content to ~15 kHz, for real acoustic
sources only, and nothing is synthesised or excited afterwards. full.py runs it.

name -> dict
  p      what the sound is (the prefix and the close are added by full.py)
  n      takes to generate        keep   how many ship (a play picks one other than the last)
  mode   "peak"   a window `pre` s before to `post` s after the loudest moment, eased in and out (a whoosh)
         "one"    the first strong event: from its onset to where it stays `gap` s quiet (one hit, one slice)
         "whole"  all the activity from the first onset, pauses under `gap` s merged (a sting, a riser, a whoosh)
         "window" the steadiest `dur[1]` s stretch (a sound that is itself a texture: the fuse)
  dur    (min s, max s)   gap  s   hp  high-pass Hz   fout  end fade ms
  M      momentary-max loudness target (LUFS); for a set that shipped before, its measured level, so the game's
         mix stays where it was        vol  the manifest's play volume
  dry    True: no room ("close-mic, dry")   False: the natural space is part of the sound (taiko, gong, risers)
  steps  semitone steps: the kept take varispeeded into this many files (an escalating series)"""

FX = "[Sound effect only. No voice, no speech, no singing, no music.] "
MUS = "[Sound effect only. No voice, no speech, no singing, no lyrics.] "
REAL = (" A real recorded sound from real objects, natural and organic, high-fidelity studio recording with crisp, "
        "detailed high frequencies. No synthesizer, no electronic or digital sounds, not cartoonish.")
DRY = " Single isolated sound, close-mic, dry, no reverb, no background noise, then silence."
ROOM = " Single isolated sound with only its natural room sound, no background noise, then silence."

# Foley wording: "a knife chopping through X in one hard stroke" gives a crack and a wet crunch with real transients;
# "a blade swiped through the air and through X, over in half a second" gave a short wash of noise (the blade's swish
# is its own sound in the game, SFX.swoosh, so a slice needs none)
CHOP = "Foley recording of a sharp chef's knife chopping straight through "


def cut(fruit, what, M, vol=.8, n=6, dur=(.22, .7), fout=70, **kw):
    return dict(p=CHOP + fruit + " in one hard stroke: " + what + " One single chop, then silence.",
                n=n, keep=3, mode="one", dur=dur, gap=.12, hp=55, fout=fout, M=M, vol=vol, dry=True,
                **{"split": True, "after": .25, **kw})


S = {
    # ---------------- the fruit slices (one set per symbol) ----------------
    "slice_H1": cut("a whole ripe watermelon", "the crisp crack of the thick rind, a wet juicy crunch of the flesh, "
                    "and juice splashing.", -13.3),
    "slice_H2": cut("a ripe pineapple", "a tough, fibrous crunch through the rough skin and stringy flesh, and a wet "
                    "spurt of juice.", -13.9),
    "slice_H3": cut("a soft ripe dragon fruit", "a soft, smooth, creamy wet squish as the tender seedy flesh parts.",
                    -14.1),
    "slice_H4": cut("a hard coconut", "a sharp, hard, woody crack of the shell splitting, then a quick slosh of "
                    "coconut water.", -17.7),
    "slice_L1": cut("a juicy orange", "the peel splitting and a wet citrus burst of juice spraying out.", -14.2),
    "slice_L2": cut("a crisp fresh apple", "one loud, clean, crunchy snap of the firm juicy flesh.", -14.8),
    "slice_L3": cut("a lemon", "a light snap of the peel and a tight little wet squirt of juice.", -14.1),
    "slice_L4": cut("a small kiwi fruit", "a small, soft, quick wet squish of the tender flesh.", -14.2, vol=.75),
    # the bonus icon: the chop and a real glass chime shimmer (it was a synthesised sparkle). Asked for together, the
    # chimes came ~1.5 s after a long chop, so the two are generated apart and layered like the multiplier
    "sc_chop": cut("a crisp star fruit", "a bright, crunchy, juicy chop.", -13.5, part=True),
    "sc_chime": dict(p=FX + "A cluster of small glass wind chimes brushed once by hand: a bright, delicate, shimmering "
                     "glassy tinkle that rings out and fades.", n=5, keep=3, mode="whole", dur=(.6, 1.3), gap=.3,
                     hp=500, fout=300, M=-15.0, vol=0, attack=True, part=True, dry=True),
    "slice_SC": dict(layers=[("sc_chop", 0.0, 0.0), ("sc_chime", .06, 0.0)], n=0, keep=3, dur=(.5, 1.3), fout=300,
                     M=-13.5, vol=.85),
    # the multiplier peach: a fuller, weightier chop (the multiplier set below plays on top of it)
    "slice_PW": cut("a big ripe juicy peach", "a heavy, soft, wet, juicy chop with a big splash of juice.", -13.2,
                    vol=.85),
    "slice_FRZ": cut("a bunch of frozen icy grapes", "a crisp glassy crunch of ice cracking with tinkling ice shards, "
                     "and a small cold wet squish.", -13.0, dur=(.3, .9), fout=120, split=False),
    # the gold melon finale (repeated many times, a little higher each): a rich chop and a few real coins
    "slice_JM": cut("a large ripe golden melon", "a rich, full, juicy wet chop, warm and satisfying, with a light "
                    "jingle of a few real gold coins.", -13.1, vol=.7, dur=(.3, .8), fout=140, split=False),

    # ---------------- blade and board ----------------
    "swoosh": dict(p=FX + "A thin bamboo cane whipped very fast through the air right past the microphone: one "
                   "short, sharp, airy whoosh.", n=7, keep=4, mode="peak", pre=.1, post=.2, dur=(.15, .3), gap=.08, hp=90, fout=40,
                   M=-16.7, vol=.5, dry=True),
    "bump": dict(p=FX + "Two ripe oranges knocking together once: one soft, short, rounded, slightly hollow thunk.",
                 n=6, keep=3, mode="one", dur=(.03, .07), gap=.05, hp=60, fout=20, M=-24.2, vol=.45, attack=True, dry=True),
    "drop": dict(p=FX + "A dozen ripe fruits tossed up into the air together: a soft airy whoosh with a light "
                 "rustle and a few gentle soft fruit tumbles.", n=5, keep=2, mode="whole", dur=(.4, 1.0), gap=.2,
                 hp=70, fout=150, M=-17.0, vol=.5, dry=True),

    # ---------------- frenzy ----------------
    "fuse": dict(p=FX + "A real lit fuse burning: a steady, crackling, spitting sizzle and hiss with small sparks "
                 "popping, continuous for three seconds.", n=5, keep=2, mode="window", dur=(.6, .9), gap=.2, hp=250,
                 fout=90, M=-20.1, vol=.55, dry=True),
    "boom": dict(p=FX + "A big explosion: one deep, powerful, punchy boom with a rumbling decay and a little debris "
                 "pattering down.", n=6, keep=2, mode="whole", dur=(.7, 1.8), gap=.35, hp=30, fout=350, M=-13.5,
                 vol=.9, attack=True, dry=False),
    "frenzy_start": dict(p=MUS + "A short, bright, exciting Japanese flourish on real instruments: three powerful "
                         "taiko drum hits building up, then a fast shakuhachi bamboo flute run rising to a high held "
                         "note over a cymbal swell. About two seconds, energetic and celebratory.", n=6, keep=2,
                         mode="whole", dur=(1.4, 2.8), gap=.6, hp=40, fout=300, M=-11.1, vol=.85, dry=False),
    # THE multiplier hit (owner: "especially the multiplier hits"): a drum and a struck bronze bell at the same instant.
    # Asked for both in one take, Seed Audio plays them one after the other (the drum, then the bell 0.3-1.1 s later),
    # so each is generated on its own and full.py layers them with their attacks aligned - real recordings, no synth.
    "mult_drum": dict(p=FX + "One single huge Japanese odaiko drum hit, struck hard: a deep, punchy, booming low thump "
                      "with a short natural hall decay.", n=6, keep=3, mode="one", dur=(.3, 1.4), gap=.3, hp=30,
                      fout=220, M=-12.0, vol=0, attack=True, part=True, dry=False),
    "mult_bell": dict(p=FX + "One single bronze temple bell struck hard with a metal mallet: a bright, clear, "
                      "shimmering metallic strike that rings out with rich overtones.", n=6, keep=3, mode="one",
                      dur=(.6, 1.8), gap=.4, hp=150, fout=260, M=-12.0, vol=0, attack=True, part=True, dry=False),
    # the top: drum and bell alone kept 99% of their energy under 4 kHz, so a real cymbal crash rides on the hit
    "mult_crash": dict(p=FX + "One single hard strike on a bright brass crash cymbal with a stick: a sharp, crisp, "
                       "sizzling metallic splash that rings out and fades.", n=6, keep=3, mode="one", dur=(.4, 1.8),
                       gap=.4, hp=900, fout=300, M=-14.0, vol=0, attack=True, part=True, dry=True),
    "multiplier": dict(layers=[("mult_drum", 0.0, 0.0), ("mult_bell", .006, 1.0), ("mult_crash", .003, -3.0)], n=0,
                       keep=3, dur=(.6, 1.8),
                       fout=260, M=-11.0, vol=.7),
    "frost": dict(p=FX + "Ice forming fast: a cold airy rush of wind with crisp glassy ice crystals cracking, "
                  "crackling and tinkling as they freeze.", n=6, keep=2, mode="whole", dur=(.5, 1.3), gap=.25, hp=120,
                  fout=220, M=-15.3, vol=.65, dry=True),
    "big_win": dict(p=MUS + "A big celebratory win on real instruments: a bright brass fanfare hit with taiko drums "
                    "swelling up, shimmering cymbals and a cascade of real gold coins pouring, ending on a "
                    "triumphant ringing chord. About two seconds.", n=6, keep=2, mode="whole", dur=(1.5, 2.7),
                    gap=.5, hp=40, fout=400, M=-11.4, vol=.9, dry=False),
    "coin_tick": dict(p=FX + "One single small gold coin tapped lightly on another coin: one tiny, short, bright, "
                      "metallic tick.", n=6, keep=3, mode="one", dur=(.02, .12), gap=.03, hp=400, fout=15,
                      M=-22.9, vol=.35, attack=True, dry=True),

    # ---------------- the cinematics ----------------
    "heartbeat": dict(p=FX + "One single deep, slow human heartbeat, lub-dub, heavy and close, recorded through a "
                      "stethoscope.", n=5, keep=1, mode="one", dur=(.35, .9), gap=.3, hp=25, fout=80, M=-15.8,
                      vol=.9, dry=True),
    "riser": dict(p=MUS + "A tense cinematic riser: a rush of air and a real string orchestra tremolo swelling up "
                  "fast over two seconds to a peak, then cut off.", n=4, keep=2, mode="whole", dur=(1.0, 3.0),
                  gap=.3, hp=40, fout=60, M=-14.5, vol=.6, dry=False),
    "slowmo_in": dict(p=FX + "Time slowing down: a deep, heavy whoosh of air that drops in pitch and stretches out "
                      "into a low rumble.", n=4, keep=2, mode="whole", dur=(.6, 2.5), gap=.3, hp=25, fout=300,
                      M=-11.9, vol=.7, dry=False),
    "slowmo_out": dict(p=FX + "Time snapping back to speed: a quick swell of air rushing upward into a soft snap.",
                       n=4, keep=2, mode="whole", dur=(.4, 2.0), gap=.25, hp=40, fout=120, M=-13.9, vol=.55,
                       dry=False),
    "taiko": dict(p=FX + "One huge Japanese taiko drum hit, deep and booming, in a wooden hall.", n=5, keep=2,
                  mode="one", dur=(.5, 2.5), gap=.4, hp=25, fout=300, M=-15.1, vol=.9, attack=True, dry=False),
    "gong": dict(p=FX + "One big bronze gong struck hard with a felt mallet: a bright shimmering crash that swells "
                 "and rings out.", n=4, keep=2, mode="whole", dur=(1.5, 4.0), gap=.5, hp=35, fout=600, M=-12.0,
                 vol=.7, attack=True, dry=False),
    "star_ping": dict(p=FX + "A small real glockenspiel struck with brass mallets: a quick bright sparkling run of "
                      "four notes going up, with a soft shimmer of glass wind chimes.", n=5, keep=2, mode="one",
                      dur=(.3, 1.2), gap=.25, hp=200, fout=250, M=-9.8, vol=.6, attack=True, dry=True),
    "cam_whoosh": dict(p=FX + "A soft, smooth, wide air whoosh, like a large heavy cloth swung slowly past the "
                       "microphone.", n=4, keep=2, mode="whole", dur=(.3, 1.5), gap=.2, hp=60, fout=200, M=-13.3,
                       vol=.35, dry=True),
    "sword_draw": dict(p=FX + "A steel katana drawn fast from its wooden scabbard: a crisp metallic shing that "
                       "rings.", n=5, keep=2, mode="one", dur=(.2, .8), gap=.15, hp=150, fout=150, M=-16.7,
                       vol=.45, split=True, after=.15, dry=True),
    "impact": dict(p=FX + "A heavy cinematic impact: one huge bass drum and a deep thud hit together, with a short "
                   "whoosh of air after.", n=5, keep=2, mode="one", dur=(.5, 1.6), gap=.4, hp=25, fout=350,
                   M=-12.6, vol=.8, attack=True, dry=False),

    # ---------------- these were oscillators in the page (sfx.js) ----------------
    "clack": dict(p=FX + "Two hard wooden hyoshigi clappers struck together once: one sharp, dry, bright, loud "
                  "wooden clack.", n=6, keep=2, mode="one", dur=(.05, .4), gap=.05, hp=150, fout=40, M=-16.0,
                  vol=.6, attack=True, dry=True),
    "bomb_tick": dict(p=FX + "One single tick of a heavy mechanical timer: a hard, sharp metal click of a clock "
                      "mechanism with a small low knock.", n=6, keep=3, mode="one", dur=(.03, .15), gap=.05, hp=60,
                      fout=30, M=-15.0, vol=.8, attack=True, dry=True),
    "bomb_prime": dict(p=FX + "A lit fuse flaring up right before an explosion: a fast, fizzing hiss that grows "
                       "louder and brighter for half a second, then stops.", n=5, keep=2, mode="whole",
                       dur=(.3, .8), gap=.15, hp=200, fout=40, M=-16.0, vol=.7, dry=True),
    "lock_tick": dict(p=FX + "One single tap on a small wooden temple block with a hard mallet: one short, clear, "
                      "hollow wooden tock.", n=6, keep=2, mode="one", dur=(.05, .4), gap=.05, hp=150, fout=40,
                      M=-18.0, vol=.6, attack=True, dry=True),
    "chop": dict(p=FX + "A sharp knife snicking quickly through a small piece of soft fruit: one tiny, short, wet "
                 "snick.", n=6, keep=3, mode="peak", pre=.004, post=.09, pkw=.002, dur=(.05, .1), gap=.04,
                 hp=200, fout=25, M=-20.0, vol=.45, dry=True),     # (the takes are whole slices: their sharpest
                                                                    # transient, decaying fast, is the snick)
    "blade_ring": dict(p=FX + "A steel sword blade struck lightly: a pure, high, metallic ring that hangs in the air "
                       "and fades slowly.", n=5, keep=2, mode="one", dur=(.4, 1.4), gap=.25, hp=400, fout=250,
                       M=-20.0, vol=.5, attack=True, dry=True),
}

# shipped before but never played (the wins' tunes are the music director's): dropped from the manifest
RETIRED = ["combo", "line_win", "ui_click"]


# struck sounds: a second strike inside a take (the ring never falls silent between them) ends the first and is a
# candidate of its own (not the slices, whose crunch rightly follows the swish, nor the boom's debris)
SPLIT = ({n for n, v in S.items() if v.get("attack")} - {"boom"}) | {n for n, v in S.items() if v.get("split")}
# the layer parts are not shipped on their own
PARTS = {n for n, v in S.items() if v.get("part")}


def prompt(name):
    s = S[name]
    p = s["p"] if s["p"].startswith("[") else FX + s["p"]
    return p + REAL + (DRY if s["dry"] else ROOM)
