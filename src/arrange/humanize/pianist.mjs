/**
 * 人类爵士钢琴家演奏习惯精修引擎（Pianist Humanizer）
 *
 * 模拟真实爵士钢琴家（如 Bill Evans / Vince Guaraldi / Oscar Peterson）的 7 个物理与乐感习惯：
 *   1. 乐句自动切分与呼吸弧线（Phrase Arch）：乐句起拍轻巧、推向最高音峰、句尾柔和收束；
 *   2. 爵士摇摆重音（Swing-Pair "doo-BAH"）：反拍切分轻弹带弹性，弱过渡音自然收轻；
 *   3. 连奏手指微重叠与同音复位（Legato Overlap & Key Reset）：级进旋律微重叠 15~28ms，同音反复自动留键复位间隙；
 *   4. 大跳手部移动延迟（Leap Travel Latency）：跨度 >= 7 半音自然多出 6~14ms 呼吸；
 *   5. 双手微非同步与声部突出（Two-Hand Asynchrony & Top-Voice Lead）：旋律略微悬浮于左手和弦，小指高音更亮；
 *   6. 和弦自然滚奏（Chord Micro-Roll）：拒绝毫秒级同时砸键，和弦按人手自然 9~22ms 展开；
 *   7. 共享乐队 Rubato 呼吸与尾声渐慢。
 */

import { createRng, gaussianNoise } from "../groove/swing.mjs";

export const PIANIST_PRESETS = {
  warm_swing: {
    name: "暖冬爵士摇摆（默认推荐）",
    melodyLaybackMs: 9,
    compLaybackMs: 4,
    fillLaybackMs: 6,
    bassLaybackMs: 1,
    timingJitterMs: 7,
    chordRollMs: 14,
    phraseArchVel: 9,
    swingOffbeatLift: 5,
    leapLatencyMs: 10,
    legatoOverlapMs: 22,
    velJitter: 4.5,
  },
  laid_back_cabin: {
    name: "壁炉木屋慵懒松弛",
    melodyLaybackMs: 16,
    compLaybackMs: 8,
    fillLaybackMs: 11,
    bassLaybackMs: 3,
    timingJitterMs: 9,
    chordRollMs: 20,
    phraseArchVel: 11,
    swingOffbeatLift: 4,
    leapLatencyMs: 14,
    legatoOverlapMs: 28,
    velJitter: 5.5,
  },
  energetic_live: {
    name: "欢快现场小乐队",
    melodyLaybackMs: 5,
    compLaybackMs: 2,
    fillLaybackMs: 3,
    bassLaybackMs: -1,
    timingJitterMs: 6,
    chordRollMs: 10,
    phraseArchVel: 8,
    swingOffbeatLift: 7,
    leapLatencyMs: 7,
    legatoOverlapMs: 16,
    velJitter: 4.0,
  },
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * 识别旋律/加花乐句（相邻音符间隔 >= gapBeats 视为新乐句）
 */
function splitIntoPhrases(sortedNotes, gapBeats = 0.65) {
  const phrases = [];
  let cur = [];
  for (let i = 0; i < sortedNotes.length; i++) {
    const n = sortedNotes[i];
    if (cur.length > 0) {
      const prev = cur[cur.length - 1];
      const gap = n.startBeat - (prev.startBeat + prev.durationBeats);
      if (gap >= gapBeats || n.startBeat - prev.startBeat >= 1.9) {
        phrases.push(cur);
        cur = [];
      }
    }
    cur.push(n);
  }
  if (cur.length) phrases.push(cur);
  return phrases;
}

/**
 * 对钢琴轨道执行深度人性化精修
 * 音符可带元数据 role: "melody" | "harmony" | "fill" | "comp" | "bass" | "final_arp"
 */
export function humanizePianoTrack(track, {
  bpm = 132,
  preset = "warm_swing",
  seed = 20261225,
  rubato = () => 0,
} = {}) {
  const cfg = typeof preset === "string"
    ? (PIANIST_PRESETS[preset] ?? PIANIST_PRESETS.warm_swing)
    : { ...PIANIST_PRESETS.warm_swing, ...preset };

  const rng = createRng(seed ^ 0x9e3779b9);
  const msToBeats = (ms) => (ms * bpm) / 60000;

  // 深拷贝避免修改原对象，并保留原始拍位用于同拍右手块状和弦绑定与颤音识别
  const out = track.notes.map((n, idx) => ({ ...n, _id: idx, _origStart: n.startBeat }));

  // --- 0. 绑定右手块状和弦：把与 melody/fill 同拍的 harmony 归入同一把右手和弦（彻底根除“顶音先落、倒着滚奏”！） ---
  const melodicRoles = new Set(["melody", "fill"]);
  const melodicNotes = out
    .filter((n) => melodicRoles.has(n.role))
    .sort((a, b) => a._origStart - b._origStart || a.pitch - b.pitch);

  const pairedHarmByMelId = new Map();
  const pairedHarmIds = new Set();
  for (const h of out) {
    if (h.role !== "harmony") continue;
    let best = null;
    let bestDist = 0.03;
    for (const m of melodicNotes) {
      const d = Math.abs(h._origStart - m._origStart);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    if (best) {
      if (!pairedHarmByMelId.has(best._id)) pairedHarmByMelId.set(best._id, []);
      pairedHarmByMelId.get(best._id).push(h);
      pairedHarmIds.add(h._id);
    }
  }

  // --- 0b. 识别快速交替颤音 / 震音段（Trill / Tremolo：连续 >= 4 音且原拍距 <= 0.22 拍，如 0.16/0.18） ---
  // 真人弹颤音/震音靠手指自然微加速惯性，不会像慢乐句那样 ±7ms 随机磕绊！
  const trillInfoById = new Map();
  {
    let runStart = 0;
    while (runStart < melodicNotes.length) {
      let runEnd = runStart;
      while (
        runEnd + 1 < melodicNotes.length
        && melodicNotes[runEnd + 1]._origStart - melodicNotes[runEnd]._origStart <= 0.22
        && melodicNotes[runEnd + 1]._origStart - melodicNotes[runEnd]._origStart >= 0.08
      ) {
        runEnd++;
      }
      const len = runEnd - runStart + 1;
      if (len >= 4) {
        for (let k = 0; k < len; k++) {
          trillInfoById.set(melodicNotes[runStart + k]._id, { idx: k, len });
        }
      }
      runStart = runEnd + 1;
    }
  }

  // --- 1. 旋律与加花乐句分析（Phrase Arch + Legato + Leap + Repeated Note Reset + 丝滑 Trill/Tremolo） ---
  const phrases = splitIntoPhrases(melodicNotes, 0.55);

  for (const ph of phrases) {
    const minP = Math.min(...ph.map((n) => n.pitch));
    const maxP = Math.max(...ph.map((n) => n.pitch));
    const span = Math.max(1, maxP - minP);

    for (let i = 0; i < ph.length; i++) {
      const n = ph[i];
      const prev = ph[i - 1];
      const next = ph[i + 1];
      const trillInfo = trillInfoById.get(n._id);

      const beatFrac = ((n._origStart % 1) + 1) % 1;
      const isSwungOffbeat = beatFrac > 0.42 && beatFrac < 0.82;

      if (trillInfo) {
        // 颤音/震音专用触键：保留原谱渐强弧线 + 自然由松到紧丝滑微加速 + 极低手指抖动（±1.6ms）
        const progress = trillInfo.len > 1 ? trillInfo.idx / (trillInfo.len - 1) : 0.5;
        // 轻微 S 型顺滑推进（起音舒展 +3.5ms -> 中段微加速 -2.5ms -> 尾音自然打开 +2ms）
        const flowMs = Math.cos(progress * Math.PI * 2) * 3.0;
        const fingerAltVel = trillInfo.idx % 2 === 1 ? 1.5 : -1.5;
        const microJitterMs = gaussianNoise(rng) * 1.6;
        const roleLayback = n.role === "fill" ? cfg.fillLaybackMs * 0.6 : cfg.melodyLaybackMs * 0.6;

        n.startBeat = Math.max(
          0,
          n._origStart + rubato(n._origStart) + msToBeats(roleLayback + flowMs + microJitterMs),
        );
        n.velocity = clamp(Math.round(n.velocity + fingerAltVel + gaussianNoise(rng) * 2.0), 42, 122);
      } else {
        // 1a. 乐句弧线 + 音高自然倾向（高音更亮、句首柔和起跳、句尾温和收束）
        const relPos = ph.length > 1 ? i / (ph.length - 1) : 0.5;
        const arch = Math.sin(relPos * Math.PI); // 0 -> 1 -> 0
        const pitchLift = ((n.pitch - minP) / span - 0.45) * cfg.phraseArchVel;
        let velDelta = (arch - 0.35) * (cfg.phraseArchVel * 0.7) + pitchLift;

        if (isSwungOffbeat) {
          // 爵士 "doo-BAH" 反拍微弹跳！
          velDelta += cfg.swingOffbeatLift * (n.durationBeats >= 0.8 ? 1.1 : 0.65);
        }

        // 1b. 同音反复（如 "Jin-gle bell" D5-D5-D5）：自然指重起伏 + 物理键复位间隙
        if (prev && prev.pitch === n.pitch && n._origStart - prev._origStart < 0.9) {
          const prevEndLimit = n._origStart - msToBeats(38);
          if (prev._origStart + prev.durationBeats > prevEndLimit) {
            prev.durationBeats = Math.max(0.08, prevEndLimit - prev._origStart);
          }
          velDelta += isSwungOffbeat ? -5 : 4;
        }

        // 1c. 大跳手部移动呼吸（跨度 >= 7 半音）
        let extraDelayMs = 0;
        if (prev && Math.abs(n.pitch - prev.pitch) >= 7 && n._origStart - prev._origStart < 1.2) {
          extraDelayMs += cfg.leapLatencyMs * Math.min(1.5, Math.abs(n.pitch - prev.pitch) / 10);
          velDelta += 3;
        }

        // 1d. 级进连奏微重叠（真实钢琴家手指滚动连音感，仅针对短连音且非同音反复）
        if (next && next.pitch !== n.pitch && Math.abs(next.pitch - n.pitch) <= 4 && !trillInfoById.has(next._id)) {
          const ioi = next._origStart - n._origStart;
          if (ioi > 0.15 && ioi <= 0.8 && n.durationBeats >= ioi * 0.7) {
            const targetDur = ioi + msToBeats(cfg.legatoOverlapMs);
            n.durationBeats = Math.max(n.durationBeats, targetDur);
          }
        }

        // 1e. 双手非同步：旋律微悬浮延迟 + 轻微随机微表情
        const roleLayback = n.role === "fill" ? cfg.fillLaybackMs : cfg.melodyLaybackMs;
        const expressiveLayback = isSwungOffbeat ? roleLayback + 4 : roleLayback - 2;
        const jitterMs = gaussianNoise(rng) * cfg.timingJitterMs;

        n.startBeat = Math.max(
          0,
          n._origStart + rubato(n._origStart) + msToBeats(expressiveLayback + extraDelayMs + jitterMs),
        );
        n.velocity = clamp(Math.round(n.velocity + velDelta + gaussianNoise(rng) * cfg.velJitter), 42, 122);
      }

      // 1f. 右手同拍块状和弦：不论 harmony 在旋律下方还是上方，一律严格由低到高自然滚向最高音（杜绝任何倒滚奏！）
      const pairedHarm = pairedHarmByMelId.get(n._id);
      if (pairedHarm && pairedHarm.length > 0) {
        const chordNotes = [n, ...pairedHarm].sort((a, b) => a.pitch - b.pitch);
        const total = chordNotes.length;
        const apexBeat = n.startBeat;
        const stepMs = n.durationBeats >= 0.7
          ? Math.min(11, cfg.chordRollMs * 0.75)
          : (n.durationBeats >= 0.42 ? Math.min(7, cfg.chordRollMs * 0.5) : 4.2);

        chordNotes.forEach((cn, idx) => {
          const distToTop = (total - 1) - idx; // 最低音最早落，逐音由低到高滚向最高音
          const microMs = distToTop === 0 ? 0 : gaussianNoise(rng) * 1.1;
          const leadMs = distToTop === 0 ? 0 : Math.max(1.2, distToTop * stepMs + microMs);
          cn.startBeat = Math.max(0, apexBeat - msToBeats(leadMs));
          if (cn._id !== n._id) {
            const voiceShift = total >= 3 && idx > 0 && idx < total - 1 ? -3 : 0;
            const targetVel = Math.min(n.velocity - 6, cn.velocity + voiceShift + gaussianNoise(rng) * (cfg.velJitter * 0.7));
            cn.velocity = clamp(Math.round(targetVel), 36, 112);
          }
        });
      }
    }
  }

  // --- 1g. 加花 -> 下一句旋律大跳自然抬手气口（保留全部原加花动机，仅自然收尾留出 ~95ms 换手呼吸！） ---
  const rhAfter = melodicNotes
    .filter((n) => n.durationBeats > 0.095) // 跳过倚音 grace note
    .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
  const handLiftBeats = msToBeats(95);
  for (let i = 0; i < rhAfter.length - 1; i++) {
    const cur = rhAfter[i];
    const nxt = rhAfter[i + 1];
    if (cur.role === "fill" && nxt.role === "melody") {
      const leap = Math.abs(nxt.pitch - cur.pitch);
      const maxEnd = nxt.startBeat - (leap >= 8 ? handLiftBeats : msToBeats(45));
      if (cur.startBeat < maxEnd - 0.05 && cur.startBeat + cur.durationBeats > maxEnd) {
        const newDur = Math.max(0.1, maxEnd - cur.startBeat);
        cur.durationBeats = newDur;
        const pairedHarm = pairedHarmByMelId.get(cur._id);
        if (pairedHarm) {
          for (const h of pairedHarm) {
            h.durationBeats = Math.min(h.durationBeats, newDur);
          }
        }
      }
    }
  }

  // --- 2. 左手 Comping（与极少数未绑定的独立 harmony）聚合由低到高滚奏 + 顶音突出 ---
  const chordal = out
    .filter((n) => n.role === "comp" || (n.role === "harmony" && !pairedHarmIds.has(n._id)))
    .sort((a, b) => a._origStart - b._origStart || a.pitch - b.pitch);

  // 把 0.05 拍内的和弦音聚类成同一把和弦
  const clusters = [];
  for (const n of chordal) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(n._origStart - last.anchorBeat) < 0.06 && n.role === last.role) {
      last.notes.push(n);
    } else {
      clusters.push({ anchorBeat: n._origStart, role: n.role, notes: [n] });
    }
  }

  for (const cl of clusters) {
    cl.notes.sort((a, b) => a.pitch - b.pitch);
    const baseRubato = rubato(cl.anchorBeat);
    const baseJitterMs = gaussianNoise(rng) * (cfg.timingJitterMs * 0.85);
    const roleLay = cl.role === "harmony" ? cfg.melodyLaybackMs : cfg.compLaybackMs;

    // 轻微人手滚奏（和弦音越多、时值越长，滚奏越温润；短断奏则紧凑干脆）
    const avgDur = cl.notes[0].durationBeats;
    const rollStepMs = avgDur >= 0.7 ? cfg.chordRollMs * 0.85 : cfg.chordRollMs * 0.48;

    cl.notes.forEach((n, idx) => {
      const isTop = idx === cl.notes.length - 1;
      const voiceVelShift = cl.notes.length >= 3
        ? (isTop ? 5 : idx === 0 ? -3 : -6)
        : 0;
      const fingerJitterMs = gaussianNoise(rng) * 2.2;
      n.startBeat = Math.max(
        0,
        n._origStart + baseRubato + msToBeats(roleLay + baseJitterMs + idx * rollStepMs + fingerJitterMs),
      );
      n.velocity = clamp(Math.round(n.velocity + voiceVelShift + gaussianNoise(rng) * cfg.velJitter), 34, 114);
    });
  }

  // --- 3. 低音线（Walking / Stride Bass）：稳健贴拍 + 强弱步态呼吸 ---
  for (const n of out) {
    if (n.role === "bass") {
      const beatInBar = ((n.startBeat % 4) + 4) % 4;
      // 爵士低音：2/4 拍轻微推动感，1/3 拍稳重扎根
      const bassBounce = (Math.abs(beatInBar - 1) < 0.15 || Math.abs(beatInBar - 3) < 0.15) ? 3 : 0;
      const jMs = gaussianNoise(rng) * (cfg.timingJitterMs * 0.7);
      n.startBeat = Math.max(0, n.startBeat + rubato(n.startBeat) + msToBeats(cfg.bassLaybackMs + jMs));
      n.velocity = clamp(Math.round(n.velocity + bassBounce + gaussianNoise(rng) * 3.5), 42, 102);
    } else if (n.role === "final_arp") {
      // 终曲滚奏和弦：吃满尾声渐慢 Rubato + 极柔和自然触键
      n.startBeat = Math.max(0, n.startBeat + rubato(n.startBeat) + msToBeats(gaussianNoise(rng) * 4));
      n.velocity = clamp(Math.round(n.velocity + gaussianNoise(rng) * 3), 48, 114);
    } else if (!n.role) {
      // 未标记 role 的通用音符兜底
      n.startBeat = Math.max(0, n.startBeat + rubato(n.startBeat) + msToBeats(gaussianNoise(rng) * cfg.timingJitterMs));
      n.velocity = clamp(Math.round(n.velocity + gaussianNoise(rng) * cfg.velJitter), 36, 120);
    }
  }

  // --- 3b. 高音区爵士软毡触键缓冲（保持高潮张力的同时避免 C6+ 撞破最硬金属采样层） ---
  for (const n of out) {
    if (n.pitch >= 83) {
      const semiAbove = Math.min(16, n.pitch - 82);
      const knee = 95 - semiAbove * 0.40;
      if (n.velocity > knee) {
        const excess = n.velocity - knee;
        n.velocity = Math.round(knee + excess * 0.40);
      }
      const softCap = Math.round(106 - semiAbove * 0.45);
      n.velocity = clamp(n.velocity, 36, softCap);
    }
  }

  // 最终安全校正：同音高绝对防重叠（保证任何随机微表情都不会导致 sfizz 吞音或粘键）
  const byPitch = new Map();
  for (const n of out) {
    if (!byPitch.has(n.pitch)) byPitch.set(n.pitch, []);
    byPitch.get(n.pitch).push(n);
  }
  const minKeyResetBeats = msToBeats(28);
  for (const list of byPitch.values()) {
    list.sort((a, b) => a.startBeat - b.startBeat);
    for (let i = 0; i < list.length - 1; i++) {
      const cur = list[i];
      const nxt = list[i + 1];
      if (nxt.startBeat - cur.startBeat < 0.015) {
        // 极少数意外同拍重复音，轻微推后 18ms 避免零时值冲突
        nxt.startBeat = cur.startBeat + msToBeats(18);
      }
      const maxEnd = nxt.startBeat - minKeyResetBeats;
      if (cur.startBeat + cur.durationBeats > maxEnd) {
        cur.durationBeats = Math.max(0.04, maxEnd - cur.startBeat);
      }
    }
  }

  // 同步偏移 CC 踏板事件跟随全局 Rubato 曲线，避免踏板和和弦错开
  const outCcs = (track.ccs ?? []).map((cc) => ({
    ...cc,
    beat: cc.beat === 0 ? 0 : Math.max(0, cc.beat + rubato(cc.beat)),
  }));

  // 清除临时字段，返回诊断统计
  const cleanNotes = out
    .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch)
    .map(({ _id, _origStart, ...rest }) => rest);
  return {
    track: { ...track, notes: cleanNotes, ccs: outCcs },
    stats: {
      preset: cfg.name,
      phrasesDetected: phrases.length,
      chordClusters: clusters.length,
      totalNotes: cleanNotes.length,
    },
  };
}
