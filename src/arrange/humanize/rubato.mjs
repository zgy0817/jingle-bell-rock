/**
 * 乐队共享全局呼吸速率曲线（Rubato / Tempo Micro-Breathing）
 * 让钢琴家与鼓手共享同一条缓慢、平滑的微速度起伏，像两个真实乐手在木屋里同步呼吸：
 *   - 2~4 小节周期的自然缓变起伏（±10~18 ms），非杂乱白噪声；
 *   - 在停拍断奏与段落转折处给予微妙气口；
 *   - 在曲末最后 2 小节加入温暖自然的爵士渐慢（Ritardando）！
 */

import { createRng } from "../groove/swing.mjs";

export function createRubatoCurve({
  bpm = 132,
  totalBars = 79,
  seed = 20261225,
  driftMs = 14,
  stopBars = [],       // 停拍小节索引（0-based），给轻微呼吸气口
  ritardBars = 2,      // 曲末渐慢小节数
  ritardMaxMs = 95,    // 尾声最大渐慢偏移
} = {}) {
  const rng = createRng(seed ^ 0x51a7f3);
  const beatsPerMs = bpm / 60000;
  const totalBeats = totalBars * 4;

  // 生成每 2 拍一个平滑锚点的缓慢随机游走（零均值低通平滑）
  const gridStep = 2;
  const gridLen = Math.ceil(totalBeats / gridStep) + 4;
  const raw = new Array(gridLen).fill(0);
  let acc = 0;
  for (let i = 0; i < gridLen; i++) {
    acc = acc * 0.72 + (rng() * 2 - 1) * 0.65;
    raw[i] = acc;
  }
  const stopSet = new Set(stopBars);

  return function rubatoOffsetBeats(beat) {
    // 1. 缓慢多周期呼吸（4小节弧线 + 缓慢随机漂移）
    const idx = Math.max(0, Math.min(gridLen - 2, beat / gridStep));
    const i0 = Math.floor(idx);
    const frac = idx - i0;
    // 余弦插值保证导数平滑连续
    const smoothT = 0.5 * (1 - Math.cos(Math.PI * frac));
    const smoothDrift = raw[i0] * (1 - smoothT) + raw[i0 + 1] * smoothT;
    const phraseWave = Math.sin((beat / 16) * Math.PI * 2) * 0.45;
    let offsetMs = (smoothDrift * 0.65 + phraseWave) * driftMs;

    // 2. 停拍小节第 1 拍略微稳住气口（+12ms）
    const barIdx = Math.floor(beat / 4);
    const beatInBar = beat - barIdx * 4;
    if (stopSet.has(barIdx) && beatInBar < 0.3) {
      offsetMs += 12;
    }

    // 3. 曲末温暖渐慢（Ritardando）：最后 ritardBars 小节平滑拉宽
    const ritStartBeat = Math.max(0, (totalBars - ritardBars) * 4);
    if (beat > ritStartBeat && ritardBars > 0) {
      const progress = Math.min(1, (beat - ritStartBeat) / (ritardBars * 4));
      offsetMs += progress * progress * ritardMaxMs;
    }

    return offsetMs * beatsPerMs;
  };
}
