"""离线混音自动化。所有检测器左右联动，增益在帧中心之间连续插值。"""
import math

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import maximum_filter1d
from scipy.signal import butter, sosfiltfilt


def _band(x, sr, hz):
    # 双向滤波让并行频段和原声保持对齐，只把需要改动的部分加回去。
    sos = butter(2, hz, fs=sr, btype="bandpass", output="sos")
    return sosfiltfilt(sos, x, axis=-1, padlen=min(48, x.shape[1] - 1)).astype(np.float32)


def _frames(x, hop):
    n = x.shape[1]
    if n % hop:
        x = np.pad(x, ((0, 0), (0, hop - n % hop)), mode="edge")
    return x.reshape(x.shape[0], -1, hop)


def _follow(values, frame_ms, attack_ms, release_ms):
    attack = math.exp(-frame_ms / attack_ms) if attack_ms else 0.0
    release = math.exp(-frame_ms / release_ms)
    out = np.empty(len(values), dtype=np.float64)
    v = 0.0
    for i, level in enumerate(values):
        v = level + (v - level) * (attack if level > v else release)
        out[i] = v
    return out


def _rms(x, hop):
    return np.sqrt(np.mean(np.square(_frames(x, hop)), axis=(0, 2), dtype=np.float64))


def _smoothstep(x, low, high):
    t = np.clip((x - low) / (high - low), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _db(x):
    return 20.0 * np.log10(np.maximum(x, 1e-10))


def _gain(db, hop, n):
    # 分块插值共用一条时间轴，避免在整首歌上构造多个 float64 的长数组。
    gains = 10.0 ** (db / 20.0)
    centers = (np.arange(len(db)) + 0.5) * hop - 0.5
    out = np.empty(n, dtype=np.float32)
    for i in range(0, n, 262144):
        end = min(n, i + 262144)
        out[i:end] = np.interp(np.arange(i, end), centers, gains)
    return out


def dynamic_eq(x, sr, bands):
    """由各频段自身的电平决定增益。所有侧链都读同一份原声，不互相触发。"""
    hop = max(1, round(sr * 0.003))
    ms = 1000 * hop / sr
    out = x.copy()
    for name, cfg in bands.items():
        band = _band(x, sr, cfg["hz"])
        rms = _rms(band, hop)
        env = _follow(rms, ms, cfg["attack_ms"], cfg["release_ms"])
        amount = _smoothstep(_db(env), *cfg["range_db"])
        quiet, loud = cfg["gain_db"]
        change = quiet + (loud - quiet) * amount
        if cfg.get("onset_db"):
            # 快慢包络差找出琴槌起音。强奏与近静音时不再额外抬升。
            body = _follow(rms, ms, 48, 120)
            onset = _smoothstep(_db(env) - _db(body), 1.0, 9.0)
            change += cfg["onset_db"] * onset * (1 - amount) * _smoothstep(_db(env), -76, -60)
        out += band * (_gain(change, hop, x.shape[1]) - 1)
        print(f"  [Piano EQ] {name:12s} gain p05/50/95 dB {np.percentile(change, [5, 50, 95]).round(2)}", flush=True)
    return out


def duck_reverb(wet, piano, sr, cfg):
    """只从琴槌和弦音取侧链，鼓点和环境声不会让混响忽大忽小。"""
    hop = max(1, round(sr * 0.003))
    key = _rms(_band(piano, sr, cfg["key_hz"]), hop)
    env = _follow(key, 1000 * hop / sr, cfg["attack_ms"], cfg["release_ms"])
    reduction = cfg["depth_db"] * _smoothstep(_db(env), *cfg["range_db"])
    print(f"  [Room duck]    median={np.median(reduction):.2f} dB | max={reduction.max():.2f} dB", flush=True)
    return wet * _gain(-reduction, hop, wet.shape[1])


def drum_peak_control(x, sr, cfg):
    """轻收鼓组齐击的峰值，减少母带限幅器对同时发声的钢琴和残响的影响。"""
    hop = max(1, round(sr * 0.001))
    ms = 1000 * hop / sr
    peaks = np.max(np.abs(_frames(x, hop)), axis=(0, 2))
    ahead = max(1, round(cfg["lookahead_ms"] / ms))
    held = maximum_filter1d(peaks, size=2 * ahead + 1, mode="nearest")
    excess = _db(held) - cfg["threshold_db"]
    # 4 dB 软拐点，随后在衰减量上做释放，避免在两次重击间突然回弹。
    over = np.where(excess > 2, excess, np.maximum(0, excess + 2) ** 2 / 8)
    reduction = np.minimum(cfg["max_cut_db"], over * (1.0 - 1.0 / cfg["ratio"]))
    reduction = _follow(reduction, ms, 0.8, cfg["release_ms"])
    print(f"  [Drum peaks]   max={reduction.max():.2f} dB | above 1 dB={np.mean(reduction > 1):.1%}", flush=True)
    return x * _gain(-reduction, hop, x.shape[1])


def ride_fader(music, sr, points):
    """按秒写入音乐推子，保形插值不越过关键点。环境音在此之后独立混入。"""
    time_s, db = np.asarray(points, dtype=float).T
    start = max(0, int(time_s[0] * sr))
    end = min(music.shape[1], int(time_s[-1] * sr))
    if end <= start:
        return
    curve = PchipInterpolator(time_s, db)
    gain_db = curve(np.arange(start, end) / sr)
    music[:, start:end] *= np.power(10.0, gain_db / 20.0).astype(np.float32)
