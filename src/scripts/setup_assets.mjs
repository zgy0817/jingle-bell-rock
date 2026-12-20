/**
 * 跨平台一键拉取免费音源、sfizz 渲染器与 VST3 插件脚本（Windows & Linux 通用）
 *
 * - Windows x64：自动下载 sfizz 1.2.3 + 2 个 Salamander SFZ + 6 个免费 VST3 插件 + Bright 音色补丁
 * - Linux x86_64：自动检测系统 sfizz_render + 下载 2 个 Salamander SFZ + Linux 原生 Dragonfly/TAL VST3
 *   + Bright 音色补丁 + 自动把 SFZ 内部反斜杠 `\` 修正为 POSIX `/`（缺 TDR 原生插件时 mixer.py 自动等效回退）
 *
 * 用法：
 *   node scripts/setup_assets.mjs            # 自动下载缺失项 + 安装补丁 + 校验
 *   node scripts/setup_assets.mjs --check    # 仅检查当前环境是否齐全（不联网）
 *   node scripts/setup_assets.mjs --patches  # 仅重打本地 SFZ Bright 补丁与路径修正
 */

import fs from "node:fs";
import { downloadFile } from "./download.mjs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const IS_WIN = process.platform === "win32";
const IS_LINUX = process.platform === "linux";

const args = new Set(process.argv.slice(2));
const checkOnly = args.has("--check");
const patchesOnly = args.has("--patches");

function findCommand(name) {
  try {
    const out = execFileSync(IS_WIN ? "where" : "which", [name], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split(/\r?\n/)[0]
      .trim();
    return out || null;
  } catch (_) {
    return null;
  }
}

function hasSfizz() {
  const localBin = path.join(ROOT, "assets", "bin", IS_WIN ? "sfizz_render.exe" : "sfizz_render");
  if (IS_WIN) return fs.existsSync(localBin) && fs.existsSync(path.join(ROOT, "assets/bin/sfizz.dll"));
  return fs.existsSync(localBin) || Boolean(findCommand("sfizz_render"));
}

// A cancelled copy can leave the SFZ header in place without its samples.
function hasLibrary(name, header, samples) {
  const base = path.join(ROOT, "assets/sfz", name);
  const dir = path.join(base, "Samples");
  return fs.existsSync(path.join(base, header)) && fs.existsSync(dir) &&
    fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith(".ogg")).length >= samples;
}

function findVst3Any(name) {
  const roots = [
    path.join(ROOT, "assets", "vst3"),
    path.join(process.env.HOME || process.env.USERPROFILE || "", ".vst3"),
    "/usr/lib/vst3",
    "/usr/local/lib/vst3",
  ];
  for (const r of roots) {
    if (r && fs.existsSync(path.join(r, `${name}.vst3`))) return true;
  }
  return false;
}

function copyRecursive(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src)) copyRecursive(path.join(src, e), path.join(dst, e));
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function findMatches(root, targetName) {
  const hits = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.name.toLowerCase() === targetName.toLowerCase()) hits.push(full);
      if (entry.isDirectory()) walk(full);
    }
  }
  walk(root);
  return hits;
}

function findDirContaining(root, filename) {
  const hits = findMatches(root, filename);
  return hits.length > 0 ? path.dirname(hits[0]) : null;
}

function copyFoundFile(tmpDir, name, dstPath) {
  const hits = findMatches(tmpDir, name).filter((p) => fs.statSync(p).isFile());
  if (!hits.length) throw new Error(`未在压缩包中找到文件: ${name}`);
  fs.mkdirSync(path.dirname(dstPath), { recursive: true });
  fs.copyFileSync(hits[0], dstPath);
}

function copyFoundEntry(tmpDir, name, dstPath, preferHint = "") {
  let hits = findMatches(tmpDir, name);
  if (!hits.length) throw new Error(`未在压缩包中找到插件: ${name}`);
  if (preferHint) {
    const preferred = hits.filter((p) => p.toLowerCase().includes(preferHint.toLowerCase()));
    if (preferred.length) hits = preferred;
  }
  hits.sort((a, b) => a.length - b.length);
  fs.rmSync(dstPath, { recursive: true, force: true });
  copyRecursive(hits[0], dstPath);
}

function extractArchive(archiveFile, outDir) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const lower = archiveFile.toLowerCase();

  if (lower.endsWith(".tar.xz") || lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) {
    execFileSync("tar", ["-xf", archiveFile, "-C", outDir], { stdio: "inherit" });
    return;
  }
  if (IS_WIN) {
    execFileSync("tar.exe", ["-xf", archiveFile, "-C", outDir], { stdio: "inherit" });
  } else if (findCommand("unzip")) {
    execFileSync("unzip", ["-oq", archiveFile, "-d", outDir], { stdio: "inherit" });
  } else {
    const py = findCommand("python3") || findCommand("python");
    if (!py) throw new Error("未找到 unzip 或 python3，无法解压 zip");
    execFileSync(py, ["-m", "zipfile", "-e", archiveFile, outDir], { stdio: "inherit" });
  }
}

function buildAssetList() {
  const list = [];

  if (IS_WIN) {
    list.push({
      id: "sfizz",
      label: "sfizz 1.2.3 CLI 渲染器 (Windows x64)",
      ext: ".zip",
      url: "https://github.com/sfztools/sfizz/releases/download/1.2.3/sfizz-1.2.3-win64.zip",
      isReady: () => hasSfizz(),
      install(tmpDir) {
        copyFoundFile(tmpDir, "sfizz_render.exe", path.join(ROOT, "assets/bin/sfizz_render.exe"));
        copyFoundFile(tmpDir, "sfizz.dll", path.join(ROOT, "assets/bin/sfizz.dll"));
      },
    });
  }

  // 平台无关：2 个核心开源 SFZ 真实采样音源
  list.push(
    {
      id: "salamander_grand_piano",
      label: "Salamander Grand Piano V3 (Compact OGG)",
      ext: ".zip",
      url: "https://github.com/studiorack/salamander-grand-piano/releases/download/v3.0.0/salamander-grand-piano-compact.zip",
      isReady: () => hasLibrary("salamander_grand_piano", "Salamander Grand Piano V3.sfz", 641),
      install(tmpDir) {
        const rootDir = findDirContaining(tmpDir, "Salamander Grand Piano V3.sfz");
        if (!rootDir) throw new Error("解压后未找到 Salamander Grand Piano V3.sfz");
        copyRecursive(rootDir, path.join(ROOT, "assets/sfz/salamander_grand_piano"));
      },
    },
    {
      id: "salamander_drumkit",
      label: "Salamander Drumkit (Compact OGG)",
      ext: ".zip",
      url: "https://github.com/studiorack/salamander-drumkit/releases/download/v1.0.0/salamander-drumkit-compact.zip",
      isReady: () => hasLibrary("salamander_drumkit", "kick.sfz", 536),
      install(tmpDir) {
        const rootDir = findDirContaining(tmpDir, "kick.sfz");
        if (!rootDir) throw new Error("解压后未找到 kick.sfz");
        copyRecursive(rootDir, path.join(ROOT, "assets/sfz/salamander_drumkit"));
      },
    },
    {
      id: "fireplace_crackle_pd",
      label: "Public Domain Open Fireplace Field Recording (Wikimedia / PDSounds #303)",
      ext: ".ogg",
      directFile: true,
      optional: true,
      url: "https://upload.wikimedia.org/wikipedia/commons/d/d8/Dry_grass_burning_in_open_fireplace.ogg",
      isReady: () => fs.existsSync(path.join(ROOT, "assets/ambience/fireplace_crackle_pd.ogg")),
      install(downloadedFile) {
        const dst = path.join(ROOT, "assets/ambience/fireplace_crackle_pd.ogg");
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(downloadedFile, dst);
      },
    }
  );

  // 原生免费 VST3 插件（按 OS 选择官方直链）
  if (IS_WIN) {
    list.push(
      {
        id: "tdr_nova",
        label: "TDR Nova (动态 EQ VST3)",
        ext: ".zip",
        url: "https://www.tokyodawn.net/labs/Nova/2.2.3/TDR%20Nova%20(no%20installer).zip",
        isReady: () => findVst3Any("TDR Nova"),
        install(tmpDir) {
          copyFoundEntry(tmpDir, "TDR Nova.vst3", path.join(ROOT, "assets/vst3/TDR Nova.vst3"), "x64");
        },
      },
      {
        id: "tdr_kotelnikov",
        label: "TDR Kotelnikov (透明压缩 VST3)",
        ext: ".zip",
        url: "https://www.tokyodawn.net/labs/Kotelnikov/1.6.7/TDR%20Kotelnikov%20(no%20installer).zip",
        isReady: () => findVst3Any("TDR Kotelnikov"),
        install(tmpDir) {
          copyFoundEntry(tmpDir, "TDR Kotelnikov.vst3", path.join(ROOT, "assets/vst3/TDR Kotelnikov.vst3"), "x64");
        },
      },
      {
        id: "tdr_molotok",
        label: "TDR Molotok (染色压缩 VST3)",
        ext: ".zip",
        url: "https://www.tokyodawn.net/labs/Molotok/1.0.7/TDR%20Molotok%20(no%20installer).zip",
        isReady: () => findVst3Any("TDR Molotok"),
        install(tmpDir) {
          copyFoundEntry(tmpDir, "TDR Molotok.vst3", path.join(ROOT, "assets/vst3/TDR Molotok.vst3"), "x64");
        },
      },
      {
        id: "dragonfly_reverb",
        label: "Dragonfly Early Reflections & Room Reverb (Windows VST3)",
        ext: ".zip",
        url: "https://github.com/michaelwillis/dragonfly-reverb/releases/download/3.2.10/dragonfly-reverb-3.2.10-win64.zip",
        isReady: () => findVst3Any("DragonflyEarlyReflections") && findVst3Any("DragonflyRoomReverb"),
        install(tmpDir) {
          copyFoundEntry(tmpDir, "DragonflyEarlyReflections.vst3", path.join(ROOT, "assets/vst3/DragonflyEarlyReflections.vst3"));
          copyFoundEntry(tmpDir, "DragonflyRoomReverb.vst3", path.join(ROOT, "assets/vst3/DragonflyRoomReverb.vst3"));
        },
      },
      {
        id: "tal_reverb_4",
        label: "TAL-Reverb-4 (Windows VST3)",
        ext: ".zip",
        url: "https://tal-software.com/downloads/plugins/install_TAL-Reverb-4.zip",
        isReady: () => findVst3Any("TAL-Reverb-4"),
        install(tmpDir) {
          copyFoundEntry(tmpDir, "TAL-Reverb-4.vst3", path.join(ROOT, "assets/vst3/TAL-Reverb-4.vst3"));
        },
      }
    );
  } else if (IS_LINUX) {
    const archMap = { x64: "x86_64", arm64: "arm64" };
    const dfArch = archMap[process.arch] || "x86_64";
    list.push(
      {
        id: "dragonfly_reverb",
        label: `Dragonfly Early Reflections & Room Reverb (Linux ${dfArch} VST3)`,
        ext: ".tar.xz",
        url: `https://github.com/michaelwillis/dragonfly-reverb/releases/download/3.2.10/dragonfly-reverb-3.2.10-linux-${dfArch}.tar.xz`,
        isReady: () => findVst3Any("DragonflyEarlyReflections") && findVst3Any("DragonflyRoomReverb"),
        install(tmpDir) {
          copyFoundEntry(tmpDir, "DragonflyEarlyReflections.vst3", path.join(ROOT, "assets/vst3/DragonflyEarlyReflections.vst3"));
          copyFoundEntry(tmpDir, "DragonflyRoomReverb.vst3", path.join(ROOT, "assets/vst3/DragonflyRoomReverb.vst3"));
        },
      },
      {
        id: "tal_reverb_4",
        label: "TAL-Reverb-4 (Linux x64 VST3)",
        ext: ".zip",
        url: "https://tal-software.com/downloads/plugins/TAL-Reverb-4_64_linux.zip",
        isReady: () => findVst3Any("TAL-Reverb-4"),
        install(tmpDir) {
          copyFoundEntry(tmpDir, "TAL-Reverb-4.vst3", path.join(ROOT, "assets/vst3/TAL-Reverb-4.vst3"));
        },
      }
    );
  }

  return list;
}

function normalizePosixSfzPaths(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "Samples") normalizePosixSfzPaths(full);
    } else if (entry.name.toLowerCase().endsWith(".sfz") || entry.name.toLowerCase().endsWith(".txt")) {
      const raw = fs.readFileSync(full, "utf8");
      const fixed = raw
        .replace(/default_path=OH[\\/]/g, "default_path=Samples/")
        .replace(/default_path=Samples\\/g, "default_path=Samples/")
        .replace(/sample=Samples\\/g, "sample=Samples/");
      if (fixed !== raw) fs.writeFileSync(full, fixed, "utf8");
    }
  }
}

function applyLocalSfzPatches() {
  const patches = [
    [
      "config/sfz_patches/Salamander Grand Piano Bright.sfz",
      "assets/sfz/salamander_grand_piano/Salamander Grand Piano Bright.sfz",
    ],
    [
      "config/sfz_patches/Salamander Grand Piano WarmJazz.sfz",
      "assets/sfz/salamander_grand_piano/Salamander Grand Piano WarmJazz.sfz",
    ],
    [
      "config/sfz_patches/Salamander Drumkit Bright.sfz",
      "assets/sfz/salamander_drumkit/Salamander Drumkit Bright.sfz",
    ],
  ];
  for (const [srcRel, dstRel] of patches) {
    const src = path.join(ROOT, srcRel);
    const dst = path.join(ROOT, dstRel);
    if (fs.existsSync(src) && fs.existsSync(path.dirname(dst))) {
      fs.copyFileSync(src, dst);
      console.log(`  [Patch OK] ${dstRel}`);
    }
  }

  // 生成 7 条带爵士 ADSR 包络与力度滤波器（fil_veltrack）的分件鼓组 SFZ（kick_jazz.sfz 等）
  const drumDir = path.join(ROOT, "assets/sfz/salamander_drumkit");
  const jazzDrumHeaders = {
    "kick.sfz": [
      "kick_jazz.sfz",
      "<global>\nampeg_attack=0.002 ampeg_hold=0.08 ampeg_decay=0.58 ampeg_sustain=0\nfil_type=lpf_2p cutoff=2600 fil_veltrack=2400\n",
    ],
    "snare.sfz": [
      "snare_jazz.sfz",
      "<global>\nampeg_attack=0.0015 ampeg_vel2attack=-0.001 ampeg_decay=0.72 ampeg_sustain=0\nfil_type=lpf_2p cutoff=5400 fil_veltrack=2800\n",
    ],
    "hihat.sfz": [
      "hihat_jazz.sfz",
      "<global>\nampeg_attack=0.002\nfil_type=lpf_2p cutoff=7600 fil_veltrack=2400\n",
    ],
    "ride.sfz": [
      "ride_jazz.sfz",
      "<global>\nampeg_attack=0.003 ampeg_vel2attack=-0.002\nfil_type=lpf_2p cutoff=6600 fil_veltrack=2600\neq1_freq=4200 eq1_bw=1.4 eq1_gain=-1.5\n",
    ],
    "hitom.sfz": [
      "hitom_jazz.sfz",
      "<global>\nampeg_attack=0.002 ampeg_hold=0.06 ampeg_decay=0.64 ampeg_sustain=0\nfil_type=lpf_2p cutoff=3600 fil_veltrack=2400\n",
    ],
    "lotom.sfz": [
      "lotom_jazz.sfz",
      "<global>\nampeg_attack=0.002 ampeg_hold=0.07 ampeg_decay=0.80 ampeg_sustain=0\nfil_type=lpf_2p cutoff=3200 fil_veltrack=2400\n",
    ],
    "crashesFX.sfz": [
      "crashes_jazz.sfz",
      "<global>\nampeg_attack=0.006\nfil_type=lpf_2p cutoff=7800 fil_veltrack=2200\n",
    ],
  };
  for (const [srcName, [dstName, header]] of Object.entries(jazzDrumHeaders)) {
    const srcPath = path.join(drumDir, srcName);
    const dstPath = path.join(drumDir, dstName);
    if (fs.existsSync(srcPath)) {
      const body = fs.readFileSync(srcPath, "utf8");
      fs.writeFileSync(dstPath, `// Auto-patched Warm Jazz ADSR & Velocity Filter\n${header}\n${body}`, "utf8");
    }
  }
  if (fs.existsSync(path.join(drumDir, "snare_jazz.sfz"))) {
    console.log("  [Patch OK] Generated 7 Jazz ADSR drum piece SFZs (*_jazz.sfz)");
  }

  // 修复官方 Salamander Drumkit.sfz 的 default_path，并在 Linux/macOS 下把 `\` 统一为 `/`
  if (!IS_WIN) {
    normalizePosixSfzPaths(drumDir);
    normalizePosixSfzPaths(path.join(ROOT, "assets/sfz/salamander_grand_piano"));
    console.log("  [Patch OK] Normalized SFZ sample paths to POSIX '/'");
  } else {
    const drumSfz = path.join(drumDir, "Salamander Drumkit.sfz");
    if (fs.existsSync(drumSfz)) {
      const raw = fs.readFileSync(drumSfz, "utf8");
      if (raw.includes("default_path=OH\\")) {
        fs.writeFileSync(drumSfz, raw.replace(/default_path=OH\\/g, "default_path=Samples\\"), "utf8");
        console.log("  [Patch OK] Fixed default_path=Samples\\ in Salamander Drumkit.sfz");
      }
    }
  }
}

function printStatus() {
  const checks = [
    ["sfizz 渲染器", () => hasSfizz(), true],
    ["钢琴 Bright 预设", () => fs.existsSync(path.join(ROOT, "assets/sfz/salamander_grand_piano/Salamander Grand Piano Bright.sfz")), true],
    ["钢琴 WarmJazz 预设", () => fs.existsSync(path.join(ROOT, "assets/sfz/salamander_grand_piano/Salamander Grand Piano WarmJazz.sfz")), true],
    ["壁炉实录环境音 (PD)", () => fs.existsSync(path.join(ROOT, "assets/ambience/fireplace_crackle_pd.ogg")), false],
    ["鼓组 7 件 WarmJazz SFZ", () => ["kick", "snare", "hihat", "ride", "hitom", "lotom", "crashes"]
      .every(k => fs.existsSync(path.join(ROOT, "assets/sfz/salamander_drumkit", k + "_jazz.sfz"))), true],
    ["鼓组 Bright 预设", () => fs.existsSync(path.join(ROOT, "assets/sfz/salamander_drumkit/Salamander Drumkit Bright.sfz")), true],
    ["Dragonfly Early Reflections", () => findVst3Any("DragonflyEarlyReflections"), false],
    ["Dragonfly Room Reverb", () => findVst3Any("DragonflyRoomReverb"), false],
    ["TAL-Reverb-4", () => findVst3Any("TAL-Reverb-4"), false],
    ["TDR Nova (EQ)", () => findVst3Any("TDR Nova"), false],
    ["TDR Kotelnikov (透明压缩)", () => findVst3Any("TDR Kotelnikov"), false],
    ["TDR Molotok (染色压缩)", () => findVst3Any("TDR Molotok"), false],
  ];
  console.log(`\n=== 音频复现环境资产检查 (${process.platform}/${process.arch}) ===`);
  let missingReq = 0;
  for (const [label, fn, required] of checks) {
    const ok = fn();
    if (!ok && required) missingReq++;
    const tag = ok ? "OK  " : (required ? "MISS" : "FALL");
    const note = !ok && !required ? " (缺原生 VST3 时 mixer.py 自动启用等效内置 DSP)" : "";
    console.log(`  [${tag}] ${label}${note}`);
  }
  return missingReq;
}

async function main() {
  if (checkOnly) {
    const miss = printStatus();
    process.exit(miss === 0 ? 0 : 1);
  }
  if (patchesOnly) {
    applyLocalSfzPatches();
    printStatus();
    return;
  }

  console.log(`=== 跨平台拉取免费音频资产 (${process.platform}/${process.arch}) ===`);
  const dlDir = path.join(ROOT, "assets", "_downloads");
  const tmpRoot = path.join(dlDir, "_extract");

  for (const item of buildAssetList()) {
    if (item.isReady()) {
      console.log(`  [Skip] 已存在: ${item.label}`);
      continue;
    }
    const archiveFile = path.join(dlDir, `${item.id}${item.ext}`);
    const tmpDir = path.join(tmpRoot, item.id);
    console.log(`  [Download] ${item.label}`);
    try {
      downloadFile(item.url, archiveFile);
      if (item.directFile) {
        item.install(archiveFile);
      } else {
        console.log(`  [Extract ] ${item.id}${item.ext}`);
        extractArchive(archiveFile, tmpDir);
        item.install(tmpDir);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
      console.log(`  [Done    ] ${item.label}`);
    } catch (err) {
      if (item.optional) {
        console.warn(`  [Warn    ] 可选资产下载跳过 (${item.label}): ${err.message}`);
      } else {
        throw err;
      }
    }
  }

  applyLocalSfzPatches();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  const missReq = printStatus();
  if (missReq > 0) {
    if (IS_LINUX && !hasSfizz()) {
      console.error("\n提示：Linux 请先安装 sfizz（如 Ubuntu/Debian: `sudo apt install sfizz`，Arch: `sudo pacman -S sfizz`）。");
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("\n[setup_assets ERROR]", err.message);
  process.exit(1);
});
