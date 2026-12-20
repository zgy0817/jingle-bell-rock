/**
 * Lossless Bilingual (ZH / EN) Engine for breakdown.html
 * - Snapshots exact original Chinese DOM nodes on first run so ZH <-> EN switching is 100% lossless
 * - Every English translation aligns 1-to-1 with the Chinese technical breakdown AND actual source code
 *   (score.mjs, pianist.mjs, drummer.mjs, rubato.mjs, setup_assets.mjs, WarmJazz.sfz, mix.yaml, lint_*)
 */
(function () {
  const snapshots = [];

  function register(el, enVal, isHtml = false) {
    if (!el) return;
    snapshots.push({
      el,
      isHtml,
      zh: isHtml ? el.innerHTML : el.textContent,
      en: enVal,
    });
  }

  function registerList(nodes, enList, isHtml = false) {
    const arr = Array.from(nodes || []);
    for (let i = 0; i < Math.min(arr.length, enList.length); i++) {
      if (enList[i] !== null && enList[i] !== undefined) {
        register(arr[i], enList[i], isHtml);
      }
    }
  }

  function registerAttr(el, attr, enVal) {
    if (!el) return;
    snapshots.push({
      el,
      attr,
      zh: el.getAttribute(attr) || "",
      en: enVal,
    });
  }

  function initSnapshots() {
    // ------------------------------------------------------------------------
    // TOP NAV & LEFT STICKY TOC
    // ------------------------------------------------------------------------
    register(document.querySelector(".nav-brand h1"), "Jingle Bell Rock · Breakdown");
    register(document.querySelector(".nav-brand span"), "Zero-DAW Arrangement, SFZ Envelopes & VST3 Mixing");
    register(document.getElementById("backToMvBtn"), "← Back to Ambience");

    register(document.querySelector(".toc-title"), "Contents");
    registerList(document.querySelectorAll(".toc-link"), [
      '<span class="toc-num">01</span>Pipeline &amp; Tone',
      '<span class="toc-num">02</span>Piano Score &amp; Physics',
      '<span class="toc-num">03</span>Drums &amp; Dynamics',
      '<span class="toc-num">04</span>Mix, Ambience &amp; Master',
      '<span class="toc-num">05</span>Agentic Music Lessons',
    ], true);
    registerList(document.querySelectorAll(".toc-sublink"), [
      '<span class="toc-subnum">1.1</span>3-Stage Data Pipeline',
      '<span class="toc-subnum">1.2</span>SFZ ADSR &amp; Vel LPF',
      '<span class="toc-subnum">1.3</span>6 VST3 Plugin Roles',
      '<span class="toc-subnum">1.4</span>4-Layer Automated Lint',
      '<span class="toc-subnum">2.1</span>Functional Jazz Harmony',
      '<span class="toc-subnum">2.2</span>Bridge Voicing &amp; Thinning',
      '<span class="toc-subnum">2.3</span>Fills System (Dual View)',
      '<span class="toc-subnum">2.4</span>Pianist Physics &amp; Arc',
      '<span class="toc-subnum">3.1</span>Piano × Drum Staircase',
      '<span class="toc-subnum">3.2</span>10-Section Drum Loops',
      '<span class="toc-subnum">3.3</span>Piano-Drum Lock Points',
      '<span class="toc-subnum">3.4</span>Drummer 4-Limb Model',
      '<span class="toc-subnum">4.1</span>VST3 vs Custom DSP',
      '<span class="toc-subnum">4.2</span>Stereo Stage Panning',
      '<span class="toc-subnum">4.3</span>Channel EQ, Comp &amp; Verb',
      '<span class="toc-subnum">4.4</span>Real Ambience &amp; Audit',
    ], true);

    // ------------------------------------------------------------------------
    // HERO SECTION
    // ------------------------------------------------------------------------
    register(document.querySelector(".hero h2"), "Zero-DAW Code Arrangement: From Symbolic Score & SFZ Envelopes to VST3 Mixing");
    register(
      document.querySelector(".hero > p"),
      "Built without any desktop DAW, this project implements the entire 151.6-second jazz production in pure code—from symbolic composition, performance modeling, and SFZ envelope shaping to multi-track VST3 mixing and 3D visualization. The guide follows the <strong>chronological audio signal flow</strong>: rendering architecture and source tone shaping first, then piano/drum score design and coupled dynamics, concluding with multi-track mixing, real field ambience, and measured spectral audits.",
      true
    );
    registerList(document.querySelectorAll(".hero .kpi .kpi-val"), [
      "2 SFZ + 6 VST3",
      "81 Bars · 132 BPM",
      "1,575 Notes + 1,061 Hits",
      "-15.18 LUFS",
    ]);
    registerList(document.querySelectorAll(".hero .kpi .kpi-lbl"), [
      "Free Toolchain · Custom ADSR/LPF",
      "D Major · Swing 0.64",
      "8 Isolated Stems + Dual Dynamic Arc",
      "48kHz / 320 kbps · MP3 -1.29 dBTP",
    ]);
    register(document.querySelector(".roadmap-title"), "Logical Reading Spine (Follow the Audio Signal Chain — Click to Jump)");
    registerList(document.querySelectorAll(".rm-step .rm-name"), [
      "Architecture & Tone Source",
      "Piano Score & Physics",
      "Drums & Dual Dynamics",
      "Mixing & Field Ambience",
      "Agentic Music Lessons",
    ]);
    registerList(document.querySelectorAll(".rm-step .rm-sub"), [
      "MIDI/SFZ/VST3 pipeline & ADSR envelopes",
      "Harmony, high-register thinning & humanizer",
      "Synced Piano×Drum arcs & 10-section loops",
      "EQ/Comp/Reverb, PD fireplace & FFT audit",
      "6 universal AI coding music patterns",
    ]);

    register(document.querySelector(".context-vs-title"), "Why Choose a “Symbolic Code + Offline DSP” Architecture?");
    registerList(document.querySelectorAll(".vs-col .vs-badge"), [
      "Traditional DAW",
      "Audio Diffusion Models",
      "This Project: Code + DSP",
    ]);
    registerList(document.querySelectorAll(".vs-col p"), [
      "High manual flexibility, but tied to heavyweight GUI hosts and hand-drawn automation; local phrasing revisions, cross-song rule reuse, and CI-style acoustic regression tests are costly.",
      "Generates mixed waveforms from text prompts, but acts as an opaque black box: you cannot shift a single syncopated note, rebalance one instrument's dynamics, or export 8 lossless dry stems for precision mixing.",
      "The score, performance rules, SFZ envelopes and mix settings live in the project. A fixed seed reproduces the MIDI performance. The kit can still rotate samples at a given velocity.",
    ]);

    // ------------------------------------------------------------------------
    // CHAPTER 01: ARCHITECTURE, SFZ ADSR/LPF, VST3 & 4-LAYER LINT
    // ------------------------------------------------------------------------
    register(document.querySelector("#ch1 .chapter-head h2"), "Architecture & Tone Source: Pipeline, SFZ ADSR & VST3 Roles");
    register(
      document.querySelector("#ch1 .lead"),
      "Before examining individual notes, we establish how sound is synthesized and shaped in code: this project decouples <strong>“Symbolic Events (MIDI) → Dry Synthesis (SFZ) → Audio Matrix (VST3)”</strong> into three standalone stages, shaping instrument tone directly at the SFZ sampler layer via ADSR envelopes and velocity filters instead of forcing heavy corrective EQ in the mix.",
      true
    );
    register(document.getElementById("ch1-1"), '<span class="sec-num">1.1</span>3-Stage Data Pipeline (Decoupled MIDI, SFZ &amp; VST3)', true);
    registerList(document.querySelectorAll("#ch1 .proto-step .ps-k"), [
      "Stage 1 · MIDI (Control Events)",
      "Stage 2 · SFZ (Dry Sample Render)",
      "Stage 3 · VST3 (Offline Mix Matrix)",
    ]);
    registerList(document.querySelectorAll("#ch1 .proto-step h4"), [
      "Node.js Generates Piano & Drum MIDIs",
      "sfizz Renders 8 Mix Stems + a Kit Reference",
      "Python pedalboard Drives Plugins",
    ]);
    registerList(document.querySelectorAll("#ch1 .proto-step p"), [
      "<code>full.mid</code> contains conductor, piano and drum tracks, including tempo, meter and sustain pedal (CC64) data. The piano and seven drum parts also have separate MIDI files.",
      "<code>sfizz</code> renders eight dry WAV stems at 48 kHz from the custom SFZ patches. A separate full-kit bounce is available for reference. The mix uses the eight individual stems.",
      "Python <code>pedalboard</code> loads six VST3 plugins from <code>mix.yaml</code>. Python also handles dynamic EQ, fader automation and true-peak limiting, with built-in DSP fallbacks for missing plugins.",
    ], true);
    register(
      document.querySelector("#ch1 .proto-strip + p"),
      "With dry stems in place, <code>--stage mix</code> rebuilds the EQ, compression, space and automation. Changes to notes or velocities require a fresh render of the affected stems.",
      true
    );

    register(document.getElementById("ch1-2"), '<span class="sec-num">1.2</span>Source Tone Shaping: SFZ ADSR Envelopes &amp; Velocity/Key-Tracked LPF', true);
    register(
      document.querySelector("#ch1-2 + p"),
      "In Bridge B2 the high piano attacks share space with the cymbals. To keep quiet hammer detail and soften the edge of strong notes, the piano and all seven drum patches use <strong>ADSR amplitude envelopes</strong> and <strong>two-pole low-pass filters (<code>lpf_2p</code>)</strong> in their SFZ headers.",
      true
    );

    const spotCards = document.querySelectorAll("#ch1 .spot-card");
    if (spotCards[0]) {
      register(spotCards[0].querySelector(".spot-tag"), "Piano · Salamander Grand Piano WarmJazz.sfz");
      register(spotCards[0].querySelector("h4"), "Warm Woody Grand Voicing via ADSR + Velocity/Key Filter");
      registerList(spotCards[0].querySelectorAll("p"), [
        "<strong>ADSR Amplitude Envelope</strong> pairs <code>ampeg_attack=3.5ms</code> with <code>ampeg_vel2attack=-2.8ms</code>, giving a nominal 0.7 ms attack at maximum velocity. Decay is <code>12s</code> and sustain is <code>14%</code>. CC72 shapes the release alongside <code>ampeg_release=0.45s</code> and <code>release_shape=-3.2</code>.",
        "<strong>Dynamic Low-Pass Filtering</strong> pairs <code>cutoff=4400Hz</code> with <code>fil_veltrack=4200</code> cents. <code>fil_keytrack=-14</code> gently rolls off higher keys relative to middle C. The patch adds <code>215Hz +1.0dB</code> and <code>3600Hz -0.6dB</code>. Hammer noise defaults to <code>0.32</code> in the patch. The piano MIDI starts with <code>CC21=42</code>.",
      ], true);
    }
    if (spotCards[1]) {
      register(spotCards[1].querySelector(".spot-tag"), "Drums · 7 Auto-Derived *_jazz.sfz Patches");
      register(spotCards[1].querySelector("h4"), "Per-Piece Transient Tightening & Cymbal Harshness Control");
      registerList(spotCards[1].querySelectorAll("p"), [
        "The open-source <strong>Salamander Drumkit</strong> naturally separates into 7 kit pieces. Our asset script <code>setup_assets.mjs</code> automatically prepends tailored <code>&lt;global&gt;</code> ADSR and velocity-filter headers to each stock SFZ, generating <code>kick_jazz.sfz</code> through <code>crashes_jazz.sfz</code>.",
        "Kick and toms use <code>ampeg_hold + ampeg_decay</code> to tighten their tails. Velocity shortens the snare’s <code>1.5 ms</code> attack by up to 1 ms. The hi-hat, ride and crashes have base cutoffs of <code>7.6 / 6.6 / 7.8 kHz</code> respectively. Only the ride gets an extra <code>1.5 dB</code> cut at <code>4.2 kHz</code>.",
      ], true);
    }

    // Chapter 1 SFZ Table
    const sfzTable = document.querySelector("#ch1 .param-table");
    if (sfzTable) {
      registerList(sfzTable.querySelectorAll("thead th"), [
        "SFZ Patch", "Attack / Vel", "Hold / D / S / R", "Low-Pass Filter (lpf_2p)", "Acoustic Issue Solved",
      ]);
      const rows = sfzTable.querySelectorAll("tbody tr");
      if (rows[0]) {
        register(rows[0].cells[0], 'WarmJazz.sfz<br /><span style="font-weight:400;color:var(--text-muted)">Piano</span>', true);
        register(rows[0].cells[4], "Warm & smoky on soft hits, open on accents; tames harshness above C6");
      }
      if (rows[1]) register(rows[1].cells[4], "Tightens kick sub-tail while preserving soft felt-beater warmth");
      if (rows[2]) register(rows[2].cells[4], "Silky ghost notes, crisp accents; controls snare-wire fizz");
      if (rows[3]) {
        register(rows[3].cells[2], "Natural choke");
        register(rows[3].cells[4], "Tames metallic sheen while keeping crisp 2 & 4 chick definition");
      }
      if (rows[4]) {
        register(rows[4].cells[2], "Natural ring");
        register(rows[4].cells[4], "Notches 4.2kHz metallic ping so ride yields space to upper piano");
      }
      if (rows[5]) register(rows[5].cells[4], "Woody shell resonance during fills with clean, non-muddy decay");
      if (rows[6]) {
        register(rows[6].cells[2], "Natural sustain");
        register(rows[6].cells[4], "6ms soft attack rounds off initial crash transient for smoother listening");
      }
    }

    register(document.getElementById("ch1-3"), '<span class="sec-num">1.3</span>6 Free VST3 Plugins &amp; Deep Characteristic Controls', true);
    register(
      document.querySelector("#ch1-3 + p"),
      "Dry stems enter the Python <code>pedalboard</code> mixing engine. Beyond basic threshold and gain, we probed each VST3's exposed parameter tables to control <strong>core character parameters</strong> (compressor topology curves, peak/RMS crest balance, reverb ducking), all declared cleanly in <code>mix.yaml</code>:",
      true
    );
    registerList(document.querySelectorAll("#ch1 .vst-pill .vst-role"), [
      "Channel EQ",
      "Analog Character Comp",
      "Transparent Wideband Comp",
      "Space Send 01 · Near Reflections",
      "Space Send 02 · Warm Cabin Room",
      "Space Send 03 · Ducking Plate",
    ]);
    registerList(document.querySelectorAll("#ch1 .vst-pill .vst-why"), [
      "Four fixed bands and high- and low-pass filters shape the piano. The four dynamic bands in <code>dynamics.py</code> follow the compressor.",
      "Fine-tuned <code>mode</code> (Alpha→Sigma): 0.25 on kick for tight transient punch, 0.65 on snare for woody warmth, and 0.72 parallel glue on the drum bus.",
      "The piano compressor uses a <code>1.5:1</code> ratio, <code>28 ms</code> attack, <code>peak_crest_db=7</code> and <code>76%</code> wet mix, leaving space for the hammer attack.",
      "Early reflections use a 13 m room, a 4.2 kHz high cut and a −4.7 dB return to place the instruments and fire in the same space.",
      "The 10.5 m room uses a 1.15 s decay and 27 ms predelay. Piano attacks lower its return by up to 2.2 dB.",
      "Low-level vintage sheen with <code>modulation_depth=16%</code> and <code>ducking=18%</code>—reverb ducks smoothly during dense phrases and blooms gently in rests.",
    ], true);
    const ch1Code = document.querySelector("#ch1 pre.code-clean");
    if (ch1Code && ch1Code.firstElementChild) {
      register(ch1Code.firstElementChild, "# Piano channel excerpt. See src/mix/mixer.py for the full signal path.");
    }

    register(document.getElementById("ch1-4"), '<span class="sec-num">1.4</span>4-Layer Automated Quality Assurance (Music Engineering Lint)', true);
    register(
      document.querySelector("#ch1-4 + p"),
      "A full build checks the generated performance and master WAV. The mixer checks plugin settings as it runs. The finished MP3 is decoded and measured separately, then the results are checked by ear.",
      true
    );
    registerList(document.querySelectorAll("#ch1 .grid-2 .info-card h4"), [
      "1. MIDI Playability & Collision Audit",
      "2. Coupled Piano × Drum Dynamic Staircase",
      "3. VST3 Parameter Range Checks",
      "4. Master Measurements & Spectrum Checks",
    ]);
    registerList(document.querySelectorAll("#ch1 .grid-2 .info-card p"), [
      "The MIDI check flags right-hand spans over 12 semitones or five fingers, hand crossings, fill clashes, inverted rolls and three-hand drum hits. There are <code>152</code> CC64 events and five fill overlap warnings, three in bar 18 and two in bar 81.",
      "<code>mel</code> in <code>lint_midi.mjs</code> includes melody and fills. The chart in §3.1 uses melody alone for <code>melV</code>. Average drum velocities from Solo B through the reprise and Bridge B2 are <code>68.8 → 67.3 → 74.8</code>.",
      "<code>set_param_safe</code> reads the exposed plugin parameters, aligns numeric settings to their ranges and steps, and warns about missing parameters or failed assignments. Master peak is measured separately.",
      "<code>lint_mix.py</code> measures integrated loudness, 4× oversampled true peak, stereo correlation, DC offset, the last 100 ms and five mono frequency bands across the file. Section 4.4 also measures selected bars in stereo.",
    ], true);
    const lintCode = document.getElementById("lintSummaryCode");
    if (lintCode && lintCode.firstElementChild) {
      register(lintCode.firstElementChild, "# Current master and MIDI measurements (lint_midi.mjs + lint_mix.py):");
    }

    // ------------------------------------------------------------------------
    // CHAPTER 02: PIANO ARRANGEMENT & PERFORMANCE PHYSICS
    // ------------------------------------------------------------------------
    register(document.querySelector("#ch2 .chapter-head h2"), "Piano Arrangement & Performance Physics: Harmony, Thinning & Dynamic Arc");
    register(
      document.querySelector("#ch2 .lead"),
      "With the timbre and lint foundation in place, we turn to musical content. Piano carries the lead melody, harmonic skeleton, and solo improvisations. In code, <strong>“Symbolic Score (what notes to play)”</strong> is strictly separated from <strong>“Physical Performance (how a pianist plays them)”</strong>: we arrange harmony and texture across 81 bars first, then pass all notes through an independent humanization engine.",
      true
    );
    register(
      document.querySelector("#ch2 .lead + p"),
      "The 4-bar intro leads into a <strong>32-bar AABC head</strong>. Bars 5–36 divide evenly between <code>Head A1 + Head A2 + Bridge B1 + Head C</code>. A 16-bar solo, 8-bar reprise, 8-bar <strong>Bridge B2</strong> and 13-bar finale bring the total to 81 bars across 10 sections. Click a section to listen.",
      true
    );

    register(document.getElementById("ch2-1"), '<span class="sec-num">2.1</span>Functional Jazz Harmony Connections (6 Key Pivot Points)', true);
    register(
      document.querySelector("#ch2-1 + p"),
      "These six transitions trace the harmony in D major. The ribbons show the main changes. The player also follows early chord changes, right-hand planing and the tritone substitution into the solo.",
      true
    );

    // 6 Harmony Flow Steps
    const hSteps = document.querySelectorAll("#ch2 .harmony-step");
    const hData = [
      {
        label: "<strong>① Intro → Head A1</strong><span>0:00 – 0:07</span>",
        ribbon: '<span class="ch-node">Dmaj9 → Bm9 → Em9 → A13</span><span class="ch-arr">→</span><span class="ch-node">F#m7 → B7b9</span><span class="ch-arr">→</span><span class="ch-node pivot">Em9 — Rest — A13b9 → A7</span><span class="ch-arr">⇒</span><span class="ch-node">D6</span>',
        note: "Bar 4 is written as <code>Em9 → A13</code>. The piano anticipates A13b9 on the offbeat after beat two, then plays A4 → B4 → C#5 over the turnaround, with A7 under the last note.",
      },
      {
        label: "<strong>② Passing Chord in the A Themes</strong><span>0:11 / 0:25 / 1:38</span>",
        ribbon: '<span class="ch-node">D6 → Bm7</span><span class="ch-arr">→</span><span class="ch-node pivot">D#dim7 (#Idim7)</span><span class="ch-arr">→</span><span class="ch-node">Em9 → A13</span>',
        note: "D#dim7 falls on beat four of bars 7, 15 and 55. The bass goes <code>D2 → B2 → D#2</code>, then climbs a semitone to E2 under Em9.",
      },
      {
        label: "<strong>③ Head A2 &amp; Reprise → Bridge B</strong><span>0:35 / 1:47</span>",
        ribbon: '<span class="ch-node">D6</span><span class="ch-arr">→</span><span class="ch-node pivot">D7 (V7/IV) + Bass D-E-F-F#</span><span class="ch-arr">⇒</span><span class="ch-node">Gmaj9 (Bridge B)</span>',
        note: "In bars 20 and 60 the octave bass takes a whole step from D to E, then rises by semitones through F and F# to G. F# and C anticipate <code>D7 (V7/IV)</code> on the offbeat after beat two.",
      },
      {
        label: "<strong>④ Backdoor Changes in Bridge B &amp; Head C</strong><span>0:36 / 1:00 / 1:49</span>",
        ribbon: '<span class="ch-node">Gmaj9</span><span class="ch-arr">→</span><span class="ch-node pivot">Gm6 → C13</span><span class="ch-arr">→</span><span class="ch-node">Dmaj9 → Bm7</span><span class="ch-arr">→</span><span class="ch-node pivot">Fdim7 → E9</span><span class="ch-arr">→</span><span class="ch-node pivot">A13 / A7 Stop-Time</span><span class="ch-arr">⇒</span><span class="ch-node">D6</span>',
        note: "In bars 22, 46 and 62, <code>Gm6 → C13</code> resolves to Dmaj9. After D6, B1 and Solo B use Bm7 while B2 uses A7sus4. All three continue through Fdim7 → E9 into stop-time. Bars 28, 52 and 68 add A13 → A7#5 over the A7 turnaround. In bar 34, listen for Gm6 → C13 leading to E9 instead.",
      },
      {
        label: "<strong>⑤ Head C → Piano Solo</strong><span>1:04</span>",
        ribbon: '<span class="ch-node">D6/9</span><span class="ch-arr">→</span><span class="ch-node">A13</span><span class="ch-arr">→</span><span class="ch-node pivot">Eb9#11 (Tritone Sub)</span><span class="ch-arr">⇒</span><span class="ch-node">Solo A</span>',
        note: "Bar 36 is written as D6/9 → A7sus4. The <code>solo_leadin</code> pattern plays A13 → Eb9#11 in the second half. The bass slips down a semitone from Eb2 to D2 as Solo A begins.",
      },
      {
        label: "<strong>⑥ Finale Triple Tag &amp; Chromatic Coda</strong><span>2:15 – 2:31</span>",
        ribbon: '<span class="ch-node">Tag1 Em9→A13</span><span class="ch-arr">→</span><span class="ch-node pivot">Tag2 F#m7→B7b9</span><span class="ch-arr">→</span><span class="ch-node pivot">Tag3 Em9→A13 · F9 → E9 → Eb9#11</span><span class="ch-arr">⇒</span><span class="ch-node pivot">Dmaj9#11</span>',
        note: "Bars 75–77 alternate double stops with three-note chords. The second tag lifts the tune a whole step, and the third returns to the original harmony with a new ending. D6/9 → B7b9 → Em9 leads to the chromatic descent into <code>Dmaj9#11</code>.",
      },
    ];
    hSteps.forEach((step, idx) => {
      const d = hData[idx];
      if (!d) return;
      register(step.querySelector(".hs-label"), d.label, true);
      register(step.querySelector(".chord-ribbon"), d.ribbon, true);
      register(step.querySelector(".hs-note"), d.note, true);
    });

    // Section 2.2
    register(document.getElementById("ch2-2"), '<span class="sec-num">2.2</span>0.64 Swing Syncopation &amp; Bridge B2 High-Octave Thinning', true);
    const snowCard = document.getElementById("cue-head_a2_snow");
    if (snowCard) {
      register(snowCard.querySelector("h4"), "Asymmetric 0.64 Swing Syncopation Grid");
      register(
        snowCard.querySelector("p"),
        "Regular offbeats shift from 0.5 to <code>0.64</code>. Triplets and runs marked <code>straight</code> keep their written positions. In bar 17 the attacks of F#4 → G4 and B4 → A4 are each one beat apart, with short breaths while the left hand and drums keep swinging.",
        true
      );
      register(snowCard.querySelector(".play-chip"), "▶ 0:29 Listen to the Swing Phrasing");
    }
    const b1StopCard = document.getElementById("cue-b1_stop");
    if (b1StopCard) {
      register(b1StopCard.querySelector("h4"), "Restrained Mid-Register Bridge B1 vs Thinned High-Octave Bridge B2");
      register(
        b1StopCard.querySelector("p"),
        "<strong>Bridge B1</strong> In bar 27 the right hand answers the downbeat with A4 and B4 in the middle register. The line rises in the second half of bar 28.<br /><strong>Bridge B2</strong> The first four hits of bar 63 use four-part chords. Bar 64 rises from A4 to E6 in eight notes, then settles on D6. In bar 66 four notes weave through the drum fill. Bar 68 moves from double stops to a single descending line.",
        true
      );
      registerList(b1StopCard.querySelectorAll(".play-chip"), [
        "▶ 0:47 Bridge B1 Mid Stop-Time",
        "▶ 2:00 Bridge B2 Thinned Return",
      ]);
    }

    // Section 2.3 Dual-View Fills
    register(document.getElementById("ch2-3"), '<span class="sec-num">2.3</span>Fills System: View by 6 Techniques vs Song Timeline', true);
    registerList(document.querySelectorAll("#ch2 .tab-btn"), [
      "By 6 Jazz Techniques",
      "By Song Timeline",
    ]);
    register(document.querySelector("#ch2 .fills-header + p"), "To prevent repetitive ornamentation across 81 bars, 6 distinct jazz piano fill techniques alternate across high, mid, and low registers:");

    const techCards = document.querySelectorAll('[data-fill-panel="tech"] .info-card');
    const techData = [
      {
        h4: "1. Rhythmic Breaks & Upper-Register Accents",
        p: "A three-note pickup launches the theme. Solo A alternates high and low double stops, and the finale locks piano triplets to the kit. Brief gaps give each attack room.",
        chips: ["▶ 0:05 Intro Turnaround", "▶ 1:04 Solo Entry", "▶ 1:15 High/Low Trade", "▶ 2:10 Finale Sync"],
      },
      {
        h4: "2. Low-Mid Runs & Blues Double Stops",
        p: "Bar 10 climbs A3 → C4 → D4 → Eb4. Bar 16 descends B3 → A3 → G3 → F#3. Grace notes and double stops take over in the reprise.",
        chips: ["▶ 0:16 Low-Mid Lift", "▶ 0:28 Low-Mid Descent", "▶ 1:37 Blues Grace Note", "▶ 1:44 Gospel Double-Stops"],
      },
      {
        h4: "3. Chromatic Planing & Locked-Hands Block Chords",
        p: "The right hand slides Gmaj7 → F#maj7 → Fmaj7 in bar 18. In bar 63 the project’s “locked hands” are four-note right-hand blocks with D5 → C#5 → B4 → A4 on top. The left hand plays a separate bass line.",
        chips: ["▶ 0:32 Chromatic Planing", "▶ 1:53 Locked-Hands Chords", "▶ 2:23 Coda Chromatic Descent"],
      },
      {
        h4: "4. Trills and upper-register answers",
        p: "A5 and B5 alternate in Bridge B1. Solo B uses a G#5–D6 tritone tremolo. In Bridge B2, B5 → D6 → F#6 → E6 threads through the tom fill.",
        chips: ["▶ 0:42 Light Trill", "▶ 1:30 Blues Tremolo", "▶ 1:58 Four-Note Answer"],
      },
      {
        h4: "5. Bebop Lines & Eight-Note Ascent",
        p: "The solo uses bebop lines. In bar four of Bridge B2, eight notes of varying lengths lead to the high register.",
        chips: ["▶ 1:13 Bebop Line", "▶ 1:55 Eight-Note Ascent", "▶ 2:00 Single-Line Return"],
      },
      {
        h4: "6. High-Register Chimes & Final Arpeggio",
        p: "F#5 and A5 rise to D6 in the intro. Bridge B1 outlines E9, and Solo B turns a descent into a four-note pickup. The coda reaches D7 before a 12-note arpeggio unfolds from D2.",
        chips: ["▶ 0:00 Intro Chimes", "▶ 0:46 Bridge Sparkle", "▶ 1:33 Solo Landing", "▶ 2:24 Final Arpeggio"],
      },
    ];
    techCards.forEach((card, idx) => {
      const d = techData[idx];
      if (!d) return;
      register(card.querySelector("h4"), d.h4);
      register(card.querySelector("p"), d.p);
      registerList(card.querySelectorAll(".play-chip"), d.chips);
    });
    const seekLabelEn = {
      "16.4": "0:16 Head A1 Low-Mid Lift",
      "28.0": "0:28 Head A2 Low-Mid Descent",
      "72.5": "1:13 Solo A Bebop Line",
      "104.0": "1:44 Gospel-Blues Double-Stop Lift",
    };
    Object.entries(seekLabelEn).forEach(([secVal, enLbl]) => {
      const btn = document.querySelector(`[data-seek="${secVal}"]`);
      if (btn) registerAttr(btn, "data-label", enLbl);
    });

    const tlItems = document.querySelectorAll('[data-fill-panel="time"] .tl-item');
    const tlData = [
      { title: "Intro: High Broken-Chord Chimes + Dominant Turnaround", desc: "In bar 4, A13b9 moves to A7 as a three-note pickup leads into Head A1." },
      { title: "Head A1: High Blues Echo → Low-Mid Ascent", desc: "After G4, Bb5 slips into B5, G5 and E5. A3 → C4 → D4 → Eb4 rises in bar 10. A4 → B4 → C#5 leads into Head A2 in bar 12." },
      { title: "Head A2: Chromatic Planing + D7 Drive into Bridge B1", desc: "Gmaj7 → F#maj7 → Fmaj7 slides over A13. Two bars later, the D7 octave bass figure climbs into B1." },
      { title: "Bridge B1: Light High Trill + Mid-Register Stop-Time", desc: "In bar 27 A4 and B4 answer the stop. E5 → G5 → A5 → C#6 leads back to Head C in the second half of bar 28." },
      { title: "Solo A & B · Returning to the theme", desc: "The snare roll resolves into a ringing crash. Around 1:33 the ride takes over. The piano descends, then G4 → A4 → B4 → C#5 leads back to the theme." },
      { title: "Reprise A · Ride under the single-note theme", desc: "The dark ride turns brighter in bar two as D4 joins F#4. Double stops grow more frequent in bar three." },
      { title: "Bridge B2 · Locked hands and an eight-note rise", desc: "Four-part chords in bar 63 lead into an eight-note ascent in bar 64. Four piano notes overlap the drum fill in bar 66, and a single line descends in bar 68." },
      { title: "C' · Coda: B7b9 Synced Triplets → Ritardando Finale", desc: "The second of three tags lifts a whole step. Dominants descend by semitone as the final ritardando opens into a high arpeggio." },
    ];
    tlItems.forEach((item, idx) => {
      const d = tlData[idx];
      if (!d) return;
      register(item.querySelector(".tl-title"), d.title);
      register(item.querySelector(".tl-desc"), d.desc);
    });

    // Section 2.4 Pianist Physics
    register(document.getElementById("ch2-4"), '<span class="sec-num">2.4</span>Pianist Physical Modeling Engine &amp; Coupled Dynamic Arc', true);
    register(
      document.querySelector("#ch2-4 + p"),
      "After symbolic generation, every note runs through an independent performance physics engine (<code>pianist.mjs</code>, preset <code>warm_swing</code>) applying 6 deterministic algorithms (fixed seed <code>20261225</code>) to eliminate mechanical feel and couple piano dynamics to section energy:",
      true
    );
    registerList(document.querySelectorAll("#ch2-4 ~ ul.clean-list li"), [
      "<strong>① Section Energy & Upper-Register Soft Cap</strong>Local changes adjust each bar’s <code>E</code>. The last three bars subtract 0.10, 0.20 and 0.30 respectively, with a floor of 0.84. Melody and fill factors are <code>0.78 + (E-0.84)×0.74</code> and <code>0.76 + (E-0.84)×0.72</code>. Comping starts at <code>54 + (E-0.80)×52</code> and bass at <code>58 + (E-0.80)×48</code>, with variations for walking bass. All-voice means span 64.2–83.0. From B5 up, <code>Δ = min(16, pitch-82)</code>. Keep 40% of velocity above <code>95 - 0.40Δ</code> and cap at <code>round(106 - 0.45Δ)</code>.",
      "<strong>② Shared Rubato & Quadratic Ritardando</strong>Piano, drums and <code>CC64</code> share the <code>rubato.mjs</code> curve. Every two beats <code>acc = 0.72·acc + noise</code> feeds a cosine interpolation with a <code>14 ms</code> drift scale and a four-bar wave. Bars 27–28, 51–52 and 67–68 hold back the downbeat by an extra 12 ms. The last three bars add a quadratic delay reaching <code>340 ms</code>. MIDI tempo stays at <code>132 BPM</code>.",
      "<strong>③ Layered Timing & Phrase Arc</strong>Bass, comping, fills and melody start at <code>+1 / +4 / +6 / +9 ms</code>. Ordinary melody and fill notes shift by −2 ms on the beat or +4 ms on swung offbeats. Three uniform draws give up to <code>±7 ms</code> of jitter. Rests of at least 0.55 beats or attacks at least 1.9 beats apart start a new phrase. <code>sin(relPos·π)</code> shapes its arc. Offbeats gain <code>3.25 / 5.5</code> velocity units according to duration.",
      "<strong>④ Legato, Key Reset & Hand Travel</strong>Within a phrase, intervals up to four semitones target <code>22 ms</code> overlap for attack spacings in <code>(0.15, 0.8]</code> beats when the first note covers at least 70% of the gap. Repeats under 0.9 beats target <code>38 ms</code> of separation, with a global 28 ms check. Leaps of seven or more semitones in under 1.2 beats add <code>7–15 ms</code>. Fills leave 45 ms before the lead, or 95 ms for leaps of eight or more semitones.",
      "<strong>⑤ Bottom-Up Chord Rolls & Low-Jitter Runs</strong>Harmony within <code>0.03 beats</code> of a melody or fill attack joins its right-hand chord. The roll steps are <code>4.2 / 7 / 10.5 ms</code> depending on duration. Runs of four or more notes spaced <code>0.08–0.22 beats</code> apart tighten to <code>±1.6 ms</code> of jitter and alternate finger weight by <code>±1.5</code>.",
      "<strong>⑥ Sustain Pedal (CC64) & Left-Hand Register</strong>In bars with three or more fill notes, the first sets the pedal release point. Warm sections lift <code>0.08 beats</code> early. Crisp sections pedal long notes only, with separate rules for stops and the ending. Comping tops out at <code>min(64, RH_min - 2)</code> and drops out when that limit falls below 54.",
    ], true);

    // ------------------------------------------------------------------------
    // CHAPTER 03: DRUMS & DUAL-TRACK DYNAMICS
    // ------------------------------------------------------------------------
    register(document.querySelector("#ch3 .chapter-head h2"), "Drum Synergy & Dual-Track Dynamics: Velocity Matching, Loops & Limb Physics");
    register(
      document.querySelector("#ch3 .lead"),
      "Once the piano's harmonic architecture and energy curve are set, the drum kit's job is to <strong>breathe in lockstep with the piano rather than tick like a metronome</strong>: sharing the macro dynamic staircase, tailoring 10 distinct section textures (actively thinning Bridge B2 to yield space to upper-register piano), and modeling authentic four-limb jazz pocket.",
      true
    );
    register(document.getElementById("ch3-1"), '<span class="sec-num">3.1</span>10-Section Piano × Drum Dual Velocity Staircase (Measured)', true);
    register(
      document.querySelector("#ch3-1 + p"),
      "Click a column to listen. Sections use humanized attack positions before 480 PPQ rounding. The melody excludes fills. Melody velocities rise from 80.8 in the intro to 101.3 in Bridge B1, ease to 95.1 in Solo B and reach 101.6 in Bridge B2. Drum velocities move from 68.8 to 67.3 to 74.8 across Solo B, Reprise A and Bridge B2. The foot keeps time on beats two and four.",
      true
    );
    registerList(document.querySelectorAll("#ch3 .arc-legend span"), [
      '<i class="arc-swatch p"></i>Piano Lead Mean Velocity (melV)',
      '<i class="arc-swatch d"></i>Drum Kit Mean Velocity (drumV)',
    ], true);

    register(document.getElementById("ch3-2"), '<span class="sec-num">3.2</span>10-Section Drum Loop Evolution &amp; Bridge B2 Thinning', true);
    register(
      document.querySelector("#ch3-2 + p"),
      "The kit uses 4/4 beat coordinates across ten grooves. <code>0.0</code> is beat one and <code>1.0</code> is beat two. Swing moves regular offbeats from <code>1.5/3.5</code> to <code>1.64/3.64</code>. The final triplet stroke stays at <code>3.67</code>.",
      true
    );
    registerList(document.querySelectorAll("#ch3 .beat-legend > span"), [
      "4/4 Swing Beat Grid:",
      "0.0 (Beat 1 · Anchor)",
      "1.0 (Beat 2 · Hi-Hat Chick)",
      "1.64 (Ride Skip · Extra +11 ms)",
      "2.0 (Beat 3 · Anchor)",
      "3.0 (Beat 4 · Hi-Hat Chick)",
      "3.64 (Swung Offbeat After Beat 4)",
    ]);

    const dlRows = document.querySelectorAll("#ch3 .dl-row");
    const dlData = [
      {
        head: ["① Intro · Jingle Intro", "0:00 – 0:07 · 4 Bars", "42 hits · Avg 53.6"],
        tags: ["chime + closed_hh + Bar 4 dominant lock", "Vel 28–74"],
        desc: "Bar 1 combines chimes, soft closed hi-hat and sparse kick. In bar 2 the hat opens at <code>1.64</code>, followed by cross-stick at <code>2.64 / 3.0</code>. Bright ride and snare ghosts in bar 3 lead into the dominant turnaround in bar 4.",
      },
      {
        head: ["② Head A1 · Theme A1", "0:07 – 0:21 · 8 Bars", "93 hits · Avg 58.2"],
        tags: ["hihat_swing closed HH + cross-stick", "Vel 26–78"],
        desc: "Closed hi-hat accents two and four. Cross-stick catches the <code>1.64</code> offbeat. In bar 4 the hat closes for about 0.70 s before the snare and high tom return late on beat four. Bar 7 leaves the downbeat open, and bar 8 ends with a snare triplet into Head A2.",
      },
      {
        head: ["③ Head A2 · Theme A2", "0:21 – 0:36 · 8 Bars", "112 hits · Avg 63.2"],
        tags: ["ride_bright 8-bar breathing cycle", "Vel 25–89"],
        desc: "The bright ride starts lightly. Bars 5–6 mix dark and bright strokes. In bar 6 the ride bell and cross-stick match the first two sliding chords at <code>2.64 / 3.0</code>. Open hat, snare and kick take the last at <code>3.64</code>. Snare and high tom lead into B1 in bar 8.",
      },
      {
        head: ["④ Bridge B1 · Contrasting Bridge B1", "0:36 – 0:50 · 8 Bars", "107 hits · Avg 69.6"],
        tags: ["bridge_groove + 2-bar Stop-Time", "Vel 37–93"],
        desc: "Crash and kick open bar 1, with ride bell on beats two and four. Bar 5 opens on splash and switches to regular ride. In <code>stop_after_swell</code> a quiet foot chick on beat three follows the bar 7 downbeat. Snare and toms close bar 8 into Head C.",
      },
      {
        head: ["⑤ Head C · Theme Resolution C", "0:50 – 1:05 · 8 Bars", "109 hits · Avg 63.7"],
        tags: ["ride_bright + snares-off variant", "Vel 30–90"],
        desc: "Snares-off strokes (<code>snare_off</code>) and toms color the ride groove. In bar 8, <code>solo_break_entry</code> opens with kick and splash. The foot closes the hat on beat two. Cross-stick and kick at <code>2.64</code> lead into snare hits at <code>3.33 / 3.67</code>.",
      },
      {
        head: ["⑥ Solo A · Piano Improv A", "1:05 – 1:20 · 8 Bars", "113 hits · Avg 67.9"],
        tags: ["solo_groove open pockets + 2 trades", "Vel 31–93"],
        desc: "In bar 4 the right hand leaves beats three and four to snare → high tom → snares-off → floor tom while the bass continues. Only the kick marks the downbeat of bar 5. In bar 6 the ride bell plays quarters, cross-stick answers the first three offbeats and open hat, snare and kick take the last.",
      },
      {
        head: ["⑦ Solo B · Piano Improv B", "1:20 – 1:34 · 8 Bars", "109 hits · Avg 68.8"],
        tags: ["solo_groove energetic trade + snare roll", "Vel 35–90"],
        desc: "The snare swells with the tremolo in bar six. The kick and crash mark the stop in bar seven. A darker ride and snare bring back the swing pulse in the final bar.",
      },
      {
        head: ["⑧ Reprise A · Theme Reprise A'", "1:34 – 1:49 · 8 Bars", "114 hits · Avg 67.3"],
        tags: ["Dark to bright ride", "Vel 34–95"],
        desc: "Dark ride and cross-stick carry the single-note theme in bar 53. A brighter ride, syncopated kick and snare join the first piano double stop in bar 54. The double stops thicken in bar 55. The rising bass leads into B2.",
      },
      {
        head: ["⑨ Bridge B2 · Climax Bridge B2", "1:49 – 2:03 · 8 Bars", "107 hits · Avg 74.8 ★"],
        tags: ["Bridge groove with lighter cymbals", "Vel 37–98"],
        desc: "<strong>Piano &amp; Drums</strong>　Crash, snare and kick open bar 3. Ride strokes on beats two and four frame the bell on three, followed by a second crash. In bar 6 a four-note piano figure overlaps the snare and toms. The high melody returns after the stop.",
      },
      {
        head: ["⑩ C' · Coda (Finale &amp; Outro)", "2:03 – 2:31 · 13 Bars", "155 hits · Avg 67.8"],
        tags: ["finale lock → tag_groove → gentle fade", "Vel 31–96"],
        desc: "In bar 4 (<code>2:10</code>) the bell and cross-stick alternate over the first five B7b9 attacks. Snare, open hat and kick take the sixth. Kick and snare reinforce the tags at <code>0.64 / 2.0</code> in bars 7–9. Light kick remains in the final three bars, with one chime in bar 79 and two in bar 81.",
      },
    ];
    dlRows.forEach((row, idx) => {
      const d = dlData[idx];
      if (!d) return;
      const headChildren = row.querySelectorAll(".dl-head > *");
      if (headChildren[0]) register(headChildren[0], d.head[0], true);
      if (headChildren[1]) register(headChildren[1], d.head[1]);
      if (headChildren[2]) register(headChildren[2], d.head[2]);
      registerList(row.querySelectorAll(".dl-tag"), d.tags);
      register(row.querySelector(".dl-desc"), d.desc, true);
    });

    // Section 3.3 Lock Cards
    register(document.getElementById("ch3-3"), '<span class="sec-num">3.3</span>Key Piano-Drum Rhythmic Lock Points', true);
    const lockSpecs = [
      {
        id: "cue-head_a1_stop",
        h4: "Head A1 Stop-Restart &amp; 0:20 Snare Dialogue",
        p: "Listen from <code>0:13</code>. The hat closes around 13.56 s, leaving about 0.70 s for the piano before the kit reenters late on beat four. At <code>0:20</code> ghost notes and a snare triplet lead into Head A2.",
        chips: ["▶ 0:13 Stop-Restart", "▶ 0:20 Snare Dialogue"],
      },
      {
        id: "cue-solo_trade",
        h4: "Solo A Drum Trade &amp; 1:15 Call-and-Response",
        p: "At <code>1:11</code> the piano plays the first two beats. Snare and toms answer on the last two as the bass continues. At <code>1:15</code> ride bell and cross-stick follow the high and low piano double stops.",
        chips: ["▶ 1:11 Drum Answer", "▶ 1:15 Call & Response"],
      },
      {
        id: "cue-solo_trem",
        h4: "Tremolo Snare Roll + Bridge B2 Unison Hits &amp; Fill",
        p: "At <code>1:30</code> the snare roll follows the tremolo into a crash. At <code>1:53</code> ensemble hits support the block chords. At <code>1:58</code> the four-note piano figure overlaps the snare and toms.",
        chips: ["▶ 1:30 Tremolo Roll", "▶ 1:53 Unison Hits", "▶ 1:58 Tom Fill"],
      },
      {
        id: "cue-outro_tap",
        h4: "2:10 Finale Triplet Lock &amp; Outro Unwinding",
        p: "At <code>2:10</code> B7 moves to B7b9 and the piano and kit share two triplets over beats three and four. Light kick continues through the final three bars. A single chime is answered by two more in the last bar.",
        chips: ["▶ 2:10 Triplet Lock", "▶ 2:24 Outro Fade"],
      },
    ];
    lockSpecs.forEach((s) => {
      const card = document.getElementById(s.id);
      if (!card) return;
      register(card.querySelector("h4"), s.h4, true);
      register(card.querySelector("p"), s.p, true);
      registerList(card.querySelectorAll(".play-chip"), s.chips);
    });

    // Section 3.4 Drummer Physics
    register(document.getElementById("ch3-4"), '<span class="sec-num">3.4</span>Drummer 4-Limb Physical Model (drummer.mjs)', true);
    register(
      document.querySelector("#ch3-4 + p"),
      "All 1,061 drum hits pass through an independent drummer humanization engine (preset <code>warm_swing</code>) layering limb-specific timing offsets and physical constraints over the <strong>0.64 Swing grid</strong>:",
      true
    );
    registerList(document.querySelectorAll("#ch3-4 ~ ul.clean-list li"), [
      "<strong>① Independent Limb Offsets</strong>The pedal hat leads by <code>2 ms</code>. Kick, ride and hand-played hat start at <code>+2 ms</code>. Ride and hat skips add <code>11 ms</code> and lose <code>6</code> velocity units. The snare sits at <code>+13 ms</code> or <code>+16 ms</code> for ghosts at velocity 44 or below. Toms use <code>0.85×</code> the normal snare delay.",
      "<strong>② Alternating Accents in Fast Fills</strong>Snare and tom groups track their previous strokes separately. A same-group interval of <code>≤ 0.58 beats</code> toggles the accent. Weak strokes lose 6 velocity units and land 3.5 ms later. Strong strokes gain 4 and land 1.5 ms earlier.",
      "<strong>③ Unison Flam Spread</strong>A stroke less than <code>0.02 beats</code> after its predecessor on the original grid receives an extra <code>±6 ms</code> offset. Crashes have a base offset of <code>+6.2 ms</code>. Every hit also gets up to <code>±6.5 ms</code> timing and <code>±5.5</code> velocity variation.",
      "<strong>④ Shared Rubato & Two-Hand Check</strong>Piano and drums share <code>rubato.mjs</code> and the closing quadratic ritardando. Excluding kick and pedal hat, MIDI Lint found no three-hand groups in its <code>0.02-beat</code> window.",
    ], true);

    // ------------------------------------------------------------------------
    // CHAPTER 04: MIXING, REAL AMBIENCE & MEASURED ACOUSTIC AUDIT
    // ------------------------------------------------------------------------
    register(document.querySelector("#ch4 .chapter-head h2"), "Mix Matrix, Field Ambience Integration & Measured Spectral Audit");
    register(
      document.querySelector("#ch4 .lead"),
      "The piano carries both melody and bass. Seven drum stems share the room. <strong>Quiet notes keep their hammer detail, loud high notes stay rounded and the ride carries the pulse through the return to the theme.</strong>",
      true
    );

    register(document.getElementById("ch4-1"), '<span class="sec-num">4.1</span>Division of Labor: Native VST3 Plugins vs Custom Python DSP', true);
    registerList(document.querySelectorAll("#ch4 .grid-2 .info-card h4"), [
      "6 Native VST3 Plugins (Core Tone & Space)",
      "Custom Python DSP (Routing, Warmth & Master)",
    ]);
    registerList(document.querySelectorAll("#ch4 .grid-2 .info-card p"), [
      "TDR Nova sets the base EQ. Molotok shapes the drum channels and bus, and Kotelnikov controls the piano and master. Dragonfly Early Reflections, Dragonfly Room and TAL-Reverb-4 share the space.",
      "<code>src/mix/dynamics.py</code> handles four parallel piano bands after compression, drum peaks, room ducking and two fader curves. <code>mixer.py</code> sums the band, returns, wind and fire before the <strong>4× oversampled true-peak limiter</strong>. The settings live in <code>mix.yaml</code>.",
    ], true);

    register(document.getElementById("ch4-2"), '<span class="sec-num">4.2</span>Stereo Soundstage Panning (Aligned with the 3D Cabin)', true);
    register(
      document.querySelector("#ch4-2 + p"),
      "Stereo positioning follows an intimate live jazz duo layout, aligning left/right field ambience directly with the cabin's stone fireplace and lakeside window:",
      true
    );
    const stageNodes = document.querySelectorAll("#ch4 .stage-node");
    const stageData = [
      ["Hi-Tom", "Left -0.18"],
      ["Kick Drum", "Center 0.00"],
      ["Crashes & Chimes", "Right +0.10"],
      ["Hi-Hat", "Left -0.28"],
      ["Snare Drum", "Center-L -0.08"],
      ["Floor Tom", "Right +0.22"],
      ["Field Fireplace", "Left -0.24"],
      ["OU Snow Wind", "Right +0.24"],
      ["Ride Cymbal", "Right +0.26"],
      ["Grand Piano", "Center-L -0.07 · Lead"],
    ];
    stageNodes.forEach((node, idx) => {
      const d = stageData[idx];
      if (!d) return;
      register(node.querySelector(".sn-name"), d[0]);
      register(node.querySelector(".sn-pan"), d[1]);
    });
    registerList(document.querySelectorAll("#ch4 .stage-axis span"), [
      "◀ Left (L)", "Stage Center (C)", "Right (R) ▶",
    ]);

    register(document.getElementById("ch4-3"), '<span class="sec-num">4.3</span>Channel EQ, Compression &amp; 3-Bus Parallel Reverb Rationale', true);
    const mixCards = document.querySelectorAll("#ch4 .mix-why-list .mix-why");
    if (mixCards[0]) {
      register(mixCards[0].querySelector("h4"), 'Piano body and hammer detail <span class="mix-tag">WarmJazz + Nova + Kotelnikov + Dynamic EQ</span>', true);
      register(
        mixCards[0].querySelector("p"),
        "<strong>Body and stereo image</strong>　WarmJazz retains the 215 Hz lift of 1 dB and velocity-sensitive low-pass filter. For B4 through C♯5, the renderer delays the left channel of the shared C5 samples by 0.78 ms and trims the pair by 1.5 dB to reduce mono cancellation.<br /><strong>Base tone</strong>　After gentle saturation, Nova applies −1.5, +2.4 and +0.6 dB at 350 Hz, 1.85 kHz and 3.4 kHz with a +3.5 dB shelf at 5.2 kHz. Kotelnikov uses a 1.5:1 ratio, 28 ms attack and 76% wet mix.<br /><strong>Note dynamics</strong>　Linked stereo detectors update every 3 ms with interpolated gains. The 260–720 Hz band pulls back by up to 2.4 dB as chords build. The 880–1430 Hz band softens strong upper fundamentals by up to 1.9 dB.<br /><strong>Melody and accents</strong>　The 1.35–4.65 kHz lift falls from +4.4 to +0.85 dB as playing gets louder. Light onsets receive up to 1.15 dB extra. The 2.7–5.4 kHz band tames peaks by up to 2.7 dB with 3 ms attack and 92 ms release. Gain ranges refer to individual parallel paths.",
        true
      );
    }
    if (mixCards[1]) {
      register(mixCards[1].querySelector("h4"), 'Drum peaks and the return to the theme <span class="mix-tag">Nova + Molotok + Peak Control</span>', true);
      register(
        mixCards[1].querySelector("p"),
        "The kick dips at 330 Hz and lifts at 78 Hz. The snare keeps body at 205 Hz and stick definition at 3.4 kHz. Open hi-hat velocity scales by 0.89. The hi-hat and ride shelves add 1.9 dB at 10.5 kHz and 2.1 dB at 10 kHz respectively.<br /><strong>Accents</strong>　After parallel Molotok compression (mode 0.72, 55% dry), the drum bus handles peaks around −10 dBFS with 2 ms lookahead, 38 ms release and up to 4 dB reduction. This protects piano sustain during unison hits.<br /><strong>Transition</strong>　The drum bus rises by up to 4.1 dB between 1:32.10 and 1:38.15 as the darker ride gives way to a brighter ride. The music fader reaches +1.55 dB at the returning theme and −1.05 dB before the bridge.<br /><strong>Listen through bars 53–66</strong>　Integrated loudness in the decoded MP3 for bars 53–54, 55–58, 59–60 and 61–66 measures <code>−16.52 → −15.53 → −13.89 → −13.32 LUFS</code>.",
        true
      );
    }
    if (mixCards[2]) {
      register(mixCards[2].querySelector("h4"), 'Room reverb follows the piano <span class="mix-tag">Dragonfly ER/Room + TAL-Reverb-4</span>', true);
      register(
        mixCards[2].querySelector("p"),
        "The early reflections return at −4.7 dB. The room uses 27 ms predelay, 1.15 s decay, a 155 Hz low cut and damping at 3.6 and 2.4 kHz.<br />The 880 Hz–4.3 kHz piano signal ducks the room by up to 2.2 dB with 5 ms attack and 90 ms release. The plate keeps its <code>18%</code> ducking. Wind and fire retain their own fades.",
        true
      );
    }
    registerList(document.querySelectorAll("#ch4 .mix-why-list .play-chip"), ["▶ 0:07 Quiet hammer detail", "▶ 1:55 High octave accents", "▶ 1:29 Solo ending to Bridge B2"]);
    register(document.getElementById("ch4-4"), '<span class="sec-num">4.4</span>Field Ambience &amp; Master Measurements', true);
    const ambCard = document.getElementById("cue-intro_bloom");
    if (ambCard) {
      register(ambCard.querySelector("h4"), 'Window Wind &amp; Fireplace in Three Layers <span class="mix-tag">PD Field Audio + OU Wind + Sidechain Duck</span>', true);
      register(
        ambCard.querySelector("p"),
        "The fireplace sits to the left at <code>−0.24</code>. The recording uses 1.4-second crossfades and a softer crackle. Wind reaches the right window at <code>+0.24</code> before the fire comes forward and recedes first at the end.<br />The ambience shares the early reflections and room with the players. It ducks by up to <code>3.2 dB</code> and carries the last <code>1.15 s</code> alone.<br />The band rises from −8 dB over two bars. A 4× oversampled limiter follows the combined music and ambience. True peak measures −1.50 dBTP in the WAV and −1.29 dBTP in the decoded MP3.",
        true
      );
      registerList(ambCard.querySelectorAll(".play-chip"), [
        "▶ 0:00 Audition Field Fireplace & Fade-In",
        "▶ 2:22 Audition 1.15s Pure Ambience Outro",
      ]);
      const outroChip = ambCard.querySelector('[data-seek="142"]');
      if (outroChip) registerAttr(outroChip, "data-label", "2:22 Coda & 1.15s Pure Fireplace/Wind Tail");
    }

    register(
      document.querySelector("#cue-intro_bloom + p"),
      "The table summarizes the released recording. For bars 65–68 at 132 BPM, we calculated Welch spectra from each decoded channel with an 8192-sample Hann window and 50% overlap. Band shares use the average of the two power spectra.",
      true
    );
    const auditTable = document.querySelector("#ch4 .param-table");
    if (auditTable) {
      registerList(auditTable.querySelectorAll("thead th"), [
        "Measured Metric", "Measurement Range", "Result", "Notes & Perceptual Impact",
      ]);
      const aRows = auditTable.querySelectorAll("tbody tr");
      const aData = [
        ["Body & bass harmonics · 200–500 Hz", "B2 · bars 65–68", "19.9%", "This range includes bass harmonics and piano body. The notes and room affect the result."],
        ["Upper notes & cymbals · 3–7 kHz", "B2 · bars 65–68", "1.7%", "The piano softens sharp peaks. Cymbal shelves preserve the contrast between light taps and accents."],
        ["Attack & melody · 1.5–3 kHz", "B2 · bars 65–68", "5.0% (piano stem 7.9%)", "A lighter touch brings more hammer detail. Strong notes receive less lift."],
        ["Range of mean piano velocities by section", "All 10 sections", "64.2–83.0", "The ride maintains the pulse as the piano briefly eases back."],
        ["Notes and drum hits", "All 81 bars", "1,575 notes / 1,061 hits", "The 152 CC64 pedal events are counted separately."],
        ["MP3 loudness and true peak", "Full decode · 151.56 s", "-15.18 LUFS / -1.29 dBTP", "True peak uses 4× interpolation after decoding. The WAV master measures −1.50 dBTP."],
      ];
      aRows.forEach((tr, idx) => {
        const d = aData[idx];
        if (!d) return;
        for (let c = 0; c < 4; c++) register(tr.cells[c], d[c]);
      });
    }

    // ------------------------------------------------------------------------
    // CHAPTER 05: 6 UNIVERSAL LESSONS FOR AGENTIC AI MUSIC ENGINEERING
    // ------------------------------------------------------------------------
    register(document.querySelector("#ch5 .chapter-head h2"), "6 Universal Lessons for Making Music with Agentic AI Coding");
    register(
      document.querySelector("#ch5 .lead"),
      "This winter jazz piece is only a starting point. Once the workflow of <strong>“Symbolic Score + SFZ Source Envelopes + Performance Physics + Automated Music Lint + Declarative VST3 Mixing”</strong> is proven end to end, the same paradigm generalizes cleanly to <strong>Lo-fi, pop, chamber music, synthwave, film scores, and adaptive game audio</strong>:",
      true
    );
    const tks = document.querySelectorAll("#ch5 .takeaway");
    const tkData = [
      {
        h4: "Anchor the Rhythmic Skeleton with Reference Scores/MIDI—Never Let AI Guess Groove Blindly",
        p: "Whether writing jazz swing, Latin syncopation, or pop drums, LLMs coding from scratch easily fall into rigid, quantized grids. Parsing real references first to lock the core rhythmic skeleton, then letting AI expand harmony, voicings, and variations elevates musicality immediately.",
      },
      {
        h4: "Strictly Decouple Composition (Score) from Performance (Humanization) in Architecture",
        p: "Keep the score layer pure musical intent, and isolate chord rolls, layback, breathing rubato, anti-mud pedaling, and multi-track coupled dynamic arcs inside pluggable performance engines—turning genre shifts, groove looseness, and ensemble swells into clean, reusable parameter swaps.",
      },
      {
        h4: "Shape Tone at the Source (Thinning + ADSR/LPF) Before Reaching for Corrective Mix EQ",
        p: "Piercing highs, clashing registers, and synthetic-sounding ambience are rarely cured by mix EQ alone. Prune dense polyphony and separate competing registers in the score first, sculpt <code>ADSR</code> envelopes and velocity/key-tracked filters in SFZ, and blend real public-domain field audio via shared room reverb and sidechain ducking so the final mix only needs a light touch.",
      },
      {
        h4: "Bring Software Engineering Lint & Automated Verification Across the Entire Music Pipeline",
        p: "MIDI checks highlight wide stretches, hand crossings and overlapping fills. The audio checks measure loudness, true peak and stereo correlation. Listening to the passages alongside the spectral measurements helps distinguish an unwanted clash from a deliberate jazz color.",
      },
      {
        h4: "Humans Own Aesthetic Direction; AI Translates Musical Intuition into Exact Engineering Parameters",
        p: "Whether the feedback is “that pause drags,” “the upper octave feels harsh,” “piano needs woody warmth,” or “the ambience sounds like white noise,” effective human-AI collaboration isn't asking AI to decide what sounds good—it's steering by ear while AI rapidly translates feel into voice thinning, millisecond offsets, ADSR/filter curves, crossfaded field samples, and VST3 parameters.",
      },
      {
        h4: "Sophistication Comes from Space, Contrast, and Dialogue—Across Every Genre",
        p: "In orchestral, electronic, or jazz production alike, lasting listenability never comes from note density or expensive plugins; it comes from clear macro energy arcs, frequency room between instruments, call-and-response breathing space, and disciplined restraint—precisely what code excels at managing systematically.",
      },
    ];
    tks.forEach((tk, idx) => {
      const d = tkData[idx];
      if (!d) return;
      register(tk.querySelector("h4"), d.h4);
      register(tk.querySelector("p"), d.p, true);
    });

    // ------------------------------------------------------------------------
    // STICKY BOTTOM AUDIO AUDITION DOCK & ARIA ACCESSIBILITY LABELS
    // ------------------------------------------------------------------------
    registerAttr(document.getElementById("drumArcChart"), "aria-label", "Dual-track piano and drum mean velocity staircase chart");
    registerAttr(document.querySelector(".stage-diagram"), "aria-label", "Stereo soundstage panning diagram");
    registerAttr(document.getElementById("bdPlayBtn"), "title", "Play / Pause");
    registerAttr(document.getElementById("bdStopBtn"), "title", "Stop clip");
    register(document.getElementById("bdStopBtn"), "■ Stop");
    registerAttr(document.getElementById("bdSeekBar"), "aria-label", "Audition timeline scrubber");
    const autoLabel = document.querySelector(".dock-opts label");
    if (autoLabel) {
      registerAttr(autoLabel, "title", "Auto-pause when audition clip ends; uncheck for continuous playback");
      // Preserve checkbox input node while translating trailing text node
      const txtNode = Array.from(autoLabel.childNodes).find((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
      if (txtNode) register(txtNode, " Pause after clip");
    }
    register(document.getElementById("dockMvBtn"), "View this second in Ambience");
  }

  let initialized = false;
  window.BD_I18N = {
    apply(lang) {
      if (!initialized) {
        initSnapshots();
        initialized = true;
      }
      const isEn = lang === "en";
      document.documentElement.lang = isEn ? "en" : "zh-CN";
      document.title = isEn
        ? "Technical Breakdown · Jingle Bell Rock Zero-DAW Code Arrangement & Mixing"
        : "技术拆解 · Jingle Bell Rock 零 DAW 代码编曲与混音架构";
      for (let i = 0; i < snapshots.length; i++) {
        const s = snapshots[i];
        const val = isEn ? s.en : s.zh;
        if (s.attr) s.el.setAttribute(s.attr, val);
        else if (s.isHtml) s.el.innerHTML = val;
        else s.el.textContent = val;
      }
    },
  };
})();
