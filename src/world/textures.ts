import * as THREE from 'three';
import { createSeededRandom } from './types';

export interface ProceduralTextureSet {
  flagstoneAlbedo: THREE.CanvasTexture;
  flagstoneBump: THREE.CanvasTexture;
  plazaAlbedo: THREE.CanvasTexture;
  carvedStoneAlbedo: THREE.CanvasTexture;
  carvedStoneBump: THREE.CanvasTexture;
  plasterWallAlbedo: THREE.CanvasTexture;
  roofTileAlbedo: THREE.CanvasTexture;
  roofTileBump: THREE.CanvasTexture;
  darkWoodAlbedo: THREE.CanvasTexture;
  crimsonWoodAlbedo: THREE.CanvasTexture;
  shojiLatticeAlbedo: THREE.CanvasTexture;
  mapleBarkAlbedo: THREE.CanvasTexture;
  mapleLeafCluster: THREE.CanvasTexture;
  fallenLeafAlpha: THREE.CanvasTexture;
  terrainEarthAlbedo: THREE.CanvasTexture;
  bloodMoonAlbedo: THREE.CanvasTexture;
  softGlowHalo: THREE.CanvasTexture;
  mistWisp: THREE.CanvasTexture;
  shimenawaRopeAlbedo: THREE.CanvasTexture;
  ofudaPaperAlbedo: THREE.CanvasTexture;
  mossCapAlbedo: THREE.CanvasTexture;
  verdigrisBronzeAlbedo: THREE.CanvasTexture;
  setAnisotropy: (anisotropy: number) => void;
  dispose: () => void;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  options: {
    srgb?: boolean;
    repeatX?: number;
    repeatY?: number;
    anisotropy?: number;
    clamp?: boolean;
  } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.wrapS = options.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = options.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (options.repeatX || options.repeatY) {
    tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  }
  tex.anisotropy = options.anisotropy ?? 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Irregular hand-dressed slate flagstones with worn edges, fractures, damp
 * mossy mortar crevices, and subtle painterly brushwork.
 */
function createFlagstoneTextures(anisotropy: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 512;
  const [albedoCanvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);
  const rand = createSeededRandom(104729);

  // Damp earth & moss mortar base
  ctx.fillStyle = '#182026';
  ctx.fillRect(0, 0, size, size);
  for (let m = 0; m < 70; m++) {
    ctx.fillStyle = rand() > 0.45 ? 'rgba(54, 72, 50, 0.34)' : 'rgba(26, 33, 40, 0.35)';
    ctx.beginPath();
    ctx.ellipse(rand() * size, rand() * size, 12 + rand() * 30, 8 + rand() * 20, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  bCtx.fillStyle = '#141414';
  bCtx.fillRect(0, 0, size, size);

  const rows = 4;
  const rowH = size / rows;
  const slatePalette = ['#4b5867', '#3f4b59', '#536272', '#3a4552', '#475463', '#505e6c'];

  for (let r = 0; r < rows; r++) {
    // Varied stone widths per course for authentic ancient stonework
    const widths =
      r % 2 === 0 ? [0.24, 0.29, 0.22, 0.25] : [0.31, 0.21, 0.27, 0.21];
    let curX = r % 2 === 0 ? 0 : -size * 0.12;

    for (let c = 0; c < widths.length + 1; c++) {
      const colW = widths[c % widths.length] * size;
      const gap = 8 + rand() * 3;
      const x = curX + gap * 0.5;
      const y = r * rowH + gap * 0.5;
      const w = colW - gap;
      const h = rowH - gap;
      curX += colW;

      // Irregular chipped stone polygon (8-point hand-cut bevel contour)
      const jitter = () => (rand() - 0.5) * 6;
      const pts: Array<[number, number]> = [
        [x + 9 + jitter(), y + jitter()],
        [x + w - 9 + jitter(), y + jitter()],
        [x + w + jitter(), y + 9 + jitter()],
        [x + w + jitter(), y + h - 9 + jitter()],
        [x + w - 9 + jitter(), y + h + jitter()],
        [x + 9 + jitter(), y + h + jitter()],
        [x + jitter(), y + h - 9 + jitter()],
        [x + jitter(), y + 9 + jitter()],
      ];

      const traceStone = (target: CanvasRenderingContext2D) => {
        target.beginPath();
        target.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) {
          target.lineTo(pts[i][0], pts[i][1]);
        }
        target.closePath();
      };

      const baseHex = slatePalette[Math.floor(rand() * slatePalette.length)];
      const grad = ctx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, baseHex);
      grad.addColorStop(0.65, '#3b4653');
      grad.addColorStop(1, '#2a333e');

      traceStone(ctx);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.save();
      ctx.clip();

      // Worn stone edge catch-light & underside shadow
      traceStone(ctx);
      ctx.strokeStyle = 'rgba(154, 174, 198, 0.22)';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Painterly surface tonal mottling & damp rain stains
      for (let d = 0; d < 22; d++) {
        const dx = x + rand() * w;
        const dy = y + rand() * h;
        const rx = 6 + rand() * 24;
        const ry = 4 + rand() * 14;
        const roll = rand();
        ctx.fillStyle =
          roll < 0.42
            ? 'rgba(136, 156, 178, 0.08)'
            : roll < 0.8
              ? 'rgba(16, 22, 30, 0.14)'
              : 'rgba(62, 78, 55, 0.13)';
        ctx.beginPath();
        ctx.ellipse(dx, dy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }

      // Natural branching fractures & secondary micro-cracks on weathered slabs
      if (rand() > 0.22) {
        let cx = x + w * (0.14 + rand() * 0.72);
        let cy = y + rand() * h * 0.24;
        ctx.strokeStyle = 'rgba(10, 14, 20, 0.74)';
        ctx.lineWidth = 1.85;
        bCtx.strokeStyle = '#181818';
        bCtx.lineWidth = 2.6;
        ctx.beginPath();
        bCtx.beginPath();
        ctx.moveTo(cx, cy);
        bCtx.moveTo(cx, cy);
        for (let s = 0; s < 5; s++) {
          cx += (rand() - 0.5) * 28;
          cy += 9 + rand() * 18;
          ctx.lineTo(cx, cy);
          bCtx.lineTo(cx, cy);
          if (s === 2 && rand() > 0.45) {
            // Short forked hairline fracture
            const bx = cx + (rand() - 0.5) * 24;
            const by = cy + 6 + rand() * 14;
            ctx.moveTo(cx, cy);
            ctx.lineTo(bx, by);
            ctx.moveTo(cx, cy);
          }
        }
        ctx.stroke();
        bCtx.stroke();
      }

      // Fine mineral grit & tiny dark rain-pitted pores
      for (let g = 0; g < 16; g++) {
        const gx = x + rand() * w;
        const gy = y + rand() * h;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(175, 192, 212, 0.11)' : 'rgba(12, 16, 22, 0.24)';
        ctx.fillRect(gx, gy, 1.5 + rand() * 2.2, 1.5 + rand() * 2.2);
      }

      // Creeping velvety moss & occasional decayed autumn leaf fleck along stone seams
      if (rand() > 0.32) {
        for (let m = 0; m < 3; m++) {
          const edgeX = rand() > 0.5 ? x + rand() * w : x + (rand() > 0.5 ? 4 : w - 4);
          const edgeY = rand() > 0.5 ? y + (rand() > 0.5 ? 4 : h - 4) : y + rand() * h;
          ctx.fillStyle = m === 2 && rand() > 0.65 ? 'rgba(128, 66, 30, 0.24)' : 'rgba(58, 82, 52, 0.36)';
          ctx.beginPath();
          ctx.arc(edgeX, edgeY, 7 + rand() * 14, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // Bump height with beveled drop-off
      traceStone(bCtx);
      const bVal = Math.floor(172 + rand() * 62);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fill();
      bCtx.strokeStyle = '#383838';
      bCtx.lineWidth = 6;
      bCtx.stroke();
    }
  }

  return {
    albedo: finalizeTexture(albedoCanvas, { srgb: true, repeatX: 7, repeatY: 7, anisotropy }),
    bump: finalizeTexture(bumpCanvas, { srgb: false, repeatX: 7, repeatY: 7, anisotropy }),
  };
}

/** Weathered circular stone boss-arena floor illustrated in sumi-e ink wash: irregular slabs, dry-brush stone grain, washi fibers, and subtle crimson ritual seal lines */
function createPlazaTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(51923);
  const cx = size / 2;
  const cy = size / 2;

  // Deep charcoal-sumi wash base (inked mortar crevices)
  ctx.fillStyle = '#15181e';
  ctx.fillRect(0, 0, size, size);

  // Subtle aged grey-ivory washi paper undertone bleed across the arena slab bed
  const bgWash = ctx.createRadialGradient(cx, cy, 18, cx, cy, 254);
  bgWash.addColorStop(0, 'rgba(72, 76, 82, 0.34)');
  bgWash.addColorStop(0.55, 'rgba(42, 46, 54, 0.25)');
  bgWash.addColorStop(1, 'rgba(18, 21, 27, 0.5)');
  ctx.fillStyle = bgWash;
  ctx.fillRect(0, 0, size, size);

  const rings = [248, 208, 164, 114, 62];
  // Controlled sumi-e slate, charcoal, and pale weathered ivory-grey stone palette
  const shades = ['#5c6169', '#4a5058', '#686c72', '#42474f', '#525760', '#585c63'];

  const traceIrregularArc = (
    rOuter: number,
    rInner: number,
    a0: number,
    a1: number
  ) => {
    const steps = 6;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = a0 + (a1 - a0) * t;
      const wob = (rand() - 0.5) * 3.8;
      const x = cx + Math.cos(a) * (rOuter - 2.0 + wob);
      const y = cy + Math.sin(a) * (rOuter - 2.0 + wob);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (rInner > 0) {
      for (let i = steps; i >= 0; i--) {
        const t = i / steps;
        const a = a0 + (a1 - a0) * t;
        const wob = (rand() - 0.5) * 3.4;
        ctx.lineTo(cx + Math.cos(a) * (rInner + 2.2 + wob), cy + Math.sin(a) * (rInner + 2.2 + wob));
      }
    }
    ctx.closePath();
  };

  rings.forEach((radius, idx) => {
    const inner = rings[idx + 1] ?? 0;
    const segments = idx === 4 ? 1 : 18 - idx * 2;
    const step = (Math.PI * 2) / segments;

    for (let s = 0; s < segments; s++) {
      const jitterA = inner > 0 ? (rand() - 0.5) * 0.018 : 0;
      const a0 = s * step + 0.014 + jitterA;
      const a1 = (s + 1) * step - 0.014 + jitterA;

      if (inner > 0) {
        traceIrregularArc(radius, inner, a0, a1);
      } else {
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          const wob = (rand() - 0.5) * 2.6;
          const x = cx + Math.cos(a) * (radius - 2 + wob);
          const y = cy + Math.sin(a) * (radius - 2 + wob);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
      }

      const tone = shades[(idx * 3 + s + Math.floor(rand() * 3)) % shades.length];
      ctx.fillStyle = tone;
      ctx.fill();

      // Painterly directional ink-wash glaze inside each slab
      ctx.save();
      ctx.clip();
      const midA = (a0 + a1) * 0.5;
      const rMid = inner > 0 ? (radius + inner) * 0.5 : 0;
      const sg = ctx.createLinearGradient(
        cx + Math.cos(midA - 0.25) * (rMid - 20),
        cy + Math.sin(midA - 0.25) * (rMid - 20),
        cx + Math.cos(midA + 0.25) * (rMid + 22),
        cy + Math.sin(midA + 0.25) * (rMid + 22)
      );
      sg.addColorStop(0, 'rgba(208, 206, 198, 0.16)');
      sg.addColorStop(0.55, 'rgba(38, 42, 49, 0.04)');
      sg.addColorStop(1, 'rgba(12, 14, 18, 0.34)');
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, size, size);

      // Dry-brush (kasure) horizontal stone striations across the slab face
      for (let b = 0; b < 5; b++) {
        const ba = midA + (rand() - 0.5) * (step * 0.72);
        const br = inner > 0 ? inner + 6 + rand() * (radius - inner - 12) : rand() * (radius - 8);
        const bx = cx + Math.cos(ba) * br;
        const by = cy + Math.sin(ba) * br;
        ctx.strokeStyle = rand() > 0.45 ? 'rgba(15, 17, 22, 0.24)' : 'rgba(202, 200, 190, 0.13)';
        ctx.lineWidth = 1.1 + rand() * 2.1;
        ctx.beginPath();
        ctx.moveTo(bx - 12 * Math.sin(ba), by + 12 * Math.cos(ba));
        ctx.lineTo(bx + 12 * Math.sin(ba), by - 12 * Math.cos(ba));
        ctx.stroke();
      }
      ctx.restore();

      // Variable hand-inked sumi-e contour outline around slab edges
      ctx.strokeStyle = 'rgba(10, 11, 15, 0.92)';
      ctx.lineWidth = 2.6 + rand() * 2.2;
      ctx.stroke();

      // Delicate ivory-ash moonlit edge dry-brush highlight
      ctx.strokeStyle = 'rgba(198, 196, 188, 0.2)';
      ctx.lineWidth = 1.0 + rand() * 0.8;
      ctx.stroke();

      // Pooled sumi-ink & faint damp moss wash tucked into mortar corners
      if (inner > 0 && rand() > 0.48) {
        const ma = a0 + (a1 - a0) * rand();
        const mr = idx === 0 ? radius - 5 : inner + 4;
        ctx.fillStyle = rand() > 0.3 ? 'rgba(16, 18, 22, 0.38)' : 'rgba(54, 62, 54, 0.28)';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ma) * mr, cy + Math.sin(ma) * mr, 5 + rand() * 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });

  // Broad translucent sumi-e wash pools & subtle washi paper grain across entire arena
  for (let i = 0; i < 480; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * 246;
    const px = cx + Math.cos(angle) * dist;
    const py = cy + Math.sin(angle) * dist;
    const nearEdge = dist > 176;
    const roll = rand();
    ctx.fillStyle = nearEdge && roll > 0.42
      ? 'rgba(12, 14, 18, 0.28)' // deep ink vignette framing outer ring
      : roll > 0.94
        ? 'rgba(128, 36, 38, 0.16)' // subtle dried crimson maple ink stain
        : roll > 0.56
          ? 'rgba(198, 194, 184, 0.085)' // pale ivory paper lift
          : 'rgba(14, 16, 20, 0.16)';
    ctx.beginPath();
    ctx.ellipse(px, py, 5 + rand() * 20, 2.5 + rand() * 9, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine calligraphic paper fibers & dry-brush fleck specks
  ctx.lineCap = 'round';
  for (let f = 0; f < 160; f++) {
    const fx = rand() * size;
    const fy = rand() * size;
    const fa = rand() * Math.PI;
    const fl = 4 + rand() * 12;
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(210, 205, 192, 0.07)' : 'rgba(10, 11, 15, 0.18)';
    ctx.lineWidth = 0.8 + rand() * 0.9;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + Math.cos(fa) * fl, fy + Math.sin(fa) * fl);
    ctx.stroke();
  }

  // Hand-brushed irregular ritual ink rings (double charcoal stroke + faint vermilion echo)
  const drawBrushRing = (r: number, color: string, width: number, gapChance = 0.1) => {
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    const segs = 72;
    for (let i = 0; i < segs; i++) {
      if (rand() < gapChance) continue;
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1.15) / segs) * Math.PI * 2;
      const wob = (rand() - 0.5) * 2.2;
      ctx.lineWidth = width * (0.68 + rand() * 0.65);
      ctx.beginPath();
      ctx.arc(cx, cy, r + wob, a0, a1);
      ctx.stroke();
    }
  };
  drawBrushRing(206, 'rgba(10, 11, 14, 0.88)', 5.2, 0.05);
  drawBrushRing(162, 'rgba(12, 13, 17, 0.72)', 3.1, 0.08);
  drawBrushRing(114, 'rgba(118, 28, 34, 0.34)', 2.4, 0.22); // restrained crimson seal echo
  drawBrushRing(62, 'rgba(10, 11, 15, 0.78)', 3.2, 0.08);

  // Branching calligraphic cracks with tapered ink stroke width
  for (let f = 0; f < 22; f++) {
    const a = rand() * Math.PI * 2;
    let d = 24 + rand() * 145;
    let x = cx + Math.cos(a) * d;
    let y = cy + Math.sin(a) * d;
    ctx.strokeStyle = 'rgba(9, 10, 13, 0.78)';
    for (let s = 0; s < 5; s++) {
      const dNext = d + 10 + rand() * 18;
      const a2 = a + (rand() - 0.5) * 0.22;
      const nx = cx + Math.cos(a2) * dNext;
      const ny = cy + Math.sin(a2) * dNext;
      ctx.lineWidth = Math.max(0.7, 2.3 - s * 0.36);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      x = nx;
      y = ny;
      d = dNext;
    }
  }

  return finalizeTexture(canvas, { srgb: true, clamp: true, anisotropy });
}

/** Weathered carved granite with sumi-e ink-wash courses, dry-brush stone striations, and hand-drawn cracks */
function createCarvedStoneTextures(anisotropy: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bCanvas, bCtx] = makeCanvas(size, size);
  const rand = createSeededRandom(31337);

  // Sumi-e charcoal-slate to pale ash-ivory stone wash gradient
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#6a6e74');
  grad.addColorStop(0.55, '#50555e');
  grad.addColorStop(0.85, '#3b4048');
  grad.addColorStop(1, '#262a31');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#929292';
  bCtx.fillRect(0, 0, size, size);

  // Hand-brushed irregular ashlar course ink seams
  for (const y of [62, 138, 202]) {
    ctx.strokeStyle = 'rgba(11, 13, 17, 0.84)';
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 24; x <= size; x += 24) {
      ctx.lineTo(x, y + (rand() - 0.5) * 3.0);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(202, 200, 190, 0.2)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, y + 3.5);
    ctx.lineTo(size, y + 3.5);
    ctx.stroke();

    bCtx.fillStyle = '#242424';
    bCtx.fillRect(0, y, size, 5);
  }

  // Dry-brush horizontal chisel/stone strokes (kasure texture)
  for (let s = 0; s < 95; s++) {
    const sx = rand() * size;
    const sy = rand() * size;
    const len = 10 + rand() * 32;
    ctx.strokeStyle = rand() > 0.44 ? 'rgba(14, 16, 20, 0.22)' : 'rgba(204, 200, 190, 0.13)';
    ctx.lineWidth = 1.0 + rand() * 2.2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + len, sy + (rand() - 0.5) * 2.4);
    ctx.stroke();
  }

  // Ink-wash mottling & damp charcoal base stains
  for (let i = 0; i < 190; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 4 + rand() * 17;
    const isLower = y > size * 0.6;
    if (isLower && rand() > 0.45) {
      ctx.fillStyle = 'rgba(18, 22, 24, 0.28)';
    } else if (rand() > 0.58) {
      ctx.fillStyle = 'rgba(196, 192, 182, 0.08)';
    } else {
      ctx.fillStyle = 'rgba(14, 17, 22, 0.18)';
    }
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.58, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();

    const gVal = rand() > 0.5 ? 188 : 108;
    bCtx.fillStyle = `rgba(${gVal},${gVal},${gVal},0.26)`;
    bCtx.beginPath();
    bCtx.arc(x, y, r * 0.48, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Tapered calligraphic cracks
  for (let c = 0; c < 8; c++) {
    let x = rand() * size;
    let y = rand() * size * 0.45;
    ctx.strokeStyle = 'rgba(10, 12, 16, 0.84)';
    bCtx.strokeStyle = '#181818';
    bCtx.lineWidth = 2.4;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      const nx = x + (rand() - 0.5) * 26;
      const ny = y + 10 + rand() * 20;
      ctx.lineWidth = Math.max(0.7, 2.3 - s * 0.34);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      bCtx.lineTo(nx, ny);
      x = nx;
      y = ny;
    }
    bCtx.stroke();
  }

  return {
    albedo: finalizeTexture(canvas, { srgb: true, anisotropy }),
    bump: finalizeTexture(bCanvas, { srgb: false, anisotropy }),
  };
}

/** Aged Japanese shrine plaster wall (shikkui) styled like warm ivory-ash washi paper with sumi ink runoff */
function createPlasterWallTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(82411);

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#5a5f66');
  grad.addColorStop(0.22, '#7d7b74'); // subtle weathered ivory plaster midtone
  grad.addColorStop(0.74, '#666662');
  grad.addColorStop(1, '#30343a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Brush-troweled wash blotches & paper grain
  for (let i = 0; i < 220; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle =
      rand() > 0.5 ? 'rgba(214, 206, 188, 0.085)' : 'rgba(20, 23, 28, 0.14)';
    ctx.beginPath();
    ctx.ellipse(x, y, 8 + rand() * 26, 4 + rand() * 13, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine horizontal washi fiber brush drags
  for (let b = 0; b < 80; b++) {
    const bx = rand() * size;
    const by = rand() * size;
    ctx.strokeStyle = rand() > 0.48 ? 'rgba(212, 206, 192, 0.09)' : 'rgba(18, 20, 25, 0.14)';
    ctx.lineWidth = 0.8 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + 12 + rand() * 28, by + (rand() - 0.5) * 3);
    ctx.stroke();
  }

  // Occasional aged plaster peel exposing charcoal clay beneath
  for (let p = 0; p < 4; p++) {
    const px = 24 + rand() * (size - 48);
    const py = 50 + rand() * (size - 90);
    ctx.fillStyle = 'rgba(32, 33, 38, 0.58)';
    ctx.beginPath();
    ctx.ellipse(px, py, 10 + rand() * 16, 6 + rand() * 12, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sumi-e rain runoff drips from eaves
  for (let s = 0; s < 18; s++) {
    const sx = rand() * size;
    const len = 36 + rand() * 112;
    const sg = ctx.createLinearGradient(sx, 0, sx, len);
    sg.addColorStop(0, 'rgba(12, 14, 18, 0.58)');
    sg.addColorStop(1, 'rgba(12, 14, 18, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(sx, 0, 2.5 + rand() * 5.5, len);
  }
  for (let m = 0; m < 16; m++) {
    ctx.fillStyle = 'rgba(24, 28, 30, 0.28)';
    ctx.beginPath();
    ctx.arc(rand() * size, size - 4 - rand() * 26, 8 + rand() * 16, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, { srgb: true, repeatX: 2, repeatY: 1, anisotropy });
}

/** Traditional curved Kawara ceramic roof tiles with woodblock ink ribs & dry-brush lip highlights */
function createRoofTileTextures(anisotropy: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bCanvas, bCtx] = makeCanvas(size, size);
  const rand = createSeededRandom(44219);

  ctx.fillStyle = '#12151b';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#282828';
  bCtx.fillRect(0, 0, size, size);

  const cols = 8;
  const rows = 8;
  const cw = size / cols;
  const rh = size / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      const y = r * rh;
      const toneShift = (rand() - 0.5) * 16;

      const g = ctx.createLinearGradient(x, y, x + cw, y);
      g.addColorStop(0, '#12151c');
      g.addColorStop(
        0.34,
        `rgb(${Math.round(58 + toneShift)},${Math.round(64 + toneShift)},${Math.round(74 + toneShift)})`
      );
      g.addColorStop(0.64, '#252a33');
      g.addColorStop(1, '#0d1015');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cw, rh);

      // Hand-inked irregular tile overlap shadow & crisp ash-ivory highlight lip
      ctx.strokeStyle = 'rgba(8, 9, 12, 0.88)';
      ctx.lineWidth = 2.0 + rand() * 0.9;
      ctx.beginPath();
      ctx.moveTo(x, y + rh - 1.5);
      ctx.lineTo(x + cw, y + rh - 1.5 + (rand() - 0.5) * 1.4);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(196, 198, 196, 0.24)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x + 2, y + rh - 4);
      ctx.lineTo(x + cw - 2, y + rh - 4 + (rand() - 0.5) * 1.2);
      ctx.stroke();

      // Subtle vertical woodblock brush streak along tile barrel
      if (rand() > 0.35) {
        ctx.strokeStyle = 'rgba(10, 12, 16, 0.28)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x + cw * 0.72, y + 2);
        ctx.lineTo(x + cw * 0.72 + (rand() - 0.5) * 2, y + rh - 5);
        ctx.stroke();
      }

      const bg = bCtx.createLinearGradient(x, y, x + cw, y);
      bg.addColorStop(0, '#2e2e2e');
      bg.addColorStop(0.45, '#e6e6e6');
      bg.addColorStop(1, '#202020');
      bCtx.fillStyle = bg;
      bCtx.fillRect(x, y, cw, rh - 2);
    }
  }

  return {
    albedo: finalizeTexture(canvas, { srgb: true, repeatX: 4, repeatY: 3, anisotropy }),
    bump: finalizeTexture(bCanvas, { srgb: false, repeatX: 4, repeatY: 3, anisotropy }),
  };
}

/** Weathered cedar timber & aged cinnabar-crimson shrine wood with sumi dry-brush grain */
function createWoodTexture(
  baseHex: string,
  darkHex: string,
  highlightHex: string,
  seed: number,
  anisotropy: number,
  agedPeel = false
): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(seed);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Expressive woodblock grain strokes with variable width
  ctx.lineCap = 'round';
  for (let i = 0; i < 88; i++) {
    const x = rand() * size;
    ctx.strokeStyle = rand() > 0.4 ? darkHex : highlightHex;
    ctx.globalAlpha = 0.28 + rand() * 0.34;
    ctx.lineWidth = 0.9 + rand() * 3.8;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(
      x + (rand() - 0.5) * 14,
      size * 0.33,
      x + (rand() - 0.5) * 14,
      size * 0.66,
      x + (rand() - 0.5) * 8,
      size
    );
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Hand-brushed lacquer wear & charcoal patina on crimson Torii / shrine wood
  if (agedPeel) {
    for (let w = 0; w < 26; w++) {
      ctx.fillStyle = rand() > 0.35 ? 'rgba(20, 14, 16, 0.44)' : 'rgba(182, 166, 152, 0.1)';
      ctx.fillRect(rand() * size, rand() * size, 2 + rand() * 9, 14 + rand() * 44);
    }
  }

  // Irregular hand-inked plank seams
  for (const px of [64, 128, 192]) {
    ctx.strokeStyle = 'rgba(10, 10, 13, 0.72)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    for (let y = 32; y <= size; y += 32) {
      ctx.lineTo(px + (rand() - 0.5) * 2.4, y);
    }
    ctx.stroke();
  }

  return finalizeTexture(canvas, { srgb: true, repeatX: 2, repeatY: 2, anisotropy });
}

/** Warm softly glowing shoji lattice panel for temple sanctuary windows */
function createShojiLatticeTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);

  const grad = ctx.createRadialGradient(size * 0.5, size * 0.65, 8, size * 0.5, size * 0.5, size * 0.72);
  grad.addColorStop(0, '#d89a5a');
  grad.addColorStop(0.5, '#7e5236');
  grad.addColorStop(1, '#262128');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#1b1719';
  const cols = 4;
  const rows = 6;
  for (let c = 0; c <= cols; c++) {
    ctx.fillRect((c * size) / cols - 3, 0, 6, size);
  }
  for (let r = 0; r <= rows; r++) {
    ctx.fillRect(0, (r * size) / rows - 3, size, 6);
  }

  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/** Gnarled dark maple bark with deep vertical fissures and cool moss crevices */
function createMapleBarkTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(90123);

  ctx.fillStyle = '#2d2422';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 96; i++) {
    const x = rand() * size;
    const w = 1.5 + rand() * 6.5;
    ctx.strokeStyle = rand() > 0.44 ? '#171212' : '#4a3d38';
    ctx.globalAlpha = 0.45 + rand() * 0.35;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.quadraticCurveTo(x + (rand() - 0.5) * 26, size * 0.5, x + (rand() - 0.5) * 14, size);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  for (let m = 0; m < 18; m++) {
    ctx.fillStyle = 'rgba(66, 84, 58, 0.28)';
    ctx.beginPath();
    ctx.ellipse(rand() * size, rand() * size, 8 + rand() * 18, 5 + rand() * 11, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, { srgb: true, repeatX: 2, repeatY: 4, anisotropy });
}

/**
 * Painterly Japanese sumi-e maple bough cluster:
 * Expressive calligraphy twigs, crisp inked 5-lobed palmate leaf strokes, and
 * rich crimson/vermilion/russet/warm-ivory pigment washes preserving red color identity.
 */
function createMapleLeafClusterTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(73915);

  ctx.clearRect(0, 0, size, size);

  // Expressive sumi-ink branching twigs with tapering line width
  ctx.strokeStyle = 'rgba(16, 13, 15, 0.9)';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.9);
  ctx.quadraticCurveTo(size * 0.45, size * 0.56, size * 0.22, size * 0.34);
  ctx.stroke();

  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.78);
  ctx.quadraticCurveTo(size * 0.58, size * 0.5, size * 0.8, size * 0.32);
  ctx.stroke();

  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(size * 0.49, size * 0.64);
  ctx.quadraticCurveTo(size * 0.47, size * 0.4, size * 0.52, size * 0.18);
  ctx.stroke();

  const drawMapleLeaf = (
    cx: number,
    cy: number,
    scale: number,
    rot: number,
    fill: string,
    edge: string,
    veinInk: boolean
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(scale, scale);

    const lobes = [-1.22, -0.6, 0, 0.6, 1.22];
    const lengths = [0.6, 0.92, 1.18, 0.92, 0.6];

    ctx.beginPath();
    ctx.moveTo(0, 10);
    for (let i = 0; i < lobes.length; i++) {
      const a = lobes[i] - Math.PI / 2;
      const len = 29 * lengths[i] * (0.92 + rand() * 0.16);
      ctx.lineTo(Math.cos(a - 0.18) * len * 0.36, Math.sin(a - 0.18) * len * 0.36);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.lineTo(Math.cos(a + 0.18) * len * 0.36, Math.sin(a + 0.18) * len * 0.36);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    // Woodblock / sumi-e inked leaf contour
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.9;
    ctx.lineJoin = 'round';
    ctx.stroke();

    if (veinInk) {
      ctx.strokeStyle = 'rgba(20, 10, 12, 0.52)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.lineTo(0, -18);
      ctx.moveTo(0, 2);
      ctx.lineTo(-10, -10);
      ctx.moveTo(0, 2);
      ctx.lineTo(10, -10);
      ctx.stroke();
    }
    ctx.restore();
  };

  // Clustered irregular sub-sprigs preserving airy painted negative space
  const sprigCenters: Array<[number, number, number]> = [
    [size * 0.5, size * 0.46, 56],
    [size * 0.27, size * 0.44, 38],
    [size * 0.73, size * 0.45, 38],
    [size * 0.42, size * 0.27, 34],
    [size * 0.62, size * 0.64, 34],
  ];

  // Deep charcoal-crimson shadow foliage mass
  const backColors = ['#4a151b', '#5e1a21', '#3b1016'];
  for (let i = 0; i < 30; i++) {
    const [sx, sy, sr] = sprigCenters[i % sprigCenters.length];
    const angle = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * sr;
    drawMapleLeaf(
      sx + Math.cos(angle) * dist,
      sy + Math.sin(angle) * dist * 0.85,
      0.68 + rand() * 0.48,
      angle + (rand() - 0.5) * 1.4,
      backColors[Math.floor(rand() * backColors.length)],
      '#150b0e',
      false
    );
  }

  // Mid vermilion & blood-crimson painted maple brush leaves
  const midColors = ['#9c272c', '#b43232', '#862027', '#c23f35'];
  for (let i = 0; i < 36; i++) {
    const [sx, sy, sr] = sprigCenters[(i + 1) % sprigCenters.length];
    const angle = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * (sr * 0.92);
    drawMapleLeaf(
      sx + Math.cos(angle) * dist,
      sy + Math.sin(angle) * dist * 0.82,
      0.62 + rand() * 0.44,
      (rand() - 0.5) * Math.PI * 2,
      midColors[Math.floor(rand() * midColors.length)],
      '#240b0e',
      i % 2 === 0
    );
  }

  // Subtle sunlit coral-ivory & bright vermilion painterly rim tips
  const tipColors = ['#d95443', '#e26a52', '#c84238'];
  for (let i = 0; i < 20; i++) {
    const [sx, sy, sr] = sprigCenters[(i + 2) % sprigCenters.length];
    const angle = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * (sr * 0.74);
    drawMapleLeaf(
      sx + Math.cos(angle) * dist,
      sy - 6 + Math.sin(angle) * dist * 0.75,
      0.54 + rand() * 0.36,
      (rand() - 0.5) * Math.PI * 2,
      tipColors[Math.floor(rand() * tipColors.length)],
      '#3a1114',
      true
    );
  }

  return finalizeTexture(canvas, { srgb: true, clamp: true, anisotropy });
}

/** Single crisp fallen crimson maple leaf with sumi-ink edge contour */
function createSingleLeafTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  ctx.save();
  ctx.translate(64, 72);
  const lobes = [-1.15, -0.55, 0, 0.55, 1.15];
  const lengths = [0.65, 0.92, 1.15, 0.92, 0.65];

  ctx.beginPath();
  ctx.moveTo(0, 18);
  for (let i = 0; i < lobes.length; i++) {
    const a = lobes[i] - Math.PI / 2;
    const len = 48 * lengths[i];
    ctx.lineTo(Math.cos(a - 0.22) * len * 0.42, Math.sin(a - 0.22) * len * 0.42);
    ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.lineTo(Math.cos(a + 0.22) * len * 0.42, Math.sin(a + 0.22) * len * 0.42);
  }
  ctx.closePath();

  const grad = ctx.createRadialGradient(0, -10, 4, 0, -10, 56);
  grad.addColorStop(0, '#dc5b48');
  grad.addColorStop(0.65, '#9d252b');
  grad.addColorStop(1, '#441219');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(18, 9, 12, 0.86)';
  ctx.lineWidth = 3.0;
  ctx.stroke();
  ctx.restore();

  return finalizeTexture(canvas, { srgb: true, clamp: true, anisotropy });
}

/** Surrounding mossy mountain-earth ground texture with slate soil & autumn loam */
function createTerrainEarthTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(6619);

  ctx.fillStyle = '#1e272e';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 720; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 34;
    const roll = rand();
    if (roll < 0.38) {
      ctx.fillStyle = 'rgba(44, 58, 48, 0.28)'; // dark forest moss
    } else if (roll < 0.72) {
      ctx.fillStyle = 'rgba(25, 33, 42, 0.34)'; // cool slate earth
    } else if (roll < 0.9) {
      ctx.fillStyle = 'rgba(68, 49, 36, 0.2)'; // decayed leaf soil
    } else {
      ctx.fillStyle = 'rgba(138, 76, 38, 0.14)'; // sparse fallen leaf dust
    }
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.65, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, { srgb: true, repeatX: 18, repeatY: 18, anisotropy });
}

/**
 * High-detail celestial Blood-Red Moon albedo texture synthesized with multi-octave
 * lunar highland noise, realistic interconnected basaltic maria basins, fine crater
 * rims, and subtle ejecta rays. Rendered on a crisp circular celestial disc shader.
 */
function createBloodMoonTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Fast deterministic 2D value noise + fBM for organic lunar regolith & maria
  const hash2 = (x: number, y: number): number => {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return h - Math.floor(h);
  };
  const vNoise = (x: number, y: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy);
    const b = hash2(ix + 1, iy);
    const c = hash2(ix, iy + 1);
    const d = hash2(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const fbm = (x: number, y: number, octaves: number): number => {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    for (let o = 0; o < octaves; o++) {
      val += amp * vNoise(x * freq, y * freq);
      freq *= 2.04;
      amp *= 0.5;
    }
    return val;
  };

  // Authentic interconnected near-side lunar maria basins (large soft organic basaltic seas)
  const mariaBasins: Array<[number, number, number, number, number]> = [
    [-0.28, -0.26, 0.48, 0.38, 0.76], // Mare Imbrium
    [-0.44, 0.08, 0.42, 0.48, 0.68],  // Oceanus Procellarum
    [0.12, -0.28, 0.34, 0.28, 0.74],  // Mare Serenitatis
    [0.28, -0.02, 0.38, 0.3, 0.72],   // Mare Tranquillitatis
    [0.46, 0.16, 0.28, 0.24, 0.66],   // Mare Fecunditatis
    [-0.12, 0.22, 0.32, 0.26, 0.58],  // Mare Nubium
    [0.54, -0.18, 0.2, 0.18, 0.64],   // Mare Crisium
    [0.02, -0.52, 0.36, 0.2, 0.52],   // Mare Frigoris
  ];

  // Subtle dusty lunar craters (soft realistic relief — never polka-dot holes)
  const rand = createSeededRandom(198703);
  const craters: Array<[number, number, number, number]> = [
    [-0.18, 0.52, 0.085, 0.12], // Tycho highland crater
    [-0.3, -0.02, 0.072, 0.1],  // Copernicus crater
    [0.16, 0.42, 0.06, 0.09],
    [0.34, -0.44, 0.055, 0.08],
  ];
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * 0.84;
    craters.push([
      Math.cos(a) * d,
      Math.sin(a) * d,
      0.028 + rand() * 0.052,
      0.045 + rand() * 0.065,
    ]);
  }

  const half = size * 0.5;
  for (let py = 0; py < size; py++) {
    const ny = (py - half) / half;
    for (let px = 0; px < size; px++) {
      const nx = (px - half) / half;
      const r2 = nx * nx + ny * ny;
      const idx = (py * size + px) * 4;

      // Spherical foreshortening near lunar limb
      const clampedR = Math.min(Math.sqrt(r2), 0.999);
      const zSphere = Math.sqrt(Math.max(0.001, 1 - clampedR * clampedR));
      const sx = nx / (0.66 + 0.34 * zSphere);
      const sy = ny / (0.66 + 0.34 * zSphere);

      // Multi-scale domain-warped fBM for painterly lunar highlands & mottled mare shores
      const warpX = fbm(sx * 2.3 + 3.1, sy * 2.3 + 1.4, 3) - 0.5;
      const warpY = fbm(sx * 2.3 - 1.9, sy * 2.3 + 4.2, 3) - 0.5;
      const regolith = fbm((sx + warpX * 0.46) * 3.4 + 5.2, (sy + warpY * 0.46) * 3.4 + 2.7, 5);
      const fineGrain = fbm(sx * 11.5 + 1.1, sy * 11.5 - 2.3, 3);
      const macroMottle = fbm(sx * 1.9 - 2.4, sy * 1.9 + 0.8, 3);

      // Accumulate soft organic dark basaltic maria continents
      let mariaMask = 0;
      for (let m = 0; m < mariaBasins.length; m++) {
        const [mx, my, rx, ry, strength] = mariaBasins[m];
        const dx = (sx + warpX * 0.38 - mx) / rx;
        const dy = (sy + warpY * 0.38 - my) / ry;
        const dist = Math.hypot(dx, dy);
        if (dist < 1.2) {
          const edge = 1 - Math.min(1, dist / 1.2);
          // Smooth S-curve coastline so maria look painted & natural
          const smoothEdge = edge * edge * (3 - 2 * edge);
          mariaMask = Math.max(mariaMask, smoothEdge * strength);
        }
      }
      mariaMask = Math.min(1, mariaMask * (0.64 + regolith * 0.72));

      // Gentle feathered crater shading + faint pale rims
      let craterDelta = 0;
      for (let c = 0; c < craters.length; c++) {
        const [cx, cy, cr, depth] = craters[c];
        const d = Math.hypot(sx - cx, sy - cy);
        if (d < cr * 1.45) {
          const t = d / cr;
          if (t < 0.9) {
            const bowl = 1 - (t / 0.9) * (t / 0.9);
            craterDelta -= bowl * bowl * depth;
          } else {
            const rim = Math.sin(((t - 0.9) / 0.55) * Math.PI);
            const sunBias = ((sx - cx) * -0.55 + (sy - cy) * -0.82) / Math.max(0.001, d);
            craterDelta += rim * depth * (0.45 + sunBias * 0.35);
          }
        }
      }

      // Faint pale highland ejecta rays radiating from southern Tycho crater
      const rayDx = sx - -0.18;
      const rayDy = sy - 0.52;
      const rayDist = Math.hypot(rayDx, rayDy);
      const rayAng = Math.atan2(rayDy, rayDx);
      const rays =
        rayDist > 0.07 && rayDist < 0.8
          ? Math.max(0, Math.sin(rayAng * 8.0 + 0.4) * Math.cos(rayAng * 5.0 - 0.8)) *
            (1 - rayDist / 0.8) *
            0.16
          : 0;

      // Combine luminance: luminous dusty rose-peach highlands vs deep crimson-garnet maria seas
      let lum =
        0.84 +
        (regolith - 0.5) * 0.3 +
        (macroMottle - 0.5) * 0.16 +
        (fineGrain - 0.5) * 0.1 -
        mariaMask * 0.52 +
        craterDelta +
        rays;
      const shade = 0.84 + 0.16 * (zSphere * 0.74 - nx * 0.16 - ny * 0.14);
      lum = Math.max(0.18, Math.min(1.0, lum * shade));

      // Painterly blood-moon palette matching reference art: soft coral-rose highlands -> deep garnet seas
      const rCol = Math.round(92 + lum * 163);
      const gCol = Math.round(28 + Math.pow(lum, 1.38) * 144);
      const bCol = Math.round(34 + Math.pow(lum, 1.44) * 134);

      data[idx] = Math.min(255, rCol);
      data[idx + 1] = Math.min(255, gCol);
      data[idx + 2] = Math.min(255, bCol);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return finalizeTexture(canvas, { srgb: true, clamp: true, anisotropy });
}

/** Soft radial glow sprite for moon aura and subtle lantern halos */
function createSoftGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.22, 'rgba(255, 240, 224, 0.52)');
  grad.addColorStop(0.58, 'rgba(255, 204, 178, 0.12)');
  grad.addColorStop(1, 'rgba(255, 180, 160, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return finalizeTexture(canvas, { srgb: true, clamp: true, anisotropy: 1 });
}

/** Soft calligraphic sumi-e ink-wash cloud ribbon (kumogata) texture for low-overdraw horizon mist */
function createMistWispTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(3081);

  ctx.clearRect(0, 0, size, size);
  // Horizontal layered brush-wash cloud ribbons (pale grey-ivory upper wash -> cool slate fade)
  for (let i = 0; i < 12; i++) {
    const px = size * (0.24 + rand() * 0.52);
    const py = size * (0.36 + rand() * 0.28);
    const rx = size * (0.22 + rand() * 0.18);
    const ry = size * (0.065 + rand() * 0.08);
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(1, ry / rx);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
    grad.addColorStop(0, i % 3 === 0 ? 'rgba(202, 198, 190, 0.16)' : 'rgba(138, 150, 166, 0.14)');
    grad.addColorStop(0.55, 'rgba(92, 102, 118, 0.065)');
    grad.addColorStop(1, 'rgba(62, 70, 84, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return finalizeTexture(canvas, { srgb: true, clamp: true, anisotropy: 1 });
}

/** Twisted sacred rice-straw Shimenawa rope texture for Torii & shrine bindings */
function createShimenawaRopeTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(49103);

  ctx.fillStyle = '#7e6a4b';
  ctx.fillRect(0, 0, size, size);

  // Diagonal braided straw twists
  for (let y = -size; y < size * 2; y += 16) {
    const grad = ctx.createLinearGradient(0, y, 0, y + 16);
    grad.addColorStop(0, '#3f3222');
    grad.addColorStop(0.35, '#9d8760');
    grad.addColorStop(0.7, '#756142');
    grad.addColorStop(1, '#31261a');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(-20, y);
    ctx.lineTo(size + 20, y + 72);
    ctx.stroke();
  }

  // Fine weathered fibrous straw strands & damp age darkening
  for (let i = 0; i < 160; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.strokeStyle = rand() > 0.45 ? 'rgba(196, 174, 130, 0.25)' : 'rgba(36, 28, 19, 0.34)';
    ctx.lineWidth = 1 + rand() * 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 14 + rand() * 16, y + 4 + rand() * 7);
    ctx.stroke();
  }

  return finalizeTexture(canvas, { srgb: true, repeatX: 6, repeatY: 1, anisotropy });
}

/** Aged parchment Ofuda prayer slip & calligraphic seal markings */
function createOfudaPaperTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(61209);

  // Aged damp washi parchment gradient
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#cfc4ad');
  grad.addColorStop(0.65, '#bdb096');
  grad.addColorStop(1, '#94866d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle paper fiber grain & weather foxing
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(72, 58, 42, 0.12)' : 'rgba(244, 236, 220, 0.12)';
    ctx.beginPath();
    ctx.ellipse(rand() * size, rand() * size, 5 + rand() * 14, 3 + rand() * 8, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dark sumi-ink border rule
  ctx.strokeStyle = 'rgba(24, 22, 26, 0.72)';
  ctx.lineWidth = 5;
  ctx.strokeRect(18, 16, size - 36, size - 32);

  // Stylized abstract vertical brush calligraphy strokes (evocative inkbound seal script)
  ctx.strokeStyle = 'rgba(18, 17, 22, 0.84)';
  ctx.lineCap = 'round';
  const strokes: Array<[number, number, number, number, number]> = [
    [92, 46, 164, 48, 7],
    [128, 38, 126, 98, 8],
    [98, 78, 158, 74, 5],
    [104, 118, 152, 122, 7],
    [126, 112, 112, 162, 6],
    [134, 134, 158, 164, 5],
    [96, 184, 162, 180, 6],
    [128, 176, 130, 218, 7],
  ];
  for (const [x0, y0, x1, y1, lw] of strokes) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) * 0.5 + (rand() - 0.5) * 14, (y0 + y1) * 0.5, x1, y1);
    ctx.stroke();
  }

  // Faded vermilion shrine stamp (hanko seal)
  ctx.strokeStyle = 'rgba(154, 42, 46, 0.72)';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(108, 198, 40, 32);
  ctx.fillStyle = 'rgba(154, 42, 46, 0.25)';
  ctx.fillRect(112, 202, 32, 24);

  return finalizeTexture(canvas, { srgb: true, clamp: true, anisotropy });
}

/** Velvety deep nocturnal forest moss texture for masonry ledges, cairns, and statues */
function createMossCapTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(77813);

  ctx.fillStyle = '#253528';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 360; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 4 + rand() * 14;
    const roll = rand();
    if (roll < 0.42) {
      ctx.fillStyle = 'rgba(54, 78, 52, 0.42)';
    } else if (roll < 0.76) {
      ctx.fillStyle = 'rgba(26, 40, 30, 0.48)';
    } else {
      ctx.fillStyle = 'rgba(92, 114, 72, 0.28)'; // moonlit moss tips
    }
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.72, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, { srgb: true, repeatX: 2, repeatY: 2, anisotropy });
}

/** Oxidized ancient Japanese temple bronze (verdigris patina over dark cast bronze) */
function createVerdigrisBronzeTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = createSeededRandom(94321);

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#36443f');
  grad.addColorStop(0.45, '#2b3331');
  grad.addColorStop(1, '#1e2425');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Ornamental horizontal temple bell casting bands
  for (const y of [42, 54, 146, 158, 212]) {
    ctx.fillStyle = 'rgba(16, 20, 20, 0.65)';
    ctx.fillRect(0, y, size, 4);
    ctx.fillStyle = 'rgba(104, 142, 128, 0.22)';
    ctx.fillRect(0, y + 4, size, 3);
  }

  // Oxidized verdigris patina streaks & damp mineral blotches
  for (let i = 0; i < 140; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle =
      rand() > 0.45 ? 'rgba(72, 116, 102, 0.24)' : 'rgba(54, 42, 30, 0.22)';
    ctx.beginPath();
    ctx.ellipse(x, y, 5 + rand() * 14, 10 + rand() * 26, (rand() - 0.5) * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, { srgb: true, repeatX: 2, repeatY: 1, anisotropy });
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.min(maxAnisotropy, 6);
  const flagstone = createFlagstoneTextures(aniso);
  const plazaAlbedo = createPlazaTexture(aniso);
  const carvedStone = createCarvedStoneTextures(aniso);
  const plasterWallAlbedo = createPlasterWallTexture(aniso);
  const roofTile = createRoofTileTextures(aniso);
  const darkWoodAlbedo = createWoodTexture('#2e2625', '#171213', '#493d3b', 1117, aniso, false);
  const crimsonWoodAlbedo = createWoodTexture('#5e2627', '#321214', '#813838', 2221, aniso, true);
  const shojiLatticeAlbedo = createShojiLatticeTexture(aniso);
  const mapleBarkAlbedo = createMapleBarkTexture(aniso);
  const mapleLeafCluster = createMapleLeafClusterTexture(aniso);
  const fallenLeafAlpha = createSingleLeafTexture(aniso);
  const terrainEarthAlbedo = createTerrainEarthTexture(aniso);
  const bloodMoonAlbedo = createBloodMoonTexture(aniso);
  const softGlowHalo = createSoftGlowTexture();
  const mistWisp = createMistWispTexture();
  const shimenawaRopeAlbedo = createShimenawaRopeTexture(aniso);
  const ofudaPaperAlbedo = createOfudaPaperTexture(aniso);
  const mossCapAlbedo = createMossCapTexture(aniso);
  const verdigrisBronzeAlbedo = createVerdigrisBronzeTexture(aniso);

  const all: THREE.Texture[] = [
    flagstone.albedo,
    flagstone.bump,
    plazaAlbedo,
    carvedStone.albedo,
    carvedStone.bump,
    plasterWallAlbedo,
    roofTile.albedo,
    roofTile.bump,
    darkWoodAlbedo,
    crimsonWoodAlbedo,
    shojiLatticeAlbedo,
    mapleBarkAlbedo,
    mapleLeafCluster,
    fallenLeafAlpha,
    terrainEarthAlbedo,
    bloodMoonAlbedo,
    softGlowHalo,
    mistWisp,
    shimenawaRopeAlbedo,
    ofudaPaperAlbedo,
    mossCapAlbedo,
    verdigrisBronzeAlbedo,
  ];

  return {
    flagstoneAlbedo: flagstone.albedo,
    flagstoneBump: flagstone.bump,
    plazaAlbedo,
    carvedStoneAlbedo: carvedStone.albedo,
    carvedStoneBump: carvedStone.bump,
    plasterWallAlbedo,
    roofTileAlbedo: roofTile.albedo,
    roofTileBump: roofTile.bump,
    darkWoodAlbedo,
    crimsonWoodAlbedo,
    shojiLatticeAlbedo,
    mapleBarkAlbedo,
    mapleLeafCluster,
    fallenLeafAlpha,
    terrainEarthAlbedo,
    bloodMoonAlbedo,
    softGlowHalo,
    mistWisp,
    shimenawaRopeAlbedo,
    ofudaPaperAlbedo,
    mossCapAlbedo,
    verdigrisBronzeAlbedo,
    setAnisotropy: (_anisotropy: number) => {
      // Anisotropy is baked once at creation time (capped at 2 for Intel iGPUs).
      // Skipping runtime anisotropy mutation avoids tex.needsUpdate=true, which in Three.js
      // forces full GPU re-uploads and mipmap regeneration for all 20 procedural textures.
    },
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
