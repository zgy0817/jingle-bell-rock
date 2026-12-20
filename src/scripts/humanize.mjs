/**
 * 一键人性化精修 CLI 工具
 * 用法：
 *   node scripts/humanize.mjs jingle_bell_rock --preset warm_swing
 *   node scripts/humanize.mjs jingle_bell_rock --preset laid_back_cabin
 *   node scripts/humanize.mjs jingle_bell_rock --preset energetic_live
 *
 * 会根据所选人类演奏风格预设重新生成带深度人性化的分轨 MIDI（并可附加 --render / --mix 一键重渲染）。
 */

import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { arrangeSong } from "../arrange/arranger.mjs";
import { PIANIST_PRESETS } from "../arrange/humanize/pianist.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const songId = args[0] && !args[0].startsWith("--") ? args[0] : "jingle_bell_rock";
const pIdx = args.indexOf("--preset");
const preset = pIdx >= 0 ? args[pIdx + 1] : "warm_swing";
const doRender = args.includes("--render");
const doMix = args.includes("--mix");

if (!PIANIST_PRESETS[preset]) {
  console.error(`未知预设 "${preset}"，可用预设: ${Object.keys(PIANIST_PRESETS).join(", ")}`);
  process.exit(1);
}

const res = await arrangeSong(songId, ROOT, { humanizePreset: preset });
console.log(`\n[Humanize] 已按预设 "${preset}" (${PIANIST_PRESETS[preset].name}) 精修 ${songId}:`);
console.log(`  钢琴: ${res.humanize.piano.totalNotes} 音符 | 识别乐句 ${res.humanize.piano.phrasesDetected} 个 | 和弦簇 ${res.humanize.piano.chordClusters} 个`);
console.log(`  鼓组: ${res.humanize.drums.totalHits} 击打 | 已自动拆分为 ${Object.keys(res.midi.drumPieces).length} 条独立分件 MIDI`);

if (doRender || doMix) {
  const stage = doRender && doMix ? "all" : doRender ? "render" : "mix";
  console.log(`\n[Humanize] 自动触发后续阶段 (--stage ${stage})...`);
  const buildArgs = [path.join(ROOT, "scripts", "build_song.mjs"), songId, "--stage", stage];
  if (stage === "all") {
    // 跳过重复 arrange，顺序执行 render + mix
    for (const s of ["render", "mix"]) {
      const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build_song.mjs"), songId, "--stage", s], {
        cwd: ROOT,
        stdio: "inherit",
      });
      if (r.status !== 0) process.exit(r.status ?? 1);
    }
  } else {
    const r = spawnSync(process.execPath, buildArgs, { cwd: ROOT, stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
} else {
  console.log("  下一步运行: node scripts/build_song.mjs " + songId + " --stage render");
  console.log("  或一键重渲染+精混: node scripts/humanize.mjs " + songId + " --preset " + preset + " --render --mix");
}
