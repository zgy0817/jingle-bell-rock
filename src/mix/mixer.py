"""
零 DAW 开源精混引擎（Spotify pedalboard + 本地免费 VST3 链 + pyloudnorm LUFS 校准）

架构：
  1. 读取 songs/<song_id>/mix.yaml 声明式混音台配置；
  2. 为钢琴与 7 条独立鼓件分轨分别加载真实 VST3（TDR Nova 动态 EQ / TDR Molotok / TDR Kotelnikov），
     执行独立修频、压缩与等功率舞台声像摆位；
  3. 鼓组 7 轨汇入 Drums Bus 过 TDR Molotok 平行粘合；
  4. 三条公共“温暖篝火木屋”发送总线：
       - cabin_er   (DragonflyEarlyReflections.vst3 - Home Studio 木墙近场反射)
       - cabin_room (DragonflyRoomReverb.vst3 - 木屋混响，随钢琴触键轻微闪避)
       - warm_plate (TAL-Reverb-4.vst3 - 1950s 丝绒圣诞光泽)
  5. Master Bus：温和模拟温暖染色 -> TDR Kotelnikov 透明总线胶水 -> ITU-R BS.1770-4 LUFS 定标 -> Limiter 防削波；
  6. 导出成品 build/<song_id>/master/<song_id>_mix.wav 及湿声中间分轨 stems_wet/。
"""

import os
import sys
import math
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import yaml
import pyloudnorm as pyln
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.signal import butter, sosfiltfilt
from pedalboard import (
    Pedalboard,
    load_plugin,
    HighpassFilter,
    LowShelfFilter,
    HighShelfFilter,
    LowpassFilter,
    PeakFilter,
    Compressor,
    Gain,
    Reverb,
)

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "mix") not in sys.path:
    sys.path.insert(0, str(ROOT / "mix"))
from snow_wind import generate_snow_night_wind, generate_cabin_ambience
from true_peak import true_peak_envelope
from dynamics import dynamic_eq, duck_reverb, drum_peak_control, ride_fader
VST3_DIR = ROOT / "assets" / "vst3"


def db_to_lin(db: float) -> float:
    return 0.0 if db <= -59.0 else 10.0 ** (db / 20.0)


def lin_to_db(x: float) -> float:
    return 20.0 * math.log10(max(x, 1e-12))


_FALLBACK_WARNED: set[str] = set()


def find_vst3_path(name: str) -> str | None:
    """跨平台查找 VST3 插件（优先 assets/vst3，其次常见系统 VST3 目录）"""
    search_roots = [
        VST3_DIR,
        Path.home() / ".vst3",
        Path("/usr/lib/vst3"),
        Path("/usr/local/lib/vst3"),
    ]
    if sys.platform == "win32":
        search_roots.append(Path("C:/Program Files/Common Files/VST3"))

    for root in search_roots:
        base = root / f"{name}.vst3"
        if not base.exists():
            continue
        if base.is_dir():
            if sys.platform == "win32":
                inner = base / "Contents" / "x86_64-win" / f"{name}.vst3"
                if inner.exists():
                    return str(inner.resolve())
            return str(base.resolve())
        return str(base.resolve())
    return None


def try_load_vst3(name: str):
    """尝试加载原生 VST3，跨平台缺插件时优雅返回 None 并交由内置 DSP 等效回退"""
    p = find_vst3_path(name)
    if p is None:
        if name not in _FALLBACK_WARNED:
            _FALLBACK_WARNED.add(name)
            print(f"  [Info] 未检测到原生 {name}.vst3，已自动切换为参数对齐的内置 pedalboard DSP 引擎。", flush=True)
        return None
    try:
        return load_plugin(p)
    except Exception as e:
        if name not in _FALLBACK_WARNED:
            _FALLBACK_WARNED.add(name)
            print(f"  [Info] 原生 {name}.vst3 加载跳过 ({e})，自动切换为内置 pedalboard DSP 引擎。", flush=True)
        return None


def set_param_safe(plugin, key: str, value):
    if key not in plugin.parameters:
        print(f"    [WARN] 参数不存在: {plugin.name}.{key}", file=sys.stderr)
        return
    p = plugin.parameters[key]
    val = value

    # 数值参数自动限幅并贴合步进，避免超界失败
    rng = getattr(p, "range", None)
    if isinstance(val, (int, float)) and not isinstance(val, bool) and rng and rng[0] is not None and rng[1] is not None:
        lo, hi, step = rng
        val = max(float(lo), min(float(hi), float(val)))
        if step is not None and step > 0:
            val = lo + round((val - lo) / step) * step
            val = max(float(lo), min(float(hi), val))

    try:
        setattr(plugin, key, val)
    except Exception as e:
        valid = getattr(p, "valid_values", None)
        if valid and isinstance(val, (int, float)) and not isinstance(val, bool):
            nearest = min(valid, key=lambda v: abs(float(v) - float(val)))
            setattr(plugin, key, nearest)
        else:
            print(f"    [WARN] 参数设置失败: {plugin.name}.{key}={value!r} ({e})", file=sys.stderr)


NOVA_BAND_TYPE_MAP = {
    "Low Shelf": "Low S",
    "Low S": "Low S",
    "Bell": "Bell",
    "High Shelf": "High S",
    "High S": "High S",
}


def build_tdr_nova(cfg: dict):
    nova = try_load_vst3("TDR Nova")
    if nova is None:
        return None
    set_param_safe(nova, "eq_auto_gain", False)
    # 带动态 EQ 的主轨默认 Precise 过采样，纯静态鼓件默认 Eco（同为 64-bit 浮点高精度，速度提升 3.5 倍）
    has_dyn = any(b.get("dyn") for b in cfg.get("bands", []))
    set_param_safe(nova, "quality", cfg.get("quality", "Precise" if has_dyn else "Eco"))

    # 先关闭所有 4 个频段，只开启配置里显式声明的频段
    for idx in range(1, 5):
        set_param_safe(nova, f"band_{idx}_active", False)
        set_param_safe(nova, f"band_{idx}_dyn", "Off")

    if "hp_hz" in cfg:
        set_param_safe(nova, "hp_active", True)
        set_param_safe(nova, "hp_frequency_hz", float(cfg["hp_hz"]))
        set_param_safe(nova, "hp_type", cfg.get("hp_type", "12dB/oct"))
    if "lp_hz" in cfg:
        set_param_safe(nova, "lp_active", True)
        set_param_safe(nova, "lp_frequency_hz", float(cfg["lp_hz"]))
        set_param_safe(nova, "lp_type", cfg.get("lp_type", "12dB/oct"))

    for idx, b in enumerate(cfg.get("bands", [])[:4], start=1):
        prefix = f"band_{idx}_"
        set_param_safe(nova, prefix + "active", True)
        set_param_safe(nova, prefix + "frequency_hz", float(b["freq"]))
        set_param_safe(nova, prefix + "gain_db", float(b.get("gain", 0.0)))
        set_param_safe(nova, prefix + "q", float(b.get("q", 1.0)))
        if "type" in b:
            mapped_type = NOVA_BAND_TYPE_MAP.get(b["type"], b["type"])
            set_param_safe(nova, prefix + "type", mapped_type)
        if b.get("dyn"):
            set_param_safe(nova, prefix + "dyn", "On")
            set_param_safe(nova, prefix + "threshold_db", float(b.get("thresh", -24.0)))
            set_param_safe(nova, prefix + "ratio", float(b.get("ratio", 2.0)))
            set_param_safe(nova, prefix + "attack_ms", float(b.get("attack", 18.0)))
            set_param_safe(nova, prefix + "release_ms", float(b.get("release", 160.0)))
    return nova


def build_fallback_eq(cfg: dict) -> list:
    """无 TDR Nova.vst3 时（如原生 Linux 极简环境），按 mix.yaml 精确频点构建等效 pedalboard EQ 链"""
    chain = []
    if "hp_hz" in cfg:
        chain.append(HighpassFilter(cutoff_frequency_hz=float(cfg["hp_hz"])))
    if "lp_hz" in cfg:
        chain.append(LowpassFilter(cutoff_frequency_hz=float(cfg["lp_hz"])))
    for b in cfg.get("bands", [])[:4]:
        freq = float(b["freq"])
        gain = float(b.get("gain", 0.0))
        q = float(b.get("q", 1.0))
        btype = b.get("type", "Bell")
        if btype in ("Low Shelf", "Low S"):
            chain.append(LowShelfFilter(cutoff_frequency_hz=freq, gain_db=gain, q=q))
        elif btype in ("High Shelf", "High S"):
            chain.append(HighShelfFilter(cutoff_frequency_hz=freq, gain_db=gain, q=q))
        else:
            chain.append(PeakFilter(cutoff_frequency_hz=freq, gain_db=gain, q=q))
    return chain


def build_tdr_molotok(cfg: dict):
    m = try_load_vst3("TDR Molotok")
    if m is None:
        return None
    set_param_safe(m, "sc_filter_on", True)
    set_param_safe(m, "sc_filter_freq_hz", float(cfg.get("sc_filter_freq_hz", 110.0)))
    set_param_safe(m, "thresh_db", float(cfg.get("thresh_db", -20.0)))
    set_param_safe(m, "ratio", float(cfg.get("ratio", 3.0)))
    set_param_safe(m, "attack_ms", float(cfg.get("attack_ms", 20.0)))
    set_param_safe(m, "release_ms", float(cfg.get("release_ms", 100.0)))
    set_param_safe(m, "knee", float(cfg.get("knee", 0.55)))
    if "mode" in cfg:
        set_param_safe(m, "mode", float(cfg["mode"]))  # 0.0=Alpha 凌厉瞬态 <-> 1.0=Sigma 温润复古染色
    set_param_safe(m, "drymix", float(cfg.get("drymix", 0.0)))
    set_param_safe(m, "makeup_db", float(cfg.get("makeup_db", 0.0)))
    return m


def build_tdr_kotelnikov(cfg: dict):
    k = try_load_vst3("TDR Kotelnikov")
    if k is None:
        return None
    set_param_safe(k, "threshold_db", float(cfg.get("threshold_db", -16.0)))
    set_param_safe(k, "ratio", float(cfg.get("ratio", 1.8)))
    set_param_safe(k, "soft_knee_db", float(cfg.get("soft_knee_db", 6.0)))
    if "peak_crest_db" in cfg:
        set_param_safe(k, "peak_crest_db", float(cfg["peak_crest_db"]))
    set_param_safe(k, "attack_ms", float(cfg.get("attack_ms", 20.0)))
    set_param_safe(k, "release_peak_ms", float(cfg.get("release_peak_ms", 85.0)))
    set_param_safe(k, "release_rms_ms", float(cfg.get("release_rms_ms", 240.0)))
    set_param_safe(k, "sc_hp_freq_hz", float(cfg.get("sc_hp_freq_hz", 100.0)))
    if "sc_stereo_diff" in cfg:
        set_param_safe(k, "sc_stereo_diff", float(cfg["sc_stereo_diff"]))
    if "dry_wet" in cfg:
        set_param_safe(k, "dry_wet", float(cfg["dry_wet"]))
    set_param_safe(k, "makeup_db", float(cfg.get("makeup_db", 0.0)))
    return k


def apply_fallback_comp(audio: np.ndarray, sr: int, cfg: dict, is_molotok: bool = False) -> np.ndarray:
    thresh = float(cfg.get("thresh_db" if is_molotok else "threshold_db", -18.0))
    ratio = float(cfg.get("ratio", 2.0))
    attack = float(cfg.get("attack_ms", 18.0))
    release = float(cfg.get("release_ms" if is_molotok else "release_peak_ms", 90.0))
    makeup = float(cfg.get("makeup_db", 0.0))
    dry_pct = float(cfg.get("drymix", 0.0)) / 100.0 if is_molotok else 0.0
    wet = Pedalboard([
        Compressor(threshold_db=thresh, ratio=ratio, attack_ms=attack, release_ms=release),
        Gain(gain_db=makeup),
    ])(audio, sr)
    if dry_pct > 0.0:
        return (audio * dry_pct + wet * (1.0 - dry_pct)).astype(np.float32)
    return wet.astype(np.float32)


def apply_pan_and_gain(audio: np.ndarray, gain_db: float = 0.0, pan: float = 0.0) -> np.ndarray:
    """立体声等功率声像微调与电平增益，输入形状 (2, N) float32"""
    g = db_to_lin(gain_db)
    angle = (pan + 1.0) * math.pi / 4.0
    g_l = g * math.cos(angle) * math.sqrt(2.0)
    g_r = g * math.sin(angle) * math.sqrt(2.0)
    out = np.empty_like(audio, dtype=np.float32)
    out[0] = audio[0] * g_l
    out[1] = audio[1] * g_r
    return out


def apply_warm_tape_saturation(audio: np.ndarray, drive: float = 0.14) -> np.ndarray:
    """温和偶次+奇次谐波模拟温暖染色（不破坏原声清晰度，增添篝火木屋模拟温度）"""
    if drive <= 0.0:
        return audio
    x = audio.astype(np.float64)
    # 轻微非对称 tanh 产生温暖偶次谐波，并做直流去除与增益补偿
    bias = 0.04 * drive
    y = np.tanh((x + bias) * (1.0 + drive * 2.2)) - math.tanh(bias * (1.0 + drive * 2.2))
    y /= (1.0 + drive * 2.2)
    # 轻微偶次混合保持通透
    out = 0.55 * x + 0.45 * y
    return out.astype(np.float32)


def read_stem(path: Path, target_len: int, expected_sr: int) -> np.ndarray:
    data, sr = sf.read(str(path), dtype="float32", always_2d=True)
    if sr != expected_sr:
        raise ValueError(f"采样率不一致: {path} 为 {sr}Hz，期望 {expected_sr}Hz")
    if data.shape[1] == 1:
        data = np.repeat(data, 2, axis=1)
    ch_first = data[:, :2].T.copy()  # (2, N)
    if ch_first.shape[1] < target_len:
        pad = np.zeros((2, target_len - ch_first.shape[1]), dtype=np.float32)
        ch_first = np.concatenate([ch_first, pad], axis=1)
    return ch_first[:, :target_len]


def apply_dynamic_deharsher(
    audio: np.ndarray,
    sr: int,
    lo_hz: float = 2000.0,
    hi_hz: float = 5400.0,
    thresh_db: float = -34.0,
    ratio: float = 3.2,
    max_cut_db: float = 4.8,
) -> np.ndarray:
    """
    透明动态高频去尖刺处理器（专治爵士钢琴高八度如 Bridge 2 强奏时的 2~5kHz 刺耳金属感）：
      - 仅在高音区瞬态/持续能量超过阈值时平滑衰减该频段；
      - 低中音木质共鸣与柔和乐句 100% 保持原汁原味！
    """
    x = audio.astype(np.float64)
    sos = butter(2, [lo_hz, hi_hz], btype="bandpass", fs=sr, output="sos")
    band = np.vstack([sosfiltfilt(sos, x[0]), sosfiltfilt(sos, x[1])])

    # 立体声联动 RMS 侧链包络（attack ~12ms, release ~110ms）
    hop = max(1, int(sr * 0.004))
    n = x.shape[1]
    n_blk = (n + hop - 1) // hop
    pad = n_blk * hop - n
    band_e = np.sqrt(0.5 * (band[0] ** 2 + band[1] ** 2))
    if pad > 0:
        band_e = np.pad(band_e, (0, pad), mode="edge")
    blk_rms = np.sqrt(np.mean(band_e.reshape(n_blk, hop) ** 2, axis=1))

    att = math.exp(-0.004 / 0.012)
    rel = math.exp(-0.004 / 0.110)
    env_blk = np.empty_like(blk_rms)
    cur = 0.0
    for i in range(n_blk):
        v = blk_rms[i]
        cur = v * (1.0 - att) + cur * att if v > cur else v * (1.0 - rel) + cur * rel
        env_blk[i] = cur

    env_db = 20.0 * np.log10(np.maximum(env_blk, 1e-12))
    over_db = np.maximum(0.0, env_db - thresh_db)
    # 软拐点平滑压缩量
    cut_db = np.minimum(max_cut_db, over_db * (1.0 - 1.0 / max(1.1, ratio)))
    gain_blk = 10.0 ** (-cut_db / 20.0)
    gain_smooth = uniform_filter1d(np.repeat(gain_blk, hop)[:n], size=max(5, int(sr * 0.008)), mode="nearest")

    # 仅衰减 harsh band：y = x - band * (1 - g)
    out = x - band * (1.0 - gain_smooth)[None, :]
    return out.astype(np.float32)


def process_channel_strip(audio: np.ndarray, sr: int, cfg: dict) -> np.ndarray:
    # 先应用推子前增益，让压缩器门槛工作在理想区间
    x = apply_pan_and_gain(audio, gain_db=float(cfg.get("gain_db", 0.0)), pan=float(cfg.get("pan", 0.0)))

    # 可选通道复古磁带/话放温暖染色（给爵士钢琴注入温润木质与电子管偶次谐波！）
    if cfg.get("warm_tape_drive"):
        x = apply_warm_tape_saturation(x, drive=float(cfg["warm_tape_drive"]))

    if "nova_eq" in cfg:
        nova = build_tdr_nova(cfg["nova_eq"])
        if nova is not None:
            x = Pedalboard([nova])(x, sr)
        else:
            eq_chain = build_fallback_eq(cfg["nova_eq"])
            if eq_chain:
                x = Pedalboard(eq_chain)(x, sr)

    if "deharsh" in cfg:
        dh = cfg["deharsh"]
        x = apply_dynamic_deharsher(
            x,
            sr,
            lo_hz=float(dh.get("lo_hz", 2000.0)),
            hi_hz=float(dh.get("hi_hz", 5400.0)),
            thresh_db=float(dh.get("thresh_db", -34.0)),
            ratio=float(dh.get("ratio", 3.2)),
            max_cut_db=float(dh.get("max_cut_db", 4.8)),
        )

    if "molotok" in cfg:
        mol = build_tdr_molotok(cfg["molotok"])
        if mol is not None:
            x = Pedalboard([mol])(x, sr)
        else:
            x = apply_fallback_comp(x, sr, cfg["molotok"], is_molotok=True)

    if "kotelnikov" in cfg:
        kot = build_tdr_kotelnikov(cfg["kotelnikov"])
        if kot is not None:
            x = Pedalboard([kot])(x, sr)
        else:
            x = apply_fallback_comp(x, sr, cfg["kotelnikov"], is_molotok=False)

    return x.astype(np.float32)


def run_aux_reverb(bus_audio: np.ndarray, sr: int, name: str, cfg: dict) -> np.ndarray:
    plugin_name = cfg["plugin"]
    plug = try_load_vst3(plugin_name)
    chain = []

    if plug is not None:
        if plugin_name == "DragonflyEarlyReflections":
            set_param_safe(plug, "dry_level", 0.0)
            set_param_safe(plug, "wet_level", 100.0)
            for k in ("program", "size_m", "width", "low_cut_hz", "high_cut_hz"):
                if k in cfg:
                    set_param_safe(plug, k, cfg[k])
        elif plugin_name == "DragonflyRoomReverb":
            set_param_safe(plug, "dry_level", 0.0)
            for k in (
                "size_m", "predelay_ms", "decay_s", "diffuse", "width",
                "early_level", "early_send", "late_level", "low_cut_hz",
                "low_boost", "boost_freq_hz", "early_damp_hz", "late_damp_hz", "high_cut_hz",
            ):
                if k in cfg:
                    set_param_safe(plug, k, float(cfg[k]))
        elif plugin_name == "TAL-Reverb-4":
            set_param_safe(plug, "dry", 0.0)
            set_param_safe(plug, "wet", 100.0)
            for k in ("size", "low_cut_freq", "high_cut_freq", "damp", "diffuse", "stereo_width", "modulation_rate", "modulation_depth", "ducking"):
                if k in cfg:
                    set_param_safe(plug, k, float(cfg[k]))
        chain.append(plug)
    else:
        # 跨平台无原生混响插件时的等效暖木屋内置混响回退
        room_sz = 0.28 if plugin_name == "DragonflyEarlyReflections" else (0.48 if plugin_name == "DragonflyRoomReverb" else 0.56)
        chain.append(HighpassFilter(cutoff_frequency_hz=float(cfg.get("low_cut_hz", cfg.get("low_cut_freq", 120.0)))))
        chain.append(Reverb(room_size=room_sz, damping=0.68, wet_level=0.85, dry_level=0.0, width=0.95))
        chain.append(LowpassFilter(cutoff_frequency_hz=float(cfg.get("high_cut_hz", cfg.get("high_cut_freq", 4500.0)))))

    if cfg.get("post_warm_shelf_db"):
        chain.append(LowShelfFilter(cutoff_frequency_hz=220.0, gain_db=float(cfg["post_warm_shelf_db"]), q=0.7))
        chain.append(LowpassFilter(cutoff_frequency_hz=5600.0))

    wet = Pedalboard(chain)(bus_audio, sr)
    ret_gain = db_to_lin(float(cfg.get("return_gain_db", 0.0)))
    return (wet * ret_gain).astype(np.float32)


def apply_transparent_limiter(
    audio: np.ndarray,
    sr: int,
    ceiling_db: float = -1.0,
    lookahead_ms: float = 5.0,
    release_ms: float = 90.0,
) -> tuple[np.ndarray, float]:
    """
    零失真透明前瞻砖墙限幅器（Stereo-linked Lookahead Brickwall Limiter）
    特点：无隐性自动增益（绝不破坏 LUFS 标定）、双声道联动保像、平滑 S 曲线无破音、精准锁峰 <= ceiling_db。
    """
    ceiling = db_to_lin(ceiling_db) * 0.988  # 留约 0.1 dB 帧间真峰值安全余量
    la = max(8, int(sr * lookahead_ms / 1000.0))
    rel_win = max(la, int(sr * release_ms / 1000.0))

    env = true_peak_envelope(audio)
    # 对称前瞻峰值包络（在 [t-la, t+la] 内提前锁定即将到来的瞬态）
    peak_la = maximum_filter1d(env, size=2 * la + 1, mode="nearest")

    # 平滑释放包络：先做分段衰减保持，再与前瞻峰值取大
    # 向下取样到 2ms 帧做单极释放滤波，速度极快且音乐性顺滑
    hop = max(1, int(sr * 0.002))
    n = len(peak_la)
    n_blocks = (n + hop - 1) // hop
    pad_n = n_blocks * hop - n
    padded = np.pad(peak_la, (0, pad_n), mode="edge")
    blk_max = padded.reshape(n_blocks, hop).max(axis=1)
    alpha = math.exp(-hop / max(1.0, float(rel_win)))
    rel_blk = np.empty_like(blk_max)
    cur = 0.0
    for i in range(n_blocks):
        v = blk_max[i]
        cur = v if v >= cur else cur * alpha + v * (1.0 - alpha)
        rel_blk[i] = cur
    rel_env = np.repeat(rel_blk, hop)[:n]
    eff_env = np.maximum(peak_la, rel_env)

    g_target = np.minimum(1.0, ceiling / np.maximum(eff_env, 1e-12))
    # 窗口 <= la 的居中平滑保证在瞬态峰值点 g_smooth <= g_target，数学保证零过冲！
    g_smooth = uniform_filter1d(g_target, size=la, mode="nearest")
    out = (audio.astype(np.float64) * g_smooth[None, :]).astype(np.float32)
    # 兜底硬安全保护（防止任何舍入超过 ceiling_db）
    hard_cap = db_to_lin(ceiling_db)
    np.clip(out, -hard_cap, hard_cap, out=out)
    max_gr_db = lin_to_db(float(np.min(g_smooth)))
    return out, max_gr_db


def audio_stats(audio: np.ndarray, sr: int, compute_lufs: bool = False) -> dict:
    peak = float(np.max(np.abs(audio)))
    rms = float(np.sqrt(np.mean(audio.astype(np.float64) ** 2)))
    out = {
        "peak_db": round(lin_to_db(peak), 2),
        "rms_db": round(lin_to_db(rms), 2),
    }
    if compute_lufs:
        meter = pyln.Meter(sr)
        out["lufs"] = round(float(meter.integrated_loudness(audio.T.astype(np.float64))), 2)
    return out


def mix_song(song_id: str):
    t0 = time.time()
    mix_cfg_path = ROOT / "songs" / song_id / "mix.yaml"
    with open(mix_cfg_path, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)

    sr = int(cfg.get("sample_rate", 48000))
    stems_dir = ROOT / "build" / song_id / "stems_dry"
    wet_dir = ROOT / "build" / song_id / "stems_wet"
    master_dir = ROOT / "build" / song_id / "master"
    wet_dir.mkdir(parents=True, exist_ok=True)
    master_dir.mkdir(parents=True, exist_ok=True)

    # 统一对齐长度（末尾多留 3.4 秒让木屋混响、风铃与雪夜风雪声优雅落幕）
    piano_path = stems_dir / cfg["piano"]["stem"]
    info = sf.info(str(piano_path))
    tail_frames = int(sr * 3.4)
    total_frames = info.frames + tail_frames

    # 初始化三条公共空间发送总线
    send_buses = {name: np.zeros((2, total_frames), dtype=np.float32) for name in cfg.get("sends", {})}

    def route_sends(track_audio: np.ndarray, sends_map: dict):
        for s_name, s_db in (sends_map or {}).items():
            if s_name in send_buses and s_db > -59.0:
                send_buses[s_name] += track_audio * db_to_lin(float(s_db))

    print(f"\n=== Cozy Cabin Mix Engine ({cfg.get('profile', 'default')}) : {song_id} ===")

    # 1. 处理钢琴通道
    piano_raw = read_stem(piano_path, total_frames, sr)
    piano_wet = process_channel_strip(piano_raw, sr, cfg["piano"])
    if cfg["piano"].get("dynamic_eq"):
        piano_wet = dynamic_eq(piano_wet, sr, cfg["piano"]["dynamic_eq"])
    del piano_raw
    route_sends(piano_wet, cfg["piano"].get("sends"))
    sf.write(str(wet_dir / "piano_wet.wav"), piano_wet.T, sr, subtype="PCM_16")
    p_st = audio_stats(piano_wet, sr, compute_lufs=True)
    print(f"  [Piano]        peak={p_st['peak_db']:6.2f} dBFS | lufs={p_st['lufs']:6.2f}", flush=True)

    # 2. 分件精混 7 条爵士鼓通道并汇总到 Drum Bus
    drums_bus = np.zeros((2, total_frames), dtype=np.float32)
    for piece_name, p_cfg in cfg["drums"]["pieces"].items():
        stem_path = stems_dir / p_cfg["stem"]
        if not stem_path.exists():
            print(f"  [Drum:{piece_name:7s}] SKIP (未找到 {stem_path.name})", flush=True)
            continue
        raw = read_stem(stem_path, total_frames, sr)
        if np.max(np.abs(raw)) < 1e-6:
            print(f"  [Drum:{piece_name:7s}] SKIP (静音轨道)", flush=True)
            continue
        proc = process_channel_strip(raw, sr, p_cfg)
        route_sends(proc, p_cfg.get("sends"))
        drums_bus += proc
        st = audio_stats(proc, sr, compute_lufs=False)
        print(f"  [Drum:{piece_name:7s}] pan={p_cfg.get('pan', 0):+.2f} | peak={st['peak_db']:6.2f} dBFS | rms={st['rms_db']:6.2f} dBFS", flush=True)

    # 鼓组总线粘合
    bus_cfg = cfg["drums"].get("bus", {})
    drums_bus = process_channel_strip(drums_bus, sr, bus_cfg)
    if bus_cfg.get("fader"):
        ride_fader(drums_bus, sr, bus_cfg["fader"])
    if bus_cfg.get("peak_control"):
        drums_bus = drum_peak_control(drums_bus, sr, bus_cfg["peak_control"])
    sf.write(str(wet_dir / "drums_bus_wet.wav"), drums_bus.T, sr, subtype="PCM_16")
    d_st = audio_stats(drums_bus, sr, compute_lufs=True)
    print(f"  [Drums Bus]    peak={d_st['peak_db']:6.2f} dBFS | lufs={d_st['lufs']:6.2f}", flush=True)

    # 2b. 生成真实暖冬木屋环境音（Public Domain 壁炉实录 + 非周期有机窗风），并送入木屋公共早反射/混响融为一体！
    m_cfg = cfg.get("master", {})
    amb_cfg = m_cfg.get("cabin_ambience")
    amb_wet = None
    amb_info = None
    if amb_cfg and amb_cfg.get("enabled", False):
        fp_rel = amb_cfg.get("fireplace_sample")
        fp_path = (ROOT / fp_rel) if fp_rel else None
        music_ref = piano_wet + drums_bus
        amb_raw, amb_info = generate_cabin_ambience(
            total_frames,
            sr=sr,
            fireplace_path=fp_path,
            fireplace_intro_db=float(amb_cfg.get("fireplace_intro_db", -30.5)),
            fireplace_mid_db=float(amb_cfg.get("fireplace_mid_db", -35.5)),
            fireplace_outro_db=float(amb_cfg.get("fireplace_outro_db", -29.5)),
            fireplace_pan=float(amb_cfg.get("fireplace_pan", -0.24)),
            wind_intro_db=float(amb_cfg.get("wind_intro_db", -33.5)),
            wind_mid_db=float(amb_cfg.get("wind_mid_db", -43.5)),
            wind_outro_db=float(amb_cfg.get("wind_outro_db", -34.0)),
            wind_pan=float(amb_cfg.get("wind_pan", 0.10)),
            intro_hold_sec=float(amb_cfg.get("intro_hold_sec", 3.8)),
            intro_settle_sec=float(amb_cfg.get("intro_settle_sec", 8.5)),
            outro_rise_sec=float(amb_cfg.get("outro_rise_sec", 10.5)),
            fade_in_sec=float(amb_cfg.get("fade_in_sec", 0.45)),
            fade_out_sec=float(amb_cfg.get("fade_out_sec", 2.2)),
            duck_db=float(amb_cfg.get("duck_db", 3.8)),
            music_ref=music_ref,
        )
        # 关键声场融合：将适量环境音送入同一间木屋早反射与房间混响（不再像干贴上去的白噪！）
        amb_sends = amb_cfg.get("sends", {"cabin_er": -13.0, "cabin_room": -18.5})
        route_sends(amb_raw, amb_sends)
        amb_wet = amb_raw
        sf.write(str(wet_dir / "cabin_ambience_wet.wav"), amb_wet.T, sr, subtype="PCM_16")

    # 3. 渲染三条“温暖篝火木屋”公共空间发送总线
    reverb_sum = np.zeros((2, total_frames), dtype=np.float32)
    for s_name, s_cfg in cfg.get("sends", {}).items():
        wet = run_aux_reverb(send_buses[s_name], sr, s_name, s_cfg)
        if s_cfg.get("piano_duck"):
            wet = duck_reverb(wet, piano_wet, sr, s_cfg["piano_duck"])
        reverb_sum += wet
        r_st = audio_stats(wet, sr, compute_lufs=False)
        print(f"  [Aux:{s_name:10s}] ({s_cfg['plugin']}) peak={r_st['peak_db']:6.2f} dBFS | rms={r_st['rms_db']:6.2f} dBFS", flush=True)

    sf.write(str(wet_dir / "cabin_space_wet.wav"), reverb_sum.T, sr, subtype="PCM_16")

    # 4. 汇总并过 Master Bus（模拟温暖染色 -> Kotelnikov 透明胶水 -> LUFS 校准 -> 透明前瞻真峰值限幅）
    master = (piano_wet + drums_bus + reverb_sum).astype(np.float32)

    warm_cfg = m_cfg.get("analog_warmth", {})
    if warm_cfg:
        master = apply_warm_tape_saturation(master, drive=float(warm_cfg.get("drive", 0.12)))
        tone_board = Pedalboard([
            LowShelfFilter(cutoff_frequency_hz=125.0, gain_db=float(warm_cfg.get("low_glow_db", 0.8)), q=0.7),
            HighShelfFilter(cutoff_frequency_hz=10500.0, gain_db=float(warm_cfg.get("air_sparkle_db", 0.8)), q=0.7),
        ])
        master = tone_board(master, sr)

    if "kotelnikov" in m_cfg:
        kot = build_tdr_kotelnikov(m_cfg["kotelnikov"])
        if kot is not None:
            master = Pedalboard([kot])(master, sr)
        else:
            master = apply_fallback_comp(master, sr, m_cfg["kotelnikov"], is_molotok=False)

    if m_cfg.get("music_fader"):
        ride_fader(master, sr, m_cfg["music_fader"])

    # 先定标音乐。环境声保留独立的声压关系，最终一起限幅。
    target_lufs = float(m_cfg.get("target_lufs", -15.0))
    true_peak_db = float(m_cfg.get("true_peak_db", -1.0))

    meter = pyln.Meter(sr)
    pre_lufs = float(meter.integrated_loudness(master.T.astype(np.float64)))
    gain_needed = target_lufs - pre_lufs
    master = (master * db_to_lin(gain_needed)).astype(np.float32)

    # 开头动态音量曲线：快速饱和亮起（推开雪夜木门、眼前一亮见到温暖篝火小屋的感觉！）
    swell_cfg = m_cfg.get("intro_swell", {})
    swell_sec = float(swell_cfg.get("duration_sec", 0.0))
    if swell_sec > 0.0:
        start_db = float(swell_cfg.get("start_db", -9.5))
        start_gain = db_to_lin(start_db)
        n_sw = min(total_frames, int(sr * swell_sec))
        x_sw = np.linspace(0.0, 1.0, n_sw, dtype=np.float32)
        k_sat = float(swell_cfg.get("saturation_k", 4.5))
        # 快速饱和指数曲线：(1 - exp(-k*x)) / (1 - exp(-k))，前 0.5~1s 迅速明亮绽放，第 2 小节平滑满载！
        s_curve = (1.0 - np.exp(-k_sat * x_sw)) / (1.0 - math.exp(-k_sat))
        env_sw = start_gain + (1.0 - start_gain) * s_curve
        master[:, :n_sw] *= env_sw[None, :]
        print(
            f"  [Intro Swell]  fast-bloom {start_db:+.1f} dB -> 0.0 dB over {swell_sec:.2f}s (k={k_sat})",
            flush=True,
        )

    # 结尾音乐柔和余弦淡出（在倒数 tail_solo_sec 前收尽，把最后余韵留给温暖壁炉与雪夜风雪缓缓落幕！）
    fade_sec = float(m_cfg.get("tail_fade_sec", 1.2))
    tail_src_cfg = m_cfg.get("cabin_ambience") if amb_wet is not None else m_cfg.get("snow_wind", {})
    wind_tail_solo_sec = float((tail_src_cfg or {}).get("tail_solo_sec", 1.5))
    music_end = max(int(sr * 1.0), total_frames - int(sr * wind_tail_solo_sec))
    fade_n = min(music_end, int(sr * fade_sec))
    if fade_n > 0:
        curve = 0.5 * (1.0 + np.cos(np.linspace(0.0, math.pi, fade_n, dtype=np.float32)))
        master[:, music_end - fade_n:music_end] *= curve
    master[:, music_end:] = 0.0

    # 混入经木屋声场融合与智能闪避后的真实环境音（壁炉木火 + 非周期有机雪夜窗风）
    if amb_wet is not None:
        # 经过轻微模拟暖润再合入母带，使壁炉与音乐质地完全一致
        amb_glued = apply_warm_tape_saturation(amb_wet, drive=0.08)
        master = (master + amb_glued).astype(np.float32)
        print(
            f"  [Ambience]  src={amb_info['fireplace_source']} + organic_wind | "
            f"intro={amb_info['intro_rms_db']:6.2f} | mid={amb_info['mid_rms_db']:6.2f} | outro={amb_info['outro_rms_db']:6.2f} dBFS",
            flush=True,
        )
    else:
        wind_cfg = m_cfg.get("snow_wind", {})
        if wind_cfg.get("enabled", False):
            wind = generate_snow_night_wind(
                total_frames,
                sr=sr,
                intro_db=float(wind_cfg.get("intro_db", -30.5)),
                mid_db=float(wind_cfg.get("mid_db", -38.5)),
                outro_db=float(wind_cfg.get("outro_db", -31.0)),
                intro_hold_sec=float(wind_cfg.get("intro_hold_sec", 4.2)),
                intro_settle_sec=float(wind_cfg.get("intro_settle_sec", 8.5)),
                outro_rise_sec=float(wind_cfg.get("outro_rise_sec", 9.5)),
                fade_in_sec=float(wind_cfg.get("fade_in_sec", 0.3)),
                fade_out_sec=float(wind_cfg.get("fade_out_sec", 2.0)),
            )
            master = (master + wind).astype(np.float32)
            w_intro = audio_stats(wind[:, :int(sr * 4.0)], sr, compute_lufs=False)
            w_mid = audio_stats(wind[:, int(sr * 20.0):int(sr * 40.0)], sr, compute_lufs=False)
            w_end = audio_stats(wind[:, -int(sr * 6.0):-int(sr * 2.0)], sr, compute_lufs=False)
            print(
                f"  [Ambience]     snow_night_wind intro={w_intro['rms_db']:6.2f} | mid={w_mid['rms_db']:6.2f} | outro={w_end['rms_db']:6.2f} dBFS",
                flush=True,
            )

    master, max_gr_db = apply_transparent_limiter(
        master, sr, ceiling_db=true_peak_db, lookahead_ms=5.0, release_ms=95.0
    )
    out_path = master_dir / f"{song_id}_mix.wav"
    tmp_path = master_dir / f"{song_id}_mix.tmp.wav"
    sf.write(str(tmp_path), master.T, sr, subtype="PCM_16")
    try:
        os.replace(tmp_path, out_path)
    except PermissionError:
        # Windows 播放器正占用原文件时，自动另存为单独的副本避免覆盖失败
        idx = 2
        while (master_dir / f"{song_id}_mix_copy{idx}.wav").exists():
            idx += 1
        out_path = master_dir / f"{song_id}_mix_copy{idx}.wav"
        os.replace(tmp_path, out_path)
        print(f"  [INFO] 原文件正被系统播放器占用，已自动输出至新文件: {out_path.name}", flush=True)

    # 同步导出 320 kbps 高品质 CBR 立体声 MP3 成品（使用 soundfile 内置 LAME 编码，零外部依赖）
    mp3_path = master_dir / f"{song_id}_final.mp3"
    mp3_tmp = master_dir / f"{song_id}_final.tmp.mp3"
    sf.write(
        str(mp3_tmp),
        master.T,
        sr,
        format="MP3",
        subtype="MPEG_LAYER_III",
        bitrate_mode="CONSTANT",
        compression_level=0.0,
    )
    try:
        os.replace(mp3_tmp, mp3_path)
    except PermissionError:
        idx = 2
        while (master_dir / f"{song_id}_final_copy{idx}.mp3").exists():
            idx += 1
        mp3_path = master_dir / f"{song_id}_final_copy{idx}.mp3"
        os.replace(mp3_tmp, mp3_path)

    final_st = audio_stats(master, sr, compute_lufs=True)
    elapsed = time.time() - t0
    mp3_mb = mp3_path.stat().st_size / (1024 * 1024)
    print(f"\n  [Master WAV]   {out_path}", flush=True)
    print(f"  [Master MP3]   {mp3_path} ({mp3_mb:.2f} MB, 320 kbps CBR Stereo)", flush=True)
    print(f"                 Duration={total_frames / sr:.2f}s @ {sr}Hz ({elapsed:.1f}s)", flush=True)
    print(
        f"                 LUFS={final_st['lufs']:.2f} (target {target_lufs}) | Peak={final_st['peak_db']:.2f} dBFS | "
        f"RMS={final_st['rms_db']:.2f} dBFS | Limiter MaxGR={max_gr_db:.2f} dB",
        flush=True,
    )


if __name__ == "__main__":
    sid = sys.argv[1] if len(sys.argv) > 1 else "jingle_bell_rock"
    mix_song(sid)
