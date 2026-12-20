"""为 WarmJazz 生成独立渲染补丁，保留原始音源和其他音区的立体声。"""
from pathlib import Path
import os
import shutil
import sys

import numpy as np
import soundfile as sf


def relative(src: Path, base: Path) -> str:
    return Path(os.path.relpath(src, base)).as_posix()


def prepare(patch: Path, dest: Path) -> None:
    samples = patch.parent / "Samples"
    out = dest.parent
    data = out / "Data"
    shutil.copytree(patch.parent / "Data", data, dirs_exist_ok=True)
    # B4/C5/C#5 共用 C5 的 16 个力度层。其左声道比右声道早约 40 个采样点。
    # 保留少许时差与原有左右电平差，略收增益以衔接相邻琴键。
    for i in range(1, 17):
        y, sr = sf.read(samples / f"C5v{i}.ogg", dtype="float32")
        delay = round(sr * 0.00078)
        y[delay:, 0] = y[:-delay, 0].copy()
        y[:delay, 0] = 0
        sf.write(out / f"C5v{i}.wav", y * np.float32(10 ** (-1.5 / 20)), sr, subtype="FLOAT")

    # SFZ 的 include 相对于主补丁，sample 路径相对于 default_path。
    region = data / "region.txt"
    text = region.read_text(encoding="utf-8")
    if "sample=C5$VEL.$EXT" not in text:
        raise ValueError("未找到 Salamander C5 采样映射")
    region.write_text(text.replace("sample=C5$VEL.$EXT",
                                   f"sample={relative(out, samples)}/C5$VEL.wav"), encoding="utf-8")
    text = patch.read_text(encoding="utf-8")
    dest.write_text(text.replace("default_path=Samples/",
                                 f"default_path={relative(samples, out)}/"), encoding="utf-8")


if __name__ == "__main__":
    prepare(Path(sys.argv[1]), Path(sys.argv[2]))
