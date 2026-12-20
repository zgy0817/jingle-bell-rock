"""用四倍插值检测采样间峰值。输入按声道、采样点排列。"""
import numpy as np
from scipy.signal import firwin, resample_poly


def true_peak_envelope(audio: np.ndarray) -> np.ndarray:
    factor, pad = 4, 32
    kernel = firwin(2 * factor * pad + 1, 1 / factor, window=("kaiser", 8.6))
    n = audio.shape[1]
    envelope = np.empty(n, dtype=np.float64)
    # 两端各留一个滤波器半长，块边缘的瞬态也能完整插值。
    block = 131072
    for i in range(0, n, block):
        end = min(i + block, n)
        start = max(0, i - pad)
        up = resample_poly(audio[:, start:end + pad], factor, 1, axis=1, window=kernel)
        up = up[:, (i - start) * factor:(end - start) * factor]
        envelope[i:end] = np.max(np.abs(up.reshape(len(audio), -1, factor)), axis=(0, 2))
    return envelope
