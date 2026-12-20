/**
 * Warm Winter Fireplace Cabin — Interactive Canvas MV Renderer
 * Synchronized to real audio multi-band envelope + real 1,617 piano notes + 1,091 drum hits.
 */
(function () {
  const DATA = window.SONG_DATA;
  if (!DATA) return;

  const canvas = document.getElementById("mvCanvas");
  const ctx = canvas.getContext("2d");

  let W = 0, H = 0, DPR = 1;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  // --- Scene Entities ---
  const STARS = Array.from({ length: 85 }, () => ({
    x: Math.random(),
    y: Math.random() * 0.56,
    r: 0.6 + Math.random() * 1.6,
    phase: Math.random() * Math.PI * 2,
    speed: 0.6 + Math.random() * 1.8,
  }));

  const SNOW = Array.from({ length: 190 }, (_, i) => {
    const layer = i < 95 ? 0 : i < 155 ? 1 : 2;
    return {
      x: Math.random(),
      y: Math.random(),
      r: layer === 0 ? 1.1 + Math.random() * 1.1 : layer === 1 ? 2.0 + Math.random() * 1.8 : 3.4 + Math.random() * 2.8,
      vy: layer === 0 ? 0.035 + Math.random() * 0.025 : layer === 1 ? 0.065 + Math.random() * 0.04 : 0.11 + Math.random() * 0.05,
      vx: -0.025 - Math.random() * 0.045,
      sway: Math.random() * Math.PI * 2,
      alpha: layer === 0 ? 0.35 + Math.random() * 0.3 : layer === 1 ? 0.55 + Math.random() * 0.32 : 0.28 + Math.random() * 0.28,
      layer,
    };
  });

  const EMBERS = Array.from({ length: 46 }, () => resetEmber({}, true));
  function resetEmber(e, init = false) {
    e.x = (Math.random() - 0.5) * 0.9;
    e.y = init ? Math.random() : 0;
    e.vx = (Math.random() - 0.5) * 0.18;
    e.vy = 0.25 + Math.random() * 0.45;
    e.size = 1.2 + Math.random() * 2.4;
    e.life = init ? Math.random() : 0;
    e.maxLife = 1.2 + Math.random() * 1.8;
    e.hue = 24 + Math.random() * 26;
    return e;
  }

  // Diamond Bling-Bling Starbursts triggered by high notes / bells / crashes
  const SPARKLES = [];
  function spawnSparkle(xNorm, yNorm, strength = 1.0, tint = "gold") {
    if (SPARKLES.length > 75) SPARKLES.shift();
    SPARKLES.push({
      x: xNorm,
      y: yNorm,
      age: 0,
      maxAge: 0.75 + Math.random() * 0.85,
      size: (8 + Math.random() * 16) * strength,
      rot: Math.random() * Math.PI,
      tint,
    });
  }

  // Christmas Tree Ornaments (normalized relative to tree bounding box)
  const ORNAMENTS = [
    { rx: 0.0, ry: 0.12, c: "#fbbf24" },
    { rx: -0.18, ry: 0.26, c: "#f59e0b" }, { rx: 0.15, ry: 0.29, c: "#93c5fd" },
    { rx: -0.26, ry: 0.43, c: "#fde68a" }, { rx: 0.02, ry: 0.41, c: "#fb923c" }, { rx: 0.25, ry: 0.45, c: "#fbbf24" },
    { rx: -0.35, ry: 0.60, c: "#93c5fd" }, { rx: -0.11, ry: 0.58, c: "#fde68a" }, { rx: 0.14, ry: 0.61, c: "#f59e0b" }, { rx: 0.34, ry: 0.63, c: "#fbbf24" },
    { rx: -0.42, ry: 0.78, c: "#fbbf24" }, { rx: -0.19, ry: 0.76, c: "#fb923c" }, { rx: 0.06, ry: 0.79, c: "#93c5fd" }, { rx: 0.29, ry: 0.77, c: "#fde68a" }, { rx: 0.44, ry: 0.81, c: "#f59e0b" },
  ];

  // Shared live state updated from audio player
  const state = {
    t: 0,
    playing: false,
    lo: 0.18,
    mid: 0.18,
    hi: 0.12,
    sectionId: "intro",
    sectionEnergy: 0.84,
    kickPulse: 0,
    snarePulse: 0,
    bellPulse: 0,
    lastSparkleNoteIdx: -1,
  };

  window.MV_SCENE = {
    updateAudioState(s) {
      state.t = s.t;
      state.playing = s.playing;
      state.lo = state.lo * 0.74 + s.lo * 0.26;
      state.mid = state.mid * 0.76 + s.mid * 0.24;
      state.hi = state.hi * 0.72 + s.hi * 0.28;
      state.sectionId = s.sectionId;
      state.sectionEnergy = s.sectionEnergy;
      if (s.kickHit > 0) state.kickPulse = Math.max(state.kickPulse, s.kickHit);
      if (s.snareHit > 0) state.snarePulse = Math.max(state.snarePulse, s.snareHit);
      if (s.bellHit > 0) {
        state.bellPulse = Math.max(state.bellPulse, s.bellHit);
        const count = s.t > 138 ? 3 : 1;
        for (let k = 0; k < count; k++) {
          spawnSparkle(
            0.16 + Math.random() * 0.68,
            0.12 + Math.random() * 0.44,
            0.85 + s.bellHit * 0.65,
            Math.random() > 0.35 ? "gold" : "ice"
          );
        }
      }
    },
    burst(strength = 1.0) {
      for (let i = 0; i < 6; i++) {
        spawnSparkle(0.2 + Math.random() * 0.6, 0.14 + Math.random() * 0.42, strength, i % 2 === 0 ? "gold" : "ice");
      }
    },
  };

  function drawStarburst(x, y, size, alpha, rot, tint) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = alpha;
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 1.4);
    if (tint === "ice") {
      glow.addColorStop(0, "rgba(224, 242, 254, 0.95)");
      glow.addColorStop(0.35, "rgba(147, 197, 253, 0.42)");
      glow.addColorStop(1, "rgba(147, 197, 253, 0)");
    } else {
      glow.addColorStop(0, "rgba(255, 251, 235, 0.98)");
      glow.addColorStop(0.35, "rgba(251, 191, 36, 0.48)");
      glow.addColorStop(1, "rgba(245, 158, 11, 0)");
    }
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, size * 1.4, 0, Math.PI * 2);
    ctx.fill();

    // 4-point diamond star rays
    ctx.fillStyle = tint === "ice" ? "#eff6ff" : "#fffbeb";
    for (let k = 0; k < 2; k++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.quadraticCurveTo(size * 0.12, -size * 0.12, size * 0.14, 0);
      ctx.quadraticCurveTo(size * 0.12, size * 0.12, 0, size);
      ctx.quadraticCurveTo(-size * 0.12, size * 0.12, -size * 0.14, 0);
      ctx.quadraticCurveTo(-size * 0.12, -size * 0.12, 0, -size);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPineSilhouette(cx, baseY, width, height, color) {
    ctx.fillStyle = color;
    const tiers = 5;
    for (let i = 0; i < tiers; i++) {
      const f0 = i / tiers;
      const f1 = (i + 1) / tiers;
      const topY = baseY - height * (1 - f0 * 0.72);
      const botY = baseY - height * (1 - f1) * 0.85;
      const w = width * (0.28 + f1 * 0.72);
      ctx.beginPath();
      ctx.moveTo(cx, topY);
      ctx.lineTo(cx - w * 0.5, botY);
      ctx.lineTo(cx + w * 0.5, botY);
      ctx.closePath();
      ctx.fill();
    }
  }

  let lastTs = performance.now();

  function render(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    const clock = now * 0.001;

    state.kickPulse = Math.max(0, state.kickPulse - dt * 3.4);
    state.snarePulse = Math.max(0, state.snarePulse - dt * 4.2);
    state.bellPulse = Math.max(0, state.bellPulse - dt * 1.8);

    // Mirror exact fast-saturating intro bloom (0..3.64s, k=4.5)
    let warmthBloom = 1.0;
    if (state.playing && state.t < 3.8) {
      const u = Math.max(0, Math.min(1, state.t / 3.64));
      warmthBloom = 0.25 + 0.75 * ((1 - Math.exp(-4.5 * u)) / (1 - Math.exp(-4.5)));
    } else if (!state.playing && state.t === 0) {
      warmthBloom = 0.78;
    }

    // Snow wind intensity (stronger in intro/outro matching snow_wind.py!)
    const windFactor =
      state.t < 6.5 ? 1.55 :
      state.t > 136 ? 1.65 :
      state.sectionId === "bridge_2" ? 1.35 : 0.9;

    // ------------------------------------------------------------------
    // 1. PANORAMIC CABIN WINDOW RECTANGLE
    // ------------------------------------------------------------------
    const winX = W * 0.07;
    const winY = H * 0.075;
    const winW = W * 0.86;
    const winH = H * 0.59;

    // Cabin wall dark cedar backdrop
    const wallGrad = ctx.createLinearGradient(0, 0, 0, H);
    wallGrad.addColorStop(0, "#120f14");
    wallGrad.addColorStop(0.55, "#1a1312");
    wallGrad.addColorStop(1, "#0f0b0b");
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle horizontal wooden cabin planks on outer walls
    ctx.save();
    ctx.strokeStyle = "rgba(255, 210, 150, 0.035)";
    ctx.lineWidth = 1;
    for (let py = 24; py < H; py += 42) {
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(W, py);
      ctx.stroke();
    }
    ctx.restore();

    // Clip to window pane for winter night landscape + snowfall
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, 10);
    ctx.clip();

    // Midnight snowy sky gradient
    const sky = ctx.createLinearGradient(0, winY, 0, winY + winH);
    const climaxGlow = state.sectionId === "bridge_2" ? 0.14 : state.sectionId === "outro_c" ? 0.1 : 0.0;
    sky.addColorStop(0, "#070e1d");
    sky.addColorStop(0.48, "#0f203b");
    sky.addColorStop(0.82, "#193052");
    sky.addColorStop(1, "#253e5e");
    ctx.fillStyle = sky;
    ctx.fillRect(winX, winY, winW, winH);

    // Soft Northern Winter Aurora / Starlight Halo responding to mid/hi audio
    const aurora = ctx.createRadialGradient(
      winX + winW * 0.52, winY + winH * 0.25, 10,
      winX + winW * 0.52, winY + winH * 0.35, winW * 0.58
    );
    const aAlpha = (0.10 + state.hi * 0.14 + climaxGlow) * warmthBloom;
    aurora.addColorStop(0, `rgba(147, 197, 253, ${aAlpha.toFixed(3)})`);
    aurora.addColorStop(0.5, `rgba(56, 189, 248, ${(aAlpha * 0.4).toFixed(3)})`);
    aurora.addColorStop(1, "rgba(15, 32, 59, 0)");
    ctx.fillStyle = aurora;
    ctx.fillRect(winX, winY, winW, winH);

    // Twinkling stars
    for (const st of STARS) {
      const tw = 0.45 + 0.55 * Math.sin(clock * st.speed + st.phase);
      const sx = winX + st.x * winW;
      const sy = winY + st.y * winH;
      ctx.fillStyle = `rgba(235, 245, 255, ${(tw * (0.5 + state.hi * 0.45)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, st.r * (0.9 + state.bellPulse * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }

    // Frosty Glowing Winter Moon
    const moonX = winX + winW * 0.78;
    const moonY = winY + winH * 0.22;
    const moonHalo = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, 96);
    moonHalo.addColorStop(0, "rgba(255, 250, 232, 0.92)");
    moonHalo.addColorStop(0.22, "rgba(224, 242, 254, 0.35)");
    moonHalo.addColorStop(1, "rgba(147, 197, 253, 0)");
    ctx.fillStyle = moonHalo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 96, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fffbeb";
    ctx.beginPath();
    ctx.arc(moonX, moonY, 17, 0, Math.PI * 2);
    ctx.fill();

    // Distant snowy rolling hills
    ctx.fillStyle = "#142742";
    ctx.beginPath();
    ctx.moveTo(winX, winY + winH);
    ctx.quadraticCurveTo(winX + winW * 0.28, winY + winH * 0.66, winX + winW * 0.56, winY + winH * 0.80);
    ctx.quadraticCurveTo(winX + winW * 0.80, winY + winH * 0.90, winX + winW, winY + winH * 0.72);
    ctx.lineTo(winX + winW, winY + winH);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#1c3354";
    ctx.beginPath();
    ctx.moveTo(winX, winY + winH);
    ctx.quadraticCurveTo(winX + winW * 0.22, winY + winH * 0.84, winX + winW * 0.52, winY + winH * 0.86);
    ctx.quadraticCurveTo(winX + winW * 0.78, winY + winH * 0.76, winX + winW, winY + winH * 0.88);
    ctx.lineTo(winX + winW, winY + winH);
    ctx.closePath();
    ctx.fill();

    // Distant snowy forest pines outside the window
    const baseForestY = winY + winH * 0.94;
    const pineSpecs = [
      [0.08, 0.08, 0.25], [0.15, 0.10, 0.33], [0.22, 0.07, 0.22],
      [0.34, 0.06, 0.19], [0.64, 0.07, 0.23], [0.71, 0.09, 0.30],
      [0.86, 0.10, 0.34], [0.93, 0.08, 0.26],
    ];
    for (const [px, pw, ph] of pineSpecs) {
      drawPineSilhouette(winX + winW * px, baseForestY, winW * pw, winH * ph, "#0c1b30");
    }

    // Tiny distant cozy cabin warm window dot in the snowy valley
    const farX = winX + winW * 0.44;
    const farY = winY + winH * 0.81;
    const farGlow = ctx.createRadialGradient(farX, farY, 1, farX, farY, 22);
    farGlow.addColorStop(0, "rgba(251, 191, 36, 0.85)");
    farGlow.addColorStop(1, "rgba(245, 158, 11, 0)");
    ctx.fillStyle = farGlow;
    ctx.beginPath();
    ctx.arc(farX, farY, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fef3c7";
    ctx.fillRect(farX - 2.5, farY - 2, 5, 4);

    // Snowfall (3 parallax layers driven by windFactor)
    for (const fl of SNOW) {
      fl.y += fl.vy * dt * (0.85 + windFactor * 0.35);
      fl.x += (fl.vx * windFactor + Math.sin(clock * 1.1 + fl.sway) * 0.012) * dt;
      if (fl.y > 1.04) { fl.y = -0.04; fl.x = Math.random(); }
      if (fl.x < -0.04) fl.x = 1.04;
      if (fl.x > 1.04) fl.x = -0.04;

      const fx = winX + fl.x * winW;
      const fy = winY + fl.y * winH;
      ctx.fillStyle = `rgba(232, 244, 255, ${(fl.alpha * (0.78 + state.hi * 0.25)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(fx, fy, fl.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Diamond Starbursts (Bling-Bling bells / 32nd-note cascade / Outro waterfall)
    for (let i = SPARKLES.length - 1; i >= 0; i--) {
      const sp = SPARKLES[i];
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        SPARKLES.splice(i, 1);
        continue;
      }
      const p = sp.age / sp.maxAge;
      const alpha = Math.sin(p * Math.PI);
      drawStarburst(winX + sp.x * winW, winY + sp.y * winH, sp.size * (0.65 + p * 0.55), alpha, sp.rot + p * 0.5, sp.tint);
    }

    // Frosted window corner vignette
    const frostGrad = ctx.createRadialGradient(
      winX + winW * 0.5, winY + winH * 0.5, winW * 0.25,
      winX + winW * 0.5, winY + winH * 0.5, winW * 0.65
    );
    frostGrad.addColorStop(0, "rgba(0,0,0,0)");
    frostGrad.addColorStop(1, "rgba(186, 230, 253, 0.14)");
    ctx.fillStyle = frostGrad;
    ctx.fillRect(winX, winY, winW, winH);

    // Timber Window Mullions (panoramic 3-pane cabin frame)
    ctx.strokeStyle = "#261812";
    ctx.lineWidth = Math.max(8, W * 0.008);
    ctx.beginPath();
    ctx.moveTo(winX + winW * 0.333, winY);
    ctx.lineTo(winX + winW * 0.333, winY + winH);
    ctx.moveTo(winX + winW * 0.666, winY);
    ctx.lineTo(winX + winW * 0.666, winY + winH);
    ctx.moveTo(winX, winY + winH * 0.62);
    ctx.lineTo(winX + winW, winY + winH * 0.62);
    ctx.stroke();

    // Warm rim highlight on mullions from the indoor hearth
    ctx.strokeStyle = `rgba(251, 191, 36, ${(0.12 * warmthBloom).toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(winX + 2, winY + 2, winW - 4, winH - 4);
    ctx.restore();

    // Outer heavy timber window casing & sill
    ctx.strokeStyle = "#2b1a12";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, 10);
    ctx.stroke();

    // Window wooden sill
    ctx.fillStyle = "#311e14";
    ctx.fillRect(winX - 18, winY + winH - 4, winW + 36, 16);
    ctx.fillStyle = `rgba(251, 191, 36, ${(0.18 * warmthBloom).toFixed(3)})`;
    ctx.fillRect(winX - 18, winY + winH - 4, winW + 36, 2);

    // ------------------------------------------------------------------
    // 2. WARM FAIRY STRING LIGHTS DRAPED ABOVE THE WINDOW
    // ------------------------------------------------------------------
    ctx.save();
    ctx.strokeStyle = "rgba(40, 26, 18, 0.9)";
    ctx.lineWidth = 2;
    const bulbCount = 19;
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const u = i / 60;
      const sx = winX + u * winW;
      const sag = Math.sin(u * Math.PI * 3) * 14;
      const sy = winY + 12 + Math.abs(sag);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    for (let i = 1; i < bulbCount; i++) {
      const u = i / bulbCount;
      const bx = winX + u * winW;
      const by = winY + 14 + Math.abs(Math.sin(u * Math.PI * 3) * 14);
      const pulse = (0.65 + 0.35 * Math.sin(clock * 2.4 + i * 0.9) + state.mid * 0.35) * warmthBloom;
      const bg = ctx.createRadialGradient(bx, by, 1, bx, by, 18);
      bg.addColorStop(0, `rgba(255, 245, 205, ${Math.min(1, pulse).toFixed(3)})`);
      bg.addColorStop(0.35, `rgba(251, 191, 36, ${(pulse * 0.45).toFixed(3)})`);
      bg.addColorStop(1, "rgba(245, 158, 11, 0)");
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fffbeb";
      ctx.beginPath();
      ctx.arc(bx, by, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // ------------------------------------------------------------------
    // 3. INDOOR CHRISTMAS TREE (RIGHT SIDE) WITH AUDIO-REACTIVE LIGHTS
    // ------------------------------------------------------------------
    const treeX = W * 0.87;
    const treeBaseY = H * 0.86;
    const treeW = Math.min(240, W * 0.21);
    const treeH = H * 0.50;
    drawPineSilhouette(treeX, treeBaseY, treeW, treeH, "#0e221b");
    drawPineSilhouette(treeX - 3, treeBaseY - 2, treeW * 0.92, treeH * 0.96, "#143026");

    // Tree topper star
    drawStarburst(
      treeX,
      treeBaseY - treeH * 0.99,
      14 + state.bellPulse * 10 + state.hi * 6,
      0.85 * warmthBloom,
      clock * 0.25,
      "gold"
    );

    // Ornaments twinkling with mid/hi piano notes
    ORNAMENTS.forEach((o, idx) => {
      const ox = treeX + o.rx * treeW;
      const oy = treeBaseY - treeH * (1 - o.ry);
      const glowAmt = (0.55 + 0.45 * Math.sin(clock * 2.8 + idx * 1.4) + state.hi * 0.5) * warmthBloom;
      const og = ctx.createRadialGradient(ox, oy, 1, ox, oy, 15);
      og.addColorStop(0, o.c);
      og.addColorStop(1, "rgba(245, 158, 11, 0)");
      ctx.save();
      ctx.globalAlpha = Math.min(1, glowAmt * 0.72);
      ctx.fillStyle = og;
      ctx.beginPath();
      ctx.arc(ox, oy, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = o.c;
      ctx.beginPath();
      ctx.arc(ox, oy, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // ------------------------------------------------------------------
    // 4. LIVING HEARTH FIREPLACE (LOWER LEFT-CENTER) & WARM ROOM GLOW
    // ------------------------------------------------------------------
    const fireX = W * 0.22;
    const fireBaseY = H * 0.85;
    const fireW = Math.min(260, W * 0.26);
    const fireH = Math.min(165, H * 0.22);
    const fireEnergy = (0.58 + state.lo * 0.65 + state.kickPulse * 0.35 + (state.sectionEnergy - 0.84) * 0.7) * warmthBloom;

    // Stone mantel & firebox arch
    ctx.save();
    ctx.fillStyle = "#1d1514";
    ctx.beginPath();
    ctx.roundRect(fireX - fireW * 0.66, fireBaseY - fireH * 1.24, fireW * 1.32, fireH * 1.32, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(231, 200, 136, 0.15)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Wooden mantel shelf
    ctx.fillStyle = "#362115";
    ctx.fillRect(fireX - fireW * 0.74, fireBaseY - fireH * 1.30, fireW * 1.48, 14);

    // Dark firebox opening
    ctx.fillStyle = "#0a0707";
    ctx.beginPath();
    ctx.roundRect(fireX - fireW * 0.48, fireBaseY - fireH * 0.96, fireW * 0.96, fireH * 0.96, [28, 28, 4, 4]);
    ctx.fill();

    // Warm radiant fireplace glow casting across the whole cabin floor
    const roomGlow = ctx.createRadialGradient(
      fireX, fireBaseY - fireH * 0.3, 15,
      fireX, fireBaseY - fireH * 0.2, Math.max(W * 0.52, 460)
    );
    roomGlow.addColorStop(0, `rgba(251, 146, 60, ${(0.28 * fireEnergy).toFixed(3)})`);
    roomGlow.addColorStop(0.35, `rgba(234, 88, 12, ${(0.12 * fireEnergy).toFixed(3)})`);
    roomGlow.addColorStop(1, "rgba(20, 12, 10, 0)");
    ctx.fillStyle = roomGlow;
    ctx.fillRect(0, 0, W, H);

    // Crossed wooden logs
    ctx.strokeStyle = "#2b170e";
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(fireX - fireW * 0.28, fireBaseY - 8);
    ctx.lineTo(fireX + fireW * 0.24, fireBaseY - 22);
    ctx.moveTo(fireX + fireW * 0.28, fireBaseY - 8);
    ctx.lineTo(fireX - fireW * 0.22, fireBaseY - 24);
    ctx.stroke();

    // Animated layered flames (outer orange, mid amber, inner white-gold)
    const tongues = 7;
    for (let i = 0; i < tongues; i++) {
      const frac = (i / (tongues - 1)) - 0.5;
      const fx = fireX + frac * fireW * 0.52;
      const centerWeight = 1 - Math.abs(frac) * 1.3;
      const sway = Math.sin(clock * (5.2 + i * 0.7) + i * 1.9) * (9 + state.snarePulse * 6);
      const fh = fireH * (0.42 + centerWeight * 0.36) * (0.72 + fireEnergy * 0.42 + 0.1 * Math.sin(clock * 8 + i));
      const fw = fireW * (0.13 + centerWeight * 0.08);

      const fg = ctx.createLinearGradient(fx, fireBaseY - 10, fx + sway, fireBaseY - 10 - fh);
      fg.addColorStop(0, "rgba(234, 88, 12, 0.92)");
      fg.addColorStop(0.55, "rgba(251, 191, 36, 0.78)");
      fg.addColorStop(1, "rgba(255, 251, 235, 0)");

      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(fx - fw, fireBaseY - 10);
      ctx.quadraticCurveTo(fx - fw * 0.4, fireBaseY - 10 - fh * 0.65, fx + sway, fireBaseY - 10 - fh);
      ctx.quadraticCurveTo(fx + fw * 0.4, fireBaseY - 10 - fh * 0.65, fx + fw, fireBaseY - 10);
      ctx.closePath();
      ctx.fill();
    }

    // Inner white-gold core
    const coreGrad = ctx.createRadialGradient(fireX, fireBaseY - 22, 4, fireX, fireBaseY - 26, fireW * 0.3);
    coreGrad.addColorStop(0, `rgba(255, 252, 230, ${(0.88 * Math.min(1.2, fireEnergy)).toFixed(3)})`);
    coreGrad.addColorStop(0.5, `rgba(251, 191, 36, ${(0.45 * Math.min(1.2, fireEnergy)).toFixed(3)})`);
    coreGrad.addColorStop(1, "rgba(234, 88, 12, 0)");
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(fireX, fireBaseY - 24, fireW * 0.3, 0, Math.PI * 2);
    ctx.fill();

    // Rising glowing embers
    for (const em of EMBERS) {
      em.life += dt;
      em.y += em.vy * dt * (0.8 + fireEnergy * 0.5);
      em.x += (em.vx + Math.sin(clock * 3.2 + em.hue) * 0.14) * dt;
      if (em.life >= em.maxLife) resetEmber(em, false);
      const p = em.life / em.maxLife;
      const ex = fireX + em.x * fireW * 0.45;
      const ey = fireBaseY - 16 - em.y * fireH * 1.35;
      ctx.fillStyle = `hsla(${em.hue}, 100%, 68%, ${((1 - p) * 0.85 * warmthBloom).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(ex, ey, em.size * (1 - p * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Bottom dark gradient vignette so bottom player HUD always has crisp contrast
    const hudFade = ctx.createLinearGradient(0, H * 0.62, 0, H);
    hudFade.addColorStop(0, "rgba(10, 8, 11, 0)");
    hudFade.addColorStop(0.65, "rgba(10, 8, 11, 0.55)");
    hudFade.addColorStop(1, "rgba(10, 8, 11, 0.92)");
    ctx.fillStyle = hudFade;
    ctx.fillRect(0, H * 0.62, W, H * 0.38);

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
})();
