# Strata Launch Film v3 — High-energy 126 BPM Electro-Funk / Club-House Soundtrack
# Modeled on the infectious energy, bouncy FM house bass, formant vocal chops,
# punchy 4-on-the-floor kick + layered handclaps, stop-time drum fills, and crisp
# double-hit ending of Google's "Introducing Canvas in Gemini". Pure numpy, deterministic.
import json
import os
import wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SR = 48000
ev = json.load(open(os.path.join(HERE, 'events.json'), 'r', encoding='utf-8'))
TOTAL = float(ev['total'])
BPM = float(ev['bpm'])
BEAT = float(ev['beat'])
BAR = float(ev['bar'])
S16 = BEAT / 4.0
N = int(round(TOTAL * SR))
rng = np.random.default_rng(126)
t_all = np.arange(N, dtype=np.float64) / SR


# ---------------------------------------------------------------------------
# Fast FFT Spectral Filters, Resonant Formant Bank & Tight Club Room Reverb
# ---------------------------------------------------------------------------
def _np2(n: int) -> int:
    return 1 << (n - 1).bit_length()


def fft_filter(sig: np.ndarray, lo: float | None = None, hi: float | None = None, order: float = 2.5) -> np.ndarray:
    n = sig.shape[0]
    nfft = _np2(n)
    freqs = np.fft.rfftfreq(nfft, 1.0 / SR)
    H = np.ones_like(freqs)
    if hi is not None:
        H /= np.sqrt(1.0 + (freqs / max(hi, 1.0)) ** (2.0 * order))
    if lo is not None:
        with np.errstate(divide='ignore'):
            r = np.where(freqs > 0, lo / freqs, 1e9)
        H /= np.sqrt(1.0 + np.minimum(r, 1e4) ** (2.0 * order))
        H[0] = 0.0
    if sig.ndim == 1:
        return np.fft.irfft(np.fft.rfft(sig, n=nfft) * H, n=nfft)[:n]
    out = np.empty_like(sig)
    for ch in range(sig.shape[1]):
        out[:, ch] = np.fft.irfft(np.fft.rfft(sig[:, ch], n=nfft) * H, n=nfft)[:n]
    return out


def formant_filter(sig: np.ndarray, formants: list[tuple[float, float, float]]) -> np.ndarray:
    """Parallel resonant bandpass formant bank [(center_hz, bw_hz, gain), ...] for vocal chops."""
    n = sig.shape[0]
    nfft = _np2(n)
    freqs = np.fft.rfftfreq(nfft, 1.0 / SR)
    H = np.zeros_like(freqs)
    for fc, bw, g in formants:
        # Smooth Lorentzian resonance peak
        H += g / (1.0 + ((freqs - fc) / max(bw * 0.5, 10.0)) ** 2)
    spec = np.fft.rfft(sig, n=nfft)
    return np.fft.irfft(spec * H, n=nfft)[:n]


def make_room_ir(rt60: float = 0.85) -> np.ndarray:
    """Tight, modern stereo club/studio room IR (keeps groove punchy and clean)."""
    ir_len = int((rt60 + 0.1) * SR)
    t = np.arange(ir_len) / SR
    ir = np.zeros((ir_len, 2), dtype=np.float64)
    for ch, seed in enumerate([31, 73]):
        r = np.random.default_rng(seed)
        tail = r.standard_normal(ir_len) * np.exp(-6.9 * t / rt60) * np.clip(t / 0.008, 0.0, 1.0)
        tail = fft_filter(tail, lo=300.0, hi=7200.0, order=2.0)
        ir[:, ch] = tail
    ir /= (np.sqrt(np.mean(ir ** 2)) * 34.0 + 1e-9)
    return ir


def convolve_stereo(sig: np.ndarray, ir: np.ndarray) -> np.ndarray:
    n, m = sig.shape[0], ir.shape[0]
    nfft = _np2(n + m - 1)
    out = np.zeros((n, 2), dtype=np.float64)
    for ch in range(2):
        out[:, ch] = np.fft.irfft(np.fft.rfft(sig[:, ch], n=nfft) * np.fft.rfft(ir[:, ch], n=nfft), n=nfft)[:n]
    return out


def add(bus: np.ndarray, sig: np.ndarray, t0: float, gain: float = 1.0, pan: float = 0.0):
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


def m2hz(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


# ---------------------------------------------------------------------------
# Punchy Club-House & Funk Instruments
# ---------------------------------------------------------------------------
def club_kick(vel: float = 1.0) -> np.ndarray:
    """Tight, chesty 126 BPM house kick (punchy 52 Hz body + crisp 2.4 kHz snap)."""
    n = int(0.26 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = 50.0 + 145.0 * np.exp(-t / 0.016)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.minimum(t / 0.002, 1.0) * np.exp(-t / 0.068)
    click = fft_filter(rng.standard_normal(n) * np.exp(-t / 0.003), lo=1200.0, hi=5500.0) * 0.24
    return np.tanh((body + click) * 1.25) * vel


def club_clap(vel: float = 1.0, tight: bool = False) -> np.ndarray:
    """Snappy, loud multi-layered house handclap + tight snare transient."""
    dur = 0.12 if tight else 0.19
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    env = (
        0.75 * np.exp(-t / 0.007)
        + 0.70 * np.where(t >= 0.008, np.exp(-(t - 0.008) / 0.008), 0.0)
        + 0.65 * np.where(t >= 0.016, np.exp(-(t - 0.016) / 0.010), 0.0)
        + 0.55 * np.where(t >= 0.024, np.exp(-(t - 0.024) / (0.022 if tight else 0.036)), 0.0)
    )
    clap = fft_filter(noise * env, lo=950.0, hi=8800.0, order=2.0)
    # Crisp snare body punch at 215 Hz
    snap = np.sin(2 * np.pi * 215.0 * t) * np.exp(-t / 0.012) * 0.32
    return np.tanh((clap * 1.05 + snap) * 1.15) * vel


def open_hat(vel: float = 1.0) -> np.ndarray:
    """Sizzling offbeat house open hi-hat."""
    n = int(0.16 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    metal = sum(np.sin(2 * np.pi * f * t) for f in [5870, 7420, 8960, 10840, 12610]) * 0.10
    sig = (noise + metal) * np.minimum(t / 0.0015, 1.0) * np.exp(-t / 0.048)
    return fft_filter(sig, lo=6500.0, hi=16500.0, order=2.0) * vel


def closed_hat(vel: float = 1.0) -> np.ndarray:
    """Tight 16th-note shaker/hat groove tick."""
    n = int(0.042 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sig = rng.standard_normal(n) * np.minimum(t / 0.001, 1.0) * np.exp(-t / 0.009)
    return fft_filter(sig, lo=7200.0, hi=15500.0, order=2.0) * vel


def funk_fm_bass(midi: float, dur: float, vel: float = 1.0, slide_from: float | None = None) -> np.ndarray:
    """Bouncy, rubbery Disclosure/house FM slap-bass pluck! Cuts cleanly on all speakers."""
    n = int(round((dur + 0.04) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f1 = m2hz(midi)
    if slide_from is not None:
        f0 = m2hz(slide_from)
        f = f1 + (f0 - f1) * np.exp(-t / 0.025)
    else:
        f = np.full(n, f1)
    ph = 2 * np.pi * np.cumsum(f) / SR
    # Classic house FM rubbery pluck (mod ratio 2.0 + 3.0 fast decay)
    mod_idx = 3.4 * np.exp(-t / 0.048) + 0.45
    fm = mod_idx * np.sin(2.0 * ph) + 0.85 * np.exp(-t / 0.028) * np.sin(3.0 * ph)
    carrier = np.sin(ph + fm) + 0.45 * np.sin(ph)  # extra clean sub-fundamental weight
    rel = np.clip((dur + 0.03 - t) / 0.035, 0.0, 1.0)
    env = np.minimum(t / 0.004, 1.0) * (0.38 + 0.62 * np.exp(-t / 0.11)) * rel
    sig = np.tanh(carrier * 1.35) * env * vel
    return fft_filter(sig, lo=36.0, hi=1450.0, order=2.2)


def house_stab(midis: list[float], dur: float = 0.22, vel: float = 1.0) -> np.ndarray:
    """Punchy staccato Juno/house brassy chord stab with stereo width."""
    n = int(round((dur + 0.12) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    env = np.minimum(t / 0.005, 1.0) * np.exp(-t / (dur * 0.65))
    out = np.zeros((n, 2), dtype=np.float64)
    for m in midis:
        f = m2hz(m)
        for ch, det in enumerate([-0.0035, 0.0035]):
            fc = f * (1.0 + det)
            ph = 2 * np.pi * fc * t
            v = sum((1.0 / (h ** 1.1)) * np.sin(h * ph) for h in range(1, 10) if fc * h < 9000)
            out[:, ch] += v / len(midis)
    out = fft_filter(out, lo=280.0, hi=4200.0, order=2.0) * env[:, None] * vel
    return out


VOWELS = {
    'ah': [(730, 120, 1.0), (1090, 140, 0.85), (2440, 220, 0.45)],
    'eh': [(530, 110, 1.0), (1840, 160, 0.80), (2480, 220, 0.45)],
    'oh': [(570, 110, 1.0), (840, 130, 0.85), (2410, 200, 0.35)],
    'ee': [(310, 100, 0.9), (2250, 170, 0.95), (3010, 240, 0.50)],
}


def vocal_chop(midi: float, vowel: str = 'ah', dur: float = 0.13, vel: float = 1.0, pitch_up: float = 0.0) -> np.ndarray:
    """Rhythmic chopped formant vocal stab (gives the exact bouncy Google ad hook!)."""
    n = int(round((dur + 0.03) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = m2hz(midi)
    f = f0 * (2.0 ** ((pitch_up * (t / max(dur, 0.01))) / 12.0))
    # Subtle vibrato + sawtooth glottal excitation
    ph = 2 * np.pi * np.cumsum(f) / SR
    glottal = sum((1.0 / h) * np.sin(h * ph) for h in range(1, 16) if f0 * h < 7000)
    # Add breathy consonant air
    breath = rng.standard_normal(n) * 0.08 * np.exp(-t / 0.025)
    raw = glottal + breath
    voiced = formant_filter(raw, VOWELS[vowel])
    voiced /= (np.abs(voiced).max() + 1e-9)
    rel = np.clip((dur + 0.02 - t) / 0.022, 0.0, 1.0)
    env = np.minimum(t / 0.008, 1.0) * np.exp(-t / (dur * 0.95)) * rel
    return voiced * env * vel


def riser_sweep(dur: float = 0.95) -> np.ndarray:
    """Crisp club air riser sweeping into a drop."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    u = t / dur
    env = (u ** 2.4) * np.clip((1.0 - u) / 0.06, 0.0, 1.0)
    sig = np.zeros((n, 2), dtype=np.float64)
    for ch in range(2):
        # Pitch-swept resonant noise + subtle synth whistle
        noise = fft_filter(rng.standard_normal(n), lo=600.0, hi=9500.0, order=1.8)
        sig[:, ch] = noise * env
    sig /= (np.abs(sig).max() + 1e-9)
    return sig


def ui_pop(freq: float = 620.0) -> np.ndarray:
    """Crisp Apple/Google tactile UI pop (cuts cleanly over a loud club beat)."""
    n = int(0.055 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = freq * (1.0 + 0.85 * np.exp(-t / 0.008))
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.minimum(t / 0.0015, 1.0) * np.exp(-t / 0.014)


def ui_whoosh(dur: float = 0.36) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    u = t / dur
    env = (np.sin(np.pi * u) ** 1.6)
    sig = np.zeros((n, 2), dtype=np.float64)
    for ch in range(2):
        sig[:, ch] = fft_filter(rng.standard_normal(n), lo=380.0, hi=4200.0) * env
    sig /= (np.abs(sig).max() + 1e-9)
    return sig


# ---------------------------------------------------------------------------
# Compose the 50.0s 126 BPM Electro-Funk Track (26 Bars, exact beat-locked!)
# ---------------------------------------------------------------------------
bus_kick = np.zeros((N, 2), dtype=np.float64)
bus_perc = np.zeros((N, 2), dtype=np.float64)
bus_bass = np.zeros((N, 2), dtype=np.float64)
bus_stabs = np.zeros((N, 2), dtype=np.float64)
bus_vox = np.zeros((N, 2), dtype=np.float64)
bus_fx = np.zeros((N, 2), dtype=np.float64)
bus_room = np.zeros((N, 2), dtype=np.float64)

kick_times: list[float] = []

# Infectious 2-bar Funk-House Bass Riff in F minor! (16th-step within 2 bars = 0..31)
# (step_16, midi, dur_16s, vel, slide_from)
BASS_RIFF_A = [
    (0,  29, 2.2, 1.00, None),   # F1 BOOM
    (3,  29, 1.4, 0.85, None),   # F1 bounce
    (6,  32, 1.8, 0.92, 29),     # Ab1 slide
    (8,  34, 1.4, 0.88, None),   # Bb1
    (10, 36, 1.6, 0.96, None),   # C2 pop!
    (12, 34, 1.4, 0.82, None),   # Bb1
    (14, 32, 1.5, 0.90, None),   # Ab1
    # Bar 2 of riff
    (16, 29, 2.2, 1.00, None),   # F1 BOOM
    (19, 41, 1.2, 0.94, 36),     # F2 octave slap!
    (22, 39, 1.6, 0.90, None),   # Eb2
    (24, 36, 1.6, 0.92, None),   # C2
    (27, 34, 1.4, 0.85, None),   # Bb1
    (29, 32, 1.3, 0.86, None),   # Ab1
    (30, 34, 1.5, 0.92, None),   # Bb1 turnaround
]

# Chord stabs in F minor (Fm9 -> Abmaj7 -> Bbm7 -> C7#9)
CHORDS = [
    [53, 56, 60, 63, 67],  # Fm9
    [56, 60, 63, 67, 70],  # Abmaj7
    [58, 61, 65, 68, 72],  # Bbm9
    [55, 58, 60, 63, 67],  # Cm7/G
]

# Rhythmic vocal-chop hook (16th positions within 1 bar)
VOX_HOOK = [
    (0,  65, 'ah', 0.14, 0.90, 0.0),
    (3,  68, 'eh', 0.11, 0.82, 1.0),
    (6,  65, 'oh', 0.12, 0.85, 0.0),
    (10, 70, 'ee', 0.13, 0.92, 0.5),
    (12, 68, 'ah', 0.11, 0.80, -1.0),
    (14, 65, 'eh', 0.12, 0.88, 0.0),
]

# Build bar-by-bar from Bar 0 (0.00s) to Bar 25 (47.62s .. 49.52s)
for b in range(26):
    t_bar = b * BAR

    # ---- BAR 0 (0.00 - 1.90s): Logo Snap Intro -> Bass drops at beat 2! ----
    if b == 0:
        # Snappy intro clap pattern on beats 0, 1, 1.5
        add(bus_perc, club_clap(0.92, tight=True), t_bar + 0.0, gain=0.45)
        add(bus_perc, club_clap(0.96, tight=True), t_bar + BEAT, gain=0.48)
        add(bus_perc, club_clap(0.75, tight=True), t_bar + BEAT * 1.5, gain=0.36)
        add(bus_vox, vocal_chop(68, 'ah', 0.15, 0.85, 1.5), t_bar + BEAT, gain=0.28, pan=0.15)
        # Bass & kick enter on beat 2 (0.95s) into the 3D hero swoop!
        for bt in [2, 3]:
            tk = t_bar + bt * BEAT
            add(bus_kick, club_kick(0.95), tk, gain=0.58)
            kick_times.append(tk)
        add(bus_perc, club_clap(0.92), t_bar + 3 * BEAT, gain=0.46)
        for st, m, dl, vl, sl in BASS_RIFF_A:
            if 8 <= st < 16:
                add(bus_bass, funk_fm_bass(m, dl * S16, vl, sl), t_bar + st * S16, gain=0.44)
        continue

    # ---- BAR 3 (5.71 - 7.62s): Build + STOP-TIME FILL before the BIG DROP at Bar 4 (7.62s)! ----
    if b == 3:
        # First 2 beats keep pumping, then CUT TO SILENCE on beat 2 (6.67s) for stop-time fill!
        for bt in [0, 1]:
            tk = t_bar + bt * BEAT
            add(bus_kick, club_kick(0.95), tk, gain=0.58)
            kick_times.append(tk)
        add(bus_perc, club_clap(0.92), t_bar + BEAT, gain=0.46)
        for st, m, dl, vl, sl in BASS_RIFF_A:
            if 16 <= st < 24:
                add(bus_bass, funk_fm_bass(m, dl * S16, vl, sl), t_bar + (st - 16) * S16, gain=0.44)
        # Stop-time: rising vocal chops + crisp double-clap slam right before Bar 4!
        add(bus_fx, riser_sweep(0.88), t_bar + BEAT * 2.05, gain=0.34)
        add(bus_vox, vocal_chop(65, 'eh', 0.12, 0.90, 0.0), t_bar + BEAT * 2.0, gain=0.32)
        add(bus_vox, vocal_chop(68, 'ah', 0.12, 0.95, 1.0), t_bar + BEAT * 2.5, gain=0.34)
        add(bus_vox, vocal_chop(72, 'ee', 0.16, 1.00, 2.0), t_bar + BEAT * 3.0, gain=0.38)
        add(bus_perc, club_clap(1.00, tight=True), t_bar + BEAT * 3.25, gain=0.52)
        add(bus_perc, club_clap(1.00, tight=True), t_bar + BEAT * 3.62, gain=0.56)
        continue

    # ---- BAR 25 (47.62 - 49.52s): FINALE CTA + SIGNATURE GOOGLE DOUBLE-HIT ENDING! ----
    if b == 25:
        # Clean breath during "Try Strata today." -> crisp vocal hook + punchy double-hit button!
        add(bus_vox, vocal_chop(68, 'ah', 0.16, 0.88, 1.0), t_bar + BEAT * 0.5, gain=0.30, pan=-0.12)
        add(bus_vox, vocal_chop(72, 'ee', 0.16, 0.92, 0.0), t_bar + BEAT * 1.25, gain=0.32, pan=0.12)
        # Signature punchy double-hit ending ("bap-BAP!" at beat 2.5 & beat 3.0)
        for hit_bt, g_mul in [(2.5, 0.86), (3.0, 1.05)]:
            th = t_bar + BEAT * hit_bt
            add(bus_kick, club_kick(1.0), th, gain=0.60 * g_mul)
            add(bus_perc, club_clap(1.0, tight=True), th, gain=0.54 * g_mul)
            add(bus_bass, funk_fm_bass(29, 0.28, 1.0), th, gain=0.46 * g_mul)
            st_sig = house_stab(CHORDS[0], dur=0.22 if hit_bt < 3 else 0.42, vel=1.0)
            add(bus_stabs, st_sig, th, gain=0.28 * g_mul)
            add(bus_room, st_sig, th, gain=0.16 * g_mul)
            kick_times.append(th)
        continue

    # ---- ALL MAIN GROOVE BARS (Bars 1-2, 4-24) ----
    # Dynamic arrangement sections for real commercial energy arc:
    is_intro_groove = (b in (1, 2))             # Sleek bass + claps + rhythmic vocal chops
    is_breakdown = (b in (10, 13))              # Brief classy half-bar/bar tension breaths
    is_pre_drop = (b in (12, 15))               # Build into "into code}" & "Switch models -> Codex"
    is_montage = (17 <= b <= 21)                # PEAK ENERGY 5-bar beat-cut montage!
    is_outro_drive = (22 <= b <= 24)            # High-energy vocal-chop + clap drive to light-line

    # 1. Four-on-the-floor Club Kick
    for bt in range(4):
        tk = t_bar + bt * BEAT
        # Stop-time gap on last beat of pre-drop bars for maximum impact!
        if is_pre_drop and bt == 3:
            continue
        if is_breakdown and bt in (1, 3):
            continue
        k_vel = 1.0 if bt in (0, 2) else 0.92
        add(bus_kick, club_kick(k_vel), tk, gain=0.58 if not is_breakdown else 0.44)
        kick_times.append(tk)

    # 2. Loud Crisp Handclaps on beats 2 & 4 + extra funk ghost claps
    for bt in [1, 3]:
        if is_pre_drop and bt == 3:
            # Snappy double-clap fill into the next bar drop!
            add(bus_perc, club_clap(0.95, tight=True), t_bar + BEAT * 3.0, gain=0.50)
            add(bus_perc, club_clap(1.00, tight=True), t_bar + BEAT * 3.5, gain=0.54)
        else:
            cl = club_clap(0.95)
            add(bus_perc, cl, t_bar + bt * BEAT, gain=0.46)
            add(bus_room, np.stack([cl, cl], axis=1), t_bar + bt * BEAT, gain=0.12)

    # 3. Crisp Open Offbeat Hi-Hats & 16th Shakers (enter on the Bar 4 drop!)
    if b >= 4 and not is_breakdown:
        for bt in range(4):
            if is_pre_drop and bt == 3:
                continue
            # Sizzling open hat on the '&' offbeat
            add(bus_perc, open_hat(0.92 if is_montage else 0.78), t_bar + (bt + 0.5) * BEAT, gain=0.22, pan=0.18 if bt % 2 else -0.18)
            # Swung 16th closed hat shaker
            for s in [1, 3]:
                swing = 0.014 if s == 1 else 0.010
                add(bus_perc, closed_hat(0.55 if is_montage else 0.42), t_bar + bt * BEAT + s * S16 + swing, gain=0.14, pan=-0.22 if s == 1 else 0.22)

    # 4. Rubbery Bouncy FM Funk-House Bassline!
    half = (b % 2) * 16
    for st, m, dl, vl, sl in BASS_RIFF_A:
        if half <= st < half + 16:
            loc = st - half
            if is_pre_drop and loc >= 12:
                continue
            if is_breakdown and loc >= 8:
                continue
            add(bus_bass, funk_fm_bass(m, dl * S16, vl, sl), t_bar + loc * S16, gain=0.45 if is_montage else 0.42)

    # 5. Punchy Staccato House Synth Chord Stabs (from Bar 4 drop onward!)
    if b >= 4:
        chord = CHORDS[b % 4]
        stab_pos = [0, 3, 6, 11, 14] if is_montage else [0, 6, 12]
        for sp in stab_pos:
            if is_pre_drop and sp >= 12:
                continue
            st_sig = house_stab(chord, dur=0.17 if is_montage else 0.22, vel=0.88 if sp == 0 else 0.68)
            add(bus_stabs, st_sig, t_bar + sp * S16, gain=0.25 if is_montage else 0.20)
            add(bus_room, st_sig, t_bar + sp * S16, gain=0.13)

    # 6. Rhythmic Chopped Formant Vocal Hook (featured in intro, montage, and outro drive!)
    if is_intro_groove or is_montage or is_outro_drive or (b in (4, 8, 16)):
        for sp, m, vw, dl, vl, pu in VOX_HOOK:
            if is_pre_drop and sp >= 12:
                continue
            vc = vocal_chop(m, vw, dl, vl, pu)
            pan = -0.22 if (sp % 4 == 0) else 0.22
            g = 0.28 if (is_montage or is_outro_drive) else 0.22
            add(bus_vox, vc, t_bar + sp * S16, gain=g, pan=pan)
            add(bus_room, np.stack([vc, vc], axis=1), t_bar + sp * S16, gain=g * 0.45)

    # Riser sweeps into big cuts (Bar 13 -> 14 "into code}", Bar 16 -> 17 montage!)
    if b in (12, 16, 24):
        add(bus_fx, riser_sweep(0.85), t_bar + BAR - 0.88, gain=0.28)


# ---------------------------------------------------------------------------
# Punchy UI Sync Impacts from events.json (crisp, sleek, beat-locked)
# ---------------------------------------------------------------------------
for c in ev['cues']:
    t0 = float(c['t'])
    k = c['kind']
    if k == 'click-glow':
        add(bus_fx, ui_pop(740.0), t0, gain=0.22)
        add(bus_fx, ui_whoosh(0.28), t0 + 0.02, gain=0.16)
    elif k == 'pop':
        add(bus_fx, ui_pop(540.0), t0, gain=0.16)
    elif k == 'snap':
        add(bus_fx, ui_pop(920.0), t0, gain=0.13)
    elif k == 'whoosh-3d':
        add(bus_fx, ui_whoosh(0.38), t0, gain=0.18)
    elif k == 'line-wipe':
        add(bus_fx, ui_whoosh(0.42), t0, gain=0.22)


# ---------------------------------------------------------------------------
# Tight Club Sidechain Compression + Stereo Room + Punchy Commercial Master
# ---------------------------------------------------------------------------
sc = np.ones(N, dtype=np.float64)
sc_n = int(0.15 * SR)
sc_t = np.arange(sc_n, dtype=np.float64) / SR
duck = 1.0 - 0.65 * np.exp(-sc_t / 0.042) * np.minimum(sc_t / 0.003, 1.0)
for tk in kick_times:
    i = int(round(tk * SR))
    if 0 <= i < N:
        seg = duck[: N - i]
        sc[i: i + len(seg)] = np.minimum(sc[i: i + len(seg)], seg)

bus_bass *= (0.35 + 0.65 * sc)[:, None]
bus_stabs *= sc[:, None]
bus_vox *= (0.65 + 0.35 * sc)[:, None]

# Carve lows & tame harsh upper fizz on stabs/vox so kick + FM bass stay huge and warm
bus_stabs = fft_filter(bus_stabs, lo=240.0, hi=8500.0, order=2.0)
bus_vox = fft_filter(bus_vox, lo=340.0, hi=3600.0, order=2.2)

ir = make_room_ir(rt60=0.82)
room_wet = convolve_stereo(bus_room, ir)
room_wet = fft_filter(room_wet, lo=320.0, hi=6800.0, order=2.0)

mix = (
    bus_kick * 1.05
    + bus_perc * 1.00
    + bus_bass * 1.05
    + bus_stabs * 0.92
    + bus_vox * 0.58
    + bus_fx * 0.85
    + room_wet * 0.48
)

mix = fft_filter(mix, lo=32.0, hi=17500.0, order=2.0)

# Clean end tail silence right after final hit
fade_out = np.clip((TOTAL - t_all) / 0.35, 0.0, 1.0)
mix *= fade_out[:, None]

# Punchy modern commercial master loudness (~ -11 LUFS feel, crisp zero-mud limiting)
rms = float(np.sqrt(np.mean(mix ** 2)))
mix *= 0.145 / (rms + 1e-9)
peak = float(np.abs(mix).max())
if peak > 0.91:
    mix = 0.91 * np.tanh(mix / 0.91)

out_path = os.path.join(HERE, 'assets', 'audio', 'strata-bed.wav')
os.makedirs(os.path.dirname(out_path), exist_ok=True)
pcm = (np.clip(mix, -1.0, 1.0) * 32767.0).astype('<i2')
with wave.open(out_path, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())

print(f'wrote v3 electro-funk bed: {TOTAL:.2f}s @ {BPM:.0f} BPM, rms={np.sqrt(np.mean(mix**2)):.3f}, peak={np.abs(mix).max():.3f}')
