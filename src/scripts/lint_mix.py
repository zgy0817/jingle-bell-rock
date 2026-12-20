"""
声学与母带验收 Lint（ITU-R BS.1770-4 LUFS / 峰值 / 相位相关性 / DC / 5 频段频谱 / 尾音静音检测）
用法：
  python scripts/lint_mix.py [音频路径]
默认优先验收 build/jingle_bell_rock/master/jingle_bell_rock_mix.wav，若不存在则自动回退至 mv/assets/jingle_bell_rock_final.mp3。
"""

import math
import sys
from pathlib import Path
import numpy as np
import soundfile as sf
import pyloudnorm as pyln

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "mix"))
from true_peak import true_peak_envelope


def db(x: float) -> float:
    return 20.0 * math.log10(max(float(x), 1e-12))


def analyze_bands(data: np.ndarray, sr: int) -> dict:
    mono = np.mean(data, axis=1)
    freqs = np.fft.rfftfreq(len(mono), 1.0 / sr)
    mag2 = np.abs(np.fft.rfft(mono)) ** 2
    total = float(np.sum(mag2)) + 1e-18
    bands = [
        ("Low <200Hz", 20, 200),
        ("Warm 200-600Hz", 200, 600),
        ("Mid 600-2.5kHz", 600, 2500),
        ("Pres 2.5-7kHz", 2500, 7000),
        ("Air 7-16kHz", 7000, 16000),
    ]
    return {
        name: 100.0 * float(np.sum(mag2[(freqs >= lo) & (freqs < hi)])) / total
        for name, lo, hi in bands
    }


def main():
    if len(sys.argv) > 1:
        target = Path(sys.argv[1])
    else:
        candidates = [
            ROOT / "build" / "jingle_bell_rock" / "master" / "jingle_bell_rock_mix.wav",
            ROOT / "mv" / "assets" / "jingle_bell_rock_final.mp3",
            ROOT.parent / "Jingle_Bell_Rock_Final.mp3",
        ]
        target = next((p for p in candidates if p.exists()), candidates[0])

    if not target.exists():
        raise FileNotFoundError(f"找不到待检音频文件: {target}")

    data, sr = sf.read(str(target), dtype="float64", always_2d=True)
    peak = float(np.max(np.abs(data)))
    true_peak = float(np.max(true_peak_envelope(data.T)))
    rms = float(np.sqrt(np.mean(data ** 2)))
    lufs = float(pyln.Meter(sr).integrated_loudness(data))
    dc = float(np.max(np.abs(np.mean(data, axis=0))))
    corr = float(np.corrcoef(data[:, 0], data[:, 1])[0, 1]) if data.shape[1] >= 2 else 1.0
    tail100 = float(np.sqrt(np.mean(data[-int(sr * 0.1):] ** 2)))
    bands = analyze_bands(data, sr)

    print(f"=== Audio Mix Lint: {target.name} ({len(data)/sr:.2f}s @ {sr}Hz) ===")
    print(f"  True peak (4x)={db(true_peak):.2f} dBTP")
    print(f"  LUFS={lufs:.2f} | Peak={db(peak):.2f} dBFS | RMS={db(rms):.2f} dBFS | Corr={corr:+.3f} | DC={dc:.2e} | Tail100ms={db(tail100):.2f} dBFS")
    print("  Spectrum:", " | ".join(f"{k}={v:.1f}%" for k, v in bands.items()))


if __name__ == "__main__":
    main()
