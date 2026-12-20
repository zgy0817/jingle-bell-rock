# Jingle Bell Rock · 制作素材与第三方组件

本包收录《Jingle Bell Rock》的钢琴与鼓组改编、演奏 MIDI、渲染程序、成品音频与展示网页。以下署名及许可信息分别对应所列素材和组件。原曲和改编录音的使用授权需单独确认。

## 音源与录音

| 素材 | 来源与署名 | 本工程的使用方式 |
| --- | --- | --- |
| [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3) | Alexander Holm，Markus Fiedler 调音，kinwie 整理 SFZ 映射 · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 使用 [StudioRack Compact 版](https://github.com/studiorack/salamander-grand-piano/releases/tag/v3.0.0)。Bright 与 WarmJazz 修改包络、滤波及共鸣，渲染时另做 C5 采样组的立体声对齐。 |
| [Salamander Drumkit](https://rytmenpinne.wordpress.com/sounds-and-such/salamander-drumkit/) | Alexander Holm（Rytmenpinne），kinwie 整理 SFZ 映射 · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | 使用 [StudioRack Compact 版](https://github.com/studiorack/salamander-drumkit/releases/tag/v1.0.0)。基于原映射修改采样路径、包络及滤波。修改后的鼓组 SFZ 补丁沿用 CC BY-SA 3.0。 |
| [Dry grass burning in open fireplace](https://commons.wikimedia.org/wiki/File:Dry_grass_burning_in_open_fireplace.ogg) | ezwa · PDSounds #303 · Wikimedia Commons，Public Domain | 原始录音随包收录于 `src/assets/ambience/`，混音时分段、交叉淡化并送入木屋空间混响。 |

钢琴及鼓组采样库由启动器下载。各自的原始说明与许可文件可在安装后的 `src/assets/sfz/` 下查阅。

## 渲染与混音

- [sfizz](https://github.com/sfztools/sfizz) 渲染 SFZ 分轨。
- [Tokyo Dawn Records](https://www.tokyodawn.net/tokyo-dawn-labs/) 的 Nova、Kotelnikov、Molotok 负责均衡与压缩。
- [Dragonfly Reverb](https://github.com/michaelwillis/dragonfly-reverb) 的 Early Reflections、Room Reverb 与 [TAL-Reverb-4](https://tal-software.com/products/tal-reverb-4) 负责空间混响。
- [Node.js](https://nodejs.org/)、[Python](https://www.python.org/) 及 Python 依赖由启动器准备。版本见 `src/requirements-win64.txt` 和 `src/requirements.txt`。

Windows 渲染器、音源库与 VST3 插件通过各项目的下载地址获取。发布 ZIP 不含这些第三方程序和采样库。

## 网页组件

[Three.js r147](https://github.com/mrdoob/three.js/tree/r147) · `web/vendor/three.min.js`

MIT License

Copyright © 2010–2022 Three.js Authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions.

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
