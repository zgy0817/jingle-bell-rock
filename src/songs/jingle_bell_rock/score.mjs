/**
 * 《Jingle Bell Rock》欢快暖冬圣诞爵士 Swing 完整编曲配置
 *
 * 编曲与音色
 *   - 速度 132 BPM + 0.64 弹跳 Swing，更欢快灵动；
 *   - 钢琴采用 WarmJazz SFZ 预设，鼓组使用七件独立音色；
 *   - 全曲旋律按参考 MIDI 精准对齐弱起、beat 1.5 抢拍、beat 3.5 跨线抢拍；
 *   - 加入高音区圣诞加花（fills）与交替留白，钢琴左手切换 Stride 跳跃 / 稀疏 Comping / 停拍；
 *   - 鼓组按段落切换闭镲咬音 / 明亮 Ride 1 / Ride Bell / 1小节鼓对话，并在 "swell time" 后的第 7-8 小节精准急停！
 */

import {
  INTRO_MELODY,
  INTRO_FILLS,
  VERSE_A1_MELODY,
  VERSE_A1_FILLS,
  VERSE_A2_MELODY,
  VERSE_A2_FILLS,
  BRIDGE_B_MELODY,
  BRIDGE_B_FILLS,
  BRIDGE_B2_MELODY,
  BRIDGE_B2_FILLS,
  VERSE_C1_MELODY,
  VERSE_C1_FILLS,
  SOLO_A_MELODY,
  SOLO_B_MELODY,
  VERSE_A4_MELODY,
  VERSE_A4_FILLS,
  OUTRO_C_MELODY,
  OUTRO_C_FILLS,
} from "./melody.mjs";

const A1_CHORDS = [
  ["D6", "Dmaj7"],
  ["Bm7", "D6"],
  // "Jingle bells swing [and] jingle bells ring"："and" 精准位于第 4 拍 beat 3.0（距 SWING 恰好 2 拍），饱满配 #Idim7(D#dim7) 滑入 Em9！
  [{ beat: 0, chord: "D6" }, { beat: 2, chord: "Bm7" }, { beat: 3.0, chord: "D#dim7" }],
  ["Em9", "A13"],
  ["Em9", "A13"],
  ["Em9", "A13"],
  ["E9", "A13"],
  ["D6", "A7sus4"],
];

const A2_CHORDS = [
  ["D6", "Dmaj7"],
  ["Bm7", "D6"],
  // 同样在 beat 3.0 精准织入饱满一拍 D#dim7 减七连接，其余小节清爽耐听！
  [{ beat: 0, chord: "D6" }, { beat: 2, chord: "Bm7" }, { beat: 3.0, chord: "D#dim7" }],
  ["Em9", "A13"],
  ["Em9", "A13"],
  ["Em9", "A13"],
  ["Em9", "A13"],
  // 进副歌 "What a bright time" 前：强 D7(V7/IV，对应 C 调 C7 感！) 推进进入 Gmaj9！
  ["D6", "D7"],
];

const BRIDGE_CHORDS = [
  "Gmaj9",
  // 温和点睛的 Gospel Backdoor 终止（Gm6 -> C13 -> Dmaj9）
  ["Gm6", "C13"],
  ["Dmaj9", "Bm7"],
  // 推进进 E9(V/V) 前的一个清爽减七半音经过（Fdim7 -> E9）
  [{ beat: 0, chord: "D6" }, { beat: 2, chord: "Bm7" }, { beat: 3, chord: "Fdim7" }],
  "E9",
  "E9",
  "A13",
  "A7",
];

const C1_CHORDS = [
  ["D6", "Dmaj7"],
  "D6",
  "B9",
  ["B7", "B7b9"],
  "Gmaj9",
  ["Gm6", "C13"],
  ["E9", "A13"],
  ["D6/9", "A7sus4"],
];

export default {
  id: "jingle_bell_rock",
  title: "Jingle Bell Rock (Warm Winter Christmas Jazz)",
  key: "D Major",
  bpm: 132,
  swing: 0.64,
  seed: 20261225,

  // 音色预设选择："warm_jazz"（温暖木质爵士三角钢琴）| "bright"（明亮圣诞爵士）| "default"（原版音乐厅）
  timbre: "warm_jazz",

  // 一键人类演奏精修配置（可被 scripts/humanize.mjs --preset 覆盖）
  humanize: {
    preset: "warm_swing", // "warm_swing" | "laid_back_cabin" | "energetic_live"
    rubatoDriftMs: 14,    // 乐队共享呼吸微速度漂移（毫秒）
    ritardBars: 3,        // 曲末最后 3 小节璀璨星光温暖渐慢
    ritardMaxMs: 340,     // 温暖自然的现场爵士收尾渐慢呼吸（约 132 -> 108 BPM）
  },

  // 纯干声合轨电平微调（仅用于无混音干声试听；正式精混走 mix.yaml）
  dryBalance: {
    pianoGainDb: 0.0,
    pianoPan: -0.08,
    drumsGainDb: 9.5,
    drumsPan: 0.08,
    targetPeakDb: -1.2,
  },

  sections: [
    {
      id: "intro",
      label: "Intro (原创高音圣诞铃声 + F#m9->B7b9 暖冬爵士前奏)",
      chords: [
        ["Dmaj9", "Bm9"],
        ["Em9", "A13"],
        ["F#m7", "B7b9"],
        ["Em9", "A13"],
      ],
      melody: INTRO_MELODY,
      fills: INTRO_FILLS,
      pianoStyle: "stride_bounce",
      bassStyle: "two_feel",
      drumStyle: "intro",
      pedalMode: "crisp",
      energy: 0.84,
      barOverrides: {
        // Bar 4：中低音上行助跑 + 主旋律同音区预告，平滑引出 Verse 1！
        3: { compStyle: "intro_leadin" },
      },
    },
    {
      id: "verse_a1",
      label: "Verse 1 (闭镲轻快摇摆 + #Idim7 连接 + 平滑交接)",
      chords: A1_CHORDS,
      melody: VERSE_A1_MELODY,
      fills: VERSE_A1_FILLS,
      pianoStyle: "stride_bounce",
      bassStyle: "two_feel",
      drumStyle: "hihat_swing",
      pedalMode: "crisp",
      energy: 0.88, // 暖冬亲密起手，为 Verse 2 -> Bridge -> Solo -> Bridge 2 层层递进留足情绪爬升空间！
      barOverrides: {
        3: { drumStyle: "head_a1_stop_restart_4" }, // 主题第 4 小节约 13.56 秒处收住踩镲，随后重启。
        6: { drumStyle: "head_a1_break_7" },        // 18s 处第 7 小节鼓组俏皮停顿+切分变奏！
        7: { compStyle: "verse_breath_leadin", fillType: "soft_handover" }, // 留白吸气 + 预告进入第二遍 Verse 2！
      },
    },
    {
      id: "verse_a2",
      label: "Verse 2 (清爽微变奏 + 丝滑切入 Ride + 强 D7 推进进副歌)",
      chords: A2_CHORDS,
      melody: VERSE_A2_MELODY,
      fills: VERSE_A2_FILLS,
      pianoStyle: "sparse_swing",
      bassStyle: "walking",
      drumStyle: "ride_bright",
      pedalMode: "crisp",
      energy: 0.96,
      barOverrides: {
        // Bar 6：呼应钢琴和弦半音下滑（Gmaj7->F#maj7->Fmaj7）的丝滑鼓组互动！
        5: { drumStyle: "head_a2_chrom_slide" },
        // Bar 7-8：进副歌 "What a bright time" 前强化 D7(V7/IV，对应 C 调 C7 感) 推进！
        6: { compStyle: "push_to_bridge_1" },
        7: { compStyle: "push_to_bridge_2", drumStyle: "push_into_bridge", pedalMode: "crisp" },
      },
    },
    {
      id: "bridge_1",
      label: "Bridge 1 (What a bright time... Swell time 后 2 小节经典停顿!)",
      chords: BRIDGE_CHORDS,
      melody: BRIDGE_B_MELODY,
      fills: BRIDGE_B_FILLS,
      pianoStyle: "bridge_lush",
      bassStyle: "walking",
      drumStyle: "bridge_groove",
      pedalMode: "warm",
      energy: 1.08, // 第一遍桥段为后面的变奏保留余量。
      barOverrides: {
        // Bar 7-8（"swell time" 之后）：乐队精准急停留白 -> 欢快过门冲回！
        6: { compStyle: "stop_time_1", drumStyle: "stop_after_swell_1", pedalMode: "none" },
        7: { compStyle: "stop_time_2", drumStyle: "stop_after_swell_2", pedalMode: "none" },
      },
    },
    {
      id: "verse_c1",
      label: "Verse 3 (Giddy-up jingle horse / B9 & Gm6 暖冬转色)",
      chords: C1_CHORDS,
      melody: VERSE_C1_MELODY,
      fills: VERSE_C1_FILLS,
      pianoStyle: "stride_bounce",
      bassStyle: "walking",
      drumStyle: "ride_bright",
      pedalMode: "crisp",
      energy: 1.02,
      barOverrides: {
        3: { compStyle: "sparse_swing", pedalMode: "warm" }, // 57s 处回归清爽优雅 B7b9 琶音，把敲击留到第二段终曲！
        7: { compStyle: "solo_leadin", drumStyle: "solo_break_entry" }, // 1:04-1:05 急停蓝调敲门连接进入 Solo！
      },
    },
    {
      id: "solo_a",
      label: "Jazz Piano Solo A (宽音域欢快即兴 + Bar 4 鼓组对话留白)",
      chords: [
        ["D6", "Dmaj7"],
        ["Bm7", "D6"],
        ["Dmaj9", "Bm7"],
        ["Em9", "A13"],
        ["Em9", "A13"],
        ["Em9", "A13"],
        ["E9", "A13"],
        ["D6", "D9"],
      ],
      melody: SOLO_A_MELODY,
      pianoStyle: "solo_sparse",
      bassStyle: "walking",
      drumStyle: "solo_groove",
      pedalMode: "crisp",
      energy: 1.08,
      barOverrides: {
        3: { drumStyle: "solo_trade_fill" }, // Bar 4 钢琴留空，爵士鼓俏皮独奏回应！
        5: { drumStyle: "solo_dingdong" },   // Bar 6 与钢琴“叮咚”和弦敲击一唱一和！
        7: { compStyle: "push_to_bridge_2", drumStyle: "push_into_bridge" }, // Bar 8 强推进冲入 Solo B 高光！
      },
    },
    {
      id: "solo_b",
      label: "Jazz Piano Solo B (高音双音高潮 + 停拍断奏回归)",
      chords: BRIDGE_CHORDS,
      melody: SOLO_B_MELODY,
      pianoStyle: "solo_sparse",
      bassStyle: "walking",
      drumStyle: "solo_groove",
      pedalMode: "crisp",
      energy: 1.075,
      barOverrides: {
        2: { energy: 1.035 }, // 三连音轻轻带过，给下一句留空间
        4: { energy: 1.10 },
        5: { drumStyle: "solo_tremolo_swell" }, // Bar 6 随钢琴蓝调震音渐强卷音直冲停拍！
        6: { energy: 1.02, compStyle: "stop_time_1", drumStyle: "stop_after_swell_1", pedalMode: "none" },
        7: { energy: 0.97, compStyle: "stop_time_2", drumStyle: "stop_after_swell_2", pedalMode: "none" },
      },
    },
    {
      id: "a2_reprise",
      label: "Verse 4 Reprise (深色 Ride 接回主题，逐步推向 Bridge 2)",
      chords: A2_CHORDS,
      melody: VERSE_A4_MELODY,
      fills: VERSE_A4_FILLS,
      pianoStyle: "stride_bounce",
      bassStyle: "walking",
      drumStyle: "ride_bright",
      harmonizeMelody: true,
      pedalMode: "crisp",
      energy: 1.08,
      barOverrides: {
        0: { energy: 0.94, drumStyle: "reprise_ride", harmonizeMelody: false },
        1: { energy: 0.96, drumStyle: "reprise_ride", harmonizeMelody: false },
        2: { energy: 1.00 },
        3: { energy: 1.03 },
        4: { energy: 1.05 },
        6: { compStyle: "push_to_bridge_1" },
        7: { compStyle: "push_to_bridge_2", drumStyle: "push_into_bridge", pedalMode: "crisp" },
      },
    },
    {
      id: "bridge_2",
      label: "Bridge 2 (锁手和弦、高音应答与停拍)",
      chords: [
        "Gmaj9",
        ["Gm6", "C13"],
        ["Dmaj9", "Bm7"],
        // 温暖点睛的 Gospel 变格挂留（D6 -> A7sus4(G/A) -> Fdim7 -> E9！）
        [{ beat: 0, chord: "D6" }, { beat: 1.5, chord: "A7sus4" }, { beat: 3, chord: "Fdim7" }],
        "E9",
        "E9",
        "A13",
        "A7",
      ],
      melody: BRIDGE_B2_MELODY,
      fills: BRIDGE_B2_FILLS,
      pianoStyle: "bridge_lush",
      bassStyle: "walking",
      drumStyle: "bridge_groove",
      harmonizeMelody: false, // Bridge 2 已在谱面精编锁手与高音点睛双音，关闭自动叠加复音避免高音区拥挤！
      pedalMode: "warm",
      energy: 1.17, // 全曲高潮巅峰能量：钢鼓同步拔高但不砸键失控
      barOverrides: {
        2: { drumStyle: "bridge2_block_hits" },    // Bar 3 大乐队式齐击托举锁手 Block Chords！
        5: { drumStyle: "bridge2_tremolo_build" }, // 高音回落后由通鼓接句
        6: { compStyle: "stop_time_1", drumStyle: "stop_after_swell_1", pedalMode: "none" },
        7: { compStyle: "stop_time_2", drumStyle: "stop_after_swell_2", pedalMode: "none" },
      },
    },
    {
      id: "outro_c",
      label: "Finale & Bling-Bling Starlight Outro (变彩三重 Tag + 晶莹圣诞星光尾奏)",
      chords: [
        ["D6", "Dmaj7"],
        "D6",
        "B9",
        ["B7", "B7b9"],
        "Gmaj9",
        ["Gm6", "C13"],      // Bar 6: Gospel Backdoor 暖冬色
        ["Em9", "A13"],      // Bar 7: Tag 1
        ["F#m7", "B7b9"],    // Bar 8: Tag 2 附属升调惊喜转色！
        ["Em9", "A13"],      // Bar 9: Tag 3 冲顶
        ["D6/9", "B7b9"],    // Bar 10: "ROCK!" + 八音盒铃声级联（干净聚焦）
        // Bar 11：前半小节高音铃声倒影，后半小节和弦半音下滑（F9 -> E9 -> 滑入 Bar 12 Eb9#11！）
        [{ beat: 0, chord: "Em9" }, { beat: 2.5, chord: "F9" }, { beat: 3.0, chord: "E9" }],
        ["Eb9#11", "Dmaj9#11"], // Bar 12: 梦幻高音雪花颤音 Trill -> 水晶瀑布直上 D7！
        "Dmaj9#11",          // Bar 13: 篝火暖意滚奏 + 三颗错落 Bling-Bling 钻石星光！
      ],
      melody: OUTRO_C_MELODY,
      fills: OUTRO_C_FILLS,
      pianoStyle: "sparse_swing",
      bassStyle: "walking",
      drumStyle: "ride_bright",
      harmonizeMelody: true,
      pedalMode: "crisp",
      energy: 1.14,
      barOverrides: {
        0: { energy: 1.07 },
        1: { energy: 1.10 },
        3: { compStyle: "sparse_swing", drumStyle: "fast_tap_break", pedalMode: "crisp" }, // 终曲 "Mix and a-mingle" 前同步快速敲击！
        6: { compStyle: "tag_hits", drumStyle: "tag_groove", pedalMode: "crisp" },
        7: { compStyle: "tag_hits", drumStyle: "tag_groove", pedalMode: "crisp" },
        8: { compStyle: "tag_hits", drumStyle: "tag_groove", pedalMode: "crisp" },
        9: { compStyle: "stride_bounce", drumStyle: "hihat_swing", pedalMode: "crisp" },
        10: { compStyle: "sparse_swing", drumStyle: "outro_twinkle", pedalMode: "warm" },
        11: { compStyle: "outro_sparkle", drumStyle: "outro_sparkle", pedalMode: "warm" },
        12: { compStyle: "final_bell", drumStyle: "outro_end", pedalMode: "final" },
      },
    },
  ],
};
