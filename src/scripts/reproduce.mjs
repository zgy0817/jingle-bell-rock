/** Release entry point. Only write generated files to build/, Reproduced/ and local caches. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { downloadFile } from "./download.mjs";

const src = fileURLToPath(new URL("../", import.meta.url));
const root = path.dirname(src);
const result = path.join(root, "Reproduced");
const song = "jingle_bell_rock";
const build = path.join(src, "build", song);
const win = process.platform === "win32";
const mode = process.argv[2] || "all";
process.chdir(src);
process.env.PYTHONUTF8 = "1";
process.env.PYTHONDONTWRITEBYTECODE = "1";
process.env.PIP_DISABLE_PIP_VERSION_CHECK = "1";

const run = (exe, ...args) => execFileSync(exe, args, {stdio: "inherit"});
const node = (...args) => run(process.execPath, ...args);
const pythonOK = exe => spawnSync(exe, ["-c",
  "import sys,struct; assert struct.calcsize('P') == 8; assert sys.version_info[:2] " +
  (win ? "== (3,14)" : ">= (3,10)")], {stdio: "ignore"}).status === 0;

function preparePython() {
  const venv = path.resolve(win ? ".venv/Scripts/python.exe" : ".venv/bin/python");
  if (!pythonOK(venv)) {
    let base;
    if (win) {
      // Use an isolated, local copy if the matching CPython is not already available.
      base = path.resolve(".runtime/python/tools/python.exe");
      if (!pythonOK(base)) {
        const found = spawnSync("where.exe", ["python.exe"], {encoding:"utf8"});
        base = (found.stdout || "").split(/\r?\n/)
          .find(p => p && !/WindowsApps/i.test(p) && pythonOK(p)) || base;
      }
      if (!pythonOK(base)) {
        const zip = ".runtime/python-3.14.3.zip";
        console.log("  准备便携 Python 3.14.3 …");
        downloadFile("https://api.nuget.org/v3-flatcontainer/python/3.14.3/python.3.14.3.nupkg", zip);
        fs.mkdirSync(".runtime/python", {recursive:true});
        run("tar.exe", "-xf", zip, "-C", ".runtime/python", "tools");
      }
    } else {
      base = ["python3", "python"].find(pythonOK);
    }
    if (!base || !pythonOK(base)) throw new Error("没有可用的 64 位 Python，请检查 README.md 中的运行要求。");
    run(base, "-m", "venv", ".venv");
  }
  const req = win ? "requirements-win64.txt" : "requirements.txt";
  const pip = ["-m", "pip", "install", "--disable-pip-version-check", "--no-input"];
  if (win) pip.push("--require-hashes", "--only-binary=:all:");
  if (fs.existsSync(".runtime/wheels")) pip.push("--no-index", "--find-links", ".runtime/wheels");
  run(venv, ...pip, "-r", req);
  run(venv, "-c", "import numpy, scipy, soundfile, pyloudnorm, yaml, pedalboard");
  return venv;
}

function copyMidi() {
  const dest = path.join(result, "MIDI");
  fs.mkdirSync(dest, {recursive:true});
  for (const file of fs.readdirSync(path.join(build, "midi"))) {
    if (file.endsWith(".mid")) fs.copyFileSync(path.join(build, "midi", file), path.join(dest, file));
  }
}

function publishPreview(python) {
  fs.mkdirSync(path.join(result, "web"), {recursive:true});
  for (const file of ["index.html", "breakdown.html", "CREDITS.md", "web/cover-tall.webp", "web/cover-wide.webp"]) {
    fs.copyFileSync(path.join(root, file), path.join(result, file));
  }
  // Copy these flat directories file by file. Some Node 24 builds abort in
  // recursive cpSync on Windows when the parent path contains Chinese text.
  for (const dir of ["js", "styles", "vendor"]) {
    const from = path.join(root, "web", dir);
    const to = path.join(result, "web", dir);
    fs.mkdirSync(to, {recursive:true});
    for (const entry of fs.readdirSync(from, {withFileTypes:true})) {
      if (entry.isFile()) fs.copyFileSync(path.join(from, entry.name), path.join(to, entry.name));
    }
  }
  node("../web/scripts/export_mv_data.mjs", "--reproduced");
  run(python, "../web/scripts/extract_audio_env.py", "--reproduced");
  fs.copyFileSync(path.join(build, "master", song + "_mix.wav"), path.join(result, "Jingle_Bell_Rock_Final.wav"));
  copyMidi();
  for (const f of ["Jingle_Bell_Rock_Final.mp3", "Jingle_Bell_Rock_Final.wav", "web/data/song_data.js", "MIDI/full.mid"]) {
    if (!fs.statSync(path.join(result, f)).size) throw new Error("导出文件为空 " + f);
  }
}

function main() {
  if (Number(process.versions.node.split(".")[0]) < 18) throw new Error("需要 Node.js 18 或以上。");
  if (process.argv.length > 3 || !["all", "--midi-only", "--fast-mix"].includes(mode)) {
    throw new Error("用法：reproduce.cmd [--midi-only | --fast-mix]");
  }
  console.log("\nJingle Bell Rock  /  " + process.platform + " · " + mode);
  if (mode === "--midi-only") {
    node("scripts/build_song.mjs", song, "--stage", "arrange");
    node("scripts/lint_midi.mjs", song);
    copyMidi();
    console.log("\nMIDI 已生成 · " + path.join(result, "MIDI"));
    return;
  }
  if (mode === "--fast-mix" && (!fs.existsSync(path.join(build,"stems_dry","piano.wav")) ||
      !fs.existsSync(path.join(build,"midi","full.mid")))) {
    throw new Error("还没有干声和 MIDI。请先不带参数完整运行一次。");
  }
  console.log("[1/5] 准备独立混音环境");
  const python = preparePython();
  console.log("[2/5] 检查音源、渲染器与混音插件");
  node("scripts/setup_assets.mjs");
  console.log("[3/5] 编曲、分轨渲染与混音");
  const started = Date.now();
  node("scripts/build_song.mjs", song, ...(mode === "--fast-mix" ? ["--stage", "mix"] : []));
  const wav = path.join(build, "master", song + "_mix.wav");
  const mp3 = path.join(build, "master", song + "_final.mp3");
  for (const f of [wav, mp3]) {
    if (!fs.existsSync(f) || !fs.statSync(f).size || fs.statSync(f).mtimeMs < started - 2000)
      throw new Error("母带没有更新。请关闭占用输出文件的播放器并重试。");
  }
  console.log("[4/5] 检查 MIDI 和两种母带格式");
  node("scripts/lint_midi.mjs", song);
  run(python, "scripts/lint_mix.py", wav);
  run(python, "scripts/lint_mix.py", mp3);
  console.log("[5/5] 导出复刻版音频、MIDI 与同步网页");
  publishPreview(python);
  console.log("\n复刻完成 · " + result);
  console.log("Jingle_Bell_Rock_Final.mp3  /  Jingle_Bell_Rock_Final.wav  /  index.html");
}

try {
  main();
} catch (err) {
  console.error("\n[ERROR] " + err.message);
  process.exitCode = 1;
}
