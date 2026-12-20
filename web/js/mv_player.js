/**
 * Warm Winter MV Controller (High-Performance & Zero-Lag Piano Sync):
 *  - High-precision sub-frame audio clock interpolation (eliminates Windows <audio>.currentTime 20-45ms jitter)
 *  - Hardware-crisp HTML5 Canvas 61-key MIDI piano renderer with cached offscreen base + per-key attack flash
 *    (replaces 63 DOM div class/box-shadow mutations per frame -> <0.15ms render time, locked to fast 32nd runs!)
 *  - Cached 2-layer offscreen waveform scrubber (2 drawImage calls/frame instead of 240 fillRects/frame)
 *  - Full dirty-checking on all HUD text/class nodes (0 redundant DOM writes per frame)
 *  - Collapsible / expandable bottom dock (button + hotkey H) with mini restore bar
 *  - Unified single-rAF sync with mv_scene_3d.js + bi-directional camera mode syncing (including Free Roam)
 */
(function () {
  const DATA = window.SONG_DATA;
  if (!DATA) return;

  const audio = document.getElementById("mvAudio");
  const overlay = document.getElementById("welcomeOverlay");
  const startBtn = document.getElementById("startMvBtn");
  const playBtn = document.getElementById("playToggleBtn");
  const playIcon = document.getElementById("playIcon");
  const miniPlayBtn = document.getElementById("miniPlayBtn");
  const miniPlayIcon = document.getElementById("miniPlayIcon");
  const panelLabel = document.getElementById("panelLabel");
  const cameraMenu = document.getElementById("cameraMenu");
  const cameraName = document.getElementById("currentCamera");
  const miniSeek = document.getElementById("miniSeek");
  const miniWave = document.getElementById("miniWave");
  const miniTimeEl = document.getElementById("miniTime");
  const miniChordEl = document.getElementById("miniChord");
  const dockCollapseBtn = document.getElementById("dockCollapseBtn");
  const dockExpandBtn = document.getElementById("dockExpandBtn");
  const backBtn = document.getElementById("back5Btn");
  const fwdBtn = document.getElementById("fwd5Btn");
  const loopBtn = document.getElementById("loopBtn");
  const theaterBtn = document.getElementById("theaterBtn");
  const volSlider = document.getElementById("volSlider");
  const curTimeEl = document.getElementById("curTime");
  const totTimeEl = document.getElementById("totTime");

  const telemetryPill = document.getElementById("telemetryPill");
  const secTitleEl = document.getElementById("hudSectionTitle");
  const barBadgeEl = document.getElementById("hudBarBadge");
  const chordFuncEl = document.getElementById("hudChordFunc");
  const chordMainEl = document.getElementById("hudChordMain");
  const chordNextEl = document.getElementById("hudChordNext");
  const navBreakdownBtn = document.getElementById("navBreakdownBtn");
  const navBreakdownText = document.getElementById("navBreakdownText");
  const welcomeBreakdownBtn = document.getElementById("welcomeBreakdownBtn");
  const welcomeBreakdownText = document.getElementById("welcomeBreakdownText");
  const welcomeKickerEl = document.getElementById("welcomeKicker");
  const welcomeMetaEl = document.getElementById("welcomeMeta");
  const startBtnText = document.getElementById("startBtnText");
  const helpBtn = document.getElementById("helpBtn");
  const brandChip = document.querySelector(".brand-chip");
  const legendDots = Array.from(document.querySelectorAll(".legend-dots-float .dot"));
  const langBtns = Array.from(document.querySelectorAll("[data-set-lang]"));
  const breakdownOverlay = document.getElementById("breakdownOverlay");
  const breakdownFrame = document.getElementById("breakdownFrame");

  const SVG_PLAY = '<svg class="ico ico-fill" viewBox="0 0 24 24"><polygon points="6,4 20,12 6,20"/></svg>';
  const SVG_PAUSE = '<svg class="ico ico-fill" viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
  const SVG_PLAY_SM = '<svg class="ico ico-sm ico-fill" viewBox="0 0 24 24"><polygon points="6,4 20,12 6,20"/></svg>';
  const SVG_PAUSE_SM = '<svg class="ico ico-sm ico-fill" viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';

  const sectionStrip = document.getElementById("sectionStrip");
  const waveCanvas = document.getElementById("waveCanvas");
  const waveCtx = waveCanvas.getContext("2d", { alpha: true });
  const waveHoverTip = document.getElementById("waveHoverTip");
  const pianoCanvas = document.getElementById("pianoCanvas");
  const pianoCtx = pianoCanvas.getContext("2d", { alpha: false });
  const drumPads = Array.from(document.querySelectorAll(".drum-pad"));
  const drumGlowEls = drumPads.map((p) => p.querySelector(".dp-glow"));

  const DUR = DATA.meta.durationSec;
  totTimeEl.textContent = fmtTime(DUR);

  // The compact waveform is painted once. Blit only when playback crosses a pixel.
  miniSeek.max = String(DUR);
  const miniCtx = miniWave.getContext("2d");
  const miniLayers = ["#b89d78", "#ffda8b"].map(color => {
    const layer = document.createElement("canvas");
    const w = layer.width = miniWave.width;
    const h = layer.height = miniWave.height;
    const ctx = layer.getContext("2d");
    ctx.fillStyle = color;
    const wf = DATA.audio.waveform;
    const total = 120;
    for (let i = 0; i < total; i++) {
      const bh = Math.max(4, wf[Math.floor(i * wf.length / total)] * 52);
      ctx.fillRect(i * w / total, (h - bh) / 2, 3.5, bh);
    }
    return layer;
  });
  let lastMiniPx = -1;
  function drawMini(t) {
    const w = miniWave.width, h = miniWave.height;
    const x = Math.round(w * t / DUR);
    if (x === lastMiniPx) return;
    lastMiniPx = x;
    miniSeek.value = String(t);
    miniSeek.setAttribute("aria-valuetext", fmtTime(t) + " / " + fmtTime(DUR));
    miniCtx.clearRect(0, 0, w, h);
    miniCtx.globalAlpha = 0.67;
    miniCtx.drawImage(miniLayers[0], 0, 0);
    miniCtx.globalAlpha = 1;
    if (x > 0) miniCtx.drawImage(miniLayers[1], 0, 0, x, h, 0, 0, x, h);
  }
  miniSeek.addEventListener("input", () => seekTo(miniSeek.valueAsNumber));

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  // ==========================================================================
  // 1. ULTRA-FAST CANVAS 61-KEY PIANO RENDERER (C2=36 .. D7=98)
  // ==========================================================================
  const MIN_MIDI = 36;
  const MAX_MIDI = 98;
  const NUM_KEYS = MAX_MIDI - MIN_MIDI + 1;
  const isBlack = (m) => {
    const pc = m % 12;
    return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
  };

  let whiteCount = 0;
  for (let m = MIN_MIDI; m <= MAX_MIDI; m++) if (!isBlack(m)) whiteCount++;

  // Per-key visual state arrays (zero heap allocations in render loop)
  const keyRole = new Int8Array(NUM_KEYS).fill(-1);
  const keyVel = new Float32Array(NUM_KEYS);
  const keyFlash = new Float32Array(NUM_KEYS); // bright attack flash on each new strike!
  const keyWasOn = new Uint8Array(NUM_KEYS);

  // Role color styles: 0=melody, 1=harmony, 2=fill, 3=comp, 4=bass, 5=final_arp
  const ROLE_FILL = ["#fef08a", "#f59e0b", "#7dd3fc", "#e11d48", "#dc2626", "#fffbeb"];
  const ROLE_GLOW = ["#fbbf24", "#f97316", "#38bdf8", "#f43f5e", "#ef4444", "#fde68a"];

  let pW = 600, pH = 40, pDpr = 1;
  const keyRects = new Array(NUM_KEYS);
  const whiteKeyIndices = [];
  const blackKeyIndices = [];
  const pianoBgCanvas = document.createElement("canvas");
  const pianoBgCtx = pianoBgCanvas.getContext("2d", { alpha: false });

  function buildPianoLayout() {
    const rect = pianoCanvas.parentElement.getBoundingClientRect();
    pDpr = Math.min(window.devicePixelRatio || 1, 2);
    pW = Math.max(220, Math.floor(rect.width));
    pH = Math.max(34, Math.floor(rect.height || 40));

    pianoCanvas.width = Math.round(pW * pDpr);
    pianoCanvas.height = Math.round(pH * pDpr);
    pianoCtx.setTransform(pDpr, 0, 0, pDpr, 0, 0);

    pianoBgCanvas.width = pianoCanvas.width;
    pianoBgCanvas.height = pianoCanvas.height;
    pianoBgCtx.setTransform(pDpr, 0, 0, pDpr, 0, 0);

    const whiteW = pW / whiteCount;
    const blackW = whiteW * 0.64;
    const blackH = Math.round(pH * 0.60);

    whiteKeyIndices.length = 0;
    blackKeyIndices.length = 0;

    let wIdx = 0;
    for (let m = MIN_MIDI; m <= MAX_MIDI; m++) {
      const k = m - MIN_MIDI;
      if (!isBlack(m)) {
        keyRects[k] = { x: wIdx * whiteW, w: whiteW, h: pH, black: false, midi: m };
        whiteKeyIndices.push(k);
        wIdx++;
      } else {
        keyRects[k] = { x: wIdx * whiteW - blackW * 0.5, w: blackW, h: blackH, black: true, midi: m };
        blackKeyIndices.push(k);
      }
    }

    // Pre-render static ivory & ebony keyboard bed once!
    pianoBgCtx.fillStyle = "#160508";
    pianoBgCtx.fillRect(0, 0, pW, pH);
    const wGrad = pianoBgCtx.createLinearGradient(0, 0, 0, pH);
    wGrad.addColorStop(0, "rgba(255, 244, 230, 0.24)");
    wGrad.addColorStop(1, "rgba(255, 236, 215, 0.12)");
    for (let i = 0; i < whiteKeyIndices.length; i++) {
      const r = keyRects[whiteKeyIndices[i]];
      pianoBgCtx.fillStyle = wGrad;
      pianoBgCtx.fillRect(r.x + 0.5, 0, Math.max(1, r.w - 1), r.h);
    }
    // Subtle C-octave tick markers along bottom edge
    pianoBgCtx.fillStyle = "rgba(251, 191, 36, 0.28)";
    for (let i = 0; i < whiteKeyIndices.length; i++) {
      const r = keyRects[whiteKeyIndices[i]];
      if (r.midi % 12 === 0) pianoBgCtx.fillRect(r.x + r.w * 0.3, pH - 3, r.w * 0.4, 2);
    }
    for (let i = 0; i < blackKeyIndices.length; i++) {
      const r = keyRects[blackKeyIndices[i]];
      pianoBgCtx.fillStyle = "#140508";
      pianoBgCtx.fillRect(r.x, 0, r.w, r.h);
      pianoBgCtx.strokeStyle = "rgba(240, 196, 124, 0.14)";
      pianoBgCtx.lineWidth = 0.75;
      pianoBgCtx.strokeRect(r.x + 0.5, 0, r.w - 1, r.h - 0.5);
    }
    renderPianoCanvas();
  }

  function renderPianoCanvas() {
    // 1. Fast blit of pre-rendered base keyboard
    pianoCtx.drawImage(pianoBgCanvas, 0, 0, pW, pH);

    // 2. Active white keys
    for (let i = 0; i < whiteKeyIndices.length; i++) {
      const k = whiteKeyIndices[i];
      const role = keyRole[k];
      const fl = keyFlash[k];
      if (role < 0 && fl <= 0.02) continue;
      const r = keyRects[k];
      const colIdx = role >= 0 ? role : 0;
      const alpha = role >= 0 ? Math.min(1, 0.72 + keyVel[k] * 0.28) : fl * 0.65;

      pianoCtx.globalAlpha = alpha;
      pianoCtx.fillStyle = ROLE_FILL[colIdx] || "#fef08a";
      pianoCtx.fillRect(r.x + 0.6, 0, Math.max(1, r.w - 1.2), r.h);

      // Crisp bright attack highlight strip on strike (makes repeated notes & 32nd runs pop!)
      if (fl > 0.04) {
        pianoCtx.globalAlpha = Math.min(0.95, fl);
        pianoCtx.fillStyle = "#ffffff";
        pianoCtx.fillRect(r.x + 1, pH - 7, Math.max(1, r.w - 2), 6);
      }
    }

    // 3. Re-draw black keys on top so lit white keys never bleed over black keys!
    pianoCtx.globalAlpha = 1;
    for (let i = 0; i < blackKeyIndices.length; i++) {
      const k = blackKeyIndices[i];
      const r = keyRects[k];
      const role = keyRole[k];
      const fl = keyFlash[k];
      if (role < 0 && fl <= 0.02) {
        pianoCtx.fillStyle = "#140508";
        pianoCtx.fillRect(r.x, 0, r.w, r.h);
        continue;
      }
      const colIdx = role >= 0 ? role : 0;
      pianoCtx.fillStyle = ROLE_FILL[colIdx] || "#fef08a";
      pianoCtx.globalAlpha = role >= 0 ? 0.96 : Math.min(0.8, fl);
      pianoCtx.fillRect(r.x, 0, r.w, r.h);
      if (fl > 0.05) {
        pianoCtx.fillStyle = "#ffffff";
        pianoCtx.globalAlpha = Math.min(0.9, fl * 0.85);
        pianoCtx.fillRect(r.x + 1, r.h - 5, Math.max(1, r.w - 2), 4);
      }
      pianoCtx.globalAlpha = 1;
      pianoCtx.strokeStyle = ROLE_GLOW[colIdx] || "#fbbf24";
      pianoCtx.lineWidth = 1;
      pianoCtx.strokeRect(r.x + 0.5, 0.5, r.w - 1, r.h - 1);
    }
    pianoCtx.globalAlpha = 1;
  }

  // ==========================================================================
  // 2. SECTION QUICK-JUMP PILLS (Formal Jazz 32-bar AABC Labels)
  // ==========================================================================
  const secBtnEls = [];
  const compactMap = {
    intro: "Intro", verse_a1: "A1", verse_a2: "A2", bridge_1: "B1",
    verse_c1: "C", solo_a: "Solo A", solo_b: "Solo B",
    a2_reprise: "A'", bridge_2: "B2", outro_c: "Coda",
  };
  DATA.sections.forEach((sec) => {
    const btn = document.createElement("button");
    btn.className = "sec-pill";
    btn.textContent = compactMap[sec.id] || sec.short;
    btn.title = `${sec.short} · ${sec.zh} (${fmtTime(sec.startSec)})`;
    btn.addEventListener("click", () => {
      dismissWelcome();
      seekTo(sec.startSec, true);
    });
    sectionStrip.appendChild(btn);
    secBtnEls.push({ sec, btn });
  });

  // ==========================================================================
  // 2B. HARMONIC FUNCTION CLASSIFIER & BILINGUAL (ZH / EN) LANGUAGE SWITCHER
  // ==========================================================================
  const HFUNC_META = {
    T:  {
      key: "T", color: "#fcd34d",
      zh: "主",   descZh: "主功能 Tonic (I / vi / iii) · 温暖归属与解决",
      en: "T",    descEn: "Tonic (I / vi / iii) · Warm Home & Resolution",
    },
    S:  {
      key: "S", color: "#5eead4",
      zh: "下属", descZh: "下属功能 Subdominant (IV / ii) · 柔和展开与推进",
      en: "S",    descEn: "Subdominant (IV / ii) · Gentle Lift & Pre-Dominant",
    },
    D:  {
      key: "D", color: "#ff914d",
      zh: "属",   descZh: "属功能 Dominant (V7) · 强烈张力指向主和弦",
      en: "D",    descEn: "Dominant (V7) · Strong Tension Pulling Home",
    },
    SD: {
      key: "SD", color: "#fb7185",
      zh: "副属", descZh: "副属功能 Secondary Dominant (V/IV · V/V · V/ii) · 离调驱动力",
      en: "V/x",  descEn: "Secondary Dominant (V/IV · V/V · V/ii) · Chromatic Drive",
    },
    M:  {
      key: "M", color: "#d8b4fe",
      zh: "变色", descZh: "同主音借用 / 经过减七 / 三全音替代 (iv · bVII · dim7 · bII)",
      en: "Col",  descEn: "Modal Interchange / Passing Dim7 / Tritone Sub (iv · bVII · dim7 · bII)",
    },
  };
  function classifyChordFunc(ch) {
    if (!ch) return HFUNC_META.T;
    if (/^(D(maj|6)|Bm|F#m)/.test(ch)) return HFUNC_META.T;
    if (/^(Gmaj|Em)/.test(ch)) return HFUNC_META.S;
    if (/^A(7|9|13)/.test(ch)) return HFUNC_META.D;
    if (/^(D7|D9|E9|E7|B7|B9|F9)/.test(ch)) return HFUNC_META.SD;
    return HFUNC_META.M;
  }

  const UI_I18N = {
    zh: {
      docTitle: "Jingle Bell Rock · 冬夜壁炉爵士氛围空间",
      welcomeKicker: "冬夜壁炉爵士",
      welcomeMeta: "D 大调 · 132 BPM · 2:31",
      panel: "演奏面板", seek: "播放进度", freeName: "自由漫游",
      startBtn: "开启氛围",
      welcomeBreakdown: "制作拆解",
      welcomeBreakdownTitle: "查看技术制作拆解文档",
      navBreakdown: "制作拆解",
      navBreakdownTitle: "查看完整技术制作拆解",
      brandTitle: "冬夜壁炉爵士氛围空间",
      cams: {
        auto: "自动运镜", wide: "全景视角", hearth: "壁炉视角", piano: "钢琴视角",
        tree: "圣诞树视角", window: "雪窗视角", lounge: "沙发视角", bar: "吧台视角", entry: "玄关视角",
        free: "自由漫游（拖拽旋转 / 滚轮缩放 / 右键平移 / WASD+QE）",
      },
      theaterOn: "退出影院模式 (T)", theaterOff: "影院模式 (T)",
      play: "播放 / 暂停 (Space)", back5: "快退 5s (←)", fwd5: "快进 5s (→)",
      loop: "单曲循环", vol: "音量",
      dockCollapse: "隐藏控制面板 (H)", dockExpand: "展开控制面板 (H)",
      help: "左键拖拽旋转 · 滚轮缩放 · 右键/Shift平移 · WASD/QE 移动 · Space 播放 · H 折叠面板 · T 影院",
      legends: ["主旋律", "复音 / 和声", "加花 / 32分 / 颤音", "左手低音 / Comping"],
      drums: ["底鼓 Kick", "军鼓 Snare", "踩镲 Hi-Hat", "叮叮镲 Ride", "高通 Hi-Tom", "低通 Lo-Tom", "吊镲 Crashes"],
      ariaTelemetry: "实时曲式、小节与和声功能",
      ariaCam: "视角切换",
      ariaLegend: "声部配色",
      ariaDrums: "7件爵士鼓实时触发",
    },
    en: {
      docTitle: "Jingle Bell Rock · Cozy Winter Hearth Jazz Ambience",
      welcomeKicker: "Winter Fireside Jazz",
      welcomeMeta: "D Major · 132 BPM · 2:31",
      panel: "Instruments", seek: "Playback position", freeName: "Free Roam",
      startBtn: "Enter Ambience",
      welcomeBreakdown: "Tech Breakdown",
      welcomeBreakdownTitle: "Read Technical Production Breakdown",
      navBreakdown: "Breakdown",
      navBreakdownTitle: "Open Full Technical Breakdown",
      brandTitle: "Cozy Winter Hearth Jazz Ambience",
      cams: {
        auto: "Auto Cinema Camera", wide: "Wide Cabin View", hearth: "Wood Stove View", piano: "Grand Piano View",
        tree: "Christmas Tree View", window: "Lakeside Window View", lounge: "Sofa View", bar: "Bar Counter", entry: "Entryway",
        free: "Free Roam (Drag Orbit / Scroll Zoom / Right-Drag Pan / WASD+QE)",
      },
      theaterOn: "Exit Theater Mode (T)", theaterOff: "Theater Mode (T)",
      play: "Play / Pause (Space)", back5: "Rewind 5s (←)", fwd5: "Forward 5s (→)",
      loop: "Loop Track", vol: "Volume",
      dockCollapse: "Collapse Dock (H)", dockExpand: "Expand Dock (H)",
      help: "Left-Drag Orbit · Wheel Zoom · Right/Shift-Drag Pan · WASD/QE Move · Space Play · H Dock · T Theater",
      legends: ["Lead Melody", "Harmony / Block Chords", "Fills / 32nd Runs / Trills", "LH Bass / Comping"],
      drums: ["Kick Drum", "Snare Drum", "Hi-Hat", "Ride Cymbal", "High Tom", "Floor Tom", "Crashes & Chimes"],
      ariaTelemetry: "Live form section, bar, and harmonic function",
      ariaCam: "Camera view presets",
      ariaLegend: "Piano voice color legend",
      ariaDrums: "7-piece live jazz drum kit",
    },
  };

  const urlParamsInit = new URLSearchParams(window.location.search);
  let curLang = urlParamsInit.get("lang") === "en" ? "en"
    : urlParamsInit.get("lang") === "zh" ? "zh"
    : ((() => { try { return localStorage.getItem("jbr_lang") === "en" ? "en" : "zh"; } catch (_) { return "zh"; } })());

  function applyPageLang(lang, persist = true) {
    curLang = lang === "en" ? "en" : "zh";
    if (persist) { try { localStorage.setItem("jbr_lang", curLang); } catch (_) {} }
    const tr = UI_I18N[curLang];
    document.documentElement.lang = curLang === "en" ? "en" : "zh-CN";
    document.title = tr.docTitle;
    if (welcomeKickerEl) welcomeKickerEl.textContent = tr.welcomeKicker;
    if (welcomeMetaEl) welcomeMetaEl.textContent = tr.welcomeMeta;
    if (startBtnText) startBtnText.textContent = tr.startBtn;
    if (welcomeBreakdownText) welcomeBreakdownText.textContent = tr.welcomeBreakdown;
    if (welcomeBreakdownBtn) welcomeBreakdownBtn.title = tr.welcomeBreakdownTitle;
    if (navBreakdownText) navBreakdownText.textContent = tr.navBreakdown;
    if (navBreakdownBtn) {
      navBreakdownBtn.title = tr.navBreakdownTitle;
      navBreakdownBtn.setAttribute("aria-label", tr.navBreakdown);
    }
    if (brandChip) brandChip.title = tr.brandTitle;
    if (playBtn) playBtn.title = tr.play;
    if (miniPlayBtn) miniPlayBtn.title = tr.play;
    if (backBtn) backBtn.title = tr.back5;
    if (fwdBtn) fwdBtn.title = tr.fwd5;
    if (loopBtn) loopBtn.title = tr.loop;
    if (volSlider) volSlider.setAttribute("aria-label", tr.vol);
    if (dockCollapseBtn) dockCollapseBtn.title = tr.dockCollapse;
    if (dockExpandBtn) {
      dockExpandBtn.title = tr.dockExpand;
      dockExpandBtn.setAttribute("aria-label", tr.dockExpand);
    }
    panelLabel.textContent = tr.panel;
    miniSeek.setAttribute("aria-label", tr.seek);
    if (helpBtn) helpBtn.title = tr.help;
    if (theaterBtn) theaterBtn.title = theaterMode ? tr.theaterOn : tr.theaterOff;
    if (telemetryPill) telemetryPill.setAttribute("aria-label", tr.ariaTelemetry);
    const camGroupEl = document.querySelector(".cam-group");
    if (camGroupEl) camGroupEl.setAttribute("aria-label", tr.ariaCam);
    const legEl = document.querySelector(".legend-dots-float");
    if (legEl) legEl.setAttribute("aria-label", tr.ariaLegend);
    const dkEl = document.querySelector(".drum-kit");
    if (dkEl) dkEl.setAttribute("aria-label", tr.ariaDrums);

    document.querySelectorAll("[data-cam]").forEach((b) => {
      const mode = b.dataset.cam;
      b.title = tr.cams[mode];
      let label = b.querySelector("span");
      if (!label) label = b.appendChild(document.createElement("span"));
      label.textContent = mode === "free" ? tr.freeName : tr.cams[mode];
      const active = b.classList.contains("active");
      b.setAttribute("aria-pressed", String(active));
      if (active) cameraName.textContent = label.textContent;
    });
    legendDots.forEach((d, idx) => { if (tr.legends[idx]) d.title = tr.legends[idx]; });
    drumPads.forEach((p, idx) => { if (tr.drums[idx]) p.title = tr.drums[idx]; });
    secBtnEls.forEach(({ sec, btn }) => {
      const sub = curLang === "en" ? (sec.en || sec.short) : (sec.zh || sec.short);
      btn.title = `${sec.short} · ${sub} (${fmtTime(sec.startSec)})`;
    });
    langBtns.forEach((b) => b.classList.toggle("active", b.dataset.setLang === curLang));
    // Force harmonic badge text refresh on next tick
    lastHFuncKey = "";
  }
  langBtns.forEach((b) => {
    b.addEventListener("click", () => applyPageLang(b.dataset.setLang, true));
  });

  // ==========================================================================
  // 3. CACHED 2-LAYER WAVEFORM SCRUBBER (2 drawImage calls/frame!)
  // ==========================================================================
  let waveW = 300, waveH = 40;
  let hoverFrac = -1;
  const waveIdleCache = document.createElement("canvas");
  const wavePlayCache = document.createElement("canvas");
  const waveIdleCtx = waveIdleCache.getContext("2d");
  const wavePlayCtx = wavePlayCache.getContext("2d");

  function renderWaveformLayer(ctx, mode) {
    ctx.clearRect(0, 0, waveW, waveH);
    const wf = DATA.audio.waveform;
    const n = wf.length;
    const step = waveW / n;
    const barW = Math.max(1.5, step - 1.2);

    ctx.strokeStyle = "rgba(231, 200, 136, 0.16)";
    ctx.lineWidth = 1;
    for (const sec of DATA.sections) {
      if (sec.startSec <= 0.1) continue;
      const sx = (sec.startSec / DUR) * waveW;
      ctx.beginPath(); ctx.moveTo(sx, 2); ctx.lineTo(sx, waveH - 2); ctx.stroke();
    }

    for (let i = 0; i < n; i++) {
      const f = i / n;
      const amp = Math.max(0.08, wf[i]);
      const bh = amp * (waveH - 8);
      const x = i * step;
      const y = (waveH - bh) * 0.5;
      if (mode === "played") {
        ctx.fillStyle = f > 0.71 && f < 0.82 ? "#f43f5e" : "#fbbf24";
      } else {
        ctx.fillStyle = "rgba(236, 203, 138, 0.25)";
      }
      ctx.fillRect(x, y, barW, bh);
    }
  }

  function resizeCanvases() {
    hoverFrac = -1;
    waveHoverTip.style.opacity = "0";
    waveHoverTip.style.left = "0";
    const rect = waveCanvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    waveW = Math.max(200, Math.floor(rect.width));
    waveH = 40;
    waveCanvas.width = Math.round(waveW * dpr);
    waveCanvas.height = Math.round(waveH * dpr);
    waveCanvas.style.width = waveW + "px";
    waveCanvas.style.height = waveH + "px";
    waveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    waveIdleCache.width = waveCanvas.width;
    waveIdleCache.height = waveCanvas.height;
    waveIdleCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    wavePlayCache.width = waveCanvas.width;
    wavePlayCache.height = waveCanvas.height;
    wavePlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    renderWaveformLayer(waveIdleCtx, "idle");
    renderWaveformLayer(wavePlayCtx, "played");
    drawWaveformFast(audio.currentTime || 0, hoverFrac, true);
    buildPianoLayout();
  }
  window.addEventListener("resize", resizeCanvases);

  let lastWavePx = -999, lastHoverPx = -999;
  function drawWaveformFast(curT, hFrac, force = false) {
    const prog = Math.max(0, Math.min(1, curT / DUR));
    const px = Math.round(prog * waveW * 2) / 2;
    const hx = hFrac >= 0 ? Math.round(hFrac * waveW) : -1;
    if (!force && px === lastWavePx && hx === lastHoverPx) return;
    lastWavePx = px;
    lastHoverPx = hx;

    waveCtx.clearRect(0, 0, waveW, waveH);
    waveCtx.drawImage(waveIdleCache, 0, 0, waveW, waveH);
    if (hx > px) {
      waveCtx.save();
      waveCtx.globalAlpha = 0.35;
      waveCtx.beginPath(); waveCtx.rect(px, 0, hx - px, waveH); waveCtx.clip();
      waveCtx.drawImage(wavePlayCache, 0, 0, waveW, waveH);
      waveCtx.restore();
    }
    if (px > 0) {
      waveCtx.save();
      waveCtx.beginPath(); waveCtx.rect(0, 0, px, waveH); waveCtx.clip();
      waveCtx.drawImage(wavePlayCache, 0, 0, waveW, waveH);
      waveCtx.restore();
    }
    waveCtx.fillStyle = "#fffbeb";
    waveCtx.fillRect(px - 1, 0, 2, waveH);
  }

  // ==========================================================================
  // 4. HIGH-PRECISION SUB-FRAME AUDIO CLOCK + TRANSPORT CONTROLS
  // ==========================================================================
  let smoothT = 0;
  let lastAudioRawT = 0;
  let lastPerfMs = performance.now();
  // Compensate ~22ms LAME MP3 encoder frame padding + display scanout for pinpoint piano sync!
  const VISUAL_LEAD_SEC = 0.022;

  function seekTo(sec, autoplay = false) {
    const clamped = Math.max(0, Math.min(DUR - 0.1, sec));
    audio.currentTime = clamped;
    smoothT = clamped;
    lastAudioRawT = clamped;
    lastFrameT = clamped;
    keyFlash.fill(0);
    keyWasOn.fill(0);
    if (autoplay && audio.paused) audio.play().catch(() => {});
  }

  waveCanvas.addEventListener("click", (e) => {
    const rect = waveCanvas.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    dismissWelcome();
    seekTo(frac * DUR, true);
  });
  waveCanvas.addEventListener("mousemove", (e) => {
    const rect = waveCanvas.getBoundingClientRect();
    hoverFrac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const t = hoverFrac * DUR;
    const sec = findSection(t);
    waveHoverTip.textContent = `${fmtTime(t)} · ${sec.short}`;
    waveHoverTip.style.left = `${Math.max(52, Math.min(rect.width - 52, e.clientX - rect.left))}px`;
    waveHoverTip.style.opacity = "1";
  });
  waveCanvas.addEventListener("mouseleave", () => {
    hoverFrac = -1;
    waveHoverTip.style.opacity = "0";
  });

  let welcomeDismissed = false;
  function dismissWelcome() {
    if (welcomeDismissed) return;
    welcomeDismissed = true;
    overlay.classList.add("hidden");
    document.body.classList.remove("on-cover");
  }

  function togglePlay() {
    dismissWelcome();
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }

  startBtn.addEventListener("click", () => {
    dismissWelcome();
    audio.play().catch(() => {});
    if (window.MV_SCENE) window.MV_SCENE.burst(1.1);
  });
  playBtn.addEventListener("click", togglePlay);
  if (miniPlayBtn) miniPlayBtn.addEventListener("click", togglePlay);
  backBtn.addEventListener("click", () => seekTo(audio.currentTime - 5));
  fwdBtn.addEventListener("click", () => seekTo(audio.currentTime + 5));
  loopBtn.addEventListener("click", () => {
    audio.loop = !audio.loop;
    loopBtn.classList.toggle("active", audio.loop);
  });
  volSlider.addEventListener("input", () => { audio.volume = Number(volSlider.value); });

  // Collapsible / Expandable Bottom Dock
  let dockCollapsed = document.body.classList.contains("dock-collapsed");
  function setDockCollapsed(collapsed) {
    dockCollapsed = Boolean(collapsed);
    document.body.classList.toggle("dock-collapsed", dockCollapsed);
    if (!dockCollapsed) {
      // Ensure canvas sizes stay crisp if resized while collapsed
      requestAnimationFrame(() => drawWaveformFast(smoothT, hoverFrac, true));
    }
  }
  if (dockCollapseBtn) dockCollapseBtn.addEventListener("click", () => setDockCollapsed(true));
  if (dockExpandBtn) dockExpandBtn.addEventListener("click", () => setDockCollapsed(false));

  let theaterMode = false;
  let theaterTimer;
  function revealTheaterControl() {
    if (!theaterMode) return;
    document.body.classList.remove("theater-idle");
    clearTimeout(theaterTimer);
    theaterTimer = setTimeout(() => document.body.classList.add("theater-idle"), 2400);
  }
  window.addEventListener("pointermove", revealTheaterControl, { passive: true });
  window.addEventListener("pointerdown", revealTheaterControl, { passive: true });
  function toggleTheater() {
    theaterMode = !theaterMode;
    document.body.classList.toggle("theater-mode", theaterMode);
    theaterBtn.classList.toggle("active", theaterMode);
    theaterBtn.setAttribute("aria-pressed", String(theaterMode));
    document.body.classList.remove("theater-idle");
    clearTimeout(theaterTimer);
    cameraMenu.open = false;
    revealTheaterControl();
    theaterBtn.title = theaterMode ? UI_I18N[curLang].theaterOn : UI_I18N[curLang].theaterOff;
  }
  theaterBtn.addEventListener("click", toggleTheater);

  // Camera Preset Switcher synced bi-directionally with Free Roam in mv_scene_3d.js
  const camBtns = Array.from(document.querySelectorAll("[data-cam]"));
  function highlightCamBtn(mode) {
    camBtns.forEach((b) => {
      const active = b.dataset.cam === mode;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
      if (active) cameraName.textContent = b.textContent.trim();
    });
  }
  camBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.cam;
      cameraMenu.open = false;
      highlightCamBtn(mode);
      if (window.MV_SCENE && window.MV_SCENE.setCameraMode) {
        window.MV_SCENE.setCameraMode(mode);
      }
    });
  });

  document.addEventListener("pointerdown", e => {
    if (!cameraMenu.contains(e.target)) cameraMenu.open = false;
  });
  let breakdownOpen = false;
  let breakdownLoaded = false;
  let clipStopAt = null;
  let lastBridgePostMs = 0;

  function postAudioToBreakdown(force = false) {
    if (!breakdownOpen || !breakdownFrame || !breakdownFrame.contentWindow) return;
    const now = performance.now();
    if (!force && now - lastBridgePostMs < 48) return;
    lastBridgePostMs = now;
    try {
      breakdownFrame.contentWindow.postMessage({
        type: "mvAudioState",
        t: smoothT,
        paused: audio.paused,
        dur: DUR,
        clipActive: clipStopAt !== null,
      }, "*");
    } catch (_) {}
  }

  function openBreakdown(e) {
    if (e) e.preventDefault();
    dismissWelcome();
    if (!breakdownOverlay || !breakdownFrame) {
      window.location.href = navBreakdownBtn ? navBreakdownBtn.href : "breakdown.html";
      return;
    }
    if (!breakdownLoaded) {
      breakdownLoaded = true;
      breakdownFrame.src = `breakdown.html?embedded=1&lang=${curLang}`;
    } else if (breakdownFrame.contentWindow) {
      try { breakdownFrame.contentWindow.postMessage({ type: "jbrSetLang", lang: curLang }, "*"); } catch (_) {}
    }
    breakdownOpen = true;
    document.body.classList.add("breakdown-open");
    breakdownOverlay.setAttribute("aria-hidden", "false");
    if (window.MV_SCENE && window.MV_SCENE.setRenderPaused) {
      window.MV_SCENE.setRenderPaused(true);
    }
    postAudioToBreakdown(true);
  }

  function closeBreakdown() {
    if (!breakdownOpen) return;
    breakdownOpen = false;
    clipStopAt = null;
    document.body.classList.remove("breakdown-open");
    if (breakdownOverlay) breakdownOverlay.setAttribute("aria-hidden", "true");
    dismissWelcome();
    if (window.MV_SCENE && window.MV_SCENE.setRenderPaused) {
      window.MV_SCENE.setRenderPaused(false);
    }
    requestAnimationFrame(() => drawWaveformFast(smoothT, hoverFrac, true));
  }

  if (navBreakdownBtn) navBreakdownBtn.addEventListener("click", openBreakdown);
  if (welcomeBreakdownBtn) welcomeBreakdownBtn.addEventListener("click", openBreakdown);

  window.addEventListener("message", (e) => {
    const msg = e.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "bdReady") {
      postAudioToBreakdown(true);
    } else if (msg.type === "bdClose") {
      closeBreakdown();
    } else if (msg.type === "bdPlayClip") {
      dismissWelcome();
      clipStopAt = (typeof msg.stopAt === "number" && msg.stopAt > msg.startSec) ? msg.stopAt : null;
      seekTo(Number(msg.startSec) || 0, true);
      postAudioToBreakdown(true);
    } else if (msg.type === "bdTogglePlay") {
      clipStopAt = null;
      togglePlay();
      postAudioToBreakdown(true);
    } else if (msg.type === "bdPause") {
      clipStopAt = null;
      audio.pause();
      postAudioToBreakdown(true);
    } else if (msg.type === "bdSeek") {
      clipStopAt = null;
      seekTo(Number(msg.t) || 0, false);
      postAudioToBreakdown(true);
    } else if (msg.type === "bdLangChanged") {
      applyPageLang(msg.lang, true);
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && breakdownOpen) {
      e.preventDefault();
      closeBreakdown();
      return;
    }
    if (breakdownOpen) return;
    if (!welcomeDismissed && e.code !== "Space") return;
    if (e.key === "Escape") {
      if (cameraMenu.open) { cameraMenu.open = false; cameraMenu.querySelector("summary").focus(); }
      else if (theaterMode) toggleTheater();
      return;
    }
    if (e.altKey || e.metaKey || e.ctrlKey || e.defaultPrevented) return;
    if (e.target.matches?.("textarea, input:not([type=range]), [contenteditable]")) return;
    if (e.target.type === "range" && e.code.startsWith("Arrow")) return;
    if (e.code === "Space") {
      if (cameraMenu.contains(e.target)) return;
      e.preventDefault();
      if (!e.repeat) togglePlay();
    }
    else if (e.code === "ArrowLeft") { seekTo(audio.currentTime - 5); }
    else if (e.code === "ArrowRight") { seekTo(audio.currentTime + 5); }
    else if (e.key === "t" || e.key === "T") { toggleTheater(); }
    else if (e.key === "h" || e.key === "H") { setDockCollapsed(!dockCollapsed); }
  });

  audio.addEventListener("play", () => {
    playIcon.innerHTML = SVG_PAUSE;
    if (miniPlayIcon) miniPlayIcon.innerHTML = SVG_PAUSE_SM;
    document.body.classList.add("is-playing");
    lastPerfMs = performance.now();
    smoothT = audio.currentTime || 0;
    lastAudioRawT = smoothT;
  });
  audio.addEventListener("pause", () => {
    playIcon.innerHTML = SVG_PLAY;
    if (miniPlayIcon) miniPlayIcon.innerHTML = SVG_PLAY_SM;
    document.body.classList.remove("is-playing");
  });

  const params = new URLSearchParams(window.location.search);
  const fromBreakdown = params.get("from") === "breakdown" || params.has("t");
  if (fromBreakdown) {
    dismissWelcome();
  }
  if (params.has("t")) {
    const startSec = Number(params.get("t"));
    const wantPlay = params.get("play") === "1";
    if (!Number.isNaN(startSec) && startSec >= 0 && startSec < DUR) {
      audio.addEventListener("loadedmetadata", () => seekTo(startSec, wantPlay), { once: true });
    }
  }

  // ==========================================================================
  // 5. FAST LOOKUP HELPERS & DIRTY-CHECKED REAL-TIME SYNC LOOP
  // ==========================================================================
  function findSection(t) {
    for (let i = DATA.sections.length - 1; i >= 0; i--) {
      if (t >= DATA.sections[i].startSec - 0.05) return DATA.sections[i];
    }
    return DATA.sections[0];
  }

  function findChordPair(t) {
    let lo = 0, hi = DATA.chords.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (DATA.chords[mid].t <= t + 0.04) lo = mid;
      else hi = mid - 1;
    }
    return { cur: DATA.chords[lo], nxt: DATA.chords[lo + 1] || null };
  }

  function findCue(t) {
    for (let i = DATA.cues.length - 1; i >= 0; i--) {
      const c = DATA.cues[i];
      if (t >= c.t - 0.12 && t <= c.end) return c;
    }
    return null;
  }

  // Pair each downbeat with a reply on the backbeat. Use the performed bar
  // lengths (including the ritardando) and the drummer's actual onsets. A
  // missing drum beat is a rest, so stop-time figures leave the tree still.
  const treeBeats = [];
  const barStarts = DATA.chords.filter((chord, i) => !i || chord.b !== DATA.chords[i - 1].b);
  let drumIndex = 0;
  for (let bar = 0; bar < barStarts.length; bar++) {
    const start = barStarts[bar].t;
    const section = findSection(start);
    const end = barStarts[bar + 1]?.t ?? section.endSec;
    const mood = Math.min(1, Math.max(0, (section.energy - 0.84) / 0.33));
    for (let beat = 0; beat < 4; beat++) {
      const center = start + beat * (end - start) / 4;
      const tolerance = 0.085; // Allow the late hat and final decelerating cymbal.
      while (drumIndex < DATA.drums.length && DATA.drums[drumIndex][0] < center - tolerance) drumIndex++;
      let onset = center, velocity = 0, crash = 0;
      while (drumIndex < DATA.drums.length && DATA.drums[drumIndex][0] <= center + tolerance) {
        const [time, drum, v] = DATA.drums[drumIndex++];
        if (v > velocity) { velocity = v; onset = time; }
        if (drum === 6) crash = Math.max(crash, v / 100);
      }
      if (!velocity) continue;
      const band = (2 * bar + Math.floor(beat / 2)) % 3;
      const reply = beat % 2 === 1;
      const frame = Math.min(DATA.audio.mid.length - 1, Math.round((onset + 0.04) * DATA.audio.fps));
      const transient = (DATA.audio.mid[frame] + (reply ? DATA.audio.hi : DATA.audio.lo)[frame]) / 200;
      const strength = (0.42 + 0.58 * mood) * Math.min(1.18, velocity / 132 + transient * 0.77);
      const crown = Math.max(crash, beat === 0 ? 0.64 : reply && band === 2 ? 0.43 : 0);
      treeBeats.push({ onset, band, reply, strength, crown });
    }
  }

  // Sampling the song clock keeps the envelope in sync through seeks and loops.
  const treePulse = { balls: new Float32Array(3), stars: new Float32Array(3), crown: 0 };
  let nextBeat = 0;
  function sampleTreePulse(t, playing) {
    treePulse.balls.fill(0);
    treePulse.stars.fill(0);
    treePulse.crown = 0;
    if (!playing) return;
    while (nextBeat < treeBeats.length && treeBeats[nextBeat].onset <= t) nextBeat++;
    while (nextBeat > 0 && treeBeats[nextBeat - 1].onset > t) nextBeat--;
    for (let k = nextBeat - 1; k >= 0; k--) {
      const cue = treeBeats[k], age = t - cue.onset;
      if (age >= 0.8) break;
      // Fade the last trace of the light to zero during a missed beat.
      const release = Math.exp(-age * 4.6) * Math.min(1, (0.8 - age) / 0.32);
      const pulse = cue.strength * (1 - Math.exp(-age * 38)) * release * 1.47;
      const group = cue.reply ? treePulse.stars : treePulse.balls;
      group[cue.band] = pulse;
      treePulse.crown = Math.max(treePulse.crown, pulse * cue.crown);
    }
  }

  const drumDecay = new Float32Array(7);
  const drumActivePrev = new Uint8Array(7);
  const activePitches = [];
  let lastFrameT = -1;
  let lastCueId = null;
  let lastTimeStr = "";
  let lastSecId = "";
  let lastBarNum = -1;
  let lastChordStr = "";
  let lastHFuncKey = "";
  let lastNextStr = "";
  let lastNavSecTenths = -1;
  let lastMiniTime = "";
  let lastMiniChord = "";

  function tick(nowMs) {
    const now = nowMs || performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastPerfMs) / 1000));
    lastPerfMs = now;

    const rawT = audio.currentTime || 0;
    const playing = !audio.paused;

    // Smooth sub-frame clock interpolation (eliminates Windows coarse audio.currentTime stepping!)
    if (playing) {
      if (Math.abs(rawT - lastAudioRawT) > 0.0005) {
        // Audio driver ticked: jump on large seek, smoothly phase-lock on small drift
        if (Math.abs(rawT - smoothT) > 0.09) smoothT = rawT;
        else smoothT += (rawT - smoothT) * 0.45;
        lastAudioRawT = rawT;
      } else {
        smoothT = Math.min(rawT + 0.045, smoothT + dt * (audio.playbackRate || 1));
      }
    } else {
      smoothT = rawT;
      lastAudioRawT = rawT;
    }

    const t = Math.max(0, Math.min(DUR, smoothT));
    const tVis = playing ? Math.min(DUR, t + VISUAL_LEAD_SEC) : t;

    // Auto-pause audition clip requested from embedded Breakdown view
    if (clipStopAt !== null && playing && t >= clipStopAt) {
      audio.pause();
      clipStopAt = null;
      postAudioToBreakdown(true);
    }

    // While Breakdown overlay covers the viewport, keep audio synced & push clock to iframe without wasting canvas/3D GPU!
    if (breakdownOpen) {
      postAudioToBreakdown(false);
      lastFrameT = tVis;
      return;
    }

    // Dirty-checked HUD & Nav Updates (Zero unnecessary DOM mutations!)
    const timeStr = fmtTime(t);
    if (timeStr !== lastTimeStr) {
      lastTimeStr = timeStr;
      curTimeEl.textContent = timeStr;
    }

    const navTenths = Math.floor(t * 2); // update link at 2Hz max
    if (navBreakdownBtn && navTenths !== lastNavSecTenths) {
      lastNavSecTenths = navTenths;
      navBreakdownBtn.href = t > 0.5 ? `breakdown.html?lang=${curLang}&t=${t.toFixed(1)}` : `breakdown.html?lang=${curLang}`;
    }

    const sec = findSection(t);
    if (sec.id !== lastSecId) {
      lastSecId = sec.id;
      secTitleEl.textContent = sec.short;
      for (let i = 0; i < secBtnEls.length; i++) {
        secBtnEls[i].btn.classList.toggle("active", secBtnEls[i].sec.id === sec.id);
      }
    }

    const { cur, nxt } = findChordPair(tVis);
    const curHF = classifyChordFunc(cur.c);
    if (cur.b !== lastBarNum) {
      lastBarNum = cur.b;
      barBadgeEl.textContent = `${cur.b} / ${DATA.meta.totalBars}`;
    }
    if (cur.c !== lastChordStr) {
      lastChordStr = cur.c;
      chordMainEl.textContent = cur.c;
    }
    const hfSig = `${curHF.key}:${curLang}`;
    if (hfSig !== lastHFuncKey) {
      lastHFuncKey = hfSig;
      if (telemetryPill) telemetryPill.dataset.hfunc = curHF.key;
      if (chordFuncEl) {
        chordFuncEl.textContent = curLang === "en" ? curHF.en : curHF.zh;
        chordFuncEl.title = curLang === "en" ? curHF.descEn : curHF.descZh;
      }
    }
    const nxtStr = nxt ? `→ ${nxt.c}` : "✦";
    if (nxtStr !== lastNextStr) {
      lastNextStr = nxtStr;
      chordNextEl.textContent = nxtStr;
      chordNextEl.style.color = nxt ? classifyChordFunc(nxt.c).color : "";
    }
    if (dockCollapsed) {
      if (!theaterMode && welcomeDismissed) drawMini(t);
      if (miniTimeEl && timeStr !== lastMiniTime) {
        lastMiniTime = timeStr;
        miniTimeEl.textContent = timeStr;
      }
      if (miniChordEl && cur.c !== lastMiniChord) {
        lastMiniChord = cur.c;
        miniChordEl.textContent = cur.c;
        miniChordEl.style.color = curHF.color;
      }
    }

    // Multi-band real audio envelope
    const envIdx = Math.max(0, Math.min(DATA.audio.lo.length - 1, Math.floor(t * DATA.audio.fps)));
    const lo = playing ? DATA.audio.lo[envIdx] / 100 : 0.16;
    const mid = playing ? DATA.audio.mid[envIdx] / 100 : 0.14;
    const hi = playing ? DATA.audio.hi[envIdx] / 100 : 0.10;

    // Update 61-key MIDI state (O(log N + active notes), zero DOM touches!)
    keyRole.fill(-1);
    const flashDecay = dt * 8.5;
    for (let k = 0; k < NUM_KEYS; k++) {
      if (keyFlash[k] > 0) keyFlash[k] = Math.max(0, keyFlash[k] - flashDecay);
    }

    let bellHit = 0;
    activePitches.length = 0;

    if (playing || t > 0) {
      const pNotes = DATA.piano;
      let loIdx = 0, hiIdx = pNotes.length - 1;
      const winStart = tVis - 4.0;
      while (loIdx < hiIdx) {
        const midIdx = (loIdx + hiIdx) >> 1;
        if (pNotes[midIdx][0] < winStart) loIdx = midIdx + 1;
        else hiIdx = midIdx;
      }
      for (let i = loIdx; i < pNotes.length; i++) {
        const note = pNotes[i];
        const nt = note[0], nd = note[1], pitch = note[2], vel = note[3], role = note[4];
        if (nt > tVis + 0.012) break;
        const holdDur = Math.max(0.065, nd);
        if (tVis >= nt && tVis <= nt + holdDur) {
          activePitches.push(pitch);
          const k = pitch - MIN_MIDI;
          if (k >= 0 && k < NUM_KEYS) {
            // Higher-priority roles (melody=0, fill=2, arp=5) take visual color precedence
            if (keyRole[k] < 0 || role === 0 || role === 2 || role === 5) {
              keyRole[k] = role;
              keyVel[k] = vel / 127;
            }
          }
        }
        // Trigger crisp strike flash on newly hit notes (even on rapid repeated notes!)
        if (playing && lastFrameT >= 0 && nt > lastFrameT && nt <= tVis) {
          const k = pitch - MIN_MIDI;
          if (k >= 0 && k < NUM_KEYS) keyFlash[k] = Math.min(1, 0.55 + (vel / 127) * 0.55);
          if (pitch >= 83 || role === 5) bellHit = Math.max(bellHit, vel / 127);
        }
      }
    }

    // Track 7-piece jazz drum hits
    const drumDecayStep = dt * 5.2;
    for (let g = 0; g < 7; g++) drumDecay[g] = Math.max(0, drumDecay[g] - drumDecayStep);
    let kickHit = 0, snareHit = 0;
    if (playing && lastFrameT >= 0 && tVis >= lastFrameT && tVis - lastFrameT < 0.35) {
      const dHits = DATA.drums;
      let loIdx = 0, hiIdx = dHits.length - 1;
      while (loIdx < hiIdx) {
        const midIdx = (loIdx + hiIdx) >> 1;
        if (dHits[midIdx][0] < lastFrameT) loIdx = midIdx + 1;
        else hiIdx = midIdx;
      }
      for (let i = loIdx; i < dHits.length; i++) {
        const h = dHits[i];
        if (h[0] > tVis) break;
        if (h[0] > lastFrameT) {
          const grp = h[1];
          const vNorm = Math.min(1, h[2] / 112);
          drumDecay[grp] = Math.max(drumDecay[grp], vNorm);
          if (grp === 0) kickHit = Math.max(kickHit, vNorm);
          if (grp === 1) snareHit = Math.max(snareHit, vNorm);
          if (grp === 6) bellHit = Math.max(bellHit, vNorm * 1.1);
        }
      }
    }

    // Only draw bottom dock canvases & pads when dock is visible!
    if (!dockCollapsed && !theaterMode) {
      renderPianoCanvas();
      drawWaveformFast(t, hoverFrac);
      for (let idx = 0; idx < 7; idx++) {
        const lvl = drumDecay[idx];
        const glowEl = drumGlowEls[idx];
        if (glowEl) glowEl.style.opacity = lvl > 0.01 ? lvl.toFixed(2) : "0";
        const isOn = lvl > 0.14 ? 1 : 0;
        if (isOn !== drumActivePrev[idx]) {
          drumActivePrev[idx] = isOn;
          drumPads[idx].classList.toggle("active", isOn === 1);
        }
      }
    }

    if (window.MV_SCENE) {
      sampleTreePulse(tVis, playing);
      window.MV_SCENE.updateAudioState({
        t,
        treePulse,
        playing,
        lo,
        mid,
        hi,
        sectionId: sec.id,
        sectionEnergy: sec.energy,
        harmonicFunc: curHF.key,
        kickHit,
        snareHit,
        bellHit,
        activePitches,
      });
    }

    lastFrameT = tVis;
  }

  applyPageLang(curLang, false);
  resizeCanvases();

  // Let playback start on the first paint, before procedural textures and
  // shader compilation. Transfer the clock to the renderer once it is ready.
  let playerFrame;
  function standaloneLoop(now) {
    tick(now);
    playerFrame = requestAnimationFrame(standaloneLoop);
  }
  playerFrame = requestAnimationFrame(standaloneLoop);

  function loadRoom(use3D) {
    const script = document.createElement("script");
    script.src = use3D ? "web/js/mv_scene_3d.js" : "web/js/mv_scene.js";
    script.onload = () => {
      const scene = window.MV_SCENE;
      if (use3D && !scene?.is3D) return loadRoom(false);
      if (scene?.is3D) {
        cancelAnimationFrame(playerFrame);
        scene.onBeforeRender(tick);
        scene.onCameraChange(highlightCamBtn);
        scene.setCameraMode(cameraMenu.querySelector(".active").dataset.cam);
        scene.setRenderPaused(breakdownOpen);
      } else {
        cameraMenu.hidden = true;
      }
      requestAnimationFrame(() => document.getElementById("roomStill").classList.add("ready"));
    };
    if (use3D) script.onerror = () => loadRoom(false);
    document.body.appendChild(script);
  }
  document.addEventListener("DOMContentLoaded", () => {
    requestAnimationFrame(() => requestAnimationFrame(() => loadRoom(Boolean(window.THREE))));
  }, { once: true });
})();
