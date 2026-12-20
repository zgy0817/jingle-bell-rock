/**
 * 活人爵士鼓手 Swing 生成器（高活力 + 幽灵音微律动 + 8 种不重复创意过门 + 7 轨分件拆分）
 *
 * 鼓组编排与分轨
 *   1. 每个击打均带 group（kick / snare / hihat / ride / hitom / lotom / crashes）与 piece 标签，
 *      既可交由 arrange/humanize/drummer.mjs 做四肢 Pocket 人性化，也可拆成 7 条分件 MIDI 独立精混！
 *   2. 打破死板 4 小节循环：Ride 律动按 8 小节呼吸变化（Broken-time 断拍、双跳拍、纯四分留白呼吸、Ride Bell 点亮）；
 *   3. 注入真实鼓手灵魂——细碎轻声军鼓幽灵音（Ghost Notes vel 22~34）与通鼓/松响弦军鼓（snare_off）旋律性对话；
 *   4. 8 种绝不重复的创意过门，且 3 次 Stop-Time（Bridge 1 / Solo B / Bridge 2）的停顿与回归各具巧思！
 */

import { swingBeat } from "../groove/swing.mjs";

export const SALAMANDER_DRUM_MAP = {
  kick: 36,
  kick_alt: 35,
  snare: 38,
  snare_alt: 40,       // 清脆军鼓1
  snare_sidestick: 41, // 跨鼓边
  snare_off: 39,       // 松响弦复古暖鼓音色
  hihat_closed: 42,
  hihat_pedal: 44,
  hihat_open: 46,
  ride_dark: 48,       // ride2
  ride_dark_bell: 49,
  ride_crash: 50,
  ride_bright: 52,     // ride1（清脆明亮）
  ride_bright_bell: 53,
  tom_low: 43,
  tom_high: 45,
  crash_1: 55,
  crash_2: 57,
  splash: 63,
  bellchime: 64,       // 圣诞风铃
};

export const PIECE_TO_GROUP = {
  kick: "kick",
  kick_alt: "kick",
  snare: "snare",
  snare_alt: "snare",
  snare_sidestick: "snare",
  snare_off: "snare",
  hihat_closed: "hihat",
  hihat_pedal: "hihat",
  hihat_open: "hihat",
  ride_dark: "ride",
  ride_dark_bell: "ride",
  ride_crash: "ride",
  ride_bright: "ride",
  ride_bright_bell: "ride",
  tom_high: "hitom",
  tom_low: "lotom",
  crash_1: "crashes",
  crash_2: "crashes",
  splash: "crashes",
  bellchime: "crashes",
};

export function generateDrumsTrack(sections, {
  swing = 0.64,
  drumMap = SALAMANDER_DRUM_MAP,
}) {
  const notes = [];

  // 合并轨道时的内部均衡 CC（分件渲染走独立 .sfz，由 mix/ 精混链掌控）
  const ccs = [
    { cc: 20, value: 74, beat: 0 },
    { cc: 22, value: 92, beat: 0 },
    { cc: 24, value: 82, beat: 0 },
    { cc: 26, value: 80, beat: 0 },
    { cc: 28, value: 94, beat: 0 },
    { cc: 30, value: 96, beat: 0 },
    { cc: 32, value: 84, beat: 0 },
    { cc: 34, value: 58, beat: 0 },
    { cc: 36, value: 60, beat: 0 },
    { cc: 44, value: 82, beat: 0 },
    { cc: 46, value: 78, beat: 0 },
  ];

  const hit = (piece, absBeat, velocity, { useSwing = true, dur = 0.28 } = {}) => {
    const pitch = drumMap[piece];
    if (pitch === undefined) throw new Error(`鼓件映射缺失: ${piece}`);
    const t = useSwing ? swingBeat(absBeat, swing) : absBeat;
    notes.push({
      pitch,
      startBeat: t,
      durationBeats: dur,
      // 开镲起音比闭镲和脚踩镲突出，单独收一点力度。
      velocity: Math.max(16, Math.min(118, Math.round(velocity * (piece === "hihat_open" ? 0.89 : 1)))),
      piece,
      group: PIECE_TO_GROUP[piece] ?? "snare",
    });
  };

  // 展平小节
  const flatBars = [];
  for (const sec of sections) {
    const count = sec.chords.length;
    for (let i = 0; i < count; i++) {
      const ov = sec.barOverrides?.[i] ?? {};
      flatBars.push({
        section: sec,
        barInSection: i,
        sectionLen: count,
        isSectionStart: i === 0,
        isSectionEnd: i === count - 1,
        drumStyle: ov.drumStyle ?? sec.drumStyle ?? "ride_bright",
        energy: ov.energy ?? sec.energy ?? 1.0,
        fillType: ov.fillType ?? null,
      });
    }
  }

  // 8 种各具个性的真实爵士鼓手过门（旋律性通鼓/幽灵滚奏/开镲切分/反拍底鼓）
  const playCreativeFill = (barStart, variant, e) => {
    const v = Math.round(64 + e * 14);
    switch (variant % 8) {
      case 0: // Intro 结尾：优雅轻巧踩镲开闭 + 军鼓-高通俏皮引爆
        hit("hihat_open", barStart + 2.0, v - 8, { useSwing: false });
        hit("hihat_pedal", barStart + 2.5, v - 4);
        hit("snare_alt", barStart + 2.5, v - 8);
        hit("snare", barStart + 3.0, v + 4);
        hit("tom_high", barStart + 3.5, v + 8);
        hit("kick", barStart + 3.5, v - 2);
        break;
      case 1: // Philly Joe 风格：幽灵音铺垫 + 松响弦军鼓/落地通旋律下行
        hit("snare", barStart + 2.0, 32);
        hit("snare_off", barStart + 2.5, v - 2);
        hit("tom_high", barStart + 3.0, v + 4);
        hit("tom_low", barStart + 3.5, v + 8);
        hit("kick", barStart + 3.5, v);
        break;
      case 2: // 活泼切分反拍推拍（军鼓 + 底鼓一唱一和）
        hit("snare_alt", barStart + 1.5, v - 4);
        hit("kick", barStart + 2.0, v - 6, { useSwing: false });
        hit("snare", barStart + 2.5, v + 2);
        hit("snare_alt", barStart + 3.0, v + 6, { useSwing: false });
        hit("kick", barStart + 3.5, v + 2);
        hit("snare_alt", barStart + 3.5, v + 8);
        break;
      case 3: // 爵士大乐队轻快三连跳（开镲 + 高通 + 军鼓收束）
        hit("snare", barStart + 2.0, v - 10, { useSwing: false });
        hit("tom_high", barStart + 2.5, v);
        hit("snare_alt", barStart + 3.0, v + 6, { useSwing: false });
        hit("hihat_open", barStart + 3.5, v + 4);
        hit("kick", barStart + 3.5, v + 2);
        break;
      case 4: // 温暖松弛通鼓对话（高通-军鼓-落地通-军鼓）
        hit("tom_high", barStart + 2.0, v - 4, { useSwing: false });
        hit("snare", barStart + 2.5, 34);
        hit("tom_low", barStart + 3.0, v + 2, { useSwing: false });
        hit("snare_alt", barStart + 3.5, v + 8);
        break;
      case 5: // 欢快双军鼓+底鼓急进（Solo 前升温）
        hit("snare", barStart + 1.5, 36);
        hit("snare_alt", barStart + 2.0, v - 4, { useSwing: false });
        hit("snare", barStart + 2.5, v);
        hit("kick", barStart + 3.0, v, { useSwing: false });
        hit("tom_high", barStart + 3.0, v + 4, { useSwing: false });
        hit("tom_low", barStart + 3.5, v + 10);
        hit("kick", barStart + 3.5, v + 4);
        break;
      case 6: // 俏皮跨鼓边转亮军鼓（轻盈转折）
        hit("snare_sidestick", barStart + 2.0, v - 6, { useSwing: false });
        hit("snare_sidestick", barStart + 2.5, v - 2);
        hit("snare_alt", barStart + 3.0, v + 4, { useSwing: false });
        hit("snare", barStart + 3.5, v + 8);
        hit("kick", barStart + 3.5, v);
        break;
      default: // 欢庆渐强滚奏（Finale 前大爆发！）
        hit("snare", barStart + 1.5, 42);
        hit("snare_alt", barStart + 2.0, 54, { useSwing: false });
        hit("snare", barStart + 2.5, 64);
        hit("tom_high", barStart + 3.0, 74, { useSwing: false });
        hit("tom_low", barStart + 3.5, 82);
        hit("kick", barStart + 3.5, 72);
        break;
    }
  };

  let fillCounter = 0;
  let stopCounter = 0;

  for (let b = 0; b < flatBars.length; b++) {
    const bar = flatBars[b];
    const barStart = b * 4;
    const prevBar = flatBars[b - 1];
    const nextBar = flatBars[b + 1];
    const e = bar.energy;

    // 全曲段落情绪能量偏移：从 Verse 1 亲密微弱 -> Verse 2 敞亮 -> Bridge/Solo 推进 -> Bridge 2 巅峰高潮！
    const eShift = Math.round((e - 0.96) * 44);
    let beat1CymUsed = false;
    let beat1KickUsed = false;

    // 段落起始重音（进副歌、从副歌冲回主歌均给足明亮 Crash + Kick 落地爆发感；Bridge 2 巅峰适度提燃，保持均衡耐听！）
    if (bar.isSectionStart && b > 0 && bar.drumStyle !== "outro_end" && bar.section.id !== "a2_reprise") {
      const b2Peak = bar.section.id === "bridge_2" ? 5 : (bar.section.id === "bridge_1" ? 2 : 0);
      if (prevBar?.drumStyle === "stop_after_swell_2" || prevBar?.drumStyle === "push_into_bridge") {
        hit("crash_1", barStart + 0.0, 82 + eShift + b2Peak, { useSwing: false, dur: 1.1 });
        hit("kick", barStart + 0.0, 80 + eShift + b2Peak, { useSwing: false });
        beat1CymUsed = true;
        beat1KickUsed = true;
      } else if (["solo_a", "solo_b", "a2_reprise", "bridge_1", "bridge_2", "outro_c"].includes(bar.section.id)) {
        hit("splash", barStart + 0.0, 70 + eShift + b2Peak, { useSwing: false, dur: 0.75 });
        hit("kick", barStart + 0.0, 68 + eShift + b2Peak, { useSwing: false });
        beat1CymUsed = true;
        beat1KickUsed = true;
      }
    }

    // --- 1. Intro：圣诞风铃 + 轻灵踩镲与跨鼓边互动 + Bar 4 干脆“哒—空—哒”预告 ---
    if (bar.drumStyle === "intro") {
      if (bar.barInSection === 0) {
        hit("bellchime", barStart + 0.0, 72, { useSwing: false, dur: 1.8 });
      }
      // 仅前 3 小节常规 2/4 踩镲（Bar 4 单独定制，杜绝 b=1.00 重复踩镲！）
      if (bar.barInSection < 3) {
        hit("hihat_pedal", barStart + 1.0, 60, { useSwing: false });
        hit("hihat_pedal", barStart + 3.0, 64, { useSwing: false });
      }

      if (bar.barInSection === 0) {
        // Bar 1：轻盈呼吸，留出钢琴铃铛前奏空间
        hit("hihat_closed", barStart + 0.0, 52, { useSwing: false });
        hit("hihat_closed", barStart + 1.0, 62, { useSwing: false });
        hit("hihat_closed", barStart + 1.5, 44);
        hit("hihat_closed", barStart + 2.0, 56, { useSwing: false });
        hit("hihat_closed", barStart + 3.0, 64, { useSwing: false });
        hit("hihat_closed", barStart + 3.5, 48);
        hit("kick", barStart + 0.0, 38, { useSwing: false });
      } else if (bar.barInSection === 1) {
        // Bar 2：呼应钢琴 1.5 切分停顿 -> 开镲咬音 + 跨鼓边回声！
        hit("hihat_closed", barStart + 0.0, 56, { useSwing: false });
        hit("hihat_closed", barStart + 1.0, 64, { useSwing: false });
        hit("hihat_open", barStart + 1.5, 58); // 呼应钢琴 B4@1.5
        hit("hihat_closed", barStart + 2.0, 54, { useSwing: false });
        hit("snare_sidestick", barStart + 2.5, 58);
        hit("snare_sidestick", barStart + 3.0, 64, { useSwing: false });
        hit("kick", barStart + 0.0, 42, { useSwing: false });
      } else if (bar.barInSection === 2) {
        // Bar 3 (F#m9 -> B7b9)：切入轻声军鼓幽灵音推进期待感
        hit("ride_bright", barStart + 0.0, 58, { useSwing: false });
        hit("ride_bright", barStart + 1.0, 66, { useSwing: false });
        hit("ride_bright", barStart + 1.5, 50);
        hit("ride_bright", barStart + 2.0, 60, { useSwing: false });
        hit("ride_bright", barStart + 3.0, 68, { useSwing: false });
        hit("ride_bright", barStart + 3.5, 52);
        hit("snare", barStart + 1.5, 28); // 柔和幽灵音
        hit("snare_alt", barStart + 2.5, 54);
        hit("kick", barStart + 0.0, 44, { useSwing: false });
        hit("kick", barStart + 3.5, 50);
      } else {
        // Bar 4（5-6s）：与钢琴严格咬合“哒(0.0)—空—哒(1.5)”强解决重击 -> 短吸气 -> 轻巧预告引入 Verse 1！
        hit("ride_bright", barStart + 0.0, 60, { useSwing: false });
        hit("kick", barStart + 0.0, 48, { useSwing: false });
        hit("hihat_pedal", barStart + 1.0, 52, { useSwing: false });
        // beat 1.5（约 6.2s）同步“哒！”（开镲短咬 + 跨鼓边 + 底鼓）
        hit("hihat_open", barStart + 1.5, 62);
        hit("snare_sidestick", barStart + 1.5, 64);
        hit("kick", barStart + 1.5, 56);
        hit("hihat_pedal", barStart + 2.0, 44, { useSwing: false });
        // 短气口后在 beat 3.0~3.67 轻巧引入主歌
        hit("hihat_pedal", barStart + 3.0, 62, { useSwing: false });
        hit("snare", barStart + 3.0, 52, { useSwing: false });
        hit("hihat_open", barStart + 3.67, 58, { useSwing: false });
        hit("kick", barStart + 3.67, 50, { useSwing: false });
      }
      continue;
    }

    // --- 1a. 15s 处（Verse 1 第 4 小节 "jingle bells ring!"）：明显急停再启动变奏！ ---
    if (bar.drumStyle === "head_a1_stop_restart_4") {
      // 前 1.5 拍抓拍落点 -> 1.8~3.25 彻底静默停顿（约 0.75 秒空气感！）-> 3.33~3.67 脆响再启动冲进 Bar 5！
      hit("hihat_closed", barStart + 0.0, 66, { useSwing: false });
      hit("kick", barStart + 0.0, 52, { useSwing: false });
      hit("hihat_pedal", barStart + 1.0, 64, { useSwing: false });
      hit("snare_sidestick", barStart + 1.5, 72);
      hit("kick", barStart + 1.5, 62);
      hit("hihat_open", barStart + 1.5, 66);
      // 紧接着 beat 1.85 踩合闷停，beats 1.9 ~ 3.25 鼓组彻底静默！
      hit("hihat_pedal", barStart + 1.85, 42, { useSwing: false });
      // 再启动引擎（beat 3.33 -> 3.67）：
      hit("snare_alt", barStart + 3.33, 66, { useSwing: false });
      hit("tom_high", barStart + 3.67, 74, { useSwing: false });
      hit("hihat_open", barStart + 3.67, 68, { useSwing: false });
      hit("kick", barStart + 3.67, 64, { useSwing: false });
      continue;
    }

    // --- 1b. 18s 处（Verse 1 第 7 小节 "Now the jingle hop"）：鼓组俏皮急停 + 切分变奏防单调！ ---
    if (bar.drumStyle === "head_a1_break_7") {
      // 第 1 拍留白停顿，beat 0.5 脆响开镲 + 底鼓抓拍 -> 第 2 拍全停呼吸 -> 第 3-4 拍俏皮跨鼓边 + 高通呼应！
      hit("hihat_open", barStart + 0.5, 68);
      hit("kick", barStart + 0.5, 58);
      hit("hihat_pedal", barStart + 1.0, 56, { useSwing: false });
      // beats 1.1~1.9 停顿留白！
      hit("snare_sidestick", barStart + 2.0, 66, { useSwing: false });
      hit("snare_sidestick", barStart + 2.5, 62);
      hit("hihat_pedal", barStart + 3.0, 66, { useSwing: false });
      hit("tom_high", barStart + 3.0, 64, { useSwing: false });
      hit("snare_alt", barStart + 3.5, 70);
      hit("kick", barStart + 3.5, 58);
      continue;
    }

    // --- 1c. 第二段 "clock!" 后进 "Mix and a-mingle" 前：与钢琴严格同步的清脆“叮咚感”敲击！ ---
    if (bar.drumStyle === "fast_tap_break") {
      hit("ride_bright", barStart + 0.0, 68, { useSwing: false });
      hit("kick", barStart + 0.0, 62, { useSwing: false });
      hit("hihat_pedal", barStart + 1.0, 64, { useSwing: false });
      // Beats 2.0~3.99：Ride Bell("叮") ↔ 跨鼓边("咚") 交替三连音同步钢琴 B7 叮咚跳音，干净有弹性！
      hit("ride_bright_bell", barStart + 2.0, 74, { useSwing: false });
      hit("snare_sidestick", barStart + 2.33, 64, { useSwing: false });
      hit("ride_bright_bell", barStart + 2.67, 78, { useSwing: false });
      hit("snare_sidestick", barStart + 3.0, 68, { useSwing: false });
      hit("ride_bright_bell", barStart + 3.33, 82, { useSwing: false });
      hit("snare_alt", barStart + 3.67, 78, { useSwing: false });
      hit("kick", barStart + 3.67, 72, { useSwing: false });
      hit("hihat_open", barStart + 3.67, 72, { useSwing: false });
      continue;
    }

    // --- 1d. 1:04-1:05 进 Solo A 急停敲门连接（把聚光灯让给钢琴，区别于低音上行！） ---
    if (bar.drumStyle === "solo_break_entry") {
      hit("kick", barStart + 0.0, 68, { useSwing: false });
      hit("splash", barStart + 0.0, 66, { useSwing: false, dur: 0.75 });
      hit("hihat_pedal", barStart + 1.0, 56, { useSwing: false });
      // beats 1.1~2.4 留空停顿，beat 2.5 起俏皮切分呼应钢琴蓝调敲门！
      hit("snare_sidestick", barStart + 2.5, 68);
      hit("kick", barStart + 2.5, 58);
      hit("snare_alt", barStart + 3.33, 66, { useSwing: false });
      hit("hihat_open", barStart + 3.67, 72, { useSwing: false });
      hit("snare_alt", barStart + 3.67, 76, { useSwing: false });
      continue;
    }

    // --- 1e. Verse 1 第 8 小节（20s "-gun!" 进 Verse 2）：保持呼吸感的同时加入灵动军鼓对话与三连音收推！ ---
    if (bar.fillType === "soft_handover") {
      hit("hihat_closed", barStart + 0.0, 60, { useSwing: false });
      hit("kick", barStart + 0.0, 48, { useSwing: false });
      hit("snare", barStart + 0.5, 38); // 轻巧军鼓幽灵音呼应 F4
      hit("hihat_pedal", barStart + 1.0, 58, { useSwing: false });
      hit("snare_alt", barStart + 1.5, 66); // 清脆亮军鼓咬住 "-gun!"
      hit("kick", barStart + 1.5, 54);
      // 保留中段轻盈空气感，仅在 2.33 点一颗轻灵军鼓幽灵音延续摇摆脉搏，3.0 起三连音军鼓同步钢琴预告滑入 Verse 2！
      hit("snare", barStart + 2.33, 34, { useSwing: false });
      hit("snare", barStart + 3.0, 50, { useSwing: false });
      hit("snare_alt", barStart + 3.33, 60, { useSwing: false });
      hit("snare_alt", barStart + 3.67, 68, { useSwing: false });
      hit("hihat_open", barStart + 3.67, 58, { useSwing: false });
      hit("kick", barStart + 3.67, 54, { useSwing: false });
      continue;
    }

    // --- 1f. 钢琴招牌技法专属鼓组联动（P1：告别“各打各的”！） ---
    if (bar.drumStyle === "head_a2_chrom_slide") {
      // Bar 18（Verse 2 #6）：前半轻摇摆抓 "FUN!"，后半精准轻吻钢琴 Gmaj7 -> F#maj7 -> Fmaj7 三步和弦半音下滑！
      hit("ride_dark", barStart + 0.0, 68 + eShift, { useSwing: false });
      hit("kick", barStart + 0.0, 48 + eShift, { useSwing: false });
      hit("ride_dark", barStart + 1.0, 78 + eShift, { useSwing: false });
      hit("hihat_pedal", barStart + 1.0, 68 + eShift, { useSwing: false });
      hit("ride_bright", barStart + 1.5, 66 + eShift);
      hit("snare_alt", barStart + 1.5, 60 + eShift);
      hit("kick", barStart + 1.5, 58 + eShift);
      hit("ride_bright", barStart + 2.0, 64 + eShift, { useSwing: false });
      // 三步半音下滑同步丝滑应答（2.5 swung -> 3.0 straight -> 3.5 swung）
      hit("ride_bright_bell", barStart + 2.5, 62 + eShift);
      hit("snare_sidestick", barStart + 2.5, 58 + eShift);
      hit("kick", barStart + 2.5, 48 + eShift);
      hit("ride_bright_bell", barStart + 3.0, 68 + eShift, { useSwing: false });
      hit("snare_sidestick", barStart + 3.0, 64 + eShift, { useSwing: false });
      hit("hihat_pedal", barStart + 3.0, 72 + eShift, { useSwing: false });
      hit("hihat_open", barStart + 3.5, 72 + eShift);
      hit("snare_alt", barStart + 3.5, 68 + eShift);
      hit("kick", barStart + 3.5, 62 + eShift);
      continue;
    }

    if (bar.drumStyle === "solo_dingdong") {
      // Bar 42（Solo A #6，1:15）：Ride Bell("叮") ↔ 跨鼓边("咚") 精准跟钢琴叮咚和弦跳音对话！
      hit("ride_bright_bell", barStart + 0.0, 74 + eShift, { useSwing: false });
      hit("kick", barStart + 0.0, 56 + eShift, { useSwing: false });
      hit("snare_sidestick", barStart + 0.5, 62 + eShift);
      hit("ride_bright_bell", barStart + 1.0, 78 + eShift, { useSwing: false });
      hit("hihat_pedal", barStart + 1.0, 72 + eShift, { useSwing: false });
      hit("snare_sidestick", barStart + 1.5, 66 + eShift);
      hit("kick", barStart + 1.5, 54 + eShift);
      hit("ride_bright_bell", barStart + 2.0, 80 + eShift, { useSwing: false });
      hit("kick", barStart + 2.0, 56 + eShift, { useSwing: false });
      hit("snare_sidestick", barStart + 2.67, 68 + eShift, { useSwing: false });
      hit("ride_bright_bell", barStart + 3.0, 82 + eShift, { useSwing: false });
      hit("hihat_pedal", barStart + 3.0, 76 + eShift, { useSwing: false });
      hit("hihat_open", barStart + 3.67, 76 + eShift, { useSwing: false });
      hit("snare_alt", barStart + 3.67, 74 + eShift, { useSwing: false });
      hit("kick", barStart + 3.67, 64 + eShift, { useSwing: false });
      continue;
    }

    if (bar.drumStyle === "solo_tremolo_swell") {
      // Bar 50（Solo B #6，1:30）：先抓钢琴重音，后半以渐强三连音军鼓卷音伴随 G#5↔D6 震音冲入 Stop-Time！
      hit("ride_bright", barStart + 0.0, 74 + eShift, { useSwing: false });
      hit("kick", barStart + 0.0, 58 + eShift, { useSwing: false });
      hit("ride_bright_bell", barStart + 0.67, 78 + eShift, { useSwing: false });
      hit("snare_alt", barStart + 0.67, 70 + eShift, { useSwing: false });
      hit("kick", barStart + 0.67, 64 + eShift, { useSwing: false });
      hit("hihat_pedal", barStart + 1.0, 74 + eShift, { useSwing: false });
      hit("ride_bright", barStart + 1.67, 76 + eShift, { useSwing: false });
      hit("snare_off", barStart + 1.67, 68 + eShift, { useSwing: false });
      hit("kick", barStart + 1.67, 62 + eShift, { useSwing: false });
      // Beats 2.0 ~ 3.67：随钢琴蓝调震音渐强卷音推升！
      hit("ride_bright", barStart + 2.0, 72 + eShift, { useSwing: false });
      hit("snare", barStart + 2.15, 44 + eShift, { useSwing: false });
      hit("snare_alt", barStart + 2.45, 54 + eShift, { useSwing: false });
      hit("snare", barStart + 2.75, 64 + eShift, { useSwing: false });
      hit("ride_bright_bell", barStart + 3.0, 82 + eShift, { useSwing: false });
      hit("hihat_pedal", barStart + 3.0, 78 + eShift, { useSwing: false });
      hit("snare_alt", barStart + 3.05, 74 + eShift, { useSwing: false });
      hit("tom_high", barStart + 3.35, 82 + eShift, { useSwing: false });
      hit("snare_alt", barStart + 3.67, 76 + eShift, { useSwing: false });
      hit("kick", barStart + 3.67, 68 + eShift, { useSwing: false });
      continue;
    }

    if (bar.drumStyle === "bridge2_block_hits") {
      // Bar 63（Bridge 2 #3，1:54）：均衡饱满的大乐队级 Hits 齐击托举钢琴 4 声部锁手 Block Chords！
      hit("crash_1", barStart + 0.0, 88 + Math.round(eShift * 0.5), { useSwing: false, dur: 0.95 });
      hit("snare_alt", barStart + 0.0, 82 + Math.round(eShift * 0.5), { useSwing: false });
      hit("kick", barStart + 0.0, 80 + Math.round(eShift * 0.5), { useSwing: false });
      hit("ride_bright", barStart + 1.0, 73 + Math.round(eShift * 0.5), { useSwing: false });
      hit("snare", barStart + 1.0, 78 + Math.round(eShift * 0.5), { useSwing: false });
      hit("hihat_pedal", barStart + 1.0, 80 + Math.round(eShift * 0.5), { useSwing: false });
      hit("kick", barStart + 1.0, 74 + Math.round(eShift * 0.5), { useSwing: false });
      hit("snare", barStart + 1.5, 44 + Math.round(eShift * 0.5)); // 弹性幽灵音推进
      hit("ride_bright_bell", barStart + 2.0, 78 + Math.round(eShift * 0.5), { useSwing: false });
      hit("snare_alt", barStart + 2.0, 84 + Math.round(eShift * 0.5), { useSwing: false });
      hit("kick", barStart + 2.0, 80 + Math.round(eShift * 0.5), { useSwing: false });
      hit("ride_bright", barStart + 3.0, 74 + Math.round(eShift * 0.5), { useSwing: false });
      hit("tom_high", barStart + 3.0, 82 + Math.round(eShift * 0.5), { useSwing: false });
      hit("hihat_pedal", barStart + 3.0, 84 + Math.round(eShift * 0.5), { useSwing: false });
      hit("kick", barStart + 3.0, 78 + Math.round(eShift * 0.5), { useSwing: false });
      // Beat 3.67 跨小节线大乐队齐奏爆发（"a-WAY!"）
      hit("crash_2", barStart + 3.67, 92 + Math.round(eShift * 0.45), { useSwing: false, dur: 0.9 });
      hit("snare_alt", barStart + 3.67, 90 + Math.round(eShift * 0.45), { useSwing: false });
      hit("kick", barStart + 3.67, 88 + Math.round(eShift * 0.45), { useSwing: false });
      continue;
    }

    if (bar.drumStyle === "bridge2_tremolo_build") {
      // Bar 66（Bridge 2 #6）：精简繁杂叠打，改为清爽有张力的爵士渐强过门，留出清晰空气衬托钢琴高音回旋！
      hit("ride_bright", barStart + 0.0, 74 + Math.round(eShift * 0.4), { useSwing: false });
      hit("kick", barStart + 0.0, 66 + Math.round(eShift * 0.4), { useSwing: false });
      hit("snare_alt", barStart + 0.33, 72 + Math.round(eShift * 0.4), { useSwing: false });
      hit("ride_bright", barStart + 1.0, 76 + Math.round(eShift * 0.4), { useSwing: false });
      hit("hihat_pedal", barStart + 1.0, 72 + Math.round(eShift * 0.4), { useSwing: false });
      // Beat 1.67 灵动 Splash + 军鼓点睛
      hit("splash", barStart + 1.67, 74 + Math.round(eShift * 0.4), { useSwing: false, dur: 0.65 });
      hit("snare_alt", barStart + 1.67, 76 + Math.round(eShift * 0.4), { useSwing: false });
      hit("kick", barStart + 1.67, 72 + Math.round(eShift * 0.4), { useSwing: false });
      // Beats 2.33 ~ 3.67：干净利落的爵士军鼓-高通-低通丝滑推入急停（零堆砌轰炸）
      hit("snare", barStart + 2.33, 56 + Math.round(eShift * 0.35), { useSwing: false });
      hit("snare_alt", barStart + 2.67, 66 + Math.round(eShift * 0.35), { useSwing: false });
      hit("tom_high", barStart + 3.0, 76 + Math.round(eShift * 0.35), { useSwing: false });
      hit("hihat_pedal", barStart + 3.0, 72 + Math.round(eShift * 0.35), { useSwing: false });
      hit("tom_low", barStart + 3.33, 82 + Math.round(eShift * 0.35), { useSwing: false });
      hit("snare_alt", barStart + 3.67, 86 + Math.round(eShift * 0.35), { useSwing: false });
      hit("kick", barStart + 3.67, 82 + Math.round(eShift * 0.35), { useSwing: false });
      continue;
    }

    // 三次停拍的落点不同，Solo B 保留吊镲尾音，第二次桥段才给足齐击力度。
    if (bar.drumStyle === "stop_after_swell_1") {
      if (bar.section.id === "solo_b") {
        // 留一层吊镲尾音托住钢琴独奏的最后一句，不再补一串鼓点。
        hit("kick", barStart, 72, { useSwing: false });
        hit("crash_1", barStart, 63, { useSwing: false, dur: 1.0 });
        continue;
      }
      const peakBoost = bar.section.id === "bridge_2" ? 7 : 2;
      hit("kick", barStart + 0.0, 80 + peakBoost, { useSwing: false });
      hit("snare_alt", barStart + 0.0, 82 + peakBoost, { useSwing: false });
      hit("crash_1", barStart + 0.0, 74 + peakBoost, { useSwing: false, dur: 0.95 });
      hit("hihat_pedal", barStart + 2.0, 36 + Math.round(peakBoost * 0.4), { useSwing: false });
      continue;
    }

    // --- 2b. 进副歌前的强烈渐强推进（Verse 2/4 Bar 8 & Solo A Bar 8 -> "What a BRIGHT time!"） ---
    if (bar.drumStyle === "push_into_bridge") {
      hit("hihat_pedal", barStart + 1.0, 68, { useSwing: false });
      hit("hihat_pedal", barStart + 3.0, 74, { useSwing: false });
      hit("ride_bright", barStart + 0.0, 66, { useSwing: false });
      hit("ride_bright", barStart + 1.0, 74, { useSwing: false });
      hit("ride_bright_bell", barStart + 2.0, 78, { useSwing: false });
      hit("ride_bright_bell", barStart + 3.0, 84, { useSwing: false });

      // 经典现场爵士渐强推拍：跟钢琴 "What a" 弱起与上行低音合力引爆副歌！（第二遍 Reprise Bar 8 额外添轻灵军鼓幽灵音！）
      hit("kick", barStart + 0.0, 56, { useSwing: false });
      if (bar.section.id === "a2_reprise") {
        hit("snare", barStart + 0.5, 40);
      }
      hit("snare", barStart + 1.5, 52);
      hit("snare_alt", barStart + 2.0, 60, { useSwing: false });
      hit("kick", barStart + 2.5, 68);
      hit("snare_alt", barStart + 2.5, 74);
      hit("tom_high", barStart + 3.0, 80, { useSwing: false });
      hit("kick", barStart + 3.5, 82);
      hit("snare_alt", barStart + 3.5, 88);
      hit("hihat_open", barStart + 3.5, 78);
      continue;
    }

    // --- 3. Swell Time 后 Stop-Time 第 2 小节（3 次强推进回归，Bridge 1 明亮推进 -> Bridge 2 均衡爆发！） ---
    if (bar.drumStyle === "stop_after_swell_2") {
      const sc = stopCounter++;
      if (sc === 2) {
        // 第 3 次回归（Bridge 2 -> Finale）：克制有力的爵士落地 + 清脆通鼓丝滑推回，不杂不吵！
        hit("kick", barStart + 0.0, 84, { useSwing: false });
        hit("snare_alt", barStart + 0.0, 84, { useSwing: false });
        hit("splash", barStart + 0.0, 78, { useSwing: false, dur: 0.8 });
        hit("snare", barStart + 2.15, 52, { useSwing: false });
        hit("snare_alt", barStart + 2.5, 68);
        hit("kick", barStart + 2.5, 68);
        hit("tom_high", barStart + 3.0, 78, { useSwing: false });
        hit("tom_low", barStart + 3.5, 86);
        hit("kick", barStart + 3.5, 80);
        continue;
      }
      if (sc === 0) {
        hit("kick", barStart, 82, { useSwing: false });
        hit("snare", barStart, 84, { useSwing: false });
        hit("splash", barStart, 72, { useSwing: false, dur: 0.6 });
        // 第 1 次回归（Bridge 1 -> Verse 3）：从第 3 拍起充满活力的渐强滚奏 + 高/低通 + 开镲推进！
        hit("snare", barStart + 2.0, 52, { useSwing: false });
        hit("snare_alt", barStart + 2.5, 68);
        hit("kick", barStart + 2.5, 66);
        hit("tom_high", barStart + 3.0, 80, { useSwing: false });
        hit("tom_low", barStart + 3.5, 88);
        hit("kick", barStart + 3.5, 82);
        hit("hihat_open", barStart + 3.5, 78);
      } else {
        // Solo B 的下行句里先让 Ride 接过节拍，最后半拍留给钢琴的上行弱起。
        hit("kick", barStart, 69, { useSwing: false });
        hit("ride_dark", barStart, 78, { useSwing: false });
        hit("hihat_pedal", barStart + 1.0, 67, { useSwing: false });
        hit("snare_alt", barStart + 1.5, 60);
        hit("snare", barStart + 2.0, 37);
        hit("ride_dark", barStart + 3.0, 78, { useSwing: false });
      }
      continue;
    }

    // 第 53–54 小节：维持脚踩镲的二、四拍，Ride 从暗到亮。低音和军鼓逐步接力。
    if (bar.drumStyle === "reprise_ride") {
      const first = bar.barInSection === 0;
      const cym = first ? "ride_dark" : "ride_bright";
      const accents = first ? [76, 79, 68, 72, 82, 69] : [76, 83, 70, 77, 85, 73];
      [0, 1, 1.5, 2, 3, 3.5].forEach((beat, i) => hit(cym, barStart + beat, accents[i]));
      hit("hihat_pedal", barStart + 1, first ? 67 : 71);
      hit("hihat_pedal", barStart + 3, first ? 71 : 74);
      hit("kick", barStart, first ? 61 : 58);
      if (first) {
        hit("snare", barStart + 0.5, 34);
        hit("kick", barStart + 2, 48);
        hit("snare_sidestick", barStart + 3, 66);
      } else {
        hit("kick", barStart + 1.5, 61);
        hit("snare_alt", barStart + 1.5, 66);
      }
      continue;
    }

    // --- 4. Solo A Bar 4：1 小节鼓手俏皮独奏应答（钢琴留白，鼓手接球！） ---
    if (bar.drumStyle === "solo_trade_fill") {
      hit("ride_bright", barStart + 0.0, 68, { useSwing: false });
      hit("hihat_pedal", barStart + 1.0, 66, { useSwing: false });
      hit("hihat_pedal", barStart + 3.0, 68, { useSwing: false });
      hit("kick", barStart + 0.0, 52, { useSwing: false });
      // Beats 1.5 ~ 3.5 旋律性爵士鼓独白
      hit("snare", barStart + 1.5, 36);
      hit("snare_alt", barStart + 2.0, 68, { useSwing: false });
      hit("tom_high", barStart + 2.5, 70);
      hit("snare_off", barStart + 3.0, 64, { useSwing: false });
      hit("tom_low", barStart + 3.5, 74);
      hit("kick", barStart + 3.5, 60);
      continue;
    }

    // --- 5. 结尾三重 Tag 齐奏（适度提振，自然承接 Bridge 2 欢庆情绪！） ---
    if (bar.drumStyle === "tag_groove") {
      hit("hihat_pedal", barStart + 1.0, 74, { useSwing: false });
      hit("hihat_pedal", barStart + 3.0, 78, { useSwing: false });
      hit("ride_bright_bell", barStart + 0.0, 72, { useSwing: false });
      hit("ride_bright", barStart + 1.0, 78, { useSwing: false });
      hit("ride_bright_bell", barStart + 2.0, 76, { useSwing: false });
      hit("ride_bright", barStart + 3.0, 80, { useSwing: false });

      hit("kick", barStart + 0.5, 74);
      hit("snare_alt", barStart + 0.5, 80);
      hit("snare", barStart + 1.5, 36); // 轻柔幽灵音衔接
      hit("kick", barStart + 2.0, 70, { useSwing: false });
      hit("snare", barStart + 2.0, 76, { useSwing: false });
      if (bar.barInSection === 8) {
        hit("snare_alt", barStart + 3.0, 84, { useSwing: false });
        hit("snare", barStart + 3.5, 92);
        hit("kick", barStart + 3.5, 82);
      } else {
        hit("hihat_open", barStart + 3.5, 70);
      }
      continue;
    }

    // --- 6. 终曲璀璨 "Bling-Bling" 圣诞星光尾奏（Bars 11-13） ---
    if (bar.drumStyle === "outro_twinkle") {
      // Bar 11：轻灵踩镲 + 水晶风铃首现 + 极轻 Ride Bell 点星
      hit("hihat_pedal", barStart + 1.0, 54, { useSwing: false });
      hit("hihat_pedal", barStart + 3.0, 56, { useSwing: false });
      hit("ride_bright_bell", barStart + 0.0, 56, { useSwing: false, dur: 0.9 });
      hit("ride_bright", barStart + 1.0, 54, { useSwing: false });
      hit("ride_bright", barStart + 2.0, 52, { useSwing: false });
      hit("ride_bright_bell", barStart + 3.0, 54, { useSwing: false, dur: 0.9 });
      hit("kick", barStart + 0.0, 44, { useSwing: false });
      hit("snare_sidestick", barStart + 1.5, 48);
      hit("bellchime", barStart + 0.2, 68, { useSwing: false, dur: 2.2 });
      continue;
    }

    if (bar.drumStyle === "outro_sparkle") {
      // Bar 12（Eb9#11 -> Dmaj9#11）：羽毛般开镲光晕 + 钻石吊镲轻点，托起水晶瀑布！
      hit("kick", barStart + 0.0, 46, { useSwing: false });
      hit("splash", barStart + 0.0, 54, { useSwing: false, dur: 1.4 });
      hit("ride_bright_bell", barStart + 1.0, 46, { useSwing: false, dur: 1.0 });
      hit("kick", barStart + 2.0, 50, { useSwing: false });
      hit("ride_bright", barStart + 2.0, 58, { useSwing: false, dur: 1.5 });
      hit("hihat_open", barStart + 3.25, 48, { useSwing: false, dur: 0.8 });
      continue;
    }

    if (bar.drumStyle === "outro_end") {
      // Bar 13：暖厚底鼓 + 空气感 Splash + 双重错落圣诞风铃 + 钻石高音 Bell 尾星！
      hit("kick", barStart + 0.0, 64, { useSwing: false });
      hit("splash", barStart + 0.0, 68, { useSwing: false, dur: 1.8 });
      hit("ride_bright", barStart + 0.0, 56, { useSwing: false, dur: 1.8 });
      hit("bellchime", barStart + 0.15, 78, { useSwing: false, dur: 2.8 });
      hit("ride_bright_bell", barStart + 1.15, 44, { useSwing: false, dur: 1.6 });
      hit("bellchime", barStart + 1.85, 62, { useSwing: false, dur: 2.6 });
      continue;
    }

    // =========================================================================
    // 常规活人 Swing 段落：8 小节维度呼吸变化 + 幽灵音织体 + 旋律呼应！
    // =========================================================================
    const isHihatGroove = bar.drumStyle === "hihat_swing";
    const isBridge = bar.drumStyle === "bridge_groove";
    const isSolo = bar.drumStyle === "solo_groove";
    const bar8 = bar.barInSection % 8;

    const shouldFill = (bar.fillType === "turn" || bar.fillType === "soft_handover") ||
      (bar.isSectionEnd && nextBar && !["outro_end", "stop_after_swell_1"].includes(nextBar.drumStyle));

    // Verse 2 前 2 小节轻柔切入 Ride（让 Verse 1 -> Verse 2 的音量过渡丝滑无突兀感！）
    const isGentleVerse2Entry = bar.section.id === "verse_a2" && bar.barInSection < 2;

    // 动态挑选主镲（Bridge 2 全程多用清脆高亢 Ride Bell + Bar 5 吊镲冲顶，推高巅峰气势！）
    const isSoloB = bar.section.id === "solo_b";
    const isBridge2 = bar.section.id === "bridge_2";
    let mainCym = "ride_bright";
    if (isHihatGroove) {
      mainCym = "hihat_closed";
    } else if (isBridge) {
      // 仅在桥段开头小节轻点 Ride Bell，Bridge 2 主体改回温润清透的 Ride 防止高频铜镲过密刺耳！
      mainCym = (bar8 === 0) ? "ride_bright_bell" : "ride_bright";
    } else if (isSolo) {
      mainCym = (bar8 === 2 || bar8 === 6 || (isSoloB && bar8 === 0)) ? "ride_bright_bell" : (bar8 === 4 ? "ride_dark" : "ride_bright");
    } else {
      mainCym = (bar8 === 4 || bar8 === 5) ? "ride_dark" : "ride_bright";
    }

    // Bridge Bar 5：第一遍轻巧 Splash，第二遍用克制饱满的 Crash 1 点亮（不再重砸 Crash 2）
    if (isBridge && bar8 === 4 && !beat1CymUsed) {
      if (isBridge2) {
        hit("crash_1", barStart + 0.0, 80, { useSwing: false, dur: 0.9 });
      } else {
        hit("splash", barStart + 0.0, 76, { useSwing: false, dur: 0.8 });
      }
      beat1CymUsed = true;
    }

    // 闭镲起手更暖更收敛（56 基线），Bridge 1 适度推亮(+2)，Bridge 2 均衡封顶(+3)！
    const cymBase = Math.round(
      (isHihatGroove ? 56 : 62) + e * 14 + Math.round(eShift * 0.45) + (isBridge2 ? 3 : (isBridge ? 2 : 0)) - (isGentleVerse2Entry ? 6 : 0),
    );

    // --- 活人 Ride / Hi-Hat 8 小节变奏（含 Broken-time 留白、双跳拍与呼吸感） ---
    // Beat 1：若段落开头已打 Crash/Splash，则右手不再重复打 Ride（杜绝单手双镲穿帮！）
    if (!beat1CymUsed && !(isSolo && bar8 === 4)) {
      hit(mainCym, barStart + 0.0, cymBase - 3, { useSwing: false });
    }
    if (bar8 === 2 || (isSolo && bar8 === 4) || (isSoloB && bar8 === 0)) {
      // 俏皮双跳拍（"a-ding, ding-a"）
      hit(isHihatGroove ? "hihat_closed" : "ride_bright", barStart + 0.5, cymBase - 12);
    }

    // Beat 2 & 2.5（核心 Swing 支点）
    hit(isHihatGroove ? "hihat_closed" : mainCym, barStart + 1.0, cymBase + 9, { useSwing: false });
    if (bar8 !== 3 && bar8 !== 6) {
      hit(isHihatGroove ? "hihat_closed" : "ride_bright", barStart + 1.5, cymBase - 6);
    }

    // Beat 3（Verse 1 第 4 小节 bar8===3 轻停一拍踩镲留白，打破 4 小节单调！）
    if (!(isHihatGroove && bar8 === 3)) {
      hit(isHihatGroove ? "hihat_closed" : "ride_bright", barStart + 2.0, cymBase, { useSwing: false });
    }

    // Beat 4 & 4.5
    if (!shouldFill) {
      hit(isHihatGroove ? "hihat_closed" : mainCym, barStart + 3.0, cymBase + 10, { useSwing: false });
      if ((isHihatGroove && (bar8 === 1 || bar8 === 5)) || (!isHihatGroove && bar8 === 3)) {
        // 欢快开镲咬音（sssh-chick!）瞬间注入现场活力！
        hit("hihat_open", barStart + 3.5, cymBase + 2);
      } else if (bar8 !== 5 || isSolo) {
        hit(isHihatGroove ? "hihat_closed" : "ride_bright", barStart + 3.5, cymBase - 6);
      }
    } else {
      hit(isHihatGroove ? "hihat_closed" : "ride_bright", barStart + 2.5, cymBase - 10);
    }

    // 2/4 拍清脆踩镲 Chick（随段落能量渐进！）
    hit("hihat_pedal", barStart + 1.0, (isHihatGroove ? 56 : 64) + e * 10 + Math.round(eShift * 0.4), { useSwing: false });
    hit("hihat_pedal", barStart + 3.0, (isHihatGroove ? 60 : 68) + e * 10 + Math.round(eShift * 0.4), { useSwing: false });

    // 随情绪递增的羽化底鼓（段落首拍若已打强底鼓则绝不重复叠音！）
    if (isHihatGroove) {
      if (!beat1KickUsed) hit("kick", barStart + 0.0, 44 + eShift, { useSwing: false });
      if (bar8 % 2 === 0) hit("kick", barStart + 2.0, 38 + eShift, { useSwing: false });
    } else if (isGentleVerse2Entry) {
      if (!beat1KickUsed) hit("kick", barStart + 0.0, 46 + eShift, { useSwing: false });
      hit("kick", barStart + 2.0, 40 + eShift, { useSwing: false });
    } else {
      const bridgeBeat1Boost = (isBridge && (bar8 === 0 || bar8 === 4)) ? 18 : 0;
      if (!beat1KickUsed) hit("kick", barStart + 0.0, 48 + eShift + bridgeBeat1Boost, { useSwing: false });
      hit("kick", barStart + 1.0, 34 + Math.round(eShift * 0.7), { useSwing: false });
      hit("kick", barStart + 2.0, 46 + eShift, { useSwing: false });
      if (bar8 % 2 === 1) hit("kick", barStart + 3.0, 36 + Math.round(eShift * 0.7), { useSwing: false });
    }

    // --- 军鼓幽灵音细碎织体 + 随段落递增且绝不死板重复的旋律性 Comping 应答 + 创意过门 ---
    const secId = bar.section.id;
    const secVar = secId === "verse_a2" ? 0 : secId === "verse_c1" ? 1 : secId === "a2_reprise" ? 2 : 3;

    if (shouldFill) {
      playCreativeFill(barStart, fillCounter++, e);
    } else if (isHihatGroove) {
      // A1：轻柔温暖的跨鼓边 + 细碎幽灵音 + 精准呼应 Beat 1.5（rock / ring / fun）
      if (bar8 === 0) {
        hit("snare", barStart + 0.5, 26); // 极轻幽灵音
        hit("snare_sidestick", barStart + 3.0, 56, { useSwing: false });
      } else if (bar8 === 1 || bar8 === 3 || bar8 === 5) {
        hit("snare_sidestick", barStart + 1.5, 64);
        hit("kick", barStart + 1.5, 50);
        if (bar8 === 3) hit("snare", barStart + 2.5, 28);
      } else if (bar8 === 2 || bar8 === 4) {
        hit("snare", barStart + 1.5, 26);
        hit("snare_sidestick", barStart + 2.5, 58);
      } else if (bar8 === 6) {
        hit("snare", barStart + 0.5, 34);
        hit("snare_alt", barStart + 1.5, 48);
        hit("snare", barStart + 2.5, 54);
        hit("snare_alt", barStart + 3.5, 58);
      }
    } else if (isBridge) {
      // 桥段：Bridge 1 饱满明亮，Bridge 2 精简冗余连打、保留精致大乐队呼吸与峰值张力！
      const bBoost = isBridge2 ? 4 : 2;
      if (bar8 === 0 || bar8 === 4) {
        hit("snare", barStart + 0.5, 32 + eShift);
        hit("snare_alt", barStart + 1.5, 64 + eShift + bBoost);
        hit("kick", barStart + 1.5, isBridge2 ? 68 + Math.round(eShift * 0.4) : 62 + Math.round(eShift * 0.4));
        if (isBridge2 && bar8 === 4) {
          hit("snare_alt", barStart + 3.5, 74 + Math.round(eShift * 0.4));
          hit("kick", barStart + 3.5, 70 + Math.round(eShift * 0.4));
        } else {
          hit("snare_alt", barStart + 3.5, 60 + eShift + bBoost);
        }
      } else if (bar8 === 1 || bar8 === 5) {
        hit("snare_alt", barStart + 0.0, 64 + eShift + bBoost, { useSwing: false });
        if (bar8 === 5) {
          hit("kick", barStart + 1.5, 70 + eShift);
          hit("snare_alt", barStart + 1.5, 72 + eShift);
        } else {
          hit("snare_alt", barStart + 1.5, 60 + eShift + bBoost);
          hit("snare", barStart + 2.5, 36 + eShift);
          if (isBridge2) {
            hit("kick", barStart + 3.5, 70 + Math.round(eShift * 0.4));
          } else {
            hit("kick", barStart + 3.5, 62 + Math.round(eShift * 0.4));
          }
        }
      } else if (bar8 === 2) {
        hit("snare", barStart + 1.5, 42 + eShift);
        hit("snare_off", barStart + 2.0, 62 + eShift, { useSwing: false });
        hit("kick", barStart + 3.5, 70 + eShift);
        hit("snare_alt", barStart + 3.5, 72 + eShift);
      } else if (bar8 === 3) {
        hit("snare", barStart + 2.5, 36 + eShift);
        hit("tom_high", barStart + 3.0, 62 + eShift + bBoost, { useSwing: false });
        if (isBridge2) {
          hit("snare_alt", barStart + 3.5, 76 + Math.round(eShift * 0.4));
          hit("kick", barStart + 3.5, 72 + Math.round(eShift * 0.4));
        } else {
          hit("snare_alt", barStart + 3.5, 66 + eShift);
          hit("kick", barStart + 3.5, 64 + eShift);
        }
      }
    } else if (isSolo) {
      // Solo A vs Solo B 差异化高互动对话（彻底打破 4 小节复制粘贴，Solo B 更具推动张力！）
      if (!isSoloB) {
        // Solo A：灵动轻盈的爵士对话
        if (bar8 === 0) {
          hit("snare", barStart + 0.5, 30 + eShift);
          hit("snare_alt", barStart + 1.5, 64 + eShift);
          hit("kick", barStart + 3.5, 60 + eShift);
        } else if (bar8 === 1) {
          hit("snare", barStart + 0.5, 36 + eShift);
          hit("snare_alt", barStart + 2.5, 66 + eShift);
          hit("snare", barStart + 3.5, 44 + eShift);
        } else if (bar8 === 2) {
          hit("snare", barStart + 0.5, 28 + eShift);
          hit("snare_alt", barStart + 1.5, 64 + eShift);
          hit("tom_high", barStart + 2.5, 62 + eShift);
          hit("kick", barStart + 3.5, 60 + eShift);
        } else if (bar8 === 4) {
          // Solo A Bar 5 Bebop 爆发：轻巧底鼓抓拍 + 军鼓切分托底，不抢主音流水！
          hit("snare_off", barStart + 1.5, 58 + eShift);
          hit("kick", barStart + 2.5, 62 + eShift);
          hit("snare_alt", barStart + 3.5, 68 + eShift);
        } else if (bar8 === 6) {
          // Solo A Bar 7 Oscar Peterson 跑动：热烈切分跟跑！
          hit("snare", barStart + 0.5, 36 + eShift);
          hit("kick", barStart + 1.5, 64 + eShift);
          hit("snare_alt", barStart + 2.5, 70 + eShift);
          hit("tom_low", barStart + 3.5, 68 + eShift);
        } else {
          hit("snare", barStart + 1.5, 48 + eShift);
          hit("snare_off", barStart + 2.5, 58 + eShift);
          hit("snare_alt", barStart + 3.5, 68 + eShift);
        }
      } else {
        // Solo B：高能推进，每小节都有新鲜的通鼓/军鼓/底鼓齐击回应！
        if (bar8 === 0) {
          hit("snare_alt", barStart + 1.5, 72 + eShift);
          hit("kick", barStart + 1.5, 70 + eShift);
          hit("snare", barStart + 2.5, 38 + eShift);
          hit("tom_high", barStart + 3.5, 68 + eShift);
        } else if (bar8 === 1) {
          hit("snare_off", barStart + 0.5, 54 + eShift);
          hit("kick", barStart + 1.5, 68 + eShift);
          hit("snare_alt", barStart + 2.5, 72 + eShift);
          hit("kick", barStart + 3.5, 66 + eShift);
        } else if (bar8 === 2) {
          hit("snare", barStart + 0.5, 34 + eShift);
          hit("snare_alt", barStart + 1.5, 68 + eShift);
          hit("tom_high", barStart + 2.5, 66 + eShift);
          hit("tom_low", barStart + 3.5, 72 + eShift);
          hit("kick", barStart + 3.5, 68 + eShift);
        } else if (bar8 === 3) {
          // Solo B Bar 4 极简留白 + 减音阶爬升：前两拍收轻呼吸，后两拍推升！
          hit("snare", barStart + 1.5, 36 + eShift);
          hit("snare_alt", barStart + 2.67, 64 + eShift, { useSwing: false });
          hit("tom_high", barStart + 3.33, 72 + eShift, { useSwing: false });
          hit("kick", barStart + 3.67, 74 + eShift, { useSwing: false });
        } else if (bar8 === 4) {
          // Solo B Bar 5 铿锵三音块状重拍：底鼓+军鼓强势齐击呼应！
          hit("snare_alt", barStart + 0.0, 74 + eShift, { useSwing: false });
          hit("kick", barStart + 1.5, 72 + eShift);
          hit("snare_alt", barStart + 1.5, 76 + eShift);
          hit("snare", barStart + 2.5, 40 + eShift);
          hit("snare_alt", barStart + 3.5, 74 + eShift);
          hit("kick", barStart + 3.5, 68 + eShift);
        } else {
          hit("snare_alt", barStart + 1.5, 68 + eShift);
          hit("tom_high", barStart + 2.5, 66 + eShift);
          hit("snare_alt", barStart + 3.5, 74 + eShift);
        }
      }
    } else {
      // ride_bright 欢快主歌：结合 secVar（Verse 2 / Verse 3 / Verse 4 Reprise / Finale）打造 4 套不同对话细节，绝不机械连抄 4 遍！
      const soft = isGentleVerse2Entry ? -8 : 0;
      if (bar8 === 0) {
        hit("snare", barStart + 0.5, 28 + eShift);
        if (secVar === 0) {
          hit("snare_alt", barStart + 2.5, 54 + eShift + soft);
          hit("snare", barStart + 3.5, 32 + eShift);
        } else if (secVar === 1) {
          hit("snare_off", barStart + 1.5, 52 + eShift);
          hit("snare_alt", barStart + 3.5, 58 + eShift);
        } else if (secVar === 2) {
          hit("snare_alt", barStart + 1.5, 62 + eShift);
          hit("kick", barStart + 2.5, 58 + eShift);
          hit("snare", barStart + 3.5, 38 + eShift);
        } else {
          hit("snare_alt", barStart + 1.5, 64 + eShift);
          hit("tom_high", barStart + 3.5, 62 + eShift);
        }
      } else if (bar8 === 1) {
        // 精准呼应 "rock!" / "feet!" @ 1.5，后半小节按段落各具花样
        hit("kick", barStart + 1.5, 60 + eShift + soft);
        hit("snare_alt", barStart + 1.5, 62 + eShift + soft);
        if (secVar === 0) {
          hit("snare", barStart + 3.5, 30 + eShift);
        } else if (secVar === 1) {
          hit("snare", barStart + 2.5, 32 + eShift);
          hit("kick", barStart + 3.5, 54 + eShift);
        } else if (secVar === 2) {
          hit("snare_off", barStart + 2.5, 56 + eShift);
          hit("snare", barStart + 3.5, 36 + eShift);
        } else {
          hit("tom_high", barStart + 2.5, 58 + eShift);
          hit("snare_alt", barStart + 3.5, 62 + eShift);
        }
      } else if (bar8 === 2) {
        hit("snare", barStart + 0.5, 32 + eShift);
        if (secVar === 0) {
          hit("snare_off", barStart + 2.5, 56 + eShift);
          hit("kick", barStart + 3.5, 54 + eShift);
        } else if (secVar === 1) {
          hit("snare_alt", barStart + 1.5, 58 + eShift);
          hit("tom_high", barStart + 3.5, 58 + eShift);
        } else if (secVar === 2) {
          hit("snare_alt", barStart + 1.5, 62 + eShift);
          hit("kick", barStart + 3.0, 62 + eShift, { useSwing: false }); // 托起 D#dim7!
          hit("snare_off", barStart + 3.5, 60 + eShift);
        } else {
          hit("snare_alt", barStart + 2.5, 64 + eShift);
          hit("kick", barStart + 3.5, 64 + eShift);
        }
      } else if (bar8 === 3) {
        // "ring!" / "clock!" 呼应 + 按段落变色
        hit("snare_alt", barStart + 1.5, 60 + eShift);
        if (secVar === 1) {
          hit("snare", barStart + 2.5, 34 + eShift);
          hit("snare_off", barStart + 3.5, 56 + eShift);
        } else if (secVar === 2) {
          hit("kick", barStart + 1.5, 62 + eShift);
          hit("tom_high", barStart + 3.5, 62 + eShift);
        } else {
          hit("tom_high", barStart + 3.5, 56 + eShift);
        }
      } else if (bar8 === 4) {
        hit("snare", barStart + 0.5, 30 + eShift);
        if (secVar === 0) {
          hit("snare", barStart + 1.5, 44 + eShift);
          hit("snare_alt", barStart + 2.5, 58 + eShift);
        } else if (secVar === 1) {
          hit("snare_alt", barStart + 1.5, 58 + eShift);
          hit("kick", barStart + 2.5, 58 + eShift);
          hit("snare", barStart + 3.5, 34 + eShift);
        } else if (secVar === 2) {
          hit("kick", barStart + 1.5, 60 + eShift);
          hit("snare_off", barStart + 2.5, 62 + eShift);
          hit("snare_alt", barStart + 3.5, 64 + eShift);
        } else {
          hit("snare_alt", barStart + 1.5, 64 + eShift);
          hit("tom_high", barStart + 2.5, 62 + eShift);
          hit("kick", barStart + 3.5, 62 + eShift);
        }
      } else if (bar8 === 5) {
        hit("kick", barStart + 1.5, 60 + eShift);
        hit("snare_alt", barStart + 1.5, 62 + eShift);
        if (secVar === 1) {
          hit("snare_off", barStart + 2.5, 56 + eShift);
          hit("tom_low", barStart + 3.5, 60 + eShift);
        } else if (secVar === 2) {
          hit("snare", barStart + 2.5, 38 + eShift);
          hit("snare_alt", barStart + 3.5, 66 + eShift);
        } else {
          hit("snare", barStart + 3.0, 38 + eShift, { useSwing: false });
          hit("snare_alt", barStart + 3.5, 64 + eShift);
        }
      } else if (bar8 === 6) {
        // Bar 7 推向 "AIR!" / "ROCK!" @ 3.5 跨小节线抢拍！
        hit("snare", barStart + 1.5, 46 + eShift);
        hit(secVar === 2 ? "tom_high" : "snare_alt", barStart + 2.5, 60 + eShift);
        hit("kick", barStart + 3.5, 68 + eShift);
        hit("snare_alt", barStart + 3.5, 72 + eShift);
      }
    }
  }

  return {
    name: "Jazz Drums",
    channel: 9,
    notes,
    ccs,
  };
}

/**
 * 将完整爵士鼓轨道拆分为 7 条独立分件轨道（对应 Salamander Drumkit 的 7 个独立 .sfz），供混音阶段精细分轨处理！
 */
export function splitDrumTrackByPiece(drumsTrack) {
  const groups = ["kick", "snare", "hihat", "ride", "hitom", "lotom", "crashes"];
  const result = {};
  for (const g of groups) {
    result[g] = {
      name: `Drums - ${g}`,
      channel: 9,
      notes: drumsTrack.notes.filter((n) => n.group === g),
      ccs: [],
    };
  }
  return result;
}
