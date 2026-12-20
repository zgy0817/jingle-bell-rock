/**
 * 爵士和声解析与平滑声部连接（Voice Leading）模块
 * 支持常见爵士标记（6, 6/9, maj7, maj9, maj9#11, m7, m9, m6, 7, 9, 13, 7b9, 7#5, dim7, m7b5）
 * 并提供低音行走（Walking Bass）与中音区温暖左手和弦配置（Shell / Rootless Voicings）。
 */

const NOTE_TO_PC = {
  C: 0, "C#": 1, Db: 1,
  D: 2, "D#": 3, Eb: 3,
  E: 4, Fb: 4, "E#": 5,
  F: 5, "F#": 6, Gb: 6,
  G: 7, "G#": 8, Ab: 8,
  A: 9, "A#": 10, Bb: 10,
  B: 11, Cb: 11, "B#": 0,
};

/**
 * 将音名（如 "D5", "C#5", "Bb4", "F#4"）转为 MIDI 音高号（C4 = 60）
 */
export function noteToMidi(noteName) {
  if (typeof noteName === "number") return noteName;
  const m = /^([A-G][#b]?)(-?\d)$/.exec(noteName.trim());
  if (!m) throw new Error(`无法解析音名: "${noteName}"`);
  const pc = NOTE_TO_PC[m[1]];
  const oct = parseInt(m[2], 10);
  return (oct + 1) * 12 + pc;
}

/**
 * 爵士和弦质量 -> 相对根音的半音音程表（不含根音优先声部 + 完整色彩音）
 * 专门为钢琴左手/中音区挑出最温润、不浑浊的爵士排列
 */
const QUALITY_VOICINGS = {
  // 大三 / 爵士大六 / 大九和弦
  "":        { bass: 0, tones: [4, 7, 9, 14],     chordScale: [0, 2, 4, 7, 9] },
  "6":       { bass: 0, tones: [4, 7, 9, 14],     chordScale: [0, 2, 4, 7, 9] },
  "6/9":     { bass: 0, tones: [4, 9, 14, 19],    chordScale: [0, 2, 4, 7, 9] },
  "maj7":    { bass: 0, tones: [4, 7, 11, 14],    chordScale: [0, 2, 4, 7, 9, 11] },
  "maj9":    { bass: 0, tones: [4, 7, 11, 14],    chordScale: [0, 2, 4, 7, 9, 11] },
  "maj9#11": { bass: 0, tones: [4, 11, 14, 18],   chordScale: [0, 2, 4, 6, 7, 9, 11] },

  // 小七 / 小九 / 小六和弦（Gm6 是 Jingle Bell Rock 的核心圣诞暖色！）
  "m":       { bass: 0, tones: [3, 7, 10, 14],    chordScale: [0, 2, 3, 5, 7, 9, 10] },
  "m6":      { bass: 0, tones: [3, 7, 9, 14],     chordScale: [0, 2, 3, 5, 7, 9] },
  "m7":      { bass: 0, tones: [3, 7, 10, 14],    chordScale: [0, 2, 3, 5, 7, 9, 10] },
  "m9":      { bass: 0, tones: [3, 7, 10, 14],    chordScale: [0, 2, 3, 5, 7, 9, 10] },
  "m7b5":    { bass: 0, tones: [3, 6, 10, 14],    chordScale: [0, 2, 3, 5, 6, 8, 10] },

  // 属七 / 属九 / 属十三 / 变化属和弦
  "7":       { bass: 0, tones: [4, 10, 14, 21],   chordScale: [0, 2, 4, 5, 7, 9, 10] },
  "7sus4":   { bass: 0, tones: [5, 10, 14, 19],   chordScale: [0, 2, 5, 7, 9, 10] },
  "9":       { bass: 0, tones: [4, 10, 14, 19],   chordScale: [0, 2, 4, 5, 7, 9, 10] },
  "9#11":    { bass: 0, tones: [4, 10, 14, 18],   chordScale: [0, 2, 4, 6, 7, 9, 10] },
  "13":      { bass: 0, tones: [4, 10, 14, 21],   chordScale: [0, 2, 4, 5, 7, 9, 10] },
  "13b9":    { bass: 0, tones: [4, 10, 13, 21],   chordScale: [0, 1, 4, 7, 9, 10] },
  "7b9":     { bass: 0, tones: [4, 10, 13, 19],   chordScale: [0, 1, 4, 7, 10] },
  "7#9":     { bass: 0, tones: [4, 10, 15, 19],   chordScale: [0, 3, 4, 7, 10] },
  "7#5":     { bass: 0, tones: [4, 8, 10, 14],    chordScale: [0, 2, 4, 6, 8, 10] },
  "dim7":    { bass: 0, tones: [3, 6, 9, 12],     chordScale: [0, 3, 6, 9] },
};

/**
 * 解析和弦记号，如 "Dmaj9", "Gm6", "A13", "D6/9", "F#m7", "D/A"
 */
export function parseChord(symbol) {
  const clean = symbol.trim();
  // 处理斜杠低音（但保留 6/9）
  let main = clean;
  let slashBass = null;
  const slashIdx = clean.lastIndexOf("/");
  if (slashIdx > 0 && !clean.endsWith("6/9")) {
    main = clean.slice(0, slashIdx);
    slashBass = clean.slice(slashIdx + 1);
  }

  const m = /^([A-G][#b]?)(.*)$/.exec(main);
  if (!m) throw new Error(`无法解析和弦: "${symbol}"`);
  const rootName = m[1];
  const quality = m[2];
  const rootPc = NOTE_TO_PC[rootName];
  const bassPc = slashBass ? NOTE_TO_PC[slashBass] : rootPc;

  const spec = QUALITY_VOICINGS[quality];
  if (!spec) {
    throw new Error(`暂不支持的和弦质量 "${quality}" (来自 "${symbol}")`);
  }

  return {
    symbol: clean,
    rootName,
    rootPc,
    bassPc,
    quality,
    tones: spec.tones,
    chordScale: spec.chordScale,
  };
}

/**
 * 计算与上一个和弦声部距离最小的左手 Comping 排列（放在温暖中音区 [lo, hi]）
 * 默认音域 F3 (53) ~ E4 (64)，避免与低音打架，也避让右手高音旋律！
 */
export function voiceLeadChord(chordSymbol, prevNotes = null, { lo = 52, hi = 66, maxVoices = 4 } = {}) {
  const c = parseChord(chordSymbol);
  const pcs = c.tones.slice(0, maxVoices).map((iv) => (c.rootPc + iv) % 12);

  // 生成所有落在 [lo, hi] 附近的候选音高集合（以各音为中心展开排列）
  const center = prevNotes && prevNotes.length
    ? prevNotes.reduce((a, b) => a + b, 0) / prevNotes.length
    : (lo + hi) / 2;

  const chosen = pcs.map((pc) => {
    let best = null;
    let bestDist = Infinity;
    for (let oct = 2; oct <= 5; oct++) {
      const midi = (oct + 1) * 12 + pc;
      if (midi < lo - 2 || midi > hi + 2) continue;
      // 如果有前序和弦，优先贴近前序和弦中最近的音；否则贴近 center
      const dist = prevNotes && prevNotes.length
        ? Math.min(...prevNotes.map((p) => Math.abs(p - midi))) + Math.abs(midi - center) * 0.2
        : Math.abs(midi - center);
      if (dist < bestDist) {
        bestDist = dist;
        best = midi;
      }
    }
    return best ?? (4 * 12 + pc);
  });

  // 去重并升序排列
  const unique = [...new Set(chosen)].sort((a, b) => a - b);

  // 防止和弦顶部撞进旋律下方太高，若整体偏高则把最高音翻低八度
  while (unique.length > 1 && unique[unique.length - 1] > hi + 1 && unique[unique.length - 1] - 12 >= lo - 2) {
    const top = unique.pop();
    if (!unique.includes(top - 12)) unique.unshift(top - 12);
    unique.sort((a, b) => a - b);
  }
  return unique;
}

/**
 * 获取低音根音 MIDI（落在钢琴低音温暖区 D2=38 ~ D3=50）
 */
export function getBassRootMidi(chordSymbol, lo = 38, hi = 50) {
  const c = parseChord(chordSymbol);
  for (let oct = 1; oct <= 3; oct++) {
    const m = (oct + 1) * 12 + c.bassPc;
    if (m >= lo && m <= hi) return m;
  }
  return 36 + c.bassPc;
}

/**
 * 为指定小节生成自然流畅的爵士低音线（Two-Feel 或 Four-Beat Walking）
 * style: "two_feel" | "walking" | "stop" | "final"
 */
export function generateBassLineForBar(chordEvents, nextBarFirstChord, style = "two_feel") {
  // chordEvents: Array<{ beat, chord }> within 0..4
  const notes = [];
  const nextRoot = nextBarFirstChord ? getBassRootMidi(nextBarFirstChord, 38, 50) : null;

  if (style === "stop") {
    const root = getBassRootMidi(chordEvents[0].chord, 38, 50);
    notes.push({ pitch: root, startBeat: 0, durationBeats: 0.75, velocity: 78 });
    return notes;
  }

  if (style === "final") {
    const root = getBassRootMidi(chordEvents[0].chord, 38, 50);
    notes.push({ pitch: root, startBeat: 0, durationBeats: 3.8, velocity: 72 });
    return notes;
  }

  if (chordEvents.length >= 2) {
    // 一小节两个和弦（如 beat 0 和 beat 2）
    const r0 = getBassRootMidi(chordEvents[0].chord, 38, 50);
    const c0 = parseChord(chordEvents[0].chord);
    const r1 = getBassRootMidi(chordEvents[1].chord, 38, 50);
    const c1 = parseChord(chordEvents[1].chord);

    if (style === "two_feel") {
      notes.push({ pitch: r0, startBeat: 0, durationBeats: 1.85, velocity: 68 });
      notes.push({ pitch: r1, startBeat: 2, durationBeats: 1.85, velocity: 66 });
    } else {
      // Walking: 0=root0, 1=5th/3rd approach to r1, 2=root1, 3=chromatic approach to nextRoot
      const step1 = Math.abs(r1 - r0) <= 2 ? r0 + (c0.tones[0] <= 4 ? c0.tones[0] : 4) : (r1 > r0 ? r1 - 1 : r1 + 1);
      const step3 = nextRoot !== null
        ? (Math.abs(nextRoot - r1) > 1 ? (nextRoot > r1 ? nextRoot - 1 : nextRoot + 1) : r1 + (c1.tones[0] <= 4 ? c1.tones[0] : 4))
        : r1 + 7;
      notes.push(
        { pitch: r0, startBeat: 0, durationBeats: 0.92, velocity: 70 },
        { pitch: clampBass(step1), startBeat: 1, durationBeats: 0.92, velocity: 63 },
        { pitch: r1, startBeat: 2, durationBeats: 0.92, velocity: 69 },
        { pitch: clampBass(step3), startBeat: 3, durationBeats: 0.92, velocity: 64 },
      );
    }
    return notes;
  }

  // 一小节单个和弦
  const r0 = getBassRootMidi(chordEvents[0].chord, 38, 50);
  const c0 = parseChord(chordEvents[0].chord);
  const third = clampBass(r0 + (c0.tones[0] <= 4 ? c0.tones[0] : 4));
  const fifth = clampBass(r0 + 7);
  const approach = nextRoot !== null
    ? (nextRoot === r0 ? clampBass(r0 + 7) : (nextRoot > r0 ? nextRoot - 1 : nextRoot + 1))
    : fifth;

  if (style === "two_feel") {
    notes.push(
      { pitch: r0, startBeat: 0, durationBeats: 1.85, velocity: 68 },
      { pitch: fifth, startBeat: 2, durationBeats: 1.85, velocity: 63 },
    );
  } else {
    notes.push(
      { pitch: r0, startBeat: 0, durationBeats: 0.92, velocity: 71 },
      { pitch: third, startBeat: 1, durationBeats: 0.92, velocity: 64 },
      { pitch: fifth, startBeat: 2, durationBeats: 0.92, velocity: 68 },
      { pitch: clampBass(approach), startBeat: 3, durationBeats: 0.92, velocity: 64 },
    );
  }
  return notes;
}

function clampBass(midi, lo = 36, hi = 53) {
  let m = midi;
  while (m < lo) m += 12;
  while (m > hi) m -= 12;
  return m;
}
