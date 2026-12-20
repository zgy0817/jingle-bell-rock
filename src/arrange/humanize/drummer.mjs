/**
 * 人类爵士鼓手四肢协调与 Pocket 精修引擎（Drummer Humanizer）
 *
 * 模拟真实爵士鼓手的物理惯性与律动习惯：
 *   1. 四肢独立 Pocket 微偏移：
 *      - 右手 Ride/Hi-Hat 领跑律动（0~+3ms）；
 *      - 左手军鼓略微 Layback 拖拍（+10~17ms），制造松弛迷人的爵士弹性；
 *      - 左脚 2/4 拍踩镲清脆略前（-3~+3ms）；
 *      - 右脚底鼓稳扎贴拍（0~+4ms）；
 *   2. Ride 跳拍（1.5 / 3.5）深度拉拽 + 弱拍自然收轻（"spang-a-LANG" 呼吸感）；
 *   3. 齐击微错位（Unison Flam Spread）：底鼓+军鼓+吊镲同拍时微错 4~9ms，避免干硬相位叠死；
 *   4. 快速连击左右手交替反弹（R-l-R-l 力度与微时值衰减）；
 *   5. 共享乐队全局 Rubato 呼吸与尾声渐慢。
 */

import { createRng, gaussianNoise } from "../groove/swing.mjs";

export const DRUMMER_PRESETS = {
  warm_swing: {
    name: "暖冬松弛爵士 Pocket（默认推荐）",
    rideOffsetMs: 2,
    rideSkipPullMs: 11,
    snareLaybackMs: 13,
    ghostLaybackMs: 16,
    kickOffsetMs: 2,
    hihatPedalOffsetMs: -2,
    timingJitterMs: 6.5,
    velJitter: 5.5,
    unisonSpreadMs: 6,
  },
  laid_back_cabin: {
    name: "木屋慵懒深拖拍",
    rideOffsetMs: 5,
    rideSkipPullMs: 16,
    snareLaybackMs: 18,
    ghostLaybackMs: 22,
    kickOffsetMs: 4,
    hihatPedalOffsetMs: 0,
    timingJitterMs: 8.5,
    velJitter: 6.5,
    unisonSpreadMs: 8,
  },
  energetic_live: {
    name: "紧致欢快现场 Swing",
    rideOffsetMs: -1,
    rideSkipPullMs: 7,
    snareLaybackMs: 8,
    ghostLaybackMs: 11,
    kickOffsetMs: 0,
    hihatPedalOffsetMs: -3,
    timingJitterMs: 5.0,
    velJitter: 4.5,
    unisonSpreadMs: 4,
  },
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function humanizeDrumsTrack(track, {
  bpm = 132,
  preset = "warm_swing",
  seed = 20261225,
  rubato = () => 0,
} = {}) {
  const cfg = typeof preset === "string"
    ? (DRUMMER_PRESETS[preset] ?? DRUMMER_PRESETS.warm_swing)
    : { ...DRUMMER_PRESETS.warm_swing, ...preset };

  const rng = createRng(seed ^ 0x243f6a88);
  const msToBeats = (ms) => (ms * bpm) / 60000;

  const out = track.notes
    .map((n) => ({ ...n }))
    .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);

  // 保存原始网格拍位，确保齐击检测与快速交替击打检测不被前序偏移污染
  const origStarts = out.map((n) => n.startBeat);

  // 记录同鼓件上一次原始击打时间，用于模拟快速连击的左右手强弱交替（R-l-R-l）
  const lastHitByGroup = new Map();
  let handToggle = 0;

  for (let i = 0; i < out.length; i++) {
    const n = out[i];
    const origT = origStarts[i];
    const group = n.group ?? "snare";
    const isTom = group === "hitom" || group === "lotom" || group === "toms";
    const beatFrac = ((origT % 1) + 1) % 1;
    const isSkipOffbeat = beatFrac > 0.45 && beatFrac < 0.85;

    let limbOffsetMs = 0;
    let velShift = 0;

    if (group === "ride" || group === "hihat") {
      if (n.piece === "hihat_pedal") {
        limbOffsetMs = cfg.hihatPedalOffsetMs;
      } else {
        limbOffsetMs = cfg.rideOffsetMs + (isSkipOffbeat ? cfg.rideSkipPullMs : 0);
        // Ride 跳拍略收柔和，2/4 拍清脆立起来
        if (isSkipOffbeat) velShift -= 6;
      }
    } else if (group === "snare") {
      const isGhost = n.velocity <= 44;
      limbOffsetMs = isGhost ? cfg.ghostLaybackMs : cfg.snareLaybackMs;
    } else if (group === "kick") {
      limbOffsetMs = cfg.kickOffsetMs;
    } else if (isTom) {
      limbOffsetMs = cfg.snareLaybackMs * 0.85;
    } else if (group === "crashes") {
      limbOffsetMs = cfg.rideOffsetMs + cfg.unisonSpreadMs * 0.7;
    }

    // 快速过门/连击模拟左右手交替轻重（<= 0.58 拍）
    const handBucket = isTom ? "toms" : group;
    const prevT = lastHitByGroup.get(handBucket);
    if (prevT !== undefined && origT - prevT <= 0.58 && (group === "snare" || isTom)) {
      handToggle = 1 - handToggle;
      velShift += handToggle === 1 ? -6 : 4;
      limbOffsetMs += handToggle === 1 ? 3.5 : -1.5;
    }
    lastHitByGroup.set(handBucket, origT);

    // 齐击防机械叠死微错位（基于原始未偏移时间判定）
    if (i > 0 && Math.abs(origT - origStarts[i - 1]) < 0.02) {
      limbOffsetMs += gaussianNoise(rng) * cfg.unisonSpreadMs;
    }

    const jitterMs = gaussianNoise(rng) * cfg.timingJitterMs;
    n.startBeat = Math.max(0, origT + rubato(origT) + msToBeats(limbOffsetMs + jitterMs));
    n.velocity = clamp(Math.round(n.velocity + velShift + gaussianNoise(rng) * cfg.velJitter), 16, 118);
  }

  out.sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);

  return {
    track: { ...track, notes: out },
    stats: {
      preset: cfg.name,
      totalHits: out.length,
    },
  };
}
