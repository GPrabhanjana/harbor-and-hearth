"""Cuts the game's sounds from real recordings. Nothing is generated: clips are only trimmed, softened and levelled.

python art/sounds.py <folder with the recordings> public/sounds
The folder holds casino/ (Kenney's Casino Audio, unzipped), wobble/ (boardgame piece wobbles, unzipped) and
bsb/ (0266, 0581, 1427, 2115 and 2573.mp3 from BigSoundBank). Links are in public/sounds/CREDITS.txt.
"""
import pathlib, subprocess, sys
import numpy as np

SOURCE, OUT, RATE = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), 44100
OUT.mkdir(parents=True, exist_ok=True)

def load(path, channels=1):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(SOURCE / path), "-ac", str(channels), "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, "<f4").reshape(-1, channels).astype(float)

def soften(x, low, high):
    """Gentle slopes that take off rumble below `low` and hiss above `high`."""
    f = np.fft.rfftfreq(len(x) + RATE, 1 / RATE)[:, None]
    shape = 1 / np.sqrt(1 + (low / np.maximum(f, 1)) ** 4) / np.sqrt(1 + (f / high) ** 4)
    return np.fft.irfft(np.fft.rfft(x, len(x) + RATE, axis=0) * shape, axis=0)[:len(x)]

def loudness(x, window=.1):
    """The loudest tenth of a second, in dB, ignoring rumble that small speakers cannot play."""
    energy = (soften(x, 150, 12000) ** 2).mean(axis=1); n = int(window * RATE)
    if len(energy) < n: energy = np.pad(energy, (0, n - len(energy)))
    total = np.cumsum(np.pad(energy, (1, 0)))
    return 10 * np.log10(max(1e-12, (total[n:] - total[:-n]).max() / n))

def save(name, x, level, fade_in=.002, fade_out=.04, rate="80k", steady=False):
    """Short sounds are matched by their highest point, long steady ones by how loud they seem."""
    a, b = int(fade_in * RATE), int(fade_out * RATE); x = x.copy()
    if a: x[:a] *= np.linspace(0, 1, a)[:, None]
    if b: x[-b:] *= np.cos(np.linspace(0, np.pi / 2, b))[:, None] ** 2
    x *= 10 ** ((level - (loudness(x) if steady else 20 * np.log10(np.abs(x).max()))) / 20)
    peak = np.abs(x).max()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", str(x.shape[1]), "-i", "-", "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", rate, str(OUT / f"{name}.mp3")], input=x.astype("<f4").tobytes(), check=True)
    print(f"{name:10} {len(x) / RATE:6.2f}s  level {loudness(x):6.1f} dB  peak {20 * np.log10(peak):6.1f} dB  {(OUT / f'{name}.mp3').stat().st_size} bytes")

def clip(path, longest, low=90, high=5000):
    """From just before the first contact until it has died away."""
    x = soften(load(path), low, high); env = np.convolve(np.abs(x[:, 0]), np.ones(200) / 200, "same"); loud = np.flatnonzero(env > env.max() * .06)
    return x[max(0, loud[0] - 90):min(len(x), loud[-1] + 2200, loud[0] + int(longest * RATE))]

taps = soften(load("bsb/1427.mp3"), 90, 2600)
for i, at in enumerate((2.734, 3.477, 4.23, 5.697, 6.41), 1): save(f"press-{i}", taps[int((at - .004) * RATE):int((at + .11) * RATE)], -20)
card = "casino/Audio/{}.ogg".format
for i, name in enumerate(("card-slide-1", "card-slide-2", "card-slide-3", "card-slide-5"), 1): save(f"card-{i}", clip(card(name), .18, high=3800), -22)
for i in range(1, 5): save(f"spend-{i}", clip(card(f"card-place-{i}"), .18, high=3400), -23)
for i, name in enumerate(("die-throw-1", "die-throw-4", "chip-lay-3"), 1): save(f"piece-{i}", clip(card(name), .3, high=3800), -17)
# Two real dice rolled on a wooden table, each from the first knock until they lie still.
dice = soften(load("bsb/0581.mp3"), 110, 3000)
for i, (at, seconds) in enumerate(((21.595, .72), (26.515, .56), (24.145, .52), (4.125, .5)), 1): save(f"dice-{i}", dice[int(at * RATE):int((at + seconds) * RATE)], -17, fade_out=.1)
for i, name in enumerate(("wobble04", "wobble03"), 1): save(f"raider-{i}", clip(next(p.relative_to(SOURCE) for p in SOURCE.glob(f"wobble/**/{name}.ogg")), .65, high=3800), -18, fade_out=.2)
# Sliders: single dry clacks from dice shaken in a cup, all alike, so that a row of them sounds like a ratchet.
clacks = soften(load(card("dice-shake-3")), 260, 3400)
for i, at in enumerate((.911, .996, 1.222, 1.343), 1): save(f"tick-{i}", clacks[int((at - .002) * RATE):int((at + .034) * RATE)], -18, .0005, .02)
save("turn", clip(card("card-fan-1"), .7, high=3800), -20, fade_out=.1)
save("offer", clip(card("card-shove-4"), .4, high=3800), -20, fade_out=.08)

# One soft strike of a real bell, played at half speed so that it is low and mellow like a ship's bell. A win strikes it twice.
bell = load("bsb/2115.mp3")[int(.03 * RATE):]; bell = soften(np.interp(np.arange(0, len(bell) - 1, .5), np.arange(len(bell)), bell[:, 0])[:, None], 200, 1500)
strike = bell[:int(1.9 * RATE)]; save("award", strike, -25, .006, 1.2)
twice = np.zeros((int(2.6 * RATE), 1)); twice[:len(strike)] += strike * .8; second = int(.55 * RATE); twice[second:second + len(strike)] += strike; save("win", twice, -23, .006, 1.3)

# The sea repeats every 40 seconds. Its end is blended into its beginning, with a spare second so players can loop inside the file.
sea, start, loop, blend = soften(load("bsb/0266.mp3", 2), 170, 2600), int(6.5 * RATE), 40 * RATE, 4 * RATE
body = sea[start:start + loop].copy(); mix = np.linspace(0, np.pi / 2, blend)[:, None]
body[:blend] = body[:blend] * np.sin(mix) + sea[start + loop:start + loop + blend] * np.cos(mix)
save("sea", np.concatenate([body, body[:RATE]]), -27, 0, 0, "96k", steady=True)
gulls = soften(load("bsb/2573.mp3"), 950, 2600)
for i, (a, b) in enumerate(((74.2, 81.6), (83.2, 87.6), (106.0, 113.2)), 1): save(f"gull-{i}", gulls[int(a * RATE):int(b * RATE)], -31, .9, 1.4, "64k", steady=True)
