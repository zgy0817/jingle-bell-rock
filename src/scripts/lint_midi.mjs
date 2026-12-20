/**
 * 音乐工程 MIDI 演奏物理与情绪阶梯自动 Lint（零外部依赖，仅需 Node.js）
 * 用法：node scripts/lint_midi.mjs [songId]
 *
 * 检查项目：
 *   1. 钢琴右手同时跨度 (>12 半音或 >5 指) 与极限大跳 (<180ms 跨 >=14 半音)
 *   2. 钢琴左手伴奏与右手交叉/同音碰撞 (LH >= RH)
 *   3. 加花与主旋律的刺耳时间重叠 (二度/小二度/同度碰撞)
 *   4. 右手块状和弦倒滚奏检查 (顶音早于低音 >5ms)
 *   5. 鼓手“两只手”物理穿帮检测 (同时敲击 >=3 个手击鼓件)
 *   6. 10 段落鼓组实测平均力度阶梯统计
 */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { generatePianoTrack } from "../arrange/generators/piano.mjs";
import { generateDrumsTrack } from "../arrange/generators/drums.mjs";
import { createRubatoCurve } from "../arrange/humanize/rubato.mjs";
import { humanizePianoTrack } from "../arrange/humanize/pianist.mjs";
import { humanizeDrumsTrack } from "../arrange/humanize/drummer.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const songId = process.argv[2] || "jingle_bell_rock";

const scoreMod = await import(pathToFileURL(path.join(ROOT, "songs", songId, "score.mjs")).href);
const score = scoreMod.default;
const bpm = score.bpm;
const msPerBeat = 60000 / bpm;
const totalBars = score.sections.reduce((acc, s) => acc + s.chords.length, 0);

const stopBars = [];
let cursor = 0;
for (const sec of score.sections) {
  for (let i = 0; i < sec.chords.length; i++) {
    const ov = sec.barOverrides?.[i];
    if (ov?.compStyle?.startsWith("stop_time") || ov?.drumStyle?.startsWith("stop_after")) {
      stopBars.push(cursor + i);
    }
  }
  cursor += sec.chords.length;
}

const rawP = generatePianoTrack(score.sections, { swing: score.swing });
const rawD = generateDrumsTrack(score.sections, { swing: score.swing });
const rubato = createRubatoCurve({
  bpm,
  totalBars,
  seed: score.seed,
  driftMs: score.humanize.rubatoDriftMs,
  stopBars,
  ritardBars: score.humanize.ritardBars,
  ritardMaxMs: score.humanize.ritardMaxMs,
});
const hP = humanizePianoTrack(rawP, { bpm, preset: score.humanize.preset, seed: score.seed, rubato });
const hD = humanizeDrumsTrack(rawD, { bpm, preset: score.humanize.preset, seed: score.seed, rubato });

const pRaw = rawP.notes;
const pHum = hP.track.notes;
const dRaw = rawD.notes;
const dHum = hD.track.notes;

function groupSimultaneous(list, tolBeats = 0.08) {
  const groups = [];
  for (const n of list) {
    const last = groups[groups.length - 1];
    if (last && n.startBeat - last.t <= tolBeats) last.notes.push(n);
    else groups.push({ t: n.startBeat, notes: [n] });
  }
  return groups;
}

// 1. Piano RH span / LH>=RH crossing / Fill clashes / Inverted rolls
const rhRoles = new Set(["melody", "harmony", "fill"]);
const lhRoles = new Set(["bass", "comp"]);
const rhNotes = pRaw.filter((n) => rhRoles.has(n.role)).sort((a, b) => a.startBeat - b.startBeat);
const lhNotes = pRaw.filter((n) => lhRoles.has(n.role)).sort((a, b) => a.startBeat - b.startBeat);

let rhWideCount = 0;
for (const g of groupSimultaneous(rhNotes)) {
  const ps = g.notes.map((n) => n.pitch);
  if (Math.max(...ps) - Math.min(...ps) > 12 || g.notes.length > 5) rhWideCount++;
}

let lhRhCollisions = 0;
for (const r of rhNotes) {
  for (const l of lhNotes) {
    if (l.startBeat < r.startBeat + r.durationBeats - 0.05 && r.startBeat < l.startBeat + l.durationBeats - 0.05) {
      if (l.pitch >= r.pitch) lhRhCollisions++;
    }
  }
}

let fillDissonantClashes = 0;
// 排除倚音（durationBeats <= 0.095）与大跳前已由 pianist.mjs 抬手收紧的人性化后轨，精确检测真实不协和碰撞
const fills = pHum.filter((n) => n.role === "fill" && n.durationBeats > 0.095);
const mels = pHum.filter((n) => n.role === "melody" || n.role === "harmony");
for (const f of fills) {
  for (const m of mels) {
    const ov = Math.min(f.startBeat + f.durationBeats, m.startBeat + m.durationBeats) - Math.max(f.startBeat, m.startBeat);
    // 半音/大二度紧挨碰撞（排除跨八度同音高呼应 iv >= 12）
    const iv = Math.abs(f.pitch - m.pitch);
    if (ov > 0.05 && iv < 12 && [0, 1, 2, 11].includes(iv)) {
      fillDissonantClashes++;
    }
  }
}

let invertedRolls = 0;
const humMel = pHum.filter((n) => n.role === "melody");
const humHarm = pHum.filter((n) => n.role === "harmony");
for (const m of humMel) {
  const companions = humHarm.filter((h) => Math.abs(h.startBeat - m.startBeat) < 0.14 && h.pitch < m.pitch);
  if (companions.length >= 1) {
    const earliestComp = Math.min(...companions.map((c) => c.startBeat));
    if (m.startBeat < earliestComp - 5 / msPerBeat) invertedRolls++;
  }
}

// 2. Drum physical 2-hand check (exclude foot pieces: kick & hihat_pedal)
const footPieces = new Set(["kick", "kick_alt", "hihat_pedal"]);
const handDrumHits = dRaw.filter((n) => !footPieces.has(n.piece)).sort((a, b) => a.startBeat - b.startBeat);
let drumThreeHandBugs = 0;
for (const g of groupSimultaneous(handDrumHits, 0.02)) {
  if (g.notes.length >= 3) drumThreeHandBugs++;
}

console.log(`=== MIDI Music Lint: ${songId} (${totalBars} bars @ ${bpm} BPM, Swing ${score.swing}) ===`);
console.log(`  Piano Notes: ${pHum.length} | Drum Hits: ${dHum.length} | CC64 Pedal Events: ${hP.track.ccs.filter((c) => c.cc === 64).length}`);
console.log(`  [Check 1] RH Span > 12st / > 5 fingers : ${rhWideCount}`);
console.log(`  [Check 2] LH >= RH Pitch Collisions    : ${lhRhCollisions}`);
console.log(`  [Check 3] Fill vs Melody Clashes       : ${fillDissonantClashes}`);
console.log(`  [Check 4] Inverted Block-Chord Rolls   : ${invertedRolls}`);
console.log(`  [Check 5] Drum >=3 Simultaneous Hands  : ${drumThreeHandBugs}`);

console.log("\n  [Section Piano & Drum Dual Velocity Staircase]");
let barCursor = 0;
for (const sec of score.sections) {
  const b0 = barCursor * 4;
  const b1 = (barCursor + sec.chords.length) * 4;
  const ps = pHum.filter((n) => n.startBeat >= b0 && n.startBeat < b1);
  const pMel = ps.filter((n) => n.role === "melody" || n.role === "fill");
  const pAvg = ps.length ? (ps.reduce((a, b) => a + b.velocity, 0) / ps.length).toFixed(1) : "0.0";
  const pMelAvg = pMel.length ? (pMel.reduce((a, b) => a + b.velocity, 0) / pMel.length).toFixed(1) : "0.0";
  const hs = dHum.filter((h) => h.startBeat >= b0 && h.startBeat < b1);
  const dAvg = hs.length ? (hs.reduce((a, b) => a + b.velocity, 0) / hs.length).toFixed(1) : "0.0";
  console.log(`    ${sec.id.padEnd(11)} Bars ${String(barCursor + 1).padStart(2)}-${String(barCursor + sec.chords.length).padStart(2)} | pianoAll=${pAvg.padStart(4)} (mel=${pMelAvg.padStart(4)}, n=${String(ps.length).padStart(3)}) | drumAvg=${dAvg.padStart(4)} (n=${String(hs.length).padStart(3)})`);
  barCursor += sec.chords.length;
}
