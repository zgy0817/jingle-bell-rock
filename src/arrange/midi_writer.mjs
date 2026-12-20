/**
 * 零依赖 Standard MIDI File (SMF Type 0 / Type 1) 编码器
 * 支持精确 tick 排序、Tempo/拍号元事件、音符(NoteOn/Off)、踏板(CC64)及轨道命名。
 */

import fs from "node:fs";
import path from "node:path";

export const DEFAULT_PPQ = 480;

function writeVarLen(value) {
  let v = Math.max(0, Math.round(value));
  let bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.push((v & 0x7f) | 0x80);
    v >>= 7;
  }
  bytes.reverse();
  return bytes;
}

function uint32BE(n) {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function uint16BE(n) {
  return [(n >>> 8) & 0xff, n & 0xff];
}

function encodeAscii(str) {
  return Array.from(Buffer.from(str, "utf8"));
}

/**
 * 将事件列表编码为单个 MTrk 字节数组
 * 事件结构: { tick, priority, data: number[] }
 * priority 顺序: 0=Meta, 1=NoteOff, 2=CC, 3=NoteOn（确保同 tick 先关音再开音，避免粘连或吞音）
 */
function buildTrackChunk(events, endOfTrackTick = null) {
  const sorted = [...events].sort((a, b) => {
    if (a.tick !== b.tick) return a.tick - b.tick;
    return (a.priority ?? 2) - (b.priority ?? 2);
  });

  const body = [];
  let prevTick = 0;
  for (const ev of sorted) {
    const tick = Math.max(prevTick, Math.round(ev.tick));
    const delta = tick - prevTick;
    prevTick = tick;
    body.push(...writeVarLen(delta), ...ev.data);
  }
  // End of Track meta event（可延后至固定尾音拍位，配合 sfizz --use-eot 完整保留自然混响/延音衰减）
  const eotDelta = endOfTrackTick !== null && endOfTrackTick > prevTick
    ? Math.round(endOfTrackTick - prevTick)
    : 0;
  body.push(...writeVarLen(eotDelta), 0xff, 0x2f, 0x00);

  return [
    0x4d, 0x54, 0x72, 0x6b, // "MTrk"
    ...uint32BE(body.length),
    ...body,
  ];
}

/**
 * 将高级音乐事件转换为底层 MIDI 事件
 * track = {
 *   name: string,
 *   channel: number (0-15),
 *   notes: Array<{ pitch, startBeat, durationBeats, velocity }>,
 *   ccs?: Array<{ cc, value, beat }>
 * }
 */
export function buildMidiTrackEvents(track, ppq = DEFAULT_PPQ, includeTempoBpm = null) {
  const ch = (track.channel ?? 0) & 0x0f;
  const events = [];

  if (track.name) {
    const nameBytes = encodeAscii(track.name);
    events.push({
      tick: 0,
      priority: 0,
      data: [0xff, 0x03, ...writeVarLen(nameBytes.length), ...nameBytes],
    });
  }

  if (includeTempoBpm !== null) {
    const usPerBeat = Math.round(60_000_000 / includeTempoBpm);
    events.push({
      tick: 0,
      priority: 0,
      data: [0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff],
    });
    // 4/4 Time Signature
    events.push({
      tick: 0,
      priority: 0,
      data: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08],
    });
  }

  if (track.program !== undefined && track.program !== null) {
    events.push({
      tick: 0,
      priority: 0,
      data: [0xc0 | ch, track.program & 0x7f],
    });
  }

  for (const cc of track.ccs ?? []) {
    const tick = Math.max(0, Math.round(cc.beat * ppq));
    const val = Math.max(0, Math.min(127, Math.round(cc.value)));
    events.push({
      tick,
      priority: 2,
      data: [0xb0 | ch, cc.cc & 0x7f, val],
    });
  }

  for (const n of track.notes ?? []) {
    const pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity)));
    const startTick = Math.max(0, Math.round(n.startBeat * ppq));
    const durTicks = Math.max(12, Math.round(n.durationBeats * ppq));
    const endTick = startTick + durTicks;

    events.push({
      tick: startTick,
      priority: 3,
      data: [0x90 | ch, pitch, vel],
    });
    events.push({
      tick: endTick,
      priority: 1,
      data: [0x80 | ch, pitch, 0],
    });
  }

  return events;
}

/**
 * 写入标准 MIDI 文件（单轨输出 Type 0，多轨输出 Type 1）
 */
export function writeMidiFile(filePath, { bpm = 120, ppq = DEFAULT_PPQ, tracks = [], endOfTrackBeat = null }) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  const format = tracks.length <= 1 ? 0 : 1;
  const eotTick = endOfTrackBeat !== null ? Math.round(endOfTrackBeat * ppq) : null;
  const chunks = [];

  if (format === 0) {
    const t = tracks[0] ?? { name: "Track 1", channel: 0, notes: [] };
    const events = buildMidiTrackEvents(t, ppq, bpm);
    chunks.push(buildTrackChunk(events, eotTick));
  } else {
    // Tempo / Conductor track
    const usPerBeat = Math.round(60_000_000 / bpm);
    const metaEvents = [
      { tick: 0, priority: 0, data: [0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff] },
      { tick: 0, priority: 0, data: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] },
    ];
    chunks.push(buildTrackChunk(metaEvents, eotTick));
    for (const t of tracks) {
      chunks.push(buildTrackChunk(buildMidiTrackEvents(t, ppq, null), eotTick));
    }
  }

  const header = [
    0x4d, 0x54, 0x68, 0x64, // "MThd"
    ...uint32BE(6),
    ...uint16BE(format),
    ...uint16BE(chunks.length),
    ...uint16BE(ppq),
  ];

  const allBytes = Buffer.from([...header, ...chunks.flat()]);
  fs.writeFileSync(filePath, allBytes);
  return { filePath, bytes: allBytes.length, format, tracks: chunks.length };
}
