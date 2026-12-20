import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import song from "../../src/songs/jingle_bell_rock/score.mjs";
import { generatePianoTrack, normalizeBarChords } from "../../src/arrange/generators/piano.mjs";
import { generateDrumsTrack } from "../../src/arrange/generators/drums.mjs";
import { createRubatoCurve } from "../../src/arrange/humanize/rubato.mjs";
import { humanizePianoTrack } from "../../src/arrange/humanize/pianist.mjs";
import { humanizeDrumsTrack } from "../../src/arrange/humanize/drummer.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "../..");
const SRC_ROOT = path.join(PKG_ROOT, "src");
const output = process.argv.includes("--reproduced") ? path.join(PKG_ROOT, "Reproduced") : PKG_ROOT;
const WEB_DIR = path.join(output, "web");
fs.mkdirSync(path.join(WEB_DIR, "data"), { recursive: true });

// Sync final MP3 to package root Jingle_Bell_Rock_Final.mp3
const srcMp3 = path.join(SRC_ROOT, "build", "jingle_bell_rock", "master", "jingle_bell_rock_final.mp3");
const dstMp3 = path.join(output, "Jingle_Bell_Rock_Final.mp3");
if (fs.existsSync(srcMp3)) {
  fs.copyFileSync(srcMp3, dstMp3);
}

const bpm = song.bpm;
const secPerBeat = 60 / bpm;
const totalBars = song.sections.reduce((s, x) => s + x.chords.length, 0);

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

const rubato = createRubatoCurve({
  bpm,
  totalBars,
  seed: song.seed,
  driftMs: song.humanize.rubatoDriftMs,
  stopBars,
  ritardBars: song.humanize.ritardBars,
  ritardMaxMs: song.humanize.ritardMaxMs,
});

const rawPiano = generatePianoTrack(song.sections, { swing: song.swing });
const rawDrums = generateDrumsTrack(song.sections, { swing: song.swing });
const hPiano = humanizePianoTrack(rawPiano, { bpm, preset: "warm_swing", seed: song.seed, rubato }).track;
const hDrums = humanizeDrumsTrack(rawDrums, { bpm, preset: "warm_swing", seed: song.seed, rubato }).track;

const roleToCode = { melody: 0, harmony: 1, fill: 2, comp: 3, bass: 4, final_arp: 5 };
const groupToIdx = { kick: 0, snare: 1, hihat: 2, ride: 3, hitom: 4, lotom: 5, crashes: 6 };

const sectionLabels = {
  intro: { short: "Intro", zh: "铃声前奏", en: "Jingle Intro", mood: "实录壁炉 + 铃声前奏 + 哒空哒解决", moodEn: "Field fireplace + high-register chimes + dominant pickup" },
  verse_a1: { short: "Head A1", zh: "呈示主题 A1", en: "Head Theme A1", mood: "闭镲 Swing + 急停重启（32小节 AABC 主题起点）", moodEn: "Tight hi-hat swing + stop-restart (32-bar AABC head)" },
  verse_a2: { short: "Head A2", zh: "呈示主题 A2", en: "Head Theme A2", mood: "Ride 切入 + 半音下滑 + D7 副属推进", moodEn: "Bright ride entry + chromatic planing + D7 drive" },
  bridge_1: { short: "Bridge B1", zh: "对比桥段 B1", en: "Contrasting Bridge B1", mood: "IV→iv 转色 + 高音颤音 + Stop-Time 属停顿", moodEn: "IV→iv color shift + trill channel + mid-register stop-time" },
  verse_c1: { short: "Head C", zh: "主题收束 C", en: "Head Resolution C", mood: "B9 & Gm6 转色 + 蓝调敲门完成首遍 32 小节循环", moodEn: "B9 & Gm6 backdoor shift closing first 32-bar chorus" },
  solo_a: { short: "Solo A", zh: "即兴独奏 A", en: "Piano Improv Solo A", mood: "基于 A 段和声：块状复音 + 鼓手独白应答", moodEn: "Over A changes: block chords + drum solo trade" },
  solo_b: { short: "Solo B", zh: "即兴独奏 B", en: "Piano Improv Solo B", mood: "基于 B 段和声：Bebop 跑句 + 蓝调震音落到吊镲余音", moodEn: "Over B changes: bebop lines + a blues tremolo and a ringing crash" },
  a2_reprise: { short: "Reprise A", zh: "主题再现 A'", en: "Theme Reprise A'", mood: "Ride 由暗转亮，第三小节双音增多，渐强进入第二次副歌", moodEn: "The ride brightens as the theme returns. The texture thickens with more dyads in bar three on the way to Bridge B2." },
  bridge_2: { short: "Bridge B2", zh: "华彩桥段 B2", en: "Climax Bridge B2", mood: "锁手和弦接八音上行，钢琴与通鼓呼应", moodEn: "Locked hands, an eight-note rise and a brief exchange with the toms" },
  outro_c: { short: "C' · Coda", zh: "终结与尾声", en: "Finale C' & Coda", mood: "终结段 C' + 变彩三重 Tag + 半音属九渐慢尾声", moodEn: "Finale C' + reharmonized triple tag + ritardando coda" },
};

const sections = [];
const chords = [];
let bIdx = 0;
for (const sec of song.sections) {
  const startBar = bIdx + 1;
  const endBar = bIdx + sec.chords.length;
  const startBeat = bIdx * 4;
  const endBeat = (bIdx + sec.chords.length) * 4;
  const startSec = Number(((startBeat + rubato(startBeat)) * secPerBeat).toFixed(3));
  const endSec = Number(((endBeat + rubato(endBeat)) * secPerBeat).toFixed(3));

  const dNotes = hDrums.notes.filter((n) => n.startBeat >= startBeat && n.startBeat < endBeat);
  const pAllNotes = hPiano.notes.filter((n) => n.startBeat >= startBeat && n.startBeat < endBeat);
  const pMelNotes = pAllNotes.filter((n) => n.role === "melody");
  const drumAvgV = dNotes.length ? Number((dNotes.reduce((s, n) => s + n.velocity, 0) / dNotes.length).toFixed(1)) : 0;
  const pianoAllV = pAllNotes.length ? Number((pAllNotes.reduce((s, n) => s + n.velocity, 0) / pAllNotes.length).toFixed(1)) : 0;
  const pianoMelV = pMelNotes.length ? Number((pMelNotes.reduce((s, n) => s + n.velocity, 0) / pMelNotes.length).toFixed(1)) : 0;

  sections.push({
    id: sec.id,
    short: sectionLabels[sec.id].short,
    zh: sectionLabels[sec.id].zh,
    en: sectionLabels[sec.id].en,
    mood: sectionLabels[sec.id].mood,
    moodEn: sectionLabels[sec.id].moodEn,
    startBar,
    endBar,
    bars: sec.chords.length,
    startSec,
    endSec,
    energy: sec.energy,
    drumAvgV,
    drumHits: dNotes.length,
    pianoAllV,
    pianoMelV,
    pianoNotes: pAllNotes.length,
  });

  for (let i = 0; i < sec.chords.length; i++) {
    const barChords = normalizeBarChords(sec.chords[i]);
    for (const ce of barChords) {
      const absB = (bIdx + i) * 4 + ce.beat;
      const tSec = Number(((absB + rubato(absB)) * secPerBeat).toFixed(3));
      chords.push({ t: tSec, c: ce.chord, b: bIdx + i + 1, s: sec.id });
    }
  }
  bIdx += sec.chords.length;
}

// Compact piano notes: [tSec, durSec, pitch, vel, roleCode]
const piano = hPiano.notes.map((n) => [
  Number((n.startBeat * secPerBeat).toFixed(3)),
  Number((n.durationBeats * secPerBeat).toFixed(3)),
  n.pitch,
  n.velocity,
  roleToCode[n.role] ?? 0,
]);

// Compact drum hits: [tSec, groupIdx, vel]
const drums = hDrums.notes.map((n) => [
  Number((n.startBeat * secPerBeat).toFixed(3)),
  groupToIdx[n.group] ?? 1,
  n.velocity,
]);

// Exact highlight cues mapped to real song timestamps
const beatToSec = (bar1Based, beatInBar = 0) => {
  const b = (bar1Based - 1) * 4 + beatInBar;
  return Number(((b + rubato(b)) * secPerBeat).toFixed(2));
};

const cues = [
  { id: "intro_bloom", t: 0.0, end: 3.64, bar: 1, tag: "混音 · 环境声", title: "窗外风声与炉火错开淡入", titleEn: "Window wind and fireplace fade in separately", desc: "右侧窗风先掠过，左侧壁炉实录随后淡入。钢琴用两小节逐步展开。" },
  { id: "intro_da", t: beatToSec(4, 0), end: beatToSec(5, 0.5), bar: 4, tag: "钢琴 × 鼓", title: "前奏第 4 小节属和弦与三音引子", titleEn: "Bar 4 Dominant Chord and Three-Note Pickup", desc: "Em9 收住后，A13b9 与开镲、鼓边和底鼓同落。A4 → B4 → C#5 引出主题，最后一音下方有 A7 托住。" },
  { id: "head_a1_stop", t: beatToSec(8, 0), end: beatToSec(9, 0.5), bar: 8, tag: "鼓组变奏", title: "Head A1 踩镲收住与第四拍重启", titleEn: "Head A1 Hi-Hat Choke and Beat-Four Restart", desc: "第 8 小节约 13.56 秒踩合，14.25 秒军鼓重启。约 0.70 秒的鼓组空隙里，钢琴用 Bb5 滑向 B5，再落到 G5、E5。" },
  { id: "head_a1_begun", t: beatToSec(12, 0), end: beatToSec(13, 0.5), bar: 12, tag: "鼓组对话", title: "军鼓幽灵音与三连音衔接", titleEn: "Snare Ghost Notes and Triplet Pickup", desc: "第 12 小节军鼓先应答切分重音，第四拍三连音与钢琴 A4 → B4 → C#5 同步接入 Head A2。" },
  { id: "head_a2_dim", t: beatToSec(15, 0), end: beatToSec(16, 0.5), bar: 15, tag: "爵士和声", title: "D#dim7 (#Idim7) 减七经过和弦", titleEn: "D#dim7 Passing Chord", desc: "第 15 小节低音依次是 D2、B2、D#2。第四拍的 D#dim7 占一拍，低音再上行半音到下一小节的 E2。" },
  { id: "head_a2_snow", t: beatToSec(17, 0), end: beatToSec(18, 0), bar: 17, tag: "摇摆切分", title: "0.64 Swing 对称切分", titleEn: "Symmetrical Swing Syncopation", desc: "第 17 小节 F#4 到 G4、B4 到 A4 各隔一拍起音。钢琴留出短气口，行走低音与镲片继续摇摆。" },
  { id: "head_a2_slide", t: beatToSec(18, 2.3), end: beatToSec(19, 0.5), bar: 18, tag: "钢琴 × 鼓", title: "四声部半音下滑与 Ride Bell 应答", titleEn: "Chromatic Block Chords and Ride Bell Accents", desc: "第 18 小节在 A13 上方滑过 Gmaj7 → F#maj7 → Fmaj7。前两次由 Ride Bell 和鼓边应答，最后一次换开镲、军鼓和底鼓。" },
  { id: "head_a2_d7", t: beatToSec(20, 0), end: beatToSec(21, 1.0), bar: 20, tag: "副属和弦", title: "D7 (V7/IV) 八度低音上行入桥段 B1", titleEn: "D7 and Octave Bass Walk-Up into Bridge B1", desc: "第 20 小节以八度低音弹出 D → E → F → F#，切分和弦提前带出 D7 的 F# 与 C，下一小节落到 Gmaj9。" },
  { id: "b1_trill", t: beatToSec(24, 1.3), end: beatToSec(25, 0.5), bar: 24, tag: "钢琴技法", title: "Bridge B1 高音颤音 Trill", titleEn: "Bridge B1 Upper Trill", desc: "第 24 小节 A5、B5 交替六音，再落到 D6。约 42.48 秒抬踏板，42.52 秒起奏，快速音群的随机时差收至 ±1.6 ms。" },
  { id: "b1_bell", t: beatToSec(26, 2.0), end: beatToSec(27, 0.5), bar: 26, tag: "高音织体", title: "E9 高音分解点缀", titleEn: "E9 High-Register Arpeggio Sparkle", desc: "E9 和弦上点缀 B5 → F#6 → G#6 → E6+B5 高音区短音，留出空间切入急停。" },
  { id: "b1_stop", t: beatToSec(27, 0), end: beatToSec(29, 0.5), bar: 27, tag: "急停结构", title: "Bridge B1 中音区 Stop-Time", titleEn: "Bridge B1 Mid-Register Stop-Time", desc: "第 27 小节首拍齐击，右手以 A4、B4 继续旋律。第 28 小节末 E5 → G5 → A5 → C#6 接回 Head C。" },
  { id: "head_c_gm6", t: beatToSec(34, 0), end: beatToSec(35, 0.5), bar: 34, tag: "色彩和声", title: "Head C 的 Gm6 → C13 转色", titleEn: "Head C · Gm6 to C13", desc: "第 34 小节主旋律 Bb4 → Bb4 → D5 → E5，最后叠入 Bb4。这里从 C13 走向 E9，桥段里同一对和弦则接 Dmaj9。" },
  { id: "solo_entry", t: beatToSec(36, 0), end: beatToSec(37, 1.0), bar: 36, tag: "段落转场", title: "Eb9#11 三全音替代切入钢琴 Solo", titleEn: "Eb9#11 Tritone Substitution into Solo A", desc: "第 36 小节首拍底鼓与 Splash 同落，随后留白。后半小节用 A13 → Eb9#11 两次切分，低音 Eb2 下行半音接入 Solo A 的 D2。" },
  { id: "solo_trade", t: beatToSec(40, 0), end: beatToSec(41, 0.5), bar: 40, tag: "钢鼓对话", title: "Solo A 后两拍鼓手应答", titleEn: "Solo A · Two-Beat Drum Response", desc: "第 40 小节钢琴右手先弹两拍，后两拍只留行走低音，军鼓 → 高通鼓 → 松响弦军鼓 → 落地通鼓接句。" },
  { id: "solo_dingdong", t: beatToSec(42, 0), end: beatToSec(43, 0.5), bar: 42, tag: "钢琴 × 鼓", title: "Solo A 高低双音对答", titleEn: "Solo A · High and Low Dyads", desc: "第 42 小节，钢琴高低双音交替。Ride Bell 标出四个正拍，鼓边接前三个反拍，最后换军鼓、开镲和底鼓。" },
  { id: "solo_trem", t: beatToSec(50, 1.6), end: beatToSec(51, 1.0), bar: 50, tag: "钢琴 × 鼓", title: "Solo B 蓝调三全音震音与军鼓卷音", titleEn: "Solo B · Tritone Tremolo and Snare Roll", desc: "第 50 小节 G#5 与 D6 交替六音，落到 E6。军鼓卷音中穿插高通鼓，下一小节由底鼓和吊镲接住。" },
  { id: "solo_return", t: beatToSec(52, 0), end: beatToSec(55, 1.0), bar: 52, tag: "段落回归", title: "Solo 落句接回主题再现 A'", titleEn: "Solo Landing into Reprise A", desc: "第 52 小节深色 Ride 托住 C#6 → A5 → E5，钢琴再由 G4 上行到 C#5。主题回来后第二小节换亮 Ride，第三小节双音更密。" },
  { id: "reprise_blues", t: beatToSec(54, 2.0), end: beatToSec(55, 0.5), bar: 54, tag: "钢琴加花", title: "Reprise A 的蓝调倚音与双音回归", titleEn: "Reprise A · Blues Grace Note and Returning Dyads", desc: "第 54 小节从 F5 倚向 F#5，接 A5 → B5 → A5。第 55 小节开头用 D4 托住 B4，第 58 小节再以双音上推。" },
  { id: "b2_block", t: beatToSec(63, 0), end: beatToSec(64, 0), bar: 63, tag: "钢琴 × 鼓", title: "Bridge B2 四声部块状和弦与鼓组齐击", titleEn: "Bridge B2 · Four-Part Block Chords and Drum Accents", desc: "第 63 小节前四次块状和弦的顶音为 D5 → C#5 → B4 → A4，末尾用三音和弦收住。第一拍是 Crash，第三拍换 Ride Bell，第四拍后再用 Crash 齐击。" },
  { id: "b2_32nd", t: beatToSec(64, 1.3), end: beatToSec(65, 1.5), bar: 64, tag: "音区跃迁", title: "八音上行接高八度主题", titleEn: "Eight-Note Ascent into the Upper Register", desc: "第 64 小节 A4 → B4 → D5 → E5 → G5 → A5 → D6 → E6，最高音力度稍收，再回到 D6。" },
  { id: "b2_climax", t: beatToSec(66, 0), end: beatToSec(67, 0.8), bar: 66, tag: "桥段过门", title: "钢琴四音与通鼓过门", titleEn: "Four-Note Piano Figure and Tom Fill", desc: "第 66 小节的 E9 上，钢琴 B5 → D6 → F#6 → E6 与军鼓、高低通鼓交错。最后由军鼓和底鼓带入停拍。" },
  { id: "b2_bridgeback", t: beatToSec(67, 0), end: beatToSec(69, 1.0), bar: 67, tag: "音区回归", title: "高音区 Stop-Time 与单线回落", titleEn: "High Stop-Time and Single-Line Descent", desc: "第 68 小节先以 G6 与 B5 双音起句，后半改用 B5 → A5 → G5 → F#5 → E5 → C#5 单线下行，接回终段的 D5。" },
  { id: "outro_tap", t: beatToSec(72, 1.8), end: beatToSec(73, 0.5), bar: 72, tag: "钢琴 × 鼓", title: "终段 B7b9 三连音齐奏", titleEn: "Finale · Triplets over B7b9", desc: "第 72 小节后半，钢琴在 B7b9 上敲出两组三连音双音。Ride Bell 与跨鼓边交替，最后一击换军鼓、开镲和底鼓。" },
  { id: "outro_tags", t: beatToSec(75, 0), end: beatToSec(78, 0.5), bar: 75, tag: "变彩和声", title: "三重 Tag 与第二次上移", titleEn: "Triple Tag with a Whole-Step Lift", desc: "第 75–77 小节以双音和三音和弦交替。第二次由 Em9 → A13 上移为 F#m7 → B7b9，第三次回到原和声，旋律尾部改为上行。" },
  { id: "outro_bling", t: beatToSec(79, 2.3), end: 151.56, bar: 79, tag: "尾声渐慢", title: "属和弦半音下行与渐慢琶音", titleEn: "Descending Dominants and Closing Arpeggios", desc: "第 79–81 小节叠加最多 340 ms 的平方渐慢偏移。F9 → E9 → Eb9#11 落入 Dmaj9#11，第 80 小节上行到 D7，第 81 小节从 D2 展开琶音。" },
];

// 拆解页单独标注演奏中的提前换和弦、替代和弦和右手平行滑移。
// 保留原始总谱的结构和弦，MV、乐谱与 MIDI 仍使用原时间轴。
const skip = song.swing;
const stopReturn = [[2 + skip, "A13"], [3 + skip, "A7#5"]];
const breakdownChanges = {
  4: [[1 + skip, "A13b9"], [3 + skip, "A7"]],
  12: [[3, "A7sus4"]],
  18: [[1 + skip, "A13"], [2 + skip, "Gmaj7"], [3, "F#maj7"], [3 + skip, "Fmaj7"]],
  28: stopReturn,
  36: [[2 + skip, "A13"], [3 + skip, "Eb9#11"]],
  52: stopReturn,
  64: [[1 + skip, "A7sus4"], [3, "Fdim7"]],
  68: stopReturn,
  79: [[2 + skip, "F9"], [3, "E9"]],
};
// 这些小节在第二拍反拍先弹第二个和弦，第三拍才换低音。
const anticipated = new Set([2, 6, 8, 10, 14, 20, 22, 34, 38, 42, 44, 46, 54, 56, 58, 60, 62, 74, 78]);
const breakdownChords = chords.flatMap((ch, i) => {
  const first = chords[i - 1]?.b !== ch.b;
  if (!first && anticipated.has(ch.b)) return [{ ...ch, t: beatToSec(ch.b, 1 + skip) }];
  const changes = breakdownChanges[ch.b];
  if (!changes) return [ch];
  if (!first) return [];
  return [ch, ...changes.map(([beat, c]) => ({ ...ch, t: beatToSec(ch.b, beat), c }))];
});

const intermediate = {
  meta: {
    title: "Jingle Bell Rock",
    subtitle: "冬夜壁炉爵士氛围空间 · Cozy 3D Winter Jazz Ambience",
    key: "D Major",
    bpm,
    swing: song.swing,
    totalBars,
    durationSec: 151.56,
    audioSrc: "Jingle_Bell_Rock_Final.mp3",
    stats: {
      pianoNotes: hPiano.notes.length,
      drumHits: hDrums.notes.length,
      stems: 8,
      bitrateKbps: 320,
      sampleRate: 48000,
    },
  },
  sections,
  chords,
  breakdownChords,
  cues,
  piano,
  drums,
};

fs.writeFileSync(path.join(WEB_DIR, "data", "_tmp_song.json"), JSON.stringify(intermediate));
console.log("Exported MIDI & structural timeline:", {
  mp3Bytes: fs.existsSync(dstMp3) ? fs.statSync(dstMp3).size : 0,
  sections: sections.length,
  chords: chords.length,
  cues: cues.length,
  pianoNotes: piano.length,
  drumHits: drums.length,
});
