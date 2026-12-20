/**
 * 一键构建流水线脚本（零 DAW 依赖：编曲+人性化 -> 多轨分件 SFZ 渲染 -> 开源 VST3 精混）
 * 用法：
 *   node scripts/build_song.mjs jingle_bell_rock                    # 全流程 (arrange -> render -> mix)
 *   node scripts/build_song.mjs jingle_bell_rock --stage arrange    # 仅生成人性化 MIDI（毫秒级）
 *   node scripts/build_song.mjs jingle_bell_rock --stage render     # 仅渲染钢琴 + 7 轨鼓干声分轨
 *   node scripts/build_song.mjs jingle_bell_rock --stage mix        # 复用干声分轨，重新混音与导出
 *   node scripts/build_song.mjs jingle_bell_rock --stage sum        # 仅重算无混音干声合轨
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { arrangeSong } from "../arrange/arranger.mjs";
import { renderSfzToWav } from "../render/sfz_renderer.mjs";
import { sumDryStems } from "../render/dry_sum.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const songId = args[0] && !args[0].startsWith("--") ? args[0] : "jingle_bell_rock";
const stageIdx = args.indexOf("--stage");
const stage = stageIdx >= 0 ? args[stageIdx + 1] : "all";
const presetIdx = args.indexOf("--preset");
const humanizePreset = presetIdx >= 0 ? args[presetIdx + 1] : null;

function resolveSfizzBin() {
  const candidates = process.platform === "win32"
    ? [path.join(ROOT, "assets", "bin", "sfizz_render.exe")]
    : [path.join(ROOT, "assets", "bin", "sfizz_render")];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  // 回退查找系统 PATH 中的 sfizz_render（Linux/macOS apt/dnf/pacman/brew 安装）
  try {
    const cmd = process.platform === "win32" ? "where" : "which";
    const found = execFileSync(cmd, ["sfizz_render"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .split(/\r?\n/)[0]
      .trim();
    if (found) return found;
  } catch (_) {}
  return null;
}

const SFIZZ_BIN = resolveSfizzBin();
const PYTHON_BIN = [
  path.join(ROOT, ".venv", "Scripts", "python.exe"),
  path.join(ROOT, ".venv", "bin", "python"),
].find((p) => fs.existsSync(p)) || process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");

const PIANO_SFZ_MAP = {
  default: path.join(ROOT, "assets", "sfz", "salamander_grand_piano", "Salamander Grand Piano V3.sfz"),
  bright: path.join(ROOT, "assets", "sfz", "salamander_grand_piano", "Salamander Grand Piano Bright.sfz"),
  warm_jazz: path.join(ROOT, "assets", "sfz", "salamander_grand_piano", "Salamander Grand Piano WarmJazz.sfz"),
};

const DRUMS_DIR = path.join(ROOT, "assets", "sfz", "salamander_drumkit");
const DRUMS_FULL_SFZ_MAP = {
  default: path.join(DRUMS_DIR, "Salamander Drumkit.sfz"),
  bright: path.join(DRUMS_DIR, "Salamander Drumkit Bright.sfz"),
  warm_jazz: path.join(DRUMS_DIR, "Salamander Drumkit Bright.sfz"),
};

// 7 条独立鼓件 .sfz（warm_jazz 优先走带 ADSR + 力度低通滤波的 *_jazz.sfz！）
const DRUM_PIECE_SFZ = {
  kick: path.join(DRUMS_DIR, "kick.sfz"),
  snare: path.join(DRUMS_DIR, "snare.sfz"),
  hihat: path.join(DRUMS_DIR, "hihat.sfz"),
  ride: path.join(DRUMS_DIR, "ride.sfz"),
  hitom: path.join(DRUMS_DIR, "hitom.sfz"),
  lotom: path.join(DRUMS_DIR, "lotom.sfz"),
  crashes: path.join(DRUMS_DIR, "crashesFX.sfz"),
};
const DRUM_PIECE_JAZZ_SFZ = {
  kick: path.join(DRUMS_DIR, "kick_jazz.sfz"),
  snare: path.join(DRUMS_DIR, "snare_jazz.sfz"),
  hihat: path.join(DRUMS_DIR, "hihat_jazz.sfz"),
  ride: path.join(DRUMS_DIR, "ride_jazz.sfz"),
  hitom: path.join(DRUMS_DIR, "hitom_jazz.sfz"),
  lotom: path.join(DRUMS_DIR, "lotom_jazz.sfz"),
  crashes: path.join(DRUMS_DIR, "crashes_jazz.sfz"),
};

async function main() {
  console.log(`\n=== Jazz Code Pipeline: ${songId} (stage=${stage}) ===`);

  let arranged = null;
  if (stage === "all" || stage === "arrange") {
    arranged = await arrangeSong(songId, ROOT, { humanizePreset });
    console.log(`\n[1/4 Arrange & Humanize] ${arranged.song.title}`);
    console.log(`  Key: ${arranged.song.key} | BPM: ${arranged.song.bpm} | Swing: ${arranged.song.swing}`);
    console.log(`  Humanize Preset: ${arranged.humanize.preset} (${arranged.humanize.piano.preset})`);
    console.log(`  Piano: ${arranged.pianoNotes} notes (${arranged.humanize.piano.phrasesDetected} phrases, ${arranged.humanize.piano.chordClusters} chord clusters)`);
    console.log(`  Drums: ${arranged.drumsNotes} hits (split into ${Object.keys(arranged.midi.drumPieces).length} stems for precision mixing)`);
    console.log("  Timeline:");
    for (const t of arranged.timeline) {
      console.log(`    Bar ${String(t.startBar).padStart(2)}-${String(t.endBar).padStart(2)} (${t.startTime}-${t.endTime}) | ${t.label}`);
    }
  }

  if (stage === "all" || stage === "render" || stage === "sum") {
    if (!arranged) {
      const scoreMod = await import(`file:///${path.join(ROOT, "songs", songId, "score.mjs").replace(/\\/g, "/")}`);
      const midiDir = path.join(ROOT, "build", songId, "midi");
      const drumPieces = {};
      for (const p of Object.keys(DRUM_PIECE_SFZ)) {
        drumPieces[p] = path.join(midiDir, `drums_${p}.mid`);
      }
      arranged = {
        song: scoreMod.default,
        midi: {
          pianoMidiPath: path.join(midiDir, "piano.mid"),
          drumsMidiPath: path.join(midiDir, "drums.mid"),
          drumPieces,
        },
      };
    }

    const stemsDir = path.join(ROOT, "build", songId, "stems_dry");
    const pianoWav = path.join(stemsDir, "piano.wav");
    const drumsWav = path.join(stemsDir, "drums.wav");

    if (stage === "all" || stage === "render") {
      if (!SFIZZ_BIN) {
        throw new Error("未找到 sfizz_render 渲染器。请先运行 `bash reproduce.sh` 或 `node scripts/setup_assets.mjs` 安装渲染环境。");
      }
      const timbre = arranged.song.timbre ?? "bright";
      let pianoSfz = PIANO_SFZ_MAP[timbre] ?? PIANO_SFZ_MAP.default;
      if (timbre === "warm_jazz") {
        const aligned = path.join(ROOT, "build", songId, "warm_jazz", "piano.sfz");
        execFileSync(PYTHON_BIN, [path.join(ROOT, "render", "prepare_piano.py"), pianoSfz, aligned],
          { cwd: ROOT, stdio: "inherit" });
        pianoSfz = aligned;
      }
      const drumsFullSfz = DRUMS_FULL_SFZ_MAP[timbre] ?? DRUMS_FULL_SFZ_MAP.default;

      console.log(`\n[2/4 Render SFZ Dry Stems (48kHz, timbre=${timbre})]`);
      const rPiano = renderSfzToWav({
        sfizzBin: SFIZZ_BIN,
        sfzPath: pianoSfz,
        midiPath: arranged.midi.pianoMidiPath,
        wavPath: pianoWav,
        sampleRate: 48000,
        polyphony: 64,
      });
      console.log(`  Piano stem: ${(rPiano.bytes / 1024 / 1024).toFixed(2)} MB (${(rPiano.elapsedMs / 1000).toFixed(1)}s)`);

      // 渲染 7 条独立鼓件干声（warm_jazz 自动启用带 ADSR & 力度滤波的 *_jazz.sfz！）
      const pieceSfzMap = timbre === "warm_jazz" ? DRUM_PIECE_JAZZ_SFZ : DRUM_PIECE_SFZ;
      for (const [piece, sfzCand] of Object.entries(pieceSfzMap)) {
        const sfzFile = fs.existsSync(sfzCand) ? sfzCand : DRUM_PIECE_SFZ[piece];
        const midiFile = arranged.midi.drumPieces[piece];
        const outWav = path.join(stemsDir, `drums_${piece}.wav`);
        const rPiece = renderSfzToWav({
          sfizzBin: SFIZZ_BIN,
          sfzPath: sfzFile,
          midiPath: midiFile,
          wavPath: outWav,
          sampleRate: 48000,
          polyphony: 32,
        });
        console.log(`  Drum [${piece.padEnd(7)}]: ${(rPiece.bytes / 1024 / 1024).toFixed(2)} MB (${(rPiece.elapsedMs / 1000).toFixed(1)}s)`);
      }

      // 同时保留完整合鼓干声，方便直接对比干/湿声！
      const rDrums = renderSfzToWav({
        sfizzBin: SFIZZ_BIN,
        sfzPath: drumsFullSfz,
        midiPath: arranged.midi.drumsMidiPath,
        wavPath: drumsWav,
        sampleRate: 48000,
        polyphony: 64,
      });
      console.log(`  Drums [full   ]: ${(rDrums.bytes / 1024 / 1024).toFixed(2)} MB (${(rDrums.elapsedMs / 1000).toFixed(1)}s)`);
    }

    if (stage === "sum" || stage === "render" || stage === "all") {
      console.log("\n[3/4 Dry Sum Reference (No Mixing FX)]");
      const bal = arranged.song.dryBalance ?? {};
      const outWav = path.join(ROOT, "build", songId, `${songId}_dry.wav`);
      const summary = sumDryStems([
        { name: "piano", path: pianoWav, gainDb: bal.pianoGainDb ?? 0.0, pan: bal.pianoPan ?? 0.0 },
        { name: "drums", path: drumsWav, gainDb: bal.drumsGainDb ?? 0.0, pan: bal.drumsPan ?? 0.0 },
      ], outWav, { targetPeakDb: bal.targetPeakDb ?? -1.2 });
      console.log(`  Dry Ref: ${summary.outputWavPath} (${summary.durationSec}s, peak=${summary.master.peakDb} dBFS, rms=${summary.master.rmsDb} dBFS)`);
    }
  }

  if (stage === "all" || stage === "mix") {
    console.log("\n[4/4 Run VST3 Cozy Cabin Mix (pedalboard)]");
    execFileSync(PYTHON_BIN, [path.join(ROOT, "mix", "mixer.py"), songId], {
      cwd: ROOT,
      stdio: "inherit",
    });
  }

  console.log("\nAll Done!\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
