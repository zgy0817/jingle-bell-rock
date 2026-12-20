/**
 * 欢快暖冬圣诞爵士钢琴生成器（输出带 role 元数据的洁净 Swing 音符，由专用 pianist.mjs 统一做人类演奏精修）
 */

import { noteToMidi, parseChord, voiceLeadChord, getBassRootMidi, generateBassLineForBar } from "../theory/chords.mjs";
import { applySwingToNote } from "../groove/swing.mjs";

function normalizeNoteItem(item, defaultVel = 98, defaultGate = 0.86) {
  if (Array.isArray(item)) {
    const [pitch, beat, dur, vel = defaultVel, opts = {}] = item;
    return { pitch: noteToMidi(pitch), beat, dur, vel, gate: defaultGate, ...opts };
  }
  return {
    pitch: noteToMidi(item.pitch ?? item.note),
    beat: item.beat,
    dur: item.dur ?? item.duration,
    vel: item.vel ?? item.velocity ?? defaultVel,
    harmony: item.harmony ?? null,
    chord: item.chord ?? null, // 支持单次同时弹奏多个和弦音（爵士双音/三音块状复音旋律！）
    grace: item.grace ?? null,
    straight: item.straight ?? false,
    gate: item.gate ?? defaultGate,
  };
}

export function normalizeBarChords(barChords) {
  if (typeof barChords === "string") return [{ beat: 0, chord: barChords }];
  if (Array.isArray(barChords)) {
    if (barChords.length === 0) return [];
    if (typeof barChords[0] === "string") {
      const step = 4 / barChords.length;
      return barChords.map((chord, idx) => ({ beat: idx * step, chord }));
    }
    return barChords;
  }
  return [];
}

function pickWarmHarmonyBelow(melodyMidi, chordSymbol) {
  const c = parseChord(chordSymbol);
  const scalePcs = new Set(c.chordScale.map((iv) => (c.rootPc + iv) % 12));
  for (const offset of [4, 3, 5, 8, 9, 7]) {
    const cand = melodyMidi - offset;
    if (scalePcs.has(((cand % 12) + 12) % 12) && cand >= 58) return cand;
  }
  return null;
}

export function generatePianoTrack(sections, { swing = 0.64 }) {
  const notes = [];
  const ccs = [
    { cc: 7, value: 112, beat: 0 },
    { cc: 20, value: 32, beat: 0 }, // String Resonance 温暖木质共鸣
    { cc: 21, value: 42, beat: 0 }, // Hammer 柔和毛毡敲击（告别尖锐塑料/金属敲击声）
    { cc: 22, value: 14, beat: 0 }, // Pedal Noise 降噪
    { cc: 72, value: 40, beat: 0 }, // Release 温暖自然收尾
  ];

  const flatBars = [];
  for (const sec of sections) {
    const barCount = sec.chords.length;
    for (let i = 0; i < barCount; i++) {
      const ov = sec.barOverrides?.[i] ?? {};
      flatBars.push({
        section: sec,
        barInSection: i,
        chords: normalizeBarChords(sec.chords[i]),
        melody: (sec.melody?.[i] ?? []).map((it) => normalizeNoteItem(it, 100, 0.86)),
        fills: (sec.fills?.[i] ?? []).map((it) => normalizeNoteItem(it, 88, 0.74)),
        compStyle: ov.compStyle ?? sec.pianoStyle ?? "stride_bounce",
        bassStyle: ov.bassStyle ?? sec.bassStyle ?? "two_feel",
        harmonizeMelody: ov.harmonizeMelody ?? sec.harmonizeMelody ?? false,
        pedalMode: ov.pedalMode ?? sec.pedalMode ?? "crisp",
        energy: ov.energy ?? sec.energy ?? 1.0,
      });
    }
  }

  let prevVoicing = null;

  for (let b = 0; b < flatBars.length; b++) {
    const bar = flatBars[b];
    const barStart = b * 4;
    const nextBarFirstChord = flatBars[b + 1]?.chords?.[0]?.chord ?? null;

    // 收集本小节（含上一小节延音）所有右手声部（主旋律 + 和声/块状复音 + 加花）的时间窗口，用于按拍动态避让，彻底消除左右手交叉与同音碰撞！
    const rhWindows = [];
    for (const pm of (flatBars[b - 1]?.melody ?? [])) {
      if (pm.beat + pm.dur > 4.05) {
        const endInCur = pm.beat + pm.dur - 4.0;
        rhWindows.push({ start: 0, end: endInCur, pitch: pm.pitch });
        if (pm.harmony) rhWindows.push({ start: 0, end: endInCur, pitch: noteToMidi(pm.harmony) });
        if (Array.isArray(pm.chord)) {
          for (const cn of pm.chord) rhWindows.push({ start: 0, end: endInCur, pitch: noteToMidi(cn) });
        }
      }
    }
    const pushRhItem = (it) => {
      const s = it.beat;
      const e = it.beat + it.dur;
      rhWindows.push({ start: s, end: e, pitch: it.pitch });
      if (it.harmony) rhWindows.push({ start: s, end: e, pitch: noteToMidi(it.harmony) });
      if (Array.isArray(it.chord)) {
        for (const cn of it.chord) rhWindows.push({ start: s, end: e, pitch: noteToMidi(cn) });
      }
    };
    for (const m of bar.melody) pushRhItem(m);
    for (const f of bar.fills) pushRhItem(f);

    const compTopLimitAt = (beatInBar, durBeats = 0.5) => {
      const winStart = beatInBar - 0.35;
      const winEnd = beatInBar + Math.max(0.45, durBeats);
      let minRh = 76;
      for (const w of rhWindows) {
        if (w.end >= winStart && w.start <= winEnd && w.pitch < minRh) {
          minRh = w.pitch;
        }
      }
      return Math.min(64, minRh - 2);
    };

    const chordAtBeat = (beatInBar) => {
      let active = bar.chords[0]?.chord ?? "D6";
      for (const ce of bar.chords) {
        if (beatInBar >= ce.beat) active = ce.chord;
      }
      return active;
    };

    // --- 0. 钢琴段落力度呼吸阶梯（与鼓组 energy 情绪曲线同步起落，告别全曲钢琴力度“一条直线”！） ---
    // 每小节的能量随段落起伏，局部过门使用单独的能量设置。
    // 在 Outro 最后 3 小节星光渐慢时主动柔和收敛，营造壁炉落幕呼吸感！
    const isOutroSparkleTail = bar.section.id === "outro_c" && bar.barInSection >= 10;
    const effEnergy = isOutroSparkleTail
      ? Math.max(0.84, bar.energy - (bar.barInSection - 9) * 0.10)
      : bar.energy;
    const melEnergyScale = 0.78 + (effEnergy - 0.84) * 0.74;  // 0.78x (Intro) -> 1.02x (Bridge 2)
    const fillEnergyScale = 0.76 + (effEnergy - 0.84) * 0.72;

    // --- 1. 右手主旋律 ---
    for (const m of bar.melody) {
      const absStart = barStart + m.beat;
      const swung = m.straight
        ? { startBeat: absStart, durationBeats: Math.max(0.1, m.dur * m.gate) }
        : applySwingToNote(absStart, m.dur, swing, m.gate);

      const activeChord = chordAtBeat(m.beat);
      const melVel = Math.max(48, Math.min(114, Math.round(m.vel * melEnergyScale)));

      if (m.grace) {
        notes.push({
          pitch: noteToMidi(m.grace),
          startBeat: Math.max(0, swung.startBeat - 0.072),
          durationBeats: 0.085,
          velocity: Math.round(melVel * 0.72),
          role: "fill",
        });
      }

      notes.push({
        pitch: m.pitch,
        startBeat: swung.startBeat,
        durationBeats: swung.durationBeats,
        velocity: melVel,
        role: "melody",
      });

      const explicitHarm = m.harmony ? noteToMidi(m.harmony) : null;
      const autoHarm = (!explicitHarm && bar.harmonizeMelody && m.dur >= 0.85 && m.pitch >= 67)
        ? pickWarmHarmonyBelow(m.pitch, activeChord)
        : null;
      const harmPitch = explicitHarm ?? autoHarm;
      if (harmPitch !== null) {
        notes.push({
          pitch: harmPitch,
          startBeat: swung.startBeat,
          durationBeats: swung.durationBeats * 0.92,
          velocity: Math.round(melVel * 0.76),
          role: "harmony",
        });
      }
      // 块状复音旋律：支持同一拍同时按下 2~3 个和弦内音（Red Garland / Oscar Peterson 经典手型！）
      if (Array.isArray(m.chord)) {
        m.chord.forEach((cn, ci) => {
          notes.push({
            pitch: noteToMidi(cn),
            startBeat: swung.startBeat,
            durationBeats: swung.durationBeats * 0.93,
            velocity: Math.round(melVel * (0.82 - ci * 0.04)),
            role: "harmony",
          });
        });
      }
    }

    // --- 2. 高音区圣诞加花 ---
    for (const f of bar.fills) {
      const absStart = barStart + f.beat;
      const swung = f.straight
        ? { startBeat: absStart, durationBeats: Math.max(0.08, f.dur * f.gate) }
        : applySwingToNote(absStart, f.dur, swing, f.gate);
      const fillVel = Math.max(46, Math.min(108, Math.round(f.vel * fillEnergyScale)));

      if (f.grace) {
        notes.push({
          pitch: noteToMidi(f.grace),
          startBeat: Math.max(0, swung.startBeat - 0.065),
          durationBeats: 0.075,
          velocity: Math.round(fillVel * 0.72),
          role: "fill",
        });
      }

      notes.push({
        pitch: f.pitch,
        startBeat: swung.startBeat,
        durationBeats: swung.durationBeats,
        velocity: fillVel,
        role: "fill",
      });

      if (f.harmony) {
        notes.push({
          pitch: noteToMidi(f.harmony),
          startBeat: swung.startBeat,
          durationBeats: swung.durationBeats * 0.9,
          velocity: Math.round(fillVel * 0.8),
          role: "harmony",
        });
      }
      if (Array.isArray(f.chord)) {
        f.chord.forEach((cn, ci) => {
          notes.push({
            pitch: noteToMidi(cn),
            startBeat: swung.startBeat,
            durationBeats: swung.durationBeats * 0.92,
            velocity: Math.round(fillVel * (0.84 - ci * 0.04)),
            role: "harmony",
          });
        });
      }
    }

    // --- 3. 左手低音与爵士 Comping ---
    const addBass = (chordSymbol, beatInBar, durBeats, vel, octShift = 0, useSwing = false) => {
      const root = getBassRootMidi(chordSymbol, 38, 50) + octShift;
      const t = useSwing
        ? applySwingToNote(barStart + beatInBar, durBeats, swing, 0.85)
        : { startBeat: barStart + beatInBar, durationBeats: durBeats };
      notes.push({
        pitch: root,
        startBeat: t.startBeat,
        durationBeats: t.durationBeats,
        velocity: vel,
        role: "bass",
      });
    };

    const addChordStab = (chordSymbol, beatInBar, durBeats, baseVel, {
      useSwing = true,
      gate = 0.62,
      maxVoices = 3,
    } = {}) => {
      const hiLimit = compTopLimitAt(beatInBar, durBeats);
      // 当右手临时下探到中低音区做加花（如 F#3=54）时，左手和弦自动优雅让路给行走低音与右手，绝不交叉打架！
      if (hiLimit < 54) return;
      const effectiveLo = hiLimit < 58 ? 48 : 52;
      const effectiveMaxVoices = hiLimit < 58 ? Math.min(2, maxVoices) : maxVoices;

      const voiced = voiceLeadChord(chordSymbol, prevVoicing, {
        lo: effectiveLo,
        hi: hiLimit,
        maxVoices: effectiveMaxVoices,
      }).filter((p) => p <= hiLimit);
      if (voiced.length === 0) return;

      prevVoicing = voiced;
      const t = useSwing
        ? applySwingToNote(barStart + beatInBar, durBeats, swing, gate)
        : { startBeat: barStart + beatInBar, durationBeats: durBeats * gate };

      voiced.forEach((p) => {
        notes.push({
          pitch: p,
          startBeat: t.startBeat,
          durationBeats: Math.max(0.1, t.durationBeats),
          velocity: baseVel,
          role: "comp",
        });
      });
    };

    const compVel = Math.round(54 + (effEnergy - 0.80) * 52); // Intro ~56 -> Head A1 ~58 -> B1 ~69 -> B2 ~73
    const bassVel = Math.round(58 + (effEnergy - 0.80) * 48); // Intro ~60 -> Head A1 ~62 -> B1 ~71 -> B2 ~76
    const c0 = bar.chords[0].chord;
    const c1 = bar.chords[1]?.chord ?? c0;

    if (bar.compStyle === "stop_time_1") {
      addBass(c0, 0.0, 0.55, bassVel + 16);
      addChordStab(c0, 0.0, 0.58, compVel + 16, { useSwing: false, gate: 0.72, maxVoices: 4 });
    } else if (bar.compStyle === "stop_time_2") {
      // 第 1 拍干脆急停，留白至 beat 2.4，随后第 3-4 拍以半音上行低音 + 渐强属和弦强力推进回主歌！
      addBass(c0, 0.0, 0.5, bassVel + 14);
      addChordStab(c0, 0.0, 0.55, compVel + 14, { useSwing: false, gate: 0.68, maxVoices: 4 });
      // 从副歌回主歌的强烈推进感（A2 -> B2 -> C#3 上行助跑 + 渐强属和弦抢拍！）
      notes.push({ pitch: noteToMidi("A2"), startBeat: barStart + 2.5, durationBeats: 0.42, velocity: bassVel + 8, role: "bass" });
      notes.push({ pitch: noteToMidi("B2"), startBeat: barStart + 3.0, durationBeats: 0.42, velocity: bassVel + 14, role: "bass" });
      notes.push({ pitch: noteToMidi("C#3"), startBeat: barStart + 3.5, durationBeats: 0.42, velocity: bassVel + 20, role: "bass" });
      addChordStab("A13", 2.5, 0.45, compVel + 12, { gate: 0.68, maxVoices: 4 });
      addChordStab("A7#5", 3.5, 0.42, compVel + 18, { gate: 0.72, maxVoices: 4 });
    } else if (bar.compStyle === "push_to_bridge_1") {
      // 进副歌前第 7 小节（"In the frosty AIR—"）：密集行走低音 + 递增切分和弦酝酿推力！
      const bassNotes = generateBassLineForBar(bar.chords, nextBarFirstChord, "walking");
      for (const bn of bassNotes) {
        notes.push({
          pitch: bn.pitch,
          startBeat: barStart + bn.startBeat,
          durationBeats: bn.durationBeats * 0.86,
          velocity: Math.round(bn.velocity * 1.04),
          role: "bass",
        });
      }
      addChordStab(c0, 0.5, 0.5, compVel + 2, { gate: 0.58, maxVoices: 3 });
      addChordStab(c1, 2.0, 0.52, compVel + 6, { useSwing: false, gate: 0.6, maxVoices: 4 });
      addChordStab(c1, 3.5, 0.58, compVel + 12, { gate: 0.72, maxVoices: 4 });
    } else if (bar.compStyle === "push_to_bridge_2") {
      // 进副歌前第 8 小节（"What a" -> "BRIGHT time!"）：
      // 浑厚八度低音上行（D2/D3 -> E2/E3 -> F2/F3 -> F#2/F#3）+ 强 D7(V7/IV，对应 C 调 C7 感！) 三全音推进直冲 Gmaj9！
      const climbBass = [
        ["D2", "D3", 0.0, 0.88, bassVel + 6],
        ["E2", "E3", 1.0, 0.88, bassVel + 10],
        ["F2", "F3", 2.0, 0.88, bassVel + 14],
        ["F#2", "F#3", 3.0, 0.88, bassVel + 20],
      ];
      for (const [pLo, pHi, bt, dur, vel] of climbBass) {
        notes.push({ pitch: noteToMidi(pLo), startBeat: barStart + bt, durationBeats: dur, velocity: Math.min(112, vel), role: "bass" });
        notes.push({ pitch: noteToMidi(pHi), startBeat: barStart + bt, durationBeats: dur * 0.82, velocity: Math.min(104, vel - 6), role: "bass" });
      }
      addChordStab("D6", 0.0, 0.62, compVel + 4, { useSwing: false, gate: 0.68, maxVoices: 4 });
      // 显式清晰排列 D7 属七和弦（核心三全音 F#3-C4 / C4-F#4 响亮醒目，零重复音高！）
      const pushD7Hits = [
        { beat: 1.5, dur: 0.62, vel: compVel + 12, pitches: ["F#3", "C4", "E4", "A4"] },
        { beat: 2.5, dur: 0.58, vel: compVel + 16, pitches: ["F#3", "A3", "C4", "E4"] },
        { beat: 3.5, dur: 0.46, vel: compVel + 20, pitches: ["F#3", "C4", "E4", "F#4"] },
      ];
      for (const h of pushD7Hits) {
        const t = applySwingToNote(barStart + h.beat, h.dur, swing, 0.76);
        for (const pn of h.pitches) {
          notes.push({
            pitch: noteToMidi(pn),
            startBeat: t.startBeat,
            durationBeats: Math.max(0.14, t.durationBeats),
            velocity: Math.min(114, h.vel),
            role: "comp",
          });
        }
      }
    } else if (bar.compStyle === "intro_leadin") {
      // 前奏第 4 小节（5-6s）：干脆“哒(0.0 Em9)—空—哒(1.5 A13b9)”强解决铺垫 -> 短吸气 -> 三音预告直入主旋律！
      addBass("Em9", 0.0, 0.42, bassVel);
      addChordStab("Em9", 0.0, 0.38, compVel, { useSwing: false, gate: 0.56, maxVoices: 3 });
      // beat 1.5（约 6.2s）短促有力 A13b9 属和弦收束“哒！”
      addBass("A13b9", 1.5, 0.42, bassVel + 6, 0, true);
      addChordStab("A13b9", 1.5, 0.38, compVel + 8, { gate: 0.56, maxVoices: 3 });
      // 短吸气后在 beat 3.5 轻扶一颗 C#3+A7 引入 D 大调主歌
      notes.push({ pitch: noteToMidi("C#3"), startBeat: barStart + 3.5, durationBeats: 0.4, velocity: bassVel + 6, role: "bass" });
      addChordStab("A7", 3.5, 0.34, compVel + 4, { gate: 0.68, maxVoices: 3 });
    } else if (bar.compStyle === "verse_breath_leadin") {
      // Verse 1 第 8 小节（进第二遍 Verse 2 前）：第 1 拍收住 -> 第 2-3 拍留白呼吸 -> 第 4 拍轻巧托起预告进入第二遍！
      addBass(c0, 0.0, 0.8, bassVel);
      addChordStab(c0, 0.0, 0.62, compVel - 2, { useSwing: false, gate: 0.6, maxVoices: 3 });
      notes.push({ pitch: noteToMidi("A2"), startBeat: barStart + 3.0, durationBeats: 0.75, velocity: bassVel + 2, role: "bass" });
      addChordStab("A7sus4", 3.5, 0.36, compVel + 2, { gate: 0.68, maxVoices: 3 });
    } else if (bar.compStyle === "solo_leadin") {
      // Verse 3 第 8 小节（1:04-1:05 进 Solo 前）：急停留白 + 俏皮爵士俱乐部敲门和弦（A13 -> Eb9#11 半音切入 Solo！）
      addBass(c0, 0.0, 1.1, bassVel + 4);
      addChordStab(c0, 0.0, 0.85, compVel + 4, { useSwing: false, gate: 0.68, maxVoices: 4 });
      addBass("A13", 2.5, 0.48, bassVel + 4, 0, true);
      addChordStab("A13", 2.5, 0.45, compVel + 6, { gate: 0.6, maxVoices: 3 });
      addBass("Eb9#11", 3.5, 0.42, bassVel + 8, 0, true);
      addChordStab("Eb9#11", 3.5, 0.38, compVel + 10, { gate: 0.62, maxVoices: 3 });
    } else if (bar.compStyle === "outro_sparkle") {
      // 尾奏第 12 小节（Eb9#11 -> Dmaj9#11）：温暖漂浮的三全音替代底托，托起高音雪花颤音与水晶瀑布！
      addBass(c0, 0.0, 1.85, bassVel + 2);
      addChordStab(c0, 0.0, 1.75, compVel + 2, { useSwing: false, gate: 0.88, maxVoices: 4 });
      addBass(c1, 2.0, 1.9, bassVel + 4);
      addChordStab(c1, 2.0, 1.85, compVel + 4, { useSwing: false, gate: 0.9, maxVoices: 4 });
    } else if (bar.compStyle === "final_bell") {
      // 尾奏第 13 小节：温暖篝火大广度滚奏，留出 6-7 八度空间给 3 颗错落的 Bling-Bling 钻石星光！
      addBass(c0, 0.0, 4.0, bassVel + 4);
      const bellArp = [
        "D2", "A2", "F#3", "C#4", "E4", "G#4", "A4", "C#5", "E5", "F#5", "A5", "C#6",
      ].map(noteToMidi);
      bellArp.forEach((p, idx) => {
        notes.push({
          pitch: p,
          startBeat: barStart + 0.03 + idx * 0.068,
          durationBeats: Math.max(2.9, 4.2 - idx * 0.05),
          velocity: Math.min(104, Math.round(58 + idx * 3.1)),
          role: "final_arp",
        });
      });
    } else if (bar.chords.length >= 3) {
      // 精炼减七/经过和弦小节（如 D6 -> Bm7 -> D#dim7@3.5 精准衔接 "and"，低音 D# -> E 清晰滑入 Em9！）
      for (let ci = 0; ci < bar.chords.length; ci++) {
        const ce = bar.chords[ci];
        const nextBeat = ci + 1 < bar.chords.length ? bar.chords[ci + 1].beat : 4.0;
        const span = Math.max(0.45, nextBeat - ce.beat);
        const isOffbeat = Math.abs(ce.beat % 1) > 0.05;
        const isDimPassing = ce.chord.includes("dim");
        const passBoost = isDimPassing ? 6 : Math.min(4, ci * 2);
        addBass(ce.chord, ce.beat, Math.min(1.6, span * 0.88), bassVel + passBoost, 0, isOffbeat);
        addChordStab(ce.chord, ce.beat, Math.min(1.4, span * 0.94), compVel + passBoost, {
          useSwing: isOffbeat,
          gate: isDimPassing ? 0.92 : (span >= 1.5 ? 0.62 : 0.76),
          maxVoices: 4,
        });
      }
    } else if (bar.compStyle === "stride_bounce") {
      const pat = bar.barInSection % 4;
      const r0 = getBassRootMidi(c0, 38, 49);
      const r1 = bar.chords.length >= 2 ? getBassRootMidi(c1, 38, 49) : (r0 + 7 <= 52 ? r0 + 7 : r0 - 5);

      notes.push({ pitch: r0, startBeat: barStart + 0.0, durationBeats: 0.62, velocity: bassVel, role: "bass" });
      notes.push({ pitch: r1, startBeat: barStart + 2.0, durationBeats: 0.62, velocity: bassVel - 3, role: "bass" });

      if (pat === 0) {
        addChordStab(c0, 1.0, 0.52, compVel, { useSwing: false, gate: 0.56 });
        addChordStab(c1, 3.0, 0.52, compVel - 2, { useSwing: false, gate: 0.56 });
      } else if (pat === 1) {
        addChordStab(c0, 0.0, 0.45, compVel - 4, { useSwing: false, gate: 0.52 });
        addChordStab(c1, 1.5, 0.85, compVel + 4, { gate: 0.7 });
      } else if (pat === 2) {
        addChordStab(c0, 1.0, 0.48, compVel - 2, { useSwing: false, gate: 0.54 });
        addChordStab(c1, 2.5, 0.65, compVel + 2, { gate: 0.64 });
      } else {
        addChordStab(c1, 1.5, 0.72, compVel + 2, { gate: 0.62 });
        addChordStab(c1, 3.5, 0.4, compVel - 4, { gate: 0.52 });
      }
    } else if (bar.compStyle === "sparse_swing") {
      const bassNotes = generateBassLineForBar(bar.chords, nextBarFirstChord, bar.bassStyle);
      for (const bn of bassNotes) {
        notes.push({
          pitch: bn.pitch,
          startBeat: barStart + bn.startBeat,
          durationBeats: bn.durationBeats * 0.86,
          velocity: Math.round(bn.velocity * (0.94 + bar.energy * 0.08)),
          role: "bass",
        });
      }

      const pat = bar.barInSection % 4;
      if (pat === 0) {
        addChordStab(c0, 0.0, 0.48, compVel, { useSwing: false, gate: 0.52 });
        addChordStab(c1, 2.5, 0.62, compVel + 2, { gate: 0.6 });
      } else if (pat === 1) {
        addChordStab(c1, 1.5, 0.88, compVel + 4, { gate: 0.68 });
      } else if (pat === 2) {
        addChordStab(c0, 0.5, 0.52, compVel - 2, { gate: 0.56 });
        addChordStab(c1, 3.0, 0.48, compVel, { useSwing: false, gate: 0.54 });
      } else {
        addChordStab(c0, 1.5, 0.52, compVel + 2, { gate: 0.58 });
        addChordStab(c1, 3.5, 0.42, compVel + 4, { gate: 0.58 });
      }
    } else if (bar.compStyle === "bridge_lush") {
      const bassNotes = generateBassLineForBar(bar.chords, nextBarFirstChord, "walking");
      for (const bn of bassNotes) {
        notes.push({
          pitch: bn.pitch,
          startBeat: barStart + bn.startBeat,
          durationBeats: bn.durationBeats * 0.88,
          velocity: Math.round(bn.velocity * 1.02),
          role: "bass",
        });
      }
      if (bar.barInSection % 2 === 0) {
        addChordStab(c0, 0.0, 0.88, compVel + 4, { useSwing: false, gate: 0.72, maxVoices: 4 });
        addChordStab(c1, 2.5, 0.62, compVel - 2, { gate: 0.6, maxVoices: 3 });
      } else {
        addChordStab(c0, 0.0, 0.84, compVel + 4, { useSwing: false, gate: 0.72, maxVoices: 4 });
        addChordStab(c1, 1.5, 0.72, compVel, { gate: 0.64, maxVoices: 3 });
      }
    } else if (bar.compStyle === "solo_sparse") {
      const bassNotes = generateBassLineForBar(bar.chords, nextBarFirstChord, "walking");
      for (const bn of bassNotes) {
        notes.push({
          pitch: bn.pitch,
          startBeat: barStart + bn.startBeat,
          durationBeats: bn.durationBeats * 0.85,
          velocity: Math.round(bn.velocity * 1.0),
          role: "bass",
        });
      }
      const pat = bar.barInSection % 4;
      if (pat === 0) {
        addChordStab(c0, 0.0, 0.45, compVel, { useSwing: false, gate: 0.5 });
        addChordStab(c1, 2.5, 0.55, compVel - 2, { gate: 0.54 });
      } else if (pat === 1) {
        addChordStab(c1, 1.5, 0.68, compVel + 2, { gate: 0.58 });
      } else if (pat === 2) {
        addChordStab(c0, 0.5, 0.48, compVel, { gate: 0.52 });
        addChordStab(c1, 3.5, 0.42, compVel + 4, { gate: 0.54 });
      } else {
        addChordStab(c0, 0.0, 0.48, compVel + 2, { useSwing: false, gate: 0.54 });
      }
    } else if (bar.compStyle === "tag_hits") {
      addBass(c0, 0.5, 0.68, bassVel + 6, 0, true);
      addChordStab(c0, 0.5, 0.62, compVel + 8, { gate: 0.64, maxVoices: 4 });
      addBass(c1, 2.0, 0.72, bassVel + 4, 0, false);
      addChordStab(c1, 2.0, 0.62, compVel + 6, { useSwing: false, gate: 0.64, maxVoices: 4 });
      addChordStab(c1, 3.0, 0.52, compVel + 4, { useSwing: false, gate: 0.58, maxVoices: 3 });
    }

    // --- 4. 智能极简踏板 CC64（快加花/颤音/震音/半音滑行自动抬脚，颗粒晶莹零糊音！） ---
    const fastFillStart = bar.fills.length >= 3
      ? Math.min(...bar.fills.map((f) => f.beat))
      : null;

    if (bar.compStyle === "stop_time_1" || bar.compStyle === "stop_time_2") {
      ccs.push({ cc: 64, value: 0, beat: Math.max(0, barStart - 0.04) });
    } else if (bar.compStyle === "outro_sparkle") {
      // Bar 12：回归纯净华丽的 Bling-Bling 高音铃铛 + 水晶瀑布，双段干净换踏板绽放璀璨余韵！
      ccs.push({ cc: 64, value: 0, beat: Math.max(0, barStart - 0.04) });
      ccs.push({ cc: 64, value: 96, beat: barStart + 0.04 });
      ccs.push({ cc: 64, value: 0, beat: barStart + 1.84 });
      ccs.push({ cc: 64, value: 112, beat: barStart + 1.92 });
    } else if (bar.compStyle === "final_bell") {
      ccs.push({ cc: 64, value: 0, beat: Math.max(0, barStart - 0.06) });
      ccs.push({ cc: 64, value: 122, beat: barStart + 0.02 });
      ccs.push({ cc: 64, value: 0, beat: barStart + 5.2 });
    } else if (bar.pedalMode === "warm") {
      for (const ce of bar.chords) {
        // 若本小节后半有快加花/颤音/震音/Gospel 跑句，进入快音前自动抬踏板且不再重踩！
        if (fastFillStart !== null && ce.beat >= fastFillStart - 0.12) continue;
        const cb = barStart + ce.beat;
        if (cb > 0.04) ccs.push({ cc: 64, value: 0, beat: cb - 0.08 });
        ccs.push({ cc: 64, value: 66, beat: cb + 0.04 });
      }
      const liftBeat = fastFillStart !== null
        ? Math.max(barStart + 0.1, barStart + fastFillStart - 0.08)
        : barStart + 3.85;
      ccs.push({ cc: 64, value: 0, beat: liftBeat });
    } else {
      ccs.push({ cc: 64, value: 0, beat: barStart });
      const longNote = bar.melody.find((m) => m.dur >= 1.25);
      if (longNote && longNote.beat < 2.2) {
        const endCap = fastFillStart !== null
          ? Math.min(3.85, fastFillStart - 0.08, longNote.beat + longNote.dur - 0.1)
          : Math.min(3.85, longNote.beat + longNote.dur - 0.1);
        if (endCap > longNote.beat + 0.25) {
          ccs.push({ cc: 64, value: 62, beat: barStart + longNote.beat + 0.05 });
          ccs.push({ cc: 64, value: 0, beat: barStart + endCap });
        }
      }
    }
  }

  return {
    name: "Jazz Piano",
    channel: 0,
    program: 0,
    notes,
    ccs,
  };
}
