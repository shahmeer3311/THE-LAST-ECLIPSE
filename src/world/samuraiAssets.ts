import * as THREE from 'three';

export interface SamuraiMaterialSet {
  darkIronArmor: THREE.MeshStandardMaterial;
  lacquerTrim: THREE.MeshStandardMaterial;
  burnishedGold: THREE.MeshStandardMaterial;
  hakamaCloth: THREE.MeshStandardMaterial;
  cloakFabric: THREE.MeshStandardMaterial;
  scarfFabric: THREE.MeshStandardMaterial;
  menpoIron: THREE.MeshStandardMaterial;
  skinShadow: THREE.MeshStandardMaterial;
  eyeGlow: THREE.MeshBasicMaterial;
  backSigil: THREE.MeshStandardMaterial;
  katanaSteel: THREE.MeshStandardMaterial;
  tsukaWrap: THREE.MeshStandardMaterial;
  sayaLacquer: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
  setHeroRimStrength: (strength: number) => void;
  dispose: () => void;
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  return [c, ctx];
}

function makeCanvasTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates procedural painterly PBR textures for the redesigned Samurai:
 * - Hammered kozane lamellar armor plates with crimson odoshi silk lacing
 * - Woven indigo-charcoal hakama cloth
 * - Battle-tattered cloak fabric with jagged hem alpha
 * - Folded tamahagane steel with wavy hamon temper line
 * - Diamond tsuka-ito braided hilt wrap
 */
export function createSamuraiMaterials(): SamuraiMaterialSet {
  const textures: THREE.Texture[] = [];

  // Deterministic micro-hash for crisp hand-inked brush variation (zero Math.random flicker)
  const hash = (n: number): number => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  };

  // Helper for organic, variable-width sumi-e brush strokes
  const inkStroke = (
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    width: number,
    color: string,
    seed: number
  ) => {
    const mx = (x1 + x2) * 0.5 + (hash(seed) - 0.5) * 3.5;
    const my = (y1 + y2) * 0.5 + (hash(seed + 1.7) - 0.5) * 2.5;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(mx, my, x2, y2);
    ctx.stroke();
  };

  // 1. Hand-Painted Lamellar Kozane Armor (Albedo + Bump) with charcoal ink plate outlines & crimson odoshi
  let armorColorMap: THREE.Texture | null = null;
  let armorBumpMap: THREE.Texture | null = null;
  const armorCanvas = createCanvas(256, 256);
  const armorBumpCanvas = createCanvas(256, 256);
  if (armorCanvas && armorBumpCanvas) {
    const [c, ctx] = armorCanvas;
    const [bc, bctx] = armorBumpCanvas;

    ctx.fillStyle = '#363f4d';
    ctx.fillRect(0, 0, 256, 256);
    bctx.fillStyle = '#484848';
    bctx.fillRect(0, 0, 256, 256);

    const rows = 8;
    const cols = 10;
    const rowH = 256 / rows;
    const colW = 256 / cols;

    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      // Painted charcoal-to-ash metallic value wash across each horizontal tier
      const grad = ctx.createLinearGradient(0, y, 0, y + rowH);
      grad.addColorStop(0, '#6a7688');
      grad.addColorStop(0.18, '#4a5566');
      grad.addColorStop(0.74, '#2d3542');
      grad.addColorStop(1, '#12151c');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, 256, rowH);

      const bgrad = bctx.createLinearGradient(0, y, 0, y + rowH);
      bgrad.addColorStop(0, '#e8e8e8');
      bgrad.addColorStop(0.24, '#b0b0b0');
      bgrad.addColorStop(0.84, '#666666');
      bgrad.addColorStop(1, '#161616');
      bctx.fillStyle = bgrad;
      bctx.fillRect(0, y, 256, rowH);

      // Irregular hand-inked horizontal tier contour
      inkStroke(ctx, 0, y + 1, 256, y + 1, 2.2 + hash(r * 3.1) * 1.1, 'rgba(11, 13, 18, 0.88)', r * 11.3);
      // Ivory-ash painted catch-light ridge just below the ink line
      inkStroke(ctx, 0, y + 3.2, 256, y + 3.2, 1.3, 'rgba(206, 214, 224, 0.34)', r * 17.7);

      for (let col = 0; col < cols; col++) {
        const x = col * colW;
        const seed = r * 31 + col * 13;
        // Slight per-plate painted tonal shift so plates don't feel stamped by machine
        const tint = (hash(seed) - 0.5) * 18;
        if (tint > 0) {
          ctx.fillStyle = `rgba(190, 200, 216, ${(tint / 255) * 1.4})`;
        } else {
          ctx.fillStyle = `rgba(12, 15, 22, ${(-tint / 255) * 1.8})`;
        }
        ctx.fillRect(x + 1, y + 2, colW - 2, rowH - 3);

        // Hand-inked vertical plate seam
        inkStroke(ctx, x, y, x, y + rowH, 1.8 + hash(seed + 2) * 0.9, 'rgba(9, 11, 16, 0.82)', seed + 5.1);
        bctx.fillStyle = '#141414';
        bctx.fillRect(x, y, 2, rowH);

        // Dry-brush vertical wear scratch inside plate
        if (hash(seed + 9.2) > 0.35) {
          inkStroke(
            ctx,
            x + 4 + hash(seed + 4) * (colW - 8),
            y + 4,
            x + 4 + hash(seed + 6) * (colW - 8),
            y + rowH - 5,
            1.0,
            'rgba(218, 222, 228, 0.16)',
            seed + 13.3
          );
        }

        // Painted crimson odoshi silk lacing cords with dark ink side borders
        if ((col + r) % 2 === 0) {
          for (const offset of [0.27, 0.63]) {
            const lx = x + colW * offset;
            const ly = y + rowH * 0.36;
            const lh = rowH * 0.64;
            ctx.fillStyle = 'rgba(10, 10, 14, 0.78)';
            ctx.fillRect(lx - 1.1, ly - 0.8, 5.8, lh + 1.2);
            ctx.fillStyle = hash(seed + offset * 10) > 0.45 ? '#a82230' : '#8d1c27';
            ctx.fillRect(lx, ly, 3.6, lh);
            ctx.fillStyle = 'rgba(235, 132, 128, 0.34)';
            ctx.fillRect(lx + 0.5, ly + 1, 1.2, lh - 3);

            bctx.fillStyle = '#f2f2f2';
            bctx.fillRect(lx, ly, 3.6, lh);
          }
        }
      }
    }

    // Dry-brush (kasure) horizontal & diagonal iron strokes + ink speckles
    for (let i = 0; i < 64; i++) {
      const x1 = hash(i * 5.7) * 256;
      const y1 = hash(i * 8.3) * 256;
      const len = 14 + hash(i * 2.1) * 34;
      inkStroke(
        ctx,
        x1,
        y1,
        x1 + len,
        y1 + (hash(i * 4.9) - 0.5) * 4,
        0.9 + hash(i * 1.3) * 1.2,
        i % 3 === 0 ? 'rgba(216, 222, 228, 0.14)' : 'rgba(10, 12, 18, 0.24)',
        i * 19.1
      );
    }

    armorColorMap = makeCanvasTexture(c, true, 1.35, 1.35);
    armorBumpMap = makeCanvasTexture(bc, false, 1.35, 1.35);
    textures.push(armorColorMap, armorBumpMap);
  }

  // 2. Shared Hand-Painted Brushwork Texture (tinted by lacquerTrim, burnishedGold, sayaLacquer)
  let brushDetailMap: THREE.Texture | null = null;
  const brushCanvas = createCanvas(128, 128);
  if (brushCanvas) {
    const [c, ctx] = brushCanvas;
    // Neutral bright-ivory base so material.color sets the final hue (crimson, antique gold, dark lacquer)
    ctx.fillStyle = '#d4d0c8';
    ctx.fillRect(0, 0, 128, 128);

    // Expressive longitudinal woodblock / sumi-e brush streaks
    for (let i = 0; i < 72; i++) {
      const x = hash(i * 3.9) * 128;
      const y = hash(i * 7.1) * 128;
      const len = 24 + hash(i * 5.3) * 58;
      const dark = i % 2 === 0;
      inkStroke(
        ctx,
        x,
        y,
        x + (hash(i * 2.7) - 0.5) * 8,
        y + len,
        1.0 + hash(i * 9.3) * 2.6,
        dark ? 'rgba(28, 28, 34, 0.24)' : 'rgba(255, 250, 240, 0.22)',
        i * 6.7
      );
    }
    // Fine horizontal edge wear / chipped lacquer highlights
    for (let i = 0; i < 24; i++) {
      const x = hash(i * 13.1) * 128;
      const y = hash(i * 4.3) * 128;
      inkStroke(
        ctx,
        x,
        y,
        x + 8 + hash(i * 6.1) * 22,
        y + (hash(i * 1.9) - 0.5) * 2,
        1.1,
        i % 3 === 0 ? 'rgba(18, 18, 24, 0.34)' : 'rgba(250, 244, 232, 0.26)',
        i * 23.4
      );
    }
    // Faint inked border wash bands
    inkStroke(ctx, 0, 16, 128, 16, 2.0, 'rgba(18, 18, 24, 0.22)', 91.2);
    inkStroke(ctx, 0, 112, 128, 112, 2.4, 'rgba(18, 18, 24, 0.26)', 97.4);

    brushDetailMap = makeCanvasTexture(c, true, 1.2, 1.2);
    textures.push(brushDetailMap);
  }

  // 3. Hand-Painted Dark Indigo-Slate Woven Cloth / Hakama
  let clothMap: THREE.Texture | null = null;
  let clothBump: THREE.Texture | null = null;
  const clothCanvas = createCanvas(128, 128);
  const clothBumpCanvas = createCanvas(128, 128);
  if (clothCanvas && clothBumpCanvas) {
    const [c, ctx] = clothCanvas;
    const [bc, bctx] = clothBumpCanvas;
    ctx.fillStyle = '#333b4a';
    ctx.fillRect(0, 0, 128, 128);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 128, 128);

    // Painted pleated vertical cloth folds with ink creases and pale ash catch-lights
    for (let x = 0; x < 128; x += 2) {
      const wave = Math.sin((x / 128) * Math.PI * 8);
      const r = Math.round(48 + wave * 24);
      const g = Math.round(56 + wave * 26);
      const b = Math.round(72 + wave * 28);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(x, 0, 2, 128);
      bctx.fillStyle = wave > 0 ? '#a4a4a4' : '#585858';
      bctx.fillRect(x, 0, 2, 128);
    }
    // Irregular sumi-e ink fold lines in deep pleats
    for (let p = 0; p < 4; p++) {
      const fx = 24 + p * 32;
      inkStroke(ctx, fx, 0, fx + (hash(p * 4.1) - 0.5) * 4, 128, 2.2, 'rgba(10, 12, 18, 0.72)', p * 14.3);
      inkStroke(ctx, fx - 5, 0, fx - 4, 128, 1.3, 'rgba(210, 214, 222, 0.22)', p * 21.7);
    }
    // Hand-woven horizontal cross-hatch fibers
    for (let y = 0; y < 128; y += 3) {
      const a = 0.03 + hash(y * 2.9) * 0.06;
      ctx.fillStyle = y % 6 === 0 ? `rgba(220, 222, 228, ${a})` : `rgba(12, 14, 20, ${a * 1.4})`;
      ctx.fillRect(0, y, 128, 1);
      bctx.fillStyle = 'rgba(255,255,255,0.1)';
      bctx.fillRect(0, y, 128, 1);
    }
    clothMap = makeCanvasTexture(c, true, 1.8, 1.8);
    clothBump = makeCanvasTexture(bc, false, 1.8, 1.8);
    textures.push(clothMap, clothBump);
  }

  // 4. Hand-Illustrated Tattered Cloak & Scarf Fabric (Albedo + Alpha cutout)
  let cloakColorMap: THREE.Texture | null = null;
  let cloakAlphaMap: THREE.Texture | null = null;
  const cloakCanvas = createCanvas(256, 256);
  const cloakAlphaCanvas = createCanvas(256, 256);
  if (cloakCanvas && cloakAlphaCanvas) {
    const [c, ctx] = cloakCanvas;
    const [ac, actx] = cloakAlphaCanvas;

    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#444e60');
    grad.addColorStop(0.52, '#333b4a');
    grad.addColorStop(0.82, '#42222c'); // weathered crimson-ink soak toward hem
    grad.addColorStop(1, '#1b1d24');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Calligraphic vertical ink-wash streaks & frayed dry-brush texture
    for (let i = 0; i < 95; i++) {
      const x = hash(i * 6.3) * 256;
      const y = hash(i * 2.9) * 180;
      const len = 45 + hash(i * 4.7) * 120;
      inkStroke(
        ctx,
        x,
        y,
        x + (hash(i * 8.1) - 0.5) * 10,
        Math.min(256, y + len),
        1.1 + hash(i * 3.1) * 2.6,
        i % 3 === 0 ? 'rgba(206, 212, 220, 0.14)' : 'rgba(10, 12, 18, 0.34)',
        i * 11.7
      );
    }

    // Painterly crimson ink-brush border band & subtle calligraphic flicks above tattered hem
    inkStroke(ctx, 0, 182, 256, 186, 8.5, 'rgba(164, 34, 46, 0.62)', 301.2);
    inkStroke(ctx, 0, 177, 256, 180, 2.0, 'rgba(14, 14, 20, 0.72)', 312.5);
    inkStroke(ctx, 0, 193, 256, 196, 1.6, 'rgba(220, 196, 184, 0.3)', 325.1);

    // Subtle hand-brushed circular ink emblem (mon whisper) centered on upper cloak
    ctx.strokeStyle = 'rgba(182, 46, 56, 0.42)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(128, 92, 28, 0.35, Math.PI * 1.92);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(220, 214, 206, 0.24)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(128, 92, 33, 1.1, Math.PI * 2.45);
    ctx.stroke();

    // Fine charcoal-ink splatters near bottom edge
    for (let i = 0; i < 28; i++) {
      const sx = hash(i * 15.1) * 256;
      const sy = 152 + hash(i * 9.7) * 78;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(146, 30, 42, 0.35)' : 'rgba(10, 12, 16, 0.48)';
      ctx.beginPath();
      ctx.ellipse(sx, sy, 1.8 + hash(i * 3.3) * 3.2, 2.5 + hash(i * 5.1) * 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Alpha mask: opaque upper body, jagged battle-torn notches at bottom
    actx.fillStyle = '#ffffff';
    actx.fillRect(0, 0, 256, 256);
    actx.fillStyle = '#000000';
    for (let x = 0; x < 256; x++) {
      const t = x / 256;
      const jagged =
        214 +
        Math.sin(t * Math.PI * 7.0) * 18 +
        Math.sin(t * Math.PI * 19.0 + 1.2) * 11 +
        Math.cos(t * Math.PI * 33.0) * 6;
      const slit =
        Math.abs(t - 0.31) < 0.025 || Math.abs(t - 0.68) < 0.028 ? 44 : 0;
      const cutoffY = Math.min(254, Math.max(158, jagged - slit));
      actx.fillRect(x, cutoffY, 1, 256 - cutoffY);
    }

    cloakColorMap = makeCanvasTexture(c, true, 1, 1);
    cloakColorMap.wrapS = THREE.ClampToEdgeWrapping;
    cloakColorMap.wrapT = THREE.ClampToEdgeWrapping;
    cloakAlphaMap = makeCanvasTexture(ac, false, 1, 1);
    cloakAlphaMap.wrapS = THREE.ClampToEdgeWrapping;
    cloakAlphaMap.wrapT = THREE.ClampToEdgeWrapping;
    textures.push(cloakColorMap, cloakAlphaMap);
  }

  // 5. Hand-Inked Katana Hamon Steel Texture
  let bladeMap: THREE.Texture | null = null;
  const bladeCanvas = createCanvas(64, 256);
  if (bladeCanvas) {
    const [c, ctx] = bladeCanvas;
    // Spine (mune) charcoal-gunmetal -> brushed silver -> crisp ivory cutting edge (ha)
    const grad = ctx.createLinearGradient(0, 0, 64, 0);
    grad.addColorStop(0, '#4a5260');
    grad.addColorStop(0.45, '#7f8b9c');
    grad.addColorStop(0.68, '#d4dce6');
    grad.addColorStop(1, '#f4f2ec');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 256);

    // Crisp hand-inked spine & shinogi ridge lines
    inkStroke(ctx, 2, 0, 2, 256, 2.2, 'rgba(14, 16, 22, 0.85)', 401.1);
    inkStroke(ctx, 29, 0, 29, 256, 1.4, 'rgba(22, 26, 36, 0.6)', 409.3);

    // Wavy hand-brushed white-frosted hamon temper pattern along cutting edge
    ctx.beginPath();
    ctx.moveTo(46, 0);
    for (let y = 0; y <= 256; y += 6) {
      const wave = 41 + Math.sin(y * 0.14) * 5.0 + Math.cos(y * 0.07) * 2.5;
      ctx.lineTo(wave, y);
    }
    ctx.lineTo(64, 256);
    ctx.lineTo(64, 0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(246, 246, 242, 0.44)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(42, 48, 60, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Subtle forged steel ink striations & battle micro-nicks
    for (let i = 0; i < 26; i++) {
      const y = hash(i * 11.1) * 256;
      inkStroke(ctx, 8, y, 42, y + (hash(i * 3.7) - 0.5) * 8, 0.8, 'rgba(24, 28, 38, 0.22)', i * 7.2);
    }

    bladeMap = makeCanvasTexture(c, true, 1, 1);
    bladeMap.wrapS = THREE.ClampToEdgeWrapping;
    bladeMap.wrapT = THREE.ClampToEdgeWrapping;
    textures.push(bladeMap);
  }

  // 6. Hand-Inked Diamond Tsuka-Ito Hilt Wrap
  let tsukaMap: THREE.Texture | null = null;
  let tsukaBump: THREE.Texture | null = null;
  const tsukaCanvas = createCanvas(64, 128);
  const tsukaBumpCanvas = createCanvas(64, 128);
  if (tsukaCanvas && tsukaBumpCanvas) {
    const [c, ctx] = tsukaCanvas;
    const [bc, bctx] = tsukaBumpCanvas;
    // Aged ivory ray-skin (samegawa) underlay with subtle stippled grain
    ctx.fillStyle = '#c8bfb0';
    ctx.fillRect(0, 0, 64, 128);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(40,36,30,0.18)' : 'rgba(245,238,224,0.28)';
      ctx.fillRect(hash(i * 4.1) * 64, hash(i * 7.9) * 128, 2, 2);
    }
    bctx.fillStyle = '#404040';
    bctx.fillRect(0, 0, 64, 128);

    for (let y = -64; y < 192; y += 16) {
      // Dark ink outline flanking each crimson silk cord
      ctx.strokeStyle = '#180d12';
      ctx.lineWidth = 9.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(64, y + 32);
      ctx.moveTo(64, y);
      ctx.lineTo(0, y + 32);
      ctx.stroke();

      ctx.strokeStyle = '#8b1d29';
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(64, y + 32);
      ctx.moveTo(64, y);
      ctx.lineTo(0, y + 32);
      ctx.stroke();

      bctx.strokeStyle = '#e8e8e8';
      bctx.lineWidth = 7;
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(64, y + 32);
      bctx.moveTo(64, y);
      bctx.lineTo(0, y + 32);
      bctx.stroke();
    }
    tsukaMap = makeCanvasTexture(c, true, 1, 1.5);
    tsukaBump = makeCanvasTexture(bc, false, 1, 1.5);
    textures.push(tsukaMap, tsukaBump);
  }

  const darkIronArmor = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#9ca6b8'),
    map: armorColorMap,
    bumpMap: armorBumpMap,
    bumpScale: 0.026,
    roughness: 0.5,
    metalness: 0.44,
  });

  const lacquerTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b62d3c'),
    map: brushDetailMap,
    emissive: new THREE.Color('#3a0b12'),
    emissiveIntensity: 0.28,
    roughness: 0.42,
    metalness: 0.22,
  });

  const burnishedGold = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d8ad5f'),
    map: brushDetailMap,
    emissive: new THREE.Color('#472c0b'),
    emissiveIntensity: 0.2,
    roughness: 0.4,
    metalness: 0.68,
  });

  const hakamaCloth = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#6a768a'),
    map: clothMap,
    bumpMap: clothBump,
    bumpScale: 0.018,
    roughness: 0.9,
    metalness: 0.02,
  });

  const cloakFabric = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#6c768a'),
    map: cloakColorMap,
    alphaMap: cloakAlphaMap,
    alphaTest: 0.45,
    roughness: 0.92,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const scarfFabric = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#7a8498'),
    map: cloakColorMap,
    roughness: 0.88,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });

  const menpoIron = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8a96a8'),
    map: armorColorMap,
    roughness: 0.48,
    metalness: 0.42,
  });

  const skinShadow = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#463d3c'),
    roughness: 0.82,
    metalness: 0.04,
  });

  // Subtle focused pale-amber glint under visor shadow (not neon)
  const eyeGlow = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#e0c29a'),
  });

  // Controlled crimson ink-seal etched on upper back armor plate
  const backSigil = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#aa2430'),
    emissive: new THREE.Color('#cc3644'),
    emissiveIntensity: 0.65,
    roughness: 0.44,
    metalness: 0.16,
  });

  const katanaSteel = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#e6ecf4'),
    map: bladeMap,
    roughness: 0.28,
    metalness: 0.78,
  });

  const tsukaWrap = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f4efe8'),
    map: tsukaMap,
    bumpMap: tsukaBump,
    bumpScale: 0.022,
    roughness: 0.8,
    metalness: 0.04,
  });

  const sayaLacquer = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2c3342'),
    map: brushDetailMap,
    roughness: 0.42,
    metalness: 0.26,
  });

  // Shared hero-only Fresnel lunar ivory separation rim + dry-brush surface grain + irregular sumi-e ink outline (0 new shader programs)
  const heroRimUniform = { value: 0.24 };
  const attachHeroRim = (mat: THREE.MeshStandardMaterial, tint: [number, number, number], gain: number) => {
    const rimTintUniform = { value: new THREE.Vector3(tint[0], tint[1], tint[2]) };
    const rimGainUniform = { value: gain };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHeroRim = heroRimUniform;
      shader.uniforms.uHeroRimTint = rimTintUniform;
      shader.uniforms.uHeroRimGain = rimGainUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vHeroInkPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vHeroInkPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vHeroInkPos;
           uniform float uHeroRim;
           uniform vec3 uHeroRimTint;
           uniform float uHeroRimGain;`
        )
        .replace(
          '#include <dithering_fragment>',
          `{
             float inkRimNdotV = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
             float inkWobble = sin(vHeroInkPos.x * 8.1 + vHeroInkPos.y * 6.4) * 0.55
                             + sin(vHeroInkPos.z * 7.3 - vHeroInkPos.y * 9.1) * 0.45;
             // Subtle dry-brush washi value modulation unifies samurai surfaces with Prototype 01 environment
             float heroGrain = sin(vHeroInkPos.x * 6.2 - vHeroInkPos.y * 4.7 + vHeroInkPos.z * 5.3) * 0.5
                             + sin(vHeroInkPos.y * 12.1 + vHeroInkPos.x * 8.4) * 0.5;
             gl_FragColor.rgb *= 1.0 + heroGrain * 0.06;
             // Crisp lunar ivory-silver rim shifted slightly inward for clean combat figure-ground separation
             float rimScale = max(0.18, uHeroRim);
             float inkRim = smoothstep(0.12, 0.42, 1.0 - inkRimNdotV)
                          * (1.0 - smoothstep(0.66, 0.86, 1.0 - inkRimNdotV))
                          * (0.66 + 0.34 * clamp(normal.y * 0.5 + 0.5, 0.0, 1.0));
             gl_FragColor.rgb += uHeroRimTint * (rimScale * uHeroRimGain * (inkRim + pow(1.0 - inkRimNdotV, 2.2) * 0.58));
             // Expressive variable-width charcoal sumi-e ink contour hugging the outermost silhouette
             float outerWidth = clamp(0.28 + inkWobble * 0.09, 0.16, 0.38);
             float inkEdge = 1.0 - smoothstep(0.05, outerWidth, inkRimNdotV);
             gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.032, 0.036, 0.048), clamp(inkEdge * 0.82, 0.0, 0.86));
           }
           #include <dithering_fragment>`
        );
    };
    mat.customProgramCacheKey = () => 'inkbound-hero-rim-v2';
  };

  attachHeroRim(darkIronArmor, [0.58, 0.64, 0.76], 1.25);
  attachHeroRim(menpoIron, [0.56, 0.62, 0.74], 1.15);
  attachHeroRim(burnishedGold, [0.88, 0.72, 0.42], 0.95);
  attachHeroRim(katanaSteel, [0.84, 0.88, 0.96], 1.35);
  attachHeroRim(hakamaCloth, [0.46, 0.52, 0.64], 0.9);
  attachHeroRim(cloakFabric, [0.48, 0.52, 0.62], 0.95);
  attachHeroRim(scarfFabric, [0.52, 0.56, 0.66], 0.95);
  attachHeroRim(sayaLacquer, [0.48, 0.54, 0.66], 1.0);
  attachHeroRim(lacquerTrim, [0.78, 0.28, 0.32], 0.8);

  const allMaterials: THREE.Material[] = [
    darkIronArmor,
    lacquerTrim,
    burnishedGold,
    hakamaCloth,
    cloakFabric,
    scarfFabric,
    menpoIron,
    skinShadow,
    eyeGlow,
    backSigil,
    katanaSteel,
    tsukaWrap,
    sayaLacquer,
  ];

  return {
    darkIronArmor,
    lacquerTrim,
    burnishedGold,
    hakamaCloth,
    cloakFabric,
    scarfFabric,
    menpoIron,
    skinShadow,
    eyeGlow,
    backSigil,
    katanaSteel,
    tsukaWrap,
    sayaLacquer,
    textures,
    setHeroRimStrength(strength: number) {
      heroRimUniform.value = strength;
    },
    dispose() {
      allMaterials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}

/**
 * Builds an anatomically tapered sculpted Dō cuirass (LatheGeometry with subtle
 * chest contour, narrowed waist, and flared lower rim).
 */
export function createSculptedCuirassGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.155, 0.0),
    new THREE.Vector2(0.168, 0.06),
    new THREE.Vector2(0.185, 0.16),
    new THREE.Vector2(0.215, 0.3),
    new THREE.Vector2(0.228, 0.4),
    new THREE.Vector2(0.185, 0.46),
    new THREE.Vector2(0.125, 0.48),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Broaden chest width, sculpt pectoral projection in +Z and taper back slightly
    const chestT = THREE.MathUtils.clamp((y - 0.12) / 0.32, 0, 1);
    const widthScale = 1.06 + chestT * 0.14;
    const depthScale = z > 0 ? 0.84 + chestT * 0.08 : 0.78;
    pos.setXYZ(i, x * widthScale, y, z * depthScale);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a ribbed Suji-Bachi Kabuto helmet dome using LatheGeometry with
 * hammered longitudinal ridge fluting.
 */
export function createKabutoDomeGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.168, 0.0),
    new THREE.Vector2(0.175, 0.03),
    new THREE.Vector2(0.168, 0.085),
    new THREE.Vector2(0.142, 0.135),
    new THREE.Vector2(0.095, 0.172),
    new THREE.Vector2(0.036, 0.188),
    new THREE.Vector2(0.0, 0.192),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    // Subtle 12-rib suji-bachi hammered iron flutes
    const rib = 1 + Math.pow(Math.abs(Math.cos(ang * 6)), 4) * 0.038 * (1 - y / 0.22);
    // Slightly elongated front-to-back cranial silhouette
    pos.setXYZ(i, x * rib * 0.96, y, z * rib * 1.06);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds swept, razor-tapered crescent Kuwagata horns using beveled ExtrudeGeometry
 * (signature silhouette matching the Inkbound samurai reference art).
 */
export function createKuwagataHornGeometry(side: -1 | 1): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(side * 0.08, 0.015, side * 0.165, 0.08, side * 0.195, 0.185);
  shape.bezierCurveTo(side * 0.21, 0.245, side * 0.175, 0.305, side * 0.125, 0.345);
  shape.bezierCurveTo(side * 0.148, 0.275, side * 0.152, 0.215, side * 0.128, 0.155);
  shape.bezierCurveTo(side * 0.098, 0.092, side * 0.052, 0.056, 0, 0.044);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.007);
  // Subtle backward sweep toward top of horns
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setZ(i, pos.getZ(i) - y * 0.2);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a flared curved lamellar armor panel (used for Shikoro, Sode pauldrons,
 * and Kusazuri hip tassets) with outward bevel & horizontal step tiers.
 */
export function createCurvedLamellarPlateGeometry(
  width: number,
  height: number,
  curveDepth: number,
  tiers = 3
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(width, height, 0.028, 4, tiers * 2, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = x / (width * 0.5);
    const ny = (y + height * 0.5) / height; // 0 at bottom, 1 at top
    // Taper slightly narrower at top, flare wider toward bottom
    const widthFlare = 0.88 + (1 - ny) * 0.2;
    // Cylindrical horizontal wrap around body
    const bendZ = -nx * nx * curveDepth;
    // Slight stepped overlap ridge per lamellar tier
    const tierStep = ((1 - ny) * tiers) % 1;
    const ridge = tierStep * 0.012;
    pos.setXYZ(i, x * widthFlare, y, z + bendZ + ridge);
  }
  geo.translate(0, -height * 0.5, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds pleated samurai Hakama thigh volume (sculpted LatheGeometry with vertical
 * fold ridges and tapered ankle gathering).
 */
export function createPleatedHakamaThighGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.072, 0.0),
    new THREE.Vector2(0.118, 0.08),
    new THREE.Vector2(0.132, 0.22),
    new THREE.Vector2(0.125, 0.36),
    new THREE.Vector2(0.105, 0.44),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    // Traditional wide vertical hakama cloth pleats
    const pleat = 1 + Math.sin(ang * 6) * 0.085;
    pos.setXYZ(i, x * pleat * 0.96, y - 0.44, z * pleat * 1.08);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an authentic curved single-edged Katana blade with triangular cutting edge,
 * gentle sori curve along +Y, and sharp kissaki tip.
 * Origin sits at the habaki collar (y = 0); tip ends near y = 0.96m.
 */
export function createCurvedKatanaBladeGeometry(length = 0.96): THREE.BufferGeometry {
  const segs = 14;
  // 4-point cross-section per slice: spine-back, left-ridge (shinogi), right-ridge, sharp cutting edge (+Z)
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * length;
    // Authentic katana sori curve bending subtly backward (-Z) toward the tip
    const soriZ = -Math.pow(t, 1.85) * 0.068;
    // Taper smoothly, sharpening rapidly into the kissaki tip over the final 12%
    const tipT = t > 0.88 ? (t - 0.88) / 0.12 : 0;
    const width = THREE.MathUtils.lerp(0.036, 0.026, t) * (1 - tipT * 0.94);
    const thick = THREE.MathUtils.lerp(0.0085, 0.0045, t) * (1 - tipT * 0.85);

    const spineZ = soriZ - width * 0.42;
    const ridgeZ = soriZ - width * 0.08;
    const edgeZ = soriZ + width * 0.58;

    // 5 vertices per ring (duplicate cutting edge for clean UV wrap 0 -> 1)
    positions.push(
      0, y, spineZ, // 0: spine
      thick, y, ridgeZ, // 1: right ridge
      0, y, edgeZ, // 2: sharp edge (front)
      -thick, y, ridgeZ, // 3: left ridge
      0, y, spineZ // 4: spine wrap
    );
    uvs.push(
      0.0, t,
      0.45, t,
      1.0, t,
      0.45, t,
      0.0, t
    );
  }

  for (let i = 0; i < segs; i++) {
    const row = i * 5;
    const next = (i + 1) * 5;
    for (let k = 0; k < 4; k++) {
      const a = row + k;
      const b = row + k + 1;
      const c = next + k;
      const d = next + k + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a matching curved black-lacquered Saya scabbard along +Y (0 -> 0.98m).
 */
export function createCurvedSayaGeometry(length = 0.98): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    pts.push(new THREE.Vector3(0, t * length, -Math.pow(t, 1.85) * 0.068));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 12, 0.022, 8, false);
  // Flatten into authentic oval scabbard cross-section
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, pos.getX(i) * 0.58);
  }
  geo.computeVertexNormals();
  return geo;
}
