// ─────────────────────────────────────────────────────────────
// Material optimizer — 1D cutting stock (bars) + 2D nesting (plates)
// Units: millimetres. Pure functions, no React.
// ─────────────────────────────────────────────────────────────

export const STEEL_DENSITY = 7850; // kg/m³

// ── 1D: beams, angles, channels, flats ───────────────────────

export type BarPiece = { length: number; qty: number; mark: string };

export type BarInput = {
  stockLength: number; // length of one bar from the supplier
  kerf: number;        // material lost per saw cut
  trim: number;        // total end trim per stock bar (squaring both ends)
  markup: number;      // % allowance added to the final order
  minRemnant: number;  // offcuts at or above this are worth keeping
  remnants: number[];  // offcuts already in the yard, used first
  pieces: BarPiece[];
};

export type Cut = { length: number; mark: string; color: number };

export type BarPattern = {
  source: 'stock' | 'remnant';
  usable: number;
  cuts: Cut[];
  offcut: number;
  count: number;
};

export type BarResult = {
  patterns: BarPattern[];
  stockBars: number;
  optimal: boolean;    // proven minimum number of stock bars
  remnantsUsed: number[];
  toOrder: number;
  roughEstimate: number;
  lowerBound: number;
  utilisation: number;
  totalCut: number;
  pieceCount: number;
  offcuts: number[];
  reusable: number[];
  scrap: number;
};

type OpenBar = { source: 'stock' | 'remnant'; usable: number; cuts: Cut[]; free: number };

const EPS = 1e-6;
const ceilSafe = (n: number) => Math.ceil(n - EPS);

export function markColors(marks: string[]) {
  const map = new Map<string, number>();
  marks.forEach((m) => { if (!map.has(m)) map.set(m, map.size); });
  return map;
}

export function solveBars(inp: BarInput): BarResult | { error: string } {
  const usable = inp.stockLength - inp.trim;
  const kerf = Math.max(0, inp.kerf);
  const pieces = inp.pieces.filter((p) => p.length > 0 && p.qty > 0);

  if (inp.stockLength <= 0) return { error: 'Enter a stock length.' };
  if (usable <= 0) return { error: 'End trim is longer than the stock bar.' };
  if (!pieces.length) return { error: 'Add at least one cut length.' };

  const colors = markColors(pieces.map((p) => p.mark || `${p.length}`));
  const items: Cut[] = pieces
    .flatMap((p) => Array.from({ length: Math.round(p.qty) }, () => ({
      length: p.length,
      mark: p.mark || `${p.length}`,
      color: colors.get(p.mark || `${p.length}`) ?? 0,
    })))
    .sort((a, b) => b.length - a.length);

  if (items.length > 20000) return { error: 'That is over 20,000 pieces. Split the job.' };

  const maxRemnant = Math.max(0, ...inp.remnants);
  const tooLong = items.find((c) => c.length > usable && c.length > maxRemnant);
  if (tooLong) return { error: `${tooLong.length} mm is longer than the usable bar (${usable} mm).` };

  // n pieces need Σlen + kerf·(n−1) ≤ usable  ⇔  Σ(len + kerf) ≤ usable + kerf
  const capacity = (u: number) => u + kerf;
  const remnantBars = (): OpenBar[] => [...inp.remnants]
    .filter((r) => r > 0)
    .sort((a, b) => b - a)
    .map((r) => ({ source: 'remnant', usable: r, cuts: [], free: capacity(r) }));

  // Strategy A — Best Fit Decreasing
  const bestFit = (cut: Cut, pool: OpenBar[], skip?: OpenBar) => {
    let best: OpenBar | null = null;
    let bestLeft = Infinity;
    for (const b of pool) {
      if (b === skip) continue;
      const left = b.free - cut.length - kerf;
      if (left >= -EPS && left < bestLeft) { best = b; bestLeft = left; }
    }
    return best;
  };
  const bfd = () => {
    const bars = remnantBars();
    for (const cut of items) {
      let bar = bestFit(cut, bars);
      if (!bar) { bar = { source: 'stock', usable, cuts: [], free: capacity(usable) }; bars.push(bar); }
      bar.cuts.push(cut);
      bar.free -= cut.length + kerf;
    }
    return bars;
  };

  // Strategy B — Minimum Bin Slack: fill each bar with the subset that wastes least
  const mbs = () => {
    const bars = remnantBars();
    const pool = new Map<number, Cut[]>();
    items.forEach((c) => { const k = c.length; pool.set(k, [...(pool.get(k) ?? []), c]); });
    const remaining = () => [...pool.entries()].filter(([, v]) => v.length).sort((a, b) => b[0] - a[0]);
    const fill = (cap: number, mustTakeLargest: boolean) => {
      const lens = remaining();
      if (!lens.length) return [] as number[];
      const counts = lens.map(([, v]) => v.length);
      const smallest = lens[lens.length - 1][0] + kerf;
      let best: number[] = []; let bestSum = -1; let nodes = 0;
      const take: number[] = new Array(lens.length).fill(0);
      const dfs = (i: number, sum: number) => {
        if (++nodes > 40000 || cap - bestSum < smallest) return;
        if (sum > bestSum) { bestSum = sum; best = [...take]; }
        if (i >= lens.length) return;
        const step = lens[i][0] + kerf;
        const max = Math.min(counts[i], Math.floor((cap - sum + EPS) / step));
        const min = i === 0 && mustTakeLargest ? 1 : 0;
        for (let n = max; n >= min; n--) { take[i] = n; dfs(i + 1, sum + n * step); }
        take[i] = 0;
      };
      if (mustTakeLargest && lens[0][0] + kerf > cap + EPS) return [];
      dfs(0, 0);
      return best.flatMap((n, i) => Array(n).fill(lens[i][0]) as number[]);
    };
    const load = (bar: OpenBar, lengths: number[]) => {
      for (const L of lengths) {
        const cut = pool.get(L)!.pop()!;
        bar.cuts.push(cut);
        bar.free -= cut.length + kerf;
      }
    };
    for (const r of bars) load(r, fill(r.free, false));
    while (remaining().length) {
      const bar: OpenBar = { source: 'stock', usable, cuts: [], free: capacity(usable) };
      load(bar, fill(bar.free, true));
      bars.push(bar);
    }
    return bars;
  };

  // Improvement pass: try to empty the emptiest stock bar into the others
  const improve = (bars: OpenBar[]) => {
    let improved = true;
    while (improved) {
      improved = false;
      const stock = bars.filter((b) => b.source === 'stock' && b.cuts.length).sort((a, b) => b.free - a.free);
      for (const victim of stock) {
        const snapshot = bars.map((b) => ({ b, free: b.free, cuts: [...b.cuts] }));
        let ok = true;
        for (const cut of [...victim.cuts].sort((a, b) => b.length - a.length)) {
          const target = bestFit(cut, bars, victim);
          if (!target) { ok = false; break; }
          target.cuts.push(cut);
          target.free -= cut.length + kerf;
        }
        if (ok) { bars.splice(bars.indexOf(victim), 1); improved = true; break; }
        snapshot.forEach((s) => { s.b.free = s.free; s.b.cuts = s.cuts; });
      }
    }
    return bars;
  };

  // Strategy C — exact search (memoised, maximal patterns). Proves the optimum on
  // typical job sizes; gives up after a fixed budget and keeps the heuristics.
  const exact = (): OpenBar[] | null => {
    if (inp.remnants.some((r) => r > 0)) return null;
    const types = [...new Set(items.map((c) => c.length))].sort((a, b) => b - a);
    const w = types.map((l) => l + kerf);
    const demand = types.map((l) => items.filter((c) => c.length === l).length);
    const radix = demand.map((d) => d + 1);
    if (radix.reduce((p, r) => p * r, 1) > 1e15) return null;
    const cap = capacity(usable);
    const enc = (st: number[]) => st.reduce((acc, v, i) => acc * radix[i] + v, 0);
    const memo = new Map<number, { n: number; pat: number[] | null }>();
    let budget = 250000;
    const deadline = Date.now() + 250; // ms — never freeze the UI
    const f = (st: number[]): number => {
      const key = enc(st);
      const hit = memo.get(key);
      if (hit) return hit.n;
      if (--budget < 0 || (budget % 512 === 0 && Date.now() > deadline)) throw new Error('budget');
      const i = st.findIndex((v) => v > 0);
      if (i < 0) { memo.set(key, { n: 0, pat: null }); return 0; }
      const lb = Math.ceil(st.reduce((s, v, j) => s + v * w[j], 0) / cap - EPS);
      let best = Infinity; let bestPat: number[] | null = null;
      const pat = new Array(types.length).fill(0);
      const walk = (j: number, room: number): boolean => {
        if (j === types.length) {
          if (pat[i] < 1) return false;
          // only maximal patterns: nothing else from the remaining demand still fits
          for (let k = i; k < types.length; k++) if (pat[k] < st[k] && w[k] <= room + EPS) return false;
          const next = st.map((v, k) => v - pat[k]);
          const n = 1 + f(next);
          if (n < best) { best = n; bestPat = [...pat]; }
          return best <= lb;
        }
        if (j < i) return walk(j + 1, room);
        const max = Math.min(st[j], Math.floor((room + EPS) / w[j]));
        for (let c = max; c >= (j === i ? 1 : 0); c--) {
          pat[j] = c;
          if (walk(j + 1, room - c * w[j])) { pat[j] = 0; return true; }
        }
        pat[j] = 0;
        return false;
      };
      walk(i, cap);
      memo.set(key, { n: best, pat: bestPat });
      return best;
    };
    try { f(demand); } catch { return null; }
    const queues = new Map<number, Cut[]>();
    items.forEach((c) => queues.set(c.length, [...(queues.get(c.length) ?? []), c]));
    const out: OpenBar[] = [];
    let st = [...demand];
    while (st.some((v) => v > 0)) {
      const node = memo.get(enc(st));
      if (!node?.pat) return null;
      const bar: OpenBar = { source: 'stock', usable, cuts: [], free: cap };
      node.pat.forEach((c, j) => {
        for (let k = 0; k < c; k++) { const cut = queues.get(types[j])!.pop()!; bar.cuts.push(cut); bar.free -= w[j]; }
      });
      out.push(bar);
      st = st.map((v, j) => v - node.pat![j]);
    }
    return out;
  };

  const score = (bars: OpenBar[]) => {
    const stock = bars.filter((b) => b.source === 'stock' && b.cuts.length).length;
    // tie-break: prefer one big reusable offcut over many small ones
    const maxFree = Math.max(0, ...bars.filter((b) => b.cuts.length).map((b) => b.free));
    return stock * 1e9 - maxFree;
  };
  const exactBars = exact();
  const candidates = [improve(bfd()), improve(mbs()), ...(exactBars ? [exactBars] : [])];
  const bars = candidates.sort((a, b) => score(a) - score(b))[0];

  const used = bars.filter((b) => b.cuts.length);
  const offcutOf = (b: OpenBar) =>
    Math.max(0, b.usable - b.cuts.reduce((s, c) => s + c.length, 0) - kerf * b.cuts.length);

  // Group identical bars into patterns — how a real cut list reads
  const groups = new Map<string, BarPattern>();
  for (const b of used) {
    const cuts = [...b.cuts].sort((x, y) => y.length - x.length);
    const key = `${b.source}|${b.usable}|${cuts.map((c) => `${c.mark}:${c.length}`).join(',')}`;
    const g = groups.get(key);
    if (g) g.count++;
    else groups.set(key, { source: b.source, usable: b.usable, cuts, offcut: offcutOf(b), count: 1 });
  }
  const patterns = [...groups.values()].sort((a, b) => b.count - a.count || a.offcut - b.offcut);

  const stockBars = used.filter((b) => b.source === 'stock').length;
  const totalCut = items.reduce((s, c) => s + c.length, 0);
  const totalUsable = used.reduce((s, b) => s + b.usable, 0);
  const offcuts = used.map(offcutOf);
  const reusable = offcuts.filter((o) => o >= inp.minRemnant && o > 0).sort((a, b) => b - a);

  // How most people estimate by hand: one length at a time
  const byLength = new Map<number, number>();
  items.forEach((c) => byLength.set(c.length, (byLength.get(c.length) ?? 0) + 1));
  let roughEstimate = 0;
  byLength.forEach((qty, len) => {
    const perBar = Math.floor((usable + kerf) / (len + kerf));
    roughEstimate += perBar > 0 ? Math.ceil(qty / perBar) : qty;
  });

  const remnantCap = used.filter((b) => b.source === 'remnant').reduce((s, b) => s + b.usable, 0);

  const lowerBound = Math.max(0, ceilSafe((totalCut - remnantCap) / usable));
  return {
    patterns,
    stockBars,
    optimal: !!exactBars || stockBars <= lowerBound,
    remnantsUsed: used.filter((b) => b.source === 'remnant').map((b) => b.usable),
    toOrder: ceilSafe(stockBars * (1 + inp.markup / 100)),
    roughEstimate,
    lowerBound,
    utilisation: totalUsable ? totalCut / totalUsable : 0,
    totalCut,
    pieceCount: items.length,
    offcuts,
    reusable,
    scrap: offcuts.filter((o) => o < inp.minRemnant).reduce((s, o) => s + o, 0),
  };
}

// ── 2D: plates & sheets (MaxRects, best short side fit) ──────

export type PlatePart = { w: number; h: number; qty: number; mark: string };

export type PlateInput = {
  sheetW: number;
  sheetH: number;
  thickness: number;
  margin: number;  // clear edge around the sheet
  gap: number;     // spacing between parts (kerf + clearance)
  rotate: boolean;
  markup: number;
  parts: PlatePart[];
};

export type Placed = { x: number; y: number; w: number; h: number; mark: string; color: number; rotated: boolean };
export type Sheet = { parts: Placed[] };

export type PlateResult = {
  sheets: Sheet[];
  toOrder: number;
  roughEstimate: number;
  lowerBound: number;
  efficiency: number;
  partArea: number;
  partWeight: number;
  sheetWeight: number;
  pieceCount: number;
};

type Rect = { x: number; y: number; w: number; h: number };
type Rule = 'bssf' | 'blsf' | 'baf' | 'bl';

class MaxRectsBin {
  free: Rect[];
  placed: Placed[] = [];
  constructor(w: number, h: number) { this.free = [{ x: 0, y: 0, w, h }]; }

  find(w: number, h: number, rotate: boolean, rule: Rule = 'bssf') {
    let best: (Rect & { rotated: boolean; s1: number; s2: number }) | null = null;
    const tryFit = (fw: number, fh: number, rotated: boolean) => {
      for (const r of this.free) {
        if (fw <= r.w + EPS && fh <= r.h + EPS) {
          const dx = r.w - fw, dy = r.h - fh;
          let s1 = Math.min(dx, dy), s2 = Math.max(dx, dy);
          if (rule === 'blsf') { s1 = Math.max(dx, dy); s2 = Math.min(dx, dy); }
          if (rule === 'baf') { s1 = r.w * r.h - fw * fh; s2 = Math.min(dx, dy); }
          if (rule === 'bl') { s1 = r.y + fh; s2 = r.x; }
          if (!best || s1 < best.s1 || (s1 === best.s1 && s2 < best.s2)) {
            best = { x: r.x, y: r.y, w: fw, h: fh, rotated, s1, s2 };
          }
        }
      }
    };
    tryFit(w, h, false);
    if (rotate && w !== h) tryFit(h, w, true);
    return best as (Rect & { rotated: boolean; s1: number; s2: number }) | null;
  }

  commit(u: Rect) {
    const next: Rect[] = [];
    for (const f of this.free) {
      const hit = u.x < f.x + f.w && u.x + u.w > f.x && u.y < f.y + f.h && u.y + u.h > f.y;
      if (!hit) { next.push(f); continue; }
      if (u.x > f.x) next.push({ x: f.x, y: f.y, w: u.x - f.x, h: f.h });
      if (u.x + u.w < f.x + f.w) next.push({ x: u.x + u.w, y: f.y, w: f.x + f.w - u.x - u.w, h: f.h });
      if (u.y > f.y) next.push({ x: f.x, y: f.y, w: f.w, h: u.y - f.y });
      if (u.y + u.h < f.y + f.h) next.push({ x: f.x, y: u.y + u.h, w: f.w, h: f.y + f.h - u.y - u.h });
    }
    const inside = (a: Rect, b: Rect) =>
      a.x >= b.x - EPS && a.y >= b.y - EPS && a.x + a.w <= b.x + b.w + EPS && a.y + a.h <= b.y + b.h + EPS;
    this.free = next.filter((r, i) =>
      r.w > EPS && r.h > EPS && !next.some((o, j) => j !== i && inside(r, o) && (!inside(o, r) || j < i)));
  }
}

const usedArea = (b: MaxRectsBin) => b.placed.reduce((s, p) => s + p.w * p.h, 0);

export function solvePlates(inp: PlateInput): PlateResult | { error: string } {
  const { sheetW, sheetH, margin, gap, rotate } = inp;
  const parts = inp.parts.filter((p) => p.w > 0 && p.h > 0 && p.qty > 0);
  if (sheetW <= 0 || sheetH <= 0) return { error: 'Enter the sheet size.' };
  if (!parts.length) return { error: 'Add at least one part.' };

  const binW = sheetW - 2 * margin + gap;
  const binH = sheetH - 2 * margin + gap;
  if (binW <= gap || binH <= gap) return { error: 'Edge margin leaves no usable area.' };

  const colors = markColors(parts.map((p) => p.mark || `${p.w}×${p.h}`));
  const items = parts
    .flatMap((p) => Array.from({ length: Math.round(p.qty) }, () => ({
      w: p.w, h: p.h, mark: p.mark || `${p.w}×${p.h}`,
      color: colors.get(p.mark || `${p.w}×${p.h}`) ?? 0,
    })));

  if (items.length > 3000) return { error: 'That is over 3,000 parts. Split the job.' };

  const fits = (w: number, h: number) =>
    (w + gap <= binW + EPS && h + gap <= binH + EPS) ||
    (rotate && h + gap <= binW + EPS && w + gap <= binH + EPS);
  const bad = items.find((i) => !fits(i.w, i.h));
  if (bad) return { error: `Part ${bad.w}×${bad.h} does not fit on the sheet.` };

  // Multi-start: several part orderings × placement rules; keep the best nest.
  type Item = (typeof items)[number];
  const orders: ((a: Item, b: Item) => number)[] = [
    (a, b) => b.w * b.h - a.w * a.h,
    (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h,
    (a, b) => b.w + b.h - (a.w + a.h),
    (a, b) => b.w - a.w || b.h - a.h,
    (a, b) => b.h - a.h || b.w - a.w,
    (a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h) || b.w * b.h - a.w * a.h,
  ];
  const rules: Rule[] = ['bssf', 'blsf', 'baf', 'bl'];

  const run = (order: (a: Item, b: Item) => number, rule: Rule) => {
    const bins: MaxRectsBin[] = [];
    for (const it of [...items].sort(order)) {
      let target: MaxRectsBin | null = null;
      let spot: ReturnType<MaxRectsBin['find']> = null;
      for (const b of bins) {
        const s = b.find(it.w + gap, it.h + gap, rotate, rule);
        if (s && (!spot || s.s1 < spot.s1 || (s.s1 === spot.s1 && s.s2 < spot.s2))) { spot = s; target = b; }
      }
      if (!target || !spot) {
        target = new MaxRectsBin(binW, binH);
        bins.push(target);
        spot = target.find(it.w + gap, it.h + gap, rotate, rule)!;
      }
      target.commit(spot);
      target.placed.push({
        x: margin + spot.x, y: margin + spot.y,
        w: spot.rotated ? it.h : it.w, h: spot.rotated ? it.w : it.h,
        mark: it.mark, color: it.color, rotated: spot.rotated,
      });
    }
    // fewest sheets first; then the emptiest last sheet (biggest usable offcut)
    const last = bins[bins.length - 1]?.placed.reduce((s, p) => s + p.w * p.h, 0) ?? 0;
    return { bins, score: bins.length * 1e15 + last };
  };

  let bestRun: ReturnType<typeof run> | null = null;
  const deadline = Date.now() + 300;
  outer: for (const o of orders) {
    for (const r of rules) {
      const res = run(o, r);
      if (!bestRun || res.score < bestRun.score) bestRun = res;
      if (Date.now() > deadline) break outer;
    }
  }
  const bins = bestRun!.bins;
  // big parts first on the earliest sheets reads better on screen
  bins.sort((a, b) => usedArea(b) - usedArea(a));

  const partArea = items.reduce((s, i) => s + i.w * i.h, 0);
  const sheetArea = sheetW * sheetH;
  const kgPerMm2 = (inp.thickness / 1000) * STEEL_DENSITY / 1e6;

  // Hand estimate: one part type per sheet, simple grid
  let roughEstimate = 0;
  for (const p of parts) {
    const grid = (w: number, h: number) => Math.floor(binW / (w + gap)) * Math.floor(binH / (h + gap));
    const per = Math.max(grid(p.w, p.h), rotate ? grid(p.h, p.w) : 0);
    roughEstimate += per > 0 ? Math.ceil(p.qty / per) : p.qty;
  }

  return {
    sheets: bins.map((b) => ({ parts: b.placed })),
    toOrder: ceilSafe(bins.length * (1 + inp.markup / 100)),
    roughEstimate,
    lowerBound: ceilSafe(partArea / ((sheetW - 2 * margin) * (sheetH - 2 * margin))),
    efficiency: partArea / (bins.length * sheetArea),
    partArea,
    partWeight: partArea * kgPerMm2,
    sheetWeight: bins.length * sheetArea * kgPerMm2,
    pieceCount: items.length,
  };
}