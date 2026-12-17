// ============================================================
// VELVET CURTAIN RENDERER
// ------------------------------------------------------------
// Pure, DOM-free pixel renderer. It shades a pleated velvet
// drape one pixel at a time:
//
//   • pleats are a phase field (fold phase) → surface slope →
//     normal → wrapped diffuse light + ambient occlusion
//   • velvet "sheen": brightness rises where the pile is seen at
//     a grazing angle (fold flanks), unlike ordinary cloth
//   • wind bends the fold phase more and more towards the hem
//   • the hem trails the motion (spring-driven `lag`) and the
//     fabric gathers: the same pleats compress and deepen as the
//     curtain is drawn aside
//
// It only fills an RGBA buffer, so the same code can be tested
// in Node and used inside the React canvas component.
// ============================================================

export type RGB = readonly [number, number, number];

export interface Palette {
  shadow: RGB; // deepest valley colour
  base: RGB; // mid-tone of the pile
  light: RGB; // lit fold flank
  sheen: RGB; // grazing-angle velvet sheen
  sheenStrength: number;
  shadowAlpha: number; // strength of the shadow cast on the page
}

export const LIGHT_PALETTE: Palette = {
  shadow: [112, 92, 70],
  base: [214, 201, 180],
  light: [247, 241, 229],
  sheen: [255, 249, 236],
  sheenStrength: 0.34,
  shadowAlpha: 0.3,
};

export const DARK_PALETTE: Palette = {
  shadow: [5, 4, 4],
  base: [47, 43, 36],
  light: [118, 108, 90],
  sheen: [196, 180, 150],
  sheenStrength: 0.62,
  shadowAlpha: 0.5,
};

export function mixPalette(a: Palette, b: Palette, m: number): Palette {
  const c = (x: RGB, y: RGB): RGB => [
    x[0] + (y[0] - x[0]) * m,
    x[1] + (y[1] - x[1]) * m,
    x[2] + (y[2] - x[2]) * m,
  ];
  return {
    shadow: c(a.shadow, b.shadow),
    base: c(a.base, b.base),
    light: c(a.light, b.light),
    sheen: c(a.sheen, b.sheen),
    sheenStrength: a.sheenStrength + (b.sheenStrength - a.sheenStrength) * m,
    shadowAlpha: a.shadowAlpha + (b.shadowAlpha - a.shadowAlpha) * m,
  };
}

export interface FrameParams {
  /** CSS size of the whole stage the curtain hangs in. */
  width: number;
  height: number;
  /** 0 = closed, 1 = fully drawn aside. */
  progress: number;
  /** Fraction of the width the leading edge travels (0.7 → ends at 30%). */
  travel: number;
  /** Seconds, drives the wind. */
  time: number;
  /** Hem displacement in CSS px (+ = hem is right of the top). */
  lag: number;
  /** Wind strength 0..1 (use 0 for reduced motion). */
  wind: number;
  palette: Palette;
  /** Gap between the hem and the bottom of the stage (fraction of height). */
  hemGap: number;
}

// ------------------------------------------------------------
// helpers
// ------------------------------------------------------------

const TAU = Math.PI * 2;
const TS = 2048;
const SIN = new Float32Array(TS + TS / 4 + 2);
for (let i = 0; i < SIN.length; i++) SIN[i] = Math.sin((TAU * i) / TS);

// every pleat gets its own depth, so the drape never looks machine-made
const PLEAT = new Float32Array(64);
for (let i = 0; i < 64; i++) {
  const r = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  PLEAT[i] = 0.7 + 0.62 * (r - Math.floor(r));
}

const GX = 56;
const GY = 28;
const gridTurns = new Float32Array((GX + 1) * (GY + 1)); // phase, in turns
const gridAmp = new Float32Array((GX + 1) * (GY + 1)); // slope amplitude

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/** Smooth gusting 0.15 .. 1.05 */
export function gust(t: number): number {
  return (
    0.62 +
    0.3 * Math.sin(0.42 * t + 0.9 * Math.sin(0.17 * t)) +
    0.13 * Math.sin(0.93 * t + 1.1)
  );
}

/** Number of pleats for a stage width (fewer on phones). */
export function foldCountFor(width: number): number {
  return clamp(Math.round(width / 88), 6, 15);
}

let hemCol = new Float32Array(0);
let rowShift = new Float32Array(0);
let rowEdge = new Float32Array(0);
let rowLight = new Float32Array(0);

// ------------------------------------------------------------
// main
// ------------------------------------------------------------

export function renderCurtain(
  out: Uint8ClampedArray,
  bw: number,
  bh: number,
  p: FrameParams,
): void {
  const W = p.width;
  const H = p.height;
  const s = bw / W; // buffer px per CSS px
  const invS = 1 / s;
  const t = p.time;
  const wind = p.wind;
  const gu = gust(t);
  const unit = clamp(W / 1000, 0.55, 1.15); // scales pixel-based wobble
  const N = foldCountFor(W);

  const L = p.travel * W * clamp(p.progress, 0, 1); // leading edge
  const fabricW = Math.max(W - L, 40);
  const gather = fabricW / W; // 1 closed … 0.3 gathered
  const slopeBase = 1.0 * Math.pow(gather, -0.45);

  // ---- fold phase + slope amplitude on a coarse grid ----------
  for (let gy = 0; gy <= GY; gy++) {
    const v = gy / GY;
    const v2 = v * v;
    for (let gx = 0; gx <= GX; gx++) {
      const u = gx / GX;
      const stat =
        3.1 * Math.sin(TAU * (0.9 * u + 0.15)) * (0.35 + 0.65 * v) +
        1.1 * Math.sin(TAU * (2.3 * u + 0.45 * v) + 1.2) +
        0.45 * Math.sin(TAU * 5.1 * u + 0.7) * v +
        1.2 * v * Math.sin(TAU * 0.6 * u);
      const dyn =
        wind *
        gu *
        v2 *
        (0.95 * Math.sin(1.55 * t + 4.2 * u + 2.9 * v) +
          0.55 * Math.sin(2.6 * t + 9.5 * u + 5.1 * v + 1.7) +
          0.3 * Math.sin(4.3 * t + 17 * u + 3 * v));
      const ampVar = 0.86 + 0.26 * Math.sin(TAU * (1.7 * u + 0.3) + 0.9 * v);
      const ampV = 0.8 + 0.3 * v;
      const billow =
        1 + wind * gu * 0.3 * v2 * Math.sin(1.3 * t + 6.5 * u + 4.0 * v);
      const i = gy * (GX + 1) + gx;
      gridTurns[i] = (stat + dyn) / TAU;
      gridAmp[i] = slopeBase * ampVar * ampV * billow;
    }
  }

  // ---- per-row / per-column tables ----------------------------
  if (rowShift.length < bh) {
    rowShift = new Float32Array(bh);
    rowEdge = new Float32Array(bh);
    rowLight = new Float32Array(bh);
  }
  if (hemCol.length < bw) hemCol = new Float32Array(bw);

  const swayPx = 6 * unit;
  const shiftAt = (v: number) =>
    p.lag * Math.pow(v, 1.5) +
    wind * gu * swayPx * Math.pow(v, 2.2) * Math.sin(1.15 * t + 2.2 * v + 0.6);

  for (let iy = 0; iy < bh; iy++) {
    const v = clamp(((iy + 0.5) * invS) / H, 0, 1);
    const sh = shiftAt(v);
    rowShift[iy] = sh;
    rowEdge[iy] =
      L + sh + wind * 3 * unit * v * Math.sin(5.5 * v + 1.3 * t) * (L > 1 ? 1 : 0);
    rowLight[iy] = 1.0 - 0.27 * Math.pow(v, 1.2);
  }

  const hemBase = H * (1 - p.hemGap) - Math.max(6, 0.012 * H);
  const hemAmp = 5 * unit;
  const shift1 = shiftAt(1);
  for (let ix = 0; ix < bw; ix++) {
    const x = (ix + 0.5) * invS;
    const u = (x - shift1 - L) / fabricW;
    const uc = clamp(u, 0, 1);
    // phase at the hem row, sampled from the grid's last row
    const gxf = uc * GX;
    const g0 = gxf | 0;
    const g1 = g0 < GX ? g0 + 1 : GX;
    const fx = gxf - g0;
    const row = GY * (GX + 1);
    const turns =
      N * u + gridTurns[row + g0] * (1 - fx) + gridTurns[row + g1] * fx;
    const tt = turns - Math.floor(turns);
    const sn = SIN[(tt * TS) | 0];
    const wob =
      wind *
      gu *
      (4.5 * Math.sin(1.9 * t + 7 * uc + 0.5) +
        2.5 * Math.sin(3.1 * t + 15 * uc)) *
      unit;
    hemCol[ix] = hemBase + hemAmp * sn * 0.9 + wob + 0.35 * p.lag * (uc - 0.5);
  }

  // ---- palette ------------------------------------------------
  const pal = p.palette;
  const [shR, shG, shB] = pal.shadow;
  const [bsR, bsG, bsB] = pal.base;
  const [lgR, lgG, lgB] = pal.light;
  const [snR, snG, snB] = pal.sheen;
  const sheenK = pal.sheenStrength;
  const shadowA = pal.shadowAlpha;

  const LX = -0.62;
  const LZ = 0.78;
  const hemH = clamp(H * 0.032, 14, 30);
  const invW = 1 / W;
  const invFabricW = 1 / fabricW;

  // ---- pixels -------------------------------------------------
  for (let iy = 0; iy < bh; iy++) {
    const py = (iy + 0.5) * invS;
    const v = clamp(py / H, 0, 1);
    const shift = rowShift[iy];
    const edge = rowEdge[iy];
    const light = rowLight[iy];
    const vg = v * GY;
    const gy0 = vg | 0;
    const gy1 = gy0 < GY ? gy0 + 1 : GY;
    const fy = vg - gy0;
    const topShade = v < 0.13 ? 0.76 + 0.24 * smooth01(v / 0.13) : 1;
    const rowOff0 = gy0 * (GX + 1);
    const rowOff1 = gy1 * (GX + 1);
    let o = iy * bw * 4;

    for (let ix = 0; ix < bw; ix++, o += 4) {
      const px = (ix + 0.5) * invS;
      const d = px - edge; // distance from leading edge (CSS px)

      // outside the cloth: left of the edge → cast shadow
      let aE = d * s + 0.5;
      if (aE <= 0) {
        const sa = shadowA * Math.exp(d * 0.07);
        out[o] = 0;
        out[o + 1] = 0;
        out[o + 2] = 0;
        out[o + 3] = sa * 255;
        continue;
      }
      if (aE > 1) aE = 1;

      const hemY = hemCol[ix];
      const dh = hemY - py; // distance above the hem
      let aH = dh * s + 0.5;
      if (aH <= 0) {
        const sa = shadowA * 0.35 * Math.exp(dh * 0.18);
        out[o] = 0;
        out[o + 1] = 0;
        out[o + 2] = 0;
        out[o + 3] = sa * 255;
        continue;
      }
      if (aH > 1) aH = 1;

      // fabric coordinates
      const u = (px - shift - L) * invFabricW;
      const uc = u < 0 ? 0 : u > 1 ? 1 : u;
      const gxf = uc * GX;
      const g0 = gxf | 0;
      const g1 = g0 < GX ? g0 + 1 : GX;
      const fx = gxf - g0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      const turns =
        N * u +
        gridTurns[rowOff0 + g0] * w00 +
        gridTurns[rowOff0 + g1] * w10 +
        gridTurns[rowOff1 + g0] * w01 +
        gridTurns[rowOff1 + g1] * w11;
      let amp =
        gridAmp[rowOff0 + g0] * w00 +
        gridAmp[rowOff0 + g1] * w10 +
        gridAmp[rowOff1 + g0] * w01 +
        gridAmp[rowOff1 + g1] * w11;

      const fl = Math.floor(turns);
      const tt = turns - fl;
      const idx = (tt * TS) | 0;
      const sn = SIN[idx];
      const cs = SIN[idx + (TS >> 2)];

      // 2nd harmonic: wide soft crests, tighter valleys
      const i2 = (idx << 1) & (TS - 1);
      const h2 = 0.8 * SIN[i2 + (TS >> 2)] - 0.6 * SIN[i2];
      // per-pleat depth; the seam sits where the slope is zero (valley)
      amp *= PLEAT[(((fl + (tt > 0.75 ? 65 : 64)) | 0) & 63)];

      // surface slope; the free leading edge curls away from the viewer
      let sx = amp * (cs + 0.38 * h2);
      let edgeAO = 1;
      if (L > 1 && d < 80) {
        sx += 1.5 * Math.exp(-d * 0.1);
        if (d < 1.6) edgeAO = 0.62 + 0.38 * (d / 1.6);
      }

      const inv = 1 / Math.sqrt(1 + sx * sx); // normal z
      const diff = -sx * inv * LX + inv * LZ;
      let wrap = (diff + 0.35) * 0.7407; // 1 / 1.35
      wrap = wrap < 0 ? 0 : wrap > 1 ? 1 : wrap;

      // valleys sit in shadow, crests catch more light
      const crest = smooth01((sn + 1) * 0.5 * 1.15);
      const ao = 0.5 + 0.5 * crest;

      let tone = (0.12 + 0.6 * wrap) * ao * light * (1.05 - 0.14 * px * invW);
      tone = tone * 1.28; // normalise towards 0..1
      tone = tone < 0 ? 0 : tone > 1 ? 1 : tone;

      // colour ramp shadow → base → light
      let r: number, g: number, b: number;
      if (tone < 0.5) {
        const k = tone * 2;
        r = shR + (bsR - shR) * k;
        g = shG + (bsG - shG) * k;
        b = shB + (bsB - shB) * k;
      } else {
        const k = (tone - 0.5) * 2;
        r = bsR + (lgR - bsR) * k;
        g = bsG + (lgG - bsG) * k;
        b = bsB + (lgB - bsB) * k;
      }

      // velvet sheen: grazing pile catches light
      const grazing = 1 - inv;
      const rim = grazing * Math.sqrt(grazing) * 2.2;
      const sheen = sheenK * rim * (0.35 + 0.65 * wrap) * (0.6 + 0.4 * ao) * light;
      r += snR * sheen;
      g += snG * sheen;
      b += snB * sheen;

      // shading from the heading, the hem and the free edge
      let f = topShade * edgeAO;
      if (dh < hemH) {
        f *= 0.9;
        if (dh < 2.5) f *= 0.72 + 0.28 * (dh / 2.5);
        const gr = Math.abs(dh - (hemH - 1.4));
        if (gr < 2.4) f *= 1 - 0.2 * (1 - gr / 2.4); // stitched hem groove
      }
      r *= f;
      g *= f;
      b *= f;

      // anti-aliased rim: composite the cloth over its own cast shadow
      const aF = aE * aH;
      if (aF < 1) {
        const under = aE < 1 ? shadowA : shadowA * 0.35;
        const oa = aF + (1 - aF) * under;
        const k = aF / oa;
        r *= k;
        g *= k;
        b *= k;
        out[o + 3] = oa * 255;
      } else {
        out[o + 3] = 255;
      }
      out[o] = r > 255 ? 255 : r;
      out[o + 1] = g > 255 ? 255 : g;
      out[o + 2] = b > 255 ? 255 : b;
    }
  }
}

function smooth01(x: number): number {
  const c = x < 0 ? 0 : x > 1 ? 1 : x;
  return c * c * (3 - 2 * c);
}