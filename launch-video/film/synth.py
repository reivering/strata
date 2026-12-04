# Synthesizes the film's sound bed from events.json (written by build.mjs).
# Minimal electronic pulse, warm marimba/woodblock UI ticks and soft noise whooshes. Deterministic.
import json, wave, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SR = 48000
ev = json.load(open(os.path.join(HERE, 'events.json')))
N = int(ev['total'] * SR)
out = np.zeros((N, 2))
rng = np.random.default_rng(7)
t_all = np.arange(N) / SR

def add(sig, t0, gain=1.0, pan=0.0):
    i = int(t0 * SR)
    if i >= N: return
    sig = sig[: N - i]
    l = np.cos((pan + 1) * np.pi / 4); r = np.sin((pan + 1) * np.pi / 4)
    out[i:i + len(sig), 0] += sig * gain * l * 1.414
    out[i:i + len(sig), 1] += sig * gain * r * 1.414

def env(n, a, d):
    t = np.arange(n) / SR
    return np.minimum(t / max(a, 1e-4), 1.0) * np.exp(-t / d)

def marimba(f, dur=0.5, d=0.12):
    n = int(dur * SR); t = np.arange(n) / SR
    s = np.sin(2*np.pi*f*t) * env(n, 0.002, d) + 0.35*np.sin(2*np.pi*f*3.93*t) * env(n, 0.001, d*0.25) + 0.12*np.sin(2*np.pi*f*9.2*t)*env(n,0.0005,d*0.08)
    return s

def woodblock(f=1100, dur=0.12):
    n = int(dur * SR); t = np.arange(n) / SR
    noise = rng.standard_normal(n) * env(n, 0.0005, 0.004)
    return 0.6*np.sin(2*np.pi*f*t)*env(n,0.0005,0.018) + 0.25*np.sin(2*np.pi*f*1.6*t)*env(n,0.0005,0.01) + 0.15*noise

def lowpass(x, cutoff):
    # one-pole, cutoff can be an array
    a = np.exp(-2*np.pi*np.asarray(cutoff)/SR) * np.ones(len(x))
    y = np.zeros_like(x); p = 0.0
    for i in range(len(x)):
        p = (1-a[i])*x[i] + a[i]*p; y[i] = p
    return y

def whoosh(dur=0.6, rise=True, peak=0.5):
    n = int(dur*SR); t = np.arange(n)/SR
    shape = np.sin(np.pi*np.clip(t/dur,0,1))**2
    if rise: shape = np.where(t < dur*peak, (t/(dur*peak))**2, np.exp(-(t-dur*peak)/(dur*0.18)))
    cut = 300 + 3200*shape
    x = lowpass(rng.standard_normal(n), cut)
    x = lowpass(x, cut)
    return x * shape / (np.abs(x).max()+1e-9)

# --- bed: soft pulse at 112 bpm, filtered pad, both enveloped by the film's arc
bpm = 112; beat = 60/bpm
# Pad (A minor-ish, warm), very low level
pad = np.zeros(N)
for f, g in [(110, 1.0), (164.81, 0.6), (220, 0.45), (261.63, 0.3)]:
    pad += g*np.sin(2*np.pi*f*t_all + 0.3*np.sin(2*np.pi*0.13*t_all))
pad = lowpass(pad, 900)
arc = np.interp(t_all, [0, 2.0, 5, 33, 35.5, 38.5], [0.25, 0.55, 0.8, 0.8, 0.6, 0.0])
out[:, 0] += pad * arc * 0.05; out[:, 1] += pad * arc * 0.05
# Pulse: muted sub thump on every beat from 2.1 s, soft hat on offbeats from 5 s
k = 0
tb = 2.1
while tb < 36.6:
    n = int(0.35*SR); t = np.arange(n)/SR
    f = 52 + 40*np.exp(-t/0.03)
    thump = np.sin(2*np.pi*np.cumsum(f)/SR) * env(n, 0.003, 0.09)
    add(thump, tb, 0.33 if k % 4 == 0 else 0.22)
    if tb > 5:
        hn = int(0.06*SR)
        hat = rng.standard_normal(hn) * env(hn, 0.001, 0.012)
        hat = hat - lowpass(hat, 5000)
        add(hat, tb + beat/2, 0.05, pan=0.3 if k % 2 else -0.3)
    tb += beat; k += 1

notes = [523.25, 587.33, 659.25, 783.99, 880.0]
ci = 0
for c in ev['cues']:
    t0, kind = c['t'], c['kind']
    if kind == 'click': add(marimba(notes[ci % 3 + 1] / 2, 0.4, 0.06), t0, 0.22); add(woodblock(1300, 0.06), t0, 0.12); ci += 1
    elif kind == 'tick': add(woodblock(1500, 0.08), t0, 0.16, pan=-0.2)
    elif kind == 'key': add(woodblock(2200 + 120*(ci % 3), 0.04), t0, 0.06, pan=0.15); ci += 1
    elif kind == 'pop': add(marimba(659.25, 0.5, 0.09), t0, 0.2)
    elif kind == 'confirm': add(marimba(783.99, 0.6, 0.12), t0, 0.16); add(marimba(1046.5, 0.5, 0.08), t0 + 0.06, 0.09)
    elif kind == 'send': add(marimba(587.33, 0.5, 0.1), t0, 0.18); add(woodblock(1200, 0.06), t0, 0.1)
    elif kind in ('grab', 'drop'): add(woodblock(900 if kind == 'grab' else 700, 0.1), t0, 0.2)
    elif kind == 'success':
        for j, f in enumerate([523.25, 659.25, 783.99]): add(marimba(f, 0.8, 0.16), t0 + j*0.07, 0.15)
    elif kind == 'reveal': add(marimba(440, 1.2, 0.35), t0, 0.18); add(marimba(659.25, 1.0, 0.25), t0+0.05, 0.1)
    elif kind == 'swipe': add(whoosh(0.35, True, 0.5), t0, 0.07, pan=0.2)
    elif kind == 'whoosh-soft': add(whoosh(0.6, True, 0.55), t0, 0.08)
    elif kind == 'whoosh-in': add(whoosh(0.7, True, 0.75), t0, 0.12)
    elif kind == 'whoosh-out': add(whoosh(0.9, True, 0.3), t0, 0.1)
    elif kind == 'logo':
        for j, f in enumerate([440, 554.37, 659.25, 880]): add(marimba(f, 1.6, 0.4), t0 + j*0.12, 0.14)

# Fade, normalise loudness roughly, soft limit
fade = np.clip((ev['total'] - t_all) / 1.5, 0, 1)[:, None]
out *= fade
rms = np.sqrt(np.mean(out**2)); out *= 0.1 / (rms + 1e-9)
out = np.tanh(out * 1.2) / np.tanh(1.2)
out *= 0.89 / max(np.abs(out).max(), 1e-9)
pcm = (out * 32767).astype('<i2')
with wave.open(os.path.join(HERE, 'assets', 'audio', 'strata-bed.wav'), 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('wrote bed', ev['total'], 's,', len(ev['cues']), 'cues')
