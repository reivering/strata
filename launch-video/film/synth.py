# Studio-grade soundtrack & tactile UI foley synthesizer for Strata Launch Film v2.
# 116 BPM in C minor / Eb major: warm Rhodes/analog chords, syncopated bass, sidechained
# minimal house/future-garage groove, dotted-8th stereo pluck arp, FFT stereo hall reverb,
# and subtle Apple/Linear-style damped tactile UI micro-foley. Deterministic & pure numpy.
import json
import os
import wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SR = 48000
ev = json.load(open(os.path.join(HERE, 'events.json'), 'r', encoding='utf-8'))
TOTAL = float(ev['total'])
N = int(round(TOTAL * SR))
rng = np.random.default_rng(42)
t_all = np.arange(N, dtype=np.float64) / SR


# ---------------------------------------------------------------------------
# Fast FFT Spectral Filters & Stereo Hall Reverb (zero slow Python loops)
# ---------------------------------------------------------------------------
def _next_pow2(n: int) -> int:
    return 1 << (n - 1).bit_length()


def fft_filter(sig: np.ndarray, lo: float | None = None, hi: float | None = None, order: float = 2.5) -> np.ndarray:
    """Smooth zero-phase Butterworth-like frequency-domain filter (mono or stereo)."""
    n = sig.shape[0]
    nfft = _next_pow2(n)
    freqs = np.fft.rfftfreq(nfft, 1.0 / SR)
    H = np.ones_like(freqs)
    if hi is not None:
        H /= np.sqrt(1.0 + (freqs / max(hi, 1.0)) ** (2.0 * order))
    if lo is not None:
        with np.errstate(divide='ignore'):
            ratio = np.where(freqs > 0, lo / freqs, 1e9)
        H /= np.sqrt(1.0 + np.minimum(ratio, 1e4) ** (2.0 * order))
        H[0] = 0.0
    if sig.ndim == 1:
        spec = np.fft.rfft(sig, n=nfft)
        return np.fft.irfft(spec * H, n=nfft)[:n]
    out = np.empty_like(sig)
    for ch in range(sig.shape[1]):
        spec = np.fft.rfft(sig[:, ch], n=nfft)
        out[:, ch] = np.fft.irfft(spec * H, n=nfft)[:n]
    return out


def make_stereo_ir(rt60: float = 2.1, predelay: float = 0.018) -> np.ndarray:
    """Lush, diffused, warm stereo hall impulse response."""
    ir_len = int((rt60 + predelay + 0.2) * SR)
    t = np.arange(ir_len) / SR
    ir = np.zeros((ir_len, 2), dtype=np.float64)
    for ch, seed in enumerate([101, 202]):
        r = np.random.default_rng(seed)
        noise = r.standard_normal(ir_len)
        decay = np.exp(-6.9 * np.maximum(t - predelay, 0.0) / rt60)
        env = np.where(t >= predelay, decay, 0.0)
        # Smooth onset over 15ms so early reflections sound silky
        onset = np.clip((t - predelay) / 0.015, 0.0, 1.0)
        tail = noise * env * onset
        # Darken tail naturally like a warm studio plate/hall
        tail = fft_filter(tail, lo=140.0, hi=4200.0, order=2.0)
        # Add subtle early reflections
        for tap_t, tap_g in [(0.014, 0.28), (0.029, 0.21), (0.047, 0.16), (0.071, 0.11)]:
            idx = int((tap_t + ch * 0.004) * SR)
            if idx < ir_len:
                tail[idx] += tap_g * (1 if ch == 0 else -1)
        ir[:, ch] = tail
    ir /= (np.sqrt(np.mean(ir ** 2)) * 28.0 + 1e-9)
    return ir


def convolve_stereo(sig: np.ndarray, ir: np.ndarray) -> np.ndarray:
    n = sig.shape[0]
    m = ir.shape[0]
    nfft = _next_pow2(n + m - 1)
    out = np.zeros((n, 2), dtype=np.float64)
    for ch in range(2):
        S = np.fft.rfft(sig[:, ch], n=nfft)
        H = np.fft.rfft(ir[:, ch], n=nfft)
        out[:, ch] = np.fft.irfft(S * H, n=nfft)[:n]
    return out


def add_stereo(bus: np.ndarray, sig: np.ndarray, t0: float, gain: float = 1.0, pan: float = 0.0):
    i = int(round(t0 * SR))
    if i >= N or i < 0:
        return
    if sig.ndim == 1:
        sig = sig[: N - i]
        ang = (pan + 1.0) * np.pi / 4.0
        bus[i: i + len(sig), 0] += sig * gain * np.cos(ang) * 1.414
        bus[i: i + len(sig), 1] += sig * gain * np.sin(ang) * 1.414
    else:
        sig = sig[: N - i]
        bus[i: i + len(sig)] += sig * gain


def midi_to_hz(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def adsr(n: int, a: float, d: float, s: float, r: float) -> np.ndarray:
    t = np.arange(n, dtype=np.float64) / SR
    dur = n / SR
    env = np.ones(n, dtype=np.float64) * s
    a = max(a, 1e-4)
    d = max(d, 1e-4)
    r = max(r, 1e-4)
    rel_start = max(dur - r, a)
    # Attack
    mask_a = t < a
    env[mask_a] = t[mask_a] / a
    # Decay
    mask_d = (t >= a) & (t < rel_start)
    env[mask_d] = s + (1.0 - s) * np.exp(-(t[mask_d] - a) / d)
    # Release
    mask_r = t >= rel_start
    val_at_rel = s + (1.0 - s) * np.exp(-(rel_start - a) / d)
    env[mask_r] = val_at_rel * np.maximum(1.0 - (t[mask_r] - rel_start) / r, 0.0) ** 1.6
    return env


# ---------------------------------------------------------------------------
# Instrument Synthesizers (Warm Rhodes, Analog Pad, Moog Bass, Pluck, Drums)
# ---------------------------------------------------------------------------
def rhodes_note(midi: float, dur: float, vel: float = 1.0) -> np.ndarray:
    """Warm electric piano (Rhodes/Wurlitzer hybrid) with gentle tine attack & stereo chorus."""
    n = int(round((dur + 0.6) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f = midi_to_hz(midi)
    # Subtle FM tine attack (ratio 7.0 or 3.0) that dies quickly, leaving warm bell-like body
    tine_env = np.exp(-t / 0.055)
    body_env = adsr(n, 0.008, 0.42, 0.28, 0.55)
    # Two slightly detuned voices for lush stereo width
    vib = 0.0022 * np.sin(2 * np.pi * 4.2 * t)
    sig = np.zeros((n, 2), dtype=np.float64)
    for ch, det in enumerate([-0.0014, 0.0014]):
        fc = f * (1.0 + det)
        ph = 2 * np.pi * fc * (t + vib)
        fm = 0.32 * tine_env * np.sin(2 * np.pi * fc * 3.0 * t)
        fundamental = np.sin(ph + fm)
        second = 0.26 * np.sin(2 * ph) * np.exp(-t / 0.35)
        third = 0.08 * np.sin(3 * ph) * np.exp(-t / 0.14)
        tine = 0.10 * np.sin(2 * np.pi * fc * 7.0 * t) * np.exp(-t / 0.03)
        sig[:, ch] = (fundamental + second + third + tine) * body_env * vel
    return sig


def warm_pad_chord(midis: list[float], dur: float, brightness: float = 1350.0, swell: float = 0.45) -> np.ndarray:
    """Lush analog-style detuned stereo polysynth pad."""
    n = int(round((dur + 1.0) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    env = adsr(n, swell, 0.8, 0.72, 0.95)
    out = np.zeros((n, 2), dtype=np.float64)
    for idx, m in enumerate(midis):
        f = midi_to_hz(m)
        for ch, dets in enumerate([(-0.0032, 0.0011), (0.0034, -0.0013)]):
            v = np.zeros(n, dtype=np.float64)
            for d in dets:
                fc = f * (1.0 + d)
                # Band-limited warm saw/triangle blend (first 7 harmonics)
                ph = 2 * np.pi * fc * t + (idx * 0.7 + ch * 1.1)
                for h in range(1, 8):
                    if fc * h < SR * 0.42:
                        v += (1.0 / (h ** 1.35)) * np.sin(h * ph)
            out[:, ch] += v / len(midis)
    out = fft_filter(out, lo=95.0, hi=brightness, order=2.0)
    out *= env[:, None]
    return out


def moog_bass_note(midi: float, dur: float, vel: float = 1.0) -> np.ndarray:
    """Punchy analog sub-bass with warm harmonics and tight decay."""
    n = int(round((dur + 0.12) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f = midi_to_hz(midi)
    env = adsr(n, 0.006, 0.16, 0.45, 0.10)
    ph = 2 * np.pi * f * t
    # Rich sub + filtered 2nd/3rd/4th harmonics with fast harmonic pluck decay
    pluck = np.exp(-t / 0.075)
    sig = (
        1.00 * np.sin(ph)
        + 0.42 * np.sin(2 * ph) * (0.35 + 0.65 * pluck)
        + 0.22 * np.sin(3 * ph) * pluck
        + 0.12 * np.sin(4 * ph) * (pluck ** 1.5)
    )
    sig = np.tanh(sig * 1.15) * env * vel
    return fft_filter(sig, lo=32.0, hi=420.0, order=2.2)


def pluck_note(midi: float, dur: float = 0.35, vel: float = 1.0) -> np.ndarray:
    """Delicate glassy muted synth pluck (think Linear/Vercel motion arpeggio)."""
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f = midi_to_hz(midi)
    env = np.minimum(t / 0.004, 1.0) * np.exp(-t / 0.095)
    bri = np.exp(-t / 0.025)
    ph = 2 * np.pi * f * t
    sig = (
        0.75 * np.sin(ph)
        + 0.30 * np.sin(2 * ph) * (0.25 + 0.75 * bri)
        + 0.14 * np.sin(3 * ph) * bri
        + 0.06 * np.sin(4 * ph) * (bri ** 2)
    ) * env * vel
    return sig


def kick_drum(vel: float = 1.0) -> np.ndarray:
    """Tight, deep, modern minimal electronic kick (clean 48 Hz body + soft click)."""
    n = int(0.32 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    # Smooth pitch drop 135 Hz -> 48 Hz
    f_inst = 48.0 + 92.0 * np.exp(-t / 0.022)
    phase = 2 * np.pi * np.cumsum(f_inst) / SR
    body = np.sin(phase) * np.minimum(t / 0.0025, 1.0) * np.exp(-t / 0.085)
    # Soft beater click
    click = rng.standard_normal(n) * np.exp(-t / 0.004)
    click = fft_filter(click, lo=800.0, hi=3200.0, order=2.0) * 0.16
    sig = np.tanh((body + click) * 1.06) * vel
    return sig


def rim_clap(vel: float = 1.0) -> np.ndarray:
    """Warm, crisp studio-damped rimshot/clap hybrid for beats 2 & 4."""
    n = int(0.14 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    # Layered micro-bursts for organic clap width
    noise = rng.standard_normal(n)
    env = (
        0.65 * np.exp(-t / 0.010)
        + 0.55 * np.where(t >= 0.008, np.exp(-(t - 0.008) / 0.012), 0.0)
        + 0.40 * np.where(t >= 0.016, np.exp(-(t - 0.016) / 0.024), 0.0)
    )
    clap = fft_filter(noise * env, lo=1250.0, hi=7800.0, order=2.0)
    # Subtle woody click around 580 Hz
    rim = np.sin(2 * np.pi * 580.0 * t) * np.exp(-t / 0.006) * 0.18
    return (clap * 0.92 + rim) * vel


def hihat(open_hat: bool = False, vel: float = 1.0) -> np.ndarray:
    """Crisp, airy high-passed hi-hat / shaker."""
    dur = 0.14 if open_hat else 0.045
    decay = 0.042 if open_hat else 0.011
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    # Slight metallic sheen mixed with air
    metal = sum(np.sin(2 * np.pi * f * t) for f in [6210, 7830, 9410, 11240]) * 0.08
    sig = (noise + metal) * np.minimum(t / 0.0012, 1.0) * np.exp(-t / decay)
    sig = fft_filter(sig, lo=6800.0, hi=15500.0, order=2.0)
    return sig * vel


# ---------------------------------------------------------------------------
# Subtle Tactile UI Foley (Apple/Linear-style — quiet, damped, never cartoon)
# ---------------------------------------------------------------------------
def tactile_tick(pitch: float = 1150.0, dur: float = 0.028) -> np.ndarray:
    """Ultra-short damped micro-switch tick."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    body = np.sin(2 * np.pi * pitch * t) * np.exp(-t / 0.0045)
    thock = np.sin(2 * np.pi * (pitch * 0.28) * t) * np.exp(-t / 0.006) * 0.6
    air = fft_filter(rng.standard_normal(n) * np.exp(-t / 0.0025), lo=1800.0, hi=6500.0) * 0.35
    return (body * 0.45 + thock + air)


def tactile_click() -> np.ndarray:
    """Warm damped macOS/Linear glass-wood click."""
    n = int(0.045 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    thock = np.sin(2 * np.pi * 310.0 * t) * np.exp(-t / 0.008) * 0.75
    snap = np.sin(2 * np.pi * 1950.0 * t) * np.exp(-t / 0.003) * 0.35
    noise = fft_filter(rng.standard_normal(n) * np.exp(-t / 0.003), lo=1200.0, hi=5500.0) * 0.28
    return thock + snap + noise


def tactile_thock(freq: float = 220.0) -> np.ndarray:
    """Soft card grab / drop low-mid thock."""
    n = int(0.065 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = freq + 90.0 * np.exp(-t / 0.008)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.minimum(t / 0.002, 1.0) * np.exp(-t / 0.016)


def silky_whoosh(dur: float = 0.55, rise: bool = True, lo: float = 280.0, hi: float = 2400.0) -> np.ndarray:
    """Silky stereo band-passed air sweep (warm, never harsh white noise)."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    u = t / dur
    if rise:
        env = (u ** 1.8) * np.exp(-np.maximum(u - 0.65, 0.0) * 6.5) * np.sin(np.pi * u) ** 0.7
    else:
        env = ((1.0 - u) ** 1.4) * np.sin(np.pi * u) ** 0.8
    env /= (env.max() + 1e-9)
    sig = np.zeros((n, 2), dtype=np.float64)
    for ch in range(2):
        noise = rng.standard_normal(n)
        filtered = fft_filter(noise, lo=lo, hi=hi, order=2.2)
        sig[:, ch] = filtered * env
    sig /= (np.abs(sig).max() + 1e-9)
    return sig


def sub_impact(midi: float = 36.0, dur: float = 1.4) -> np.ndarray:
    """Warm cinematic sub-boom for scene arrival."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi)
    f = f0 + 34.0 * np.exp(-t / 0.045)
    ph = 2 * np.pi * np.cumsum(f) / SR
    sig = np.sin(ph) * np.minimum(t / 0.006, 1.0) * np.exp(-t / 0.36)
    return sig


# ---------------------------------------------------------------------------
# Compose the 39.0-Second Soundtrack
# ---------------------------------------------------------------------------
BPM = 116.0
BEAT = 60.0 / BPM         # 0.51724s
BAR = BEAT * 4.0          # 2.06897s
SIXTEENTH = BEAT / 4.0

# Separate buses so reverb + sidechain ducking sound like a real DAW mix!
bus_pad = np.zeros((N, 2), dtype=np.float64)     # sidechained, sent to reverb
bus_keys = np.zeros((N, 2), dtype=np.float64)    # sidechained, sent to reverb
bus_pluck = np.zeros((N, 2), dtype=np.float64)   # dotted-8th delay + reverb
bus_bass = np.zeros((N, 2), dtype=np.float64)    # tight sidechained low end (dry)
bus_drums = np.zeros((N, 2), dtype=np.float64)   # punchy dry + tiny room
bus_fx = np.zeros((N, 2), dtype=np.float64)      # subtle UI foley & swells
bus_reverb_send = np.zeros((N, 2), dtype=np.float64)

# --- 1. SCENE 1 INTRO (0.0s - 5.5s): Atmospheric Cm9 tension -> 2.2s "Meet Strata." arrival ---
# Dark low-passed Cm9 opening pad
cm9_intro = warm_pad_chord([48, 55, 58, 62, 63], dur=5.6, brightness=880.0, swell=0.85)
add_stereo(bus_pad, cm9_intro, 0.0, gain=0.22)

# Clean sub-boom + warm Cm9 Rhodes arrival exactly at 2.2s ("Meet Strata.")
add_stereo(bus_drums, sub_impact(36, 1.5), 2.18, gain=0.36)
for idx, m in enumerate([48, 55, 58, 62, 63]):
    note = rhodes_note(m, dur=3.1, vel=0.72)
    add_stereo(bus_keys, note, 2.20 + idx * 0.022, gain=0.14)
    add_stereo(bus_reverb_send, note, 2.20 + idx * 0.022, gain=0.11)

# Gentle rising air swell into the 5.5s Scene 2 groove drop
add_stereo(bus_fx, silky_whoosh(1.2, rise=True, lo=240.0, hi=3200.0), 4.32, gain=0.11)

# --- 2. MAIN PROGRESSION (5.5s - 33.5s): Abmaj7 -> Bb6 -> Gm7 -> Cm9 ---
# Each chord lasts 1 bar (2.069s). Starts cleanly at t = 5.50s (Scene 2 start).
PROGRESSION = [
    # (pad_midis, rhodes_midis, bass_root, arp_midis)
    ([44, 51, 55, 58, 60], [56, 60, 63, 67, 70], 32, [63, 67, 70, 72, 75]),  # Abmaj7
    ([46, 53, 55, 58, 62], [58, 62, 65, 67, 72], 34, [65, 67, 70, 74, 77]),  # Bb6
    ([43, 50, 53, 55, 58], [55, 58, 62, 65, 69], 31, [62, 65, 67, 70, 74]),  # Gm7
    ([48, 51, 55, 58, 62], [60, 63, 67, 70, 74], 36, [63, 67, 70, 74, 79]),  # Cm9
]

GROOVE_START = 5.50
GROOVE_END = 33.50
bar_idx = 0
t_bar = GROOVE_START
kick_times: list[float] = []

# Soft intro heartbeat kicks between 2.2s and 5.5s (4 beats before the drop)
for k_pre in range(6):
    tk = 2.20 + k_pre * BEAT
    if tk < GROOVE_START - 0.15:
        add_stereo(bus_drums, kick_drum(0.45 + 0.05 * k_pre), tk, gain=0.42)
        kick_times.append(tk)

while t_bar < GROOVE_END - 0.15:
    chord_pad, chord_rhodes, bass_root, arp_notes = PROGRESSION[bar_idx % 4]
    bar_dur = min(BAR, GROOVE_END - t_bar)

    # Brief classy breath/breakdown during first bar of Scene 4 (around 19.5s - 21.6s)
    is_breakdown = (19.0 <= t_bar <= 21.3)

    # Warm stereo polysynth pad
    bri = 1050.0 if is_breakdown else 1550.0
    pad_sig = warm_pad_chord(chord_pad, dur=bar_dur + 0.15, brightness=bri, swell=0.22)
    add_stereo(bus_pad, pad_sig, t_bar, gain=0.20 if not is_breakdown else 0.24)
    add_stereo(bus_reverb_send, pad_sig, t_bar, gain=0.10)

    # Rhodes electric-piano comping: warm beat 1 + tasteful syncopated push on beat 2.75
    for idx, m in enumerate(chord_rhodes):
        n1 = rhodes_note(m, dur=BEAT * 2.4, vel=0.75)
        add_stereo(bus_keys, n1, t_bar + idx * 0.012, gain=0.105)
        add_stereo(bus_reverb_send, n1, t_bar + idx * 0.012, gain=0.075)
        if not is_breakdown and t_bar + BEAT * 2.5 < GROOVE_END - 0.2:
            n2 = rhodes_note(m, dur=BEAT * 1.3, vel=0.52)
            add_stereo(bus_keys, n2, t_bar + BEAT * 2.5 + idx * 0.010, gain=0.085)
            add_stereo(bus_reverb_send, n2, t_bar + BEAT * 2.5 + idx * 0.010, gain=0.055)

    # Syncopated analog Moog bassline (16th-note positions within the bar)
    if not is_breakdown:
        bass_pattern = [
            (0.0, 0.72, 1.00, 0),
            (1.5, 0.45, 0.78, 0),
            (2.0, 0.65, 0.90, 0),
            (3.25, 0.42, 0.72, 12 if (bar_idx % 2 == 1) else 0),
            (3.75, 0.22, 0.65, 0),
        ]
        for b_pos, b_len, b_vel, oct_shift in bass_pattern:
            tb = t_bar + b_pos * BEAT
            if tb < GROOVE_END - 0.12:
                b_sig = moog_bass_note(bass_root + oct_shift, b_len * BEAT, vel=b_vel)
                add_stereo(bus_bass, b_sig, tb, gain=0.23)

    # Drums: tight 4-on-the-floor kick, muted rim/clap on 2 & 4, swung 16th hats
    for beat_i in range(4):
        tb = t_bar + beat_i * BEAT
        if tb >= GROOVE_END - 0.05:
            break
        if not is_breakdown:
            # Punchy kick on every beat
            k_vel = 0.94 if beat_i in (0, 2) else 0.82
            add_stereo(bus_drums, kick_drum(k_vel), tb, gain=0.35)
            kick_times.append(tb)

            # Warm studio rim/clap on beats 2 & 4
            if beat_i in (1, 3):
                rc = rim_clap(0.85)
                add_stereo(bus_drums, rc, tb, gain=0.24, pan=0.06 if beat_i == 1 else -0.06)
                add_stereo(bus_reverb_send, np.stack([rc, rc], axis=1), tb, gain=0.06)

            # Swung crisp hi-hats (16th grid with 54% swing)
            for s in range(4):
                swing = 0.022 if (s % 2 == 1) else 0.0
                th = tb + s * SIXTEENTH + swing
                if th >= GROOVE_END - 0.05:
                    break
                if s == 2:
                    # Offbeat silky open-ish hat
                    add_stereo(bus_drums, hihat(open_hat=True, vel=0.82), th, gain=0.145, pan=0.22 if beat_i % 2 else -0.22)
                elif s in (1, 3):
                    # Subtle ghost shaker tick
                    add_stereo(bus_drums, hihat(open_hat=False, vel=0.42), th, gain=0.085, pan=-0.18 if s == 1 else 0.18)
        else:
            # Breakdown: only a gentle muted pulse on beats 1 and 3
            if beat_i in (0, 2):
                add_stereo(bus_drums, kick_drum(0.45), tb, gain=0.26)
                kick_times.append(tb)

    # Delicate glassy melodic pluck arpeggio from Scene 3 onward (11.5s - 33.5s)
    if t_bar >= 11.4 and not is_breakdown:
        # 8th-note syncopated motif with dotted-8th stereo echo
        arp_steps = [0, 2, 3, 5, 6, 7]
        for step_idx, eighth in enumerate(arp_steps):
            ta = t_bar + eighth * (BEAT * 0.5)
            if ta >= GROOVE_END - 0.1:
                break
            m = arp_notes[(step_idx + bar_idx) % len(arp_notes)]
            p_sig = pluck_note(m, dur=0.32, vel=0.58 if step_idx % 2 == 0 else 0.42)
            pan = -0.28 if (step_idx % 2 == 0) else 0.28
            add_stereo(bus_pluck, p_sig, ta, gain=0.115, pan=pan)
            # Dotted-8th stereo delay tap
            td = ta + BEAT * 0.75
            if td < GROOVE_END + 0.5:
                add_stereo(bus_pluck, p_sig, td, gain=0.052, pan=-pan * 1.1)
                add_stereo(bus_reverb_send, np.stack([p_sig, p_sig], axis=1), ta, gain=0.06)

    bar_idx += 1
    t_bar += BAR

# --- 3. SCENE 6 OUTRO (33.5s - 39.0s): Percussion drops -> warm Ebmaj9 finale bloom ---
# Transitional Abmaj7 -> Bb6 warm swell (33.5s - 35.9s)
outro_pre = warm_pad_chord([44, 51, 55, 58, 60], dur=2.5, brightness=1150.0, swell=0.35)
add_stereo(bus_pad, outro_pre, 33.45, gain=0.22)
add_stereo(bus_reverb_send, outro_pre, 33.45, gain=0.12)

# Resolve onto lush, wide Ebmaj9 exactly at logo cue (35.9s)
ebmaj9_pad = warm_pad_chord([39, 46, 51, 55, 58, 62, 65], dur=3.1, brightness=1650.0, swell=0.25)
add_stereo(bus_pad, ebmaj9_pad, 35.85, gain=0.26)
add_stereo(bus_reverb_send, ebmaj9_pad, 35.85, gain=0.18)
add_stereo(bus_drums, sub_impact(39, 1.8), 35.88, gain=0.32)

# Gentle cascading Ebmaj9 Rhodes chord on the Strata logo reveal
for idx, m in enumerate([51, 58, 62, 65, 67, 74]):
    rn = rhodes_note(m, dur=2.8, vel=0.72)
    add_stereo(bus_keys, rn, 35.88 + idx * 0.045, gain=0.115)
    add_stereo(bus_reverb_send, rn, 35.88 + idx * 0.045, gain=0.11)

# --- 4. REAL SIDECHAIN DUCKING (pumps pad + keys + bass cleanly around every kick) ---
sc_env = np.ones(N, dtype=np.float64)
sc_len = int(0.19 * SR)
sc_t = np.arange(sc_len, dtype=np.float64) / SR
# Smooth duck to 0.38 on kick hit, recovering naturally over ~160ms
duck_curve = 1.0 - 0.62 * np.exp(-sc_t / 0.055) * np.minimum(sc_t / 0.004, 1.0)
for tk in kick_times:
    i = int(round(tk * SR))
    if 0 <= i < N:
        seg = duck_curve[: N - i]
        sc_env[i: i + len(seg)] = np.minimum(sc_env[i: i + len(seg)], seg)

bus_pad *= sc_env[:, None]
bus_keys *= (0.55 + 0.45 * sc_env)[:, None]
bus_bass *= sc_env[:, None]

# --- 5. SUBTLE TACTILE UI FOLEY FROM events.json (Apple / Linear restraint) ---
# Scale pitches strictly in Eb major / C minor so any tonal hint blends invisibly into the song
key_idx = 0
for c in ev['cues']:
    t0 = float(c['t'])
    kind = c['kind']
    if kind == 'tick':
        add_stereo(bus_fx, tactile_tick(1100.0 + (key_idx % 3) * 140.0), t0, gain=0.055, pan=-0.12)
        key_idx += 1
    elif kind == 'key':
        add_stereo(bus_fx, tactile_tick(1650.0 + (key_idx % 4) * 110.0, dur=0.020), t0, gain=0.036, pan=0.10)
        key_idx += 1
    elif kind == 'click':
        add_stereo(bus_fx, tactile_click(), t0, gain=0.075, pan=0.0)
    elif kind == 'confirm':
        # Quiet warm Rhodes glass double-tap (G4 -> Bb4)
        n1 = pluck_note(67, dur=0.22, vel=0.55)
        n2 = pluck_note(70, dur=0.28, vel=0.60)
        add_stereo(bus_fx, n1, t0, gain=0.055, pan=0.08)
        add_stereo(bus_fx, n2, t0 + 0.055, gain=0.055, pan=0.14)
        add_stereo(bus_reverb_send, np.stack([n2, n2], axis=1), t0 + 0.055, gain=0.04)
    elif kind == 'send':
        add_stereo(bus_fx, tactile_click(), t0, gain=0.065)
        add_stereo(bus_fx, pluck_note(63, dur=0.20, vel=0.45), t0 + 0.01, gain=0.05, pan=0.05)
    elif kind == 'pop':
        add_stereo(bus_fx, tactile_thock(290.0), t0, gain=0.065, pan=-0.06)
    elif kind == 'grab':
        add_stereo(bus_fx, tactile_thock(240.0), t0, gain=0.075)
    elif kind == 'drop':
        add_stereo(bus_fx, tactile_thock(175.0), t0, gain=0.085)
    elif kind == 'success':
        # Warm uplifting Eb-major chord shimmer (Eb4 -> Bb4 -> Eb5)
        for j, m in enumerate([63, 70, 75]):
            sn = rhodes_note(m, dur=0.75, vel=0.62)
            add_stereo(bus_fx, sn, t0 + j * 0.055, gain=0.065)
            add_stereo(bus_reverb_send, sn, t0 + j * 0.055, gain=0.065)
    elif kind == 'reveal':
        add_stereo(bus_fx, silky_whoosh(0.55, rise=False, lo=320.0, hi=2600.0), t0, gain=0.07)
    elif kind == 'swipe':
        add_stereo(bus_fx, silky_whoosh(0.30, rise=True, lo=450.0, hi=3200.0), t0, gain=0.055)
    elif kind == 'whoosh-soft':
        add_stereo(bus_fx, silky_whoosh(0.52, rise=True, lo=260.0, hi=2200.0), t0, gain=0.065)
    elif kind == 'whoosh-in':
        add_stereo(bus_fx, silky_whoosh(0.65, rise=True, lo=220.0, hi=2800.0), t0, gain=0.085)
    elif kind == 'whoosh-out':
        add_stereo(bus_fx, silky_whoosh(0.85, rise=False, lo=200.0, hi=2000.0), t0, gain=0.075)
    elif kind == 'logo':
        # Handled musically by the Ebmaj9 finale bloom at 35.88s
        pass

# --- 6. CARVE LOW-MIDS, CONVOLVE STEREO HALL REVERB & CLEAN MASTER BUS ---
# Keep pads & keys clean above 200 Hz so kick + bass stay punchy and undistorted
bus_pad = fft_filter(bus_pad, lo=195.0, hi=5500.0, order=2.0)
bus_keys = fft_filter(bus_keys, lo=210.0, hi=8500.0, order=1.8)
bus_pluck = fft_filter(bus_pluck, lo=320.0, hi=12000.0, order=1.8)

ir = make_stereo_ir(rt60=2.05, predelay=0.018)
reverb_wet = convolve_stereo(bus_reverb_send, ir)
reverb_wet = fft_filter(reverb_wet, lo=240.0, hi=5800.0, order=2.0)

mix = (
    bus_pad * 0.85
    + bus_keys * 0.92
    + bus_pluck * 1.45
    + bus_bass * 0.95
    + bus_drums * 1.00
    + bus_fx * 1.05
    + reverb_wet * 0.58
)

# Gentle high-pass at 30 Hz to keep sub tight + clean airy top end
mix = fft_filter(mix, lo=30.0, hi=17000.0, order=2.0)

# Clean fade-in (150ms) and smooth graceful fade-out over the last 1.6s
fade_in = np.clip(t_all / 0.15, 0.0, 1.0)
fade_out = np.clip((TOTAL - t_all) / 1.6, 0.0, 1.0) ** 1.35
mix *= (fade_in * fade_out)[:, None]

# Transparent studio loudness normalization (no fuzzy low-end clipping)
rms = float(np.sqrt(np.mean(mix ** 2)))
mix *= 0.115 / (rms + 1e-9)
peak = float(np.abs(mix).max())
if peak > 0.88:
    # Smooth transparent peak limiter only on extreme transients
    mix = 0.88 * np.tanh(mix / 0.88)

out_path = os.path.join(HERE, 'assets', 'audio', 'strata-bed.wav')
os.makedirs(os.path.dirname(out_path), exist_ok=True)
pcm = (np.clip(mix, -1.0, 1.0) * 32767.0).astype('<i2')
with wave.open(out_path, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())

print(f'wrote studio bed: {TOTAL:.1f}s, {len(ev["cues"])} cues, rms={np.sqrt(np.mean(mix**2)):.3f}, peak={np.abs(mix).max():.3f}')
