/**
 * Interactive Breakdown Controller:
 * - Sticky bottom audio dock synced to every [data-seek]/[data-cue] snippet button across all 5 chapters
 * - Dual-view Fills switcher (By Jazz Technique Category <-> By Song Timeline)
 * - Real 10-section Drum Energy Staircase chart & Song Section Map from window.SONG_DATA
 * - Active scroll-spy chapter navigation & smart deep-link resolution (?t= / #cue-xxx)
 */
(function () {
  const DATA = window.SONG_DATA;
  if (!DATA) return;

  const audio = document.getElementById("bdAudio");
  const playBtn = document.getElementById("bdPlayBtn");
  const playIcon = document.getElementById("bdPlayIcon");
  const stopBtn = document.getElementById("bdStopBtn");
  const seekBar = document.getElementById("bdSeekBar");
  const curEl = document.getElementById("bdCur");
  const durEl = document.getElementById("bdDur");
  const nowTitleEl = document.getElementById("bdNowTitle");
  const nowChordEl = document.getElementById("bdNowChord");
  const backToMvBtn = document.getElementById("backToMvBtn");
  const dockMvBtn = document.getElementById("dockMvBtn");
  const autoPauseToggle = document.getElementById("bdAutoPause");

  const DUR = DATA.meta.durationSec;
  durEl.textContent = fmt(DUR);
  seekBar.max = String(DUR);

  function fmt(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  let clipStopAt = null;
  let activeChip = null;

  function findSection(t) {
    for (let i = DATA.sections.length - 1; i >= 0; i--) {
      if (t >= DATA.sections[i].startSec - 0.05) return DATA.sections[i];
    }
    return DATA.sections[0];
  }

  const chordTrack = DATA.breakdownChords || DATA.chords;
  function findChord(t) {
    let c = chordTrack[0];
    for (let i = 0; i < chordTrack.length; i++) {
      if (chordTrack[i].t <= t + 0.04) c = chordTrack[i];
      else break;
    }
    return c;
  }

  const params = new URLSearchParams(window.location.search);
  const isEmbedded = (window.parent && window.parent !== window) || params.get("embedded") === "1";
  const langBtns = Array.from(document.querySelectorAll("[data-set-lang]"));
  let curLang = params.get("lang") === "en" ? "en"
    : params.get("lang") === "zh" ? "zh"
    : ((() => { try { return localStorage.getItem("jbr_lang") === "en" ? "en" : "zh"; } catch (_) { return "zh"; } })());
  let hostT = 0;
  let hostPaused = true;

  if (isEmbedded && audio) {
    // Embedded inside index.html: share host continuous <audio> via postMessage (ZERO audio pause!)
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }

  function postHost(msg) {
    try { window.parent.postMessage(msg, "*"); } catch (_) {}
  }

  if (isEmbedded) {
    window.addEventListener("message", (e) => {
      const msg = e.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "jbrSetLang") {
        applyBreakdownLang(msg.lang, false);
        return;
      }
      if (msg.type !== "mvAudioState") return;
      hostT = Number(msg.t) || 0;
      const wasPaused = hostPaused;
      hostPaused = Boolean(msg.paused);
      if (wasPaused !== hostPaused) {
        playIcon.textContent = hostPaused ? "▶" : "❚❚";
      }
      if (!msg.clipActive && hostPaused && activeChip) {
        activeChip.classList.remove("playing");
        activeChip = null;
      }
    });
    const closeHostBreakdown = (e) => {
      e.preventDefault();
      postHost({ type: "bdClose" });
    };
    if (backToMvBtn) backToMvBtn.addEventListener("click", closeHostBreakdown);
    if (dockMvBtn) dockMvBtn.addEventListener("click", closeHostBreakdown);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") postHost({ type: "bdClose" });
    });
    postHost({ type: "bdReady" });
  }

  function playClip(startSec, endSec, label, triggerEl) {
    if (activeChip) activeChip.classList.remove("playing");
    activeChip = triggerEl || null;
    if (activeChip) activeChip.classList.add("playing");

    const stopAt = autoPauseToggle.checked && endSec && endSec > startSec ? endSec : null;
    const clamped = Math.max(0, Math.min(DUR - 0.5, startSec));
    if (isEmbedded) {
      postHost({ type: "bdPlayClip", startSec: clamped, stopAt });
    } else {
      clipStopAt = stopAt;
      audio.currentTime = clamped;
      audio.play().catch(() => {});
    }
    if (label) {
      nowTitleEl.textContent = curLang === "en" ? `Auditioning: ${label}` : `正在试听：${label}`;
    }
  }

  // Bind every snippet button ([data-seek] or [data-cue])
  const cueById = new Map(DATA.cues.map((c) => [c.id, c]));

  function bindAudioButtons(scope = document) {
    scope.querySelectorAll("[data-cue], [data-seek]").forEach((btn) => {
      if (btn.dataset.bound === "1") return;
      btn.dataset.bound = "1";
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const cueId = btn.dataset.cue;
        if (cueId && cueById.has(cueId)) {
          const c = cueById.get(cueId);
          const s = Math.max(0, c.t - 0.35);
          const titleStr = curLang === "en" ? (c.titleEn || c.title) : c.title;
          playClip(s, Math.min(DUR, c.end + 0.4), `${fmt(Math.round(c.t))} ${titleStr}`, btn);
        } else {
          const s = Number(btn.dataset.seek || 0);
          const end = btn.dataset.end ? Number(btn.dataset.end) : null;
          const label = btn.dataset.label || btn.textContent.trim();
          playClip(s, end, label, btn);
        }
      });
    });
  }
  bindAudioButtons(document);

  // Dual-view Fills Tab Switcher (By Technique Dimension <-> By Song Timeline)
  const fillTabBtns = Array.from(document.querySelectorAll("[data-fill-tab]"));
  const fillPanels = Array.from(document.querySelectorAll("[data-fill-panel]"));
  function switchFillTab(tabName) {
    fillTabBtns.forEach((b) => b.classList.toggle("active", b.dataset.fillTab === tabName));
    fillPanels.forEach((p) => p.classList.toggle("active", p.dataset.fillPanel === tabName));
  }
  fillTabBtns.forEach((btn) => {
    btn.addEventListener("click", () => switchFillTab(btn.dataset.fillTab));
  });

  // Render real 10-section Dual Dynamic Staircase Chart (Piano Melody + Drum Avg Velocity)
  const chartHost = document.getElementById("drumArcChart");
  const sectionEnd = sec => sec.endBar === DATA.meta.totalBars ? DUR : sec.endSec;
  function renderDrumArcChart() {
    if (!chartHost) return;
    chartHost.innerHTML = "";
    const isEn = curLang === "en";
    const maxV = 112;
    DATA.sections.forEach((sec) => {
      const pPct = Math.round(((sec.pianoMelV || 0) / maxV) * 100);
      const dPct = Math.round(((sec.drumAvgV || 0) / maxV) * 100);
      const isPeak = sec.id === "bridge_2";
      const isHigh = sec.id === "solo_b" || sec.id === "bridge_1";
      const subName = isEn ? (sec.en || sec.short) : sec.zh;
      const col = document.createElement("button");
      col.className = `arc-col ${isPeak ? "is-peak" : isHigh ? "is-high" : ""}`;
      col.title = isEn
        ? `Audition ${sec.short} · ${subName} (${fmt(sec.startSec)}–${fmt(sectionEnd(sec))}) · Piano Lead ${sec.pianoMelV} / Drums ${sec.drumAvgV}`
        : `试听 ${sec.short} ${subName} (${fmt(sec.startSec)}–${fmt(sectionEnd(sec))}) · 钢琴旋律 ${sec.pianoMelV} / 鼓组 ${sec.drumAvgV}`;
      col.innerHTML = `
        <span class="arc-val"><i class="v-p">${sec.pianoMelV}</i><i class="v-d">${sec.drumAvgV}</i></span>
        <div class="arc-bars-pair">
          <div class="arc-bar-track"><div class="arc-bar-fill is-piano" style="height:${pPct}%"></div></div>
          <div class="arc-bar-track"><div class="arc-bar-fill is-drum" style="height:${dPct}%"></div></div>
        </div>
        <span class="arc-name">${sec.short}</span>
        <span class="arc-time">${fmt(sec.startSec)}</span>
      `;
      col.addEventListener("click", () => {
        const lbl = isEn
          ? `${sec.short} · ${subName} (Piano ${sec.pianoMelV} / Drums ${sec.drumAvgV})`
          : `${sec.short} ${subName}（钢琴 ${sec.pianoMelV} / 鼓 ${sec.drumAvgV}）`;
        playClip(sec.startSec, sectionEnd(sec), lbl, col);
      });
      chartHost.appendChild(col);
    });
  }

  // Render clickable 10-section Master Song Map in Chapter 2
  const songMapHost = document.getElementById("songSectionMap");
  function renderSongMap() {
    if (!songMapHost) return;
    songMapHost.innerHTML = "";
    const isEn = curLang === "en";
    DATA.sections.forEach((sec) => {
      const subName = isEn ? (sec.en || sec.short) : sec.zh;
      const card = document.createElement("button");
      card.className = "map-pill";
      card.innerHTML = `
        <div class="mp-top"><strong>${sec.short}</strong><span>${fmt(sec.startSec)}</span></div>
        <div class="mp-zh">${subName}</div>
        <div class="mp-bars">Bars ${sec.startBar}–${sec.endBar} (${sec.bars}${isEn ? " bars" : "小节"})</div>
      `;
      card.addEventListener("click", () => {
        playClip(sec.startSec, sectionEnd(sec), `${sec.short} · ${subName}`, card);
      });
      songMapHost.appendChild(card);
    });
  }

  function applyBreakdownLang(lang, notifyHost = false) {
    curLang = lang === "en" ? "en" : "zh";
    try { localStorage.setItem("jbr_lang", curLang); } catch (_) {}
    if (window.BD_I18N && window.BD_I18N.apply) window.BD_I18N.apply(curLang);
    renderDrumArcChart();
    renderSongMap();
    langBtns.forEach((b) => b.classList.toggle("active", b.dataset.setLang === curLang));
    if (notifyHost && isEmbedded) {
      postHost({ type: "bdLangChanged", lang: curLang });
    }
  }
  langBtns.forEach((b) => {
    b.addEventListener("click", () => applyBreakdownLang(b.dataset.setLang, true));
  });
  applyBreakdownLang(curLang, false);

  // Transport controls
  playBtn.addEventListener("click", () => {
    clipStopAt = null;
    if (isEmbedded) {
      postHost({ type: "bdTogglePlay" });
    } else {
      if (audio.paused) audio.play().catch(() => {});
      else audio.pause();
    }
  });
  stopBtn.addEventListener("click", () => {
    clipStopAt = null;
    if (isEmbedded) {
      postHost({ type: "bdPause" });
    } else {
      audio.pause();
    }
    if (activeChip) activeChip.classList.remove("playing");
    activeChip = null;
  });
  seekBar.addEventListener("input", () => {
    clipStopAt = null;
    const val = Number(seekBar.value);
    if (isEmbedded) {
      hostT = val;
      postHost({ type: "bdSeek", t: val });
    } else {
      audio.currentTime = val;
    }
  });

  if (!isEmbedded) {
    audio.addEventListener("play", () => { playIcon.textContent = "❚❚"; });
    audio.addEventListener("pause", () => { playIcon.textContent = "▶"; });
  }

  // Harmonic function classifier in D Major (Tonic / Subdominant / Dominant / Secondary Dominant / Modal·Passing)
  function classifyChordFunc(ch, bar) {
    if (bar === 18 && /maj7$/.test(ch)) return { key: "M", zh: "平行滑移", en: "Planing", color: "#d8b4fe" };
    if (ch === "Eb9#11") return { key: "D", zh: "替代属", en: "subV", color: "#ff8c52" };
    if (bar === 79 && /^(F9|E9)$/.test(ch)) return { key: "M", zh: "半音下行", en: "Chromatic", color: "#d8b4fe" };
    if (!ch) return { key: "T", zh: "主", en: "T", color: "#fbbf24" };
    if (/^(D(maj|6)|Bm|F#m)/.test(ch)) return { key: "T", zh: "主", en: "T", color: "#fbbf24" };
    if (/^(Gmaj|Em)/.test(ch)) return { key: "S", zh: "下属", en: "S", color: "#5eead4" };
    if (/^A(7|9|13)/.test(ch)) return { key: "D", zh: "属", en: "D", color: "#ff8c52" };
    if (/^(D7|D9|E9|E7|B7|B9|F9)/.test(ch)) return { key: "SD", zh: "副属", en: "V/x", color: "#fb7185" };
    return { key: "M", zh: "变色", en: "Col", color: "#d8b4fe" };
  }

  // Sync UI loop
  function tick() {
    const t = isEmbedded ? hostT : (audio.currentTime || 0);
    const isPaused = isEmbedded ? hostPaused : audio.paused;
    curEl.textContent = fmt(t);
    if (!seekBar.matches(":active")) seekBar.value = String(t);

    const sec = findSection(t);
    const ch = findChord(t);
    const hf = classifyChordFunc(ch.c, ch.b);
    const hfTag = curLang === "en" ? hf.en : hf.zh;
    nowChordEl.textContent = `Bar ${ch.b} · ${ch.c} (${hfTag})`;
    nowChordEl.style.color = hf.color;

    if (isPaused && !activeChip) {
      const subName = curLang === "en" ? (sec.en || sec.short) : sec.zh;
      nowTitleEl.textContent = `${sec.short} · ${subName}`;
    }

    if (!isEmbedded && clipStopAt !== null && !audio.paused && t >= clipStopAt) {
      audio.pause();
      clipStopAt = null;
      if (activeChip) activeChip.classList.remove("playing");
      activeChip = null;
    }

    if (!isEmbedded) {
      const mvHref = `index.html?from=breakdown&lang=${curLang}${t > 0.5 ? `&t=${t.toFixed(1)}` : ""}${!audio.paused ? "&play=1" : ""}`;
      if (backToMvBtn) backToMvBtn.href = mvHref;
      if (dockMvBtn) dockMvBtn.href = mvHref;
    }

    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // Scroll-spy for left chapter + subsection TOC
  const tocLinks = Array.from(document.querySelectorAll(".toc-link"));
  const subLinks = Array.from(document.querySelectorAll(".toc-sublink"));
  const chapterEls = tocLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);
  const subEls = subLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);

  function updateToc() {
    const threshold = 135;
    let activeChapterId = chapterEls[0]?.id;
    for (const el of chapterEls) {
      if (el.getBoundingClientRect().top <= threshold) activeChapterId = el.id;
    }
    tocLinks.forEach((a) => {
      a.classList.toggle("active", a.getAttribute("href") === `#${activeChapterId}`);
    });

    let activeSubId = null;
    for (const el of subEls) {
      if (el.getBoundingClientRect().top <= threshold + 20) activeSubId = el.id;
    }
    subLinks.forEach((a) => {
      const href = a.getAttribute("href");
      const belongsToChapter = href && activeChapterId && href.startsWith(`#${activeChapterId}-`);
      a.classList.toggle("active", belongsToChapter && href === `#${activeSubId}`);
    });
  }
  window.addEventListener("scroll", updateToc, { passive: true });
  updateToc();

  // Deep-link handling (?t=seconds or #cue-xxx from MV page)
  if (!isEmbedded && params.has("t")) {
    const startSec = Number(params.get("t"));
    if (!Number.isNaN(startSec) && startSec >= 0 && startSec < DUR) {
      audio.addEventListener("loadedmetadata", () => {
        audio.currentTime = startSec;
      }, { once: true });
    }
  }
  if (window.location.hash && window.location.hash.startsWith("#cue-")) {
    const cueId = window.location.hash.slice(5);
    let target = document.querySelector(window.location.hash);
    if (!target) {
      const chip = document.querySelector(`[data-cue="${cueId}"]`);
      target = chip ? (chip.closest(".info-card, .harmony-step, .tl-item") || chip) : null;
    }
    if (target) {
      // If inside a hidden fill tab panel, auto-activate that tab first!
      const hiddenPanel = target.closest("[data-fill-panel]");
      if (hiddenPanel && !hiddenPanel.classList.contains("active")) {
        switchFillTab(hiddenPanel.dataset.fillPanel);
      }
      setTimeout(() => {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.classList.add("flash-highlight");
        setTimeout(() => target.classList.remove("flash-highlight"), 2800);
      }, 250);
    }
  }
})();
