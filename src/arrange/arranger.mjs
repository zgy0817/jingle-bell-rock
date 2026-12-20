/**
 * 编曲总控
 *   1. 读取 songs/<songId>/score.mjs
 *   2. 生成洁净 Swing 钢琴 & 爵士鼓轨道
 *   3. 统一经过「全局共享 Rubato 呼吸曲线 + 钢琴家/鼓手 Humanize 引擎」精修
 *   4. 导出 piano.mid、drums.mid、full.mid，以及 7 条独立鼓件分轨 MIDI（供分打击精混！）
 */

import path from "node:path";
import { pathToFileURL } from "node:url";
import { generatePianoTrack } from "./generators/piano.mjs";
import { generateDrumsTrack, splitDrumTrackByPiece } from "./generators/drums.mjs";
import { createRubatoCurve } from "./humanize/rubato.mjs";
import { humanizePianoTrack } from "./humanize/pianist.mjs";
import { humanizeDrumsTrack } from "./humanize/drummer.mjs";
import { writeMidiFile } from "./midi_writer.mjs";

export async function arrangeSong(songId, rootDir, { humanizePreset = null } = {}) {
  const scoreFile = path.join(rootDir, "songs", songId, "score.mjs");
  const mod = await import(`${pathToFileURL(scoreFile).href}?t=${Date.now()}`);
  const song = mod.default;

  const totalBars = song.sections.reduce((acc, s) => acc + s.chords.length, 0);

  // 自动收集所有停拍小节索引（传给 Rubato 曲线给自然气口）
  const stopBars = [];
  let cursor = 0;
  for (const sec of song.sections) {
    for (let i = 0; i < sec.chords.length; i++) {
      const ov = sec.barOverrides?.[i];
      if (ov?.compStyle?.startsWith("stop_time") || ov?.drumStyle?.startsWith("stop_after")) {
        stopBars.push(cursor + i);
      }
    }
    cursor += sec.chords.length;
  }

  // 1. 生成基础乐句与律动
  const rawPiano = generatePianoTrack(song.sections, { swing: song.swing });
  const rawDrums = generateDrumsTrack(song.sections, { swing: song.swing });

  // 2. 构建乐队共享全局 Rubato 呼吸曲线（含最后 2 小节温暖渐慢）
  const preset = humanizePreset ?? song.humanize?.preset ?? "warm_swing";
  const rubato = createRubatoCurve({
    bpm: song.bpm,
    totalBars,
    seed: song.seed ?? 20261225,
    driftMs: song.humanize?.rubatoDriftMs ?? 14,
    stopBars,
    ritardBars: song.humanize?.ritardBars ?? 2,
    ritardMaxMs: song.humanize?.ritardMaxMs ?? 95,
  });

  // 3. 分别应用人类钢琴家与人类鼓手精修引擎
  const hPiano = humanizePianoTrack(rawPiano, {
    bpm: song.bpm,
    preset,
    seed: song.seed ?? 20261225,
    rubato,
  });
  const hDrums = humanizeDrumsTrack(rawDrums, {
    bpm: song.bpm,
    preset,
    seed: song.seed ?? 20261225,
    rubato,
  });

  const pianoTrack = hPiano.track;
  const drumsTrack = hDrums.track;
  const drumPieces = splitDrumTrackByPiece(drumsTrack);

  // 4. 导出所有 MIDI（结尾留 10 拍约 4.5 秒让 Bling-Bling 钻石星光与双重风铃完整消散）
  const midiDir = path.join(rootDir, "build", songId, "midi");
  const endOfTrackBeat = totalBars * 4 + 10;

  const pianoMidiPath = path.join(midiDir, "piano.mid");
  const drumsMidiPath = path.join(midiDir, "drums.mid");
  const fullMidiPath = path.join(midiDir, "full.mid");

  writeMidiFile(pianoMidiPath, { bpm: song.bpm, tracks: [pianoTrack], endOfTrackBeat });
  writeMidiFile(drumsMidiPath, { bpm: song.bpm, tracks: [drumsTrack], endOfTrackBeat });
  writeMidiFile(fullMidiPath, { bpm: song.bpm, tracks: [pianoTrack, drumsTrack], endOfTrackBeat });

  const drumPieceMidiPaths = {};
  for (const [pieceName, pieceTrack] of Object.entries(drumPieces)) {
    const pPath = path.join(midiDir, `drums_${pieceName}.mid`);
    writeMidiFile(pPath, { bpm: song.bpm, tracks: [pieceTrack], endOfTrackBeat });
    drumPieceMidiPaths[pieceName] = pPath;
  }

  let curBar = 1;
  const timeline = song.sections.map((s) => {
    const bars = s.chords.length;
    const startSec = ((curBar - 1) * 4 / song.bpm) * 60;
    const endSec = ((curBar - 1 + bars) * 4 / song.bpm) * 60;
    const item = {
      id: s.id,
      label: s.label,
      startBar: curBar,
      endBar: curBar + bars - 1,
      bars,
      startTime: formatTime(startSec),
      endTime: formatTime(endSec),
    };
    curBar += bars;
    return item;
  });

  return {
    song,
    totalBars,
    estimatedDurationSec: Number(((totalBars * 4 / song.bpm) * 60).toFixed(1)),
    pianoNotes: pianoTrack.notes.length,
    drumsNotes: drumsTrack.notes.length,
    humanize: {
      preset,
      piano: hPiano.stats,
      drums: hDrums.stats,
    },
    midi: {
      pianoMidiPath,
      drumsMidiPath,
      fullMidiPath,
      drumPieces: drumPieceMidiPaths,
    },
    timeline,
  };
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
