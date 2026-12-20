# Jingle Bell Rock · 暖冬圣诞爵士（零 DAW 代码编曲成品包）

一首不打开任何 DAW、纯靠 **Agentic AI + 代码 + 免费工具链** 完成的暖冬圣诞爵士（D 大调 · 132 BPM · Swing 0.64 · 81 小节 · 2:31）。

## 🎬 直接打开（完整解压后即可离线试听）

| 入口文件 | 说明 |
| :--- | :--- |
| [`Jingle_Bell_Rock_Final.mp3`](Jingle_Bell_Rock_Final.mp3) | **成品音频**（48 kHz · 320 kbps · −15.18 LUFS · 解码真峰值 −1.29 dBTP） |
| [`index.html`](index.html) | **3D 暖冬圣诞 MV**（离线 Three.js 壁炉木屋、实时 61 键 MIDI 钢琴与 7 件鼓联动） |
| [`breakdown.html`](breakdown.html) | **5 章交互式技术拆解**（音源/VST3 选型、和声与加花、10 段鼓 Loop、人性化算法、混音与 Music Lint） |

**Windows 10/11 x64 一键复刻**　完整解压到可写目录，双击 [`reproduce.cmd`](reproduce.cmd)。首次需要联网，完成后在同级 `Reproduced` 目录打开 MP3、WAV 或 `index.html`。根目录的成品、网页和演奏 MIDI 保持不变。

---

## 混音与试听

[第 4.3 节的三个试听片段](breakdown.html#ch4-3)可直接定位到轻奏、强奏和第二遍主题。钢琴共 1,575 个音符。第 51–54 小节可以听到鼓组如何从独奏尾声过渡到第二遍主题。

| 时间 | 听什么 | 工程设置 |
| --- | --- | --- |
| 0:07 | 琴槌和低音能否分开听清 | 215 Hz 琴身共鸣保留。260–720 Hz 堆积时最多收 2.4 dB，1.35–4.65 kHz 的轻奏起音获得更多增益。 |
| 1:29 | 从独奏回到第二遍主题 | 吊镲留尾，第 52 小节深色 Ride 接拍，托住第 53 小节的单音主题。第 54 小节换亮 Ride，钢琴开始叠双音。鼓总线在 92.10–98.15 秒内最多推高 4.1 dB。音乐推子单独控制过门，给第二次副歌留出空间。 |
| 1:55 | 高八度的亮度与延音 | 强奏时减少触键增益。2.7–5.4 kHz 最多衰减 2.7 dB，起音 3 ms、释放 92 ms。 |

钢琴压缩后，[`dynamics.py`](src/mix/dynamics.py) 每 3 ms 检测双声道频带能量并平滑插值。房间预延迟为 27 ms，钢琴触键让房间返回最多降低 2.2 dB。鼓总线先独立控制齐击峰值。乐器与风声、炉火合并后再做 4 倍过采样真峰值限幅。

第 53–54、55–58、59–60、61–66 小节的解码 MP3 分段积分响度依次为 **−16.52、−15.53、−13.89、−13.32 LUFS**。按 132 BPM 的小节边界切片，逐段用 pyloudnorm 测量。全曲 151.56 秒，WAV 母带真峰值 −1.50 dBTP。

## 📂 极简目录结构

```text
.
├── Jingle_Bell_Rock_Final.mp3   # 🎵 成品音乐（与展示页共用，不重复占空间）
├── index.html                   # 🎬 3D 暖冬圣诞 MV 展示页
├── breakdown.html               # 📖 5 章交互式制作拆解页
├── reproduce.cmd                # 🚀 Windows x64 双击复刻
├── reproduce.sh                 # 🚀 Git Bash / Linux 复刻入口
├── CREDITS.md                   #   采样、插件与网页组件来源
├── web/                         # 展示页前端资源（styles / js / data / vendor）
└── src/                         # 完整音乐工程源码与乐谱
    ├── songs/jingle_bell_rock/  #   melody.mjs（旋律与加花谱）/ score.mjs（总谱）/ mix.yaml（混音台）
    ├── midi/                    #   成品演奏 MIDI（full.mid / piano.mid / drums.mid）
    ├── arrange/                 #   和声、Swing、钢琴/鼓生成器、Rubato 与钢琴家/鼓手人性化引擎
    ├── render/                  #   SFZ 离线分轨渲染器
    ├── mix/                     #   VST3 混音、动态均衡、推子自动化、雪夜风声与真峰值检测
    ├── config/                  #   插件注册表、鼓键位映射、WarmJazz / Bright 音色补丁（sfz_patches/）
    ├── assets/manifest.yaml     #   免费音源与 VST3 官方下载清单（体积大不打包，自动拉取）
    ├── scripts/                 #   build_song.mjs / setup_assets.mjs / lint_midi.mjs / lint_mix.py
    ├── requirements.txt         #   Linux 混音与声学验收依赖
    └── requirements-win64.txt   #   Windows x64 复现环境版本与校验值
```

---

## 🚀 一键从源码复现音乐

### Windows 10/11 x64

1. 先将 ZIP 完整解压。建议使用较短的目录，例如 `D:\Music\Jingle_Bell_Rock`，预留约 3 GB 空间。
2. 双击 `reproduce.cmd`，等窗口显示“复刻完成”。无需手动安装 DAW、Git 或全局插件。启动器优先使用本机兼容的 Node.js 和 Python。缺少时自动下载便携版 Node.js 24.14.0、Python 3.14.3，保存在工程内。
3. 在 `Reproduced` 收听新母带，或打开其中的 `index.html` 和 `breakdown.html`。下次运行会更新这个目录和构建缓存，如需保留上次的输出，可先复制一份。

首次运行会准备 Python 混音依赖、sfizz、两套 Salamander 音源和 6 个 VST3。首次下载量约 250–310 MB，具体取决于本机已有环境。网络中断后可直接重新运行，已通过校验的资源会复用。缓存位于 `src/.runtime`、`src/.venv` 和 `src/assets`。

| 输出 | 内容 |
| --- | --- |
| `Reproduced/Jingle_Bell_Rock_Final.mp3` | 48 kHz · 320 kbps 立体声成品 |
| `Reproduced/Jingle_Bell_Rock_Final.wav` | 48 kHz 无损母带 |
| `Reproduced/MIDI/` | 总谱、钢琴、整鼓与 7 条分件鼓 MIDI |
| `Reproduced/index.html` | 跟随新母带重新生成的波形、频带包络和 MV |
| `src/build/jingle_bell_rock/` | 编曲 MIDI、干声、湿声与母带中间文件 |

### 快捷模式

在解压目录打开 PowerShell 运行。修改音符、力度或踏板后，请使用完整复刻模式。

```powershell
.\reproduce.cmd                # 完整复刻
.\reproduce.cmd --midi-only    # 仅生成 MIDI 并检查演奏，不下载音源、插件和 Python
.\reproduce.cmd --fast-mix     # 完整运行一次后，复用已有干声重新混音
```

### Git Bash 与 Linux

```bash
bash reproduce.sh
bash reproduce.sh --midi-only
bash reproduce.sh --fast-mix
```

Windows Git Bash 使用同一个 Windows 入口。Linux 需要 64 位 Node.js 18+、Python 3.10+（含 venv）、curl 或 wget。缺少 `sfizz_render` 时脚本会尝试通过系统包管理器安装，可能需要管理员权限。Linux 使用原生 Dragonfly / TAL 混响，缺少 TDR 插件时由内置 DSP 代替，音色与 Windows 参考版可能有差异。

### 如何核对结果

发布版为 81 小节、1,575 个钢琴音符、1,061 次鼓击、152 条 CC64 事件，总长 151.56 秒。固定种子复现演奏 MIDI。第 18、81 小节共 5 处加花叠音提示详见[技术拆解 1.4](breakdown.html#ch1-4)。

Windows x64 解压复刻实测 WAV 为 −15.18 LUFS、−1.50 dBTP。部分鼓件在同一力度层轮换采样，重新渲染时波形与 MP3 真峰值可能略有变化。技术拆解里的实测表对应根目录的发布母带。本次复刻的数值见窗口末尾的两组 `Audio Mix Lint`。

### 运行遇到问题

- 若提示网络错误，请检查能否访问 Node.js、NuGet、PyPI、GitHub 和插件官网下载地址。若提示 SHA-256 不匹配，请核对下载文件版本，脚本会停止使用未通过校验的文件。
- 若提示文件被占用，关闭正在播放复刻版的播放器后重试。路径过长时改用较短的解压目录。
- 手动准备音源时，下载地址见 [`src/assets/manifest.yaml`](src/assets/manifest.yaml)，压缩包文件名和校验值见 [`download.mjs`](src/scripts/download.mjs)。将对应的原始归档放入 `src/assets/_downloads` 后重新运行。

音源与第三方组件的来源见 [CREDITS.md](CREDITS.md)。
