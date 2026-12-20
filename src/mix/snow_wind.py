"""
暖冬篝火木屋真实感环境音引擎（Public Domain 实录壁炉火焰 + 非周期有机雪夜风声）

木屋声场的三个组成部分
  1. 真实壁炉火焰层（优先加载 Wikimedia Commons / PDSounds #303 Public Domain 实录 `fireplace_crackle_pd.ogg`，零版权风险）：
       - 随机多段等功率交叉淡化拼接（彻底避免机械循环感）；
       - 真实壁炉木质声学塑形（保留 60~260 Hz 炉膛暖涌，轻挖中频避让钢琴，柔化刺耳尖刺爆音，高切至 ~6.4 kHz 还原老橡木壁炉温润噼啪声）；
       - 微延迟去相关立体声扩展并定位偏左（pan -0.24，与 3D 场景左侧石砌壁炉声像一致）。
  2. 非周期有机窗外雪夜风声层（零正弦 LFO！）：
       - 采用多时间尺度 Ornstein-Uhlenbeck 随机过程模拟真实冬夜阵风起伏；
       - 阵风强度与频谱明暗实时耦合（风起时高空气感自然微开、风息时回落为低沉窗外夜色，彻底消除持续白噪感）；
       - 左右声道带自然滞后穿窗扫过（pan +0.24，呼应全景雪窗位置）。
  3. 音乐感知智能闪避（Musical Sidechain Ducking）+ 空间混响发送：
       - 中段乐队演奏较强时最多退让 3.2 dB，在推门前奏、Stop-Time 呼吸与星光尾奏自然浮现；
       - 交由 mixer.py 汇入木屋早反射与房间混响总线，与钢琴、爵士鼓真正融进同一间温暖木屋！
"""

import math
from pathlib import Path
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfiltfilt, resample_poly
from scipy.ndimage import uniform_filter1d


def _db_to_lin(db: float) -> float:
    return 0.0 if db <= -80.0 else 10.0 ** (db / 20.0)


def _pinkish_noise(n: int, rng: np.random.Generator, exponent: float = 0.80) -> np.ndarray:
    white = rng.standard_normal(n)
    spec = np.fft.rfft(white)
    freqs = np.fft.rfftfreq(n, d=1.0)
    scale = 1.0 / np.maximum(freqs, 1e-6) ** exponent
    scale[0] = 0.0
    pink = np.fft.irfft(spec * scale, n=n)
    pink /= max(float(np.std(pink)), 1e-12)
    return pink


def _ou_process(n_ctrl: int, dt: float, tau: float, rng: np.random.Generator) -> np.ndarray:
    """Ornstein-Uhlenbeck 非周期有机随机游走（零循环感、平滑连续）"""
    x = np.empty(n_ctrl, dtype=np.float64)
    val = 0.0
    decay = math.exp(-dt / max(tau, 1e-3))
    sigma = math.sqrt(max(1e-9, 1.0 - decay * decay))
    noise = rng.standard_normal(n_ctrl)
    for i in range(n_ctrl):
        val = val * decay + sigma * noise[i]
        x[i] = val
    # 轻微平滑保证一阶连续
    win = max(3, int(round(0.35 / dt)))
    return uniform_filter1d(x, size=win, mode="nearest")


def _read_audio_any(path: Path) -> tuple[np.ndarray, int]:
    """读取 WAV/OGG/FLAC（自动兼容 Wikimedia Ogg Skeleton+Vorbis 封装）"""
    try:
        data, sr = sf.read(str(path), dtype="float64", always_2d=True)
        return data, int(sr)
    except Exception:
        from pedalboard.io import AudioFile
        with AudioFile(str(path)) as f:
            sr = int(f.samplerate)
            ch_first = f.read(f.frames).astype(np.float64)
            return ch_first.T, sr


def _build_seamless_random_loop(
    mono_src: np.ndarray,
    num_frames: int,
    sr: int,
    rng: np.random.Generator,
    seg_min_sec: float = 6.5,
    seg_max_sec: float = 11.5,
    xfade_sec: float = 1.4,
) -> np.ndarray:
    """用随机片段 + 等功率余弦交叉淡化拼接出无循环感的自然长音频"""
    src_len = len(mono_src)
    # 裁掉首尾 0.35s 避免原始录音起止淡入/点击
    trim = min(int(sr * 0.35), src_len // 10)
    core = mono_src[trim : src_len - trim] if src_len > 4 * trim else mono_src
    core_len = len(core)
    xfade = min(int(sr * xfade_sec), core_len // 4)
    seg_min = min(int(sr * seg_min_sec), core_len - xfade - 1)
    seg_max = min(int(sr * seg_max_sec), core_len - 1)
    seg_min = max(xfade * 2, seg_min)
    seg_max = max(seg_min + 1, seg_max)

    out = np.zeros(num_frames + seg_max, dtype=np.float64)
    pos = 0
    prev_start = -1
    fade_in = np.sin(np.linspace(0.0, math.pi * 0.5, xfade, dtype=np.float64))
    fade_out = np.cos(np.linspace(0.0, math.pi * 0.5, xfade, dtype=np.float64))

    while pos < num_frames:
        seg_len = int(rng.integers(seg_min, seg_max + 1))
        max_start = max(1, core_len - seg_len)
        # 避开与上一段完全相同的起点，避免听出重复节奏
        start = int(rng.integers(0, max_start))
        if prev_start >= 0 and abs(start - prev_start) < int(sr * 2.0) and max_start > int(sr * 3.0):
            start = (start + max_start // 2) % max_start
        prev_start = start

        chunk = core[start : start + seg_len].copy()
        if pos == 0:
            out[:seg_len] = chunk
            pos = seg_len - xfade
        else:
            out[pos : pos + xfade] = out[pos : pos + xfade] * fade_out + chunk[:xfade] * fade_in
            out[pos + xfade : pos + seg_len] = chunk[xfade:]
            pos += seg_len - xfade

    return out[:num_frames]


def _procedural_fireplace_fallback(num_frames: int, sr: int, rng: np.random.Generator) -> np.ndarray:
    """离线无实录文件时的物理建模壁炉噼啪兜底"""
    t_len = num_frames / float(sr)
    # 1. 温暖炉膛低频火舌气流
    roar = _pinkish_noise(num_frames, rng, exponent=1.05)
    sos_roar = butter(3, [55.0, 260.0], btype="bandpass", fs=sr, output="sos")
    roar = sosfiltfilt(sos_roar, roar)
    ctrl_sr = 25.0
    n_c = int(math.ceil(t_len * ctrl_sr)) + 4
    mod = np.interp(
        np.linspace(0, n_c - 1, num_frames),
        np.arange(n_c),
        np.clip(0.85 + 0.28 * _ou_process(n_c, 1.0 / ctrl_sr, 2.2, rng), 0.35, 1.5),
    )
    sig = roar * mod * 0.55

    # 2. 泊松分布阻尼木纤维爆裂噼啪声（极短衰减，温暖不尖刺）
    n_pops = int(t_len * 14)
    pop_times = rng.integers(0, max(1, num_frames - 400), size=n_pops)
    for pt in pop_times:
        dur = int(rng.integers(45, 220))
        env = np.exp(-np.linspace(0.0, 6.5, dur))
        fc = rng.uniform(1400.0, 4800.0)
        tt = np.arange(dur) / float(sr)
        burst = (rng.standard_normal(dur) * 0.65 + np.sin(2.0 * math.pi * fc * tt) * 0.35) * env
        amp = float(rng.exponential(0.18))
        sig[pt : pt + dur] += burst * min(amp, 0.85)

    sos_lp = butter(3, 6200.0, btype="lowpass", fs=sr, output="sos")
    return sosfiltfilt(sos_lp, sig)


def _generate_fireplace_layer(
    num_frames: int,
    sr: int,
    sample_path: Path | None,
    pan: float,
    rng: np.random.Generator,
) -> tuple[np.ndarray, str]:
    """生成温暖真实的壁炉木火层（立体声，默认偏左对应壁炉位置）"""
    source_label = "procedural_fallback"
    mono = None

    if sample_path is not None and sample_path.exists():
        try:
            raw, src_sr = _read_audio_any(sample_path)
            raw_mono = np.mean(raw, axis=1)
            if src_sr != sr:
                g = math.gcd(sr, src_sr)
                raw_mono = resample_poly(raw_mono, sr // g, src_sr // g)
            mono = _build_seamless_random_loop(raw_mono, num_frames, sr, rng)
            source_label = f"real_pd:{sample_path.name}"
        except Exception as exc:
            print(f"  [Ambience WARN] 壁炉实录加载失败({exc})，回退物理建模壁炉层。", flush=True)

    if mono is None:
        mono = _procedural_fireplace_fallback(num_frames, sr, rng)

    # 声学塑形：保留温暖炉膛低频，清掉中频浑浊，柔化超高频草屑尖刺，让它像老橡木在石壁炉里轻燃！
    sos_hp = butter(2, 58.0, btype="highpass", fs=sr, output="sos")
    sos_lp = butter(4, 5100.0, btype="lowpass", fs=sr, output="sos")
    sos_low = butter(2, [68.0, 285.0], btype="bandpass", fs=sr, output="sos")
    sos_crackle = butter(2, [1300.0, 4800.0], btype="bandpass", fs=sr, output="sos")

    base = sosfiltfilt(sos_lp, sosfiltfilt(sos_hp, mono))
    warm_hearth = sosfiltfilt(sos_low, base)
    crackle_band = sosfiltfilt(sos_crackle, base)

    # 软限幅极少数刺耳高能爆点，保留温润木质颗粒感
    c_rms = float(np.sqrt(np.mean(crackle_band ** 2))) + 1e-9
    crackle_soft = (c_rms * 3.8) * np.tanh(crackle_band / (c_rms * 3.8))

    # 重组：温暖火炉体 + 柔和清晰木柴噼啪（避让 350~1600 Hz 钢琴核心区！）
    shaped = 0.66 * warm_hearth + 0.36 * crackle_soft + 0.23 * base

    # 利用极短哈斯微延迟 + 独立高通侧支，把单声道壁炉自然延展为有壁炉腔体感的微立体声
    delay_samps = int(sr * 0.0068)
    side_src = np.roll(crackle_soft, delay_samps) * 0.20 - np.roll(warm_hearth, delay_samps // 2) * 0.06
    left = shaped + side_src
    right = shaped - side_src

    # 等功率摆位到壁炉方向（略偏左）
    ang = (pan + 1.0) * math.pi / 4.0
    stereo = np.vstack([
        left * math.cos(ang) * math.sqrt(2.0),
        right * math.sin(ang) * math.sqrt(2.0),
    ])
    rms = float(np.sqrt(np.mean(stereo ** 2))) + 1e-12
    stereo /= rms
    return stereo, source_label


def _generate_organic_winter_wind(
    num_frames: int,
    sr: int,
    pan: float,
    rng: np.random.Generator,
) -> np.ndarray:
    """
    非周期有机雪夜窗外风声：
      - 零正弦周期 LFO，使用多尺度 Ornstein-Uhlenbeck 随机过程模拟真实阵风；
      - 阵风与频谱亮度联动：平静时只有隔窗温润低频夜风，阵风掠过时才轻柔带起细雪拂窗空气感！
    """
    ctrl_sr = 25.0
    total_sec = num_frames / float(sr)
    n_c = int(math.ceil(total_sec * ctrl_sr)) + 8
    dt = 1.0 / ctrl_sr

    # 主阵风随机轨迹（缓慢 7s 天气起伏 + 中速 2.4s 阵风），右声道比左声道慢 0.42s 形成穿窗横风感
    g_slow = _ou_process(n_c, dt, tau=7.5, rng=rng)
    g_med_l = _ou_process(n_c, dt, tau=2.4, rng=rng)
    g_med_r = _ou_process(n_c, dt, tau=2.6, rng=rng)
    shift_c = max(1, int(round(0.42 * ctrl_sr)))

    gust_l_c = np.clip(0.54 + 0.24 * g_slow + 0.22 * g_med_l, 0.12, 1.35)
    delayed = np.pad(g_slow, (shift_c, 0), mode="edge")[:n_c]
    gust_r_c = np.clip(0.54 + 0.24 * delayed + 0.22 * g_med_r, 0.12, 1.35)

    idx_out = np.linspace(0.0, n_c - 1.0, num_frames)
    idx_c = np.arange(n_c, dtype=np.float64)
    gusts = [
        np.interp(idx_out, idx_c, gust_l_c),
        np.interp(idx_out, idx_c, gust_r_c),
    ]

    sos_bed = butter(3, [82.0, 225.0], btype="bandpass", fs=sr, output="sos")
    sos_whoosh = butter(3, [245.0, 760.0], btype="bandpass", fs=sr, output="sos")
    sos_snow = butter(3, [870.0, 2050.0], btype="bandpass", fs=sr, output="sos")
    sos_ceil = butter(4, 2750.0, btype="lowpass", fs=sr, output="sos")

    stereo = np.zeros((2, num_frames), dtype=np.float64)
    for ch in range(2):
        g = gusts[ch]
        n_dark = _pinkish_noise(num_frames, rng, exponent=0.95)
        n_air = _pinkish_noise(num_frames, rng, exponent=0.68)

        bed = sosfiltfilt(sos_bed, n_dark)
        whoosh = sosfiltfilt(sos_whoosh, n_dark)
        snow_air = sosfiltfilt(sos_snow, n_air)

        # 各频带先统一参考电平，防止粉噪的谱斜率和片长把风声变成低频轰鸣或嘶声。
        for layer in (bed, whoosh, snow_air):
            layer /= max(float(np.std(layer)), 1e-12)
        ch_sig = (
            bed * (0.45 + 0.49 * g)
            + whoosh * (0.46 * (g ** 1.35))
            + snow_air * (0.105 * (g ** 1.95))
        )
        stereo[ch] = sosfiltfilt(sos_ceil, ch_sig)

    # 自然立体声融合（相关性约 +0.42）+ 偏右窗台微摆位
    mid = 0.5 * (stereo[0] + stereo[1])
    side = 0.5 * (stereo[0] - stereo[1])
    ang = (pan + 1.0) * math.pi / 4.0
    stereo[0] = (mid + 0.68 * side) * math.cos(ang) * math.sqrt(2.0)
    stereo[1] = (mid - 0.68 * side) * math.sin(ang) * math.sqrt(2.0)

    rms = float(np.sqrt(np.mean(stereo ** 2))) + 1e-12
    stereo /= rms
    return stereo


def _window_breeze(num_frames: int, sr: int, seed: int, pan: float) -> np.ndarray:
    """首尾隔窗掠过的两阵风。窄频带随风速渐变，尾端让出炉火。"""
    rng = np.random.default_rng(seed ^ 0x57494E54)
    y = np.zeros((2, num_frames), dtype=np.float32)
    for opening, seconds in ((True, 5.4), (False, 7.0)):
        n = min(num_frames, int(seconds * sr))
        t = np.arange(n) / sr
        shape = (0, .5, 1.7, 3.4, 5.4) if opening else (0, 2.3, 3.5, 4.7, 7)
        speed = np.interp(t, shape, [0, .72, 1, .35, 0] if opening else [0, .4, 1, .56, 0])
        gust = np.sin(np.pi * speed / 2) ** 2
        air = rng.standard_normal(n)

        def band(lo, hi):
            wind = sosfiltfilt(butter(2, [lo, hi], btype="bandpass", fs=sr, output="sos"), air)
            return wind / max(np.std(wind), 1e-9)

        breath = (1 - .75 * speed) * band(300, 420) + speed * band(460, 585) + .33 * band(780, 1280)
        a = (1 + pan) * math.pi / 4
        pair = np.stack([breath * math.cos(a), breath * math.sin(a)]) * math.sqrt(2)
        start = 0 if opening else num_frames - n
        y[:, start:start + n] += pair * gust * (0.63 if opening else 0.55)
    return y


def _compute_music_duck_curve(
    music_ref: np.ndarray | None,
    sr: int,
    max_duck_db: float = 4.0,
) -> np.ndarray | None:
    """根据乐队音乐瞬时能量计算平滑闪避包络（乐队强奏时环境音退让，留白/停拍时自然呼吸浮现）"""
    if music_ref is None or max_duck_db <= 0.0:
        return None
    n = music_ref.shape[1]
    hop = max(1, int(sr * 0.02))  # 20ms 帧
    n_blk = (n + hop - 1) // hop
    pad = n_blk * hop - n
    mono = np.mean(music_ref.astype(np.float64), axis=0)
    if pad > 0:
        mono = np.pad(mono, (0, pad))
    blk_rms = np.sqrt(np.mean(mono.reshape(n_blk, hop) ** 2, axis=1))
    ref_lvl = float(np.percentile(blk_rms, 85)) + 1e-9
    norm_lvl = np.clip(blk_rms / ref_lvl, 0.0, 1.2)

    # 非对称攻释平滑（attack ~160ms, release ~750ms）
    att = math.exp(-0.02 / 0.16)
    rel = math.exp(-0.02 / 0.75)
    env_blk = np.empty_like(norm_lvl)
    cur = 0.0
    for i in range(n_blk):
        v = norm_lvl[i]
        cur = v * (1.0 - att) + cur * att if v > cur else v * (1.0 - rel) + cur * rel
        env_blk[i] = cur

    duck_db_blk = -max_duck_db * np.clip(env_blk, 0.0, 1.0)
    duck_lin_blk = 10.0 ** (duck_db_blk / 20.0)
    return np.interp(np.arange(n), np.arange(n_blk) * hop, duck_lin_blk)


def generate_cabin_ambience(
    num_frames: int,
    sr: int = 48000,
    fireplace_path: Path | None = None,
    fireplace_intro_db: float = -30.5,
    fireplace_mid_db: float = -35.5,
    fireplace_outro_db: float = -29.5,
    fireplace_pan: float = -0.24,
    wind_intro_db: float = -33.5,
    wind_mid_db: float = -43.5,
    wind_outro_db: float = -34.0,
    wind_pan: float = 0.10,
    intro_hold_sec: float = 3.8,
    intro_settle_sec: float = 8.5,
    outro_rise_sec: float = 10.5,
    fade_in_sec: float = 0.45,
    fade_out_sec: float = 2.2,
    duck_db: float = 3.8,
    music_ref: np.ndarray | None = None,
    seed: int = 20261225,
) -> tuple[np.ndarray, dict]:
    """
    合成混合后的暖冬木屋真实环境音（实录壁炉火焰 + 非周期有机雪夜窗风），返回 (stereo_float32, info)
    """
    rng_fp = np.random.default_rng(seed ^ 0x46495245)
    rng_wd = np.random.default_rng(seed ^ 0x57494E44)

    fp_unit, fp_src = _generate_fireplace_layer(num_frames, sr, fireplace_path, fireplace_pan, rng_fp)
    wd_unit = _generate_organic_winter_wind(num_frames, sr, wind_pan, rng_wd)
    wd_unit += _window_breeze(num_frames, sr, seed, wind_pan)

    def make_scene_env(intro_db: float, mid_db: float, outro_db: float, *, window=False) -> np.ndarray:
        lin_i = _db_to_lin(intro_db)
        lin_m = _db_to_lin(mid_db)
        lin_o = _db_to_lin(outro_db)
        env = np.full(num_frames, lin_m, dtype=np.float64)

        # 风先掠过窗外，炉火稍后出现。尾奏先听见风，最后留室内木柴的余响。
        i_hold = min(num_frames, int(sr * intro_hold_sec * (0.40 if window else 1)))
        i_settle = min(num_frames, int(sr * intro_settle_sec * (0.67 if window else 1)))
        env[:i_hold] = lin_i
        if i_settle > i_hold:
            w = 0.5 * (1.0 + np.cos(np.linspace(0.0, math.pi, i_settle - i_hold)))
            env[i_hold:i_settle] = lin_m + (lin_i - lin_m) * w

        out_start = max(i_settle, num_frames - int(sr * (outro_rise_sec + (1.4 if window else 0))))
        fade = fade_out_sec + (1.8 if window else 0)
        out_peak = min(num_frames, max(out_start, num_frames - int(sr * (fade + 0.65))))
        if out_peak > out_start:
            w2 = 0.5 * (1.0 - np.cos(np.linspace(0.0, math.pi, out_peak - out_start)))
            env[out_start:out_peak] = lin_m + (lin_o - lin_m) * w2
        env[out_peak:] = lin_o

        fi = min(num_frames, int(sr * fade_in_sec * (0.22 if window else 1)))
        if fi > 0:
            env[:fi] *= 0.5 * (1.0 - np.cos(np.linspace(0.0, math.pi, fi)))
        fo = min(num_frames, int(sr * fade))
        if fo > 0:
            env[-fo:] *= 0.5 * (1.0 + np.cos(np.linspace(0.0, math.pi, fo)))
        return env

    fp_env = make_scene_env(fireplace_intro_db, fireplace_mid_db, fireplace_outro_db)
    wd_env = make_scene_env(wind_intro_db, wind_mid_db, wind_outro_db, window=True)

    # 乐队演奏时柔和闪避，让壁炉与窗风随音乐自然呼吸而不显得贴皮
    duck_curve = _compute_music_duck_curve(music_ref, sr, max_duck_db=duck_db)
    if duck_curve is not None:
        # 保留前 2.2s 推门氛围和最后 3.5s 独奏余韵完整清晰，中段温和闪避
        duck_weight = np.ones(num_frames, dtype=np.float64)
        n_in = min(num_frames, int(sr * 2.2))
        duck_weight[:n_in] = np.linspace(0.2, 1.0, n_in)
        n_out = min(num_frames, int(sr * 4.0))
        duck_weight[-n_out:] = np.linspace(1.0, 0.0, n_out)
        eff_duck = 1.0 - duck_weight * (1.0 - duck_curve)
        fp_env *= eff_duck
        wd_env *= eff_duck

    combined = (fp_unit * fp_env[None, :] + wd_unit * wd_env[None, :]).astype(np.float32)

    def _rms_db(x: np.ndarray) -> float:
        return round(20.0 * math.log10(max(float(np.sqrt(np.mean(x.astype(np.float64) ** 2))), 1e-12)), 2)

    info = {
        "fireplace_source": fp_src,
        "intro_rms_db": _rms_db(combined[:, : int(sr * 4.0)]),
        "mid_rms_db": _rms_db(combined[:, int(sr * 20.0) : int(sr * 40.0)]),
        "outro_rms_db": _rms_db(combined[:, -int(sr * 6.0) : -int(sr * 2.0)]),
    }
    return combined, info


def generate_snow_night_wind(
    num_frames: int,
    sr: int = 48000,
    intro_db: float = -33.5,
    mid_db: float = -43.5,
    outro_db: float = -34.0,
    intro_hold_sec: float = 3.8,
    intro_settle_sec: float = 8.5,
    outro_rise_sec: float = 10.5,
    fade_in_sec: float = 0.45,
    fade_out_sec: float = 2.2,
    seed: int = 20261225,
) -> np.ndarray:
    """兼容旧调用接口"""
    amb, _ = generate_cabin_ambience(
        num_frames,
        sr=sr,
        fireplace_path=None,
        fireplace_intro_db=-90.0,
        fireplace_mid_db=-90.0,
        fireplace_outro_db=-90.0,
        wind_intro_db=intro_db,
        wind_mid_db=mid_db,
        wind_outro_db=outro_db,
        intro_hold_sec=intro_hold_sec,
        intro_settle_sec=intro_settle_sec,
        outro_rise_sec=outro_rise_sec,
        fade_in_sec=fade_in_sec,
        fade_out_sec=fade_out_sec,
        duck_db=0.0,
        seed=seed,
    )
    return amb
