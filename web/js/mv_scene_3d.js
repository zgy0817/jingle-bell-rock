/**
 * Winter jazz cabin (Three r147, offline). The set, timber and distant lake are
 * built once. Only the stove, piano, lights, snow and camera follow the clock.
 */
(function () {
  const THREE = window.THREE;
  const canvas = document.getElementById("mvCanvas");
  if (!THREE || !canvas) return;

  THREE.ColorManagement.legacyMode = false;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "default",
    });
  } catch (err) {
    console.warn("WebGL unavailable, falling back to 2D canvas scene:", err);
    return;
  }

  // Bound the fill rate on Retina / 4K screens. UI and score stay at native resolution.
  function pixelBudget() {
    return Math.min(window.devicePixelRatio || 1, 1.35,
      Math.sqrt(1620000 / Math.max(1, innerWidth * innerHeight)));
  }
  let currentDpr = pixelBudget();
  renderer.setPixelRatio(currentDpr);
  renderer.setSize(innerWidth, innerHeight);
  // The one shadow caster is fixed. Moving firelight uses the contact shading below.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputEncoding = THREE.sRGBEncoding;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x302336);
  scene.fog = new THREE.FogExp2(0x623622, 0.022);

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.11, 64);
  camera.position.set(-0.74, 1.65, 5.05);

  // Reusable scratch objects (zero per-frame GC churn)
  const _dummy = new THREE.Object3D();
  const _vA = new THREE.Vector3();
  const _vB = new THREE.Vector3();
  const _vFwd = new THREE.Vector3();
  const _vRight = new THREE.Vector3();
  const _vMove = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _tmpCol = new THREE.Color();

  // ==========================================================================
  // HELPER UTILITIES & PROCEDURAL PBR TEXTURE ENGINE (100% Offline)
  // ==========================================================================
  function seeded(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function rRect(g, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + rr, y);
    g.lineTo(x + w - rr, y);
    g.quadraticCurveTo(x + w, y, x + w, y + rr);
    g.lineTo(x + w, y + h - rr);
    g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    g.lineTo(x + rr, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - rr);
    g.lineTo(x, y + rr);
    g.quadraticCurveTo(x, y, x + rr, y);
    g.closePath();
  }

  function makeCanvasTex(size, drawFn, opts = {}) {
    const { repeatX = 1, repeatY = 1, srgb = true, clamp = false, width = size, height = size } = opts;
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const g = c.getContext("2d");
    drawFn(g, width, height);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.encoding = srgb ? THREE.sRGBEncoding : THREE.LinearEncoding;
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1);
    return tex;
  }

  function buildInstanced(geo, mat, transforms, parent = scene, { castShadow = false, receiveShadow = false } = {}) {
    if (!transforms.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, transforms.length);
    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      _dummy.position.set(t.x || 0, t.y || 0, t.z || 0);
      _dummy.rotation.order = t.order || "XYZ";
      _dummy.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
      const sx = t.sx !== undefined ? t.sx : (t.s !== undefined ? t.s : 1);
      const sy = t.sy !== undefined ? t.sy : (t.s !== undefined ? t.s : 1);
      const sz = t.sz !== undefined ? t.sz : (t.s !== undefined ? t.s : 1);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = false; // Prevent entire instanced batch from flickering/popping when origin leaves frustum during rotation!
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    parent.add(mesh);
    return mesh;
  }

  // Keep shared vertices in the merged buffers, including the baked light colours.
  function mergeBufferGeos(geos) {
    let totalVerts = 0, totalIndices = 0;
    for (const g of geos) {
      totalVerts += g.attributes.position.count;
      totalIndices += g.index ? g.index.count : g.attributes.position.count;
    }
    const indices = totalVerts < 65535 ? new Uint16Array(totalIndices) : new Uint32Array(totalIndices);
    const pos = new Float32Array(totalVerts * 3);
    const norm = new Float32Array(totalVerts * 3);
    const uv = new Float32Array(totalVerts * 2);
    const colors = geos.some(g => g.attributes.color) ? new Float32Array(totalVerts * 3).fill(1) : null;
    let offset = 0, index = 0;
    for (const g of geos) {
      if (!g.attributes.normal) g.computeVertexNormals();
      const { position, normal, uv: texCoord, color } = g.attributes;
      pos.set(position.array, offset * 3);
      norm.set(normal.array, offset * 3);
      if (texCoord) uv.set(texCoord.array, offset * 2);
      if (color) colors.set(color.array, offset * 3);
      const count = g.index ? g.index.count : position.count;
      for (let i = 0; i < count; i++) indices[index++] = offset + (g.index ? g.index.array[i] : i);
      offset += position.count;
    }
    const merged = new THREE.BufferGeometry();
    merged.setIndex(new THREE.BufferAttribute(indices, 1));
    merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    merged.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
    merged.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    if (colors) merged.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return merged;
  }

  function drawSnowflake2D(g, cx, cy, r, lineW, color) {
    g.save();
    g.translate(cx, cy);
    g.strokeStyle = color;
    g.lineCap = "round";
    g.lineWidth = lineW;
    for (let k = 0; k < 8; k++) {
      g.save();
      g.rotate((k * Math.PI) / 4);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -r);
      g.stroke();
      const b1 = r * 0.45, b2 = r * 0.72;
      g.beginPath();
      g.moveTo(0, -b1); g.lineTo(-r * 0.20, -b1 - r * 0.16);
      g.moveTo(0, -b1); g.lineTo(r * 0.20, -b1 - r * 0.16);
      g.moveTo(0, -b2); g.lineTo(-r * 0.15, -b2 - r * 0.12);
      g.moveTo(0, -b2); g.lineTo(r * 0.15, -b2 - r * 0.12);
      g.stroke();
      g.restore();
    }
    g.restore();
  }

  // --------------------------------------------------------------------------
  // 0. PROCEDURAL TWILIGHT-ALPINE & WARM-TIMBER PMREM ENVIRONMENT MAP
  // --------------------------------------------------------------------------
  let cabinReflections = null;
  try {
    const envRaw = makeCanvasTex(512, (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0.0, "#060e20");
      bg.addColorStop(0.36, "#16294a");
      bg.addColorStop(0.56, "#481f16");
      bg.addColorStop(0.78, "#280d0d");
      bg.addColorStop(1.0, "#120506");
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);

      // Right warm stove & jazz pavilion tungsten reflection
      const fg = g.createRadialGradient(w * 0.78, h * 0.54, 8, w * 0.78, h * 0.54, w * 0.28);
      fg.addColorStop(0, "rgba(255, 224, 152, 0.98)");
      fg.addColorStop(0.38, "rgba(242, 126, 46, 0.76)");
      fg.addColorStop(0.72, "rgba(148, 42, 32, 0.28)");
      fg.addColorStop(1, "rgba(48, 14, 10, 0)");
      g.fillStyle = fg;
      g.fillRect(0, 0, w, h);

      // Left lantern & cafe window champagne-amber reflection
      const lg = g.createRadialGradient(w * 0.18, h * 0.50, 8, w * 0.18, h * 0.50, w * 0.24);
      lg.addColorStop(0, "rgba(255, 230, 162, 0.90)");
      lg.addColorStop(0.42, "rgba(220, 118, 46, 0.56)");
      lg.addColorStop(1, "rgba(38, 12, 10, 0)");
      g.fillStyle = lg;
      g.fillRect(0, 0, w, h);

      // Center cool alpine moonlit reflection (classic warm-vs-cool cinema rim!)
      const mg = g.createRadialGradient(w * 0.48, h * 0.34, 6, w * 0.48, h * 0.34, w * 0.22);
      mg.addColorStop(0, "rgba(210, 234, 255, 0.88)");
      mg.addColorStop(0.48, "rgba(182, 160, 148, 0.4)");
      mg.addColorStop(1, "rgba(16, 28, 54, 0)");
      g.fillStyle = mg;
      g.fillRect(0, 0, w, h);
    }, { width: 512, height: 256, clamp: true });
    envRaw.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    cabinReflections = pmrem.fromEquirectangular(envRaw).texture;
    envRaw.dispose();
    pmrem.dispose();
  } catch (e) {
    console.warn("PMREM environment skipped:", e);
  }

  // --------------------------------------------------------------------------
  // 1. RICH CEDAR-WALNUT TIMBER, DECKING, WICKER & STONE PBR TEXTURES
  // --------------------------------------------------------------------------
  const cedarTimberTex = makeCanvasTex(512, (g, s) => {
    const rnd = seeded(42);
    g.fillStyle = "#261208";
    g.fillRect(0, 0, s, s);
    const planks = 8;
    const ph = s / planks;
    for (let i = 0; i < planks; i++) {
      const y = i * ph;
      const shade = 0.72 + rnd() * 0.28;
      const gr = g.createLinearGradient(0, y, 0, y + ph);
      gr.addColorStop(0, `rgb(${Math.round(68 * shade)}, ${Math.round(35 * shade)}, ${Math.round(16 * shade)})`);
      gr.addColorStop(0.35, `rgb(${Math.round(96 * shade)}, ${Math.round(50 * shade)}, ${Math.round(22 * shade)})`);
      gr.addColorStop(0.78, `rgb(${Math.round(74 * shade)}, ${Math.round(38 * shade)}, ${Math.round(16 * shade)})`);
      gr.addColorStop(1, `rgb(${Math.round(44 * shade)}, ${Math.round(21 * shade)}, ${Math.round(9 * shade)})`);
      g.fillStyle = gr;
      g.fillRect(0, y + 2, s, ph - 3);
      for (let k = 0; k < 28; k++) {
        g.strokeStyle = k % 3 === 0 ? "rgba(18,7,2,0.42)" : k % 3 === 1 ? "rgba(176,108,52,0.12)" : "rgba(42,18,7,0.28)";
        g.lineWidth = 0.9 + (k % 2) * 0.8;
        const gy = y + 4 + (k / 28) * (ph - 8);
        g.beginPath();
        g.moveTo(0, gy);
        g.bezierCurveTo(s * 0.32, gy + Math.sin(k + i * 2) * 4.5, s * 0.68, gy - Math.cos(k * 0.8 + i) * 4.5, s, gy);
        g.stroke();
      }
      if (i % 2 === 0) {
        const kx = 75 + rnd() * (s - 150);
        const ky = y + ph * (0.35 + rnd() * 0.3);
        for (let r = 12; r >= 3; r -= 3) {
          g.strokeStyle = r < 7 ? "rgba(18,7,2,0.58)" : "rgba(38,16,6,0.30)";
          g.lineWidth = 1.4;
          g.beginPath();
          g.ellipse(kx, ky, r * 1.9, r * 0.52, 0, 0, Math.PI * 2);
          g.stroke();
        }
      }
      g.fillStyle = "rgba(10, 4, 1, 0.92)";
      g.fillRect(0, y, s, 3);
      g.fillStyle = "rgba(195, 126, 66, 0.12)";
      g.fillRect(0, y + 3, s, 1.5);
    }
  }, { repeatX: 2, repeatY: 2 });

  const woodBump = makeCanvasTex(512, (g, s) => {
    g.fillStyle = "#888888";
    g.fillRect(0, 0, s, s);
    const planks = 8;
    const ph = s / planks;
    for (let i = 0; i < planks; i++) {
      const y = i * ph;
      const gr = g.createLinearGradient(0, y, 0, y + ph);
      gr.addColorStop(0, "#101010");
      gr.addColorStop(0.12, "#c8c8c8");
      gr.addColorStop(0.5, "#e6e6e6");
      gr.addColorStop(0.88, "#bdbdbd");
      gr.addColorStop(1, "#101010");
      g.fillStyle = gr;
      g.fillRect(0, y, s, ph);
      g.fillStyle = "#000000";
      g.fillRect(0, y, s, 4);
    }
  }, { repeatX: 2, repeatY: 2, srgb: false });

  // Staggered oak boards. The same seams and knots drive colour, bump (R)
  // and varnish roughness (G). Each plank continues across the tile boundary.
  function oakTexture(surface) {
    return makeCanvasTex(1024, (g, size) => {
      const rnd = seeded(834);
      const pitch = size / 14;
      g.fillStyle = surface ? "#14fb00" : "#251309";
      g.fillRect(0, 0, size, size);
      for (let row = 0; row < 14; row++) {
        const span = 442 + Math.floor(rnd() * 132);
        const start = Math.floor(rnd() * size);
        for (let j = 0; j < 2; j++) {
          const w = j ? size - span : span;
          const x = (start + j * span) % size;
          const shade = rnd();
          const knot = w * (0.18 + rnd() * 0.65);
          const ky = pitch * (0.24 + rnd() * 0.53);
          for (let offset = x; offset + w > 0; offset -= size) {
            const grain = seeded(71 + row * 19 + j);
            g.save();
            g.translate(offset, row * pitch);
            g.beginPath();
            g.rect(0.7, 0.9, w - 1.45, pitch - 1.8);
            g.clip();
            const colour = g.createLinearGradient(0, 0, 0, pitch);
            const gloss = Math.round(120 + 32 * shade);
            const wood = (v) => 'hsl(' + (21 + 6 * shade) + ', 43%, ' + (v + 8 * shade) + '%)';
            colour.addColorStop(0, surface ? "#4ded00" : wood(16));
            colour.addColorStop(0.043, surface ? "#bfa700" : wood(38));
            colour.addColorStop(0.12, surface ? 'rgb(126,' + gloss + ',0)' : wood(29));
            colour.addColorStop(0.92, surface ? 'rgb(121,' + gloss + ',0)' : wood(24));
            colour.addColorStop(1, surface ? "#40eb00" : wood(10));
            g.fillStyle = colour;
            g.fillRect(0, 0, w, pitch);
            for (let k = 0; k < 120; k++) {
              const y = grain() * pitch, d = y - ky;
              const curve = grain() * 2 + 0.6;
              g.beginPath();
              for (let t = 0; t <= w + 10; t += 9) {
                const dist = (t - knot) / 49;
                const bend = Math.sign(d) * 12 * Math.exp(-dist * dist - Math.abs(d) / 14);
                g.lineTo(t, y + bend + Math.sin(t / 47 + y * 0.07) * curve + grain() * 0.85);
              }
              g.strokeStyle = surface
                ? (k % 3 ? "rgba(84,185,0,.26)" : "rgba(182,111,0,.26)")
                : (k % 3 ? "rgba(36,12,4,.20)" : "rgba(255,204,130,.18)");
              g.lineWidth = 0.45 + grain() * 0.92;
              g.stroke();
            }
            for (let r = 5; r > 0; r--) {
              g.beginPath();
              g.ellipse(knot, ky, r * 4.6, r * 1.25, -0.064, 0, 2 * Math.PI);
              g.fillStyle = surface ? "rgba(66,208,0,.13)" : "rgba(44,18,8,.19)";
              g.fill();
            }
            g.restore();
          }
        }
      }
    }, { repeatX: 3, repeatY: 3, srgb: !surface });
  }
  const deckFloorTex = oakTexture(false);
  const deckFloorSurface = oakTexture(true);

  // Woven Rattan / Wicker Texture (for Lounge Sofa, Armchairs & Log/Tree Baskets!)
  const wickerTex = makeCanvasTex(256, (g, s) => {
    const rnd = seeded(612);
    g.fillStyle = "#5c3418";
    g.fillRect(0, 0, s, s);
    const cell = 16;
    for (let y = 0; y < s; y += cell) {
      for (let x = 0; x < s; x += cell) {
        const alt = ((x / cell) + (y / cell)) % 2 === 0;
        const v = 0.86 + rnd() * 0.24;
        const gr = alt
          ? g.createLinearGradient(x, y, x + cell, y)
          : g.createLinearGradient(x, y, x, y + cell);
        gr.addColorStop(0, `rgb(${Math.round(88 * v)}, ${Math.round(52 * v)}, ${Math.round(24 * v)})`);
        gr.addColorStop(0.5, `rgb(${Math.round(156 * v)}, ${Math.round(104 * v)}, ${Math.round(56 * v)})`);
        gr.addColorStop(1, `rgb(${Math.round(78 * v)}, ${Math.round(44 * v)}, ${Math.round(20 * v)})`);
        g.fillStyle = gr;
        g.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      }
    }
  }, { repeatX: 4, repeatY: 4 });

  const wickerBump = makeCanvasTex(256, (g, s) => {
    g.fillStyle = "#303030";
    g.fillRect(0, 0, s, s);
    const cell = 16;
    for (let y = 0; y < s; y += cell) {
      for (let x = 0; x < s; x += cell) {
        const alt = ((x / cell) + (y / cell)) % 2 === 0;
        const gr = alt
          ? g.createLinearGradient(x, y, x + cell, y)
          : g.createLinearGradient(x, y, x, y + cell);
        gr.addColorStop(0, "#383838");
        gr.addColorStop(0.5, "#e8e8e8");
        gr.addColorStop(1, "#383838");
        g.fillStyle = gr;
        g.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      }
    }
  }, { repeatX: 4, repeatY: 4, srgb: false });

  // Rustic Stone Wall Masonry (Far-Right Corner & Hearth Backdrop)
  const stoneTex = makeCanvasTex(512, (g, s) => {
    const rnd = seeded(777);
    g.fillStyle = "#1c1512";
    g.fillRect(0, 0, s, s);
    const rows = 8, rh = s / rows;
    for (let r = 0; r < rows; r++) {
      let cx = -(r % 2) * 56;
      while (cx < s + 40) {
        const bw = 90 + Math.round(rnd() * 58);
        const tone = 56 + Math.round(rnd() * 38);
        const warm = Math.round((rnd() - 0.35) * 18);
        g.fillStyle = `rgb(${tone + 14 + warm}, ${tone + 6 + Math.round(warm * 0.5)}, ${tone + 2})`;
        rRect(g, cx + 4, r * rh + 4, bw - 8, rh - 8, 8);
        g.fill();
        cx += bw;
      }
    }
  }, { repeatX: 2, repeatY: 2 });

  // --------------------------------------------------------------------------
  // 2. Woodland tapestry and embroidered cushions. Bake the stitches into the
  // colour maps so the weave fades into the wool naturally in distant mip levels.
  // --------------------------------------------------------------------------
  function fabric(g, size, seed) {
    const rand = seeded(seed);
    for (let i = 0; i < size; i += 3) {
      g.fillStyle = "rgba(255,226,177," + (0.045 + rand() * 0.075) + ")";
      g.fillRect(0, i, size, 1);
      g.fillStyle = "rgba(42,12,8," + (0.05 + rand() * 0.09) + ")";
      g.fillRect(i, 0, 1, size);
    }
    g.fillStyle = "rgba(41,15,14,.13)";
    for (let i = 0; i < size * 7; i++) g.fillRect(rand() * size, rand() * size, 3, 1.2);
  }

  function stitch(g, d, color, width = 0) {
    const path = new Path2D(d);
    if (width) {
      g.lineWidth = width;
      g.strokeStyle = color;
      g.stroke(path);
    } else {
      g.fillStyle = color;
      g.fill(path);
    }
  }
  function dot(g, x, y, r, color) {
    g.fillStyle = color;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  const nordicRugTex = makeCanvasTex(1024, (g, s) => {
    const wool = "#f5d8a6", brass = "#dd9850", pine = "#1c4946", wine = "#7c1824", oxblood = "#49121e";
    g.fillStyle = oxblood; g.fillRect(0,0,s,s);
    g.save(); g.translate(s/2, s/2);
    g.lineJoin = "round"; g.lineCap = "round";
    for (const [r, color] of [[503,brass],[499,wine],[484,wool],[479,oxblood],[470,brass],[466,pine],
      [325,brass],[320,oxblood],[314,wool],[310,wine],[252,oxblood],[242,brass],[237,wine],[160,pine]]) {
      dot(g,0,0,r,color);
    }
    function border(n, r, draw) {
      g.save();
      for (let i = 0; i < n; i++) {
        g.save(); g.translate(0,r); draw(i); g.restore();
        g.rotate(2 * Math.PI / n);
      }
      g.restore();
    }
    border(180,491,() => stitch(g,"M-4 4L4 -4",wool,3));
    border(48,280,i => {
      stitch(g,"M-20 0L0 -22L20 0L0 22Z",i % 2 ? brass : wool);
      stitch(g,"M-10 0L0 -12L10 0L0 12Z",i % 2 ? wine : pine);
    });
    border(10,394,() => {
      // Leaping hart with a forked pair of antlers.
      g.save(); g.rotate(Math.PI);
      stitch(g,"M-49 9L-61 -2Q-52 -2 -45 2Q-36 -8 -15 -5Q11 0 19 -10L35 -35L31 -45L43 -40L64 -34L63 -27L47 -27L40 -2Q38 9 30 12L53 11L70 25L65 29L49 20L25 24L46 35L43 40L10 26L14 13Q-7 16 -20 10L-34 26L-59 38L-65 36L-48 24L-43 16L-60 19L-78 33L-82 28L-63 12Z",wool);
      stitch(g,"M41 -38Q24 -39 17 -57M29 -42L26 -55M39 -38L46 -49L45 -57M46 -49L54 -54",brass,4);
      stitch(g,"M27 -22L42 -16",wine,5);
      dot(g,48,-34,2.3,oxblood);
      for (let j = -27; j < 3; j += 10) dot(g,j,3,2.4,wine);
      g.restore();
      g.translate(0,-394); g.rotate(Math.PI/10); g.translate(0,394);
      g.rotate(Math.PI);
      stitch(g,"M0 -52L21 -17H11L30 9H16L38 36H4V51H-4V36H-38L-16 9H-30L-11 -17H-21Z",brass);
      stitch(g,"M0 -32V37M-11 -8L0 1L11 -8M-17 15L0 26L17 15",pine,4);
      for (const side of [-1,1]) {
        g.save(); g.scale(side,1);
        stitch(g,"M34 -23L41 -34L48 -23L41 -12Z",wool);
        g.restore();
      }
    });
    border(12,0,() => {
      stitch(g,"M0 -217Q54 -163 0 -74Q-54 -163 0 -217Z",brass);
      stitch(g,"M0 -188L12 -153L0 -103L-12 -153Z",wine);
    });
    dot(g,0,0,60,brass); dot(g,0,0,50,wine);
    g.restore();
    fabric(g, s, 340);
  }, { clamp: true });

  function cushion(bg, trim, draw) {
    return makeCanvasTex(512, (g, s) => {
      g.fillStyle = bg; g.fillRect(0,0,s,s);
      g.lineJoin = g.lineCap = "round";
      g.strokeStyle = trim; g.lineWidth = 6; g.strokeRect(24,24,464,464);
      g.setLineDash([7,10]); g.lineWidth = 3;
      g.strokeRect(38,38,436,436); g.setLineDash([]);
      draw(g);
      fabric(g, s, 501);
    }, { clamp: true });
  }
  // Paired brass bells with cranberry ribbon.
  const bellsTex = cushion("#832034", "#edba73", g => {
    for (const side of [-1,1]) {
      g.save(); g.translate(256,172); g.scale(side,1);
      stitch(g,"M0 0Q70 -111 117 -67Q144 -10 0 0Z","#e2ad59",14);
      stitch(g,"M3 1Q72 -28 164 11L115 18L126 49Q61 6 5 12Z","#649270");
      g.rotate(-.41); g.translate(33,10);
      dot(g,0,181,23,"#ffc872");
      stitch(g,"M-84 155C-41 114 -83 8 0 8C83 8 41 114 84 155Z","#ffce76");
      stitch(g,"M-71 134Q0 117 71 134M-52 85Q0 74 52 85","#b96728",9);
      stitch(g,"M-36 67Q-34 32 -14 30","#fff1bf",10);
      stitch(g,"M-84 155Q0 139 84 155","#fff0be",14);
      g.restore();
    }
    dot(g,256,165,24,"#fff0bd");
  });
  const foxTex = cushion("#f3e4bd", "#ab6034", g => {
    stitch(g,"M99 325Q100 166 261 168Q395 176 407 326Q298 448 99 325Z","#b84824");
    stitch(g,"M148 290L129 113L214 173L285 93L302 260Q255 344 148 290Z","#e56c2b");
    stitch(g,"M143 143L184 177L154 197ZM241 165L278 122L279 179Z","#633128");
    stitch(g,"M141 234Q197 229 229 279Q239 226 299 203Q302 287 232 313Q164 313 141 234Z","#fff4da");
    stitch(g,"M167 232Q181 247 196 229M248 220Q264 230 275 212","#3c2524",7);
    dot(g,230,278,11,"#382422");
    stitch(g,"M418 236Q433 408 207 398Q82 392 72 293Q111 317 184 324Q340 355 418 236Z","#d76023");
    stitch(g,"M71 292Q126 323 209 326L186 341L221 361L183 361L207 397Q93 389 71 292Z","#fff5d8");
    stitch(g,"M112 362Q265 456 400 340","#933c24",6);
    stitch(g,"M337 110Q323 160 380 152Q329 201 308 146Q301 120 337 110Z","#dda049");
  });
  const cabinTex = cushion("#174e50", "#eabd79", g => {
    dot(g,167,158,51,"#ffdc87");
    for (const [x,y,r] of [[107,94,4],[250,118,6],[306,80,4],[370,131,6],[412,213,4],[221,171,4]]) dot(g,x,y,r,"#fff3c8");
    stitch(g,"M60 357Q191 289 448 372Q201 442 60 357Z","#e2ebd8");
    for (const [x,y,k] of [[120,300,1],[381,322,1.24],[78,359,.54],[437,365,.58]]) {
      g.save(); g.translate(x,y); g.scale(k,k);
      stitch(g,"M0 -129L38 -68L18 -72L53 -23L25 -27L65 25H-65L-25 -27L-53 -23L-18 -72L-38 -68Z","#75a080");
      stitch(g,"M-32 -71L0 -129L32 -71L0 -90Z","#fff2cf");
      g.restore();
    }
    stitch(g,"M166 353V260L252 190L347 260V353ZM295 237V172H323V249","#bb4724");
    stitch(g,"M145 268L252 179L365 268","#fff5d9",24);
    g.fillStyle="#ffda72"; g.fillRect(190,277,42,41); g.fillRect(285,277,42,41);
    stitch(g,"M211 276V321M306 276V321M188 297H234M282 297H328","#8d3824",5);
    g.fillStyle="#532825"; g.fillRect(241,281,32,72);
    stitch(g,"M308 144C278 130 330 106 281 89","#e1dabb",8);
  });
  const birdTex = cushion("#efe2c4", "#9d4131", g => {
    stitch(g,"M72 391Q202 296 439 322M310 318L391 260","#62412b",12);
    for (const [x,y,a] of [[146,347,-1],[307,324,.5],[362,287,-.63],[368,322,.94]]) {
      g.save(); g.translate(x,y); g.rotate(a);
      stitch(g,"M0 0Q31 -41 85 0Q40 35 0 0Z","#22624c"); g.restore();
    }
    for (const [x,y] of [[368,310],[393,299],[387,327]]) dot(g,x,y,14,"#c52c2e");
    stitch(g,"M152 263L75 376L191 316Q313 334 342 195L353 167L318 156L272 90L268 134Q226 123 203 188Z","#ce2b29");
    stitch(g,"M264 181Q288 128 333 173Q306 191 315 226Q274 219 264 181Z","#44212a");
    dot(g,294,175,7,"#fff7d6");
    stitch(g,"M314 172L362 184L314 198Z","#f7a33c");
    stitch(g,"M107 294Q161 168 235 191Q302 274 107 294Z","#872435");
    stitch(g,"M153 263L222 217M173 276L241 233","#f28c56",6);
  });
  const plaidTex = makeCanvasTex(512, (g, s) => {
    g.fillStyle = "#82101d";
    g.fillRect(0, 0, s, s);
    g.fillStyle = "rgba(244, 232, 208, 0.48)";
    for (let i = 0; i < s; i += 96) {
      g.fillRect(i + 18, 0, 18, s);
      g.fillRect(0, i + 18, s, 18);
    }
    g.fillStyle = "rgba(22, 62, 36, 0.58)";
    for (let i = 0; i < s; i += 96) {
      g.fillRect(i + 54, 0, 22, s);
      g.fillRect(0, i + 54, s, 22);
    }
    g.fillStyle = "rgba(248, 206, 98, 0.45)";
    for (let i = 0; i < s; i += 96) {
      g.fillRect(i + 26, 0, 3, s);
      g.fillRect(0, i + 26, s, 3);
    }
  });

  // --------------------------------------------------------------------------
  // 3. PINE NEEDLES, VELVET, KNIT, BIRCH, BACKLIT CAFE WINDOW & JAZZ SIGN
  // --------------------------------------------------------------------------
  function makePineTex(baseHex, midHex, tipHex, seedNum) {
    return makeCanvasTex(256, (g, s) => {
      const rnd = seeded(seedNum);
      g.fillStyle = baseHex;
      g.fillRect(0, 0, s, s);
      g.strokeStyle = "#321f13";
      g.lineWidth = 4;
      g.beginPath(); g.moveTo(s * 0.5, s); g.lineTo(s * 0.5, 0); g.stroke();
      for (let i = 0; i < 420; i++) {
        const y = rnd() * s;
        const side = i % 2 === 0 ? 1 : -1;
        const len = 18 + rnd() * 54;
        const ang = side * (0.35 + rnd() * 0.85);
        g.strokeStyle = i % 7 === 0 ? tipHex : i % 2 === 0 ? midHex : baseHex;
        g.lineWidth = 1.4 + rnd() * 1.6;
        g.beginPath();
        const sx = s * 0.5 + (rnd() - 0.5) * s * 0.55;
        g.moveTo(sx, y);
        g.lineTo(sx + Math.sin(ang) * len, y - Math.cos(ang) * len * 0.65);
        g.stroke();
      }
      const frostGrad = g.createLinearGradient(0, 0, 0, s * 0.40);
      frostGrad.addColorStop(0, "rgba(242, 248, 255, 0.50)");
      frostGrad.addColorStop(0.55, "rgba(232, 242, 255, 0.14)");
      frostGrad.addColorStop(1, "rgba(232, 242, 255, 0)");
      g.fillStyle = frostGrad;
      g.fillRect(0, 0, s, s * 0.40);
    });
  }
  const pineDarkTex = makePineTex("#082414", "#113d24", "#225c3a", 801);
  const pineBrightTex = makePineTex("#0f361f", "#1d5836", "#3a7d52", 802);
  const velvetTex = makeCanvasTex(256, (g, s) => {
    const rnd = seeded(303);
    g.fillStyle = "#8a0e1d"; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 3) for (let x = 0; x < s; x += 3) {
      g.fillStyle = rnd() > 0.55 ? "rgba(218, 42, 62, 0.16)" : "rgba(42, 4, 10, 0.20)";
      g.fillRect(x, y, 2, 2);
    }
  }, { repeatX: 2, repeatY: 2 });

  const velvetBump = makeCanvasTex(256, (g, s) => {
    const rnd = seeded(304);
    g.fillStyle = "#808080"; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 2) for (let x = 0; x < s; x += 2) {
      const v = 95 + Math.round(rnd() * 65);
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, y, 2, 2);
    }
  }, { repeatX: 3, repeatY: 3, srgb: false });

  const crimsonKnitTex = makeCanvasTex(512, (g, s) => {
    g.fillStyle = "#881928"; g.fillRect(0, 0, s, s);
    // Two Fair Isle hems follow the folds, leaving the seat of the throw plain.
    for (const y of [64,434]) {
      g.fillStyle = "#e6a55f"; g.fillRect(0,y-36,s,4); g.fillRect(0,y+32,s,4);
      g.fillStyle = "#591422"; g.fillRect(0,y-25,s,50);
      for (let x=0; x<s; x+=64) {
        g.save(); g.translate(x,y);
        stitch(g,"M0 0L16 -16L32 0L48 16L64 0M0 0L16 16L32 0L48 -16L64 0","#ffe6be",5);
        dot(g,16,0,4,"#c74436"); dot(g,48,0,4,"#d99b45");
        g.restore();
      }
    }
    g.strokeStyle = "rgba(255,202,140,.17)"; g.lineWidth = 2;
    g.beginPath();
    for (let y=0;y<s;y+=7) for (let x=0;x<s;x+=8) {
      g.moveTo(x,y); g.lineTo(x+4,y+5); g.lineTo(x+8,y);
    }
    g.stroke();
    fabric(g,s,88);
  });

  const creamKnitTex = makeCanvasTex(256, (g, s) => {
    g.fillStyle = "#cbb594"; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 10) {
      for (let x = 0; x < s; x += 10) {
        g.strokeStyle = "rgba(125, 98, 68, 0.42)"; g.lineWidth = 1.8;
        g.beginPath(); g.moveTo(x + 2, y + 2); g.lineTo(x + 5, y + 8); g.lineTo(x + 8, y + 2); g.stroke();
      }
    }
  }, { repeatX: 3, repeatY: 3 });

  const birchTex = makeCanvasTex(256, (g, s) => {
    const rnd = seeded(515);
    g.fillStyle = "#c8a982"; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 65; i++) {
      g.fillStyle = i % 3 === 0 ? "rgba(52, 32, 18, 0.72)" : "rgba(112, 72, 44, 0.44)";
      g.fillRect(rnd() * s, rnd() * s, 16 + rnd() * 54, 2 + rnd() * 3.5);
    }
  });

  // Warm Glowing Interior Cafe Window Texture (for Left Timber Facade!)
  const cafeWindowGlowTex = makeCanvasTex(512, (g, s) => {
    const bg = g.createLinearGradient(0, 0, 0, s);
    bg.addColorStop(0.0, "#683310");
    bg.addColorStop(0.45, "#a65c1e");
    bg.addColorStop(0.82, "#d88a34");
    bg.addColorStop(1.0, "#7a3b14");
    g.fillStyle = bg;
    g.fillRect(0, 0, s, s);
    // Warm blurred interior pendant lights & bokeh
    [[140, 120, 95], [370, 140, 110], [260, 290, 140], [160, 390, 90], [360, 410, 95]].forEach(([x, y, r]) => {
      const rg = g.createRadialGradient(x, y, 4, x, y, r);
      rg.addColorStop(0, "rgba(255, 245, 200, 0.96)");
      rg.addColorStop(0.4, "rgba(255, 190, 88, 0.56)");
      rg.addColorStop(1, "rgba(180, 85, 20, 0)");
      g.fillStyle = rg;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    });
    // Subtle dark wood interior shelves silhouettes
    g.fillStyle = "rgba(52, 24, 10, 0.48)";
    g.fillRect(0, 210, s, 14);
    g.fillRect(0, 340, s, 16);
    for (let bx = 40; bx < s - 40; bx += 46) {
      g.fillRect(bx, 174, 18, 36);
      g.fillRect(bx + 12, 302, 22, 38);
    }
  }, { clamp: true });

  // Glowing Wooden Festive Marquee Sign ("★ MERRY CHRISTMAS ★") in Right Timber Nook!
  // Painted enamel, brass pinstripes and two rows of inset lamps. The
  // highlights travel across this one texture without redrawing the canvas.
  const jazzSignTex = makeCanvasTex(1024, (g,w,h) => {
    const enamel = g.createLinearGradient(0,0,0,h);
    enamel.addColorStop(0,"#240f0d");
    enamel.addColorStop(.5,"#572012");
    enamel.addColorStop(1,"#1e0a07");
    g.fillStyle=enamel; g.fillRect(0,0,w,h);
    g.strokeStyle="#ce8840"; g.lineWidth=5; g.strokeRect(5,5,w-10,h-10);
    g.strokeStyle="#f7b35a"; g.lineWidth=2; g.strokeRect(26,51,w-52,h-102);
    g.shadowColor="#ff8a17"; g.shadowBlur=19;
    for (const y of [29,h-29]) {
      for (let i=0;i<19;i++) {
        const x=44+i*52;
        dot(g,x,y,11,"#b86020");
        dot(g,x,y,8.5,"#ffdd8a");
        dot(g,x,y-1,5.5,"#fffad6");
      }
    }
    for (const x of [69,w-69]) {
      g.save(); g.translate(x,h/2);
      stitch(g,"M0 -41 Q4 -6 29 0 Q4 6 0 41 Q-4 6 -29 0 Q-4 -6 0 -41","#ffdb75");
      dot(g,0,0,6,"#fff6d2"); g.restore();
    }
    g.textAlign="center"; g.textBaseline="middle";
    g.font="bold 86px Georgia, serif"; g.shadowBlur=22;
    g.fillStyle="#ffbd52"; g.fillText("MERRY CHRISTMAS",w/2,h*.522,w-214);
    g.fillStyle="#ffe6a3"; g.shadowBlur=7;
    g.fillText("MERRY CHRISTMAS",w/2,h*.522,w-214);
  }, {height:256,clamp:true});

  // Delicate Edge-Frost Alpha Texture for Enclosed Panoramic Lakeside Glass Windows!
  const windowFrostAlphaTex = makeCanvasTex(512, (g, s) => {
    const rnd = seeded(606);
    g.fillStyle = "#040404";
    g.fillRect(0, 0, s, s);
    [[0, 0], [s, 0], [0, s], [s, s]].forEach(([cx, cy]) => {
      const gr = g.createRadialGradient(cx, cy, 8, cx, cy, s * 0.28);
      gr.addColorStop(0, "rgba(255,255,255,0.78)");
      gr.addColorStop(0.45, "rgba(215,215,215,0.26)");
      gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    });
    g.strokeStyle = "rgba(220,220,220,0.42)";
    g.lineWidth = 18;
    g.strokeRect(4, 4, s - 8, s - 8);
    // Subtle crystalline frost lines along mullions
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(s * 0.25, 0); g.lineTo(s * 0.25, s);
    g.moveTo(s * 0.50, 0); g.lineTo(s * 0.50, s);
    g.moveTo(s * 0.75, 0); g.lineTo(s * 0.75, s);
    g.moveTo(0, s * 0.36); g.lineTo(s, s * 0.36);
    g.moveTo(0, s * 0.70); g.lineTo(s, s * 0.70);
    g.stroke();
    g.strokeStyle = "rgba(255,255,255,0.34)";
    g.lineWidth = 1.2;
    for (let i = 0; i < 65; i++) {
      const edge = i % 4;
      const sx = edge === 0 ? rnd() * 110 : edge === 1 ? s - rnd() * 110 : rnd() * s;
      const sy = edge === 2 ? rnd() * 90 : edge === 3 ? s - rnd() * 90 : rnd() * s;
      const a = rnd() * Math.PI * 2, len = 7 + rnd() * 20;
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len); g.stroke();
    }
  }, { clamp: true, srgb: false });

  // Letterpress cocktail card with stepped corners and a coupe crest.
  const chalkMenuTex = makeCanvasTex(512,(g,w,h)=>{
    const ink=g.createRadialGradient(256,245,30,256,320,393);
    ink.addColorStop(0,"#19413b"); ink.addColorStop(1,"#071c1a");
    g.fillStyle=ink; g.fillRect(0,0,w,h);
    const gold="#e7b668", ivory="#fff0c7";
    g.strokeStyle=gold; g.lineWidth=4; g.strokeRect(14,14,w-28,h-28);
    stitch(g,"M26 64H43V43H64V26H448V43H469V64H486V576H469V597H448V614H64V597H43V576H26Z",gold,2);
    for (const x of [31,w-31]) for (const y of [31,h-31]) dot(g,x,y,4.5,gold);
    g.lineCap=g.lineJoin="round";
    stitch(g,"M215 64Q256 132 297 64ZM256 98V122M232 124Q256 117 280 124M266 80L291 41",gold,4);
    stitch(g,"M231 75Q256 105 281 75Z",gold);
    dot(g,281,56,6,ivory);
    for (const y of [87,564]) {
      stitch(g,`M81 ${y}H192M320 ${y}H431M111 ${y+8}H182M330 ${y+8}H401`,gold,2);
    }
    g.textAlign="center"; g.fillStyle=ivory; g.font="bold italic 74px Georgia, serif";
    g.fillText("Cocktails",256,199);
    stitch(g,"M62 229H220M292 229H450M231 229L256 222L281 229L256 236Z",gold,2);
    g.font="44px Georgia, serif";
    ["Old Fashioned","French 75","Manhattan","Sidecar","Negroni"].forEach((drink,i)=>{
      const y=295+i*55;
      g.fillText(drink,256,y,374);
      for (const x of [52,460]) dot(g,x,y-14,3.5,gold);
    });
    for (let i=-3;i<=3;i++) {
      g.save(); g.translate(256,583); g.rotate(i*.354);
      stitch(g,"M0 0L-3 -32L0 -39L3 -32Z",gold); g.restore();
    }
    const rnd=seeded(190);
    for (let i=0;i<9800;i++) {
      g.fillStyle=i%2?"#03151331":"#fff6ce0d";
      g.fillRect(rnd()*w,rnd()*h,1+rnd()*5,2);
    }
  }, {height:640,clamp:true});

  const barLabelTex = makeCanvasTex(512, (g,w) => {
    const labels = [
      ["Merlot","#efe2bb","#722133"],["Brandy","#462227","#ffcf82"],
      ["Cider","#e1eed7","#186676"],["Cuvée","#f6dda7","#86132a"]
    ];
    labels.forEach(([name,paper,ink],i) => {
      g.save(); g.translate(0,i*128);
      g.fillStyle = paper; g.fillRect(0,0,w,128);
      g.fillStyle = ink; g.fillRect(0,8,w,4); g.fillRect(0,116,w,4);
      g.textAlign = "center"; g.font = "italic bold 50px Georgia, serif";
      g.fillText(name,256,81,170);
      for (const x of [142,256,370]) {
        const y = x===256 ? 27 : 64;
        g.beginPath(); g.moveTo(x,y-10); g.lineTo(x+6,y);
        g.lineTo(x,y+10); g.lineTo(x-6,y); g.fill();
      }
      g.fillRect(211,98,90,3); g.restore();
    });
  }, {clamp:true});

  // --------------------------------------------------------------------------
  // 4. SPECIAL SPRITE & DETAIL TEXTURES
  // --------------------------------------------------------------------------
  // Creamy Kodak 1/4 Pro-Mist Tungsten Halation Sprite (ivory core -> honey gold -> warm rose-amber diffusion)
  const glowSpriteTex = makeCanvasTex(128, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2);
    gr.addColorStop(0.0, "rgba(255,252,238,1)");
    gr.addColorStop(0.18, "rgba(255,234,182,0.88)");
    gr.addColorStop(0.44, "rgba(255,170,82,0.36)");
    gr.addColorStop(0.74, "rgba(235,102,48,0.12)");
    gr.addColorStop(1.0, "rgba(180,52,24,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  }, { clamp: true });

  // Delicate Vintage Anamorphic Horizontal Lens-Flare Streak (champagne gold cinema optics)
  const anamorphicFlareTex = makeCanvasTex(256, (g, w, h) => {
    const cx = w / 2, cy = h / 2;
    const core = g.createRadialGradient(cx, cy, 1, cx, cy, h * 0.46);
    core.addColorStop(0, "rgba(255, 250, 232, 0.92)");
    core.addColorStop(0.4, "rgba(255, 212, 132, 0.42)");
    core.addColorStop(1, "rgba(255, 148, 62, 0)");
    g.fillStyle = core;
    g.fillRect(0, 0, w, h);
    const streak = g.createLinearGradient(0, cy, w, cy);
    streak.addColorStop(0.0, "rgba(255, 188, 92, 0)");
    streak.addColorStop(0.22, "rgba(255, 206, 124, 0.16)");
    streak.addColorStop(0.45, "rgba(255, 238, 188, 0.68)");
    streak.addColorStop(0.50, "rgba(255, 252, 238, 0.92)");
    streak.addColorStop(0.55, "rgba(255, 238, 188, 0.68)");
    streak.addColorStop(0.78, "rgba(255, 206, 124, 0.16)");
    streak.addColorStop(1.0, "rgba(255, 188, 92, 0)");
    g.fillStyle = streak;
    g.fillRect(0, cy - 3.5, w, 7);
    const softBand = g.createLinearGradient(0, cy - 14, 0, cy + 14);
    softBand.addColorStop(0, "rgba(255, 198, 112, 0)");
    softBand.addColorStop(0.5, "rgba(255, 218, 148, 0.22)");
    softBand.addColorStop(1, "rgba(255, 198, 112, 0)");
    g.fillStyle = softBand;
    g.fillRect(w * 0.12, cy - 14, w * 0.76, 28);
  }, { width: 256, height: 64, clamp: true });

  // Ultra-Soft Feathered Volumetric Light-Shaft Texture (for Window Moonlight & Warm Lantern Cones)
  const volBeamTex = makeCanvasTex(256, (g, s) => {
    const vGrad = g.createLinearGradient(0, 0, 0, s);
    vGrad.addColorStop(0.0, "rgba(255, 255, 255, 0)");
    vGrad.addColorStop(0.14, "rgba(255, 255, 255, 0.72)");
    vGrad.addColorStop(0.55, "rgba(255, 255, 255, 0.28)");
    vGrad.addColorStop(1.0, "rgba(255, 255, 255, 0)");
    g.fillStyle = vGrad;
    g.fillRect(0, 0, s, s);
    // Feather left & right edges completely to zero so planes never show hard borders
    g.globalCompositeOperation = "destination-in";
    const hGrad = g.createLinearGradient(0, 0, s, 0);
    hGrad.addColorStop(0.0, "rgba(0, 0, 0, 0)");
    hGrad.addColorStop(0.24, "rgba(0, 0, 0, 0.78)");
    hGrad.addColorStop(0.50, "rgba(0, 0, 0, 1.0)");
    hGrad.addColorStop(0.76, "rgba(0, 0, 0, 0.78)");
    hGrad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    g.fillStyle = hGrad;
    g.fillRect(0, 0, s, s);
    g.globalCompositeOperation = "source-over";
  }, { clamp: true });

  const flameSpriteTex = makeCanvasTex(128, (g, s) => {
    const cx = s / 2;
    g.clearRect(0, 0, s, s);
    const gOut = g.createRadialGradient(cx, s * 0.68, 4, cx, s * 0.56, s * 0.46);
    gOut.addColorStop(0, "rgba(255, 242, 175, 0.96)");
    gOut.addColorStop(0.32, "rgba(255, 142, 32, 0.88)");
    gOut.addColorStop(0.68, "rgba(218, 42, 14, 0.48)");
    gOut.addColorStop(1, "rgba(140, 10, 0, 0)");
    g.fillStyle = gOut;
    g.beginPath();
    g.moveTo(cx, s * 0.06);
    g.bezierCurveTo(cx + s * 0.24, s * 0.34, cx + s * 0.38, s * 0.66, cx + s * 0.22, s * 0.88);
    g.quadraticCurveTo(cx, s * 0.98, cx - s * 0.22, s * 0.88);
    g.bezierCurveTo(cx - s * 0.38, s * 0.66, cx - s * 0.22, s * 0.36, cx, s * 0.06);
    g.fill();
    const gIn = g.createRadialGradient(cx, s * 0.72, 2, cx, s * 0.68, s * 0.22);
    gIn.addColorStop(0, "rgba(255, 255, 238, 1)");
    gIn.addColorStop(0.55, "rgba(255, 212, 108, 0.75)");
    gIn.addColorStop(1, "rgba(255, 145, 35, 0)");
    g.fillStyle = gIn;
    g.beginPath(); g.ellipse(cx, s * 0.72, s * 0.14, s * 0.22, 0, 0, Math.PI * 2); g.fill();
  }, { clamp: true });

  const starSpriteTex = makeCanvasTex(128, (g, s) => {
    const cx = s / 2;
    const gr = g.createRadialGradient(cx, cx, 1, cx, cx, cx);
    gr.addColorStop(0, "rgba(255,255,248,1)");
    gr.addColorStop(0.25, "rgba(254,234,152,0.72)");
    gr.addColorStop(1, "rgba(245,140,35,0)");
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    g.fillStyle = "#fffdf5";
    for (let k = 0; k < 2; k++) {
      g.save(); g.translate(cx, cx); g.rotate((k * Math.PI) / 2);
      g.beginPath();
      g.moveTo(0, -cx * 0.92); g.quadraticCurveTo(6, -6, 9, 0);
      g.quadraticCurveTo(6, 6, 0, cx * 0.92); g.quadraticCurveTo(-6, 6, -9, 0);
      g.quadraticCurveTo(-6, -6, 0, -cx * 0.92); g.fill();
      g.restore();
    }
  }, { clamp: true });

  const sheetMusicTex = makeCanvasTex(512, (g, s) => {
    g.fillStyle = "#fbf1d6"; g.fillRect(0, 0, s, s);
    const fold = g.createLinearGradient(s * 0.45, 0, s * 0.55, 0);
    fold.addColorStop(0, "rgba(95,62,28,0)"); fold.addColorStop(0.5, "rgba(75,45,18,0.28)"); fold.addColorStop(1, "rgba(95,62,28,0)");
    g.fillStyle = fold; g.fillRect(s * 0.45, 0, s * 0.1, s);
    g.fillStyle = "#2b1c12"; g.font = "bold 20px Georgia, serif"; g.textAlign = "center";
    g.fillText("Jingle Bell Rock", s * 0.25, 42);
    g.font = "italic 13px Georgia, serif"; g.fillText("D Major · Swing 132", s * 0.75, 42);
    const chords = ["D6", "D#dim7", "Em9", "A13", "Gmaj9", "Gm6", "F#m7", "B7b9"];
    for (let page = 0; page < 2; page++) {
      const px = page === 0 ? 22 : s * 0.54, pw = s * 0.42;
      for (let st = 0; st < 5; st++) {
        const sy = 76 + st * 82;
        g.fillStyle = "#7a1b24"; g.font = "bold 12px Georgia, serif"; g.textAlign = "left";
        g.fillText(chords[(st * 2 + page) % chords.length], px + 4, sy - 8);
        g.fillText(chords[(st * 2 + page + 3) % chords.length], px + pw * 0.52, sy - 8);
        g.strokeStyle = "rgba(42,26,16,0.68)"; g.lineWidth = 1.2;
        for (let ln = 0; ln < 5; ln++) { g.beginPath(); g.moveTo(px, sy + ln * 7); g.lineTo(px + pw, sy + ln * 7); g.stroke(); }
        g.fillStyle = "#1c110a";
        for (let n = 0; n < 8; n++) {
          const nx = px + 18 + n * ((pw - 26) / 8), ny = sy + ((n * 3 + st * 2 + page) % 5) * 6;
          g.beginPath(); g.ellipse(nx, ny, 4.2, 3.0, -0.35, 0, Math.PI * 2); g.fill();
          g.fillRect(nx + 3.2, ny - 22, 1.4, 22);
        }
      }
    }
  }, { clamp: true });

  const candyTex = makeCanvasTex(128, (g, s) => {
    g.fillStyle = "#fdf8f2"; g.fillRect(0, 0, s, s);
    g.fillStyle = "#d01428";
    for (let i = -s; i < s * 2; i += 24) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 12, 0); g.lineTo(i + 12 - s, s); g.lineTo(i - s, s); g.closePath(); g.fill();
    }
  }, { repeatX: 4, repeatY: 1 });

  const lanternPerforatedTex = makeCanvasTex(256, (g, s) => {
    g.fillStyle = "#1b1410"; g.fillRect(0, 0, s, s);
    g.fillStyle = "#ffcb64";
    for (let y = 20; y < s - 16; y += 28) {
      for (let x = 16; x < s; x += 28) {
        const ox = x + ((Math.floor(y / 28)) % 2) * 14;
        g.beginPath();
        g.moveTo(ox, y - 9); g.lineTo(ox + 8, y); g.lineTo(ox, y + 9); g.lineTo(ox - 8, y);
        g.closePath(); g.fill();
      }
    }
  });

  function makeGiftTex(bgHex, patHex, kind) {
    return makeCanvasTex(256, (g, s) => {
      g.fillStyle = bgHex; g.fillRect(0, 0, s, s);
      g.fillStyle = patHex; g.strokeStyle = patHex;
      if (kind === "dots") {
        for (let y = 16; y < s; y += 32) for (let x = 16; x < s; x += 32) {
          g.beginPath(); g.arc(x + ((y / 32) % 2) * 16, y, 4.5, 0, Math.PI * 2); g.fill();
        }
      } else if (kind === "stripes") {
        g.lineWidth = 10;
        for (let i = -s; i < s * 2; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke(); }
      } else {
        for (let y = 36; y < s; y += 64) for (let x = 36; x < s; x += 64) {
          drawSnowflake2D(g, x, y, 14, 2, patHex);
        }
      }
    });
  }
  const giftMats = [
    new THREE.MeshStandardMaterial({ map: makeGiftTex("#9c1120", "rgba(250,214,132,0.62)", "dots"), roughness: 0.44, metalness: 0.14 }),
    new THREE.MeshStandardMaterial({ map: makeGiftTex("#154a34", "rgba(244,198,108,0.52)", "stripes"), roughness: 0.46, metalness: 0.14 }),
    new THREE.MeshStandardMaterial({ map: makeGiftTex("#f0e4ce", "rgba(166,22,36,0.58)", "snow"), roughness: 0.56, metalness: 0.08 }),
    new THREE.MeshStandardMaterial({ map: makeGiftTex("#c48b36", "rgba(255,244,210,0.45)", "dots"), roughness: 0.36, metalness: 0.32 }),
  ];

  // ==========================================================================
  // REUSABLE PBR MATERIALS
  // ==========================================================================
  const matCedarWall = new THREE.MeshStandardMaterial({
    map: cedarTimberTex, bumpMap: woodBump, bumpScale: 0.003, roughness: 0.81,
  });
  const matWalnutBeam = new THREE.MeshStandardMaterial({
    color: 0xa99989, map: cedarTimberTex, roughness: 0.74,
  });
  const matDeckFloor = new THREE.MeshStandardMaterial({
    map: deckFloorTex, roughnessMap: deckFloorSurface, bumpMap: deckFloorSurface,
    bumpScale: 0.006, roughness: 0.94, envMap: cabinReflections, envMapIntensity: 0.15,
  });
  const matWicker = new THREE.MeshStandardMaterial({
    color: 0xb8a392, map: wickerTex, bumpMap: wickerBump, bumpScale: 0.006, roughness: 0.84,
  });
  const matStone = new THREE.MeshStandardMaterial({
    map: stoneTex, color: 0xaa998d, bumpMap: stoneTex, bumpScale: 0.021, roughness: 0.94,
  });
  const matCrimsonVelvet = new THREE.MeshStandardMaterial({
    map: velvetTex, bumpMap: velvetBump, bumpScale: 0.018, roughness: 0.82, metalness: 0.05, envMapIntensity: 0.42,
  });
  const matCrimsonKnit = new THREE.MeshStandardMaterial({
    map: crimsonKnitTex, bumpMap: velvetBump, bumpScale: 0.025, roughness: 0.94, metalness: 0.01,
  });
  const matCrimsonGloss = new THREE.MeshStandardMaterial({
    color: 0xc81224, roughness: 0.14, metalness: 0.80, envMapIntensity: 1.60,
  });
  const matPearlGloss = new THREE.MeshStandardMaterial({
    color: 0xfff5e4, roughness: 0.18, metalness: 0.50, envMapIntensity: 1.40,
  });
  const matGoldMetal = new THREE.MeshStandardMaterial({
    color: 0xf4c25c, roughness: 0.18, metalness: 0.90, envMapIntensity: 1.55,
  });
  const matBrass = new THREE.MeshStandardMaterial({
    color: 0xd49a3c, roughness: 0.25, metalness: 0.86, envMapIntensity: 1.30,
  });
  const matCastIron = new THREE.MeshStandardMaterial({
    color: 0x403945, roughness: 0.49, metalness: 0.55, envMapIntensity: 0.46,
  });
  const matSpruce = new THREE.MeshLambertMaterial({ map: pineDarkTex, color: 0xafc2bd, side: THREE.DoubleSide });
  const matSpruceBright = new THREE.MeshLambertMaterial({ map: pineBrightTex, color: 0xc1d8d1, side: THREE.DoubleSide });
  const matEbonyPiano = new THREE.MeshStandardMaterial({
    color: 0x16131a, roughness: 0.19, metalness: 0.34, envMapIntensity: 0.37,
  });
  const matBirch = new THREE.MeshStandardMaterial({
    map: birchTex, roughness: 0.88, metalness: 0.02,
  });
  const matCeramicCream = new THREE.MeshStandardMaterial({
    color: 0xf6eedf, roughness: 0.28, metalness: 0.06,
  });
  const matCeramicStone = new THREE.MeshStandardMaterial({
    color: 0x8a796a, roughness: 0.68, metalness: 0.04,
  });
  const matLanternGlow = new THREE.MeshStandardMaterial({
    color: 0xe69d48, emissive: 0xffb153, emissiveIntensity: 2.46, roughness: 0.2,
  });
  const matTreeStarGlow = new THREE.MeshStandardMaterial({
    color: 0xbe822e, emissive: 0xffb83c, emissiveIntensity: 0.79, roughness: 0.18, metalness: 0.45,
  });
  const matHollyRed = new THREE.MeshStandardMaterial({
    color: 0xb81020, roughness: 0.58, metalness: 0.04, side: THREE.DoubleSide,
  });
  const matHollyLeaf = new THREE.MeshStandardMaterial({
    color: 0x164a28, roughness: 0.66, metalness: 0.04, side: THREE.DoubleSide,
  });
  const ivoryWaxMat = new THREE.MeshStandardMaterial({
    color: 0xfcf0d8, emissive: 0xffa838, emissiveIntensity: 0.048, roughness: 0.48,
  });

  // ==========================================================================
  // Reflections are reserved for surfaces that can show them.
  for (const m of [matCastIron, matEbonyPiano, matBrass, matGoldMetal,
    matPearlGloss, matCrimsonGloss]) {
    m.envMap = cabinReflections;
    if (m.envMapIntensity > 1) m.envMapIntensity *= 0.49;
  }
  const hemiLight = new THREE.HemisphereLight(0xffe1c1, 0xb77855, 0.36);
  scene.add(hemiLight);

  function pool(hex, radius, decay, x, y, z) {
    const light = new THREE.PointLight(hex, 1, radius, decay);
    light.position.set(x, y, z);
    scene.add(light);
    return light;
  }
  const windowMoonRimLight = pool(0xb9c3d4, 5.9, 2.4, -1.78, 2.67, -3.56);
  const stoveFireLight = pool(0xff8434, 4.9, 2.4, 3.16, 0.81, 1.15);
  const leftPorchLight = pool(0xffb064, 4.8, 2.35, -3.1, 2.15, 0.12);
  const treeCoreLight = pool(0xffbb58, 4.15, 2.3, -0.75, 2.22, -1.28);
  const pianoBarLight = pool(0xffce8a, 2.40, 2.6, 1.18, 1.50, -0.1);
  pool(0xffad53, 2.25, 2.45, -0.6, 1.04, 2.09).intensity = 1.68;
  pool(0xffc17d, 3.57, 2.18, 3.47, 2.25, -2.08).intensity = 2.15;

  const terraceShadowSpot = new THREE.SpotLight(0xffcb8d, 1.9, 7, 0.84, 0.9, 2);
  terraceShadowSpot.position.set(-1.72, 3.91, 1.92);
  terraceShadowSpot.target.position.set(-0.25, 0.35, 1.72);
  terraceShadowSpot.castShadow = true;
  terraceShadowSpot.shadow.mapSize.set(768, 768);
  terraceShadowSpot.shadow.camera.near = 0.7;
  terraceShadowSpot.shadow.camera.far = 7;
  terraceShadowSpot.shadow.bias = -0.0005;
  terraceShadowSpot.shadow.normalBias = 0.015;
  terraceShadowSpot.shadow.radius = 3;
  scene.add(terraceShadowSpot, terraceShadowSpot.target);

  // Subtle Romantic Vintage Cinema Volumetric Light Shafts, Warm Wall-Wash Pools & Anamorphic Flares!
  const cinemaVolShafts = [];
  function addVolumetricShaft(x, y, z, w, h, rx, ry, rz, colorHex, baseOp) {
    const mat = new THREE.MeshBasicMaterial({
      map: volBeamTex, color: colorHex, transparent: true, opacity: baseOp,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.frustumCulled = false;
    scene.add(m);
    cinemaVolShafts.push({ mat, baseOp, phase: x * 1.1 + z * 0.7 });
    return m;
  }
  // 2 Delicate cool silver-blue moonlight shafts slanting inward through the frosted lakeside panes
  addVolumetricShaft(-2.45, 2.25, -2.65, 2.35, 3.65, -0.46, 0.24, -0.10, 0x8cc2ff, 0.068);
  addVolumetricShaft(-1.05, 2.15, -2.55, 2.10, 3.45, -0.44, -0.18, 0.08, 0x98caff, 0.055);
  // 3 Soft warm tungsten atmospheric glow cones drifting down beneath hanging lanterns & piano banker lamp
  addVolumetricShaft(-3.65, 2.25, -0.45, 1.65, 2.55, 0, 0.55, 0, 0xffb454, 0.072);
  addVolumetricShaft(2.05, 1.65, -0.35, 1.45, 2.05, 0, -0.42, 0, 0xffbe64, 0.062);
  addVolumetricShaft(1.62, 1.12, -0.58, 1.30, 1.50, 0.16, -0.54, 0, 0xffcf78, 0.065);

  // Soft warm tungsten bounce-wash halation pools kissing stone hearth, bar shelves & behind Christmas tree
  const bouncePools = [];
  function addBouncePool(x, y, z, sx, sy, colorHex, baseOp) {
    const mat = new THREE.SpriteMaterial({
      map: glowSpriteTex, color: colorHex, transparent: true, opacity: baseOp,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.set(sx, sy, 1);
    sp.frustumCulled = false;
    scene.add(sp);
    bouncePools.push({ mat, baseOp, phase: x * 1.4 + y });
    return sp;
  }
  addBouncePool(4.65, 1.75, 0.15, 4.4, 3.6, 0xff7b2c, 0.13);   // Warm firelight on the cedar planks
  addBouncePool(3.55, 2.15, -3.15, 4.6, 2.8, 0xffa842, 0.14);  // Warm golden tungsten wash across bar shelves
  addBouncePool(-0.72, 2.10, -2.75, 3.8, 4.2, 0xffb852, 0.11); // Soft warm aura cradling Christmas tree against blue window
  addBouncePool(-4.15, 2.15, -1.70, 3.2, 3.0, 0xff9c3c, 0.12); // Creamy warm spill from left backlit French window

  // Hair-Thin Champagne-Gold Anamorphic Vintage Cinema Lens Flares on Hero Highlights
  const cinemaFlares = [];
  function addAnamorphicFlare(x, y, z, sx, sy, colorHex, baseOp, band = "hi") {
    const mat = new THREE.SpriteMaterial({
      map: anamorphicFlareTex, color: colorHex, transparent: true, opacity: baseOp,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.set(sx, sy, 1);
    sp.frustumCulled = false;
    scene.add(sp);
    cinemaFlares.push({ sprite: sp, mat, sx, sy, baseOp, band, phase: x * 1.7 + y * 0.9 });
    return sp;
  }
  addAnamorphicFlare(-0.72, 3.86, -2.48, 2.95, 0.54, 0xffe4a0, 0.34, "hi");  // Bethlehem Star Topper optical streak
  addAnamorphicFlare(3.32, 0.72, 0.64, 2.40, 0.48, 0xff9244, 0.24, "lo");    // Roaring glass stove amber flare
  addAnamorphicFlare(-3.65, 3.64, -0.45, 1.65, 0.34, 0xffd284, 0.22, "mid"); // Hanging left porch lantern flare
  addAnamorphicFlare(1.36, 1.43, -0.51, 1.35, 0.28, 0xffe09a, 0.20, "mid");  // Brass piano banker lamp flare

  // Unified Fairy-Light / Lantern / Candle Halo Collector + Diamond Star-Glint Sparkle Collector!
  const haloEntries = [];
  function registerHalo(x, y, z, colorHex, baseAlpha, phase, speed = 2.6, band = "hi") {
    haloEntries.push({ x, y, z, col: new THREE.Color(colorHex), baseAlpha, phase, speed, band });
  }
  const sparkleEntries = [];
  function registerSparkle(x, y, z, colorHex, speed, phase, peak = 1.0) {
    sparkleEntries.push({ x, y, z, col: new THREE.Color(colorHex), speed, phase, peak });
  }
  const hangingLanterns = [];

  // Global Instanced Collectors for Garlands, Bows, Garland Bulbs, Candles & Florals
  const garlandDarkX = [], garlandBrightX = [], garlandBowX = [], garlandBulbX = [];
  const candleFlames = [];
  const floralPetalX = [], floralLeafX = [], floralBerryX = [], floralStems = [];

  function addGarlandSegment(p0, p1, sag, count, bowEvery = 9, bulbStep = 2, phaseOff = 0) {
    const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
    mid.y -= sag;
    const curve = new THREE.CatmullRomCurve3([p0, mid, p1]);
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const yaw = Math.atan2(dir.x, dir.z);
    for (let i = 0; i < count; i++) {
      const u = i / Math.max(1, count - 1);
      const pt = curve.getPoint(u);
      for (let t = 0; t < 2; t++) {
        const xf = {
          x: pt.x + (t - 0.5) * 0.05,
          y: pt.y + (t - 0.5) * 0.04,
          z: pt.z + (t === 0 ? 0.03 : -0.02),
          rx: 0.45 + t * 0.4,
          ry: yaw + (i * 0.8 + t * 1.4),
          rz: (t === 0 ? 0.6 : -0.6),
          s: 1.05,
        };
        if ((i + t) % 2 === 0) garlandDarkX.push(xf); else garlandBrightX.push(xf);
      }
      if (i % bulbStep === 0) {
        const bx = pt.x, by = pt.y - 0.02, bz = pt.z + 0.06;
        garlandBulbX.push({ x: bx, y: by, z: bz, phase: phaseOff + i * 0.65 });
        registerHalo(bx, by, bz, i % 6 === 0 ? 0xffc864 : 0xffe49e, 0.54, phaseOff + i * 0.65, 2.5, "hi");
        if (i % (bulbStep * 3) === 0) {
          registerSparkle(bx, by, bz + 0.02, i % 2 === 0 ? 0xfff4cc : 0xffd278, 2.4 + (i % 5) * 0.45, phaseOff + i * 1.1, 0.95);
        }
      }
      if (bowEvery > 0 && i > 1 && i < count - 2 && i % bowEvery === 0) {
        garlandBowX.push({ x: pt.x, y: pt.y - 0.03, z: pt.z + 0.09, ry: yaw + Math.PI / 2, s: 1.35 });
      }
    }
  }

  function addLantern(x, y, z, scale = 1.0, hanging = false, parent = scene) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(scale);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.035, 0.24), matCastIron);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.14, 4), matCastIron);
    cap.position.y = 0.42; cap.rotation.y = Math.PI / 4;
    const glassCore = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.30, 0.16), matLanternGlow);
    glassCore.position.y = 0.19;
    // 4 slim iron corner bars
    [[-0.10, -0.10], [0.10, -0.10], [-0.10, 0.10], [0.10, 0.10]].forEach(([px, pz]) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.34, 0.016), matCastIron);
      bar.position.set(px, 0.19, pz);
      g.add(bar);
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.008, 6, 12), matCastIron);
    ring.position.y = 0.52;
    g.add(base, cap, glassCore, ring);
    if (hanging) {
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.55, 6), matCastIron);
      chain.position.y = 0.80;
      g.add(chain);
      hangingLanterns.push({ group: g, phase: x * 1.7 + z * 0.9 });
    }
    if (hanging) {
      const iron = g.children.filter(part => part.material === matCastIron);
      const parts = iron.map(part => {
        part.updateMatrix();
        return part.geometry.clone().applyMatrix4(part.matrix);
      });
      g.remove(...iron);
      g.add(new THREE.Mesh(mergeBufferGeos(parts), matCastIron));
    }
    parent.add(g);
    const point = g.localToWorld(new THREE.Vector3(0, 0.19, 0.13));
    registerHalo(point.x, point.y, point.z, 0xffb84d, 0.86, x * 2.1 + z, 3.2, "lo");
    return g;
  }

  function addPillarCandle(x, y, z, radius, height, parent = scene) {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.04, height, 12), ivoryWaxMat);
    body.position.set(x, y + height / 2, z);
    const fl = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: flameSpriteTex, color: 0xffe69c, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    fl.position.set(x, y + height + 0.055, z);
    fl.scale.set(0.075, 0.125, 1);
    parent.add(body, fl);
    const wp = new THREE.Vector3(x, y + height + 0.055, z);
    if (parent !== scene) {
      parent.updateMatrixWorld(true);
      wp.applyMatrix4(parent.matrixWorld);
    }
    registerHalo(wp.x, wp.y, wp.z + 0.035, 0xffae52, 0.84, wp.x * 3.1 + wp.z, 5.4, "lo");
    candleFlames.push({ sprite: fl, phase: wp.x * 3.1 + wp.z * 1.7 });
  }

  function addPoinsettiaVase(x, y, z, scale = 1.0, parent = scene) {
    const pot = new THREE.Mesh(new THREE.LatheGeometry([
      [0,0],[.104,0],[.113,.014],[.105,.023],[.16,.082],[.166,.144],[.148,.175],
      [.092,.222],[.091,.244],[.103,.249],[.103,.264],[.081,.264],[.078,.188],[0,.154],
    ].map(p=>new THREE.Vector2(...p)),20),matCeramicStone);
    pot.position.set(x,y,z);
    pot.scale.setScalar(scale);
    parent.add(pot);
    function sprig(tipX,tipY,tipZ) {
      const start = y + .225*scale;
      const dx = tipX-x, dy = tipY-start, dz = tipZ-z;
      floralStems.push({
        x:x+dx/2, y:start+dy/2, z:z+dz/2, sx:scale, sy:Math.hypot(dx,dy,dz), sz:scale,
        order:"YXZ", ry:Math.atan2(dx,dz), rx:Math.atan2(Math.hypot(dx,dz),dy)
      });
    }
    const rnd = seeded(Math.round(Math.abs(x * 100 + z * 73)) + 11);
    // 14 radiating holly leaves
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rnd() * 0.2;
      const rad = (0.115 + rnd() * 0.079) * scale;
      const leaf = {
        x: x + Math.cos(a) * rad,
        y: y + (0.267 + rnd() * 0.092) * scale,
        z: z + Math.sin(a) * rad,
        order: "YXZ", ry: -a + Math.PI / 2, rx: 0.7 + rnd() * 0.5, s: scale * (1.02 + rnd() * 0.38),
      };
      floralLeafX.push(leaf);
      sprig(leaf.x,leaf.y,leaf.z);
    }
    // Clustered poinsettia petals and holly berries
    for (let c = 0; c < 4; c++) {
      const ca = (c / 4) * Math.PI * 2 + 0.3;
      const cx = x + (c === 0 ? 0 : Math.cos(ca) * 0.12 * scale);
      const cy = y + (c === 0 ? 0.36 : 0.30) * scale;
      const cz = z + (c === 0 ? 0 : Math.sin(ca) * 0.12 * scale);
      for (let p = 0; p < 6; p++) {
        const pa = (p / 6) * Math.PI * 2;
        floralPetalX.push({
          x: cx + Math.cos(pa) * 0.06 * scale,
          y: cy,
          z: cz + Math.sin(pa) * 0.06 * scale,
          order: "YXZ", ry: -pa + Math.PI / 2, rx: 1.15, s: scale * 0.85,
        });
      }
      floralBerryX.push({ x: cx, y: cy + 0.017 * scale, z: cz, s: scale });
      sprig(cx,cy+.017*scale,cz);
    }
    for (let b = 0; b < 8; b++) {
      const a = (b / 8) * Math.PI * 2 + 0.5;
      const bx = x+Math.cos(a)*.191*scale, bz = z+Math.sin(a)*.191*scale;
      const by = y+(.295+(b%2)*.065)*scale;
      floralBerryX.push({x:bx, y:by, z:bz, s:scale*.85});
      sprig(bx,by,bz);
    }
  }

  // ==========================================================================
  // 1. Twilight mountains, snow forest and frozen lake
  // ==========================================================================
  // A single curved backdrop for the distant mountains, village and lake.
  // Painting in a fixed coordinate system keeps its composition independent of DPR.
  const winterSky = makeCanvasTex(2048, (g) => {
    const random = seeded(85);
    const width = 4096, height = 2048, shore = 1310;
    const moonX = 1836, moonY = 665;
    g.scale(0.5, 0.5);
    function gradient(a, b, colors) {
      const gr = g.createLinearGradient(0, a, 0, b);
      colors.forEach((color, i) => gr.addColorStop(i / (colors.length - 1), color));
      return gr;
    }
    function haze(x, y, radius, color, aspect = 1) {
      g.save();
      g.translate(x, y);
      g.scale(1, aspect);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, radius);
      gr.addColorStop(0, color);
      gr.addColorStop(1, color.slice(0, 7) + "00");
      g.fillStyle = gr;
      g.fillRect(-radius, -radius, radius * 2, radius * 2);
      g.restore();
    }
    g.fillStyle = gradient(0, shore, ["#101327","#283951","#716778","#f1ab78"]);
    g.fillRect(0, 0, width, shore);
    haze(moonX, moonY, 490, "#ffe0b558");
    for (let i = 0; i < 1300; i++) {
      g.fillStyle = "rgba(255,241,216," + random() * 0.69 + ")";
      g.fillRect(random() * width, random() * shore, 2.7, 2.3);
    }
    for (let i = 0; i < 110; i++) {
      haze(random() * width, random() * shore, 85 + random() * 410, "#ffddc414", 0.08);
    }
    g.fillStyle = "#fff2c9";
    g.beginPath();
    g.arc(moonX, moonY, 46, 0, Math.PI * 2);
    g.fill();
    haze(moonX, moonY, 145, "#ffdeb4ac");

    function pine(x, y, size, color) {
      g.fillStyle = color;
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const v = (i + 1) / 11;
        const top = y - size * (1 - v);
        const r = size * (0.03 + v * 0.19) * (0.62 + random() * 0.44);
        g.moveTo(x - r, top);
        g.lineTo(x, top - size * (0.14 + 0.19 * v));
        g.lineTo(x + r * 0.87, top);
        g.lineTo(x, top - size * 0.04);
      }
      g.fill();
    }
    function ridge(level, rise, phase, top, bottom, forest) {
      const gr = gradient(shore - level - rise * 0.55, shore, [top, bottom]);
      let drift = 0;
      for (let x = 0; x < width; x += 2) {
        drift = 0.88 * drift + (random() - 0.5) * 12;
        const y = shore - level + drift + rise * (
          Math.sin(x * 0.005 + phase) * 0.25 + Math.sin(x * 0.012 + phase) * 0.09 +
          Math.sin(x * 0.025 + phase + 3.1) * 0.06 + Math.sin(x * 0.096 + phase) * 0.016);
        g.fillStyle = gr;
        g.fillRect(x, y, 2.2, shore - y + 2);
        if (forest) {
          if (x % 6 === 0) pine(x, y + 3, random() * 46 + 16, top);
        } else {
          g.fillStyle = "#ffe4d447";
          g.fillRect(x, y, 2.2, random() * 6 + (x % 38) * 0.4);
        }
      }
      haze(moonX, shore - level * 0.53, 1230, "#ffc79536", 0.14);
    }
    ridge(392, 370, 0.9, "#645f72", "#bd9e9b", false);
    ridge(252, 248, 6, "#3d485d", "#8d7c83", false);
    ridge(116, 129, 2.4, "#29364b", "#635160", true);
    ridge(49, 82, 1.1, "#17263a", "#2a2e45", true);

    // Ash-blue ice catches a diffuse image of the opposite bank. All of the
    // reflections, frost and shallow skate marks are part of this one texture.
    g.fillStyle = gradient(shore,height,["#cdbbb4","#9b9eae","#7484a0","#475672"]);
    g.fillRect(0,shore,width,height-shore);
    haze(moonX,shore+126,880,"#ffe0b875",0.47);
    const coast = x => 0.55*Math.cos(x*0.018)+0.31*Math.sin(x*0.044)+0.14*Math.cos(x*0.144);
    function snowBank(y, drift, front) {
      const edge = x => y+drift*coast(x) +
        (front ? 79*Math.cos(x*0.006-4.3)+118*Math.exp(-Math.pow((x-1870)/480,2)) : 0);
      g.beginPath();
      for(let x=0;x<=width;x+=6) g.lineTo(x,edge(x));
      if (front) {
        g.lineTo(width,height); g.lineTo(0,height);
      } else {
        for (let x=width; x>=0; x-=8) g.lineTo(x, y-23+coast(x+80)*16);
      }
      g.closePath();
      g.fillStyle = front ? gradient(y-70,y+225,["#cec4c4","#a4abba","#687790"]) : "#a99fa8";
      g.fill();
      g.strokeStyle=front?"#fff0ddcc":"#f1dac8bb";
      g.lineWidth=front?8:4;
      g.stroke();
      return edge;
    }
    function snowyFir(x,y,h,close) {
      g.save();
      g.translate(x,y);
      g.scale(h,h);
      g.fillStyle=close?"#192237":"#30394c";
      g.fillRect(-0.016,-1,0.032,1.026);
      for (let k=0;k<10;k++) {
        const level=(k+1)/11, r=0.035+(0.145+random()*0.058)*level;
        const v=level-1;
        for (const s of [-1,1]) {
          const d=s*r*(0.68+0.45*random());
          g.fillStyle = close ? (s>0?"#253346":"#304355") : "#3b4659";
          g.beginPath();
          g.moveTo(0,v-0.135);
          g.quadraticCurveTo(d*0.46,v-0.024,d,v+0.039);
          g.lineTo(d*0.65,v+0.026); g.lineTo(d*0.79,v+0.078);
          g.lineTo(0,v+0.036); g.fill();
          g.fillStyle = s<0 ? (close ? "#cdc2c3" : "#beb7c0") : (close ? "#9caabb" : "#78849a");
          g.beginPath();
          g.moveTo(0,v-0.126);
          g.quadraticCurveTo(d*0.6,v-0.021,d*0.96,v+0.036);
          g.quadraticCurveTo(d*0.97,v+0.058,d*0.56,v+0.006);
          g.quadraticCurveTo(d*0.36,v+0.023,0,v-0.052-random()*0.035);
          g.fill();
        }
      }
      g.restore();
    }
    for(let i=0;i<168;i++) {
      const x=random()*width;
      pine(x,shore-21,random()**2*137+52,"#242f44");
    }
    snowBank(shore-5,11,false);
    for(let i=0;i<84;i++) {
      const x=random()*width;
      snowyFir(x,shore-19+coast(x)*10,42+136*random(),false);
    }
    for(const [x,h] of [[1036,249],[1153,191],[1244,147],[1572,171],[1621,268],
      [1708,119],[2111,163],[2270,114],[2339,182],[2414,277]]) snowyFir(x,shore-13,h,false);
    for (const [x, scale] of [[1316,.6],[1403,.52],[1483,.37],[1810,.46],[1889,1],
      [1995,.48],[2060,.56],[2172,.36],[2210,.32],[2502,.53],[2680,.67],[2770,.37]]) {
      haze(x, shore, 168 * scale, "#ffae5659", 0.8);
      g.save();
      g.translate(x, shore - 6);
      g.scale(scale, scale);
      g.fillStyle = "#201b28";
      g.fillRect(-45, -44, 90, 44);
      g.fillRect(24, -76, 8, 42);
      g.beginPath();
      g.moveTo(-53, -39);
      g.lineTo(-6, -79);
      g.lineTo(56, -39);
      g.fill();
      g.strokeStyle = "#eed7c2";
      g.lineWidth = 6;
      g.stroke();
      for (let i = 0; i < 12; i++) {
        if (random() < 0.28) continue;
        const wx = (i % 6) * 14 - 38, wy = i < 6 ? -36 : -18;
        g.fillStyle = "#ffd486";
        g.fillRect(wx, wy, 7, 10);
        haze(wx, wy, 24, "#ffb448be");
      }
      g.fillStyle = "#ffed99";
      g.fillRect(-7, -62, 8, 13);
      haze(-4, -58, 41, "#ffb44699");
      g.restore();
      haze(x, shore, 114 * scale, "#ffad5297", 0.10);
    }

    g.save();
    g.translate(0,shore);
    g.scale(1,-1);
    g.globalAlpha=0.26;
    g.drawImage(g.canvas,0,(shore-252)/2,width/2,126,0,-252,width,252);
    g.restore();
    g.fillStyle=gradient(shore,shore+255,["#aec4ce04","#979eaf8c","#8993aaee"]);
    g.fillRect(0,shore,width,256);
    g.fillStyle=gradient(shore+255,height,["#8993aaee","#626d8a","#394861"]);
    g.fillRect(0,shore+255,width,height-shore-255);
    haze(moonX,shore+68,578,"#ffddb778",0.69);
    for(const x of [1316,1403,1483,1810,1889,1995,2060,2172,2210]) {
      haze(x,shore+26,31,"#ffbb5794",2.38);
      haze(x,shore+4,43,"#ffe4aaac",0.41);
    }

    // Wind-scoured drifts and branching seams embedded under the smooth surface.
    for(let k=0;k<310;k++) {
      const x=random()*width, y=shore+12+random()*545;
      const r=15+random()*131;
      g.fillStyle = k%4===1?"#485e8014":"#ffebdd25";
      g.beginPath();g.ellipse(x,y,r,1.6+random()*3,(random()-0.5)*0.17,0,Math.PI*2);g.fill();
    }
    function seam(x,y,dx,dy,n,w) {
      g.beginPath();
      g.moveTo(x,y);
      for(let k=0;k<n;k++) {
        x+=dx*(0.55+random()*0.9);
        y+=dy+(random()-0.5)*25;
        g.lineTo(x,y);
      }
      g.lineJoin="round";
      g.strokeStyle="#3c516b86";g.lineWidth=w+2;g.stroke();
      g.translate(0,1.9);g.strokeStyle="#f9f8f4af";g.lineWidth=w;g.stroke();g.translate(0,-1.9);
    }
    for(const [x,y,dir] of [[1420,1588,-1],[1924,1614,1],[1630,1422,-1],[2240,1481,1],[1778,1784,-1]]) {
      seam(x,y,dir*39,-10,12,2.6);
      seam(x,y,-dir*26,13,10,1.8);
      seam(x,y,dir*11,14,4,1);
    }
    for(const [x,y,r,a,b] of [[1550,1574,367,0.02,2.68],[1918,1582,253,2.3,5.6],[2120,1604,430,0.18,3.2]]) {
      for(const offset of [0,9]) {
        g.beginPath();g.ellipse(x,y,r+offset,0.27*(r+offset),-0.073,a,b);
        g.lineWidth=1.95;g.strokeStyle="#f7fbff84";g.stroke();
      }
    }
    const near = snowBank(1725,19,true);
    for(const [x,h] of [[747,647],[879,751],[973,405],[1077,267],[1190,132],[2322,355],[2418,548],[2600,780]]) {
      const y=near(x)+19;
      haze(x,y,h*0.33,"#45577385",0.12);
      snowyFir(x,y,h,true);
    }
    // Keep the moonlit snow below the luminance of the indoor lamps.
    g.fillStyle=gradient(shore-288,height,["#17213c00","#19244255","#1725473a"]);
    g.fillRect(0,shore-288,width,height-shore+288);
  }, { width: 2048, height: 1024, clamp: true });
  const vistaGeo = new THREE.CylinderGeometry(14, 14, 28, 64, 1, true, Math.PI - 2, 4);
  const vistaUV = vistaGeo.attributes.uv;
  for (let i = 0; i < vistaUV.count; i++) {
    vistaUV.setXY(i, 1.5 - 2 * vistaUV.getX(i), 2 * vistaUV.getY(i) - 0.5);
  }
  const vista = new THREE.Mesh(vistaGeo, new THREE.MeshBasicMaterial({
    map: winterSky, side: THREE.BackSide, fog: false, toneMapped: false,
  }));
  vista.position.set(-3, 3, -3.4);
  scene.add(vista);

  const SNOW_COUNT = 850;
  const snowPositions = new Float32Array(SNOW_COUNT * 3);
  const snowVel = new Float32Array(SNOW_COUNT * 3);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 20;
    snowPositions[i * 3 + 1] = Math.random() * 9.0;
    snowPositions[i * 3 + 2] = -4.2 - Math.random() * 14.5;
    snowVel[i * 3] = -0.18 - Math.random() * 0.45;
    snowVel[i * 3 + 1] = 0.42 + Math.random() * 0.88;
    snowVel[i * 3 + 2] = Math.random() * Math.PI * 2;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPositions, 3));
  const snowPoints = new THREE.Points(
    snowGeo,
    new THREE.PointsMaterial({
      map: glowSpriteTex, color: 0xeef6ff, size: 0.14, transparent: true, opacity: 0.86, depthWrite: false, blending: THREE.AdditiveBlending,
    })
  );
  snowPoints.frustumCulled = false;
  scene.add(snowPoints);

  // ==========================================================================
  // 2. ENCLOSED TIMBER CABIN SHELL, FULL BEAMED CEILING & GRAND LAKESIDE WINDOW
  // ==========================================================================
  function addBox(w, h, d, x, y, z, mat, parent = scene, { cast = false, recv = true } = {}) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = recv;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    parent.add(m);
    return m;
  }

  // Warm Wide-Plank Hardwood Floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(15.5, 13.0), matDeckFloor);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 2.35);
  floor.receiveShadow = true;
  floor.matrixAutoUpdate = false;
  floor.updateMatrix();
  scene.add(floor);

  // Fully Enclosed Continuous Timber Ceiling + Exposed Heavy Walnut Rafters (Zero coplanar Z-fighting!)
  addBox(12.6, 0.24, 13.6, 0.5, 5.18, 2.25, matWalnutBeam);
  const mainRafterX = [];
  for (let rz = -3.4; rz <= 7.8; rz += 1.60) {
    mainRafterX.push({ x: 0.45, y: 4.94, z: rz });
  }
  buildInstanced(new THREE.BoxGeometry(10.6, 0.22, 0.22), matWalnutBeam, mainRafterX, scene);

  // Side walls. The wall behind the camera belongs to the entryway batch.
  addBox(0.32, 5.10, 12.6, -4.76, 2.55, 2.25, matCedarWall);
  addBox(0.32, 5.10, 7.25, 5.65, 2.55, 4.925, matCedarWall); // Front-right continuation wall (z: +1.30 .. +8.55)

  // GRAND FLOOR-TO-CEILING ENCLOSED PANORAMIC LAKESIDE WINDOW WALL (z = -3.88, x in [-4.58, +1.35])
  addBox(5.68, 0.72, 0.28, -1.56, 0.36, -3.88, matCedarWall);
  addBox(5.68, 1.16, 0.28, -1.56, 4.52, -3.88, matCedarWall);
  addBox(0.36, 5.10, 0.36, -4.44, 2.55, -3.88, matWalnutBeam); // Left timber pier
  addBox(0.34, 5.10, 0.36, 1.32, 2.55, -3.88, matWalnutBeam);  // Right timber pier (x: +1.15 .. +1.49)

  // Panoramic Multi-Pane Timber Window Frame, Deep Sill & Interior Mullions
  const lakeWinG = new THREE.Group();
  lakeWinG.position.set(-1.56, 2.32, -3.86);
  scene.add(lakeWinG);
  [
    [5.66, 0.16, 0.34, 0, 1.56, 0.04],   // Top frame cornice
    [5.74, 0.14, 0.44, 0, -1.58, 0.10],  // Deep indoor wooden window sill
    [0.14, 3.16, 0.24, -2.76, 0, 0],     // Left outer jamb
    [0.14, 3.16, 0.24, 2.76, 0, 0],      // Right outer jamb
    [0.09, 3.12, 0.14, -1.38, 0, 0],     // Vertical mullion 1
    [0.09, 3.12, 0.14, 0.0, 0, 0],       // Vertical center mullion
    [0.09, 3.12, 0.14, 1.38, 0, 0],      // Vertical mullion 3
    [5.48, 0.08, 0.12, 0, 0.56, 0],      // Upper horizontal transom
    [5.48, 0.08, 0.12, 0, -0.52, 0],     // Lower horizontal transom
  ].forEach(([w, h, d, x, y, z]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matWalnutBeam);
    m.position.set(x, y, z);
    lakeWinG.add(m);
  });

  // Subtle Edge-Frosted Winter Glass Pane (crystal-clear center to view Snow Mountains & Mirror Lake!)
  const lakeGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(5.46, 3.06),
    new THREE.MeshStandardMaterial({
      color: 0xdcf0ff, alphaMap: windowFrostAlphaTex, transparent: true, opacity: 0.21, roughness: 0.16, metalness: 0.08, depthWrite: false,
    })
  );
  lakeGlass.position.z = 0.01;
  lakeWinG.add(lakeGlass);

  // Concealed amber ribbons. Bake the luminous core, the small bulbs and
  // their spill into one narrow quad per ledge instead of adding any lights.
  const trimLight = new THREE.MeshBasicMaterial({
    map:makeCanvasTex(512,(g,w,h)=>{
      const wash=g.createLinearGradient(0,0,0,h);
      wash.addColorStop(0,"#ff8e3100"); wash.addColorStop(.21,"#ff962991");
      wash.addColorStop(.24,"#ffdb8e"); wash.addColorStop(.285,"#ffb948d0");
      wash.addColorStop(.34,"#ff982a63"); wash.addColorStop(.6,"#ff812726");
      wash.addColorStop(1,"#ff702000"); g.fillStyle=wash; g.fillRect(0,0,w,h);
      g.shadowColor="#ffad36"; g.shadowBlur=9;
      for (let x=16;x<w;x+=32) dot(g,x,16,3.6,"#fff3bf");
      g.shadowBlur=0;
      const ends=g.createLinearGradient(0,0,w,0);
      ends.addColorStop(0,"transparent"); ends.addColorStop(.05,"white");
      ends.addColorStop(.95,"white"); ends.addColorStop(1,"transparent");
      g.globalCompositeOperation="destination-in"; g.fillStyle=ends; g.fillRect(0,0,w,h);
    },{height:64,clamp:true}),
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending
  });
  function addTrimLight(parent,x,y,z,width) {
    const light = new THREE.Mesh(new THREE.PlaneGeometry(width,.224),trimLight);
    light.position.set(x,y-.056,z);
    parent.add(light);
  }
  addTrimLight(lakeWinG,-1.33,-1.62,.326,2.58);

  // Indoor Sill Pillar Candles along the warm wooden lakeside window ledge
  addPillarCandle(-2.12, -1.50, 0.18, 0.046, 0.22, lakeWinG);
  addPillarCandle(-1.95, -1.50, 0.20, 0.038, 0.15, lakeWinG);
  addPillarCandle(-0.85, -1.50, 0.18, 0.044, 0.18, lakeWinG);
  addPillarCandle(1.92, -1.50, 0.18, 0.045, 0.20, lakeWinG);

  // Deep Crimson Velvet Tie-Back Drapes framing the Panoramic Window Sides (sealed warm indoor comfort!)
  const winDrapeX = [];
  [-1, 1].forEach((side) => {
    for (let fold = 0; fold < 4; fold++) {
      winDrapeX.push({ x: side * (2.56 + fold * 0.095), y: -0.04, z: 0.18 + (fold % 2) * 0.04, rz: side * -0.04 });
    }
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.024, 7, 16), matGoldMetal);
    tie.position.set(side * 2.68, -0.52, 0.22); tie.rotation.x = Math.PI / 2.2;
    lakeWinG.add(tie);
  });
  buildInstanced(new THREE.CylinderGeometry(0.085, 0.135, 3.32, 9), matCrimsonVelvet, winDrapeX, lakeWinG);

  // Lush Sparkling Pine Garland + Red Velvet Bows + Hanging Crystal Star Drops across Top Window Cornice!
  addGarlandSegment(new THREE.Vector3(-4.28, 3.92, -3.66), new THREE.Vector3(-1.56, 3.92, -3.66), 0.16, 18, 9, 2, 1.2);
  addGarlandSegment(new THREE.Vector3(-1.56, 3.92, -3.66), new THREE.Vector3(1.18, 3.92, -3.66), 0.16, 18, 9, 2, 3.8);
  // Hanging drops under the cornice and the uncovered sections of the beam.
  const crystalDropX = [];
  for (let i = 0; i < 9; i++) {
    const u = (i + 0.5) / 9;
    const cx = -4.05 + u * 5.05;
    const cy = 3.60 - Math.sin(u * Math.PI) * 0.12 - (i % 2) * 0.14;
    crystalDropX.push({ x: cx, y: cy, z: -3.58, s: 0.9 + (i % 2) * 0.25 });
    registerSparkle(cx, cy - 0.04, -3.54, i % 2 === 0 ? 0xfff8dc : 0xdcf2ff, 2.8 + (i % 4) * 0.65, i * 1.3, 1.15);
  }
  for (let i = 0; i < 5; i++) {
    if (i === 1) continue; // Keep the full marquee face clear.
    const cx = i === 2 ? 3.456 : 1.48 + i * .92;
    const cy = 2.94 - (i % 2) * 0.10;
    crystalDropX.push({ x: cx, y: cy, z: 1.04, s: 0.85 });
    registerSparkle(cx, cy - 0.04, 1.08, 0xffe8a6, 3.0 + (i % 3) * 0.55, i * 1.7 + 2.0, 1.10);
  }
  const crystalDropGeo = mergeBufferGeos([
    (() => { const s = new THREE.CylinderGeometry(0.004, 0.004, 0.22, 4); s.translate(0, 0.11, 0); return s; })(),
    (() => { const d = new THREE.OctahedronGeometry(0.048, 0); d.scale(0.85, 1.45, 0.85); d.translate(0, -0.02, 0); return d; })(),
  ]);
  buildInstanced(crystalDropGeo, matGoldMetal, crystalDropX, scene);

  // LEFT CHALET INTERIOR WALL, WARM BACKLIT FRENCH WINDOW, WREATH & HANGING LANTERNS
  // Backlit Warm Glowing Multi-Pane Cafe Window on Left Wall (z in [-3.1, -0.35], y in [0.92, 3.22])
  const leftWinG = new THREE.Group();
  leftWinG.position.set(-4.46, 2.08, -1.72);
  leftWinG.rotation.y = Math.PI / 2;
  scene.add(leftWinG);
  const leftGlowPane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.62, 2.24),
    new THREE.MeshBasicMaterial({ map: cafeWindowGlowTex })
  );
  leftWinG.add(leftGlowPane);
  // Window frame & mullions (staggered depths so corners & intersections never Z-fight!)
  [
    [2.88, 0.15, 0.20, 0, 1.18, 0.05], [2.94, 0.14, 0.34, 0, -1.16, 0.12],
    [0.15, 2.38, 0.16, -1.36, 0, 0.05], [0.15, 2.38, 0.16, 1.36, 0, 0.05],
    [0.065, 2.28, 0.09, -0.45, 0, 0.04], [0.065, 2.28, 0.09, 0.45, 0, 0.04],
    [2.64, 0.065, 0.07, 0, 0.38, 0.04], [2.64, 0.065, 0.07, 0, -0.38, 0.04],
  ].forEach(([w, h, d, x, y, z]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matWalnutBeam);
    m.position.set(x, y, z);
    leftWinG.add(m);
  });
  // Left window sill candles & small table lantern
  addPillarCandle(-0.62, -1.09, 0.18, 0.055, 0.24, leftWinG);
  addPillarCandle(-0.44, -1.09, 0.20, 0.045, 0.17, leftWinG);
  addLantern(0.68, -1.08, 0.18, 0.72, false, leftWinG);
  // Lush pine garland framing the top & sides of the Left Cafe Window!
  addGarlandSegment(new THREE.Vector3(-4.35, 3.36, -3.12), new THREE.Vector3(-4.35, 3.36, -0.32), 0.10, 22, 10, 2, 0.4);
  addGarlandSegment(new THREE.Vector3(-4.35, 3.32, -3.12), new THREE.Vector3(-4.35, 1.02, -3.12), 0.04, 15, 0, 2, 2.1);
  addGarlandSegment(new THREE.Vector3(-4.35, 3.32, -0.32), new THREE.Vector3(-4.35, 1.02, -0.32), 0.04, 15, 0, 2, 4.5);

  // Detailed Holiday Wreath mounted on Left Window
  const wreathG = new THREE.Group();
  wreathG.position.set(-4.34, 2.22, -1.68);
  wreathG.rotation.y = Math.PI / 2;
  scene.add(wreathG);
  const wTuftA = [], wTuftB = [], wBerries = [], wGold = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2, r = 0.44;
    const wx = Math.cos(a) * r, wy = Math.sin(a) * r;
    const xf = { x: wx, y: wy, z: 0.04, rx: 0.32, rz: a - Math.PI / 2 + (i % 2 === 0 ? 0.3 : -0.3), s: 1.05 };
    if (i % 2 === 0) wTuftA.push(xf); else wTuftB.push(xf);
    if (i % 3 === 0) wBerries.push({ x: wx, y: wy, z: 0.11 });
    if (i % 4 === 0) {
      wGold.push({ x: wx * 0.94, y: wy * 0.94, z: 0.10 });
      registerHalo(-4.24, 2.22 + wy * 0.94, -1.68 - wx * 0.94, 0xffe29a, 0.48, i * 0.9, 2.8, "hi");
      if (i % 8 === 0) {
        registerSparkle(-4.20, 2.22 + wy * 0.94, -1.68 - wx * 0.94, 0xfff6d2, 2.8 + (i % 3) * 0.6, i * 1.1, 1.05);
      }
    }
  }
  const tuftGeo = new THREE.ConeGeometry(0.088, 0.22, 6);
  buildInstanced(tuftGeo, matSpruce, wTuftA, wreathG);
  buildInstanced(tuftGeo, matSpruceBright, wTuftB, wreathG);
  buildInstanced(new THREE.SphereGeometry(0.032, 7, 7), matCrimsonGloss, wBerries, wreathG);
  buildInstanced(new THREE.SphereGeometry(0.034, 7, 7), matGoldMetal, wGold, wreathG);
  garlandBowX.push({ x: -4.24, y: 1.76, z: -1.68, ry: Math.PI / 2, s: 1.55 });

  // Left Covered Porch Sloping Timber Roof & Heavy Exposed Rafters (trimmed cleanly into -1.58 beam!)
  const leftRoof = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.20, 9.8), matWalnutBeam);
  leftRoof.position.set(-3.26, 4.44, 0.85);
  leftRoof.rotation.z = 0.28;
  leftRoof.matrixAutoUpdate = false; leftRoof.updateMatrix();
  scene.add(leftRoof);
  const leftRafterX = [];
  for (let rz = -3.4; rz <= 4.6; rz += 1.32) {
    leftRafterX.push({ x: -3.22, y: 4.26, z: rz, rz: 0.28 });
  }
  buildInstanced(new THREE.BoxGeometry(3.38, 0.24, 0.20), matWalnutBeam, leftRafterX, scene);
  // Heavy porch support beam along inner edge of left canopy
  addBox(0.26, 0.30, 9.8, -1.58, 4.86, 0.85, matWalnutBeam);
  // Two warm hanging wrought-iron glass lanterns under the left porch eaves!
  addLantern(-3.65, 3.45, -0.45, 0.95, true);
  addLantern(-4.15, 2.95, 1.95, 1.05, true);

  // ==========================================================================
  // 3. RIGHT TIMBER GABLE JAZZ PAVILION + BACKLIT BAR + CAST-IRON STOVE!
  // ==========================================================================
  const pavG = new THREE.Group();
  scene.add(pavG);

  // Interior Pitched Timber Gable Canopy (clean non-overlapping slopes tucked inside ridge cap — zero Z-fighting!)
  const pavLeftSlope = new THREE.Mesh(new THREE.BoxGeometry(2.60, 0.14, 5.00), matWalnutBeam);
  pavLeftSlope.position.set(2.21, 3.88, -1.35);
  pavLeftSlope.rotation.z = 0.44;
  const pavRightSlope = new THREE.Mesh(new THREE.BoxGeometry(2.60, 0.14, 5.00), matWalnutBeam);
  pavRightSlope.position.set(4.69, 3.88, -1.35);
  pavRightSlope.rotation.z = -0.44;
  const pavRidgeCap = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.24, 5.10), matWalnutBeam);
  pavRidgeCap.position.set(3.45, 4.50, -1.35);
  pavG.add(pavLeftSlope, pavRightSlope, pavRidgeCap);
  // Cast-iron ceiling flue collar plate where stovepipe exits neatly into enclosed ceiling
  const flueCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.12, 16), matCastIron);
  flueCollar.position.set(3.52, 4.34, 0.27);
  pavG.add(flueCollar);

  // Triangular Timber Gable Pediment (offset back to z=0.80 so front king-post & struts never Z-fight!)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-2.32, 0); gableShape.lineTo(0, 1.12); gableShape.lineTo(2.32, 0); gableShape.closePath();
  const gablePanel = new THREE.Mesh(new THREE.ExtrudeGeometry(gableShape, { depth: 0.10, bevelEnabled: false }), matCedarWall);
  gablePanel.position.set(3.45, 3.26, 0.80);
  pavG.add(gablePanel);
  // Decorative timber king-post & struts cleanly in front of gable face (z=1.00)
  addBox(4.85, 0.18, 0.18, 3.45, 3.24, 1.00, matWalnutBeam, pavG);
  addBox(0.14, 1.06, 0.14, 3.45, 3.84, 0.99, matWalnutBeam, pavG);
  const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.82, 0.12), matWalnutBeam);
  strutL.position.set(2.95, 3.65, 0.98); strutL.rotation.z = -0.58;
  const strutR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.82, 0.12), matWalnutBeam);
  strutR.position.set(3.95, 3.65, 0.98); strutR.rotation.z = 0.58;
  pavG.add(strutL, strutR);

  // Corner support posts and side beams
  buildInstanced(new THREE.BoxGeometry(0.22, 3.30, 0.22), matWalnutBeam, [
    { x: 1.25, y: 1.65, z: -2.05 }, { x: 5.42, y: 1.65, z: 0.96 },
    { x: 1.25, y: 1.65, z: -3.54 }, { x: 5.42, y: 1.65, z: -3.54 },
  ], pavG);
  addBox(0.22, 0.24, 3.25, 1.25, 3.22, -0.55, matWalnutBeam, pavG); // Cantilever side beam
  const cantBrace = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, 0.14), matWalnutBeam);
  cantBrace.position.set(1.25, 2.86, -1.68); cantBrace.rotation.x = 0.78;
  pavG.add(cantBrace);
  // Cedar planks continue past the stove. The walnut rails and baseboard
  // meet the same timber uprights as the rest of the room.
  addBox(.32,5.10,5.28,5.65,2.55,-1.34,matCedarWall,pavG);
  addBox(.22,5.10,.24,5.48,2.55,1.30,matWalnutBeam,pavG);
  for (const [y,h] of [[.105,.21],[1.014,.086],[3.193,.185]]) {
    addBox(.074,h,5.02,5.462,y,-1.17,matWalnutBeam,pavG);
  }
  addBox(4.20, 5.10, 0.28, 3.50, 2.55, -3.76, matCedarWall, pavG);  // Right back wall (x: +1.40 .. +5.60, clean non-coplanar seal to piers!)

  // Chase the edge lamps and let a soft gold reflection pass across the
  // lettering every two bars. Dark enamel stays dark even on a bell accent.
  const marquee = new THREE.Vector2();
  const sweepsPerSecond = (window.SONG_DATA?.meta.bpm || 132)/(8*60);
  const signMaterial = new THREE.MeshBasicMaterial({map:jazzSignTex});
  signMaterial.onBeforeCompile = shader => {
    shader.uniforms.marquee = {value:marquee};
    shader.fragmentShader = "uniform vec2 marquee;\n"+shader.fragmentShader.replace("#include <map_fragment>",
      `#include <map_fragment>
       float edge = smoothstep(.26,.32,abs(vUv.y-.5));
       float gold = smoothstep(.16,.78,diffuseColor.r);
       float x = vUv.x + .08*(vUv.y-.5);
       float sheen = 1.-smoothstep(.0,.16,abs(x-(marquee.x*1.44-.22)));
       float chase = .5+.5*cos(39.*vUv.x+PI*step(.5,vUv.y)-8.*PI*marquee.x);
       float gain = mix(.93 + 1.5*sheen, .48 + 1.65*chase*chase, edge);
       diffuseColor.rgb *= mix(.84, gain + marquee.y, gold);
       diffuseColor.rgb += vec3(.22,.32,.49)*sheen*gold;`);
  };
  const signFrame = new THREE.Mesh(new THREE.BoxGeometry(1.52,.38,.09),matWalnutBeam);
  signFrame.position.set(2.58,2.98,.98);
  const signFace = new THREE.Mesh(new THREE.PlaneGeometry(1.42,.32),signMaterial);
  signFace.position.set(2.58,2.98,1.032);
  pavG.add(signFrame,signFace);
  for (const side of [-1,1]) {
    const x = 2.58+side*.614;
    registerHalo(x,2.98,1.046,0xffb251,.5,side,2.3,"mid");
    registerSparkle(x,2.98,1.052,0xffecaf,3.1,side*1.5,1.65);
    registerSparkle(2.58+side*.29,2.98+side*.124,1.052,0xffe9bd,2.7,side*1.3,1.35);
  }

  // Lush Glowing Pine Garlands & Red Velvet Bows tracing BOTH Gable Roof Eaves + Header Beam!
  addGarlandSegment(new THREE.Vector3(1.05, 3.30, 1.12), new THREE.Vector3(3.45, 4.46, 1.12), 0.05, 22, 10, 2, 0.7);
  addGarlandSegment(new THREE.Vector3(3.45, 4.46, 1.12), new THREE.Vector3(5.85, 3.30, 1.12), 0.05, 22, 10, 2, 2.5);
  addGarlandSegment(new THREE.Vector3(1.20, 3.16, 1.06), new THREE.Vector3(1.655, 3.205, 1.06), 0.052, 8, 4, 2, 4.1);
  addGarlandSegment(new THREE.Vector3(3.47, 3.18, 1.06), new THREE.Vector3(5.52, 3.16, 1.06), 0.08, 16, 8, 2, 5.2);

  // 3 Warm Hanging Pavilion Lanterns under the roof
  addLantern(1.96, 2.63, -0.35, 0.72, true, pavG);
  addLantern(4.15, 2.717, -1.85, 0.72, true, pavG);
  addLantern(4.95, 2.42, -0.35, 0.72, true, pavG);

  // Mulled wine service. The glass positions also anchor the steam sprites.
  const barContacts = [];
  const barTop = 1.0975;
  const servings = [{x:3.472,z:-2.37,side:-1},{x:3.798,z:-2.501,side:1}];
  const clockNeedle = new THREE.Mesh(
    new THREE.BoxGeometry(.005,.307,.005).translate(0,.088,0),
    new THREE.MeshBasicMaterial({color:0x9c201e})
  );
  function furnishBar() {
    const parts = new Map();
    const ceramic = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: .23, metalness: .06, envMap: cabinReflections, envMapIntensity: .96
    });
    const metal = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: .26, metalness: .69, envMap: cabinReflections, envMapIntensity: 1.38
    });
    const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .86 });
    const glass = new THREE.MeshStandardMaterial({
      vertexColors: true, transparent: true, depthWrite: false, opacity: .21, roughness: .1,
      envMap: cabinReflections, envMapIntensity: 1.42
    });
    const paper = new THREE.MeshStandardMaterial({map: barLabelTex, roughness: .65});
    const cream = 0xffefce, red = 0xc43631, gold = 0xf5bd66;
    const wood = 0x8b4b2e, black = 0x302020, crystal = 0xc8e6eb;
    // Share a draw per finish across all the crockery, fruit and glass.
    function part(geo, color, x, y, z, mat = ceramic) {
      geo.translate(x,y,z);
      if (mat.vertexColors && !geo.attributes.color) {
        const rgb = new Float32Array(3 * geo.attributes.position.count);
        const base = new THREE.Color(color);
        for (let i=0;i<rgb.length;i+=3) base.toArray(rgb,i);
        geo.setAttribute("color", new THREE.BufferAttribute(rgb,3));
      }
      if (!parts.has(mat)) parts.set(mat, []);
      parts.get(mat).push(geo);
    }
    function turned(x,y,z,profile,color,mat,segments = 16) {
      const pts = profile.map(pair => new THREE.Vector2(...pair));
      part(new THREE.LatheGeometry(pts,segments),color,x,y,z,mat);
    }
    function rim(x,y,z,r,h,color = gold,mat = metal) {
      part(new THREE.CylinderGeometry(r,r,h,16,1,true),color,x,y,z,mat);
    }
    function disk(x,y,z,r,h,color,mat) {
      part(new THREE.CylinderGeometry(r,r,h,18),color,x,y,z,mat);
    }
    function bead(x,y,z,r,color,mat,sy = 1) {
      part(new THREE.SphereGeometry(r,10,6).scale(1,sy,1),color,x,y,z,mat);
    }
    function bend(x,y,z,pts,r,color,mat) {
      const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
      part(new THREE.TubeGeometry(curve,12,r,6,false),color,x,y,z,mat);
    }
    function shade(x,y,z,r,depth = r) {
      barContacts.push([x,z,r*3.7,depth*3.7,0,y+.001]);
    }
    function label(x,y,z,r,h,id,angle = 0) {
      const geo = new THREE.CylinderGeometry(r,r,h,20,1,true,Math.PI+angle);
      const uv = geo.attributes.uv;
      for (let i=0;i<uv.count;i++) uv.setY(i, (3-id+.025+uv.getY(i)*.95)/4);
      part(geo,0xffffff,x,y,z,paper);
    }

    addBox(3.75,1.04,.62,3.55,.52,-2.55,matCedarWall,pavG,{cast:true});
    const counterOak = deckFloorTex.clone();
    counterOak.repeat.set(.744,.142);
    counterOak.offset.set(.087,.248);
    addBox(3.92,.075,.78,3.55,1.06,-2.50,
      new THREE.MeshStandardMaterial({map:counterOak, color:0xeac59a, roughness:.43}),pavG);
    const strip = new THREE.MeshBasicMaterial({color: 0xffc06a});
    addBox(3.65,.021,.028,3.55,1.011,-2.225,strip,pavG);
    addBox(3.89,.007,.008,3.55,1.075,-2.108,matBrass,pavG);
    // One narrow rail, with space between the bottles and the hanging stems.
    const top = 2.157;
    addBox(2.49,.068,.354,3.967,top-.034,-3.436,matWalnutBeam,pavG);
    addBox(2.45,.008,.012,3.967,top-.025,-3.256,matBrass,pavG);
    addBox(2.31,.013,.02,3.967,top-.073,-3.421,strip,pavG);
    for (const x of [2.88,5.05]) {
      addBox(.026,.205,.043,x,top-.165,-3.591,matBrass,pavG);
      part(new THREE.BoxGeometry(.02,.021,.242).rotateX(-.64),gold,x,top-.148,-3.476,metal);
    }
    // One soft pool of indirect light across the slats, painted at load time.
    const wallShade = makeCanvasTex(512,(g,w,h)=>{
      const grad = g.createLinearGradient(0,0,0,h);
      grad.addColorStop(0,"#1c0600b0"); grad.addColorStop(.1,"#ffba5a68");
      grad.addColorStop(.39,"#ff8b2e29"); grad.addColorStop(1,"#ee621300");
      g.fillStyle = grad; g.fillRect(0,0,w,h);
      const fade = g.createLinearGradient(0,0,w,0);
      fade.addColorStop(0,"transparent"); fade.addColorStop(.16,"white");
      fade.addColorStop(.84,"white"); fade.addColorStop(1,"transparent");
      g.globalCompositeOperation = "destination-in";
      g.fillStyle = fade; g.fillRect(0,0,w,h);
    }, {height:128,clamp:true});
    const wash = new THREE.Mesh(new THREE.PlaneGeometry(2.84,.845),
      new THREE.MeshBasicMaterial({map:wallShade,transparent:true,depthWrite:false}));
    wash.position.set(3.958,top-.47,-3.616); pavG.add(wash);
    addBox(.866,1.067,.075,2.102,2.029,-3.563,matWalnutBeam,pavG);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(.802,1.003),
      new THREE.MeshBasicMaterial({map:chalkMenuTex,color:0xf9dcb4}));
    board.position.set(2.102,2.029,-3.52); pavG.add(board);

    // A gilt railway dial for the drummer's one-bar interlude.
    const wallX = 5.39, clockY = 2.075, clockZ = -.494;
    part(new THREE.CylinderGeometry(.335,.335,.118,48).rotateZ(Math.PI/2),wood,wallX+.031,clockY,clockZ,matte);
    part(new THREE.TorusGeometry(.293,.016,8,48).rotateY(-Math.PI/2),gold,wallX-.03,clockY,clockZ,metal);
    const dial = makeCanvasTex(512,g=>{
      const parchment=g.createRadialGradient(250,236,24,256,256,254);
      parchment.addColorStop(0,"#fff2cc"); parchment.addColorStop(.79,"#ffe8af");
      parchment.addColorStop(1,"#b2703e");
      g.fillStyle=parchment; g.fillRect(0,0,512,512);
      g.translate(256,256);
      for (const r of [135,142,203,224]) {
        g.strokeStyle="#946028"; g.lineWidth=r===135?3:1.8;
        g.beginPath(); g.arc(0,0,r,0,2*Math.PI); g.stroke();
      }
      const hours=["XII","I","II","III","IV","V","VI","VII","VIII","IX","X","XI"];
      g.font="bold 38px Georgia,serif"; g.textAlign="center"; g.textBaseline="middle";
      g.fillStyle="#38251a";
      for (let i=0;i<60;i++) {
        if (i%5===0) {
          g.fillText(hours[i/5],0,-171,76);
          g.fillRect(-3,-223,6,19);
        } else g.fillRect(-1.6,-223,3.2,11);
        g.rotate(Math.PI/30);
      }
      for (const [angle,length] of [[-.99,134],[.78,192]]) {
        g.save(); g.rotate(angle); g.scale(1,length/180);
        stitch(g,"M0 -180L11 -138L5 -114L8 22L0 44L-8 22L-5 -114L-11 -138Z","#291f1c");
        dot(g,0,-134,5,"#dfad64"); g.restore();
      }
    },{clamp:true});
    const ivoryDial = new THREE.MeshStandardMaterial({map:dial,roughness:.74});
    part(new THREE.CircleGeometry(.291,48).rotateY(-Math.PI/2),cream,wallX-.031,clockY,clockZ,ivoryDial);
    bead(wallX-.058,clockY,clockZ,.017,gold,metal);
    clockNeedle.position.set(wallX-.049,clockY,clockZ);
    pavG.add(clockNeedle);

    function bottle(x,y,z,id,r,h,tint,angle = 0) {
      const shoulder = id === 1 ? .71 : id === 2 ? .55 : .62;
      const neck = id === 1 ? .44 : .34;
      const foil = [0xc82a3a,gold,0xc2893a,0x92112b][id];
      const profile = [[0,0],[.9,0],[1,.033],[1,shoulder-.08],[.96,shoulder],
        [neck+.11,shoulder+.10],[neck,shoulder+.13],[neck,.93],[neck+.06,.94],[neck+.06,.99],[0,.99]];
      turned(x,y,z,profile.map(([a,b]) => [a*r,b*h]),tint,ceramic,20);
      label(x,y+h*.32,z,r+.0013,h*.285,id,angle);
      turned(x,y+.075*h,z,[[r+.001,-.002],[r+.001,.002]],gold,metal,20);
      disk(x,y+h*.988,z,r*(neck+.12),h*.058,foil,metal);
      if (id === 1) disk(x,y+h*1.04,z,r*.51,.022,wood,matte);
      else rim(x,y+h*.90,z,r*(neck+.02),h*(id===0 || id===3 ? .114 : .04),foil);
      shade(x,y,z,r);
    }
    function saucer(x,y,z,r) {
      turned(x,y,z,[[0,0],[r*.62,0],[r,.028],[r,.034],[r*.66,.013],[0,.013]],cream);
      rim(x,y+.03,z,r+.001,.005);
    }

    bottle(2.972,top,-3.467,0,.064,.396,0x234637,.18);
    bottle(3.15,top,-3.405,1,.076,.316,0x9c4b1f,-.16);
    bottle(4.465,top,-3.428,2,.061,.361,0x6b883c,-.22);

    // A trailing plant softens the straight shelf edges.
    const potX = 4.906;
    turned(potX,top,-3.431,[[0,0],[.092,0],[.119,.163],[.132,.163],[.132,.189],[0,.189]],0xc66b44,matte);
    rim(potX,top+.145,-3.431,.118,.014,cream,ceramic);
    disk(potX,top+.19,-3.431,.112,.006,black,matte);
    shade(potX,top,-3.431,.091);
    const greens = [0x497439,0x79a851,0x295740];
    for (let i=0;i<15;i++) {
      const a = i*2.4;
      part(new THREE.SphereGeometry(1,7,4).scale(.048,.125,.023).rotateZ(.36+i%5*.276).rotateY(a),
        greens[i%3],potX-.089*Math.cos(a),top+.274-i%5*.014,-3.43+.095*Math.sin(a),matte);
    }
    for (const [x,n] of [[5.105,6],[4.91,4]]) {
      bend(x,top,-3.44,[[0,.20,0],[-.021,.24,.161],[.018,.122,.224],[0,-n*.06+.09,.242]],.005,greens[0],matte);
      for (let i=0;i<n;i++) {
        const side = i%2 ? -1 : 1;
        part(new THREE.SphereGeometry(1,7,4).scale(.036,.062,.014).rotateZ(side*.78),
          greens[(i+1)%3],x+side*.032,top+.134-i*.06,-3.189,matte);
      }
    }

    // Stemware suspended by the feet. Only the bowl uses transparent glass.
    for (const x of [4.338,4.562]) {
      for (const side of [-1,1]) part(new THREE.BoxGeometry(.026,.038,.281),gold,x+side*.046,top-.078,-3.444,metal);
      disk(x,top-.104,-3.43,.065,.009,crystal);
      disk(x,top-.161,-3.43,.007,.111,crystal);
      turned(x,top-.358,-3.43,[[.057,0],[.079,.078],[.07,.118],[.042,.14],[.009,.154]],crystal,glass);
      rim(x,top-.354,-3.43,.059,.005,crystal);
      bend(x,top-.358,-3.43,[[-.045,.023,.05],[-.051,.079,.061],[-.045,.114,.056],[-.031,.13,.052]],.0036,0xfffae9,metal);
    }

    // The cells in the dried orange become visible in the close travelling shot.
    const citrus = new THREE.MeshStandardMaterial({roughness:.56, map:makeCanvasTex(256,(g)=>{
      const rand = seeded(1842);
      dot(g,128,128,132,"#d1600c");
      dot(g,128,128,121,"#ffc05b");
      dot(g,128,128,115,"#ffe2a1");
      g.translate(128,128);
      for(let i=0;i<10;i++) {
        g.rotate(Math.PI/5);
        const end=101+rand()*7;
        g.fillStyle = i%2 ? "#eb730c" : "#fc9315";
        g.beginPath(); g.moveTo(10,0);
        g.lineTo(end-6,-30); g.quadraticCurveTo(end+5,0,end-5,30); g.fill();
        for(let j=0;j<80;j++) {
          g.save(); g.rotate((rand()-.5)*.53);
          g.fillStyle = j%3 ? "#ffd67b86" : "#9c29073d";
          g.beginPath(); g.ellipse(22+rand()*72,0,3+rand()*7,1.6,rand()*.3,0,2*Math.PI); g.fill();
          g.restore();
        }
      }
      dot(g,0,0,12,"#ffda8e");
    },{clamp:true})});
    function orange(x,y,z,r,angle,twist) {
      part(new THREE.CylinderGeometry(r,r,.014,32).rotateX(Math.PI/2).rotateY(angle),0xcc590d,x,y,z,matte);
      for (const side of [-1,1]) {
        const face = new THREE.CircleGeometry(r,32).rotateZ(twist);
        if (side<0) face.rotateY(Math.PI);
        part(face.translate(0,0,side*.0076).rotateY(angle),0xffffff,x,y,z,citrus);
      }
    }
    // One slim slice of spiced chocolate cake on a dessert plate.
    const y = barTop, cakeX = 2.49, cakeZ = -2.381;
    saucer(cakeX,y,cakeZ,.137);
    shade(cakeX,y,cakeZ,.105);
    const wedge = new THREE.Shape();
    wedge.moveTo(-.09,.01); wedge.lineTo(.061,-.068);
    wedge.quadraticCurveTo(.099,-.013,.077,.058); wedge.closePath();
    let layerY = y+.014;
    for (const [h,tint] of [[.029,0x702c17],[.009,cream],[.028,0x702c17],[.013,0x4d1b13]]) {
      const layer = new THREE.ExtrudeGeometry(wedge,{depth:h,bevelEnabled:false,curveSegments:4});
      part(layer.rotateX(-Math.PI/2),tint,cakeX,layerY,cakeZ,matte);
      layerY += h;
    }
    bead(cakeX+.033,layerY+.009,cakeZ,.029,cream,matte,.5);
    bead(cakeX+.033,layerY+.031,cakeZ,.021,red);

    // A dark serving board with a thin brass lip. Group the bottle and both
    // servings together, leaving clear counter space on either side.
    const boardX = 3.49, boardZ = -2.478;
    const trayGrain = cedarTimberTex.clone();
    trayGrain.repeat.set(.516,.10);
    trayGrain.offset.set(.16,.39);
    const trayFinish = new THREE.MeshStandardMaterial({map:trayGrain,roughness:.48});
    part(new THREE.CylinderGeometry(1,1,.027,36).scale(.552,1,.27),0xffffff,boardX,y+.0135,boardZ,trayFinish);
    part(new THREE.CylinderGeometry(1,1,.008,36,1,true).scale(.554,1,.272),gold,boardX,y+.021,boardZ,metal);
    shade(boardX,y,boardZ,.422,.206);
    bottle(3.142,y+.027,-2.508,3,.081,.478,0x293d31,-.07);
    // Vary the colour with depth. Darken the meniscus and keep the base
    // translucent-looking without a screen-space transmission pass.
    const wine = new THREE.MeshStandardMaterial({
      vertexColors:true,emissive:0x350008,roughness:.24,envMap:cabinReflections,envMapIntensity:.23
    });
    const wineProfile = [
      [.027,.067,0x65000c],[.071,.078,0xd7051a],[.104,.125,0xb90017],
      [.109,.183,0x850018],[.101,.24,0x610016],[.101,.25,0xa20a22],
      [.095,.248,0x780319],[0,.248,0x500110]
    ];
    const liquid = new THREE.LatheGeometry(wineProfile.map(([r,h])=>new THREE.Vector2(r,h)),32);
    const tint = new Float32Array(liquid.attributes.position.count*3);
    for(let i=0;i<liquid.attributes.position.count;i++) {
      _tmpCol.setHex(wineProfile[i%wineProfile.length][2]).toArray(tint,i*3);
    }
    liquid.setAttribute("color",new THREE.BufferAttribute(tint,3));
    for (const {x,z,side} of servings) {
      const base = y+.027;
      turned(x,base,z,[[0,0],[.087,0],[.086,.011],[.038,.022],[.026,.038],
        [.027,.056],[.077,.07],[.111,.119],[.116,.185],[.105,.276],[.111,.297]],
        0x976052,glass,32);
      // A brass collar joins the bowl to the foot, even when the clear
      // stem would otherwise disappear against the dark serving board.
      turned(x,base,z,[[.054,.014],[.03,.021],[.017,.032],[.016,.046],
        [.028,.055],[.043,.063],[.042,.068]],0xe6ad5e,metal,28);
      part(liquid.clone(),0xffffff,x,base,z,wine);
      for(const [h,r] of [[.297,.111],[.006,.086]]) {
        part(new THREE.TorusGeometry(r,.0021,5,36).rotateX(Math.PI/2),gold,x,base+h,z,metal);
      }
      // A thin reflected arc picks up the shelf light on the surface.
      part(new THREE.TorusGeometry(.093,.0016,4,26,1.51).rotateX(-Math.PI/2).rotateY(.63),
        0xf8865b,x,base+.25,z,metal);
      bend(x,base,z,[[side*.102,.25,0],[side*.177,.235,0],[side*.173,.16,0],[side*.104,.122,0]],
        .013,crystal,glass);
      bend(x,base,z,[[side*.126,.258,.01],[side*.177,.237,.01],[side*.18,.194,.01]],.0032,cream,metal);
      bend(x,base,z,[[-.07,.091,.04],[-.093,.133,.06],[-.093,.206,.059],[-.087,.256,.059]],
        .0038,cream,metal);
      bend(x,base,z,[[.086,.122,.064],[.093,.17,.064],[.09,.219,.059]],.0028,cream,metal);
      // The dried citrus wheel straddles the rim. A rolled cinnamon quill
      // and a few rosemary needles break the silhouette above the steam.
      orange(x-.077,base+.29,z+.092,side<0 ? .060 : .054,side<0 ? -.51 : -.33,side*.2);
      const tilt = side<0 ? -.27 : -.435;
      const length = side<0 ? .182 : .148;
      const stick = new THREE.CylinderGeometry(.01,.011,length,12).rotateZ(tilt);
      part(stick,0x88401f,x+.05,base+.311,z-.021,matte);
      part(new THREE.CylinderGeometry(.002,.002,length,6).rotateZ(tilt),0xbd6430,x+.047,base+.311,z-.012,matte);
      part(new THREE.CylinderGeometry(.005,.005,.002,10).rotateZ(tilt),black,
        x+.05-length*.5*Math.sin(tilt),base+.311+length*.5*Math.cos(tilt),z-.021,matte);
      part(new THREE.CylinderGeometry(.002,.003,.12,5).rotateZ(.26),0x617c36,x+.01,base+.31,z-.068,matte);
      for (let i=0;i<9;i++) {
        const dir = i%2 ? 1 : -1;
        part(new THREE.ConeGeometry(.007,.057,4).rotateZ(dir*.48+.26),
          i%3 ? 0x497038 : 0x749c4f,x+.017-i*.002-dir*.011,base+.292+i*.009,z-.068,matte);
      }
      shade(x,base,z,.091);
    }
    disk(4.549,y+.012,-2.555,.086,.024,gold,metal);
    addPillarCandle(4.549,y+.024,-2.555,.056,.185,pavG);
    shade(4.549,y,-2.555,.092);

    for (const [mat,geometries] of parts) {
      const mesh = new THREE.Mesh(mergeBufferGeos(geometries),mat);
      if (mat === glass) mesh.renderOrder = 1;
      mesh.matrixAutoUpdate = false;
      pavG.add(mesh);
    }
  }
  furnishBar();

  // Tartan bar stools
  const stoolPlaidMat = new THREE.MeshStandardMaterial({ map: plaidTex, roughness: 0.86 });
  [3.42, 4.35].forEach((sx) => {
    const stool = new THREE.Group();
    stool.position.set(sx, 0, -1.86);
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.08, 16), stoolPlaidMat);
    seat.position.y = 0.72;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.014, 6, 16), matCastIron);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.26;
    stool.add(seat, ring);
    for (let l = 0; l < 4; l++) {
      const a = (l / 4) * Math.PI * 2 + 0.4;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.70, 6), matWalnutBeam);
      leg.position.set(Math.cos(a) * 0.14, 0.35, Math.sin(a) * 0.14);
      stool.add(leg);
    }
    pavG.add(stool);
  });

  // ==========================================================================
  // 4. ROARING BLACK CAST-IRON GLASS WOOD-BURNING FIREPLACE STOVE (Right Hero!)
  // ==========================================================================
  const stoveG = new THREE.Group();
  stoveG.position.set(3.52, 0, 0.32);
  stoveG.rotation.y = -0.44;
  scene.add(stoveG);

  // Protective Slate Hearth Pad under Stove
  const hearthPad = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.06, 1.24), matStone);
  hearthPad.position.set(0, 0.03, 0.04); hearthPad.receiveShadow = true;
  stoveG.add(hearthPad);

  // Cast-Iron Legs & Stepped Base Pedestal
  const stoveBase = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.12, 0.88), matCastIron);
  stoveBase.position.y = 0.22; stoveBase.castShadow = true;
  const stoveTop = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.10, 0.92), matCastIron);
  stoveTop.position.y = 1.18; stoveTop.castShadow = true;
  const stoveTopCap = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 0.80), matCastIron);
  stoveTopCap.position.y = 1.26;
  // Back, Left & Right Stove Walls (hollow front for roaring glass firebox!)
  const stBack = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.92, 0.10), matCastIron); stBack.position.set(0, 0.70, -0.38);
  const stLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 0.84), matCastIron); stLeft.position.set(-0.55, 0.70, 0);
  const stRight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 0.84), matCastIron); stRight.position.set(0.55, 0.70, 0);
  const stTopFrame = new THREE.Mesh(new THREE.BoxGeometry(1.20, 0.14, 0.10), matCastIron); stTopFrame.position.set(0, 1.09, 0.39);
  const stBotFrame = new THREE.Mesh(new THREE.BoxGeometry(1.20, 0.12, 0.10), matCastIron); stBotFrame.position.set(0, 0.30, 0.39);
  // Subtle Reflective Fireproof Glass Door + Deep Charred Inner Firebox Backplate (makes orange flames POP fiercely!)
  const stInnerBack = new THREE.Mesh(
    new THREE.PlaneGeometry(0.96, 0.74),
    new THREE.MeshBasicMaterial({ color: 0x120402 })
  );
  stInnerBack.position.set(0, 0.70, -0.31);
  const stGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.96, 0.68),
    new THREE.MeshStandardMaterial({ color: 0xffd2a0, transparent: true, opacity: 0.032, roughness: 0.12, metalness: 0.10, depthWrite: false })
  );
  stGlass.position.set(0, 0.70, 0.42);
  // Tall Matte-Black Cylindrical Stovepipe rising straight through the pitched timber roof!
  const stPipeCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.12, 16), matCastIron);
  stPipeCollar.position.set(0, 1.32, -0.05);
  const stPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 3.55, 16), matCastIron);
  stPipe.position.set(0, 3.08, -0.05); stPipe.castShadow = true;
  stoveG.add(stoveBase, stoveTop, stoveTopCap, stBack, stLeft, stRight, stTopFrame, stBotFrame, stInnerBack, stGlass, stPipeCollar, stPipe);
  // 4 Cast-Iron Feet
  buildInstanced(new THREE.CylinderGeometry(0.048, 0.036, 0.16, 8), matCastIron, [
    { x: -0.52, y: 0.12, z: -0.34 }, { x: 0.52, y: 0.12, z: -0.34 },
    { x: -0.52, y: 0.12, z: 0.34 }, { x: 0.52, y: 0.12, z: 0.34 },
  ], stoveG);
  // Brass stove door handle
  const stHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 8), matBrass);
  stHandle.position.set(0.54, 0.70, 0.44);
  stoveG.add(stHandle);

  // Warm cast-iron trim, a bed of glowing coals and split, charred logs.
  const fireRand = seeded(233);
  const coalMap = makeCanvasTex(256, (g, size) => {
    g.fillStyle = "#300903"; g.fillRect(0, 0, size, size);
    for (let i = 0; i < 750; i++) {
      const x = fireRand() * size, y = fireRand() * size, r = 3 + fireRand() * 18;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, fireRand() < 0.2 ? "#ffca53" : "#ef4906");
      gr.addColorStop(1, "#e1180000");
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 350; i++) {
      g.fillStyle = fireRand() < 0.6 ? "#210905" : "#531002";
      g.beginPath();
      g.ellipse(fireRand()*size, fireRand()*size, fireRand()*14+2, fireRand()*16+4, fireRand(), 0, Math.PI*2);
      g.fill();
    }
  });
  const coalBed = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.10, 0.59),
    new THREE.MeshBasicMaterial({ map: coalMap, toneMapped: false }));
  coalBed.position.set(0, 0.38, -0.015);
  stoveG.add(coalBed);
  const burningLogMat = new THREE.MeshStandardMaterial({
    color: 0x200d07, emissive: 0xff881f, emissiveMap: coalMap, emissiveIntensity: 0.68, roughness: 0.97,
  });
  buildInstanced(new THREE.CylinderGeometry(0.071, 0.074, 0.72, 10), burningLogMat, [
    { x: 0.0, y: 0.48, z: 0.02, rx: 0.18, ry: 0.10, rz: 1.44 },
    { x: -0.06, y: 0.52, z: -0.08, rx: -0.25, ry: -0.15, rz: 1.68 },
    { x: 0.10, y: 0.46, z: 0.08, rx: 0.32, ry: 0.24, rz: 1.28 },
  ], stoveG);
  const embers = [];
  for (let i = 0; i < 58; i++) embers.push({
    x: (fireRand() - 0.5) * 0.82, y: 0.42 + fireRand() * 0.05, z: 0.19 + fireRand() * 0.13,
    ry: fireRand() * 3, sx: 0.015 + fireRand() * 0.069, sy: fireRand() * 0.04 + 0.021, sz: 0.038,
  });
  buildInstanced(new THREE.DodecahedronGeometry(1), new THREE.MeshBasicMaterial({
    map: coalMap, color: 0xb24c19, toneMapped: false,
  }), embers, stoveG);
  const trim = new THREE.MeshStandardMaterial({ color: 0x936043, roughness: 0.36, metalness: 0.64 });
  const rivets = [];
  for (const sign of [-1, 1]) {
    addBox(1.028,0.026,0.028,0,0.69+sign*0.347,0.459,trim,stoveG);
    addBox(0.018,0.70,0.024,sign*0.51,0.69,0.459,trim,stoveG);
    for (const x of [-0.55,-0.39,0,0.39,0.55]) rivets.push({ x, y: 0.69 + sign*0.39, z: 0.449, s: 0.017 });
  }
  buildInstanced(new THREE.SphereGeometry(1,8,6), trim, rivets, stoveG);
  for (let i = -4; i <= 4; i++) addBox(0.044,0.018,0.025,i*0.073,0.222,0.437,matEbonyPiano,stoveG);

  // Move a small noise field through the firebox. Only fragments inside the door
  // sample it, instead of stacking many overlapping additive flame sprites.
  const turbulence = makeCanvasTex(64, (g, size) => {
    const data = g.createImageData(size, size);
    for (let i = 0; i < data.data.length; i += 4) {
      data.data[i] = data.data[i + 1] = data.data[i + 2] = 255 * fireRand();
      data.data[i + 3] = 255;
    }
    g.putImageData(data, 0, 0);
  }, { srgb: false });
  const fireUniforms = { field: { value: turbulence }, seconds: { value: 0 }, heat: { value: 0.8 } };
  const fireSheet = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.69), new THREE.ShaderMaterial({
    uniforms: fireUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D field;
      uniform float seconds, heat;
      varying vec2 st;
      float flow(vec2 p) {
        vec2 uv = p / 64.0;
        return texture2D(field, uv).r * .55 + texture2D(field, uv*2.13).r * .30
             + texture2D(field, uv*4.32).r * .15;
      }
      void main() {
        float y = st.y;
        vec2 scroll = vec2(.0, seconds * 1.72);
        float curl = flow(st * vec2(6., 5.) - scroll + 4.) - .5;
        float x = st.x + .22*curl + .09*sin(11.*y + 6.*st.x - seconds*2.)*y;
        float n = flow(vec2(x * 8., y * 2.5) - scroll * .67);
        float v = (n-.38)*1.19 + .45 + heat*.044 - y*.8 - 1.32*(st.x-.49)*(st.x-.49);
        vec3 color = mix(vec3(.91,.19,.012),vec3(1.,.63,.072),smoothstep(.03,.31,v));
        color = mix(color,vec3(1.,.94,.61),smoothstep(.28,.59,v));
        float a = smoothstep(-.061,.15,v)*smoothstep(0.,.08,min(st.x,1.-st.x))
                * smoothstep(.03,.16,y)*(1.-smoothstep(.78,.99,y));
        gl_FragColor = vec4(color, a);
      }`,
  }));
  fireSheet.position.set(0, 0.693, 0.003);
  stoveG.add(fireSheet);
  const hearthBloom = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowSpriteTex, color: 0xff6414, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  hearthBloom.position.set(0, 0.68, 0.44);
  hearthBloom.scale.set(1.55, 1.15, 1);
  stoveG.add(hearthBloom);

  // Rising Embers inside Firebox
  const EMBER_COUNT = 64;
  const emberPos = new Float32Array(EMBER_COUNT * 3);
  const emberVel = new Float32Array(EMBER_COUNT * 2);
  for (let i = 0; i < EMBER_COUNT; i++) {
    emberPos[i * 3] = (Math.random() - 0.5) * 0.78;
    emberPos[i * 3 + 1] = 0.42 + Math.random() * 0.64;
    emberPos[i * 3 + 2] = (Math.random() - 0.5) * 0.26;
    emberVel[i * 2] = 0.35 + Math.random() * 0.65;
    emberVel[i * 2 + 1] = Math.random() * Math.PI * 2;
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute("position", new THREE.BufferAttribute(emberPos, 3));
  const emberPoints = new THREE.Points(
    emberGeo,
    new THREE.PointsMaterial({ map: glowSpriteTex, color: 0xffb848, size: 0.062, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  emberPoints.frustumCulled = false;
  stoveG.add(emberPoints);

  // Woven Wicker Firewood Basket beside the Stove + Right Floor Lantern + Poinsettia Urn!
  const logBasket = new THREE.Group();
  logBasket.position.set(2.38, 0, 0.46);
  const bShell = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.38, 16, 1, true), matWicker);
  bShell.position.y = 0.19;
  const bRim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 7, 16), matWalnutBeam);
  bRim.rotation.x = Math.PI / 2; bRim.position.y = 0.38;
  logBasket.add(bShell, bRim);
  buildInstanced(new THREE.CylinderGeometry(0.056, 0.062, 0.50, 8), matBirch, [
    { x: -0.09, y: 0.30, z: 0.05, rx: 0.14, rz: 0.26 },
    { x: 0.08, y: 0.32, z: 0.06, rx: -0.10, rz: -0.22 },
    { x: 0.0, y: 0.34, z: -0.08, rx: -0.20, rz: 0.08 },
    { x: -0.12, y: 0.28, z: -0.07, rx: 0.18, rz: 0.34 },
    { x: 0.12, y: 0.29, z: -0.04, rx: -0.15, rz: -0.30 },
  ], logBasket);
  scene.add(logBasket);
  addLantern(4.12, 0.04, 0.92, 1.15, false);
  // Wooden Stump + Holiday Berry Floral Urn on Right Side
  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.48, 14), matWalnutBeam);
  stump.position.set(4.65, 0.24, 0.72);
  scene.add(stump);
  addPoinsettiaVase(4.65, 0.48, 0.72, 1.18);

  // ==========================================================================
  // 5. HERO GLOWING 11-TIER CHRISTMAS TREE (Centered against Alpine Lake Vista!)
  // ==========================================================================
  const treeGroup = new THREE.Group();
  treeGroup.position.set(-0.72, 0, -2.55);
  treeGroup.scale.setScalar(0.89);
  scene.add(treeGroup);
  const treeRnd = seeded(20261225);

  // Woven Wicker Tree Basket Base (matching reference image!)
  const treeBasket = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.48, 0.46, 20), matWicker);
  treeBasket.position.y = 0.23; treeBasket.castShadow = true; treeBasket.receiveShadow = true;
  const treeBasketRim = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.032, 8, 22), matWalnutBeam);
  treeBasketRim.rotation.x = Math.PI / 2; treeBasketRim.position.y = 0.46;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.20, 1.10, 10), matWalnutBeam);
  trunk.position.y = 0.75;
  treeGroup.add(treeBasket, treeBasketRim, trunk);

  // Crossed, cut-out evergreen sprays. Their needles are painted once, and
  // the opaque core underneath keeps the entire tree solid at grazing angles.
  const firSpray = makeCanvasTex(256, (g, size) => {
    const rand = seeded(325);
    function shoot(x, y, endX, endY, length) {
      g.strokeStyle = "#593c24";
      g.lineWidth = length * 0.12;
      g.beginPath(); g.moveTo(x, y); g.lineTo(endX, endY); g.stroke();
      const a = Math.atan2(endY - y, endX - x);
      const count = Math.ceil(Math.hypot(endX - x, endY - y) * 1.45);
      for (let j = 0; j < count; j++) {
        const v = j / count;
        const dir = a + (j % 2 ? 1 : -1) * (0.45 + rand() * 0.92);
        const r = length * (0.7 + 0.4 * rand()) * (1 - 0.5 * v);
        const px = x + v * (endX - x), py = y + v * (endY - y);
        g.strokeStyle = ["#152c1d","#345032","#4c6a3a","#243a20","#617235","#30442d"][Math.floor(6 * rand())];
        g.lineWidth = 1.3 + rand() * 1.9;
        g.beginPath(); g.moveTo(px, py);
        g.lineTo(px + Math.cos(dir) * r, py + Math.sin(dir) * r);
        g.stroke();
      }
    }
    for (let i = 0; i < 9; i++) {
      for (const side of [-1,1]) {
        const y = size - i * 22;
        shoot(128,y,128 + side * (96 - 7*i + rand()*10), y - 46 - 28*rand(), 27 - i*0.7);
      }
    }
    shoot(128,256,130,13,27);
  }, { clamp: true });
  function firMaterial(tint) {
    return new THREE.MeshBasicMaterial({
      color: tint, map: firSpray, alphaTest: 0.39, side: THREE.DoubleSide, toneMapped: false,
    });
  }
  const boughGeo = new THREE.PlaneGeometry(0.74,0.82).translate(0,0.41,0);
  const detailedBoughGeo = mergeBufferGeos([
    boughGeo, boughGeo.clone().scale(0.72,0.93,1).rotateY(1.17),
    boughGeo.clone().scale(0.68,0.94,1).rotateY(-1.12),
  ]);

  const treeTiers = [
    { r: 1.38, y: 0.80, bCount: 28, droop: 1.28, sc: 1.16 },
    { r: 1.26, y: 1.12, bCount: 26, droop: 1.24, sc: 1.10 },
    { r: 1.14, y: 1.44, bCount: 24, droop: 1.20, sc: 1.03 },
    { r: 1.01, y: 1.76, bCount: 22, droop: 1.16, sc: 0.96 },
    { r: 0.89, y: 2.08, bCount: 21, droop: 1.12, sc: 0.89 },
    { r: 0.76, y: 2.40, bCount: 19, droop: 1.06, sc: 0.82 },
    { r: 0.63, y: 2.72, bCount: 17, droop: 1.00, sc: 0.74 },
    { r: 0.50, y: 3.04, bCount: 15, droop: 0.92, sc: 0.65 },
    { r: 0.38, y: 3.34, bCount: 13, droop: 0.84, sc: 0.56 },
    { r: 0.26, y: 3.62, bCount: 11, droop: 0.74, sc: 0.46 },
    { r: 0.15, y: 3.88, bCount: 8,  droop: 0.60, sc: 0.36 },
  ];

  // Warm-lit dark evergreen inner core
  const coreXforms = [];
  for (let i = 0; i < 8; i++) {
    const u = i / 7;
    coreXforms.push({
      x: 0, y: 1.02 + u * 2.85, z: 0, ry: i * 0.42,
      sx: 1.02 * (1 - u * 0.80), sy: 0.88 - u * 0.24, sz: 1.02 * (1 - u * 0.80),
    });
  }
  buildInstanced(new THREE.ConeGeometry(1, 1, 12), matSpruce, coreXforms, treeGroup, { castShadow: true, receiveShadow: true });

  const boughDarkX = [], boughBrightX = [];
  treeTiers.forEach((tier, tIdx) => {
    for (let b = 0; b < tier.bCount; b++) {
      const a = (b / tier.bCount) * Math.PI * 2 + tIdx * 0.47 + (treeRnd() - 0.5) * (Math.PI / tier.bCount);
      const rad = tier.r * (0.40 + treeRnd() * 0.24);
      const sc = tier.sc * (0.86 + treeRnd() * 0.26);
      const xf = {
        x: Math.cos(a) * rad, y: tier.y + (treeRnd() - 0.5) * 0.12, z: Math.sin(a) * rad,
        order: "YXZ", ry: -a + Math.PI / 2, rx: tier.droop + (treeRnd() - 0.5) * 0.15, rz: (treeRnd() - 0.5) * 0.12,
        sx: sc * 1.06, sy: sc, sz: sc * 0.96,
      };
      if ((b + tIdx) % 2 === 0) boughDarkX.push(xf); else boughBrightX.push(xf);
    }
  });
  // Layers of shorter sprays close the gaps where the lower boughs fan out.
  for (let layer = 0; layer < 4; layer++) {
    for (let j = -1; j <= 1; j++) {
      boughDarkX.push({
        x: j * 0.28, y: 0.70 + layer * 0.31, z: 0.98 - layer * 0.10,
        rx: 0.18, ry: j * 0.3, rz: j * 0.52 + (layer % 2 ? 0.32 : -0.32), s: 0.91,
      });
    }
  }
  boughBrightX.push({ x: 0, y: 3.96, z: 0, sx: 0.32, sy: 0.48, sz: 0.32 });
  buildInstanced(detailedBoughGeo, firMaterial(0x817c61), boughDarkX, treeGroup);
  buildInstanced(detailedBoughGeo, firMaterial(0xc7aa7f), boughBrightX, treeGroup);

  function treeOuterRadius(u) {
    return 1.46 * Math.pow(1 - u * 0.88, 1.04) + 0.05;
  }

  // Five-point stars for the crown and the eight smaller ornaments.
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const rad = i % 2 === 0 ? 0.26 : 0.10;
    if (i === 0) starShape.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else starShape.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  starShape.closePath();
  const starExtrudeGeo = new THREE.ExtrudeGeometry(starShape, { depth: 0.042, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.012, bevelSegments: 2 });
  starExtrudeGeo.center();

  // Each decoration belongs to one height band. Both batches retain their
  // specular highlights while the three emission levels change independently.
  const ballLevels = new Float32Array(3);
  const starLevels = new Float32Array(3);
  function placeOrnament(item, u, tint, levels, radius) {
    item.zone = u < 0.33 ? 0 : u < 0.61 ? 1 : 2;
    item.levels = levels;
    item.color = new THREE.Color(tint);
    const p = treeGroup.position, scale = treeGroup.scale.x;
    const x = p.x + scale * item.x, y = p.y + scale * item.y;
    const z = p.z + scale * (item.z + radius + 0.012);
    const star = levels === starLevels;
    haloEntries.push({ x, y, z, col: item.color, baseAlpha: star ? 0.34 : 0.38, ornament: item });
    sparkleEntries.push({
      x: x - radius * 0.26, y: y + radius * 0.3, z,
      col: new THREE.Color(star ? 0xffedb4 : 0xfff7ed), peak: star ? 0.52 : 0.66, ornament: item,
    });
    return item;
  }

  function buildOrnaments(geo, material, items, levels) {
    const regions = new Float32Array(items.length * 3);
    items.forEach((item, i) => { regions[i * 3 + item.zone] = 1; });
    geo.setAttribute("treeRegion", new THREE.InstancedBufferAttribute(regions, 3));
    // Three r147: pass one vec3 per draw, no separate lights or buffer uploads
    // per ornament. Only the emitted light is animated, never the whole room.
    material.onBeforeCompile = shader => {
      shader.uniforms.treeLevels = { value: levels };
      shader.vertexShader = "attribute vec3 treeRegion; uniform vec3 treeLevels; varying float vGlow;\n" +
        shader.vertexShader.replace("#include <begin_vertex>",
          "#include <begin_vertex>\n vGlow = dot(treeRegion, treeLevels);");
      shader.fragmentShader = "varying float vGlow;\n" +
        shader.fragmentShader.replace("#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
           float facing = max(0.0, dot(normal, vec3(-0.32, 0.32, 0.89)));
           totalEmissiveRadiance += diffuseColor.rgb * vGlow * (0.35 + 0.85 * facing * facing);`);
    };
    const batch = buildInstanced(geo, material, items, treeGroup);
    items.forEach((item, i) => batch.setColorAt(i, item.color));
  }

  const starCoords = [
    [0.17, 1.22], [0.19, 1.88], [0.345, 0.85], [0.42, 1.77],
    [0.55, 1.45], [0.64, 0.99], [0.75, 1.39], [0.28, -0.55],
  ];
  const treeStars = starCoords.map(([u, angle]) => {
    const radius = treeOuterRadius(u) + (u < 0.33 ? 0.25 : 0.207);
    return placeOrnament({
      x: Math.cos(angle) * radius, y: 0.72 + u * 3.25, z: Math.sin(angle) * radius,
      ry: (Math.PI / 2 - angle) * 0.64, rz: Math.PI, s: 0.43 - u * 0.095,
    }, u, 0xffcb68, starLevels, 0.04);
  });
  buildOrnaments(starExtrudeGeo.clone(), new THREE.MeshStandardMaterial({
    roughness: 0.27, metalness: 0.44,
  }), treeStars, starLevels);

  // Sculpted Red Velvet Bow Geometry (Shared across Tree + All Roof/Railing Garlands!)
  function createVelvetBowGeo() {
    const l1 = new THREE.TorusGeometry(0.072, 0.024, 7, 12); l1.scale(1.32, 0.74, 0.56); l1.rotateZ(-0.22); l1.translate(0.076, 0.02, 0);
    const l2 = new THREE.TorusGeometry(0.072, 0.024, 7, 12); l2.scale(1.32, 0.74, 0.56); l2.rotateZ(0.22); l2.translate(-0.076, 0.02, 0);
    const knot = new THREE.SphereGeometry(0.036, 8, 8); knot.translate(0, 0.02, 0.016);
    const t1 = new THREE.BoxGeometry(0.044, 0.17, 0.012); t1.rotateZ(0.24); t1.translate(0.048, -0.085, -0.005);
    const t2 = new THREE.BoxGeometry(0.044, 0.17, 0.012); t2.rotateZ(-0.24); t2.translate(-0.048, -0.085, -0.005);
    return mergeBufferGeos([l1, l2, knot, t1, t2]);
  }
  const sharedBowGeo = createVelvetBowGeo();

  const treeBowX = [];
  for (let i = 0; i < 20; i++) {
    const u = 0.08 + (i / 20) * 0.78;
    const a = i * 2.42 + 0.69;
    const rad = treeOuterRadius(u) + 0.06;
    treeBowX.push({ x: Math.cos(a) * rad, y: 0.76 + u * 3.16, z: Math.sin(a) * rad, ry: -a + Math.PI / 2, s: 1.25 - u * 0.30 });
  }
  buildInstanced(sharedBowGeo, matCrimsonVelvet, treeBowX, treeGroup);

  // Scalloped pearl garland, glass baubles and candy canes.
  const pearlBeadX = [];
  for (let i = 0; i < 104; i++) {
    const u = i / 104, a = u * Math.PI * 8.0 + 0.9;
    const rad = treeOuterRadius(u) + 0.04;
    pearlBeadX.push({ x: Math.cos(a) * rad, y: 0.74 + u * 3.22 + Math.sin(a * 4) * 0.045, z: Math.sin(a) * rad });
  }
  buildInstanced(new THREE.SphereGeometry(0.019, 5, 4), matPearlGloss, pearlBeadX, treeGroup);

  // Rotate the palette between turns of the spiral to distribute accents
  // across both sides of the tree. 32 ruby, 12 sapphire, 12 emerald, 4+4 neutrals.
  const ruby = 0xc90e21, sapphire = 0x226efa, emerald = 0x0bb876;
  const colors = [ruby, 0xfff2d6, ruby, sapphire, ruby, 0xffb146, emerald, ruby,
                  sapphire, ruby, emerald, ruby, sapphire, ruby, ruby, emerald];
  const baubles = [], baubCaps = [];
  for (let i = 0; i < 64; i++) {
    const u = 0.05 + (i / 64) * 0.87, a = i * 2.39996 + 0.21;
    const tint = colors[(i + Math.floor(i / 16) * 6) % colors.length];
    // Bring the emerald glass forward so it reads against the dark needles.
    const y = 0.70 + u * 3.25, rad = treeOuterRadius(u) + (tint === emerald ? 0.165 : 0.116) + (i % 3) * 0.023;
    const br = (0.087 - u * 0.024) * (0.9 + (i % 3) * 0.12);
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    baubles.push(placeOrnament({ x, y, z, s: br }, u, tint, ballLevels, br));
    baubCaps.push({ x, y: y + br * 1.02, z, s: br });
  }
  buildOrnaments(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshStandardMaterial({
    roughness: 0.17, metalness: 0.67, envMap: cabinReflections, envMapIntensity: 0.79,
  }), baubles, ballLevels);
  buildInstanced(new THREE.CylinderGeometry(0.24, 0.30, 0.28, 7), matGoldMetal, baubCaps, treeGroup);

  const caneCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.13, 0), new THREE.Vector3(0, 0.07, 0),
    new THREE.Vector3(0.025, 0.13, 0), new THREE.Vector3(0.07, 0.12, 0), new THREE.Vector3(0.085, 0.06, 0),
  ]);
  const caneX = [];
  for (let i = 0; i < 12; i++) {
    const u = 0.12 + (i / 12) * 0.72, a = i * 2.3 + 0.91, rad = treeOuterRadius(u) + 0.05;
    caneX.push({ x: Math.cos(a) * rad, y: 0.76 + u * 3.05, z: Math.sin(a) * rad, ry: -a, rz: 0.18 });
  }
  buildInstanced(new THREE.TubeGeometry(caneCurve, 12, 0.014, 6, false), new THREE.MeshStandardMaterial({ map: candyTex, roughness: 0.24 }), caneX, treeGroup);

  // 210 Dense Warm-Amber, Champagne & Ruby Internal + External Tree Fairy Lights (with rising shimmer wave!)
  const treeLightsMeta = [], treeLightX = [];
  const treePalette = [0xffe59e, 0xffd274, 0xfff8de, 0xff545e, 0xffbe55, 0xfff0be];
  for (let i = 0; i < 210; i++) {
    const u = 0.03 + (i / 210) * 0.93;
    const isInner = i % 3 === 0;
    const a = i * 1.92 + (isInner ? 0.75 : 0.0);
    const y = 0.66 + u * 3.35;
    const rad = treeOuterRadius(u) * (isInner ? 0.68 : 1.03);
    const lx = Math.cos(a) * rad, lz = Math.sin(a) * rad;
    const colHex = treePalette[i % treePalette.length];
    treeLightX.push({ x: lx, y, z: lz });
    treeLightsMeta.push({ baseCol: new THREE.Color(colHex), phase: i * 0.63, u, flasher: i % 3 === 1 });
    registerHalo(-0.72 + lx * 0.89, y * 0.89, -2.55 + lz * 0.89, colHex, isInner ? 0.44 : 0.68, i * 0.63, 3.1, "hi");
    if (i % 7 === 0) {
      registerSparkle(-0.72 + lx * 0.89, y * 0.89, -2.55 + lz * 0.89 + 0.03, 0xfff8df, 3.2 + (i % 5) * 0.55, i * 0.91, 1.25);
    }
  }
  const treeBulbInst = buildInstanced(new THREE.SphereGeometry(0.023, 5, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), treeLightX, treeGroup);

  // Brilliant Glowing Bethlehem Star Topper
  const topperGroup = new THREE.Group();
  topperGroup.position.y = 4.34;
  const topperOuter = new THREE.Mesh(starExtrudeGeo, matTreeStarGlow);
  topperOuter.scale.setScalar(1.08);
  topperOuter.rotation.z = Math.PI;
  topperOuter.material = matTreeStarGlow.clone();
  topperOuter.material.emissiveIntensity = 2.42;
  const topperSpring = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 10, 1, true), matBrass);
  topperSpring.position.y = -0.22;
  topperGroup.add(topperOuter, topperSpring);
  treeGroup.add(topperGroup);
  const topperGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: starSpriteTex, color: 0xffe69c, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  topperGlow.material.opacity = 0.34;
  topperGlow.position.y = 4.34; topperGlow.scale.set(1.55, 1.55, 1);
  treeGroup.add(topperGlow);

  // Gifts, Floor Candle Lanterns & Poinsettia Pot clustered around Tree Base
  const giftSpecs = [
    [-0.78, 0.20, 0.76, 0.48, 0.40, 0.46, 0.28],
    [-0.22, 0.16, 0.92, 0.40, 0.32, 0.38, -0.18],
    [0.36, 0.22, 0.80, 0.48, 0.44, 0.42, 0.35],
    [-0.95, 0.14, 0.24, 0.34, 0.28, 0.34, 0.48],
    [-0.48, 0.52, 0.72, 0.26, 0.24, 0.26, -0.32],
    [0.72, 0.16, 0.48, 0.36, 0.32, 0.36, -0.40],
  ];
  giftSpecs.forEach(([gx, gy, gz, w, h, d, rotY], idx) => {
    const boxG = new THREE.Group();
    const ribMat = idx % 2 === 0 ? matGoldMetal : matCrimsonGloss;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), giftMats[idx % giftMats.length]);
    b.castShadow = true; b.receiveShadow = true;
    boxG.add(b, new THREE.Mesh(new THREE.BoxGeometry(w + 0.012, h + 0.012, 0.048), ribMat),
      new THREE.Mesh(new THREE.BoxGeometry(0.048, h + 0.018, d + 0.014), ribMat));
    boxG.position.set(gx, gy, gz); boxG.rotation.y = rotY;
    treeGroup.add(boxG);
  });
  addLantern(-1.42, 0.02, -1.22, 1.05, false);
  addPoinsettiaVase(-1.95, 0, -1.58, 1.15);

  // ==========================================================================
  // 6. POLISHED BABY GRAND JAZZ PIANO (Live 61 MIDI Keys, Brass Strings & Lamp!)
  // ==========================================================================
  const pianoGroup = new THREE.Group();
  pianoGroup.position.set(1.62, 0, -0.95);
  pianoGroup.rotation.y = -0.54;
  scene.add(pianoGroup);

  const pShape = new THREE.Shape();
  pShape.moveTo(-0.80, 0.62); pShape.lineTo(0.80, 0.62); pShape.lineTo(0.80, 0.08);
  pShape.bezierCurveTo(0.74, -0.34, 0.34, -0.44, 0.24, -0.88);
  pShape.bezierCurveTo(0.16, -1.20, -0.66, -1.20, -0.80, -0.76);
  pShape.closePath();

  const pBodyGeo = new THREE.ExtrudeGeometry(pShape, { depth: 0.32, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.022, bevelSegments: 3 });
  pBodyGeo.rotateX(Math.PI / 2);
  const pBody = new THREE.Mesh(pBodyGeo, matEbonyPiano);
  pBody.position.y = 1.02; pBody.castShadow = true; pBody.receiveShadow = true;
  pianoGroup.add(pBody);

  const pHarp = new THREE.Mesh(new THREE.ExtrudeGeometry(pShape, { depth: 0.032, bevelEnabled: false }).rotateX(Math.PI / 2), matBrass);
  pHarp.scale.set(0.87, 1, 0.87); pHarp.position.set(0, 1.032, -0.02);
  pianoGroup.add(pHarp);

  const strXforms = [];
  for (let i = 0; i < 18; i++) {
    const u = i / 17, len = 1.40 - u * 0.68;
    strXforms.push({ x: -0.58 + u * 1.16, y: 1.048, z: 0.39 - len * 0.5, rx: Math.PI / 2, rz: -0.14 + u * 0.18, sy: len });
  }
  buildInstanced(new THREE.CylinderGeometry(0.0042, 0.0042, 1, 5), new THREE.MeshStandardMaterial({ color: 0xf7d88a, metalness: 0.95, roughness: 0.14 }), strXforms, pianoGroup);

  const damperRail = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.024, 0.042), matCrimsonVelvet);
  damperRail.position.set(0, 1.06, 0.34);
  const pLid = new THREE.Mesh(
    new THREE.ExtrudeGeometry(pShape, { depth: 0.036, bevelEnabled: true, bevelThickness: 0.011, bevelSize: 0.011, bevelSegments: 2 }).rotateX(Math.PI / 2),
    matEbonyPiano
  );
  pLid.rotation.z = 0.52; pLid.position.set(-0.30, 1.45, 0); pLid.castShadow = true;
  const propStick = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.82, 8), matBrass);
  propStick.position.set(0.34, 1.39, -0.14); propStick.rotation.z = 0.24;
  pianoGroup.add(damperRail, pLid, propStick);

  const keyBed = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.10, 0.36), matEbonyPiano); keyBed.position.set(0, 0.76, 0.74);
  const keyRedFelt = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.012, 0.022), matCrimsonVelvet); keyRedFelt.position.set(0, 0.845, 0.60);
  pianoGroup.add(keyBed, keyRedFelt);
  [-0.71, 0.71].forEach((cx) => {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.34), matEbonyPiano);
    cheek.position.set(cx, 0.84, 0.74);
    pianoGroup.add(cheek);
  });

  // One instanced batch for the full keyboard. MIDI writes only dirty keys.
  const blackNotes = new Set([1, 3, 6, 8, 10]);
  const ivory = new THREE.Color(0xf6e8d6), ebony = new THREE.Color(0x1d1410);
  const strike = new THREE.Color(2.5, 0.88, 0.22);
  const keys = [];
  let whiteIndex = 0;
  for (let pitch = 36; pitch <= 96; pitch++) {
    const black = blackNotes.has(pitch % 12);
    const x = -0.68 + (whiteIndex + (black ? 0 : 0.5)) * 1.36 / 36;
    keys.push({
      pitch, x, y: black ? 0.858 : 0.827, z: black ? 0.68 : 0.735,
      sx: black ? 0.021 : 0.035, sy: black ? 0.034 : 0.030, sz: black ? 0.13 : 0.22,
      color: black ? ebony : ivory, dip: 0, active: false,
    });
    if (!black) whiteIndex++;
  }
  const keyboard = buildInstanced(new THREE.BoxGeometry(1,1,1),
    new THREE.MeshStandardMaterial({ roughness: 0.28, envMap: cabinReflections, envMapIntensity: 0.28 }),
    keys, pianoGroup);
  keys.forEach((k, i) => keyboard.setColorAt(i, k.color));
  keyboard.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  keyboard.instanceColor.setUsage(THREE.DynamicDrawUsage);

  // Legs, Pedals, Sheet Music, Banker Lamp & Velvet Bench
  [[-0.65, 0.55], [0.65, 0.55], [-0.26, -0.84]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.034, 0.70, 10), matEbonyPiano);
    leg.position.set(lx, 0.37, lz); leg.castShadow = true;
    const fer = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.033, 0.065, 8), matBrass);
    fer.position.set(lx, 0.055, lz);
    pianoGroup.add(leg, fer);
  });
  const lyre = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.50, 0.052), matWalnutBeam); lyre.position.set(0, 0.35, 0.42);
  pianoGroup.add(lyre);
  [-0.075, 0, 0.075].forEach((px) => {
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.016, 0.13), matGoldMetal); ped.position.set(px, 0.12, 0.48);
    pianoGroup.add(ped);
  });

  const standBack = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.34, 0.020), matWalnutBeam);
  standBack.position.set(0, 1.15, 0.44); standBack.rotation.x = -0.26;
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.36),
    new THREE.MeshStandardMaterial({ map: sheetMusicTex, color: 0xe9cfac, emissive: 0xffd68e, emissiveMap: sheetMusicTex, emissiveIntensity: 0.08, roughness: 0.82 })
  );
  sheet.position.set(0, 1.155, 0.456); sheet.rotation.x = -0.26;
  const lampCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.04, 0.40), new THREE.Vector3(0, 1.35, 0.36), new THREE.Vector3(0, 1.44, 0.50)]);
  const pianoLampShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.054, 0.44, 12),
    new THREE.MeshStandardMaterial({ color: 0xf2c15a, emissive: 0xffb338, emissiveIntensity: 0.12, metalness: 0.78, roughness: 0.18 })
  );
  pianoLampShade.rotation.z = Math.PI / 2; pianoLampShade.position.set(0, 1.43, 0.51);
  pianoGroup.add(standBack, sheet, new THREE.Mesh(new THREE.TubeGeometry(lampCurve, 12, 0.013, 6, false), matBrass), pianoLampShade);

  const pianoTrim = new THREE.MeshStandardMaterial({
    color: 0xc58b46, roughness: 0.31, metalness: 0.69, emissive: 0xffce74, emissiveIntensity: 0.07,
  });
  addBox(1.517,0.005,0.009,0,0.917,0.628,pianoTrim,pianoGroup);
  addBox(1.41,0.006,0.009,0,0.736,0.923,pianoTrim,pianoGroup);
  addBox(0.40,0.012,0.023,0,1.386,0.517,matLanternGlow,pianoGroup);
  for (const v of [-1,1]) {
    const end = new THREE.Mesh(new THREE.CylinderGeometry(0.052,0.053,0.019,18), matBrass);
    end.position.set(v * 0.216,1.43,0.51);
    end.rotation.z = Math.PI / 2;
    pianoGroup.add(end);
  }
  // Gold-leaf maker's mark on the fallboard. The lyre, fine scrolls and
  // lettering share one transparent map, including the pressed lower edge.
  const monogram = makeCanvasTex(1024,(g,w)=>{
    g.translate(w/2,0);
    const gold = g.createLinearGradient(0,8,0,235);
    gold.addColorStop(0,"#eead4c");
    gold.addColorStop(.26,"#ffe7a6");
    gold.addColorStop(.52,"#d7a35a");
    gold.addColorStop(.68,"#fff0bb");
    gold.addColorStop(.85,"#e9b55e");
    gold.addColorStop(1,"#ac6733");
    g.lineCap = g.lineJoin = "round";
    for (const sign of [-1,1]) {
      g.save(); g.scale(sign,1);
      // Curved arms of a lyre with turned finials and acanthus scrolls.
      stitch(g,"M0 91C43 91 22 47 33 26C39 13 56 23 49 33C44 40 36 36 38 30",gold,7);
      stitch(g,"M0 83Q20 84 20 63Q15 72 0 69Z",gold);
      stitch(g,"M43 82C77 36 130 60 110 77Q97 86 93 74Q94 69 100 69M44 83Q90 74 179 67M58 89Q85 93 112 87",gold,4);
      stitch(g,"M42 69Q45 47 69 44Q65 57 42 69ZM69 84Q85 70 101 86Q84 90 69 84Z",gold);
      stitch(g,"M377 164Q409 154 481 164Q413 173 377 164ZM362 163L369 155L375 163L369 171Z",gold);
      stitch(g,"M22 223H262M330 213H92",gold,3);
      g.restore();
    }
    for(let i=-2;i<=2;i++) {
      g.fillStyle=gold; g.fillRect(i*8-1.5,36,3,39);
    }
    stitch(g,"M-27 36H27M-20 101H20M-30 110H30",gold,6);
    stitch(g,"M0 209L15 222L0 235L-15 222Z",gold);
    g.textAlign = "center";
    g.font = '91px "Times New Roman", Georgia, serif';
    g.shadowColor="#572a14"; g.shadowOffsetY=3;
    g.fillStyle=gold;
    g.fillText("LINDEN", -192, 196, 314);
    g.fillText("SOHN", 190, 196, 253);
    g.font = 'italic 77px Georgia, serif';
    g.fillText("&",8,195);
  },{height:256,clamp:true});
  const pianoMark = new THREE.Mesh(new THREE.PlaneGeometry(.388,.097),
    new THREE.MeshBasicMaterial({map:monogram,transparent:true,opacity:.91,depthWrite:false}));
  pianoMark.position.set(0,.97,.644);
  pianoGroup.add(pianoMark);

  const bench = new THREE.Group();
  bench.position.set(0, 0, 1.30);
  const bFrame = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.065, 0.36), matEbonyPiano); bFrame.position.y = 0.46;
  const bCush = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.085, 0.35), matCrimsonVelvet); bCush.position.y = 0.53;
  bench.add(bFrame, bCush);
  buildInstanced(new THREE.CylinderGeometry(0.026, 0.019, 0.46, 8), matEbonyPiano, [
    { x: -0.36, y: 0.23, z: -0.14 }, { x: 0.36, y: 0.23, z: -0.14 },
    { x: -0.36, y: 0.23, z: 0.14 }, { x: 0.36, y: 0.23, z: 0.14 },
  ], bench);
  pianoGroup.add(bench);

  // ==========================================================================
  // 7. WOVEN RUG, COFFEE TABLE, SOFA & ARMCHAIRS
  // ==========================================================================
  const nordicRug = new THREE.Mesh(
    new THREE.CylinderGeometry(2.42, 2.44, 0.022, 96),
    new THREE.MeshStandardMaterial({ color: 0xecdbbc, map: nordicRugTex, bumpMap: velvetBump, bumpScale: 0.0015, roughness: 0.99 })
  );
  nordicRug.position.set(-0.20, 0.011, 1.92);
  nordicRug.receiveShadow = true;
  nordicRug.matrixAutoUpdate = false; nordicRug.updateMatrix();
  scene.add(nordicRug);

  // Rustic Round Spool-Base Timber Coffee Table (Center Foreground!)
  const coffeeG = new THREE.Group();
  coffeeG.position.set(-0.22, 0, 1.88);
  scene.add(coffeeG);
  const tableWood = deckFloorTex.clone();
  tableWood.repeat.set(0.31, 0.31);
  tableWood.rotation = 1.34;
  tableWood.center.set(0.5, 0.5);
  const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.94, 0.94, 0.075, 48),
    new THREE.MeshStandardMaterial({ map: tableWood, color: 0xdab18e, roughness: 0.45 }));
  const tableLip = new THREE.Mesh(new THREE.TorusGeometry(0.922, 0.021, 6, 48), matWalnutBeam);
  tableLip.rotation.x = Math.PI / 2;
  tableLip.position.y = 0.477;
  coffeeG.add(tableLip);
  tableTop.position.y = 0.46; tableTop.castShadow = true; tableTop.receiveShadow = true;
  const spoolCore = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.38, 22), matWalnutBeam);
  spoolCore.position.y = 0.23;
  const spoolBase = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.72, 0.065, 28), matWalnutBeam);
  spoolBase.position.y = 0.033;
  coffeeG.add(tableTop, spoolCore, spoolBase);

  // Coffee Table Storytelling Props: Poinsettia Vase, Pillar Candles, Perforated Lantern, Steaming Mugs & Pastries!
  addPoinsettiaVase(-0.22, 0.50, 1.82, 0.95);
  // 3 Staggered Glowing Pillar Candles resting on vintage book on table left
  addBox(0.32, 0.04, 0.24, -0.58, 0.515, 0.02, matCrimsonVelvet, coffeeG);
  addPillarCandle(-0.62, 0.54, 0.06, 0.046, 0.22, coffeeG);
  addPillarCandle(-0.50, 0.54, -0.02, 0.040, 0.16, coffeeG);
  addPillarCandle(-0.42, 0.50, 0.12, 0.036, 0.11, coffeeG);
  // Glowing Perforated Metal Candle Lantern on table right-back
  const perfLantern = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.095, 0.24, 16),
    new THREE.MeshStandardMaterial({ map: lanternPerforatedTex, emissiveMap: lanternPerforatedTex, emissive: 0xffa838, emissiveIntensity: 1.45, roughness: 0.42, metalness: 0.65 })
  );
  perfLantern.position.set(0.30, 0.62, -0.08);
  coffeeG.add(perfLantern);
  registerHalo(-0.22 + 0.30, 0.64, 1.88 - 0.08, 0xffaa44, 0.68, 2.3, 4.4, "lo");

  // 2 Steaming Ceramic Latte Mugs on Saucers + Plate of Golden Holiday Pastries!
  const steamTex = makeCanvasTex(128, (g) => {
    g.filter = "blur(7px)";
    g.strokeStyle = "#fff5dbb4";
    g.lineWidth = 11;
    g.beginPath();
    g.moveTo(64, 224);
    g.bezierCurveTo(128, 137, 0, 145, 84, 34);
    g.stroke();
  }, { height: 256, clamp: true });
  const steamWisps = [];
  const steamMat = new THREE.SpriteMaterial({map: steamTex, color: 0xfff2dc, transparent:true, opacity:.18, depthWrite:false});
  function addSteam(parent, x, y, z, offset, count, opacity = .22) {
    for (let k=0; k<count; k++) {
      const sprite = new THREE.Sprite(steamMat.clone());
      sprite.position.set(x,y,z);
      parent.add(sprite);
      steamWisps.push({sprite, baseX:x, baseY:y, phase:offset+k/count, opacity});
    }
  }
  servings.forEach(({x,z},i)=>addSteam(pavG,x,barTop+.347,z,.35+i*.4,3,.43));
  [[-0.32, 0.42], [0.44, 0.36]].forEach(([mx, mz], idx) => {
    const sauc = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.015, 16), matCeramicCream);
    sauc.position.set(mx, 0.505, mz);
    const cup = new THREE.Mesh(new THREE.LatheGeometry(
      [[0,0],[0.042,0],[0.055,0.009],[0.067,0.065],[0.068,0.094],[0.063,0.094],[0.062,0.075]]
        .map(p => new THREE.Vector2(...p)), 22), matCeramicCream);
    cup.position.set(mx, 0.513, mz);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.008, 6, 16), matCeramicCream);
    handle.position.set(mx + (idx ? 0.07 : -0.07), 0.563, mz);
    const latte = new THREE.Mesh(new THREE.CircleGeometry(0.063, 22), new THREE.MeshStandardMaterial({ color: 0x864828, roughness: 0.26 }));
    latte.rotation.x = -Math.PI / 2; latte.position.set(mx, 0.597, mz);
    coffeeG.add(sauc, cup, handle, latte);
    addSteam(coffeeG, mx, .62, mz, idx*.5, 4);
  });
  // Pastry plate in center-front of coffee table
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.018, 20), matCeramicCream);
  plate.position.set(0.05, 0.508, 0.44);
  coffeeG.add(plate);
  const pastryMat = new THREE.MeshStandardMaterial({ color: 0xd48b3c, roughness: 0.62 });
  buildInstanced(new THREE.SphereGeometry(0.058, 10, 8), pastryMat, [
    { x: -0.04, y: 0.54, z: 0.44, sx: 1.25, sy: 0.65, sz: 0.9 },
    { x: 0.12, y: 0.54, z: 0.42, sx: 1.2, sy: 0.68, sz: 0.95 },
    { x: 0.04, y: 0.58, z: 0.48, sx: 1.15, sy: 0.62, sz: 0.85 },
    { x: 0.06, y: 0.54, z: 0.34, sx: 1.1, sy: 0.65, sz: 0.9 },
  ], coffeeG);

  // Cozy Floor Stack of Vintage Books + Candle right of Rug (matching reference!)
  addBox(0.32, 0.06, 0.24, 1.56, 0.03, 1.58, matCrimsonVelvet);
  addBox(0.28, 0.055, 0.22, 1.58, 0.088, 1.56, matWalnutBeam);
  addPillarCandle(1.58, 0.115, 1.56, 0.042, 0.18);

  // Upholstery. Rounded corners use matching normals where the box UV islands meet.
  // Distinct seat pads, piping, softly pinched pillows and draped wool share materials.
  const upholsteryTex = makeCanvasTex(256, (g, size) => {
    const random = seeded(74);
    g.fillStyle = "#965133";
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 6200; i++) {
      g.fillStyle = i % 2 ? "rgba(60,18,7,.20)" : "rgba(252,188,125,.16)";
      g.fillRect(random() * size, random() * size, random() * 6, 1.7);
    }
  }, { repeatX: 2, repeatY: 2 });
  const leather = new THREE.MeshStandardMaterial({
    map: upholsteryTex, bumpMap: velvetBump, bumpScale: 0.00063, roughness: 0.68,
  });
  const welting = new THREE.MeshLambertMaterial({ color: 0x9d6747 });
  const seam = new THREE.MeshLambertMaterial({ color: 0xca9572 });
  const walnut = new THREE.MeshStandardMaterial({ color: 0x603623, roughness: 0.48 });
  const wool = new THREE.MeshStandardMaterial({
    map: creamKnitTex, vertexColors: true, roughness: 0.94, bumpMap: velvetBump, bumpScale: 0.001,
  });

  function paddedBox(w, h, d, radius, fullness = 0, pillow = false) {
    const geo = new THREE.BoxGeometry(w, h, d, pillow ? 14 : 10, pillow ? 14 : 8, pillow ? 6 : 10);
    const p = geo.attributes.position, normal = geo.attributes.normal;
    const ix = w / 2 - radius, iy = h / 2 - radius, iz = d / 2 - radius;
    const mid = new THREE.Vector3(), n = new THREE.Vector3();
    const clamp = THREE.MathUtils.clamp;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const nx = 2 * x / w, ny = 2 * y / h, nz = 2 * z / d;
      mid.set(clamp(x, -ix, ix), clamp(y, -iy, iy), clamp(z, -iz, iz));
      n.set(x, y, z).sub(mid).normalize();
      mid.addScaledVector(n, radius);
      if (pillow) {
        // The gussets use the bias binding, never a second copy of the motif.
        const uv = geo.attributes.uv;
        if (normal.getX(i)) uv.setX(i, uv.getX(i) * 0.065);
        if (normal.getY(i)) uv.setY(i, uv.getY(i) * 0.065);
        const puff = (1 - nx * nx) * (1 - ny * ny);
        const pinch = 0.012 * Math.cos(nx * 13 + ny) * Math.pow(Math.abs(ny), 6);
        mid.z += nz * (fullness * puff + pinch);
        mid.x *= 1 - 0.078 * (1 - ny * ny);
        mid.y *= 1 - 0.066 * (1 - nx * nx);
        n.x += 0.64 * nx * (1 - ny * ny);
        n.y += 0.64 * ny * (1 - nx * nx);
      } else {
        mid.y += ny * fullness * (1 - nx * nx) * (1 - nz * nz);
        n.x += 2 * fullness * nx / w;
        n.z += 2 * fullness * nz / d;
      }
      n.normalize();
      p.setXYZ(i, mid.x, mid.y, mid.z);
      normal.setXYZ(i, n.x, n.y, n.z);
    }
    return geo;
  }
  function furniturePart(parent, geo, material, x, y, z) {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function pipe(parent, width, depth, y, x, z, material) {
    const points = [];
    for (let i = 0; i < 28; i++) {
      const angle = 2 * Math.PI * i / 28;
      const round = v => Math.sign(v) * Math.pow(Math.abs(v), 0.30);
      points.push(new THREE.Vector3(width * round(Math.cos(angle)), 0, depth * round(Math.sin(angle))));
    }
    const path = new THREE.CatmullRomCurve3(points, true);
    furniturePart(parent, new THREE.TubeGeometry(path, 36, 0.005, 4, true), material, x, y, z);
  }

  const pillowGeo = paddedBox(0.456, 0.454, 0.135, 0.058, 0.069, true);
  const pillowMaterials = new Map();
  function makePillow(tex, x, y, z, rx, ry, rz, parent, scale) {
    if (!pillowMaterials.has(tex)) pillowMaterials.set(tex, new THREE.MeshStandardMaterial({
      map: tex, bumpMap: velvetBump, bumpScale: 0.0013, roughness: 0.96,
    }));
    const pillow = furniturePart(parent, pillowGeo, pillowMaterials.get(tex), x, y, z);
    pillow.scale.setScalar(scale);
    pillow.rotation.set(rx, ry, rz);
  }

  function seating(x, z, rotation, count) {
    const couch = new THREE.Group();
    couch.position.set(x, 0, z);
    couch.rotation.y = rotation;
    scene.add(couch);
    const span = count === 2 ? 1.88 : 0.8;
    const seatWidth = span / count - 0.012;
    furniturePart(couch, paddedBox(span + 0.30, 0.24, 0.92, 0.088), leather, 0, 0.24, 0);
    furniturePart(couch, paddedBox(span + 0.30, 0.78, 0.23, 0.094), leather, 0, 0.69, -0.385).rotation.x = -0.12;
    const seatPad = paddedBox(seatWidth, 0.184, 0.794, 0.075, 0.019);
    // Soft cushion shadows fade from the back seam to the front of the pad.
    const vertices = seatPad.attributes.position;
    const occlusion = new Float32Array(vertices.count*3);
    for (let i=0;i<vertices.count;i++) {
      const u = Math.abs(vertices.getX(i)*2/seatWidth), z = vertices.getZ(i);
      const light = (1-.54*Math.exp(-36*(z+.139)**2)) * (1-.24*u**4);
      occlusion.fill(light,3*i,3*i+3);
    }
    seatPad.setAttribute("color",new THREE.BufferAttribute(occlusion,3));
    const backPad = paddedBox(seatWidth, 0.575, 0.205, 0.092, 0.034);
    for (let k = 0; k < count; k++) {
      const cx = (k - (count - 1) / 2) * span / count;
      furniturePart(couch, seatPad, wool, cx, 0.442, 0.066);
      furniturePart(couch, backPad, leather, cx, 0.765, -0.241).rotation.x = -0.15;
      pipe(couch, seatWidth * 0.497, 0.398, 0.455, cx, 0.066, seam);
    }
    for (const side of [-1, 1]) {
      const ax = side * (span / 2 + 0.081);
      furniturePart(couch, paddedBox(0.201, 0.46, 0.936, 0.09), leather, ax, 0.481, -0.002);
      furniturePart(couch, paddedBox(0.224, 0.215, 0.942, 0.105, 0.018), leather, ax, 0.713, 0.009);
      pipe(couch, 0.11, 0.469, 0.703, ax, 0.009, welting);
      for (const footZ of [-0.334, 0.343]) {
        furniturePart(couch, new THREE.CylinderGeometry(0.062, 0.042, 0.138, 9), walnut, ax * 0.91, 0.08, footZ);
      }
    }
    return couch;
  }

  // Sweep fabric across a curved path, with persistent lengthwise pleats and a brushed hem.
  function drape(parent, path, cross, width, fabric, fringeMat) {
    const shape = new THREE.CatmullRomCurve3(path.map(p => new THREE.Vector3(...p)));
    const across = new THREE.Vector3(...cross);
    const tangent = new THREE.Vector3(), normal = new THREE.Vector3(), position = new THREE.Vector3();
    const cols = 40, rows = 25;
    const blanket = new THREE.PlaneGeometry(1, 1, cols, rows);
    const fringe = [];
    for (let row = 0; row <= rows; row++) {
      const v = row / rows;
      shape.getTangentAt(v, tangent);
      normal.crossVectors(tangent, across).normalize();
      for (let col = 0; col <= cols; col++) {
        const u = col / cols;
        const pleat = Math.sin(u * 24 + 1.2 * v) * 0.016 + Math.sin(u * 56 - v * 1.6) * 0.006;
        shape.getPointAt(v, position);
        position.addScaledVector(across, (u - 0.5) * width * (0.95 + 0.10 * v));
        position.addScaledVector(normal, 0.032 + pleat);
        position.addScaledVector(tangent, Math.pow(v, 6) * (0.02 * Math.cos(14 * u) + 0.05 * u));
        blanket.attributes.position.setXYZ(row * (cols + 1) + col, position.x, position.y, position.z);
        if (row === rows) {
          const length = 0.04 + 0.014 * Math.sin(76 * u);
          fringe.push({ x: position.x, y: position.y - length * 0.4, z: position.z, sy: length, rz: 0.16 * Math.sin(col) });
        }
      }
    }
    blanket.computeVertexNormals();
    const cloth = fabric.clone();
    cloth.side = THREE.DoubleSide;
    cloth.vertexColors = false;
    furniturePart(parent, blanket, cloth, 0, 0, 0);
    buildInstanced(new THREE.CylinderGeometry(0.0035, 0.005, 1, 4), fringeMat, fringe, parent);
  }
  // A clear seat between two cushions. Rest the folded throw under the
  // fox at the arm, so it follows the slope of the seat and drops off one end.
  const sofaG = seating(-2.51,1.55,.864,2);
  makePillow(foxTex,-.665,.743,.063,-.32,.34,-.166,sofaG,.96);
  makePillow(cabinTex,.662,.751,.025,-.29,-.30,.115,sofaG,1.015);
  drape(sofaG,[[-.607,.555,.024],[-.58,.557,.313],[-.59,.508,.469],
    [-.628,.342,.485],[-.673,.192,.506]],[1,0,0],.462,matCrimsonKnit,matCrimsonVelvet);
  addLantern(-1.32,.024,.53,.94,false);
  const byPiano = seating(-.294,.088,.139,1);
  makePillow(birdTex,-.112,.726,.024,-.342,.195,-.18,byPiano,.865);
  const byStove = seating(3.235,2.685,-1.28,1);
  makePillow(bellsTex,.117,.727,.039,-.32,-.224,.141,byStove,.91);

  // ==========================================================================
  // 8. BUILD ALL BATCHED GARLANDS, BOWS, FLORALS & UNIFIED FAIRY HALO POINTS!
  // ==========================================================================
  buildInstanced(tuftGeo, matSpruce, garlandDarkX, scene);
  buildInstanced(tuftGeo, matSpruceBright, garlandBrightX, scene);
  buildInstanced(sharedBowGeo, matCrimsonVelvet, garlandBowX, scene);
  const garlandBulbInst = buildInstanced(
    new THREE.SphereGeometry(0.022, 5, 4),
    new THREE.MeshBasicMaterial({ color: 0xffe49c }),
    garlandBulbX,
    scene
  );

  // Batched Poinsettias, Holly Leaves & Winter Berries across ALL Vases (3 Draw Calls Total!)
  const petalGeo = new THREE.ConeGeometry(0.036, 0.115, 5);
  petalGeo.scale(1.0, 1.0, 0.22);
  buildInstanced(petalGeo, matHollyRed, floralPetalX, scene);
  buildInstanced(petalGeo, matHollyLeaf, floralLeafX, scene);
  buildInstanced(new THREE.CylinderGeometry(.003,.005,1,4,1,true),matHollyLeaf,floralStems,scene);
  buildInstanced(new THREE.SphereGeometry(0.018, 6, 6), matCrimsonGloss, floralBerryX, scene);

  // Single Unified Fairy-Light, Lantern & Candle Bokeh Halo Points!
  // Put the bloom just in front of each light, respecting the depth of nearby objects.
  for (const item of hangingLanterns) {
    const lamp = item.group;
    const wp = lamp.localToWorld(new THREE.Vector3(0, 0.19, 0.13));
    addBouncePool(wp.x, wp.y, wp.z, 1.05, 1.05, 0xffb865, 0.61);
  }
  addBouncePool(-0.72, 3.86, -2.44, 1.22, 1.22, 0xffbc5b, 0.47);
  addBouncePool(1.36, 1.39, -0.47, 0.55, 0.55, 0xffbe62, 0.44);
  for (const candle of candleFlames) {
    const wp = candle.sprite.getWorldPosition(new THREE.Vector3());
    registerHalo(wp.x, wp.y, wp.z + 0.046, 0xffbb59, 0.84, candle.phase, 2.4, "lo");
  }
  const haloCount = haloEntries.length;
  const haloPosArr = new Float32Array(haloCount * 3);
  const haloColArr = new Float32Array(haloCount * 3);
  for (let i = 0; i < haloCount; i++) {
    const h = haloEntries[i];
    haloPosArr[i * 3] = h.x; haloPosArr[i * 3 + 1] = h.y; haloPosArr[i * 3 + 2] = h.z;
    haloColArr[i * 3] = h.col.r * h.baseAlpha;
    haloColArr[i * 3 + 1] = h.col.g * h.baseAlpha;
    haloColArr[i * 3 + 2] = h.col.b * h.baseAlpha;
  }
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute("position", new THREE.BufferAttribute(haloPosArr, 3));
  haloGeo.setAttribute("color", new THREE.BufferAttribute(haloColArr, 3));
  const haloPoints = new THREE.Points(
    haloGeo,
    new THREE.PointsMaterial({
      map: glowSpriteTex, size: 0.46, vertexColors: true, transparent: true, opacity: 0.81, blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  haloPoints.frustumCulled = false;
  scene.add(haloPoints);

  // Dedicated Crisp Diamond Star-Cross Glint Sparkle Layer across ALL Christmas Decor (1 Draw Call!)
  const sparkleCount = sparkleEntries.length;
  const spPosArr = new Float32Array(sparkleCount * 3);
  const spColArr = new Float32Array(sparkleCount * 3);
  for (let i = 0; i < sparkleCount; i++) {
    const sp = sparkleEntries[i];
    spPosArr[i * 3] = sp.x; spPosArr[i * 3 + 1] = sp.y; spPosArr[i * 3 + 2] = sp.z;
    spColArr[i * 3] = sp.col.r; spColArr[i * 3 + 1] = sp.col.g; spColArr[i * 3 + 2] = sp.col.b;
  }
  const sparkleGeo = new THREE.BufferGeometry();
  sparkleGeo.setAttribute("position", new THREE.BufferAttribute(spPosArr, 3));
  sparkleGeo.setAttribute("color", new THREE.BufferAttribute(spColArr, 3));
  const sparklePoints = new THREE.Points(
    sparkleGeo,
    new THREE.PointsMaterial({
      map: starSpriteTex, size: 0.24, vertexColors: true, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  sparklePoints.frustumCulled = false;
  scene.add(sparklePoints);

  // 170 Twinkling Golden Floating Magic Shimmer Motes indoors
  const DUST_COUNT = 170;
  const dustPos = new Float32Array(DUST_COUNT * 3);
  const dustVel = new Float32Array(DUST_COUNT * 3);
  for (let i = 0; i < DUST_COUNT; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 9.0;
    dustPos[i * 3 + 1] = 0.45 + Math.random() * 4.0;
    dustPos[i * 3 + 2] = -3.2 + Math.random() * 6.4;
    dustVel[i * 3] = (Math.random() - 0.5) * 0.06;
    dustVel[i * 3 + 1] = 0.025 + Math.random() * 0.055;
    dustVel[i * 3 + 2] = Math.random() * Math.PI * 2;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({ map: starSpriteTex, color: 0xffe8aa, size: 0.06, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  scene.add(dustPoints);

  // Reusable 3D Starburst Pool (for musical bell/high accents)
  const BURST_POOL_SIZE = 24;
  const burstPool = [];
  for (let i = 0; i < BURST_POOL_SIZE; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: starSpriteTex, color: 0xffe69c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    sp.visible = false;
    scene.add(sp);
    burstPool.push({ sprite: sp, active: false, age: 0, maxAge: 1, maxScale: 0.55, vy: 0.2 });
  }
  let burstCursor = 0;
  function spawnStarburst3D(strength = 1.0, tint = "gold") {
    const b = burstPool[burstCursor];
    burstCursor = (burstCursor + 1) % BURST_POOL_SIZE;
    b.active = true; b.age = 0;
    b.maxAge = 0.85 + Math.random() * 0.80;
    b.maxScale = (0.14 + Math.random() * 0.22) * strength;
    b.vy = 0.16 + Math.random() * 0.20;
    b.sprite.material.color.setHex(tint === "ice" ? 0xdbeafe : tint === "crimson" ? 0xfda4af : 0xffe49c);
    b.sprite.material.opacity = 0;
    b.sprite.position.set((Math.random() - 0.5) * 6.2, 1.45 + Math.random() * 2.6, -2.8 + Math.random() * 2.8);
    b.sprite.visible = true;
  }

  // ==========================================================================
  // Soft contact occlusion on the floor, rug and coffee table. A single draw call.
  const contactMap = makeCanvasTex(128, (g, s) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "#100402");
    gr.addColorStop(0.4, "#100402df");
    gr.addColorStop(0.74, "#1004025b");
    gr.addColorStop(1, "#10040200");
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  }, { clamp: true });
  const contacts = [
    ...barContacts,
    [-.22,1.88,2.72,2.64],
    ...[sofaG,byPiano,byStove].map(seat => [
      seat.position.x,seat.position.z,seat===sofaG ? 3.54 : 1.94,1.82,seat.rotation.y
    ]),
    [1.62,-.95,2.72,2.8,-.54],[.95,.17,1.68,1.05,-.54],
    [-.72,-2.26,4.15,3.23],[2.38,.46,.93,.93],[3.52,.32,1.84,1.4,-.44,.062],
    [-1.32,.53,.56,.57],[1.56,1.58,.63,.56],
  ];
  for (const [x,z,size] of [[0,-.06,.55],[-.58,.02,.52],[.3,-.08,.37],
    [-.32,.42,.34],[.44,.36,.34],[.05,.44,.65]]) {
    contacts.push([x - .22, z + 1.88, size, size, 0, .499]);
  }
  buildInstanced(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactMap, transparent: true, opacity: 0.92, depthWrite: false }),
    contacts.map(([x,z,sx,sz,ry = 0,y = 0.026]) => ({ x,y,z,sx,sz,ry })));

  // Collapse immobile geometry by shared material. Preserve the local transforms
  // of swinging lamps, the topper, instanced batches and all transparent surfaces.
  function batchCabin() {
    scene.updateMatrixWorld(true);
    const batches = new Map();
    const moving = new Set([topperGroup, ...hangingLanterns.map(item => item.group)]);
    function gather(obj) {
      if (moving.has(obj)) return;
      if (obj.isMesh && !obj.isInstancedMesh && !obj.material.transparent && !obj.children.length) {
        const key = obj.material.id + "/" + Number(obj.castShadow) + Number(obj.receiveShadow);
        if (!batches.has(key)) batches.set(key, []);
        batches.get(key).push(obj);
      }
      for (const child of obj.children) gather(child);
    }
    gather(scene);
    for (const objects of batches.values()) {
      if (objects.length < 2) continue;
      const first = objects[0];
      const parts = objects.map(m => m.geometry.clone().applyMatrix4(m.matrixWorld));
      const batch = new THREE.Mesh(mergeBufferGeos(parts), first.material);
      batch.castShadow = first.castShadow;
      batch.receiveShadow = first.receiveShadow;
      batch.matrixAutoUpdate = false;
      for (const obj of objects) obj.removeFromParent();
      scene.add(batch);
    }
  }
  batchCabin();

  // The entry faces inward from the far wall. Its two sconces and reading lamp
  // are fixed, so bake their falloff into shared vertices instead of adding
  // three more realtime lights to every material in the cabin.
  function buildEntryway() {
    const hall = new THREE.Group();
    hall.position.set(0.45, 0, 8.39);
    hall.rotation.y = Math.PI;
    const batches = new Map();
    const lamps = [[-1.09, 2.17, 0.44, 0.93], [1.09, 2.17, 0.44, 0.93], [-2.84, 1.44, 0.46, 0.74]];
    const brass = 0xe0a85a, walnut = 0x814327, oak = 0xab6841, dark = 0x3f2118;
    const cream = 0xffdfae, pine = 0x376354, red = 0xbf2232;
    const white = 0xffffff;
    function part(geo, tint, x, y, z, map = null, emission = 0) {
      geo.translate(x, y, z);
      const base = new THREE.Color(tint);
      const { position: p, normal: n } = geo.attributes;
      const rgb = new Float32Array(3 * p.count);
      for (let i = 0; i < p.count; i++) {
        const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
        const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
        let light = 0;
        for (const [lx, ly, lz, power] of lamps) {
          const dx = lx - px, dy = ly - py, dz = lz - pz;
          const d2 = dx * dx + dy * dy + dz * dz;
          const diffuse = Math.max(0, (nx * dx + ny * dy + nz * dz) / Math.sqrt(d2 + 0.001));
          light += power * (0.16 + 0.84 * diffuse) / (0.17 + d2);
        }
        const sky = 0.19 + 0.085 * ny;
        rgb.set([base.r * (sky + light + emission),
          base.g * (0.74 * sky + 0.61 * light + emission),
          base.b * (0.61 * sky + 0.31 * light + emission)], 3 * i);
      }
      geo.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
      if (!batches.has(map)) batches.set(map, []);
      batches.get(map).push(geo);
    }
    const box = (x,y,z,w,h,d,tint,map) => part(new THREE.BoxGeometry(w,h,d), tint, x,y,z,map);
    const oval = (x,y,z,w,h,d,tint) => part(new THREE.SphereGeometry(1,12,8).scale(w,h,d), tint,x,y,z);
    const tube = (x,y,z,top,bottom,h,tint) => part(new THREE.CylinderGeometry(top,bottom,h,16),tint,x,y,z);
    const frame = (x,y,z,w,h,r,tint) => {
      for (const side of [-1,1]) {
        box(x+side*(w-r)/2,y,z,r,h,r,tint);
        box(x,y+side*(h-r)/2,z,w-2*r,r,r,tint);
      }
    };
    const shadows = [];
    const shade = (x,y,z,w,h,wall = false) => shadows.push({x,y,z,sx:w,sy:h,rx:wall ? 0 : -Math.PI/2});
    const glow = (x,y,z,size,intensity) => {
      const light = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowSpriteTex, color: 0xffb257, opacity: intensity, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      light.position.set(x,y,z);
      light.scale.set(size,size,1);
      hall.add(light);
    };

    // Tongue-and-groove wall, wainscot, cap rails and exposed posts.
    part(new THREE.PlaneGeometry(10.2,5.1,80,42), white,0,2.55,0,cedarTimberTex);
    for (let i=-25; i<=25; i++) {
      if (Math.abs(i) < 4) continue;
      box(i*0.2,0.44,0.026,0.196,0.88,0.048,i%3 ? walnut : 0x753a22);
    }
    for (const sign of [-1,1]) {
      box(2.95*sign,0.08,0.066,4.3,0.16,0.10,dark);
      box(2.95*sign,0.91,0.085,4.3,0.084,0.15,oak);
      box(2.95*sign,0.844,0.06,4.3,0.048,0.088,dark);
      box(3.64*sign,2.52,0.092,0.18,5.04,0.18,dark);
      for (let j=0; j<3; j++) {
        const x = (1.46+j*0.83)*sign;
        frame(x,0.50,0.073,0.76,0.55,0.021,oak);
      }
    }
    box(0,3.44,0.105,10.14,0.23,0.20,dark);
    box(0,3.31,0.136,10.14,0.035,0.16,oak);

    // Recessed painted door, weathered trim, brass lock and frosted six-pane light.
    shade(0,1.51,0.012,3.4,5.2,true);
    box(0,1.37,0.062,1.54,2.74,0.12,dark);
    part(new THREE.BoxGeometry(1.39,2.61,0.048,8,12), 0x29483f,0,1.34,0.14);
    frame(0,1.368,0.165,1.70,2.90,0.128,walnut);
    frame(0,1.38,0.216,1.56,2.78,0.043,oak);
    box(0,2.81,0.156,1.84,0.124,0.24,walnut);
    box(0,2.89,0.17,1.93,0.046,0.30,oak);
    box(0,0.032,0.17,1.54,0.064,0.30,oak);
    box(0,0.088,0.168,1.32,0.038,0.018,brass);
    for (const sign of [-1,1]) {
      box(sign*0.302,0.61,0.177,0.494,0.762,0.027,pine);
      frame(sign*0.302,0.61,0.19,0.54,0.805,0.038,0x51806a);
      frame(sign*0.302,0.61,0.193,0.437,0.68,0.017,0x22342a);
    }
    const glass = makeCanvasTex(512, (g,s) => {
      const rnd = seeded(38);
      g.drawImage(winterSky.image, 522,222,395,410, 0,0,s,s);
      const frost = g.createLinearGradient(0,0,0,s);
      frost.addColorStop(0,"#9baaaf55"); frost.addColorStop(0.62,"#59759a30");
      frost.addColorStop(1,"#eceddfbb");
      g.fillStyle = frost;
      g.fillRect(0,0,s,s);
      g.fillStyle = "#fff9e4bc";
      for (let i=0;i<440;i++) {
        const d = 0.4+2.75*rnd();
        g.fillRect(s*rnd(),s*rnd(),d,d);
      }
    }, {clamp:true});
    part(new THREE.PlaneGeometry(1.10,1.03,4,4),0xcbdff3,0,1.946,0.184,glass,0.61);
    frame(0,1.946,0.207,1.185,1.117,0.058,0x466653);
    for (const x of [-0.186,0.186]) box(x,1.946,0.203,0.033,1.02,0.046,0x2a443a);
    box(0,1.946,0.205,1.11,0.04,0.05,0x2a443a);
    box(0.558,1.19,0.188,0.092,0.228,0.034,brass);
    oval(0.558,1.224,0.256,0.065,0.061,0.058,0xffca79);
    oval(0.558,1.133,0.206,0.012,0.019,0.006,dark);
    for (const y of [0.32,1.22,2.38]) tube(-0.70,y,0.208,0.023,0.023,0.15,brass);

    // Hand-tied fir wreath with holly, a velvet bow and a hanging ribbon.
    box(0,2.44,0.247,0.05,0.51,0.008,red);
    part(new THREE.TorusGeometry(0.314,0.078,6,32),0x21412a,0,1.956,0.269);
    for (let i=0;i<32;i++) {
      const a = Math.PI*i/16, x=0.31*Math.cos(a), y=1.956+0.31*Math.sin(a);
      part(new THREE.PlaneGeometry(0.224,0.295).rotateZ(a-0.58),white,x,y,0.351+i*0.00045,firSpray,0.38);
      if (i%3===0) oval(x,y,0.386,0.028,0.028,0.025,i%2 ? red : brass);
    }
    part(sharedBowGeo.clone().scale(1.38,1.38,1.38),red,0,1.69,0.403);
    const runner = makeCanvasTex(512,(g,w,h)=>{
      g.fillStyle="#8a3032"; g.fillRect(0,0,w,h);
      g.strokeStyle="#dbac74";
      for (const pad of [9,17,34]) {
        g.lineWidth = pad===17?5:2;
        g.strokeRect(pad,pad,w-2*pad,h-2*pad);
      }
      // A small landscape in the same palette as the woodland rug.
      g.save();
      g.beginPath(); g.rect(36,36,w-72,h-72); g.clip();
      g.fillStyle="#215157"; g.fillRect(36,36,w-72,h-72);
      dot(g,246,122,57,"#ffbc53");
      stitch(g,"M36 188L139 65L209 151L247 116L286 153L360 54L476 187V224H36Z","#c35532");
      stitch(g,"M78 138L139 65L192 130L151 112L137 132L117 106ZM301 133L360 54L431 135L380 103L365 124L350 97Z","#ffebc2");
      stitch(g,"M30 169Q109 131 236 175T488 154V224H30Z","#ebbc78");
      stitch(g,"M32 212Q238 145 484 198V225H32Z","#fff0c5");
      for (const [x,h] of [[54,83],[82,129],[110,71],[392,55],[420,86],[457,139]]) {
        g.save(); g.translate(x,209); g.scale(h/100,h/100);
        stitch(g,"M0 -100L23 -60H14L32 -27H20L41 -1H-41L-20 -27H-32L-14 -60H-23Z","#143c39");
        g.restore();
      }
      g.restore();
      fabric(g,w,614);
    },{height:256,clamp:true});
    part(new THREE.PlaneGeometry(1.95,0.94,10,6).rotateX(-Math.PI/2),white,0,0.012,0.79,runner,0.20);
    for(const s of [-1,1]) for(let i=0;i<22;i++)
      box(s*0.997,0.011,0.356+i*0.041,0.054,0.006,0.008,cream);

    for (const x of [-1.09,1.09]) {
      box(x,2.15,0.05,0.14,0.34,0.10,brass);
      box(x,1.99,0.17,0.046,0.035,0.34,brass);
      tube(x,2.00,0.32,0.12,0.053,0.102,dark);
      part(new THREE.CylinderGeometry(0.092,0.115,0.268,16),0xffc077,x,2.18,0.32,null,2.1);
      tube(x,2.34,0.32,0.048,0.136,0.079,dark);
      oval(x,2.39,0.32,0.03,0.042,0.03,brass);
      glow(x,2.185,0.48,1.70,0.47);
    }

    // A small writing table with a shaded lamp, envelopes and worn books.
    const cx = -2.25;
    shade(cx,0.014,0.36,2.63,1.27);
    shade(cx,0.74,0.162,2.5,1.58,true);
    // Sample a single plank of the existing wall texture in the same batch.
    const desktop = new THREE.BoxGeometry(1.77,.089,.57,18,1,6);
    const grainUV = desktop.attributes.uv;
    for (let i=0;i<grainUV.count;i++) {
      grainUV.setXY(i,(.16+.65*grainUV.getX(i))/cedarTimberTex.repeat.x,
        (.391+.091*grainUV.getY(i))/cedarTimberTex.repeat.y);
    }
    part(desktop,white,cx,.87,.329,cedarTimberTex,.57);
    shade(-1.715,.916,.324,.68,.462);
    shade(-2.216,.916,.458,.48,.284);
    box(cx,0.712,0.33,1.64,0.24,0.48,walnut);
    box(cx,0.17,0.33,1.52,0.06,0.39,walnut);
    for(const side of [-1,1]) {
      for(const z of [0.185,0.524]) tube(cx+side*0.736,0.322,z,0.059,0.034,0.644,dark);
      box(cx+side*0.4,0.72,0.582,0.754,0.19,0.042,oak);
      oval(cx+side*0.4,0.72,0.64,0.039,0.037,0.033,brass);
    }
    tube(-2.84,0.94,0.343,0.11,0.155,0.05,brass);
    oval(-2.84,1.052,0.343,0.099,0.11,0.099,0x346854);
    tube(-2.84,1.20,0.343,0.019,0.022,0.204,brass);
    part(new THREE.CylinderGeometry(0.141,0.239,0.288,24),0xffc781,-2.84,1.416,0.343,null,0.84);
    for (const [y,r] of [[1.265,0.24],[1.566,0.145]]) tube(-2.84,y,0.343,r,r,0.016,walnut);
    glow(-2.84,1.39,0.59,1.24,0.33);
    shade(-2.84,0.92,0.343,0.48,0.44);
    // Gilt ribs and a wax-sealed envelope on the writing table.
    for (let i=0;i<3;i++) {
      const x=-1.715+0.028*Math.sin(2*i), y=.95+i*.071;
      const cover=[red,pine,walnut][i];
      box(x,y,.324,.462,.069,.272,cover);
      if (i===1) box(x,y,.333,.41,.049,.26,cream);
      else for (const dx of [-.182,-.161,.161,.182]) box(x+dx,y,.461,.006,.068,.004,brass);
    }
    for (const a of [-.27,.1]) part(new THREE.BoxGeometry(.303,.009,.175).rotateY(a),
      0xffebc3,-2.216,a<0?.922:.932,.458);
    const letter = makeCanvasTex(256,(g,w,h)=>{
      g.fillStyle="#e7bf85"; g.fillRect(0,0,w,h);
      stitch(g,"M0 148L128 55L256 148Z","#a86c3b");
      stitch(g,"M0 148L128 58L256 148Z","#ffdfab");
      stitch(g,"M0 0L128 97L256 0Z","#b57f4c");
      stitch(g,"M0 0L128 90L256 0Z","#fff2cc");
      stitch(g,"M12 4L128 85L244 4","#d3a568",2);
    },{height:148,clamp:true});
    part(new THREE.PlaneGeometry(.303,.175).rotateX(-Math.PI/2).rotateY(.1),white,-2.216,.937,.458,letter);
    tube(-2.214,.941,.472,.028,.031,.007,red);
    tube(-2.214,.945,.472,.021,.022,.003,0x861c23);
    part(new THREE.TorusGeometry(.021,.0025,5,16).rotateX(-Math.PI/2),0xe13f34,-2.214,.947,.472);
    // A fountain pen lies just beyond the folded paper.
    for (const [offset,length,r,tint] of [[0,.205,.012,dark],[-.082,.008,.013,brass],[.08,.012,.013,brass],[.109,.017,.006,brass]]) {
      part(new THREE.CylinderGeometry(r,r,length,9).rotateZ(-Math.PI/2).rotateY(.29),
        tint,-2.32+offset*Math.cos(.29),.927,.281-offset*Math.sin(.29));
    }
    // The framed print shares the outside landscape's texture.
    shade(cx,2.14,0.012,2.32,1.68,true);
    box(cx,2.177,0.046,1.392,0.891,0.072,cream);
    frame(cx,2.177,0.084,1.502,1.00,0.081,dark);
    frame(cx,2.177,0.089,1.361,0.86,0.014,brass);
    const print = new THREE.PlaneGeometry(1.188,0.675,6,4);
    const uv = print.attributes.uv;
    for(let i=0;i<uv.count;i++) uv.setXY(i,0.307+uv.getX(i)*0.39,0.25+uv.getY(i)*0.444);
    part(print,0xffe3c5,cx,2.177,0.09,winterSky,0.55);

    // Peg rail, a wool coat, two ends of a striped scarf, and a knitted hat.
    box(2.24,2.16,0.065,1.76,0.183,0.111,oak);
    box(2.24,2.30,0.138,1.84,0.068,0.268,walnut);
    addTrimLight(hall,2.24,2.273,.278,1.76);
    for (let i=0;i<5;i++) {
      const x=1.52+0.36*i;
      part(new THREE.CylinderGeometry(0.016,0.02,0.156,8).rotateX(1.23), brass,x,2.16,0.17);
      oval(x,2.19,0.253,0.028,0.028,0.028,brass);
    }
    shade(1.94,1.51,0.124,1.18,1.91,true);
    const coat = new THREE.CylinderGeometry(0.237,0.327,1.11,32,7).scale(1,1,0.426);
    const cp=coat.attributes.position;
    for(let i=0;i<cp.count;i++) {
      const x=cp.getX(i), y=cp.getY(i);
      cp.setZ(i,cp.getZ(i)+0.018*Math.sin(x*47+y*2));
    }
    coat.computeVertexNormals();
    part(coat,0x305545,1.88,1.452,0.254);
    for(const side of [-1,1]) {
      oval(1.88+side*0.178,1.961,0.249,0.122,0.092,0.104,0x345d49);
      part(new THREE.CylinderGeometry(0.099,0.082,0.739,12).rotateZ(side*0.267),
        0x345d49,1.88+side*0.269,1.619,0.243);
      part(new THREE.CylinderGeometry(0.087,0.087,0.06,12).rotateZ(side*0.267),
        0x274338,1.88+side*0.366,1.274,0.243);
      part(paddedBox(0.163,0.317,0.073,0.035).rotateZ(-side*0.48),pine,1.88+side*0.074,1.928,0.327);
      part(paddedBox(0.141,0.135,0.037,0.016).rotateZ(side*0.145),pine,1.88+side*0.149,1.232,0.355);
    }
    oval(1.88,2.037,0.249,0.19,0.134,0.125,pine);
    for (let i=0;i<4;i++) oval(1.88,1.746-0.18*i,0.39,0.022,0.022,0.011,brass);
    shade(2.6,1.58,0.14,0.62,1.50,true);
    for(const s of [-1,1]) {
      const end = s===1 ? 1.24 : 1.04;
      const strip = new THREE.PlaneGeometry(0.18,2.19-end,10,12);
      const pos = strip.attributes.position;
      for (let i=0;i<pos.count;i++) {
        const x=pos.getX(i),y=pos.getY(i);
        pos.setXYZ(i,x+0.04*Math.sin(y*4+s),y,0.024*Math.cos(x*61+y));
      }
      strip.computeVertexNormals();
      part(strip,white,2.6+s*0.067,(end+2.19)/2,0.295+s*0.033,crimsonKnitTex);
      const sx = 2.6+s*0.067+0.04*Math.sin((end-2.19)*2+s);
      for (const d of [0.05,0.10]) box(sx,end+d,0.32+s*0.033,0.181,0.021,0.008,cream);
      for(let i=0;i<11;i++) box(sx-0.078+i*0.016,end-0.026,0.303+s*0.033,0.009,0.065,0.009,red);
    }
    oval(2.6,2.142,0.309,0.147,0.11,0.087,red);
    oval(2.84,2.428,0.167,0.161,0.132,0.114,cream);
    tube(2.84,2.367,0.167,0.166,0.17,0.068,red);
    oval(2.84,2.564,0.167,0.052,0.052,0.052,cream);

    // Narrow boot bench with a tartan cushion and two scuffed leather boots.
    shade(2.2,0.009,0.38,2.49,1.24);
    box(2.24,0.46,0.362,1.85,0.088,0.517,oak);
    box(2.24,0.365,0.366,1.74,0.118,0.431,walnut);
    for(const x of [1.46,3.02]) for(const z of [0.194,0.523]) tube(x,0.18,z,0.061,0.04,0.36,walnut);
    part(paddedBox(1.70,0.12,0.469,0.053,0.012),white,2.24,0.559,0.361,plaidTex);
    for(const side of [-1,1]) {
      const x=1.71+side*0.127,z=0.873+side*0.04;
      shade(x,0.015,z+0.068,0.41,0.644);
      part(paddedBox(0.206,0.052,0.376,0.025).rotateY(side*0.14),dark,x,0.035,z+0.075);
      oval(x+side*0.017,0.108,z+0.121,0.104,0.075,0.148,0x995335);
      tube(x,0.186,z,0.099,0.091,0.266,0x995335);
      tube(x,0.317,z,0.111,0.105,0.058,cream);
      tube(x,0.348,z,0.077,0.077,0.005,dark);
      for(let j=0;j<4;j++) box(x,0.18+0.026*j,z+0.097,0.09,0.01,0.009,0xe5ad74);
    }

    // The lantern spill on the boards is local to the entrance.
    const spill = new THREE.Mesh(new THREE.PlaneGeometry(5.9,3.7),
      new THREE.MeshBasicMaterial({map:glowSpriteTex,color:0xf79e48,transparent:true,
        opacity:0.29,depthWrite:false,blending:THREE.AdditiveBlending}));
    spill.position.set(-0.08,0.004,0.982);
    spill.rotation.x = -Math.PI/2;
    hall.add(spill);
    for (const [map, pieces] of batches) {
      const material = new THREE.MeshBasicMaterial({map, vertexColors:true, alphaTest:map===firSpray?0.31:0});
      hall.add(new THREE.Mesh(mergeBufferGeos(pieces),material));
    }
    buildInstanced(new THREE.PlaneGeometry(1,1),
      new THREE.MeshBasicMaterial({map:contactMap,transparent:true,opacity:0.84,depthWrite:false}),shadows,hall);
    hall.updateMatrix();
    hall.matrixAutoUpdate = false;
    scene.add(hall);
    return hall;
  }
  const entryway = buildEntryway();
  const entryBounds = new THREE.Box3().setFromObject(entryway);
  entryway.visible = false;

  // r147 only tests the untransformed source geometry of an instanced group.
  // Compute the combined bounds once instead, including every instance.
  const cells = [], frustum = new THREE.Frustum(), screen = new THREE.Matrix4();
  scene.updateMatrixWorld(true);
  scene.traverse(obj => {
    if (!obj.isInstancedMesh) return;
    const bounds = new THREE.Box3(), box = new THREE.Box3(), transform = new THREE.Matrix4();
    obj.geometry.computeBoundingBox();
    for (let i = 0; i < obj.count; i++) {
      obj.getMatrixAt(i, transform);
      bounds.union(box.copy(obj.geometry.boundingBox).applyMatrix4(transform));
    }
    cells.push({ obj, bounds: bounds.expandByScalar(0.04).applyMatrix4(obj.matrixWorld) });
  });
  function updateVisibility() {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(screen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // The broad floor glow overlaps the forward wide shot. Test the wall
    // only when the lens faces it, including reverse cuts in the score.
    entryway.visible = camMode === "entry" || ((camMode === "free" ||
      (camMode === "auto" && curLook.z > camera.position.z)) && frustum.intersectsBox(entryBounds));
    // The first shadow bake needs casters outside the camera frustum.
    if (renderer.shadowMap.needsUpdate) return;
    for (const cell of cells) cell.obj.visible = frustum.intersectsBox(cell.bounds);
  }

  // 9. FREE CAMERA CONTROLLER (Orbit + Zoom + Pan + WASD/QE) & PRESETS
  // ==========================================================================
  const CAM_PRESETS = {
    auto: null,
    free: null,
    wide:   { pos: [-0.66, 1.79, 7.15], look: [0.25, 1.62, -1.56], fov: 46.6 },
    hearth: { pos: [1.30, 0.99, 2.81], look: [3.14, 0.80, 0.61], fov: 32 },
    piano:  { pos: [1.86, 1.47, 1.33], look: [1.21, 1.034, -0.305], fov: 34 },
    tree:   { pos: [0.16, 1.91, 2.76], look: [-0.75, 2.01, -2.55], fov: 46 },
    window: { pos: [-2.18, 1.71, -0.25], look: [-2.57, 1.974, -4.48], fov: 36 },
    lounge: { pos: [-0.05, 2.16, 4.38], look: [-1.93, 0.45, 1.65], fov: 41 },
    bar:    { pos: [3.18, 1.76, -0.24], look: [3.422, 1.682, -3.03], fov: 39.5 },
    entry:  { pos: [0.92, 1.47, 3.07], look: [0.45, 1.305, 8.18], fov: 47.5 },
  };
  const titleShot = { pos: [-3.61, 1.63, 6.61], look: [-1.43, 1.65, -1.56], fov: 49 };
  // A cue is a short continuous camera move. Cut only at phrase boundaries,
  // never fly through the furniture to get to the next position. Sample the
  // track directly from song time so pausing, scrubbing and looping agree.
  function makeCameraTrack(score) {
    if (!score) return null;
    const bars = [];
    for (const {b,t} of score.chords) if (bars[b] == null) bars[b] = Math.max(0,t);

    // Bake a gentle lead-line pan in keyboard space. Short ornaments and the
    // left hand shouldn't whip the lens back and forth between notes.
    const panRate = 8;
    const pan = new Float32Array(Math.ceil(score.meta.durationSec*panRate)+2);
    const weights = new Float32Array(pan.length);
    for (const [t,,pitch,velocity,voice] of score.piano) {
      if (voice !== 0 || !keys[pitch-36]) continue;
      const center = t*panRate;
      for (let i=Math.max(0,Math.ceil(center-10));i<=Math.min(pan.length-1,center+10);i++) {
        const w = (1+Math.cos((i-center)*Math.PI/10))*velocity;
        pan[i] += (keys[pitch-36].x-.28)*w;
        weights[i] += w;
      }
    }
    for (let i=0;i<pan.length;i++) pan[i] /= weights[i]+125;

    // Each pose is [eye xyz, subject xyz, horizontal-layout FOV,
    // vertical-layout FOV, optional vertical-layout subject x and y].
    // Small lens accents track selected fills, including off-beat attacks.
    // A fast attack and a two-beat release leave the room steady in between.
    const beat = 60/score.meta.bpm;
    const accents = new Set(["intro_da","head_a1_begun","head_a2_slide","b1_trill","b1_bell",
      "solo_trade","solo_dingdong","solo_trem","reprise_blues","b2_block","b2_32nd",
      "b2_climax","outro_tap","outro_tags","outro_bling"]);
    const hits = (score.cues || []).filter(c=>accents.has(c.id)).map(c=>c.t);
    const shots = [];
    function take(bar, start, control, end, opts={}) {
      const pose = (p,portrait) => {
        const eye = new THREE.Vector3().fromArray(p);
        const aim = new THREE.Vector3(portrait ? p[8] ?? p[3] : p[3],portrait ? p[9] ?? p[4] : p[4],p[5]);
        if (opts.keys) {
          eye.applyMatrix4(pianoGroup.matrixWorld);
          aim.applyMatrix4(pianoGroup.matrixWorld);
        }
        return {eye,aim,lens:portrait ? p[7] : p[6]};
      };
      const rail = (points,portrait) => {
        const [a,b,c] = points.map(p=>pose(p,portrait));
        return {
          eye:new THREE.QuadraticBezierCurve3(a.eye,b.eye,c.eye),
          aim:new THREE.QuadraticBezierCurve3(a.aim,b.aim,c.aim),
          f0:a.lens, f1:b.lens, f2:c.lens
        };
      };
      const points = [start,control,end];
      shots.push({start:bars[bar], stop:bars[opts.hold], follow:opts.follow || 0,
        landscape:rail(points,false),portrait:rail(opts.mobile || points,true)});
    }

    // Unfold the composition of the cover into a wide view at the first downbeat.
    const reveal = [-.66,1.79,7.15,.25,1.62,-1.56,46.6,49,-.63,1.68];
    const revealTall = [-.81,1.98,6.32,-.63,1.68,-2.30,49,49];
    take(1,[...titleShot.pos,...titleShot.look,titleShot.fov,46],
      [-2.26,1.96,7.56,-.35,1.48,-1.4,47,48],reveal,{mobile:[
        [-.81,1.98,6.32,-.63,1.49,-2.3,46,46],
        [-1.27,1.77,6.48,-.6,1.62,-2.3,47,47],revealTall
      ]});
    take(5,reveal,[-.05,1.61,6.89,.36,1.51,-1.44,46,48,-.58],
      [.54,1.42,6.39,.21,1.46,-1.35,45,49,-.64],{mobile:[
        revealTall,[-.61,1.79,6.11,-.57,1.57,-2.25,47,49],
        [-.22,1.54,5.53,-.55,1.63,-2.18,45,50]
      ],hold:8});

    // A reverse angle on the hi-hat restart. Glide past the foreground
    // candles to introduce the entrance before its later detail inserts.
    take(9,[-.225,1.114,.562,.587,1.436,8.09,39,45,.45,1.39],
      [1.542,1.938,2.12,.57,1.293,8.09,43,52,.45,1.32],
      [.86,1.39,3.31,.42,1.41,8.09,44,53,.45,1.46]);

    // Short couplets across the pavilion. Read the menu at eye level,
    // show the drinks once in a medium shot, then tilt up to the marquee.
    take(13,[1.35,1.09,2.91,3.14,.836,.65,34,55,3.37],
      [1.93,.89,2.60,3.24,.766,.69,33,54,3.35],
      [2.25,.764,2.35,3.31,.718,.72,30,52,3.32]);
    take(15,[2.88,1.88,-1.39,2.614,2.037,-3.51,38,57,2.132,2.03],
      [2.46,2.02,-1.537,2.409,2.040,-3.51,39,59,2.114,2.04],
      [2.08,2.093,-1.591,2.343,2.045,-3.51,39,62,2.104,2.04]);
    take(17,[2.792,1.91,-.243,3.525,1.508,-2.64,38,53,3.6,1.6],
      [3.248,1.634,-.415,3.585,1.469,-2.62,37,54,3.57,1.5],
      [3.692,1.646,-.475,3.578,1.442,-2.60,37,55,3.579,1.46]);
    take(19,[1.473,2.20,4.092,2.641,2.81,1.06,33,60,2.586,2.89],
      [2.155,2.477,3.863,2.603,2.935,1.06,31,63,2.58,2.94],
      [2.816,2.757,3.62,2.58,2.991,1.06,29,67]);

    // Follow the snow outside, then let the tree lights answer the trill.
    take(21,[-1.964,1.58,.185,-2.66,1.93,-4.47,40,54,-2.97],
      [-2.678,1.723,-.446,-2.52,1.978,-4.37,36,50,-2.65],
      [-3.203,1.907,-1.194,-2.486,2.047,-4.25,32,44,-2.48]);
    take(25,[-2.235,1.398,.122,-.92,1.79,-2.03,39,52],
      [-1.87,1.81,-.242,-.925,2.15,-2.08,35,52],
      [-1.428,2.187,-.48,-.70,2.5,-2.205,34,50]);
    // Cut to the wreath on the stop-time break. Settle for a bar.
    take(27,[.018,1.744,6.04,.48,1.915,8.073,37,58,.45],
      [.217,1.84,6.224,.467,1.932,8.073,34,55,.45],
      [.416,1.929,6.238,.45,1.946,8.073,35,62],{hold:28});

    // The second pass across the room starts low beside the embroidered throw.
    take(29,[-.672,1.61,4.096,-2.29,.678,1.499,39,63,-2.61],
      [.12,1.931,4.395,-1.996,.527,1.474,40,67,-2.49],
      [.626,2.127,4.247,-1.585,.532,1.644,41,69,-2.27]);
    take(33,[-1.038,1.014,3.415,.285,.74,1.285,45,55,-.235],
      [.007,1.259,3.027,.932,.862,.202,42,54,.689],
      [.979,1.631,2.493,1.205,1.147,-.45,37,56,1.224]);

    // The keys and sheet music share the piano’s local coordinate system.
    take(37,[.613,1.465,2.167,.058,1.073,.51,36,58],
      [.254,1.415,2.117,.053,1.004,.637,36,56],
      [-.219,1.224,1.946,.093,.964,.682,35,54],{keys:true});
    // One bar of the drummer's answer, then back to the right hand.
    take(40,[3.689,1.694,.231,5.352,2.069,-.599,34,56,5.35,2.063],
      [3.777,1.835,.113,5.352,2.072,-.542,33,56],
      [3.857,1.937,.028,5.352,2.075,-.49,32,56]);
    take(41,[-.688,1.078,1.315,.09,.829,.715,29,47,.186],
      [-.262,1.224,1.426,.239,.824,.718,33,49,.277],
      [.24,1.305,1.40,.342,.833,.721,36,52,.367],{keys:true,follow:.70});
    take(43,[.241,1.263,1.469,.03,1.155,.467,36,64,.015],
      [.035,1.23,1.556,.013,1.144,.469,36,66],
      [-.24,1.201,1.62,-.012,1.137,.478,36,67],{keys:true});
    take(45,[.452,2.113,1.545,.19,.868,.709,34,57],
      [.197,2.132,1.197,.129,.85,.704,36,58],
      [-.249,2.016,1.488,.131,.906,.656,36,58],{keys:true,follow:.45});
    take(49,[2.065,1.42,1.241,1.336,.992,-.247,33,50],
      [1.816,1.657,2.41,1.048,1.218,-.601,39,53,1.12],
      [1.416,1.724,3.764,.531,1.551,-1.298,43,52,.471]);

    // The returning theme opens out across the whole room.
    take(53,[1.64,1.894,5.479,.33,1.48,-1.624,48,53,-.38],
      [-.476,2.51,5.607,.012,1.48,-1.8,48,54,-.605],
      [-2.359,1.947,4.852,-.462,1.588,-1.744,47,56,-.72]);
    // Two smaller motifs from the opposite wall: lamp to letter,
    // then the pool of light under the peg rail and the winter coat.
    take(57,[2.125,1.358,5.432,2.788,1.544,8.07,46,55,2.80,1.54],
      [2.784,1.693,5.917,2.755,1.166,8.021,39,52,2.82,1.24],
      [3.191,1.882,6.379,2.732,1.069,7.954,37,50,2.712,1.046]);
    take(59,[-.672,1.55,4.992,-1.579,1.661,8.135,41,57,-1.727,1.637],
      [-1.562,1.428,5.062,-1.634,1.47,8.078,46,59,-1.774,1.477],
      [-2.087,1.174,4.868,-1.526,1.24,8.039,49,60,-1.716,1.293]);
    take(61,[-.338,1.533,1.934,.05,1.059,.608,37,57],
      [.129,1.391,1.886,.126,.95,.652,35,54],
      [.793,1.314,1.573,.249,.879,.69,32,48],{keys:true,follow:.5});
    // Match the eight-note ascent into the rising shot of the tree.
    take(63,[-.246,1.332,1.512,.143,.842,.72,27,46],
      [.063,1.455,1.484,.242,.865,.711,28,47],
      [.516,1.644,1.397,.472,.865,.72,29,48],{keys:true,follow:.24});
    take(65,[.231,1.652,1.155,-.742,2.007,-2.224,48,56],
      [-.23,2.579,.854,-.754,3.477,-2.377,41,50],
      [-1.152,3.111,.317,-.729,3.636,-2.49,30,41],{hold:67});
    take(69,[-1.918,1.695,3.635,-.842,2.017,-2.296,43,51,-.733],
      [-.745,1.391,4.127,-.524,1.811,-2.207,45,52,-.61],
      [.55,1.41,4.637,-.12,1.585,-1.545,46,52,-.429]);

    // Return to the front door just above the runner, looking up past the
    // boots. Three single-bar replies light up the sign, keys and hearth.
    take(73,[-1.796,.386,5.253,-.322,.623,7.92,44,59,-.965,.69],
      [-.927,.545,4.67,.136,1.162,8.091,44,58,-.118,1.176],
      [-.207,1.008,4.176,.425,1.462,8.09,43,56,.45,1.478]);
    take(75,[3.268,2.797,3.896,2.582,2.954,1.05,24,63],
      [3.046,2.876,3.808,2.58,2.973,1.05,23,64],
      [2.815,2.959,3.735,2.58,2.983,1.05,22,65]);
    take(76,[.652,1.171,1.387,.153,.845,.725,28,51],
      [.61,1.191,1.37,.157,.854,.713,28,51],
      [.552,1.219,1.36,.161,.862,.702,28,51],{keys:true});
    take(77,[2.528,.746,2.124,3.328,.693,.718,25,43],
      [2.595,.752,2.098,3.333,.692,.714,25,43],
      [2.66,.749,2.065,3.347,.694,.712,24,42]);
    take(78,[.947,1.45,5.342,.321,1.364,-1.497,45,52,-.472],
      [.082,1.774,6.708,.33,1.577,-1.55,46,51,-.549],
      reveal,{hold:81});

    const alongKeys = new THREE.Vector3(1,0,0).applyQuaternion(pianoGroup.quaternion);
    return (time,portrait,eye,aim) => {
      let i = shots.length-1;
      while (i>0 && time<shots[i].start) i--;
      const shot = shots[i], rail = portrait ? shot.portrait : shot.landscape;
      const end = shot.stop ?? shots[i+1]?.start ?? score.meta.durationSec;
      const p = THREE.MathUtils.clamp((time-shot.start)/(end-shot.start),0,1);
      const u = p*p*(3-2*p);
      rail.eye.getPoint(u,eye);
      rail.aim.getPoint(u,aim);
      if (shot.follow) {
        const key = time*panRate, k = Math.floor(key);
        const bias = THREE.MathUtils.lerp(pan[k],pan[k+1],key-k)*shot.follow;
        aim.addScaledVector(alongKeys,bias);
        eye.addScaledVector(alongKeys,bias*.45);
      }
      const lens = rail.f0*(1-u)*(1-u) + 2*rail.f1*u*(1-u) + rail.f2*u*u;
      for (const hit of hits) {
        const elapsed = (time-hit)/beat;
        if (elapsed < 0 || elapsed >= 2) continue;
        const a = elapsed < .3 ? elapsed/.3 : (2-elapsed)/1.7;
        return lens * (1-.019*a*a*(3-2*a));
      }
      return lens;
    };
  }
  const sampleShot = makeCameraTrack(window.SONG_DATA);

  const welcome = document.getElementById("welcomeOverlay");
  const curLook = new THREE.Vector3().fromArray(titleShot.look);
  let camMode = "auto";
  let firstShot = true;
  let onCameraModeChange = null;

  const freeTarget = new THREE.Vector3(0.18, 1.66, -1.55);
  const freeDesiredPos = new THREE.Vector3(0.05, 2.18, 7.15);
  let freeYaw = 0, freePitch = 0.08, freeRadius = 8.0;

  function syncFreeFromCurrent() {
    freeTarget.copy(curLook);
    const offset = _vA.subVectors(camera.position, freeTarget);
    freeRadius = Math.max(1.2, Math.min(11.5, offset.length()));
    freeYaw = Math.atan2(offset.x, offset.z);
    freePitch = Math.max(-0.55, Math.min(0.85, Math.asin(Math.max(-0.99, Math.min(0.99, offset.y / freeRadius)))));
    freeDesiredPos.copy(camera.position);
  }

  function enterFreeMode() {
    if (camMode !== "free") {
      syncFreeFromCurrent();
      camMode = "free";
      if (typeof onCameraModeChange === "function") onCameraModeChange("free");
    }
  }

  function clampInsideTerrace(vec) {
    vec.x = Math.max(-4.2, Math.min(4.8, vec.x));
    vec.y = Math.max(0.65, Math.min(4.45, vec.y));
    vec.z = Math.max(-3.15, Math.min(7.55, vec.z));
    return vec;
  }

  function updateFreeDesiredFromSpherical() {
    const cosP = Math.cos(freePitch);
    freeDesiredPos.set(
      freeTarget.x + Math.sin(freeYaw) * cosP * freeRadius,
      freeTarget.y + Math.sin(freePitch) * freeRadius,
      freeTarget.z + Math.cos(freeYaw) * cosP * freeRadius
    );
    clampInsideTerrace(freeDesiredPos);
  }

  let dragging = false, dragMode = "orbit", lastPtrX = 0, lastPtrY = 0;
  let mouseNX = 0, mouseNY = 0, pinchDist = 0, lastInput = 0;
  function markActivity() { lastInput = performance.now(); }
  for (const event of ["pointermove", "pointerdown", "wheel", "keydown", "resize"]) {
    window.addEventListener(event, markActivity, { passive: true });
  }

  canvas.style.cursor = "grab";
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.button !== 2) return;
    dragging = true;
    dragMode = (e.button === 2 || e.shiftKey) ? "pan" : "orbit";
    lastPtrX = e.clientX; lastPtrY = e.clientY;
    enterFreeMode();
    canvas.style.cursor = "grabbing";
    if (canvas.setPointerCapture) { try { canvas.setPointerCapture(e.pointerId); } catch (_) {} }
  });

  window.addEventListener("pointermove", (e) => {
    mouseNX = (e.clientX / window.innerWidth - 0.5) * 2;
    mouseNY = (e.clientY / window.innerHeight - 0.5) * 2;
    if (!dragging) return;
    const dx = e.clientX - lastPtrX, dy = e.clientY - lastPtrY;
    lastPtrX = e.clientX; lastPtrY = e.clientY;

    if (dragMode === "orbit") {
      freeYaw -= dx * 0.0055;
      freePitch = Math.max(-0.55, Math.min(0.85, freePitch + dy * 0.0045));
      updateFreeDesiredFromSpherical();
    } else {
      const panSpeed = 0.0045 * Math.max(1.5, freeRadius * 0.45);
      camera.getWorldDirection(_vFwd);
      _vRight.crossVectors(_vFwd, _up).normalize();
      _vMove.set(0, 0, 0).addScaledVector(_vRight, -dx * panSpeed);
      _vMove.y += dy * panSpeed;
      freeTarget.add(_vMove);
      freeTarget.x = Math.max(-4.5, Math.min(4.8, freeTarget.x));
      freeTarget.y = Math.max(0.45, Math.min(4.1, freeTarget.y));
      freeTarget.z = Math.max(-8.0, Math.min(8.38, freeTarget.z));
      updateFreeDesiredFromSpherical();
    }
  }, { passive: true });

  window.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    canvas.style.cursor = "grab";
  });

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    enterFreeMode();
    freeRadius = Math.max(1.3, Math.min(10.8, freeRadius * (1 + Math.sign(e.deltaY) * 0.11)));
    updateFreeDesiredFromSpherical();
  }, { passive: false });

  canvas.addEventListener("dblclick", () => {
    if (curLook.z > camera.position.z) firstShot = true;
    camMode = "wide";
    if (typeof onCameraModeChange === "function") onCameraModeChange("wide");
  });

  canvas.addEventListener("touchstart", (e) => {
    if (e.touches.length === 2) {
      dragging = false;
      pinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      enterFreeMode();
    }
  }, { passive: true });
  canvas.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2 && pinchDist > 0) {
      const nd = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const scale = pinchDist / Math.max(20, nd);
      pinchDist = nd;
      freeRadius = Math.max(1.3, Math.min(10.8, freeRadius * scale));
      updateFreeDesiredFromSpherical();
    }
  }, { passive: true });

  const pressedKeys = new Set();
  const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE"]);
  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || renderPaused || !welcome.classList.contains("hidden")) return;
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    if (MOVE_KEYS.has(e.code)) { pressedKeys.add(e.code); enterFreeMode(); }
  });
  window.addEventListener("keyup", (e) => { pressedKeys.delete(e.code); });
  window.addEventListener("blur", () => pressedKeys.clear());

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    currentDpr = pixelBudget();
    renderer.setPixelRatio(currentDpr);
    renderer.setSize(innerWidth, innerHeight);
  });

  // ==========================================================================
  // STATE & PUBLIC API (100% Compatible with mv_player.js)
  // ==========================================================================
  const state = {
    t: 0, playing: false, lo: 0.18, mid: 0.18, hi: 0.12,
    sectionId: "intro", sectionEnergy: 0.84, harmonicFunc: "T",
    kickPulse: 0, snarePulse: 0, bellPulse: 0,
    activePitchSet: new Set(),
  };
  const HARMONIC_LIGHT_PALETTE = {
    T:  { tree: new THREE.Color(0xffb64e), rim: new THREE.Color(0x78b4f4), flare: new THREE.Color(0xffe6a6) },
    S:  { tree: new THREE.Color(0xffc970), rim: new THREE.Color(0x6fd8ce), flare: new THREE.Color(0xeefcf6) },
    D:  { tree: new THREE.Color(0xff923c), rim: new THREE.Color(0x88b2ec), flare: new THREE.Color(0xffbe74) },
    SD: { tree: new THREE.Color(0xff8460), rim: new THREE.Color(0xc292dc), flare: new THREE.Color(0xffb4a8) },
    M:  { tree: new THREE.Color(0xffb676), rim: new THREE.Color(0xb694f4), flare: new THREE.Color(0xead6ff) },
  };
  const curTreeTint = new THREE.Color(0xffb64e);
  const curRimTint = new THREE.Color(0x78b4f4);
  const curFlareTint = new THREE.Color(0xffe6a6);
  let externalFrameCallback = null;
  let renderPaused = false;

  window.MV_SCENE = {
    is3D: true,
    setRenderPaused(paused) { renderPaused = Boolean(paused); },
    setCameraMode(mode) {
      if (mode === "free") enterFreeMode();
      else if (mode in CAM_PRESETS) {
        // Cut across the reverse angle without interpolating through the camera.
        if ((mode === "entry") !== (curLook.z > camera.position.z)) firstShot = true;
        camMode = mode;
        if (typeof onCameraModeChange === "function") onCameraModeChange(mode);
      }
    },
    onCameraChange(cb) { onCameraModeChange = cb; },
    onBeforeRender(cb) { externalFrameCallback = cb; },
    updateAudioState(s) {
      state.t = s.t; state.playing = s.playing;
      state.treePulse = s.treePulse;
      state.lo = state.lo * 0.70 + s.lo * 0.30;
      state.mid = state.mid * 0.72 + s.mid * 0.28;
      state.hi = state.hi * 0.68 + s.hi * 0.32;
      state.sectionId = s.sectionId; state.sectionEnergy = s.sectionEnergy;
      if (s.harmonicFunc) state.harmonicFunc = s.harmonicFunc;
      state.activePitchSet.clear();
      if (Array.isArray(s.activePitches)) {
        for (let i = 0; i < s.activePitches.length; i++) state.activePitchSet.add(s.activePitches[i]);
      }
      if (s.kickHit > 0) state.kickPulse = Math.max(state.kickPulse, s.kickHit);
      if (s.snareHit > 0) state.snarePulse = Math.max(state.snarePulse, s.snareHit);
      if (s.bellHit > 0) {
        state.bellPulse = Math.max(state.bellPulse, s.bellHit);
        const count = s.t > 138 ? 2 : 1;
        for (let k = 0; k < count; k++) {
          spawnStarburst3D(0.85 + s.bellHit * 0.5, s.t > 138 && k % 2 === 0 ? "ice" : "gold");
        }
      }
    },
    burst(strength = 1.1) {
      for (let i = 0; i < 6; i++) spawnStarburst3D(strength, i % 3 === 0 ? "ice" : "gold");
    },
  };

  // ==========================================================================
  // 10. Animation loop and adaptive resolution
  // ==========================================================================
  // Leave room for rAF timestamp rounding on 90 Hz panels. Faster screens
  // skip redundant draws, e.g. 120 Hz renders at 60, 144 Hz at 72.
  const minFrameMs = 1000 / 90 - 0.25;
  let measuredMs = 0, samples = 0, lastRender = -Infinity;
  function animate(now) {
    requestAnimationFrame(animate);
    if (document.hidden) return;
    const rawDtMs = now - lastRender;
    const idle = !state.playing && !dragging && pressedKeys.size === 0 && now - lastInput > 1400;
    if (!renderPaused && rawDtMs < (idle ? 40 : minFrameMs)) return;
    if (externalFrameCallback) externalFrameCallback(now);
    if (renderPaused) return;
    const dt = Math.min(0.065, rawDtMs / 1000);
    lastRender = now;
    const clock = now * 0.001;
    // Ignore startup and tab switches. Change resolution only on a sustained trend.
    if (state.playing && rawDtMs > 0 && rawDtMs < 180) {
      measuredMs += rawDtMs;
      samples++;
      if (measuredMs > 2400) {
        const avg = measuredMs / samples;
        const cap = pixelBudget();
        const next = avg > 30 ? Math.max(cap * 0.68, currentDpr * 0.86)
          : avg < 18.5 ? Math.min(cap, currentDpr * 1.075) : currentDpr;
        if (Math.abs(next - currentDpr) > 0.01) {
          currentDpr = next;
          renderer.setPixelRatio(next);
        }
        measuredMs = samples = 0;
      }
    }

    state.kickPulse = Math.max(0, state.kickPulse - dt * 3.5);
    state.snarePulse = Math.max(0, state.snarePulse - dt * 4.2);
    state.bellPulse = Math.max(0, state.bellPulse - dt * 1.9);

    let bloom = 1.0;
    if (state.playing && state.t < 3.8) {
      const u = Math.max(0, Math.min(1, state.t / 3.64));
      bloom = 0.78 + 0.22 * ((1 - Math.exp(-4.5 * u)) / (1 - Math.exp(-4.5)));
    } else if (!state.playing && state.t === 0) {
      bloom = 0.94;
    }
    renderer.toneMappingExposure = 0.87 + 0.17 * bloom + (state.sectionId === "bridge_2" ? 0.04 : 0);

    // Romantic Classic Cinema Lighting + Subtle Harmonic Mood Breathing
    const hfPal = HARMONIC_LIGHT_PALETTE[state.harmonicFunc] || HARMONIC_LIGHT_PALETTE.T;
    const tintLerp = Math.min(1, dt * 2.4);
    curTreeTint.lerp(hfPal.tree, tintLerp);
    curRimTint.lerp(hfPal.rim, tintLerp);
    curFlareTint.lerp(hfPal.flare, tintLerp);
    treeCoreLight.color.copy(curTreeTint);
    windowMoonRimLight.color.setHex(0xd1beb2).lerp(curRimTint, 0.34);

    const fireEnergy = (0.70 + state.lo * 0.58 + state.kickPulse * 0.42 + (state.sectionEnergy - 0.84) * 0.55) * bloom;
    const flicker = Math.sin(clock * 11.4) * 0.24 + Math.cos(clock * 17.3) * 0.15;
    stoveFireLight.intensity = (4.8 + fireEnergy * 1.25 + flicker) * bloom;
    terraceShadowSpot.intensity = (2.05 + state.mid * 0.34) * bloom;
    leftPorchLight.intensity = (2.12 + fireEnergy * 0.24) * bloom;
    treeCoreLight.intensity = (2.1 + state.hi * 0.53 + state.bellPulse * 0.27) * bloom;
    pianoBarLight.intensity = (0.97 + state.mid * 0.20 + state.bellPulse * 0.12) * bloom;
    windowMoonRimLight.intensity = (1.71 + state.hi * 0.1) * bloom;
    burningLogMat.emissiveIntensity = 0.58 + 0.18 * fireEnergy;
    hearthBloom.material.opacity = (0.17 + fireEnergy * 0.064 + flicker * 0.028) * bloom;

    // Subtle Breathing Volumetric Moonlight Shafts, Warm Bounce-Wash Pools & Anamorphic Cinema Flares
    for (let i = 0; i < cinemaVolShafts.length; i++) {
      const vs = cinemaVolShafts[i];
      vs.mat.opacity = 0.56 * vs.baseOp * (0.82 + 0.18 * Math.sin(clock * 0.85 + vs.phase) + (i < 2 ? state.hi * 0.22 : state.lo * 0.18)) * bloom;
    }
    for (let i = 0; i < bouncePools.length; i++) {
      const bp = bouncePools[i];
      bp.mat.opacity = 0.72 * bp.baseOp * (0.84 + 0.16 * Math.sin(clock * 2.4 + bp.phase) + (i === 0 ? fireEnergy * 0.28 : state.mid * 0.18)) * bloom;
    }
    for (let i = 0; i < cinemaFlares.length; i++) {
      const cf = cinemaFlares[i];
      const bv = cf.band === "lo" ? state.lo : cf.band === "mid" ? state.mid : state.hi;
      const pulse = 0.78 + 0.22 * Math.sin(clock * 2.1 + cf.phase) + bv * 0.35 + (i === 0 ? state.bellPulse * 0.55 : 0);
      cf.mat.opacity = cf.baseOp * pulse * bloom * 0.19;
      if (i === 0) cf.mat.color.copy(curFlareTint);
      cf.sprite.scale.set(cf.sx * (0.92 + pulse * 0.14), cf.sy * (0.94 + pulse * 0.08), 1);
    }

    fireUniforms.seconds.value = clock;
    fireUniforms.heat.value = fireEnergy;

    // Rising Embers
    const eArr = emberGeo.attributes.position.array;
    const eSpeed = 0.75 + fireEnergy * 0.48;
    for (let i = 0; i < EMBER_COUNT; i++) {
      const i3 = i * 3;
      let ey = eArr[i3 + 1] + emberVel[i * 2] * dt * eSpeed;
      let ex = eArr[i3] + Math.sin(clock * 3.5 + emberVel[i * 2 + 1]) * 0.14 * dt;
      if (ey > 1.06) { ey = 0.42; ex = (Math.random() - 0.5) * 0.74; }
      eArr[i3] = ex; eArr[i3 + 1] = ey;
    }
    emberGeo.attributes.position.needsUpdate = true;

    // Candle Flames
    for (let i = 0; i < candleFlames.length; i++) {
      const cf = candleFlames[i];
      const s = 0.88 + 0.16 * Math.sin(clock * 9.6 + cf.phase) + 0.06 * Math.cos(clock * 14.8 + cf.phase);
      cf.sprite.scale.set(0.072 * (0.94 + s * 0.06), 0.122 * s, 1);
    }

    // Gentle Candlelight Sway on Hanging Wrought-Iron Lanterns
    for (let i = 0; i < hangingLanterns.length; i++) {
      const hl = hangingLanterns[i];
      hl.group.rotation.z = Math.sin(clock * 0.9 + hl.phase) * 0.022;
      hl.group.rotation.x = Math.cos(clock * 0.7 + hl.phase) * 0.014;
    }

    // The baubles lead and the little stars answer, climbing from base to tip.
    const pulse = state.playing ? state.treePulse : null;
    for (let zone = 0; zone < 3; zone++) {
      ballLevels[zone] = 0.09 + (pulse ? 0.96 * pulse.balls[zone] : 0);
      starLevels[zone] = 0.46 + (pulse ? 2.46 * pulse.stars[zone] : 0);
    }
    {
      for (let i = 0; i < treeLightsMeta.length; i++) {
        const tl = treeLightsMeta[i];
        const wave = 0.5 + 0.5 * Math.sin(tl.u * 9.5 - clock * 3.2);
        const glint = tl.flasher ? Math.pow(0.5 + 0.5 * Math.sin(clock * 4.4 + tl.phase), 6) * 0.85 : 0;
        const lum = 0.55 + 0.35 * Math.sin(clock * 3.0 + tl.phase) + wave * 0.32 + glint + state.hi * 0.34;
        _tmpCol.copy(tl.baseCol).multiplyScalar(1.55 + lum * 1.14);
        treeBulbInst.setColorAt(i, _tmpCol);
      }
      treeBulbInst.instanceColor.needsUpdate = true;

      if (garlandBulbInst) {
        for (let i = 0; i < garlandBulbX.length; i++) {
          const flash = Math.pow(0.5 + 0.5 * Math.sin(clock * 3.4 + garlandBulbX[i].phase), 4) * 0.32;
          const lum = 0.68 + 0.28 * Math.sin(clock * 2.4 + garlandBulbX[i].phase) + flash + state.mid * 0.22;
          _tmpCol.setHSL(0.105, 0.86, Math.min(0.98, 0.54 + lum * 0.30));
          garlandBulbInst.setColorAt(i, _tmpCol);
        }
        garlandBulbInst.instanceColor.needsUpdate = true;
      }

      const hCol = haloGeo.attributes.color.array;
      for (let i = 0; i < haloCount; i++) {
        const h = haloEntries[i];
        const bandVal = h.band === "lo" ? state.lo : h.band === "mid" ? state.mid : state.hi;
        const power = h.ornament ? h.ornament.levels[h.ornament.zone]
          : 0.62 + 0.38 * Math.sin(clock * h.speed + h.phase) + bandVal * 0.44;
        const a = Math.min(0.98, h.baseAlpha * power * bloom);
        hCol[i * 3] = h.col.r * a;
        hCol[i * 3 + 1] = h.col.g * a;
        hCol[i * 3 + 2] = h.col.b * a;
      }
      haloGeo.attributes.color.needsUpdate = true;

      // Crisp Sparkling Diamond Star-Cross Glints across Tree Baubles, Stars, Wreath & Window Crystal Drops!
      const sCol = sparkleGeo.attributes.color.array;
      const musicSparkleBoost = 0.18 + state.hi * 0.65 + state.bellPulse * 0.85;
      for (let i = 0; i < sparkleCount; i++) {
        const sp = sparkleEntries[i];
        const power = sp.ornament ? sp.ornament.levels[sp.ornament.zone]
          : Math.pow(0.5 + 0.5 * Math.sin(clock * sp.speed + sp.phase), 5) * (0.85 + musicSparkleBoost);
        const inten = Math.min(1.45, (0.08 + power * sp.peak) * bloom);
        sCol[i * 3] = sp.col.r * inten;
        sCol[i * 3 + 1] = sp.col.g * inten;
        sCol[i * 3 + 2] = sp.col.b * inten;
      }
      sparkleGeo.attributes.color.needsUpdate = true;
    }

    dustMat.opacity = (0.25 + 0.08 * Math.sin(clock * 1.3) + state.hi * 0.085) * bloom;

    topperGroup.rotation.y = 0.17 * Math.sin(clock * 0.33);
    const crown = pulse ? pulse.crown : 0;
    // The chase repeats at the song's 132 bpm. During the title the lamps
    // idle slowly, then the score clock keeps them aligned even after a seek.
    const cycle = state.t > 0 ? state.t*sweepsPerSecond : clock*.17;
    marquee.set(cycle%1, .12+.38*state.bellPulse+.24*crown);
    trimLight.opacity = .69+.055*Math.sin(clock*1.62)+.08*crown;
    clockNeedle.rotation.x = (Math.floor(state.t)+11)*Math.PI/30;

    topperOuter.material.emissiveIntensity = 2.15 + 1.65 * crown;
    topperGlow.material.opacity = 0.31 + 0.37 * crown;
    const tGlowS = 0.93 + 0.49 * crown;
    topperGlow.scale.set(tGlowS, tGlowS, 1);

    const keyLerp = 1 - Math.exp(-dt * 48);
    let changed = false, recolored = false;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i], active = state.activePitchSet.has(k.pitch);
      if (active !== k.active) {
        k.active = active;
        keyboard.setColorAt(i, active ? strike : k.color);
        recolored = true;
      }
      const target = active ? 1 : 0;
      if (k.dip === target) continue;
      k.dip += (target - k.dip) * keyLerp;
      if (Math.abs(target - k.dip) < 0.004) k.dip = target;
      _dummy.position.set(k.x, k.y - 0.014 * k.dip, k.z);
      _dummy.rotation.set(0.09 * k.dip, 0, 0);
      _dummy.scale.set(k.sx, k.sy, k.sz);
      _dummy.updateMatrix();
      keyboard.setMatrixAt(i, _dummy.matrix);
      changed = true;
    }
    if (changed) keyboard.instanceMatrix.needsUpdate = true;
    if (recolored) keyboard.instanceColor.needsUpdate = true;

    // Coffee Mug Rising Steam Wisps
    for (let i = 0; i < steamWisps.length; i++) {
      const sw = steamWisps[i];
      const p = (clock * 0.32 + sw.phase) % 1;
      sw.sprite.position.y = sw.baseY + p * 0.42;
      sw.sprite.position.x = sw.baseX + Math.sin(clock * 2.1 + sw.phase * 6) * 0.032;
      sw.sprite.material.opacity = Math.sin(p * Math.PI) * sw.opacity;
      const sc = 0.10 + p * 0.16;
      sw.sprite.scale.set(sc, sc * 1.72, 1);
    }

    // Floating Warm Motes
    const dArr = dustGeo.attributes.position.array;
    for (let i = 0; i < DUST_COUNT; i++) {
      const i3 = i * 3;
      let dx = dArr[i3] + (dustVel[i3] + Math.sin(clock * 0.45 + dustVel[i3 + 2]) * 0.035) * dt;
      let dy = dArr[i3 + 1] + dustVel[i3 + 1] * dt;
      if (dy > 4.4) dy = 0.45;
      if (dx < -4.4) dx = 4.4; else if (dx > 4.4) dx = -4.4;
      dArr[i3] = dx; dArr[i3 + 1] = dy;
    }
    dustGeo.attributes.position.needsUpdate = true;

    // Gentle Outdoor 3D Snowfall
    const windSpeed = state.t < 6.5 ? 1.45 : state.t > 136 ? 1.55 : state.sectionId === "bridge_2" ? 1.25 : 0.85;
    const sArr = snowGeo.attributes.position.array;
    for (let i = 0; i < SNOW_COUNT; i++) {
      const i3 = i * 3;
      let sx = sArr[i3] + (snowVel[i3] * windSpeed + Math.sin(clock * 1.05 + snowVel[i3 + 2]) * 0.14) * dt;
      let sy = sArr[i3 + 1] - snowVel[i3 + 1] * dt * (0.85 + windSpeed * 0.25);
      if (sy < -0.4) { sy = 8.6; sx = (Math.random() - 0.5) * 20; }
      if (sx < -10.2) sx = 10.2; else if (sx > 10.2) sx = -10.2;
      sArr[i3] = sx; sArr[i3 + 1] = sy;
    }
    snowGeo.attributes.position.needsUpdate = true;

    // Reusable Starburst Pool
    for (let i = 0; i < BURST_POOL_SIZE; i++) {
      const b = burstPool[i];
      if (!b.active) continue;
      b.age += dt;
      if (b.age >= b.maxAge) { b.active = false; b.sprite.visible = false; continue; }
      const p = b.age / b.maxAge;
      b.sprite.position.y += b.vy * dt;
      const sc = b.maxScale * (0.45 + Math.sin(p * Math.PI) * 0.85);
      b.sprite.scale.set(sc, sc, 1);
      b.sprite.material.opacity = Math.sin(p * Math.PI) * 0.44;
    }

    // Camera Update: Free Roam OR Preset / Auto Choreography
    if (camMode === "free") {
      if (pressedKeys.size > 0) {
        const moveSpd = 3.2 * dt;
        camera.getWorldDirection(_vFwd);
        _vFwd.y = 0;
        if (_vFwd.lengthSq() > 1e-4) _vFwd.normalize();
        _vRight.crossVectors(_vFwd, _up).normalize();
        _vMove.set(0, 0, 0);
        if (pressedKeys.has("KeyW")) _vMove.addScaledVector(_vFwd, moveSpd);
        if (pressedKeys.has("KeyS")) _vMove.addScaledVector(_vFwd, -moveSpd);
        if (pressedKeys.has("KeyD")) _vMove.addScaledVector(_vRight, moveSpd);
        if (pressedKeys.has("KeyA")) _vMove.addScaledVector(_vRight, -moveSpd);
        if (pressedKeys.has("KeyE")) _vMove.y += moveSpd * 0.75;
        if (pressedKeys.has("KeyQ")) _vMove.y -= moveSpd * 0.75;

        const nextPos = _vB.copy(freeDesiredPos).add(_vMove);
        clampInsideTerrace(nextPos);
        const appliedDelta = _vMove.subVectors(nextPos, freeDesiredPos);
        freeDesiredPos.copy(nextPos);
        freeTarget.add(appliedDelta);
      }
      const damp = 1 - Math.exp(-dt * 10.5);
      camera.position.lerp(freeDesiredPos, damp);
      curLook.lerp(freeTarget, damp);
      camera.lookAt(curLook);
    } else {
      const auto = camMode === "auto";
      const portrait = camera.aspect < 0.94;
      const opening = auto && welcome && !welcome.classList.contains("hidden");
      const tracking = auto && !opening && sampleShot !== null;
      let fov;
      if (tracking) {
        fov = sampleShot(state.t,portrait,_vA,_vB);
      } else {
        const shot = opening ? titleShot : CAM_PRESETS[camMode] || CAM_PRESETS.wide;
        _vA.fromArray(shot.pos);
        _vB.fromArray(shot.look);
        fov = shot.fov;
        if (portrait) {
          if (opening || shot === CAM_PRESETS.wide || shot === CAM_PRESETS.tree) {
            _vA.set(-0.81, 1.98, 6.32);
            _vB.set(-0.63, opening ? 1.49 : 1.68, -2.30);
            fov = opening ? 46 : 49;
          } else if (shot === CAM_PRESETS.piano) {
            _vA.set(1.25, 1.74, 2.26);
            _vB.set(1.31, 1.07, -0.34);
            fov = 58;
          } else if (shot === CAM_PRESETS.hearth) {
            _vB.set(3.44, 0.75, 0.51);
            fov = 55;
          } else if (shot === CAM_PRESETS.lounge) {
            _vA.set(0.20, 2.07, 4.01);
            _vB.set(-2.442, 0.51, 1.68);
            fov = 67;
          } else if (shot === CAM_PRESETS.bar) {
            _vA.set(3.23, 1.728, -0.111);
            _vB.set(3.482, 1.619, -2.895);
            fov = 53;
          } else if (shot === CAM_PRESETS.entry) {
            _vA.set(0.47,1.48,2.61);
            _vB.set(0.45,1.45,8.18);
            fov = 54;
          } else fov = 43;
        }
        _vA.x += mouseNX * (shot === CAM_PRESETS.wide ? 0.16 : 0.04);
        _vA.y -= mouseNY * 0.042;
      }
      const damp = tracking || firstShot ? 1 : 1 - Math.exp(-dt * (auto ? 1.9 : 3.25));
      firstShot = false;
      camera.position.lerp(_vA, damp);
      curLook.lerp(_vB, damp);
      if (Math.abs(fov - camera.fov) > 0.008) {
        camera.fov += (fov - camera.fov) * damp;
        camera.updateProjectionMatrix();
      }
      camera.lookAt(curLook);
    }

    updateVisibility();
    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);
})();
