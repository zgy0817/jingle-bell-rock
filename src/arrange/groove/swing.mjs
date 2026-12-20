/**
 * 爵士 Swing 律动与确定性人性化引擎
 * - 使用可复现种子 PRNG，确保每次渲染稳定一致，精修参数时不会随机漂移。
 * - 将直拍八分音符（beat % 1 == 0.5）平滑映射到指定 Swing 比例（如 0.63，三连音为 0.667）。
 */

export function createRng(seed = 20261225) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 将线性拍位（straight beat）按 Swing 比例弯曲为摇摆拍位
 * 仅对每个四分音符内部的小数部分做分段线性映射:
 *   [0.0, 0.5] -> [0.0, swingRatio]
 *   [0.5, 1.0] -> [swingRatio, 1.0]
 * 这样四分正拍完全不变，反拍八分自然摇摆，连音/装饰音也保持平滑连续。
 */
export function swingBeat(beat, swingRatio = 0.63) {
  const whole = Math.floor(beat);
  const frac = beat - whole;
  if (frac <= 0.5) {
    return whole + (frac / 0.5) * swingRatio;
  }
  return whole + swingRatio + ((frac - 0.5) / 0.5) * (1 - swingRatio);
}

/**
 * 对音符的起始与结束拍同时做 Swing 变换，保持连贯时值与呼吸感
 */
export function applySwingToNote(startBeat, durationBeats, swingRatio = 0.63, gate = 0.94) {
  const s = swingBeat(startBeat, swingRatio);
  const rawEnd = swingBeat(startBeat + durationBeats, swingRatio);
  const dur = Math.max(0.08, (rawEnd - s) * gate);
  return { startBeat: s, durationBeats: dur };
}

/**
 * 轻量高斯近似随机抖动（范围约 [-1, +1]）
 */
export function gaussianNoise(rng) {
  return (rng() + rng() + rng() - 1.5) / 1.5;
}

/**
 * 为音符增加自然演奏微偏移与力度呼吸
 */
export function humanizeNote(note, rng, {
  timingJitterBeats = 0.012,
  laybackBeats = 0.0,
  velocityJitter = 5,
  minVel = 16,
  maxVel = 120,
} = {}) {
  const jitterT = gaussianNoise(rng) * timingJitterBeats;
  const jitterV = gaussianNoise(rng) * velocityJitter;
  return {
    ...note,
    startBeat: Math.max(0, note.startBeat + laybackBeats + jitterT),
    velocity: Math.max(minVel, Math.min(maxVel, Math.round(note.velocity + jitterV))),
  };
}
