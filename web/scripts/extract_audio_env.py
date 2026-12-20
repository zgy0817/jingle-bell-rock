import json
import os
import sys
from pathlib import Path
import numpy as np
import soundfile as sf
import pyloudnorm as pyln

pkg_root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(pkg_root / "src" / "mix"))
from true_peak import true_peak_envelope
output = pkg_root / "Reproduced" if "--reproduced" in sys.argv else pkg_root
tmp_json = output / "web" / "data" / "_tmp_song.json"
mp3_path = output / "Jingle_Bell_Rock_Final.mp3"
out_js = output / "web" / "data" / "song_data.js"

with open(tmp_json, "r", encoding="utf-8") as f:
    data = json.load(f)

audio, sr = sf.read(mp3_path, always_2d=True)
mono = audio.mean(axis=1).astype(np.float32)
dur = len(mono) / sr
data["meta"]["durationSec"] = round(dur, 2)
data["meta"]["stats"].update(
    lufs=round(float(pyln.Meter(sr).integrated_loudness(audio)), 2),
    peakDbfs=round(float(20 * np.log10(max(np.max(np.abs(audio)), 1e-12))), 2),
    truePeakDbtp=round(float(20 * np.log10(max(np.max(true_peak_envelope(audio.T)), 1e-12))), 2),
    sampleRate=sr,
)

# 1. 240-bar waveform peaks for interactive progress scrubber
n_wave = 240
chunk = len(mono) / n_wave
waveform = []
for i in range(n_wave):
    a = int(i * chunk)
    b = max(a + 1, int((i + 1) * chunk))
    rms = float(np.sqrt(np.mean(mono[a:b] ** 2)))
    pk = float(np.max(np.abs(mono[a:b])))
    val = min(1.0, (rms * 2.4 + pk * 0.55))
    waveform.append(round(val, 3))

# 2. 20 fps multi-band energy envelope (low/mid/high) for fire glow, snow wind & sparkle sync
fps = 20
hop = int(sr / fps)
n_frames = int(len(mono) / hop)
win = np.hanning(2048).astype(np.float32)
freqs = np.fft.rfftfreq(2048, 1.0 / sr)
lo_mask = (freqs >= 35) & (freqs < 260)
mid_mask = (freqs >= 260) & (freqs < 2800)
hi_mask = (freqs >= 2800) & (freqs < 14000)

env_lo, env_mid, env_hi = [], [], []
for i in range(n_frames):
    c = i * hop
    seg = mono[c : c + 2048]
    if len(seg) < 2048:
        seg = np.pad(seg, (0, 2048 - len(seg)))
    spec = np.abs(np.fft.rfft(seg * win))
    env_lo.append(float(np.mean(spec[lo_mask])))
    env_mid.append(float(np.mean(spec[mid_mask])))
    env_hi.append(float(np.mean(spec[hi_mask])))

def norm_quant(arr):
    a = np.array(arr, dtype=np.float32)
    p98 = float(np.percentile(a, 98.5)) + 1e-9
    a = np.clip(a / p98, 0.0, 1.0)
    # 0..100 integer quantization keeps file ultra-compact!
    return [int(round(v * 100)) for v in a]

data["audio"] = {
    "fps": fps,
    "waveform": waveform,
    "lo": norm_quant(env_lo),
    "mid": norm_quant(env_mid),
    "hi": norm_quant(env_hi),
}

with open(out_js, "w", encoding="utf-8") as f:
    f.write("// Auto-generated synchronized song timeline & multi-band audio envelope for Jingle Bell Rock MV\n")
    f.write("window.SONG_DATA = ")
    json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    f.write(";\n")

os.remove(tmp_json)
size_kb = os.path.getsize(out_js) / 1024
print(f"Generated {out_js} ({size_kb:.1f} KB), frames={n_frames}, dur={dur:.2f}s")
