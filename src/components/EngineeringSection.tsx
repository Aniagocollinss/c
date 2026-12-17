// src/components/EngineeringSection.tsx
import React, { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { CuboidCollider, Physics, RigidBody } from '@react-three/rapier';
import type { CollisionEnterPayload, RapierRigidBody } from '@react-three/rapier';
import { Environment, Html, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { createPortal } from 'react-dom';
import CV from './CV.pdf';
import type { ErrorInfo, ReactNode } from 'react';
import {
  ArrowRight, ArrowUp, ChevronDown, ChevronUp, Download,
  Gauge, Layers, LayoutGrid, Percent, Plus, RefreshCw, RotateCcw,
  Ruler, ShieldCheck, Trash2, Volume2, VolumeX, X,
} from 'lucide-react';
import cvFile from './CV.pdf';
// ═════════════════════════════════════════════════════════════
// 01 / Engineering — "C.C.ANIAGO.dwg"
// One file: a CAD-style drawing office with
//   • CAREER  — what I do now, typed over a 3D steel yard (real physics + sound)
//   • LENGTHS — bar cutting optimizer (beams, angles, channels, pipes)
//   • SHEETS  — plate nesting (rectangles and circles on sheets)
// The 3D yard is the whole section. A tape measure (bottom-left) pulls out and opens
// the calculator as an overlay, with a Lengths | Sheets toggle.
// Sections below: hooks · optimizer engine · error boundary ·
// material optimizer · career yard (3D) · section
// ═════════════════════════════════════════════════════════════

const QUERY = '(prefers-reduced-motion: reduce)';

function useReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const update = () => setReduced(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return reduced;
}

/** True while the element is on screen (pauses animation loops off-screen). */
function useInView<T extends Element>(rootMargin = '0px') {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { rootMargin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [rootMargin]);
  return [ref, inView] as const;
}

function useDebounced<T>(value: T, ms = 220) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

// ─────────────────────────────────────────────────────────────
// Material optimizer — 1D cutting stock (bars) + 2D nesting (plates)
// Units: millimetres. Pure functions, no React.
// ─────────────────────────────────────────────────────────────
const STEEL_DENSITY = 7850; // kg/m³

// ── 1D: beams, angles, channels, flats ───────────────────────
type BarPiece = { length: number; qty: number; mark: string };
type BarInput = {
  stockLength: number; // length of one bar from the supplier
  kerf: number;        // material lost per saw cut
  trim: number;        // total end trim per stock bar (squaring both ends)
  markup: number;      // % of the total cut length added on top as allowance
  minRemnant: number;  // offcuts at or above this are worth keeping
  remnants: number[];  // offcuts already in the yard, used first
  pieces: BarPiece[];
};
type Cut = { length: number; mark: string; color: number };
type BarPattern = {
  source: 'stock' | 'remnant';
  usable: number;
  cuts: Cut[];
  offcut: number;
  count: number;
};
type BarResult = {
  patterns: BarPattern[];
  stockBars: number;
  optimal: boolean;    // proven minimum number of stock bars
  remnantsUsed: number[];
  markupLength: number;   // mm of extra steel: totalCut × markup%
  requiredLength: number; // totalCut + markupLength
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

function markColors(marks: string[]) {
  const map = new Map<string, number>();
  marks.forEach((m) => { if (!map.has(m)) map.set(m, map.size); });
  return map;
}

function solveBars(inp: BarInput): BarResult | { error: string } {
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
        for (let k = 0; k < c; k++) {
          const cut = queues.get(types[j])!.pop()!;
          bar.cuts.push(cut);
          bar.free -= w[j];
        }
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

  // Markup is a share of the steel actually cut, not a share of the bar count.
  // 2 m cut at 10% → 2.2 m of steel needed. Bars are whole, so round up on length.
  const markupLength = totalCut * (Math.max(0, inp.markup) / 100);
  const requiredLength = totalCut + markupLength;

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
    markupLength,
    requiredLength,
    toOrder: Math.max(stockBars, ceilSafe((requiredLength + kerf * items.length) / usable)), // cuts burn steel too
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
// Circles nest as a Ø × Ø square (how a flame-cut blank is usually laid out);
// the corners stay on the sheet as offcut. Area, weight and markup use the true circle.
type Shape = 'rect' | 'circle';
type PlatePart = { w: number; h: number; qty: number; mark: string; shape?: Shape };
const trueArea = (p: { w: number; h: number; shape?: Shape }) =>
  p.shape === 'circle' ? (Math.PI / 4) * p.w * p.w : p.w * p.h;
type PlateInput = {
  sheetW: number;
  sheetH: number;
  thickness: number;
  margin: number;  // clear edge around the sheet
  gap: number;     // spacing between parts (kerf + clearance)
  rotate: boolean;
  markup: number;
  parts: PlatePart[];
};
type Placed = { x: number; y: number; w: number; h: number; mark: string; color: number; rotated: boolean; shape: Shape };
type Sheet = { parts: Placed[] };
type PlateResult = {
  sheets: Sheet[];
  toOrder: number;
  roughEstimate: number;
  lowerBound: number;
  efficiency: number;
  partArea: number;
  partWeight: number;
  sheetWeight: number;
  pieceCount: number;
  markupArea: number;   // mm² of extra plate: part area × markup%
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

function solvePlates(inp: PlateInput): PlateResult | { error: string } {
  const { sheetW, sheetH, margin, gap, rotate } = inp;
  const parts = inp.parts.filter((p) => p.w > 0 && p.h > 0 && p.qty > 0);
  if (sheetW <= 0 || sheetH <= 0) return { error: 'Enter the sheet size.' };
  if (!parts.length) return { error: 'Add at least one part.' };
  const binW = sheetW - 2 * margin + gap;
  const binH = sheetH - 2 * margin + gap;
  if (binW <= gap || binH <= gap) return { error: 'Edge margin leaves no usable area.' };

  const colors = markColors(parts.map((p) => p.mark || `${p.w}×${p.h}`));
  const items = parts
    .flatMap((p) => {
      const shape: Shape = p.shape ?? 'rect';
      const h = shape === 'circle' ? p.w : p.h;
      return Array.from({ length: Math.round(p.qty) }, () => ({
        w: p.w, h, shape, area: trueArea({ w: p.w, h, shape }),
        mark: p.mark || `${p.w}×${p.h}`,
        color: colors.get(p.mark || `${p.w}×${p.h}`) ?? 0,
      }));
    });
  if (items.length > 3000) return { error: 'That is over 3,000 parts. Split the job.' };

  const fits = (w: number, h: number) =>
    (w + gap <= binW + EPS && h + gap <= binH + EPS) ||
    (rotate && h + gap <= binW + EPS && w + gap <= binH + EPS);
  const bad = items.find((i) => !fits(i.w, i.h));
  if (bad) return { error: bad.shape === 'circle' ? `A Ø${bad.w} circle does not fit on the sheet.` : `Part ${bad.w}×${bad.h} does not fit on the sheet.` };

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
        mark: it.mark, color: it.color, rotated: spot.rotated, shape: it.shape,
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

  const partArea = items.reduce((s, i) => s + i.area, 0);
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
    toOrder: Math.max(bins.length, ceilSafe((partArea * (1 + Math.max(0, inp.markup) / 100)) / sheetArea)),
    roughEstimate,
    lowerBound: ceilSafe(partArea / ((sheetW - 2 * margin) * (sheetH - 2 * margin))),
    efficiency: partArea / (bins.length * sheetArea),
    partArea,
    partWeight: partArea * kgPerMm2,
    sheetWeight: bins.length * sheetArea * kgPerMm2,
    pieceCount: items.length,
    markupArea: partArea * (Math.max(0, inp.markup) / 100),
  };
}

// If anything inside the drawing office crashes (or WebGL is missing), show a
// small message instead of taking the whole portfolio down to a blank page.
type BoundaryProps = { children: ReactNode };
type State = { error: Error | null };

class EngineeringErrorBoundary extends Component<BoundaryProps, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Engineering section]', error, info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="col-span-full p-6 font-mono text-xs text-red-600 dark:text-red-400">
        <p>⚠ This tool hit an error: {this.state.error.message}</p>
        <button
          type="button"
          onClick={() => this.setState({ error: null })}
          className="mt-3 rounded-full border border-border px-3 py-1.5 text-neutral-900 dark:text-white"
        >
          Try again
        </button>
      </div>
    );
  }
}

const ToolBtn: React.FC<{ onClick: () => void; label: string; active?: boolean; children: React.ReactNode }> = ({ onClick, label, active, children }) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    aria-label={label}
    className={`grid h-8 w-8 place-items-center rounded-md border transition-colors ${
      active ? 'border-accent bg-accent text-white' : 'border-border bg-white/70 text-neutral-800 hover:border-accent hover:text-accent dark:bg-neutral-950/60 dark:text-neutral-200'
    }`}
  >
    {children}
  </button>
);

// ─────────────────────────────────────────────────────────────
// CUT (bars) and NEST (plates) — the material optimizer UI
// ─────────────────────────────────────────────────────────────
const INPUT = 'w-full rounded-md border border-border bg-transparent px-2 py-2 font-mono text-xs text-neutral-900 outline-none transition-colors focus:border-accent dark:bg-transparent dark:text-white [&>optgroup]:bg-white [&>option]:bg-white dark:[&>optgroup]:bg-neutral-900 dark:[&>option]:bg-neutral-900';
const LABEL = 'mb-1 block text-[10px] uppercase tracking-wider text-muted-light dark:text-muted';
const LINK = 'inline-flex items-center gap-1 text-[11px] text-accent hover:underline';
const fmt = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
/** metres, no trailing zeros: 2.2 m, 11.1 m, 1.11 m */
const mlen = (mm: number) => (mm / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 });

// ═════════════════════════ CUT — bars ═══════════════════════
// Pick a section, type its size, add the lengths you need. Every stock bar is
// drawn to scale: blue is steel you cut, amber is the markup allowance, red is
// what is left over. The ticket and the plan stay beside the inputs.
type ProfileKind = 'beam' | 'channel' | 'angle' | 'shs' | 'rod' | 'pipe';
type Dims = { h: number; b: number; t: number };

// ── Pipe schedules: ASME B36.10M outside diameters + wall thickness (mm) ──
type PipeSpec = { nps: string; dn: number; od: number; walls: Record<string, number> };
const PIPE_TABLE: PipeSpec[] = [
  { nps: '½',  dn: 15,  od: 21.3,  walls: { '10': 1.65, '40': 2.77, '80': 3.91, '160': 4.78, STD: 2.77, XS: 3.91, XXS: 7.47 } },
  { nps: '¾',  dn: 20,  od: 26.7,  walls: { '10': 1.65, '40': 2.87, '80': 3.91, '160': 5.56, STD: 2.87, XS: 3.91, XXS: 7.82 } },
  { nps: '1',  dn: 25,  od: 33.4,  walls: { '10': 1.65, '40': 3.38, '80': 4.55, '160': 6.35, STD: 3.38, XS: 4.55, XXS: 9.09 } },
  { nps: '1¼', dn: 32,  od: 42.2,  walls: { '10': 1.65, '40': 3.56, '80': 4.85, '160': 6.35, STD: 3.56, XS: 4.85, XXS: 9.70 } },
  { nps: '1½', dn: 40,  od: 48.3,  walls: { '10': 1.65, '40': 3.68, '80': 5.08, '160': 7.14, STD: 3.68, XS: 5.08, XXS: 10.15 } },
  { nps: '2',  dn: 50,  od: 60.3,  walls: { '10': 1.65, '40': 3.91, '80': 5.54, '160': 8.74, STD: 3.91, XS: 5.54, XXS: 11.07 } },
  { nps: '2½', dn: 65,  od: 73.0,  walls: { '10': 2.11, '40': 5.16, '80': 7.01, '160': 9.53, STD: 5.16, XS: 7.01, XXS: 14.02 } },
  { nps: '3',  dn: 80,  od: 88.9,  walls: { '10': 2.11, '40': 5.49, '80': 7.62, '160': 11.13, STD: 5.49, XS: 7.62, XXS: 15.24 } },
  { nps: '3½', dn: 90,  od: 101.6, walls: { '10': 2.11, '40': 5.74, '80': 8.08, STD: 5.74, XS: 8.08 } },
  { nps: '4',  dn: 100, od: 114.3, walls: { '10': 2.11, '40': 6.02, '80': 8.56, '120': 11.13, '160': 13.49, STD: 6.02, XS: 8.56, XXS: 17.12 } },
  { nps: '5',  dn: 125, od: 141.3, walls: { '10': 2.77, '40': 6.55, '80': 9.53, '120': 12.70, '160': 15.88, STD: 6.55, XS: 9.53, XXS: 19.05 } },
  { nps: '6',  dn: 150, od: 168.3, walls: { '10': 2.77, '40': 7.11, '80': 10.97, '120': 14.27, '160': 18.26, STD: 7.11, XS: 10.97, XXS: 21.95 } },
  { nps: '8',  dn: 200, od: 219.1, walls: { '10': 2.77, '20': 6.35, '30': 7.04, '40': 8.18, '60': 10.31, '80': 12.70, '100': 15.09, '120': 18.26, '140': 20.62, '160': 23.01, STD: 8.18, XS: 12.70, XXS: 22.23 } },
  { nps: '10', dn: 250, od: 273.1, walls: { '10': 3.40, '20': 6.35, '30': 7.80, '40': 9.27, '60': 12.70, '80': 15.09, '100': 18.26, '120': 21.44, '140': 25.40, '160': 28.58, STD: 9.27, XS: 12.70, XXS: 25.40 } },
  { nps: '12', dn: 300, od: 323.9, walls: { '10': 3.96, '20': 6.35, '30': 8.38, '40': 10.31, '60': 14.27, '80': 17.48, '100': 21.44, '120': 25.40, '140': 28.58, '160': 33.32, STD: 9.53, XS: 12.70, XXS: 25.40 } },
  { nps: '14', dn: 350, od: 355.6, walls: { '10': 3.96, '20': 7.92, '30': 9.53, '40': 11.13, '60': 15.09, '80': 19.05, '100': 23.83, '120': 27.79, '140': 31.75, '160': 35.71, STD: 9.53, XS: 12.70 } },
  { nps: '16', dn: 400, od: 406.4, walls: { '10': 4.19, '20': 7.92, '30': 9.53, '40': 12.70, '60': 16.66, '80': 21.44, '100': 26.19, '120': 30.96, '140': 36.53, '160': 40.49, STD: 9.53, XS: 12.70 } },
  { nps: '18', dn: 450, od: 457.2, walls: { '10': 4.19, '20': 7.92, '30': 11.13, '40': 14.27, '60': 19.05, '80': 23.83, '100': 29.36, '120': 34.93, '140': 39.67, '160': 45.24, STD: 9.53, XS: 12.70 } },
  { nps: '20', dn: 500, od: 508.0, walls: { '10': 4.78, '20': 9.53, '30': 12.70, '40': 15.09, '60': 20.62, '80': 26.19, '100': 32.54, '120': 38.10, '140': 44.45, '160': 50.01, STD: 9.53, XS: 12.70 } },
  { nps: '24', dn: 600, od: 609.6, walls: { '10': 5.54, '20': 9.53, '30': 14.27, '40': 17.48, '60': 24.61, '80': 30.96, '100': 38.89, '120': 46.02, '140': 52.37, '160': 59.54, STD: 9.53, XS: 12.70 } },
];
const SCH_ORDER = ['10', '20', '30', '40', 'STD', '60', '80', 'XS', '100', '120', '140', '160', 'XXS'];
const pipeByNps = (nps: string) => PIPE_TABLE.find((p) => p.nps === nps) ?? PIPE_TABLE[5];
const schedulesFor = (p: PipeSpec) => SCH_ORDER.filter((k) => p.walls[k] !== undefined);
const schLabel = (k: string) => (k === 'STD' || k === 'XS' || k === 'XXS' ? k : `SCH ${k}`);

// Indicative standard sizes (mm). h = depth, b = width, t = thickness (flange / wall).
// Rods: h = b = diameter. Pipes come from the schedule table above.
const PROFILES: Record<ProfileKind, { name: string; short: string; sizes: { label: string; dims: Dims }[] }> = {
  beam: {
    name: 'Beam', short: 'I-beam',
    sizes: [
      { label: 'IPE 200', dims: { h: 200, b: 100, t: 8.5 } },
      { label: 'IPE 300', dims: { h: 300, b: 150, t: 10.7 } },
      { label: 'UB 203×133×25', dims: { h: 203, b: 133, t: 7.8 } },
      { label: 'UB 254×146×31', dims: { h: 251, b: 146, t: 8.6 } },
      { label: 'UC 152×152×23', dims: { h: 152, b: 152, t: 6.8 } },
    ],
  },
  channel: {
    name: 'C-channel', short: 'Channel',
    sizes: [
      { label: 'UPN 100', dims: { h: 100, b: 50, t: 8.5 } },
      { label: 'UPN 160', dims: { h: 160, b: 65, t: 10.5 } },
      { label: 'PFC 150×75', dims: { h: 150, b: 75, t: 10 } },
      { label: 'UPN 200', dims: { h: 200, b: 75, t: 11.5 } },
    ],
  },
  angle: {
    name: 'Angle iron', short: 'Angle',
    sizes: [
      { label: 'L 50×50×5', dims: { h: 50, b: 50, t: 5 } },
      { label: 'L 65×65×6', dims: { h: 65, b: 65, t: 6 } },
      { label: 'L 75×75×8', dims: { h: 75, b: 75, t: 8 } },
      { label: 'L 100×100×10', dims: { h: 100, b: 100, t: 10 } },
    ],
  },
  rod: {
    name: 'Rod', short: 'Rod',
    sizes: [
      { label: 'Ø10 rod', dims: { h: 10, b: 10, t: 0 } },
      { label: 'Ø12 rod', dims: { h: 12, b: 12, t: 0 } },
      { label: 'Ø16 rod', dims: { h: 16, b: 16, t: 0 } },
      { label: 'Ø20 rod', dims: { h: 20, b: 20, t: 0 } },
      { label: 'Ø25 rod', dims: { h: 25, b: 25, t: 0 } },
      { label: 'Ø32 rod', dims: { h: 32, b: 32, t: 0 } },
    ],
  },
  pipe: {
    name: 'Pipe', short: 'Pipe',
    sizes: PIPE_TABLE.map((p) => ({
      label: `${p.nps}" SCH 40 (Ø${p.od} × ${p.walls['40']})`,
      dims: { h: p.od, b: p.od, t: p.walls['40'] },
    })),
  },
  shs: {
    name: 'Square hollow', short: 'SHS',
    sizes: [
      { label: 'SHS 50×50×3', dims: { h: 50, b: 50, t: 3 } },
      { label: 'SHS 75×75×4', dims: { h: 75, b: 75, t: 4 } },
      { label: 'SHS 100×100×5', dims: { h: 100, b: 100, t: 5 } },
      { label: 'SHS 150×150×6', dims: { h: 150, b: 150, t: 6 } },
    ],
  },
};

const STOCK_LENGTHS = [5800, 6000, 9000, 12000];
const ALLOWANCES = [0, 5, 10, 15, 20];
const KERF = 5;   // oxy-acetylene cutting torch: steel burnt away by every cut (mm)
const TORCH = KERF; // same torch on the plates
const MAX_BARS_SHOWN = 60;

type CutRow = { id: string; length: number; qty: number };
type CutState = { kind: ProfileKind; dims: Dims; nps: string; sch: string; stock: number; allowance: number; rows: CutRow[] };
/** One physical bar in the plan: cuts + the markup reserved on it + what is left. */
type PlanBar = { cuts: Cut[]; allow: number; left: number };

const CUT_DEFAULT: CutState = {
  kind: 'pipe', nps: '2', sch: '40', dims: { h: 60.3, b: 60.3, t: 3.91 },
  stock: 5800, allowance: 10,
  rows: [{ id: 'r1', length: 1200, qty: 1 }],
};

// Which size boxes each section needs
const DIM_FIELDS: Record<ProfileKind, { key: keyof Dims; label: string }[]> = {
  beam: [{ key: 'h', label: 'Depth (h)' }, { key: 'b', label: 'Width (b)' }, { key: 't', label: 'Thickness (t)' }],
  channel: [{ key: 'h', label: 'Depth (h)' }, { key: 'b', label: 'Width (b)' }, { key: 't', label: 'Thickness (t)' }],
  angle: [{ key: 'h', label: 'Leg (h)' }, { key: 'b', label: 'Leg (b)' }, { key: 't', label: 'Thickness (t)' }],
  shs: [{ key: 'h', label: 'Height (h)' }, { key: 'b', label: 'Width (b)' }, { key: 't', label: 'Wall (t)' }],
  rod: [{ key: 'h', label: 'Diameter (Ø)' }],
  pipe: [{ key: 'h', label: 'Outside dia. (OD)' }, { key: 't', label: 'Wall (t)' }],
};

const isRound = (k: ProfileKind) => k === 'rod' || k === 'pipe';
const fd = (n: number) => fmt(n, Number.isInteger(n) ? 0 : 2); // 300 not 300.00; 3.91 stays 3.91

let rowSeq = 100;
const newRowId = () => `r${++rowSeq}`;

const sizeLabel = (kind: ProfileKind, d: Dims, sch?: string) => {
  if (kind === 'pipe') {
    const p = PIPE_TABLE.find((x) => Math.abs(x.od - d.h) < 0.05);
    if (p && sch && sch !== 'custom' && Math.abs((p.walls[sch] ?? -99) - d.t) < 0.005) {
      return `${p.nps}" ${schLabel(sch)}`;
    }
    return `Pipe Ø${fd(d.h)} × ${fd(d.t)}`;
  }
  const preset = PROFILES[kind].sizes.find((s) => s.dims.h === d.h && s.dims.b === d.b && s.dims.t === d.t);
  if (preset) return preset.label;
  if (kind === 'rod') return `Ø${fd(d.h)} rod`;
  return `${PROFILES[kind].short} ${fd(d.h)}×${fd(d.b)}×${fd(d.t)}`;
};

const metres = (mm: number) => `${fmt(mm / 1000, mm % 1000 ? 1 : 0)} m`;

// Nominal cross-section area (mm²) — same idealised geometry as the drawing.
function sectionArea(kind: ProfileKind, d: Dims) {
  const h = Math.max(0, d.h), b = Math.max(0, d.b), t = Math.max(0, d.t);
  const tw = Math.max(t * 0.65, 0.4); // web, drawn at 0.65 × flange
  switch (kind) {
    case 'beam': return Math.max(0, 2 * b * t + Math.max(0, h - 2 * t) * tw);
    case 'channel': return Math.max(0, b * h - Math.max(0, b - tw) * Math.max(0, h - 2 * t));
    case 'angle': return Math.max(0, t * (h + b - t));
    case 'shs': return Math.max(0, b * h - Math.max(0, b - 2 * t) * Math.max(0, h - 2 * t));
    case 'rod': return (Math.PI / 4) * h * h;
    case 'pipe': return (Math.PI / 4) * Math.max(0, h * h - Math.max(0, h - 2 * t) ** 2);
    default: return 0;
  }
}
const kgPerM = (kind: ProfileKind, d: Dims) => sectionArea(kind, d) * STEEL_DENSITY / 1e6;

const CutTool: React.FC<{ onLog?: (l: string) => void }> = ({ onLog }) => {
  const [s, set] = useState<CutState>(CUT_DEFAULT);
  const [hoverRow, setHoverRow] = useState<string | null>(null);
  const [dockOpen, setDockOpen] = useState(false);
  const reduced = useReducedMotion();
  const [wrapRef, workspaceSeen] = useInView<HTMLDivElement>();
  const [planRef, planSeen] = useInView<HTMLDivElement>('-20% 0px -20% 0px');
  const inputsRef = useRef<HTMLDivElement>(null);

  const input = useDebounced(s, 140);
  const patch = (p: Partial<CutState>) => set((v) => ({ ...v, ...p }));

  const valid = input.rows.filter((r) => r.length > 0 && r.qty > 0);
  const tooLong = valid.find((r) => r.length > input.stock);
  const solveKey = `${input.stock}|${input.allowance}|${valid.map((r) => `${r.id}:${r.length}x${Math.round(r.qty)}`).join(',')}`;

  const result = useMemo(() => {
    if (!valid.length || tooLong || input.stock <= 0) return null;
    return solveBars({
      stockLength: input.stock, kerf: KERF, trim: 0, markup: input.allowance, minRemnant: Infinity, remnants: [],
      pieces: valid.map((r) => ({ length: r.length, qty: Math.round(r.qty), mark: r.id })),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solveKey]);

  // One entry per physical bar. The markup is reserved out of the largest
  // offcuts first so it stays contiguous; whatever will not fit brings in
  // whole extra bars, exactly as the order count says.
  const bars = useMemo<PlanBar[]>(() => {
    if (!result || 'error' in result) return [];
    const stock = result.patterns[0]?.usable ?? 0;
    const list = result.patterns
      .flatMap((p) => Array.from({ length: p.count }, () => p))
      .map((p) => ({ cuts: [...p.cuts].sort((x, y) => y.length - x.length), free: p.offcut, allow: 0 }));

    let rest = result.markupLength;
    [...list].sort((a, b) => b.free - a.free).forEach((b) => {
      const take = Math.min(rest, b.free);
      b.allow = take;
      rest -= take;
    });

    const out: PlanBar[] = list.map((b) => ({ cuts: b.cuts, allow: b.allow, left: Math.max(0, b.free - b.allow) }));
    if (stock > 0 && rest > EPS) {
      const extra = Math.ceil(rest / stock - EPS);
      for (let i = 0; i < extra; i++) {
        const take = Math.min(rest, stock);
        out.push({ cuts: [], allow: take, left: stock - take });
        rest -= take;
      }
    }
    return out.sort((a, b) => (a.allow + a.left) - (b.allow + b.left));
  }, [result]);

  const ok = result && !('error' in result) ? result : null;
  const needed = ok?.stockBars ?? 0;
  const order = ok?.toOrder ?? 0;
  const extraBars = Math.max(0, order - needed);
  const used = ok?.totalCut ?? 0;
  const markupMM = ok?.markupLength ?? 0;
  const requiredMM = ok?.requiredLength ?? 0;
  const pieces = ok?.pieceCount ?? 0;

  const label = sizeLabel(input.kind, input.dims, input.sch);
  const mass = kgPerM(input.kind, input.dims);
  const orderMM = order * input.stock;
  const planOffcutMM = Math.max(0, needed * input.stock - used);
  const kerfMM = KERF * pieces; // one torch cut per piece
  const leftMM = Math.max(0, orderMM - used - markupMM - kerfMM);
  const orderKg = (mass * orderMM) / 1000;
  const util = ok?.utilisation ?? 0;
  const livePieces = s.rows.reduce((n, r) => n + (r.length > 0 ? Math.round(r.qty) : 0), 0);
  const liveLength = s.rows.reduce((n, r) => n + (r.length > 0 ? r.length * Math.round(r.qty) : 0), 0);

  const pipeSpec = PIPE_TABLE.find((p) => Math.abs(p.od - s.dims.h) < 0.05) ?? null;
  const schValue = pipeSpec && s.sch !== 'custom' && Math.abs((pipeSpec.walls[s.sch] ?? -99) - s.dims.t) < 0.005
    ? s.sch : 'custom';

  const setPipe = (nps: string, sch: string) => {
    const p = pipeByNps(nps);
    if (sch === 'custom') { patch({ nps: p.nps, sch: 'custom' }); return; }
    const key = p.walls[sch] !== undefined ? sch : '40';
    patch({ nps: p.nps, sch: key, dims: { h: p.od, b: p.od, t: p.walls[key] } });
    onLog?.(`PIPE ${p.nps}" ${schLabel(key)} — OD ${fd(p.od)} · wall ${fd(p.walls[key])} mm`);
  };

  useEffect(() => {
    if (!ok) return;
    onLog?.(`CUT ${ok.pieceCount} pcs of ${label} · ${mlen(used)} m + ${input.allowance}% = ${mlen(requiredMM)} m → order ${order} × ${metres(input.stock)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ok]);

  const scrollTo = (el: HTMLElement | null) =>
    el?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });

  const rowNo = (id: string) => s.rows.findIndex((r) => r.id === id) + 1;
  const status: 'error' | 'empty' | 'ready' = tooLong ? 'error' : ok ? 'ready' : 'empty';

  return (
    <div ref={wrapRef}>
      {/* ── ORDER TICKET — the answer, always at the top of the workspace ── */}
      <div className="relative overflow-hidden rounded-xl border border-border bg-panel-light/75 p-4 dark:bg-panel/75">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.09]"
          style={{ backgroundImage: 'linear-gradient(112deg, #3b82f6 0%, rgba(59,130,246,0) 38%, rgba(251,191,36,.9) 62%, #ef4444 100%)' }}
          aria-hidden
        />
        <div className="relative flex flex-wrap items-stretch gap-x-5 gap-y-4">
          <div className="min-w-[212px] flex-1">
            <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-light dark:text-muted">
              <Layers size={11} /> Order ticket
            </p>
            {status === 'ready' ? (
              <>
                <p className="mt-1 flex items-baseline gap-2">
                  <span key={order} className="eng-pop font-mono text-5xl font-bold leading-none text-neutral-900 dark:text-white">{order}</span>
                  <span className="text-sm text-neutral-700 dark:text-neutral-300">
                    bar{order === 1 ? '' : 's'} of {metres(input.stock)}
                  </span>
                </p>
                <p className="mt-2 text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
                  <b className="font-semibold text-neutral-900 dark:text-white">{needed}</b> bar{needed === 1 ? ' carries' : 's carry'} the cuts
                  {extraBars > 0
                    ? <> + <b className="font-semibold text-amber-600 dark:text-amber-400">{extraBars}</b> more to hold the markup</>
                    : <> · markup sits in the offcuts</>}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-light dark:text-muted">
                  <span>{label}</span>
                  {ok?.optimal && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-400">
                      <ShieldCheck size={11} /> fewest possible
                    </span>
                  )}
                </p>
              </>
            ) : (
              <p className="mt-2 max-w-xs text-xs leading-relaxed text-muted-light dark:text-muted">
                {status === 'error'
                  ? `A ${fmt(tooLong!.length)} mm piece is longer than the ${metres(input.stock)} bar. Pick a longer stock length.`
                  : 'Add a length and a quantity — the ticket fills in as you type.'}
              </p>
            )}
          </div>

          <div className="grid min-w-[250px] flex-[2] grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Steel needed" value={status === 'ready' ? `${mlen(requiredMM)} m` : '—'} sub={`cut + ${input.allowance}%`} />
            <Stat label="Steel to order" value={status === 'ready' ? `${mlen(orderMM)} m` : '—'} sub={status === 'ready' ? `≈ ${fmt(orderKg)} kg` : label} />
            <Stat label="Bar used" value={status === 'ready' ? `${fmt(util * 100, 1)}%` : '—'} meter={util} sub={`${pieces} pieces`} />
            <Stat label="Left over" value={status === 'ready' ? `${mlen(leftMM)} m` : '—'} sub="after the markup" />
          </div>
        </div>

        {/* the markup arithmetic, spelled out */}
        {status === 'ready' && (
          <div className="relative mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-400/50 bg-amber-400/10 px-3 py-2 font-mono text-[11px] text-neutral-800 dark:text-neutral-200">
            <span className="font-semibold text-blue-700 dark:text-blue-300">{mlen(used)} m cut</span>
            <span className="opacity-50">+</span>
            <span className="font-semibold text-amber-700 dark:text-amber-300">{input.allowance}% = {mlen(markupMM)} m</span>
            <span className="opacity-50">=</span>
            <span className="font-semibold text-neutral-900 dark:text-white">{mlen(requiredMM)} m needed</span>
            <span className="opacity-50">→</span>
            <span>{order} × {metres(input.stock)} = {mlen(orderMM)} m ordered</span>
          </div>
        )}

        <button type="button" className={`${LINK} relative mt-3 lg:hidden`} onClick={() => scrollTo(planRef.current)}>
          <ArrowRight size={12} /> Jump to the cutting plan
        </button>
      </div>

      {/* ── WORKSPACE: inputs left, plan right, each scrolls on its own ── */}
      <div className="eng-cut-panes mt-4 grid gap-5 lg:grid-cols-[minmax(0,368px)_minmax(0,1fr)]">
        {/* ─────────── INPUTS ─────────── */}
        <div ref={inputsRef} className="eng-cut-pane eng-scroll scroll-mt-24 space-y-5 rounded-xl bg-white/55 p-3 dark:bg-neutral-950/45">
          {/* 1 · section */}
          <Step n={1} title="Section">
            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(PROFILES) as ProfileKind[]).map((k) => (
                <button key={k} type="button"
                  onClick={() => patch(k === 'pipe'
                    ? { kind: k, nps: s.nps, sch: s.sch === 'custom' ? 'custom' : s.sch, dims: pipeByNps(s.nps).walls[s.sch] !== undefined ? { h: pipeByNps(s.nps).od, b: pipeByNps(s.nps).od, t: pipeByNps(s.nps).walls[s.sch] } : s.dims }
                    : { kind: k, dims: PROFILES[k].sizes[1].dims })}
                  aria-pressed={s.kind === k}
                  className={`group flex flex-col items-center gap-1 rounded-lg border px-1 pb-1.5 pt-2 transition-all ${
                    s.kind === k ? 'border-accent bg-accent/10 text-accent' : 'border-border text-neutral-600 hover:-translate-y-0.5 hover:border-accent/60 dark:text-neutral-300'
                  }`}>
                  <ProfileIcon kind={k} />
                  <span className="text-[10px] leading-tight">{PROFILES[k].name}</span>
                </button>
              ))}
            </div>

            {s.kind === 'pipe' ? (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="block min-w-0">
                  <span className={LABEL}>Nominal bore</span>
                  <select className={INPUT} value={pipeSpec?.nps ?? 'custom'}
                    onChange={(e) => { if (e.target.value !== 'custom') setPipe(e.target.value, schValue); }}>
                    {PIPE_TABLE.map((p) => (
                      <option key={p.nps} value={p.nps}>{p.nps}" · DN{p.dn} · Ø{fd(p.od)}</option>
                    ))}
                    {!pipeSpec && <option value="custom">Custom OD…</option>}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span className={LABEL}>Schedule</span>
                  <select className={INPUT} value={schValue} onChange={(e) => setPipe(pipeSpec?.nps ?? s.nps, e.target.value)}>
                    {schedulesFor(pipeSpec ?? pipeByNps(s.nps)).map((k) => (
                      <option key={k} value={k}>{schLabel(k)} · {fd((pipeSpec ?? pipeByNps(s.nps)).walls[k])} mm</option>
                    ))}
                    <option value="custom">Custom wall…</option>
                  </select>
                </label>
                <p className="col-span-2 -mt-0.5 font-mono text-[10px] text-muted-light dark:text-muted">
                  Wall from ASME B36.10M. Type below to override.
                </p>
              </div>
            ) : (
              <label className="mt-3 block">
                <span className={LABEL}>Standard size</span>
                <select className={INPUT}
                  value={PROFILES[s.kind].sizes.find((z) => z.dims.h === s.dims.h && z.dims.b === s.dims.b && z.dims.t === s.dims.t)?.label ?? 'custom'}
                  onChange={(e) => { const z = PROFILES[s.kind].sizes.find((x) => x.label === e.target.value); if (z) patch({ dims: z.dims }); }}>
                  {PROFILES[s.kind].sizes.map((z) => <option key={z.label}>{z.label}</option>)}
                  <option value="custom">Custom…</option>
                </select>
              </label>
            )}

            {/* big, clear drawing of the section */}
            <SectionDrawing kind={s.kind} dims={s.dims} label={label} />

            <div className={`mt-2 grid gap-2 ${DIM_FIELDS[s.kind].length === 3 ? 'grid-cols-3' : DIM_FIELDS[s.kind].length === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {DIM_FIELDS[s.kind].map((f) => (
                <Num key={f.key} label={f.label} unit="mm" step={f.key === 't' ? 0.01 : isRound(s.kind) ? 0.1 : 1} value={s.dims[f.key]}
                  onChange={(v) => patch({
                    dims: isRound(s.kind) && f.key === 'h' ? { ...s.dims, h: v, b: v } : { ...s.dims, [f.key]: v },
                    ...(s.kind === 'pipe' ? { sch: 'custom' } : {}),
                  })} />
              ))}
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px]">
              {s.kind === 'pipe' && (
                <>
                  <Chip k="OD" v={`${fd(s.dims.h)} mm`} />
                  <Chip k="ID" v={`${fd(Math.max(0, s.dims.h - 2 * s.dims.t))} mm`} />
                  <Chip k="WALL" v={`${fd(s.dims.t)} mm`} />
                </>
              )}
              <Chip k="AREA" v={`${isRound(s.kind) ? '' : '≈ '}${fmt(sectionArea(s.kind, s.dims))} mm²`} />
              <Chip k="MASS" v={`${isRound(s.kind) ? '' : '≈ '}${fmt(mass, 2)} kg/m`} accent />
            </div>
          </Step>

          {/* 2 · stock + markup */}
          <Step n={2} title="Stock bar & markup">
            <PickOrCustom label="Standard length" unit="mm" options={STOCK_LENGTHS} format={metres}
              value={s.stock} onChange={(stock) => patch({ stock })} />

            <div className="mt-3">
              <span className={LABEL}>Markup on the length you cut</span>
              <div className="flex flex-wrap items-center gap-1">
                {ALLOWANCES.map((a) => (
                  <button key={a} type="button" onClick={() => patch({ allowance: a })} aria-pressed={s.allowance === a}
                    className={`rounded-md border px-2 py-1.5 font-mono text-[11px] transition-colors ${
                      s.allowance === a
                        ? 'border-amber-500 bg-amber-400 text-amber-950'
                        : 'border-border text-neutral-700 hover:border-amber-500/70 hover:text-amber-600 dark:text-neutral-300'
                    }`}>{a}%</button>
                ))}
                <div className="relative w-[76px]">
                  <input type="number" inputMode="decimal" min={0} step={1} value={s.allowance || ''}
                    aria-label="Custom markup" onChange={(e) => patch({ allowance: num(e.target.value) })}
                    className={`${INPUT} py-1.5 pr-6`} />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[10px] text-muted-light dark:text-muted">%</span>
                </div>
              </div>
              <p className="mt-2 flex items-start gap-1.5 rounded-md border border-dashed border-amber-500/50 bg-amber-400/10 px-2 py-1.5 text-[11px] leading-relaxed text-neutral-700 dark:text-neutral-300">
                <Percent size={12} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                {status === 'ready' ? (
                  <span>
                    {input.allowance}% of the <b className="font-semibold text-neutral-900 dark:text-white">{mlen(used)} m</b> you
                    cut is <b className="font-semibold text-amber-700 dark:text-amber-300">+{mlen(markupMM)} m</b>, so you need{' '}
                    <b className="font-semibold text-neutral-900 dark:text-white">{mlen(requiredMM)} m</b> of steel —{' '}
                    <b className="font-semibold text-accent">{order}</b> bar{order === 1 ? '' : 's'} of {metres(input.stock)}.
                  </span>
                ) : (
                  <span>Markup is a percentage of the total length you cut, added on top for cutting mistakes and site changes. 2 m at 10% → 2.2 m.</span>
                )}
              </p>
            </div>
          </Step>

          {/* 3 · cut list */}
          <Step n={3} title="Lengths you need">
            <div className="grid grid-cols-[22px_1fr_76px_26px] gap-1.5 px-0.5">
              <span /><span className={`${LABEL} mb-0`}>Length (mm)</span><span className={`${LABEL} mb-0`}>Qty</span><span />
            </div>
            <div className="mt-1 space-y-1.5">
              {s.rows.map((r, i) => (
                <div key={r.id} onMouseEnter={() => setHoverRow(r.id)} onMouseLeave={() => setHoverRow(null)}
                  className={`eng-row grid grid-cols-[22px_1fr_76px_26px] items-center gap-1.5 rounded-md transition-colors ${hoverRow === r.id ? 'bg-accent/10' : ''}`}>
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-blue-600 font-mono text-[10px] text-white">{i + 1}</span>
                  <input type="number" inputMode="decimal" min={0} aria-label={`Length ${i + 1}`} value={r.length || ''}
                    onFocus={() => setHoverRow(r.id)} onBlur={() => setHoverRow(null)}
                    onChange={(e) => patch({ rows: s.rows.map((x) => (x.id === r.id ? { ...x, length: num(e.target.value) } : x)) })}
                    className={`${INPUT} py-1.5 ${r.length > s.stock ? 'border-red-500 text-red-600' : ''}`} />
                  <Stepper value={r.qty} onChange={(qty) => patch({ rows: s.rows.map((x) => (x.id === r.id ? { ...x, qty } : x)) })} />
                  <button type="button" aria-label={`Remove length ${i + 1}`} onClick={() => patch({ rows: s.rows.filter((x) => x.id !== r.id) })}
                    className="grid h-7 w-7 place-items-center rounded text-muted-light hover:text-red-500 dark:text-muted">
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <button type="button" className={LINK} onClick={() => patch({ rows: [...s.rows, { id: newRowId(), length: 0, qty: 1 }] })}>
                <Plus size={12} /> Add a length
              </button>
              <span className="font-mono text-[10px] text-muted-light dark:text-muted">
                {livePieces} pcs · {mlen(liveLength)} m
              </span>
            </div>
          </Step>
        </div>

        {/* ─────────── CUTTING PLAN ─────────── */}
        <div ref={planRef} className="eng-cut-pane eng-scroll min-w-0 scroll-mt-24 lg:pl-1">
          <div className="eng-pane-head rounded-lg border border-border bg-panel-light/95 px-3 py-2 backdrop-blur dark:bg-panel/95">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-neutral-900 dark:text-white">
                <Gauge size={12} className="text-accent" /> Cutting plan
              </p>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[10px]">
                <span className="flex items-center gap-1 text-neutral-700 dark:text-neutral-300"><i className="h-2.5 w-2.5 rounded-sm bg-blue-600" />used</span>
                <span className="flex items-center gap-1 text-neutral-700 dark:text-neutral-300"><i className="eng-allow h-2.5 w-2.5 rounded-sm" />markup {input.allowance}%</span>
                <span className="flex items-center gap-1 text-neutral-700 dark:text-neutral-300"><i className="h-2.5 w-2.5 rounded-sm bg-neutral-900 ring-1 ring-neutral-500/40" />torch cut</span>
                <span className="flex items-center gap-1 text-neutral-700 dark:text-neutral-300"><i className="h-2.5 w-2.5 rounded-sm bg-red-500" />left over</span>
              </div>
            </div>
            <p className="mt-0.5 font-mono text-[10px] text-muted-light dark:text-muted">
              {status === 'ready'
                ? `${needed} cut bar${needed === 1 ? '' : 's'} · markup ${mlen(markupMM)} m shown in amber · ${order} to order`
                : 'waiting for lengths'}
            </p>
            <button type="button" className={`${LINK} mt-1 lg:hidden`} onClick={() => scrollTo(inputsRef.current)}>
              <ArrowUp size={12} /> Back to the inputs
            </button>
          </div>

          <div className="mt-3 rounded-xl border border-border bg-white/50 p-3 dark:bg-neutral-950/45 md:p-4">
            {status === 'error' ? (
              <ErrorCard msg={`A ${fmt(tooLong!.length)} mm piece won't fit in a ${metres(input.stock)} bar. Pick a longer standard length.`} />
            ) : status === 'empty' ? (
              <p className="py-6 text-center text-sm text-muted-light dark:text-muted">Add a length and a quantity to start cutting.</p>
            ) : (
              <>
                <TapeRuler length={input.stock} />
                <div className="mt-1 space-y-2.5">
                  {bars.slice(0, MAX_BARS_SHOWN).map((b, i) => (
                    <StockBar key={i} index={i} stock={input.stock} cuts={b.cuts} allow={b.allow} left={b.left}
                      markup={input.allowance} hoverRow={hoverRow} rowNo={rowNo} onHover={setHoverRow} />
                  ))}
                  {bars.length > MAX_BARS_SHOWN && (
                    <p className="font-mono text-[11px] text-muted-light dark:text-muted">
                      + {bars.length - MAX_BARS_SHOWN} more bars, same idea (all in the download)
                    </p>
                  )}
                </div>

                {extraBars > 0 && (
                  <p className="mt-3 rounded-md border border-amber-400/50 bg-amber-400/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                    The {input.allowance}% markup ({mlen(markupMM)} m) is more than the {mlen(planOffcutMM)} m of offcut in the
                    plan, so {extraBars} extra bar{extraBars === 1 ? '' : 's'} come in. {mlen(leftMM)} m of the order stays as usable steel.
                  </p>
                )}

                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-dashed border-border pt-3 sm:grid-cols-5">
                  <Tally label="Cut length" value={`${mlen(used)} m`} tone="blue" />
                  <Tally label={`Markup ${input.allowance}%`} value={`${mlen(markupMM)} m`} tone="amber" />
                  <Tally label={`Torch cut ${KERF} mm`} value={`${mlen(kerfMM)} m`} />
                  <Tally label="Left over" value={`${mlen(leftMM)} m`} tone="red" />
                  <Tally label="Order" value={`${mlen(orderMM)} m · ≈${fmt(orderKg)} kg`} />
                </div>

                <p className="mt-4 font-mono text-[10px] text-muted-light dark:text-muted">
                  {mlen(used)} + {input.allowance}% = {mlen(requiredMM)} m → {order} × {metres(input.stock)}
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ── live dock: the numbers follow you on phone / tablet ── */}
      {workspaceSeen && !planSeen && typeof document !== 'undefined' && createPortal(
        <div className="eng-dock fixed inset-x-0 bottom-0 z-[70] lg:hidden">
          <div className="border-t border-amber-400/50 bg-neutral-950/95 px-3 pt-2 text-white shadow-[0_-14px_34px_rgba(0,0,0,.4)] backdrop-blur"
            style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
            {dockOpen && (
              <div className="eng-fill mb-2 space-y-1.5 border-b border-white/10 pb-2">
                {status === 'ready' ? (
                  <>
                    {bars.slice(0, 4).map((b, i) => {
                      const cut = b.cuts.reduce((s, c) => s + c.length, 0);
                      return (
                        <div key={i} className="flex items-center gap-2">
                          <span className="w-7 shrink-0 font-mono text-[9px] text-white/45">{String(i + 1).padStart(2, '0')}</span>
                          <div className="relative h-2.5 min-w-0 flex-1 overflow-hidden rounded-sm bg-red-500/85">
                            <div className="absolute inset-y-0 left-0 bg-blue-500 transition-[width] duration-500" style={{ width: `${(cut / input.stock) * 100}%` }} />
                            <div className="eng-allow absolute inset-y-0 transition-all duration-500" style={{ left: `${(cut / input.stock) * 100}%`, width: `${(b.allow / input.stock) * 100}%` }} />
                          </div>
                          <span className="w-16 shrink-0 text-right font-mono text-[9px] text-white/45">{fmt(b.left)} left</span>
                        </div>
                      );
                    })}
                    <p className="font-mono text-[9px] text-white/45">
                      {bars.length > 4 ? `+ ${bars.length - 4} more bars · ` : ''}amber = {input.allowance}% markup ({mlen(markupMM)} m) · {label}
                    </p>
                  </>
                ) : (
                  <p className="font-mono text-[10px] text-white/60">
                    {status === 'error' ? 'A piece is longer than the stock bar.' : 'Add a length and a quantity to start.'}
                  </p>
                )}
              </div>
            )}
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={() => setDockOpen((o) => !o)} aria-expanded={dockOpen}
                aria-label={dockOpen ? 'Collapse live plan' : 'Expand live plan'}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-white/20 text-white/70">
                {dockOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
              <div className="flex items-baseline gap-1.5">
                <span key={order} className="eng-pop font-mono text-2xl font-bold leading-none">{status === 'ready' ? order : '—'}</span>
                <span className="text-[9px] uppercase tracking-wider text-white/55">bars to order</span>
              </div>
              <div className="ml-auto text-right font-mono text-[10px] leading-tight">
                <p>{status === 'ready' ? `${mlen(requiredMM)} m needed` : '—'}</p>
                <p className="text-amber-300/80">{mlen(used)} m + {input.allowance}%</p>
              </div>
              <button type="button" onClick={() => scrollTo(planRef.current)}
                className="shrink-0 rounded-full bg-accent px-3 py-1.5 text-[11px] font-medium text-white">
                Plan
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};

const Chip: React.FC<{ k: string; v: string; accent?: boolean }> = ({ k, v, accent }) => (
  <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 ${
    accent ? 'border-accent/40 bg-accent/10 text-accent' : 'border-border text-neutral-700 dark:text-neutral-300'
  }`}>
    <span className="opacity-60">{k}</span>{v}
  </span>
);

const Tally: React.FC<{ label: string; value: string; tone?: 'blue' | 'amber' | 'red' }> = ({ label, value, tone }) => (
  <div>
    <p className="text-[9px] uppercase tracking-wider text-muted-light dark:text-muted">{label}</p>
    <p className={`font-mono text-sm ${
      tone === 'blue' ? 'text-blue-700 dark:text-blue-300'
        : tone === 'amber' ? 'text-amber-700 dark:text-amber-300'
        : tone === 'red' ? 'text-red-600 dark:text-red-400'
        : 'text-neutral-900 dark:text-white'
    }`}>{value}</p>
  </div>
);

// One stock bar drawn to scale: cuts, then the markup reserved on it, then scrap.
const StockBar: React.FC<{
  index: number; stock: number; cuts: Cut[]; allow: number; left: number; markup: number;
  hoverRow: string | null; rowNo: (id: string) => number; onHover: (id: string | null) => void;
}> = ({ index, stock, cuts, allow, left, markup, hoverRow, rowNo, onHover }) => {
  const pct = (mm: number) => (mm / stock) * 100;
  const starts = cuts.reduce<number[]>((acc, _c, k) => [...acc, k ? acc[k - 1] + cuts[k - 1].length + KERF : 0], []);
  const cutSpan = cuts.reduce((s, c) => s + c.length + KERF, 0);
  return (
    <div className="eng-bar-in flex items-center gap-3" style={{ animationDelay: `${Math.min(index, 20) * 40}ms` }}>
      <span className="w-12 shrink-0 font-mono text-[10px] text-neutral-700 dark:text-neutral-300">
        BAR {String(index + 1).padStart(2, '0')}
      </span>
      <div className="relative h-9 min-w-0 flex-1 overflow-hidden rounded-md bg-red-500 shadow-[inset_0_-3px_0_rgba(0,0,0,.18)]">
        {/* left-over steel */}
        <div className="absolute inset-y-0 right-0 flex items-center justify-center font-mono text-[10px] font-semibold text-white transition-all duration-500"
          style={{ width: `${pct(left)}%` }}>
          {pct(left) > 9 && `${fmt(left)} left`}
        </div>
        {/* markup allowance, hatched so it reads without colour too */}
        {allow > EPS && (
          <div
            title={`Markup ${markup}% — ${fmt(allow)} mm reserved on this bar`}
            className="eng-allow absolute inset-y-0 flex items-center justify-center overflow-hidden border-r-2 border-white/90 font-mono text-[10px] font-semibold text-amber-950 transition-all duration-500 dark:border-neutral-950/80"
            style={{ left: `${pct(cutSpan)}%`, width: `${pct(allow)}%` }}>
            <span className="truncate px-1">
              {pct(allow) > 17 ? `${fmt(allow)} markup` : pct(allow) > 7 ? fmt(allow) : ''}
            </span>
          </div>
        )}
        {cuts.map((c, k) => {
          const left0 = pct(starts[k]);
          const dim = hoverRow && hoverRow !== c.mark;
          const hot = hoverRow === c.mark;
          return (
            <div key={k}
              onMouseEnter={() => onHover(c.mark)} onMouseLeave={() => onHover(null)}
              title={`Length ${rowNo(c.mark)} — ${fmt(c.length)} mm`}
              className={`eng-piece absolute inset-y-0 flex items-center justify-center overflow-hidden border-r-2 border-white/90 font-mono text-[10px] font-medium text-white transition-all duration-500 ease-out dark:border-neutral-950/80 ${
                hot ? 'bg-blue-800 ring-2 ring-inset ring-white' : 'bg-blue-600'
              } ${dim ? 'opacity-40' : ''}`}
              style={{ left: `${left0}%`, width: `calc(${pct(c.length)}% + 1px)`, animationDelay: `${Math.min(index, 20) * 40 + k * 60}ms` }}>
              <span className="truncate px-1">{pct(c.length) > 7 ? fmt(c.length) : ''}</span>
              <span className="absolute left-1 top-0.5 text-[8px] opacity-70">{pct(c.length) > 5 ? rowNo(c.mark) : ''}</span>
            </div>
          );
        })}
        {/* the torch cut after every piece */}
        {KERF > 0 && cuts.map((c, k) => (
          <div key={`k${k}`} title={`Torch cut — ${KERF} mm`} className="absolute inset-y-0 bg-neutral-900"
            style={{ left: `${pct(starts[k] + c.length)}%`, width: `max(2px, ${pct(KERF)}%)` }} />
        ))}
      </div>
    </div>
  );
};

// A scale along the top of the bars, like a tape on the bench.
const TapeRuler: React.FC<{ length: number }> = ({ length }) => {
  const step = length > 9000 ? 2000 : 1000;
  const ticks = Array.from({ length: Math.floor(length / step) + 1 }, (_, i) => i * step);
  return (
    <div className="flex items-end gap-3">
      <span className="w-12 shrink-0" />
      <div className="relative h-5 flex-1 border-b border-neutral-400/70">
        {ticks.map((t) => (
          <div key={t} className="absolute bottom-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${(t / length) * 100}%` }}>
            <span className="font-mono text-[9px] text-muted-light dark:text-muted">{t / 1000}</span>
            <span className="h-1.5 w-px bg-neutral-400" />
          </div>
        ))}
        <span className="absolute -right-0 -top-0.5 translate-x-full pl-1 font-mono text-[9px] text-muted-light dark:text-muted">m</span>
      </div>
    </div>
  );
};

// Cross-section drawn to scale with dimension lines; it morphs as you type.
const SectionDrawing: React.FC<{ kind: ProfileKind; dims: Dims; label: string }> = ({ kind, dims, label }) => {
  const W = 260, Hh = 190, box = 120;
  const H = Math.max(dims.h, 1), B = Math.max(dims.b, 1);
  const k = box / Math.max(H, B);
  const h = H * k, b = B * k;
  const t = Math.min(Math.max(dims.t * k, 2), Math.min(h, b) / (isRound(kind) ? 2.2 : 3));
  const x0 = (W - b) / 2 + 10, y0 = (Hh - h) / 2 - 6;
  const cx = x0 + b / 2, cy = y0 + h / 2, r = b / 2;
  const tw = Math.max(t * 0.65, 1.6);
  const ring = (rr: number, ccw = false) =>
    `M${cx - rr} ${cy}a${rr} ${rr} 0 1 ${ccw ? 0 : 1} ${rr * 2} 0a${rr} ${rr} 0 1 ${ccw ? 0 : 1} ${-rr * 2} 0Z`;

  let d: string;
  if (kind === 'beam') d = `M${x0} ${y0}h${b}v${t}h${-(b - tw) / 2}v${h - 2 * t}h${(b - tw) / 2}v${t}h${-b}v${-t}h${(b - tw) / 2}v${-(h - 2 * t)}h${-(b - tw) / 2}Z`;
  else if (kind === 'channel') d = `M${x0} ${y0}h${b}v${t}h${-(b - tw)}v${h - 2 * t}h${b - tw}v${t}h${-b}Z`;
  else if (kind === 'angle') d = `M${x0} ${y0}h${t}v${h - t}h${b - t}v${t}h${-b}Z`;
  else if (kind === 'shs') d = `M${x0} ${y0}h${b}v${h}h${-b}Z M${x0 + t} ${y0 + t}v${h - 2 * t}h${b - 2 * t}v${-(h - 2 * t)}Z`;
  else if (kind === 'rod') d = ring(r);
  else d = `${ring(r)} ${ring(Math.max(r - t, 0.5), true)}`;

  // where the thickness callout points
  const tPoint = kind === 'pipe'
    ? [cx + (r - t / 2) * 0.825, cy - (r - t / 2) * 0.565]
    : kind === 'shs' ? [x0 + b - t / 2, cy]
    : kind === 'angle' ? [x0 + t / 2, y0 + h * 0.35]
    : [x0 + b * 0.8, y0 + t / 2];
  const dim = 'text-blue-600 dark:text-blue-400';
  const round = isRound(kind);
  const inner = r - t;
  const showID = kind === 'pipe' && inner > 20;

  return (
    <figure className="mt-3 overflow-hidden rounded-xl border border-border bg-white dark:bg-neutral-950">
      <svg viewBox={`0 0 ${W} ${Hh}`} className="block w-full text-neutral-800 dark:text-neutral-100"
        style={{
          backgroundImage: 'linear-gradient(rgba(127,127,127,.1) 1px, transparent 1px), linear-gradient(90deg, rgba(127,127,127,.1) 1px, transparent 1px)',
          backgroundSize: '13px 13px',
        }}>
        <defs>
          <pattern id="eng-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="5" stroke="currentColor" strokeWidth="1.1" opacity="0.6" />
          </pattern>
          <marker id="eng-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0L6 3L0 6Z" fill="currentColor" />
          </marker>
        </defs>
        {/* centre lines */}
        <g stroke="currentColor" strokeWidth="0.5" strokeDasharray="8 2 2 2" opacity="0.4">
          <line x1={cx} y1={y0 - 10} x2={cx} y2={y0 + h + 10} />
          <line x1={x0 - 10} y1={cy} x2={x0 + b + 10} y2={cy} />
        </g>
        <path d={d} fill="url(#eng-hatch)" fillRule="evenodd" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" className="eng-morph" />
        <g className={dim} stroke="currentColor" strokeWidth="0.9" fill="none">
          {!round && (
            <>
              <line x1={x0 - 4} y1={y0} x2={x0 - 22} y2={y0} strokeWidth="0.5" />
              <line x1={x0 - 4} y1={y0 + h} x2={x0 - 22} y2={y0 + h} strokeWidth="0.5" />
              <line x1={x0 - 16} y1={y0 + 2} x2={x0 - 16} y2={y0 + h - 2} markerStart="url(#eng-arrow)" markerEnd="url(#eng-arrow)" />
            </>
          )}
          <line x1={x0} y1={y0 + h + 4} x2={x0} y2={y0 + h + 22} strokeWidth="0.5" />
          <line x1={x0 + b} y1={y0 + h + 4} x2={x0 + b} y2={y0 + h + 22} strokeWidth="0.5" />
          <line x1={x0 + 2} y1={y0 + h + 16} x2={x0 + b - 2} y2={y0 + h + 16} markerStart="url(#eng-arrow)" markerEnd="url(#eng-arrow)" />
          {kind !== 'rod' && (
            <polyline points={`${tPoint[0]},${tPoint[1]} ${W - 62},${y0 - 4} ${W - 46},${y0 - 4}`} strokeWidth="0.7" markerStart="url(#eng-arrow)" />
          )}
          {showID && (
            <line x1={cx - inner + 2} y1={cy} x2={cx + inner - 2} y2={cy} strokeWidth="0.7"
              markerStart="url(#eng-arrow)" markerEnd="url(#eng-arrow)" />
          )}
        </g>
        {showID && <rect x={cx - 30} y={cy - 15} width={60} height={13} className="fill-white dark:fill-neutral-950" />}
        <g className={`${dim} font-mono`} fill="currentColor" fontSize="11" fontWeight="600">
          {!round && (
            <text x={x0 - 21} y={cy} textAnchor="middle" transform={`rotate(-90 ${x0 - 21} ${cy})`}>{fd(dims.h)}</text>
          )}
          <text x={cx} y={y0 + h + 30} textAnchor="middle">{round ? `Ø ${fd(dims.h)}` : fd(dims.b)}</text>
          {kind !== 'rod' && <text x={W - 44} y={y0 - 1}>t {fd(dims.t)}</text>}
          {showID && <text x={cx} y={cy - 5} textAnchor="middle" fontSize="10">ID {fd(Math.max(0, dims.h - 2 * dims.t))}</text>}
        </g>
      </svg>
      <figcaption className="flex items-center justify-between border-t border-border px-3 py-1.5 font-mono text-[11px]">
        <span className="font-semibold text-neutral-900 dark:text-white">{label}</span>
        <span className="text-muted-light dark:text-muted">SECTION · mm</span>
      </figcaption>
    </figure>
  );
};

const PROFILE_PATHS: Record<ProfileKind, string> = {
  beam: 'M4 4h16v3h-6.5v10H20v3H4v-3h6.5V7H4Z',
  channel: 'M5 4h14v3H8.5v10H19v3H5Z',
  angle: 'M5 4h3.5v12.5H20V20H5Z',
  shs: 'M4 4h16v16H4Z M7.5 7.5v9h9v-9Z',
  rod: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16Z',
  pipe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10Z',
};

const ProfileIcon: React.FC<{ kind: ProfileKind }> = ({ kind }) => (
  <svg viewBox="0 0 24 24" className="h-6 w-6 transition-transform group-hover:scale-110">
    <path d={PROFILE_PATHS[kind]} fill="currentColor" fillRule="evenodd" />
  </svg>
);

// A dropdown of standard values, with "Custom…" opening a number box.
const PickOrCustom: React.FC<{
  label: string; unit: string; options: number[]; value: number; format: (v: number) => string; onChange: (v: number) => void;
}> = ({ label, unit, options, value, format, onChange }) => {
  const [custom, setCustom] = useState(!options.includes(value));
  return (
    <div className="min-w-0">
      <span className={LABEL}>{label}</span>
      <select className={INPUT} value={custom ? 'custom' : String(value)}
        onChange={(e) => {
          if (e.target.value === 'custom') { setCustom(true); return; }
          setCustom(false); onChange(Number(e.target.value));
        }}>
        {options.map((o) => <option key={o} value={o}>{format(o)}</option>)}
        <option value="custom">Custom…</option>
      </select>
      {custom && (
        <div className="eng-fill relative mt-1.5">
          <input autoFocus type="number" inputMode="decimal" min={0} value={value || ''} onChange={(e) => onChange(num(e.target.value))}
            className={`${INPUT} pr-9`} aria-label={`Custom ${label}`} />
          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[10px] text-muted-light dark:text-muted">{unit}</span>
        </div>
      )}
    </div>
  );
};

const Stepper: React.FC<{ value: number; onChange: (v: number) => void }> = ({ value, onChange }) => (
  <div className="flex h-[30px] items-stretch overflow-hidden rounded-md border border-border">
    <button type="button" aria-label="Fewer" onClick={() => onChange(Math.max(0, value - 1))}
      className="w-5 text-neutral-600 hover:bg-accent/10 hover:text-accent dark:text-neutral-300">−</button>
    <input type="number" inputMode="numeric" min={0} value={value || ''} onChange={(e) => onChange(Math.round(num(e.target.value)))}
      aria-label="Quantity"
      className="w-0 min-w-0 flex-1 bg-transparent text-center font-mono text-xs text-neutral-900 outline-none [appearance:textfield] dark:text-white [&::-webkit-inner-spin-button]:appearance-none" />
    <button type="button" aria-label="More" onClick={() => onChange(value + 1)}
      className="w-5 text-neutral-600 hover:bg-accent/10 hover:text-accent dark:text-neutral-300">+</button>
  </div>
);

const Step: React.FC<{ n: number; title: string; action?: React.ReactNode; children: React.ReactNode }> = ({ n, title, action, children }) => (
  <section>
    <div className="mb-2 flex items-center justify-between">
      <h4 className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-white">
        <span className="grid h-5 w-5 place-items-center rounded-full border border-accent font-mono text-[10px] text-accent">{n}</span>
        {title}
      </h4>
      {action}
    </div>
    {children}
  </section>
);

// ═════════════════════════ PLATES ═══════════════════════════
// Same idea as LENGTHS: pick a sheet, set a markup, add the parts you need.
// Every sheet is drawn to scale with its parts nested on it, and a bar under
// it reads like a stock bar: blue is steel you use, amber the markup, red left over.
type PlateRow = { id: string; shape: Shape; w: number; h: number; qty: number };
type PlateToolState = { sheetW: number; sheetH: number; thickness: number; allowance: number; rows: PlateRow[] };
const PLATE_DEFAULT: PlateToolState = {
  sheetW: 2440, sheetH: 1220, thickness: 10, allowance: 10,
  rows: [{ id: 'p1', shape: 'rect', w: 600, h: 400, qty: 1 }],
};
const rowOk = (r: PlateRow) => r.w > 0 && (r.shape === 'circle' || r.h > 0);
const SHEET_SIZES: [number, number][] = [[2000, 1000], [2440, 1220], [2500, 1250], [3000, 1500], [6000, 2000]];
const PLATE_THICKNESSES = [3, 5, 6, 8, 10, 12, 15, 20, 25];
const MAX_SHEETS_SHOWN = 12;
const m2 = (mm2: number) => fmt(mm2 / 1e6, 2);
/** One physical plate in the plan: its nested parts + the markup reserved on it + what is left. */
type PlanSheet = { parts: Placed[]; used: number; kerf: number; allow: number; left: number };
const SquareIcon = () => <svg viewBox="0 0 24 24" className="h-4 w-4"><rect x="5" y="5" width="14" height="14" rx="1" fill="currentColor" /></svg>;
const CircleIcon = () => <svg viewBox="0 0 24 24" className="h-4 w-4"><circle cx="12" cy="12" r="7.5" fill="currentColor" /></svg>;

const PlateTool: React.FC<{ onLog?: (l: string) => void }> = ({ onLog }) => {
  const [s, set] = useState<PlateToolState>(PLATE_DEFAULT);
  const [hoverRow, setHoverRow] = useState<string | null>(null);
  const [replay, setReplay] = useState(0);
  const reduced = useReducedMotion();
  const input = useDebounced(s, 160);
  const patch = (p: Partial<PlateToolState>) => set((v) => ({ ...v, ...p }));
  const sizeKey = `${s.sheetW}x${s.sheetH}`;
  const [customSize, setCustomSize] = useState(!SHEET_SIZES.some(([w, h]) => `${w}x${h}` === sizeKey));

  const valid = input.rows.filter((r) => rowOk(r) && r.qty > 0);
  const result = useMemo(() => {
    if (!valid.length || input.sheetW <= 0 || input.sheetH <= 0) return null;
    return solvePlates({
      sheetW: input.sheetW, sheetH: input.sheetH, thickness: input.thickness,
      margin: 0, gap: TORCH, rotate: true, markup: input.allowance,
      parts: valid.map((r) => ({ w: r.w, h: r.shape === 'circle' ? r.w : r.h, shape: r.shape, qty: Math.round(r.qty), mark: r.id })),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(input)]);
  const ok = result && !('error' in result) ? result : null;
  const sheetArea = input.sheetW * input.sheetH;

  // markup is reserved out of the emptiest plates first; whatever won't fit brings in whole extra plates
  const plan = useMemo<PlanSheet[]>(() => {
    if (!ok) return [];
    const list = ok.sheets.map((sh) => {
      const used = sh.parts.reduce((a, p) => a + trueArea(p), 0);       // real steel in the parts
      const box = sh.parts.reduce((a, p) => a + p.w * p.h, 0);           // the squares they nest in
      const taken = plateSpace(sh.parts, input.sheetW, input.sheetH, TORCH).occArea; // boxes + their torch cuts
      return {
        parts: sh.parts, used, kerf: Math.max(0, taken - box),
        corner: Math.max(0, box - used), // corners around circles: offcut, not scrap
        allow: 0, free: Math.max(0, sheetArea - taken),
      };
    });
    let rest = ok.markupArea;
    [...list].sort((a, b) => b.free - a.free).forEach((p) => { const t = Math.min(rest, p.free); p.allow = t; rest -= t; });
    const out: PlanSheet[] = list.map((p) => ({ parts: p.parts, used: p.used, kerf: p.kerf, allow: p.allow, left: Math.max(0, p.free - p.allow) + p.corner }));
    while (rest > 1) {
      const t = Math.min(rest, sheetArea);
      out.push({ parts: [], used: 0, kerf: 0, allow: t, left: sheetArea - t });
      rest -= t;
    }
    return out;
  }, [ok, sheetArea, input.sheetW, input.sheetH]);

  const needed = ok?.sheets.length ?? 0;
  const order = plan.length;
  const extra = Math.max(0, order - needed);
  const partArea = ok?.partArea ?? 0;
  const markupArea = ok?.markupArea ?? 0;
  const requiredArea = partArea + markupArea;
  const orderArea = order * sheetArea;
  const kerfArea = plan.reduce((a, p) => a + p.kerf, 0);
  const leftArea = Math.max(0, orderArea - requiredArea - kerfArea);
  const kgPerMm2 = (input.thickness / 1000) * STEEL_DENSITY / 1e6;
  const orderKg = orderArea * kgPerMm2;
  const util = needed ? partArea / (needed * sheetArea) : 0;
  const status: 'error' | 'empty' | 'ready' = result && 'error' in result ? 'error' : ok ? 'ready' : 'empty';
  const rowNo = (id: string) => s.rows.findIndex((r) => r.id === id) + 1;
  const livePieces = s.rows.reduce((n, r) => n + (rowOk(r) ? Math.round(r.qty) : 0), 0);
  const liveArea = s.rows.reduce((n, r) => n + (rowOk(r) ? trueArea(r) * Math.round(r.qty) : 0), 0);
  const setRow = (id: string, p: Partial<PlateRow>) => patch({ rows: s.rows.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  const sheetLabel = `${fmt(input.sheetW)} × ${fmt(input.sheetH)} × ${input.thickness} mm`;

  useEffect(() => {
    if (!ok) return;
    onLog?.(`NEST ${ok.pieceCount} parts → order ${order} plate${order === 1 ? '' : 's'}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ok, order]);

  const rowsGrid = 'grid grid-cols-[22px_30px_minmax(0,1fr)_minmax(0,1fr)_76px_26px] gap-1.5';

  return (
    <div>
      {/* ── ORDER TICKET ── */}
      <div className="relative overflow-hidden rounded-xl border border-border bg-panel-light/75 p-4 dark:bg-panel/75">
        <div className="pointer-events-none absolute inset-0 opacity-[0.09]"
          style={{ backgroundImage: 'linear-gradient(112deg, #3b82f6 0%, rgba(59,130,246,0) 38%, rgba(251,191,36,.9) 62%, #ef4444 100%)' }} aria-hidden />
        <div className="relative flex flex-wrap items-stretch gap-x-5 gap-y-4">
          <div className="min-w-[212px] flex-1">
            <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-light dark:text-muted">
              <Layers size={11} /> Order ticket
            </p>
            {status === 'ready' ? (
              <>
                <p className="mt-1 flex items-baseline gap-2">
                  <span key={order} className="eng-pop font-mono text-5xl font-bold leading-none text-neutral-900 dark:text-white">{order}</span>
                  <span className="text-sm text-neutral-700 dark:text-neutral-300">plate{order === 1 ? '' : 's'} of {sheetLabel}</span>
                </p>
                <p className="mt-2 text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
                  <b className="font-semibold text-neutral-900 dark:text-white">{needed}</b> plate{needed === 1 ? ' carries' : 's carry'} the parts
                  {extra > 0
                    ? <> + <b className="font-semibold text-amber-600 dark:text-amber-400">{extra}</b> more to hold the markup</>
                    : <> · markup sits in the offcuts</>}
                </p>
                {ok && needed <= ok.lowerBound && (
                  <p className="mt-1">
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                      <ShieldCheck size={11} /> fewest possible
                    </span>
                  </p>
                )}
              </>
            ) : (
              <p className="mt-2 max-w-xs text-xs leading-relaxed text-muted-light dark:text-muted">
                {status === 'error' ? (result as { error: string }).error : 'Add a part — the ticket fills in as you type.'}
              </p>
            )}
          </div>
          <div className="grid min-w-[250px] flex-[2] grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Steel needed" value={status === 'ready' ? `${m2(requiredArea)} m²` : '—'} sub={`parts + ${input.allowance}%`} />
            <Stat label="Steel to order" value={status === 'ready' ? `${m2(orderArea)} m²` : '—'} sub={status === 'ready' ? `≈ ${fmt(orderKg)} kg` : sheetLabel} />
            <Stat label="Plate used" value={status === 'ready' ? `${fmt(util * 100, 1)}%` : '—'} meter={util} sub={`${ok?.pieceCount ?? 0} parts`} />
            <Stat label="Left over" value={status === 'ready' ? `${m2(leftArea)} m²` : '—'} sub="after the markup" />
          </div>
        </div>
        {status === 'ready' && (
          <div className="relative mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-400/50 bg-amber-400/10 px-3 py-2 font-mono text-[11px] text-neutral-800 dark:text-neutral-200">
            <span className="font-semibold text-blue-700 dark:text-blue-300">{m2(partArea)} m² of parts</span>
            <span className="opacity-50">+</span>
            <span className="font-semibold text-amber-700 dark:text-amber-300">{input.allowance}% = {m2(markupArea)} m²</span>
            <span className="opacity-50">=</span>
            <span className="font-semibold text-neutral-900 dark:text-white">{m2(requiredArea)} m² needed</span>
            <span className="opacity-50">→</span>
            <span>{order} × {m2(sheetArea)} m² = {m2(orderArea)} m² ordered</span>
          </div>
        )}
      </div>

      {/* ── WORKSPACE ── */}
      <div className="eng-cut-panes mt-4 grid gap-5 lg:grid-cols-[minmax(0,368px)_minmax(0,1fr)]">
        <div className="eng-cut-pane eng-scroll space-y-5 rounded-xl bg-white/45 p-3 dark:bg-neutral-950/45">
          {/* 1 · plate */}
          <Step n={1} title="Plate">
            <label className="block">
              <span className={LABEL}>Sheet size</span>
              <select className={INPUT} value={customSize ? 'custom' : sizeKey}
                onChange={(e) => {
                  if (e.target.value === 'custom') { setCustomSize(true); return; }
                  const [w, h] = e.target.value.split('x').map(Number);
                  setCustomSize(false); patch({ sheetW: w, sheetH: h });
                }}>
                {SHEET_SIZES.map(([w, h]) => <option key={`${w}x${h}`} value={`${w}x${h}`}>{fmt(w)} × {fmt(h)} mm</option>)}
                <option value="custom">Custom…</option>
              </select>
            </label>
            {customSize && (
              <div className="eng-fill mt-2 grid grid-cols-2 gap-2">
                <Num label="Length" unit="mm" value={s.sheetW} onChange={(sheetW) => patch({ sheetW })} />
                <Num label="Width" unit="mm" value={s.sheetH} onChange={(sheetH) => patch({ sheetH })} />
              </div>
            )}
            <div className="mt-2">
              <PickOrCustom label="Thickness" unit="mm" options={PLATE_THICKNESSES} format={(t) => `${t} mm`}
                value={s.thickness} onChange={(thickness) => patch({ thickness })} />
            </div>
          </Step>

          {/* 2 · markup */}
          <Step n={2} title="Markup">
            <span className={LABEL}>Markup on the area you cut</span>
            <div className="flex flex-wrap items-center gap-1">
              {ALLOWANCES.map((a) => (
                <button key={a} type="button" onClick={() => patch({ allowance: a })} aria-pressed={s.allowance === a}
                  className={`rounded-md border px-2 py-1.5 font-mono text-[11px] transition-colors ${
                    s.allowance === a
                      ? 'border-amber-500 bg-amber-400 text-amber-950'
                      : 'border-border text-neutral-700 hover:border-amber-500/70 hover:text-amber-600 dark:text-neutral-300'
                  }`}>{a}%</button>
              ))}
              <div className="relative w-[76px]">
                <input type="number" inputMode="decimal" min={0} step={1} value={s.allowance || ''}
                  aria-label="Custom markup" onChange={(e) => patch({ allowance: num(e.target.value) })}
                  className={`${INPUT} py-1.5 pr-6`} />
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[10px] text-muted-light dark:text-muted">%</span>
              </div>
            </div>
            <p className="mt-2 flex items-start gap-1.5 rounded-md border border-dashed border-amber-500/50 bg-amber-400/10 px-2 py-1.5 text-[11px] leading-relaxed text-neutral-700 dark:text-neutral-300">
              <Percent size={12} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
              {status === 'ready' ? (
                <span>
                  {input.allowance}% of the <b className="font-semibold text-neutral-900 dark:text-white">{m2(partArea)} m²</b> you
                  cut is <b className="font-semibold text-amber-700 dark:text-amber-300">+{m2(markupArea)} m²</b>, so you need{' '}
                  <b className="font-semibold text-neutral-900 dark:text-white">{m2(requiredArea)} m²</b> of plate —{' '}
                  <b className="font-semibold text-accent">{order}</b> plate{order === 1 ? '' : 's'}.
                </span>
              ) : (
                <span>Markup is a percentage of the total area you cut, added on top for cutting mistakes and site changes.</span>
              )}
            </p>
          </Step>

          {/* 3 · parts */}
          <Step n={3} title="Parts you need">
            <div className={`${rowsGrid} px-0.5`}>
              <span /><span className={`${LABEL} mb-0`}>Shape</span><span className={`${LABEL} mb-0`}>Length / Ø</span><span className={`${LABEL} mb-0`}>Width</span><span className={`${LABEL} mb-0`}>Qty</span><span />
            </div>
            <div className="mt-1 space-y-1.5">
              {s.rows.map((r, i) => (
                <div key={r.id} onMouseEnter={() => setHoverRow(r.id)} onMouseLeave={() => setHoverRow(null)}
                  className={`eng-row ${rowsGrid} items-center rounded-md transition-colors ${hoverRow === r.id ? 'bg-accent/10' : ''}`}>
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-blue-600 font-mono text-[10px] text-white">{i + 1}</span>
                  <button type="button"
                    onClick={() => setRow(r.id, r.shape === 'rect' ? { shape: 'circle' } : { shape: 'rect', h: r.h || r.w })}
                    title={r.shape === 'rect' ? 'Rectangle — tap for a circle' : 'Circle — tap for a rectangle'}
                    aria-label={`Part ${i + 1} is a ${r.shape === 'rect' ? 'rectangle' : 'circle'}. Switch shape`}
                    className="grid h-[30px] w-[30px] place-items-center rounded-md border border-border text-blue-600 transition-colors hover:border-accent dark:text-blue-400">
                    {r.shape === 'rect' ? <SquareIcon /> : <CircleIcon />}
                  </button>
                  {r.shape === 'circle' ? (
                    <div className="relative col-span-2">
                      <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 font-mono text-xs text-muted-light dark:text-muted">Ø</span>
                      <input type="number" inputMode="decimal" min={0} aria-label={`Diameter ${i + 1}`} placeholder="Diameter" value={r.w || ''}
                        onFocus={() => setHoverRow(r.id)} onBlur={() => setHoverRow(null)}
                        onChange={(e) => setRow(r.id, { w: num(e.target.value) })}
                        className={`${INPUT} py-1.5 pl-6`} />
                    </div>
                  ) : (['w', 'h'] as const).map((k) => (
                    <input key={k} type="number" inputMode="decimal" min={0} aria-label={`${k === 'w' ? 'Length' : 'Width'} ${i + 1}`} value={r[k] || ''}
                      onFocus={() => setHoverRow(r.id)} onBlur={() => setHoverRow(null)}
                      onChange={(e) => setRow(r.id, { [k]: num(e.target.value) })}
                      className={`${INPUT} py-1.5`} />
                  ))}
                  <Stepper value={r.qty} onChange={(qty) => patch({ rows: s.rows.map((x) => (x.id === r.id ? { ...x, qty } : x)) })} />
                  <button type="button" aria-label={`Remove part ${i + 1}`} onClick={() => patch({ rows: s.rows.filter((x) => x.id !== r.id) })}
                    className="grid h-7 w-7 place-items-center rounded text-muted-light hover:text-red-500 dark:text-muted">
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <button type="button" className={LINK} onClick={() => patch({ rows: [...s.rows, { id: newRowId(), shape: 'rect', w: 0, h: 0, qty: 1 }] })}>
                <Plus size={12} /> Add a part
              </button>
              <span className="font-mono text-[10px] text-muted-light dark:text-muted">{livePieces} pcs · {m2(liveArea)} m²</span>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-muted-light dark:text-muted">
              Circles nest in a Ø × Ø square, and the corners stay as offcut. For an odd shape, enter a square of its longest side.
            </p>
          </Step>
        </div>

        {/* ── NESTING PLAN ── */}
        <div className="eng-cut-pane eng-scroll min-w-0 lg:pl-1">
          <div className="eng-pane-head rounded-lg border border-border bg-panel-light/95 px-3 py-2 backdrop-blur dark:bg-panel/95">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-neutral-900 dark:text-white">
                <Gauge size={12} className="text-accent" /> Nesting plan
              </p>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[10px]">
                <span className="flex items-center gap-1 text-neutral-700 dark:text-neutral-300"><i className="h-2.5 w-2.5 rounded-sm bg-blue-600" />used</span>
                <span className="flex items-center gap-1 text-neutral-700 dark:text-neutral-300"><i className="eng-allow h-2.5 w-2.5 rounded-sm" />markup {input.allowance}%</span>
                <span className="flex items-center gap-1 text-neutral-700 dark:text-neutral-300"><i className="h-2.5 w-2.5 rounded-sm bg-neutral-900 ring-1 ring-neutral-500/40" />torch cut</span>
                <span className="flex items-center gap-1 text-neutral-700 dark:text-neutral-300"><i className="h-2.5 w-2.5 rounded-sm bg-red-500" />left over</span>
                {status === 'ready' && (
                  <button type="button" className={LINK} onClick={() => setReplay((r) => r + 1)}><RefreshCw size={11} /> Replay</button>
                )}
              </div>
            </div>
            <p className="mt-0.5 font-mono text-[10px] text-muted-light dark:text-muted">
              {status === 'ready' ? `${needed} nested plate${needed === 1 ? '' : 's'} · ${order} to order` : 'waiting for parts'}
            </p>
          </div>

          <div className="mt-3 rounded-xl border border-border bg-white/50 p-3 dark:bg-neutral-950/45 md:p-4">
            {status === 'error' ? (
              <ErrorCard msg={(result as { error: string }).error} />
            ) : status === 'empty' ? (
              <p className="py-6 text-center text-sm text-muted-light dark:text-muted">Add a part to start nesting.</p>
            ) : (
              <>
                <div className={`grid gap-4 ${plan.length > 1 ? 'sm:grid-cols-2' : ''}`} key={`${JSON.stringify(input)}-${replay}`}>
                  {plan.slice(0, MAX_SHEETS_SHOWN).map((p, i) => (
                    <PlateView key={i} index={i} plate={p} W={input.sheetW} H={input.sheetH} markup={input.allowance}
                      animate={!reduced} hoverRow={hoverRow} rowNo={rowNo} onHover={setHoverRow} />
                  ))}
                </div>
                {plan.length > MAX_SHEETS_SHOWN && (
                  <p className="mt-2 font-mono text-[11px] text-muted-light dark:text-muted">+ {plan.length - MAX_SHEETS_SHOWN} more plates, same idea</p>
                )}
                {extra > 0 && (
                  <p className="mt-3 rounded-md border border-amber-400/50 bg-amber-400/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                    The {input.allowance}% markup ({m2(markupArea)} m²) is more than the offcut left on the nested plates,
                    so {extra} extra plate{extra === 1 ? '' : 's'} come in.
                  </p>
                )}
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-dashed border-border pt-3 sm:grid-cols-5">
                  <Tally label="Parts" value={`${m2(partArea)} m²`} tone="blue" />
                  <Tally label={`Markup ${input.allowance}%`} value={`${m2(markupArea)} m²`} tone="amber" />
                  <Tally label={`Torch cut ${TORCH} mm`} value={`${m2(kerfArea)} m²`} />
                  <Tally label="Left over" value={`${m2(leftArea)} m²`} tone="red" />
                  <Tally label="Order" value={`${m2(orderArea)} m² · ≈${fmt(orderKg)} kg`} />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// Free steel on a plate after nesting. Each part takes its own size plus half the
// torch cut on every side, so the space between two parts is one full cut.
// The plate is split along every part edge into a grid; uncovered grid cells are free.
type FreeCell = Rect;
type PlateSpace = { cells: FreeCell[]; taken: Rect[]; occArea: number; big: Rect | null; bbox: { x0: number; y0: number; x1: number; y1: number } | null };

function plateSpace(parts: Placed[], W: number, H: number, g: number): PlateSpace {
  const taken: Rect[] = parts.map((p) => {
    const x = Math.max(0, p.x - g / 2), y = Math.max(0, p.y - g / 2);
    return { x, y, w: Math.min(W, p.x + p.w + g / 2) - x, h: Math.min(H, p.y + p.h + g / 2) - y };
  });
  const xs = [...new Set([0, W, ...taken.flatMap((o) => [o.x, o.x + o.w])])].sort((a, b) => a - b);
  const ys = [...new Set([0, H, ...taken.flatMap((o) => [o.y, o.y + o.h])])].sort((a, b) => a - b);
  const nx = xs.length - 1, ny = ys.length - 1;
  const ix = new Map(xs.map((v, i) => [v, i])), iy = new Map(ys.map((v, i) => [v, i]));
  const grid = new Uint8Array(nx * ny);
  for (const o of taken) {
    for (let i = ix.get(o.x)!; i < ix.get(o.x + o.w)!; i++)
      for (let j = iy.get(o.y)!; j < iy.get(o.y + o.h)!; j++) grid[j * nx + i] = 1;
  }
  const cells: FreeCell[] = [];
  let occArea = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = { x: xs[i], y: ys[j], w: xs[i + 1] - xs[i], h: ys[j + 1] - ys[j] };
    if (c.w <= 0 || c.h <= 0) continue;
    if (grid[j * nx + i]) occArea += c.w * c.h; else cells.push(c);
  }

  // the biggest clean offcut: largest empty rectangle made of whole grid cells
  let big: Rect | null = null;
  if (nx * ny <= 6400) {
    let bestA = 0;
    const rowPre = Array.from({ length: ny }, (_, j) => {
      const r = new Uint16Array(nx + 1);
      for (let i = 0; i < nx; i++) r[i + 1] = r[i] + grid[j * nx + i];
      return r;
    });
    for (let i1 = 0; i1 < nx; i1++) for (let i2 = i1 + 1; i2 <= nx; i2++) {
      const w = xs[i2] - xs[i1];
      let start = -1;
      for (let j = 0; j <= ny; j++) {
        const free = j < ny && rowPre[j][i2] - rowPre[j][i1] === 0;
        if (free && start < 0) start = j;
        if (!free && start >= 0) {
          const a = w * (ys[j] - ys[start]);
          if (a > bestA) { bestA = a; big = { x: xs[i1], y: ys[start], w, h: ys[j] - ys[start] }; }
          start = -1;
        }
      }
    }
  } else {
    big = cells.reduce<Rect | null>((m, c) => (!m || c.w * c.h > m.w * m.h ? c : m), null);
  }
  const bbox = taken.length
    ? { x0: Math.min(...taken.map((o) => o.x)), y0: Math.min(...taken.map((o) => o.y)), x1: Math.max(...taken.map((o) => o.x + o.w)), y1: Math.max(...taken.map((o) => o.y + o.h)) }
    : null;
  return { cells, taken, occArea, big, bbox };
}

/**
 * Where the markup goes: the awkward scraps first (smallest pieces, outside the big offcut),
 * then — only if needed — a strip of the big offcut on the side that touches the parts.
 * What is left of the big offcut stays red: a clean, reusable piece.
 */
function placeMarkup(space: PlateSpace, allow: number) {
  const { cells, big, bbox } = space;
  const patches: Rect[] = [];
  let rest = allow;
  const inBig = (c: Rect) => !!big && c.x >= big.x - EPS && c.y >= big.y - EPS && c.x + c.w <= big.x + big.w + EPS && c.y + c.h <= big.y + big.h + EPS;
  const scraps = cells.filter((c) => !inBig(c)).sort((a, b) => a.w * a.h - b.w * b.h);
  for (const c of scraps) {
    if (rest <= 1) break;
    const a = c.w * c.h;
    if (a <= rest) { patches.push(c); rest -= a; }
    else { patches.push({ x: c.x, y: c.y, w: rest / c.h, h: c.h }); rest = 0; }
  }
  let leftRect: Rect | null = big;
  if (rest > 1 && big) {
    if (!bbox || big.x >= bbox.x1 - EPS) {            // offcut to the right of the parts: eat from its left
      const w = Math.min(big.w, rest / big.h);
      patches.push({ x: big.x, y: big.y, w, h: big.h });
      leftRect = { x: big.x + w, y: big.y, w: big.w - w, h: big.h };
    } else if (big.x + big.w <= bbox.x0 + EPS) {      // to the left: eat from its right
      const w = Math.min(big.w, rest / big.h);
      patches.push({ x: big.x + big.w - w, y: big.y, w, h: big.h });
      leftRect = { x: big.x, y: big.y, w: big.w - w, h: big.h };
    } else if (big.y >= bbox.y1 - EPS) {              // below: eat from its top
      const h = Math.min(big.h, rest / big.w);
      patches.push({ x: big.x, y: big.y, w: big.w, h });
      leftRect = { x: big.x, y: big.y + h, w: big.w, h: big.h - h };
    } else {                                          // above: eat from its bottom
      const h = Math.min(big.h, rest / big.w);
      patches.push({ x: big.x, y: big.y + big.h - h, w: big.w, h });
      leftRect = { x: big.x, y: big.y, w: big.w, h: big.h - h };
    }
  }
  return { patches, leftRect };
}

// One plate drawn to scale: parts nested on it (traced by the torch), the torch cuts between
// them in charcoal, the markup in the scraps (amber), and the clean offcut left over (red).
const PlateView: React.FC<{
  index: number; plate: PlanSheet; W: number; H: number; markup: number; animate: boolean;
  hoverRow: string | null; rowNo: (id: string) => number; onHover: (id: string | null) => void;
}> = ({ index, plate, W, H, markup, animate, hoverRow, rowNo, onHover }) => {
  const area = W * H;
  const pct = (a: number) => (a / area) * 100;
  const per = 0.35; // seconds of torch time per part
  const hatch = `plate-hatch-${React.useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const space = useMemo(() => plateSpace(plate.parts, W, H, TORCH), [plate.parts, W, H]);
  const { patches, leftRect } = useMemo(() => placeMarkup(space, plate.allow), [space, plate.allow]);
  const unit = Math.max(W, H);
  return (
    <figure className="eng-bar-in min-w-0" style={{ animationDelay: `${Math.min(index, 10) * 60}ms` }}>
      <svg viewBox={`${-W * 0.01} ${-H * 0.01} ${W * 1.02} ${H * 1.02}`} className="w-full">
        <defs>
          <pattern id={hatch} width={unit * 0.014} height={unit * 0.014} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={unit * 0.006} height={unit * 0.014} fill="rgba(120,53,15,.26)" />
          </pattern>
        </defs>
        {/* red = left over, exactly like the bars */}
        <rect x={0} y={0} width={W} height={H} className="fill-red-500 stroke-neutral-500" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {/* charcoal = steel burnt away by the torch around every part */}
        {space.taken.map((r, k) => {
          const p = plate.parts[k];
          return p?.shape === 'circle'
            ? <circle key={`k${k}`} cx={p.x + p.w / 2} cy={p.y + p.h / 2} r={p.w / 2 + TORCH / 2} className="fill-neutral-900" />
            : <rect key={`k${k}`} x={r.x} y={r.y} width={r.w} height={r.h} className="fill-neutral-900" />;
        })}
        {/* amber = the markup, tucked into the scraps first */}
        <g>
          <title>{`Markup ${markup}% — ${m2(plate.allow)} m² reserved on this plate`}</title>
          {patches.map((r, k) => (
            <rect key={`m${k}`} x={r.x} y={r.y} width={r.w} height={r.h} fill="#fbbf24" />
          ))}
          {patches.map((r, k) => (
            <rect key={`h${k}`} x={r.x} y={r.y} width={r.w} height={r.h} fill={`url(#${hatch})`} />
          ))}
        </g>
        {leftRect && pct(plate.left) > 9 && leftRect.w > unit * 0.18 && leftRect.h > unit * 0.06 && (
          <text x={leftRect.x + leftRect.w / 2} y={leftRect.y + leftRect.h / 2} textAnchor="middle" dominantBaseline="central" fontSize={unit * 0.03}
            className="pointer-events-none fill-white font-mono font-semibold">{m2(plate.left)} m² left</text>
        )}
        {plate.parts.map((p, k) => {
          const d = k * per;
          const anim = animate && k < 80;
          const circle = p.shape === 'circle';
          const cx = p.x + p.w / 2, cy = p.y + p.h / 2, r = p.w / 2;
          const path = circle
            ? `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0`
            : `M ${p.x} ${p.y} h ${p.w} v ${p.h} h ${-p.w} Z`;
          const hot = hoverRow === p.mark;
          const dim = hoverRow && !hot;
          const fs = Math.min(p.w, p.h) * (circle ? 0.24 : 0.3);
          const fill = `${hot ? 'fill-blue-800' : 'fill-blue-600'} ${anim ? 'eng-fill' : ''}`;
          const fillStyle = anim ? { animationDelay: `${d + per}s` } : undefined;
          return (
            <g key={k} onMouseEnter={() => onHover(p.mark)} onMouseLeave={() => onHover(null)} opacity={dim ? 0.4 : 1}>
              <title>{circle
                ? `Part ${rowNo(p.mark)} — Ø ${fmt(p.w)} mm (nested in a ${fmt(p.w)} mm square)`
                : `Part ${rowNo(p.mark)} — ${fmt(p.rotated ? p.h : p.w)} × ${fmt(p.rotated ? p.w : p.h)} mm${p.rotated ? ' (turned)' : ''}`}</title>
              {circle ? (
                <>
                  {/* the square it nests in: the corners are offcut */}
                  <rect x={p.x} y={p.y} width={p.w} height={p.h} fill="none" stroke="rgba(255,255,255,.55)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
                  <circle cx={cx} cy={cy} r={r} className={fill} style={fillStyle} />
                </>
              ) : (
                <rect x={p.x} y={p.y} width={p.w} height={p.h} className={fill} style={fillStyle} />
              )}
              <path d={path} fill="none" stroke="#171717" strokeWidth={1.6} vectorEffect="non-scaling-stroke"
                pathLength={1} className={anim ? 'eng-draw' : ''} style={anim ? { animationDelay: `${d}s`, animationDuration: `${per}s` } : undefined} />
              {fs > Math.max(W, H) * 0.02 && (
                <text x={p.x + p.w / 2} y={p.y + p.h / 2} fontSize={Math.min(fs, Math.max(W, H) * 0.04)} textAnchor="middle"
                  dominantBaseline="central" className={`pointer-events-none fill-white font-mono ${anim ? 'eng-fill' : ''}`} style={anim ? { animationDelay: `${d + per}s` } : undefined}>
                  {rowNo(p.mark)}
                </text>
              )}
              {anim && (
                <circle r={Math.max(W, H) * 0.008} className="fill-orange-300" opacity={0}>
                  <animateMotion path={path} begin={`${d}s`} dur={`${per}s`} fill="remove" />
                  <animate attributeName="opacity" values="1;1" begin={`${d}s`} dur={`${per}s`} fill="remove" />
                </circle>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex justify-between font-mono text-[10px] text-muted-light dark:text-muted">
        <span>PLATE {String(index + 1).padStart(2, '0')} · {plate.parts.length} part{plate.parts.length === 1 ? '' : 's'}</span>
        <span>{fmt(pct(plate.used), 1)}% used · {m2(plate.left)} m² left</span>
      </figcaption>
    </figure>
  );
};

// ═════════════════════════ SHARED UI ════════════════════════
const Stat: React.FC<{ label: string; value: string; sub?: string; meter?: number }> = ({ label, value, sub, meter }) => (
  <div className="rounded-lg border border-border p-3">
    <p className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted">{label}</p>
    <p className="mt-1 font-mono text-lg font-semibold text-neutral-900 dark:text-white">{value}</p>
    {meter !== undefined && (
      <div className="mt-1.5 h-1 overflow-hidden rounded bg-neutral-300/50 dark:bg-neutral-700/60">
        <div className="eng-meter h-full rounded bg-accent" style={{ width: `${Math.min(100, meter * 100)}%` }} />
      </div>
    )}
    {sub && <p className="mt-1 font-mono text-[10px] text-muted-light dark:text-muted">{sub}</p>}
  </div>
);

const Num: React.FC<{ label: string; unit: string; value: number; step?: number; onChange: (n: number) => void }> = ({ label, unit, value, step = 1, onChange }) => (
  <label className="block min-w-0">
    <span className={LABEL}>{label}</span>
    <div className="relative">
      <input type="number" inputMode="decimal" min={0} step={step} value={Number.isFinite(value) ? value : ''}
        onChange={(e) => onChange(num(e.target.value))} className={`${INPUT} pr-10`} />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[10px] text-muted-light dark:text-muted">{unit}</span>
    </div>
  </label>
);

const ErrorCard: React.FC<{ msg: string }> = ({ msg }) => (
  <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-4 font-mono text-xs text-red-600 dark:text-red-400">⚠ {msg}</div>
);

const num = (v: string) => { const n = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) && n >= 0 ? n : 0; };

// ═════════════════════════════════════════════════════════════
// CAREER.dwg — "Now on the yard"
// What I do now, typed out line by line. Every line drops a real steel
// section into a night-shift fabrication yard:
//   • rigid-body physics (Rapier) at true scale, real masses from the section tables
//   • every clang is synthesised from that member's own bending modes
//     (free–free Euler–Bernoulli beam: f = (βL)² / 2πL² · √(EI/ρA)) — no audio files
//   • dust off the dunnage, sparks on steel-on-steel, camera shake by mass
// ═════════════════════════════════════════════════════════════
type Finish = 'mill' | 'primer' | 'galv' | 'yellow' | 'coated';
type YardKind = ProfileKind | 'plate'; // plate: h = thickness, b = width
type YardDrop = { kind: YardKind; dims: Dims; length: number; finish: Finish; label: string };
const yardArea = (k: YardKind, d: Dims) => (k === 'plate' ? d.b * d.h : sectionArea(k, d));
const PLATE_ICON = 'M3 10h18v4H3Z';
const yardIcon = (k: YardKind) => (k === 'plate' ? PLATE_ICON : PROFILE_PATHS[k]);
type Spawned = YardDrop & { id: number; pos: [number, number, number]; rot: [number, number, number]; spin: [number, number, number] };

const FINISHES: Record<Finish, { color: string; metalness: number; roughness: number }> = {
  mill:   { color: '#7f868e', metalness: 0.92, roughness: 0.36 },
  primer: { color: '#8c2f1c', metalness: 0.2,  roughness: 0.62 },
  galv:   { color: '#c3c9cf', metalness: 1,    roughness: 0.26 },
  yellow: { color: '#f2b21b', metalness: 0.18, roughness: 0.42 },
  coated: { color: '#dadde0', metalness: 0.12, roughness: 0.38 },
};

// ── edit this block to update the drawing ─────────────────────
const NOW_JOB: { period: string; role: string; org: string; where: string; duties: { text: string; drop: YardDrop[] }[] } = {
  period: 'FEB 2026 — PRESENT',
  role: 'Project Engineer Trainee',
  org: 'GTP Global Resources',
  where: 'Port Harcourt · Nigeria',
  duties: [
    { text: 'Review of piping and structural drawings.',
      drop: [{ kind: 'pipe', dims: { h: 219.1, b: 219.1, t: 8.18 }, length: 4.2, finish: 'coated', label: '8" SCH 40 pipe' }] },
    { text: 'Dimension control for fabrication and installation',
      drop: [{ kind: 'beam', dims: { h: 251, b: 146, t: 8.6 }, length: 4.6, finish: 'mill', label: 'UB 254×146×31' }] },
    { text: 'Supervised fabrication and installation',
      drop: [{ kind: 'channel', dims: { h: 200, b: 75, t: 11.5 }, length: 3.8, finish: 'primer', label: 'UPN 200 channel' }] },
    { text: 'Monitored blasting and painting',
      drop: [{ kind: 'shs', dims: { h: 150, b: 150, t: 6 }, length: 3.4, finish: 'yellow', label: 'SHS 150×150×6' }] },
    { text: 'Exposed to NDT (MPI, DPI, P&P and RT)',
      drop: [{ kind: 'angle', dims: { h: 100, b: 100, t: 10 }, length: 3.2, finish: 'galv', label: 'L 100×100×10' }] },
    { text: 'Prepared BOM take-offs and material calculations.',
      drop: [{ kind: 'plate', dims: { h: 12, b: 1000, t: 12 }, length: 2.4, finish: 'mill', label: '12 mm plate' }] },
    { text: 'Handled technical documentation and reporting',
      drop: [{ kind: 'rod', dims: { h: 32, b: 32, t: 0 }, length: 3, finish: 'mill', label: 'Ø32 rod' }] },
  ],
};
// ──────────────────────────────────────────────────────────────

const memberKg = (m: YardDrop) => (yardArea(m.kind, m.dims) * STEEL_DENSITY / 1e6) * m.length;

/** Strong-axis second moment of area, mm⁴ (same idealised geometry as the drawing). */
function secondMoment(kind: YardKind, d: Dims) {
  const h = d.h, b = d.b, t = Math.max(d.t, 0.5), tw = Math.max(t * 0.65, 0.4);
  switch (kind) {
    case 'plate': return (b * h ** 3) / 12;
    case 'beam':
    case 'channel': return (b * h ** 3 - (b - tw) * (h - 2 * t) ** 3) / 12;
    case 'shs': return (b * h ** 3 - (b - 2 * t) * (h - 2 * t) ** 3) / 12;
    case 'pipe': return (Math.PI / 64) * (h ** 4 - Math.max(0, h - 2 * t) ** 4);
    case 'rod': return (Math.PI / 64) * h ** 4;
    case 'angle': {
      const A = t * (h + b - t);
      const c = (t * h * h / 2 + (b - t) * t * t / 2) / A;
      return t * h ** 3 / 3 + (b - t) * t ** 3 / 3 - A * c * c;
    }
    default: return 1;
  }
}

type Mode = { f: number; a: number; tau: number };
type Tone = { modes: Mode[]; loud: number };

/** The member's own ring: free–free bending modes + shell/plate brightness. */
function steelTone(m: YardDrop): Tone {
  const A = yardArea(m.kind, m.dims) * 1e-6;
  const I = secondMoment(m.kind, m.dims) * 1e-12;
  const c = Math.sqrt((210e9 * I) / (STEEL_DENSITY * A));
  const L = m.length;
  const hollow = m.kind === 'pipe' || m.kind === 'shs';
  const modes: Mode[] = [];
  for (let n = 1; n <= 18 && modes.length < 12; n++) {
    const bl = n === 1 ? 4.73 : n === 2 ? 7.8532 : n === 3 ? 10.9956 : ((2 * n + 1) * Math.PI) / 2;
    const f = ((bl * bl) / (2 * Math.PI * L * L)) * c;
    if (f < 38) continue;
    if (f > 9000) break;
    modes.push({ f, a: 1 / Math.pow(modes.length + 1, 0.7), tau: Math.min(2.8, Math.max(0.08, (hollow ? 2.3 : 1.5) * Math.sqrt(160 / f))) });
  }
  if (m.kind === 'pipe') {
    // ring frequency of the shell: f = c_L / πD
    const fr = 5100 / (Math.PI * (m.dims.h / 1000));
    modes.push({ f: fr, a: 0.32, tau: 0.35 }, { f: fr * 1.41, a: 0.18, tau: 0.22 });
  } else if (m.kind !== 'rod') {
    // flange / wall plates chattering
    const base = 1800 + 9000 * (Math.max(m.dims.t, 3) / Math.max(m.dims.b, m.dims.h));
    modes.push({ f: base, a: 0.22, tau: 0.14 }, { f: base * 1.73, a: 0.14, tau: 0.1 }, { f: base * 2.61, a: 0.08, tau: 0.07 });
  }
  return { modes, loud: Math.min(1.5, Math.max(0.45, Math.pow(memberKg(m) / 120, 0.35))) };
}

/** Web Audio engine. Browsers keep sound locked until the first tap, so unlock() runs on any touch. */
class YardAudio {
  ctx: AudioContext | null = null;
  muted = false;
  private out: GainNode | null = null;
  private wet: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private voices = 0;

  private ensure() {
    if (this.ctx || typeof window === 'undefined') return this.ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.25;
    comp.connect(ctx.destination);
    this.out = ctx.createGain(); this.out.gain.value = 0.85; this.out.connect(comp);
    // the shed: a short, diffuse tail
    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 1.9);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.4);
    }
    conv.buffer = ir;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.3;
    this.wet.connect(conv); conv.connect(this.out);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.ctx = ctx;
    return ctx;
  }

  unlock() {
    const c = this.ensure();
    if (c && c.state === 'suspended') void c.resume();
  }

  close() { void this.ctx?.close(); this.ctx = null; }

  private ready() { return !!this.ctx && this.ctx.state === 'running' && !this.muted && !!this.out && !!this.noise; }

  /** Quiet arc-welding crackle: filtered noise with a ragged, popping envelope. */
  crackle(dur: number, pan: number) {
    if (!this.ready()) return;
    const ctx = this.ctx!, now = ctx.currentTime + 0.01;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.9;
    const g = ctx.createGain(); const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
    g.gain.setValueAtTime(0, now);
    for (let t = 0; t < dur; t += 0.025 + Math.random() * 0.04) {
      g.gain.setValueAtTime(Math.random() < 0.15 ? 0.07 : 0.012 + Math.random() * 0.025, now + t);
    }
    g.gain.setValueAtTime(0.0001, now + dur);
    src.connect(bp); bp.connect(g); g.connect(p); p.connect(this.out!);
    src.start(now); src.stop(now + dur + 0.05);
    src.onended = () => { src.disconnect(); bp.disconnect(); g.disconnect(); p.disconnect(); };
  }

  /** Soft spray-gun hiss. */
  hiss(dur: number, pan: number) {
    if (!this.ready()) return;
    const ctx = this.ctx!, now = ctx.currentTime + 0.01;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 4500;
    const g = ctx.createGain(); const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.018, now + 0.15);
    g.gain.setValueAtTime(0.018, now + Math.max(0.2, dur - 0.2));
    g.gain.linearRampToValueAtTime(0, now + dur);
    src.connect(hp); hp.connect(g); g.connect(p); p.connect(this.out!);
    src.start(now); src.stop(now + dur + 0.05);
    src.onended = () => { src.disconnect(); hp.disconnect(); g.disconnect(); p.disconnect(); };
  }

  strike(tone: Tone, intensity: number, pan: number, o: { thud: boolean; metal: boolean }) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.muted || !this.out || !this.wet) return;
    const now = ctx.currentTime + 0.004;
    const level = Math.pow(intensity, 1.25) * tone.loud;
    const bus = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    bus.connect(panner); panner.connect(this.out); panner.connect(this.wet);

    const voice = (o2: AudioScheduledSourceNode, g: GainNode, end: number) => {
      this.voices++;
      o2.start(now); o2.stop(end);
      o2.onended = () => { this.voices--; o2.disconnect(); g.disconnect(); };
    };

    // tonal ring — the struck position excites each mode differently, so jitter the amplitudes
    tone.modes.forEach((md, i) => {
      if (this.voices > 170) return;
      const pairs = i < 4 ? [1, 1.0045] : [1]; // slight split → metallic beating
      pairs.forEach((detune, k) => {
        const osc = ctx.createOscillator();
        osc.frequency.value = md.f * detune * (1 + (Math.random() - 0.5) * 0.008);
        const g = ctx.createGain();
        const a = level * md.a * (0.5 + Math.random() * 0.7) * (k ? 0.45 : 1) * 0.2;
        const tau = md.tau * (0.55 + intensity * 0.6);
        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(a, now + 0.0012);
        g.gain.exponentialRampToValueAtTime(0.0001, now + tau);
        osc.connect(g); g.connect(bus);
        voice(osc, g, now + tau + 0.05);
      });
    });

    // contact transient
    if (this.noise) {
      const src = ctx.createBufferSource(); src.buffer = this.noise;
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.value = o.metal ? 3400 : 1600; bp.Q.value = 0.8;
      const g = ctx.createGain();
      const d = o.metal ? 0.055 : 0.03;
      g.gain.setValueAtTime(level * 0.55, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + d);
      src.connect(bp); bp.connect(g); g.connect(bus);
      voice(src, g, now + d + 0.02);
    }

    // body thud into the dunnage / slab
    if (o.thud) {
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(98, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.18);
      const g = ctx.createGain();
      g.gain.setValueAtTime(level * 0.95, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      osc.connect(g); g.connect(bus);
      voice(osc, g, now + 0.25);
      if (this.noise) {
        const src = ctx.createBufferSource(); src.buffer = this.noise;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(level * 0.6, now);
        g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        src.connect(lp); lp.connect(g2); g2.connect(bus);
        voice(src, g2, now + 0.16);
      }
    }
    setTimeout(() => { bus.disconnect(); panner.disconnect(); }, 3600);
  }
}

// ── 3D geometry from the same section dimensions the CUT tool uses ──
function profileShape(kind: YardKind, d: Dims) {
  const h = d.h / 1000, b = d.b / 1000, t = Math.max(d.t, 0.5) / 1000, tw = Math.max(t * 0.65, 0.0004);
  const s = new THREE.Shape();
  const poly = (pts: [number, number][]) => {
    s.moveTo(pts[0][0], pts[0][1]);
    pts.slice(1).forEach(([x, y]) => s.lineTo(x, y));
    s.closePath();
  };
  const x = b / 2, y = h / 2;
  if (kind === 'plate') {
    poly([[-x, -y], [x, -y], [x, y], [-x, y]]);
  } else if (kind === 'beam') {
    const w = tw / 2;
    poly([[-x, -y], [x, -y], [x, -y + t], [w, -y + t], [w, y - t], [x, y - t], [x, y], [-x, y], [-x, y - t], [-w, y - t], [-w, -y + t], [-x, -y + t]]);
  } else if (kind === 'channel') {
    poly([[-x, -y], [x, -y], [x, -y + t], [-x + tw, -y + t], [-x + tw, y - t], [x, y - t], [x, y], [-x, y]]);
  } else if (kind === 'angle') {
    poly([[-x, -y], [x, -y], [x, -y + t], [-x + t, -y + t], [-x + t, y], [-x, y]]);
  } else if (kind === 'shs') {
    poly([[-x, -y], [x, -y], [x, y], [-x, y]]);
    const hole = new THREE.Path();
    hole.moveTo(-x + t, -y + t); hole.lineTo(-x + t, y - t); hole.lineTo(x - t, y - t); hole.lineTo(x - t, -y + t); hole.closePath();
    s.holes.push(hole);
  } else {
    s.absarc(0, 0, h / 2, 0, Math.PI * 2, false);
    if (kind === 'pipe') {
      const hole = new THREE.Path();
      hole.absarc(0, 0, Math.max(h / 2 - t, 0.001), 0, Math.PI * 2, true);
      s.holes.push(hole);
    }
  }
  return s;
}

function memberGeometry(m: YardDrop) {
  const round = m.kind === 'pipe' || m.kind === 'rod';
  const g = new THREE.ExtrudeGeometry(profileShape(m.kind, m.dims), {
    depth: m.length, steps: 1, curveSegments: round ? 36 : 4,
    bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.0015, bevelSegments: 1,
  });
  g.translate(0, 0, -m.length / 2);
  g.rotateY(Math.PI / 2); // long axis along X
  return g;
}

// ── particles: dust off the timber, sparks off steel ──
class ParticlePool {
  pos: Float32Array; vel: Float32Array; life: Float32Array; max: Float32Array;
  alpha: Float32Array; size: Float32Array; base: Float32Array; private i = 0;
  n: number;
  constructor(n: number) {
    this.n = n;
    this.pos = new Float32Array(n * 3).fill(-50);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1);
    this.alpha = new Float32Array(n); this.size = new Float32Array(n); this.base = new Float32Array(n);
  }
  spawn(x: number, y: number, z: number, count: number, speed: number, up: number, life: number, spread = 0.45) {
    for (let k = 0; k < count; k++) {
      const i = (this.i = (this.i + 1) % this.n);
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.9);
      this.pos.set([x + (Math.random() - 0.5) * spread, y, z + (Math.random() - 0.5) * spread], i * 3);
      this.vel.set([Math.cos(a) * s, up * (0.35 + Math.random()), Math.sin(a) * s], i * 3);
      this.life[i] = this.max[i] = life * (0.5 + Math.random() * 0.8);
      this.base[i] = 0.6 + Math.random() * 0.8;
    }
  }
}

const P_VERT = `
attribute float alpha; attribute float psize; uniform float uScale; uniform float uBoost; varying float vA;
void main() {
  vA = alpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = psize * uScale * uBoost / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const P_FRAG = `
uniform vec3 uColor; uniform float uHot; varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  vec3 c = mix(uColor, vec3(1.0, 0.96, 0.82), uHot * smoothstep(0.32, 0.0, d));
  gl_FragColor = vec4(c, vA * smoothstep(0.5, 0.05, d));
}`;

const Particles: React.FC<{ pool: ParticlePool; type: 'dust' | 'spark'; color: string }> = ({ pool, type, color }) => {
  const spark = type === 'spark';
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pool.pos, 3));
    g.setAttribute('alpha', new THREE.BufferAttribute(pool.alpha, 1));
    g.setAttribute('psize', new THREE.BufferAttribute(pool.size, 1));
    return g;
  }, [pool]);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uHot: { value: spark ? 1 : 0 }, uScale: { value: 600 }, uBoost: { value: 1 } },
    vertexShader: P_VERT, fragmentShader: P_FRAG, transparent: true, depthWrite: false,
    blending: spark ? THREE.AdditiveBlending : THREE.NormalBlending,
  }), [spark]);
  useEffect(() => { mat.uniforms.uColor.value.set(color); }, [mat, color]);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);

  useFrame((state, raw) => {
    const dt = Math.min(raw, 0.05);
    const cam = state.camera as THREE.PerspectiveCamera;
    mat.uniforms.uScale.value = (state.size.height * state.viewport.dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)));
    mat.uniforms.uBoost.value = pullBack(state.size.width / state.size.height);
    const g = spark ? 9.8 : -0.08, drag = Math.exp(-(spark ? 0.4 : 2.4) * dt);
    let dirty = false;
    for (let i = 0; i < pool.n; i++) {
      if (pool.life[i] <= 0) { if (pool.alpha[i]) { pool.alpha[i] = 0; dirty = true; } continue; }
      dirty = true;
      pool.life[i] -= dt;
      const k = Math.max(0, pool.life[i] / pool.max[i]);
      const j = i * 3;
      pool.vel[j + 1] -= g * dt;
      pool.vel[j] *= drag; pool.vel[j + 1] *= drag; pool.vel[j + 2] *= drag;
      pool.pos[j] += pool.vel[j] * dt; pool.pos[j + 1] += pool.vel[j + 1] * dt; pool.pos[j + 2] += pool.vel[j + 2] * dt;
      if (pool.pos[j + 1] < 0.02) { pool.pos[j + 1] = 0.02; pool.vel[j + 1] *= -0.3; pool.vel[j] *= 0.6; pool.vel[j + 2] *= 0.6; }
      pool.alpha[i] = spark ? k : 0.4 * Math.pow(k, 1.4);
      pool.size[i] = spark ? pool.base[i] * 0.04 : pool.base[i] * (0.16 + (1 - k) * 0.6);
    }
    if (dirty) {
      geo.attributes.position.needsUpdate = true;
      geo.attributes.alpha.needsUpdate = true;
      geo.attributes.psize.needsUpdate = true;
    }
  });
  return <points geometry={geo} material={mat} frustumCulled={false} />;
};

type MemberData = { steel: true; speed: number; tone: Tone };
type Impact = { x: number; y: number; z: number; intensity: number; tone: Tone; otherTone?: Tone; steelOther: boolean; kg: number };
type YardApi = { impact: (i: Impact) => void; unlock: () => void };

const SteelMember = React.memo(({ m, yard }: { m: Spawned; yard: YardApi }) => {
  const rb = useRef<RapierRigidBody>(null);
  const geo = useMemo(() => memberGeometry(m), [m]);
  const kg = useMemo(() => memberKg(m), [m]);
  const data = useRef<MemberData>({ steel: true, speed: 0, tone: steelTone(m) });
  const last = useRef(0);
  const [hover, setHover] = useState(false);
  const f = FINISHES[m.finish];
  useEffect(() => () => geo.dispose(), [geo]);

  // remember how fast we were going *before* the contact resolves
  useFrame(() => {
    const b = rb.current;
    if (!b) return;
    if (b.userData !== data.current) b.userData = data.current;
    const v = b.linvel(), w = b.angvel();
    data.current.speed = Math.hypot(v.x, v.y, v.z) + Math.hypot(w.x, w.y, w.z) * m.length * 0.3;
  });

  const onHit = (p: CollisionEnterPayload) => {
    const self = rb.current;
    if (!self) return;
    const other = p.other.rigidBody;
    const od = other?.userData as MemberData | undefined;
    const steelOther = !!od?.steel;
    if (steelOther && other && other.handle < self.handle) return; // one sound per pair
    const now = performance.now();
    if (now - last.current < 55) return;
    const speed = data.current.speed + (steelOther && od ? od.speed * 0.6 : 0);
    const intensity = Math.min(1, Math.max(0, (speed - 0.3) / 7));
    if (intensity < 0.015) return;
    last.current = now;
    const t = self.translation();
    yard.impact({ x: t.x, y: t.y, z: t.z, intensity, tone: data.current.tone, otherTone: od?.tone, steelOther, kg });
  };

  const toss = () => {
    yard.unlock();
    const b = rb.current;
    if (!b) return;
    const mass = b.mass(), r = Math.random;
    b.wakeUp();
    b.applyImpulse({ x: (r() - 0.5) * mass * 2.2, y: mass * (4 + r() * 1.6), z: (r() - 0.5) * mass * 1.2 }, true);
    b.applyTorqueImpulse({ x: (r() - 0.5) * mass * 0.02, y: (r() - 0.5) * mass * 0.5, z: (r() - 0.5) * mass * 0.9 }, true);
  };

  return (
    <RigidBody
      ref={rb} colliders="hull" mass={kg} friction={0.75} restitution={0.12} ccd
      linearDamping={0.05} angularDamping={0.3}
      position={m.pos} rotation={m.rot} angularVelocity={m.spin} linearVelocity={[0, -1, 0]}
      onCollisionEnter={onHit}
    >
      <mesh
        geometry={geo} castShadow receiveShadow
        onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'grab'; }}
        onPointerOut={() => { setHover(false); document.body.style.cursor = ''; }}
        onClick={(e) => { e.stopPropagation(); toss(); }}
      >
        <meshStandardMaterial color={f.color} metalness={f.metalness} roughness={f.roughness}
          emissive="#ff7a1a" emissiveIntensity={hover ? 0.28 : 0} envMapIntensity={1.15} />
      </mesh>
      {hover && (
        <Html center position={[0, 0.32, 0]} style={{ pointerEvents: 'none' }} zIndexRange={[20, 0]}>
          <div className="whitespace-nowrap rounded border border-amber-400/50 bg-neutral-950/90 px-2 py-1 font-mono text-[10px] text-amber-200 shadow-lg">
            {m.label} · {m.length} m · {fmt(kg)} kg
          </div>
        </Html>
      )}
    </RigidBody>
  );
});

// ── scene theme: night shift in dark mode, overcast day in light mode ──
type SceneTheme = {
  bg: string; ground: string; cell: string; section: string; lane: string; dust: string;
  ambient: number; key: string; keyI: number; fill: string; fillI: number; lamp: string; cone: boolean; env: number;
};
const SCENES: Record<'night' | 'day', SceneTheme> = {
  night: {
    bg: '#090b0e', ground: '#14171b', cell: '#20252b', section: '#24508f', lane: '#f2b21b', dust: '#9c8c76',
    ambient: 0.12, key: '#ffbf73', keyI: 2.7, fill: '#8fb6ff', fillI: 0.4, lamp: '#ffd08a', cone: true, env: 1,
  },
  day: {
    bg: '#e6e9ed', ground: '#c3c7cc', cell: '#adb3ba', section: '#6b95d6', lane: '#e3a400', dust: '#7d6f5c',
    ambient: 0.6, key: '#fff3e2', keyI: 2.6, fill: '#d6e4ff', fillI: 0.7, lamp: '#d9d4c8', cone: false, env: 1.4,
  },
};

/** Follows whatever dark-mode strategy the site uses (class, data-attr or media) via a Tailwind probe. */
function useDarkMode() {
  const probe = useRef<HTMLSpanElement>(null);
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => { if (probe.current) setDark(getComputedStyle(probe.current).display !== 'none'); };
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    mo.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', read);
    return () => { mo.disconnect(); mq.removeEventListener('change', read); };
  }, []);
  const Probe = useMemo(() => () => <span ref={probe} aria-hidden className="hidden dark:inline" />, []);
  return [dark, Probe] as const;
}

type CalcTool = 'cut' | 'nest';

// The camera stays on the career pile. (The length rack and plate stack still sit off to the sides.)
const SHOT: { pos: [number, number, number]; look: [number, number, number]; sway: number } =
  { pos: [5.0, 3.2, 6.4], look: [0, 0.35, 0], sway: 0.8 };

/** Narrow (portrait) screens: shorter members and a tighter pen so every drop stays in frame. */
const NARROW_W = 640;
const NARROW_MAX_LEN = 2.4; // m
/** Desktop only: where the steel pile sits (m). Left and toward the camera, clear of the crew. */
const PILE_OFFSET_WIDE: [number, number, number] = [-0.3, 0, 1.0];
const NO_OFFSET: [number, number, number] = [0, 0, 0];
const pileOffset = (width: number) => (width >= 1024 ? PILE_OFFSET_WIDE : NO_OFFSET);
/** Under 1024 px the job text sits on top, so the camera rises: text, then the work zones, then the pile. */
const CAMERA_LIFT = 1.4;

const FOG_NEAR = 13, FOG_FAR = 31; // m, at desktop distance
/** How far the camera pulls back on narrow screens (1 on desktop). Fog and particle size scale with it. */
const pullBack = (aspect: number) => (aspect < 1.6 ? 1 + (1.6 - aspect) * 0.8 : 1);

/** Slow drift, pointer parallax, and a kick on every heavy landing. */
const CameraRig: React.FC<{ shake: React.MutableRefObject<number> }> = ({ shake }) => {
  const pos = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(0, 0.3, 0), []);
  const lookT = useMemo(() => new THREE.Vector3(), []);
  useFrame((state, raw) => {
    const dt = Math.min(raw, 0.05);
    const t = state.clock.elapsedTime;
    const shot = SHOT;
    const aspect = state.size.width / state.size.height;
    const k = pullBack(aspect); // pull back on narrow screens
    const fog = state.scene.fog as THREE.Fog | null;
    if (fog) { fog.near = FOG_NEAR * k; fog.far = FOG_FAR * k; }
    // wide: the job types on the right, so slide the pile left. narrow: text is on top, so drop the pile lower
    const wide = state.size.width >= 1024;
    const shiftX = wide ? 1.7 : 0;
    const shiftY = wide ? 0 : 0.45 + Math.max(0, 1 - aspect) * 0.8 + CAMERA_LIFT;
    lookT.set(shot.look[0] + shiftX, shot.look[1] + shiftY, shot.look[2]);
    pos.set(
      lookT.x + (shot.pos[0] - shot.look[0]) * k + Math.sin(t * 0.11) * shot.sway + state.pointer.x * 0.6,
      lookT.y + (shot.pos[1] - shot.look[1]) * k + state.pointer.y * 0.3,
      lookT.z + (shot.pos[2] - shot.look[2]) * k + Math.cos(t * 0.11) * shot.sway * 0.5,
    );
    const ease = 1 - Math.exp(-dt * 1.8);
    const cam = state.camera;
    cam.position.lerp(pos, ease);
    look.lerp(lookT, ease);
    const s = shake.current;
    if (s > 0.0005) {
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      shake.current *= Math.exp(-dt * 9);
    }
    cam.lookAt(look);
  });
  return null;
};

// ── a busy yard: hot work (pipe welding, fit-up) behind a curtain from cold work (blasting, painting) ──
type V3t = [number, number, number];
type Arc = { pos: THREE.Vector3; level: number };

let glowTex: THREE.Texture | null = null;
const getGlow = () => {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.22, 'rgba(180,220,255,.65)');
  gr.addColorStop(1, 'rgba(120,180,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
};

const standMat = { color: '#2f6fd6', metalness: 0.4, roughness: 0.5 };

/** A low steel fit-up table. */
const Table: React.FC<{ w: number; d: number; h?: number }> = ({ w, d, h = 0.45 }) => (
  <group>
    <mesh position={[0, h, 0]} castShadow receiveShadow><boxGeometry args={[w, 0.05, d]} /><meshStandardMaterial {...standMat} /></mesh>
    {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
      <mesh key={i} position={[sx * (w / 2 - 0.06), h / 2, sz * (d / 2 - 0.06)]} castShadow>
        <boxGeometry args={[0.06, h, 0.06]} /><meshStandardMaterial {...standMat} />
      </mesh>
    ))}
  </group>
);

// ── the crew: low-poly people built from boxes, posed every frame by the bay they work in ──
// Each figure stands at its own origin, facing +z. Arm = [shoulder pitch forward, shoulder roll
// inward, elbow bend], in radians; the angles were solved so each tool tip reaches its work.
type Arm = [number, number, number];
type Pose = { hip: number; lean: number; head: number; headYaw: number; visor: number; armR: Arm; armL: Arm; stride: number; strideAmp: number; x: number };
type Gear = 'welder' | 'blaster' | 'painter';
const makePose = (p: Partial<Pose> = {}): Pose => ({
  hip: 0.92, lean: 0.1, head: 0, headYaw: 0, visor: 0, armR: [0, 0, 0.3], armL: [0, 0, 0.3], stride: 0, strideAmp: 0, x: 0,
  ...p,
});
const setArm = (a: Arm, b: Arm) => { a[0] = b[0]; a[1] = b[1]; a[2] = b[2]; };
const LEG = 0.9; // thigh + shin, m

const Worker: React.FC<{
  pose: React.MutableRefObject<Pose>; suit: string; gear: Gear; tool: React.ReactNode;
  lens?: React.Ref<THREE.MeshStandardMaterial>;
}> = ({ pose, suit, gear, tool, lens }) => {
  const root = useRef<THREE.Group>(null);
  const hips = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const visor = useRef<THREE.Group>(null);
  const thighR = useRef<THREE.Group>(null), thighL = useRef<THREE.Group>(null);
  const shinR = useRef<THREE.Group>(null), shinL = useRef<THREE.Group>(null);
  const shR = useRef<THREE.Group>(null), shL = useRef<THREE.Group>(null);
  const elR = useRef<THREE.Group>(null), elL = useRef<THREE.Group>(null);
  const cur = useRef<Pose>(makePose({ ...pose.current, armR: [...pose.current.armR] as Arm, armL: [...pose.current.armL] as Arm }));

  const m = useMemo(() => ({
    suit: new THREE.MeshStandardMaterial({ color: suit, roughness: 0.85 }),
    skin: new THREE.MeshStandardMaterial({ color: '#7a4a2e', roughness: 0.7 }),
    boot: new THREE.MeshStandardMaterial({ color: '#1c1917', roughness: 0.8 }),
    glove: new THREE.MeshStandardMaterial({ color: '#5b3a24', roughness: 0.9 }),
    dark: new THREE.MeshStandardMaterial({ color: '#23272e', roughness: 0.45, metalness: 0.3 }),
    hood: new THREE.MeshStandardMaterial({ color: '#cfc4a8', roughness: 0.95 }),
    hat: new THREE.MeshStandardMaterial({ color: '#f5f5f4', roughness: 0.4 }),
  }), [suit]);
  useEffect(() => () => Object.values(m).forEach((x) => x.dispose()), [m]);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const p = pose.current, c = cur.current;
    const k = 1 - Math.exp(-dt * 7), kv = 1 - Math.exp(-dt * 16);
    c.hip += (p.hip - c.hip) * k; c.lean += (p.lean - c.lean) * k;
    c.head += (p.head - c.head) * kv; c.headYaw += (p.headYaw - c.headYaw) * k;
    c.visor += (p.visor - c.visor) * kv; c.x += (p.x - c.x) * Math.min(1, k * 3);
    c.strideAmp += (p.strideAmp - c.strideAmp) * k; c.stride = p.stride;
    for (let i = 0; i < 3; i++) { c.armR[i] += (p.armR[i] - c.armR[i]) * k; c.armL[i] += (p.armL[i] - c.armL[i]) * k; }

    // legs: two-link IK keeps the boots on the ground; the knees go forward as the hips drop
    const a = Math.acos(Math.min(1, c.hip / LEG));
    const sw = Math.sin(c.stride) * c.strideAmp;
    if (root.current) root.current.position.x = c.x;
    if (hips.current) hips.current.position.y = c.hip + Math.abs(Math.cos(c.stride)) * c.strideAmp * 0.04;
    if (thighR.current) thighR.current.rotation.x = -a + sw;
    if (thighL.current) thighL.current.rotation.x = -a - sw;
    if (shinR.current) shinR.current.rotation.x = 2 * a + Math.max(0, sw) * 0.9;
    if (shinL.current) shinL.current.rotation.x = 2 * a + Math.max(0, -sw) * 0.9;
    if (torso.current) torso.current.rotation.x = c.lean;
    if (head.current) { head.current.rotation.x = c.head; head.current.rotation.y = c.headYaw; }
    if (visor.current) visor.current.rotation.x = -(1 - c.visor) * 1.75; // flipped up ↔ snapped down
    if (shR.current) shR.current.rotation.set(-c.armR[0], 0, c.armR[1]);
    if (shL.current) shL.current.rotation.set(-c.armL[0] - sw * 0.6, 0, -c.armL[1]);
    if (elR.current) elR.current.rotation.x = -c.armR[2];
    if (elL.current) elL.current.rotation.x = -c.armL[2];
  });

  const leg = (side: number, thigh: React.Ref<THREE.Group>, shin: React.Ref<THREE.Group>) => (
    <group ref={thigh} position={[side * 0.1, 0, 0]}>
      <mesh position={[0, -0.225, 0]} material={m.suit} castShadow><boxGeometry args={[0.14, 0.45, 0.15]} /></mesh>
      <group ref={shin} position={[0, -0.45, 0]}>
        <mesh position={[0, -0.21, 0]} material={m.suit} castShadow><boxGeometry args={[0.13, 0.42, 0.14]} /></mesh>
        <mesh position={[0, -0.43, 0.04]} material={m.boot} castShadow><boxGeometry args={[0.14, 0.08, 0.26]} /></mesh>
      </group>
    </group>
  );
  const arm = (side: number, sh: React.Ref<THREE.Group>, el: React.Ref<THREE.Group>, hand?: React.ReactNode) => (
    <group ref={sh} position={[side * 0.23, 0.52, 0]}>
      <mesh position={[0, -0.15, 0]} material={m.suit} castShadow><boxGeometry args={[0.1, 0.3, 0.11]} /></mesh>
      <group ref={el} position={[0, -0.3, 0]}>
        <mesh position={[0, -0.14, 0]} material={m.suit} castShadow><boxGeometry args={[0.095, 0.28, 0.1]} /></mesh>
        <mesh position={[0, -0.31, 0]} material={m.glove} castShadow><boxGeometry args={[0.1, 0.09, 0.1]} /></mesh>
        <group position={[0, -0.32, 0]}>{hand}</group>
      </group>
    </group>
  );

  return (
    <group ref={root}>
      <group ref={hips} position={[0, pose.current.hip, 0]}>
        {leg(-1, thighR, shinR)}
        {leg(1, thighL, shinL)}
        <group ref={torso}>
          <mesh position={[0, 0.28, 0]} material={m.suit} castShadow><boxGeometry args={[0.36, 0.56, 0.22]} /></mesh>
          <mesh position={[0, 0.04, 0]} material={m.boot}><boxGeometry args={[0.37, 0.05, 0.23]} /></mesh>
          <group ref={head} position={[0, 0.6, 0]}>
            <mesh position={[0, 0.1, 0]} material={m.skin} castShadow><sphereGeometry args={[0.105, 14, 10]} /></mesh>
            {gear === 'welder' && (
              // welding helmet on a pivot over the crown: it nods down before every run
              <group ref={visor} position={[0, 0.21, -0.02]}>
                <mesh position={[0, -0.1, 0.09]} material={m.dark} castShadow><boxGeometry args={[0.25, 0.28, 0.17]} /></mesh>
                <mesh position={[0, -0.06, 0.18]}><boxGeometry args={[0.11, 0.045, 0.012]} />
                  <meshStandardMaterial ref={lens} color="#14532d" emissive="#4ade80" emissiveIntensity={0} />
                </mesh>
              </group>
            )}
            {gear === 'blaster' && (
              <>
                <mesh position={[0, 0.09, 0]} material={m.hood} castShadow><boxGeometry args={[0.3, 0.36, 0.3]} /></mesh>
                <mesh position={[0, 0.13, 0.152]} material={m.dark}><boxGeometry args={[0.18, 0.1, 0.01]} /></mesh>
                <mesh position={[0, -0.09, 0]} material={m.hood} castShadow><boxGeometry args={[0.44, 0.14, 0.32]} /></mesh>
              </>
            )}
            {gear === 'painter' && (
              <>
                <mesh position={[0, 0.15, 0]} material={m.hat} castShadow><sphereGeometry args={[0.125, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
                <mesh position={[0, 0.15, 0.02]} material={m.hat}><cylinderGeometry args={[0.15, 0.15, 0.015, 16]} /></mesh>
                <mesh position={[0, 0.05, 0.1]} material={m.dark}><boxGeometry args={[0.1, 0.07, 0.06]} /></mesh>
              </>
            )}
          </group>
          {arm(-1, shR, elR, tool)}
          {arm(1, shL, elL)}
        </group>
      </group>
    </group>
  );
};

// tools, in the hand's frame (the hand points down its forearm, -y); each puts `tip` where the work happens
const Torch: React.FC<{ tip: React.Ref<THREE.Object3D> }> = ({ tip }) => (
  <>
    <mesh position={[0, -0.06, 0.02]} rotation-x={0.25}><cylinderGeometry args={[0.02, 0.024, 0.14, 8]} /><meshStandardMaterial color="#1c1917" /></mesh>
    <mesh position={[0, -0.16, 0.035]}><cylinderGeometry args={[0.004, 0.004, 0.07, 4]} /><meshStandardMaterial color="#a8a29e" metalness={0.8} /></mesh>
    <object3D ref={tip} position={[0, -0.19, 0.04]} />
  </>
);
const SprayGun: React.FC<{ tip: React.Ref<THREE.Object3D> }> = ({ tip }) => (
  <>
    <mesh position={[0, -0.05, 0.03]}><boxGeometry args={[0.04, 0.1, 0.1]} /><meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} /></mesh>
    <mesh position={[0, -0.1, 0.07]} rotation-x={0.4}><cylinderGeometry args={[0.012, 0.016, 0.1, 8]} /><meshStandardMaterial color="#94a3b8" metalness={0.8} /></mesh>
    <mesh position={[0, 0.03, 0.03]}><cylinderGeometry args={[0.035, 0.035, 0.08, 10]} /><meshStandardMaterial color="#e2e8f0" /></mesh>
    <object3D ref={tip} position={[0, -0.16, 0.1]} />
  </>
);
const BlastNozzle: React.FC<{ tip: React.Ref<THREE.Object3D> }> = ({ tip }) => (
  <>
    <mesh position={[0, -0.2, 0.03]} rotation-x={0.15}><cylinderGeometry args={[0.024, 0.034, 0.42, 8]} /><meshStandardMaterial color="#1c1917" roughness={0.6} /></mesh>
    <object3D ref={tip} position={[0, -0.42, 0.06]} />
  </>
);

type BayKind = 'spool' | 'fitup';

/**
 * Hot work. spool: a pipe welder rolls the spool on its stands and runs a full bead, flipping his
 * helmet down before every run and up to inspect it. fitup: a fitter tacks two beams square.
 * The arc, its sparks and the one shared arc light all sit at the tip of the torch.
 */
const WeldBay: React.FC<{ kind: BayKind; pos: V3t; rotY?: number; phase: number; sparks: ParticlePool; audio: YardAudio; arcs: Arc[] }> =
  ({ kind, pos, rotY = 0, phase, sparks, audio, arcs }) => {
    const group = useRef<THREE.Group>(null);
    const roll = useRef<THREE.Group>(null);
    const halo = useRef<THREE.Sprite>(null);
    const floorGlow = useRef<THREE.Mesh>(null);
    const bead = useRef<THREE.MeshStandardMaterial>(null);
    const lens = useRef<THREE.MeshStandardMaterial>(null);
    const tip = useRef<THREE.Object3D>(null);
    const arc = useMemo<Arc>(() => ({ pos: new THREE.Vector3(), level: 0 }), []);
    const lastBurst = useRef(-1);
    const world = useMemo(() => new THREE.Vector3(), []);
    const local = useMemo(() => new THREE.Vector3(), []);
    const hot = useMemo(() => new THREE.Color('#ff7a1a'), []);
    const cold = useMemo(() => new THREE.Color('#6b7178'), []);
    const spool = kind === 'spool';
    const pose = useRef<Pose>(makePose(spool ? { hip: 0.55, lean: 0.5 } : { hip: 0.92 }));
    const pipe = useMemo(() => (spool ? memberGeometry({ kind: 'pipe', dims: { h: 219.1, b: 219.1, t: 8.18 }, length: 1.3, finish: 'mill', label: '' }) : null), [spool]);
    const beam = useMemo(() => (!spool ? memberGeometry({ kind: 'beam', dims: { h: 200, b: 100, t: 8.5 }, length: 1.5, finish: 'mill', label: '' }) : null), [spool]);
    useEffect(() => () => { pipe?.dispose(); beam?.dispose(); }, [pipe, beam]);
    useEffect(() => { arcs.push(arc); return () => { arcs.splice(arcs.indexOf(arc), 1); }; }, [arcs, arc]);

    useFrame((state, raw) => {
      const dt = Math.min(raw, 0.05);
      const cycle = 7.5;
      const t = state.clock.elapsedTime + phase;
      const ph = t % cycle;
      const on = spool ? ph < 3 : ph < 2.6 && ph % 0.85 < 0.45;
      const burst = spool ? Math.floor(t / cycle) : Math.floor(t / cycle) * 10 + Math.floor(ph / 0.85);
      if (on && burst !== lastBurst.current) {
        lastBurst.current = burst;
        audio.crackle(spool ? 3 : 0.45, pos[0] / 10);
      }

      // ── the person ──
      const p = pose.current;
      if (spool) {
        const nod = ph > 6.75 && ph < 7.15 ? Math.sin(((ph - 6.75) / 0.4) * Math.PI) * 0.4 : 0; // the head-nod that drops the helmet
        const inspect = ph > 3.35 && ph < 5.8;
        p.visor = ph < 3.1 || ph > 6.95 ? 1 : 0;
        p.hip = 0.55;
        p.lean = inspect ? 0.36 : 0.5;
        p.head = (inspect ? 0.5 : 0.25) + nod;
        p.headYaw = inspect ? Math.sin(t * 0.9) * 0.22 : 0;
        setArm(p.armR, inspect ? [0, 0.1, 1.35] : [0.25, 0.8, 1.65]);
        setArm(p.armL, inspect ? [0.1, 0.1, 0.6] : [0, 0.8, 1.9]);
        if (on && roll.current) roll.current.rotation.x += dt * 0.55; // the spool turns on its rollers under the torch
      } else {
        const working = ph < 2.8 || ph > 6.9;
        const nod = ph > 6.85 && ph < 7.2 ? Math.sin(((ph - 6.85) / 0.35) * Math.PI) * 0.35 : 0;
        const tack = Math.floor(ph / 0.85);
        p.visor = ph < 2.8 || ph > 7.05 ? 1 : 0;
        p.hip = working ? 0.8 : 0.92;
        p.lean = working ? 0.7 : 0.1;
        p.head = working ? 0.35 + nod : 0.05;
        p.headYaw = working ? 0 : Math.sin(t * 0.6) * 0.4;
        setArm(p.armR, working ? [0.9, 0.35 + ((tack % 3) - 1) * 0.12, 0.6] : [0, -0.05, 0.5]);
        setArm(p.armL, working ? [0.25, -0.05, 1.3] : [0, 0, 0.3]);
      }
      if (lens.current) lens.current.emissiveIntensity = on ? 1.6 : 0;

      // ── the arc, at the torch tip ──
      const flick = on ? 0.55 + Math.random() * 0.45 : 0;
      if (tip.current && group.current) {
        tip.current.getWorldPosition(world);
        local.copy(world);
        group.current.worldToLocal(local);
      }
      arc.pos.copy(world);
      arc.level = flick;
      if (halo.current) { halo.current.visible = on; halo.current.position.copy(local); halo.current.scale.setScalar(0.35 + flick * 0.35); }
      if (floorGlow.current) {
        floorGlow.current.visible = on;
        floorGlow.current.position.set(local.x, 0.012, local.z + 0.1);
        floorGlow.current.scale.setScalar(1.2 + flick * 0.8);
        (floorGlow.current.material as THREE.MeshBasicMaterial).opacity = flick * 0.55;
      }
      if (on && Math.random() < 0.55) sparks.spawn(world.x, world.y - 0.04, world.z, 2, 1.3, 1.5, 0.5, 0.05);
      const heat = on ? 1 : Math.max(0, 1 - (ph - (spool ? 3 : 2.6)) / 3.5);
      if (bead.current) {
        bead.current.emissive.copy(hot);
        bead.current.emissiveIntensity = heat * 2.2;
        bead.current.color.copy(cold).lerp(hot, heat * 0.6);
      }
    });

    return (
      <group ref={group} position={pos} rotation-y={rotY}>
        {spool && pipe && (
          <>
            {[-0.75, 0.75].map((dx) => (
              <group key={dx} position={[dx, 0, 0]}>
                {[-0.12, 0.12].map((dz) => (
                  <mesh key={dz} position={[0, 0.26, dz]} rotation-x={dz > 0 ? -0.35 : 0.35} castShadow>
                    <boxGeometry args={[0.06, 0.56, 0.05]} /><meshStandardMaterial {...standMat} />
                  </mesh>
                ))}
              </group>
            ))}
            {/* the spool turns as one: two pipes, the bead, and a paint stripe so you can see it roll */}
            <group ref={roll} position={[0, 0.62, 0]}>
              <mesh geometry={pipe} position={[-0.66, 0, 0]} castShadow receiveShadow><meshStandardMaterial {...FINISHES.mill} /></mesh>
              <mesh geometry={pipe} position={[0.66, 0, 0]} castShadow receiveShadow><meshStandardMaterial {...FINISHES.mill} /></mesh>
              {[-0.66, 0.66].map((x) => (
                <mesh key={x} position={[x, 0.111, 0]}><boxGeometry args={[1.05, 0.008, 0.022]} /><meshStandardMaterial color="#f5f5f4" roughness={0.6} /></mesh>
              ))}
              <mesh rotation-y={Math.PI / 2}>
                <torusGeometry args={[0.112, 0.011, 8, 40]} />
                <meshStandardMaterial ref={bead} color="#6b7178" metalness={0.6} roughness={0.5} />
              </mesh>
            </group>
            {/* fire extinguisher: hot work is never without one */}
            <group position={[-1.2, 0, 0.25]}>
              <mesh position={[0, 0.27, 0]} castShadow><cylinderGeometry args={[0.075, 0.075, 0.5, 14]} /><meshStandardMaterial color="#dc2626" roughness={0.45} /></mesh>
              <mesh position={[0, 0.55, 0]}><cylinderGeometry args={[0.03, 0.04, 0.07, 8]} /><meshStandardMaterial color="#1c1917" /></mesh>
              <mesh position={[0.05, 0.56, 0]} rotation-z={-1.2}><boxGeometry args={[0.02, 0.1, 0.02]} /><meshStandardMaterial color="#1c1917" /></mesh>
            </group>
            <group position={[0.05, 0, -0.75]}>
              <Worker pose={pose} suit="#c2410c" gear="welder" lens={lens} tool={<Torch tip={tip} />} />
            </group>
          </>
        )}
        {!spool && beam && (
          <>
            <group position={[-0.3, 0, 0.4]}><Table w={2} d={1.8} /></group>
            <mesh geometry={beam} position={[-0.7, 0.575, 0]} castShadow receiveShadow><meshStandardMaterial {...FINISHES.primer} /></mesh>
            <mesh geometry={beam} position={[0.05, 0.575, 0.8]} rotation-y={Math.PI / 2} castShadow receiveShadow><meshStandardMaterial {...FINISHES.primer} /></mesh>
            {[[-0.15, 0.13], [0.2, -0.12]].map(([cx, cz], i) => (
              <mesh key={i} position={[cx, 0.72, cz]} castShadow><boxGeometry args={[0.06, 0.16, 0.06]} /><meshStandardMaterial color="#c2410c" roughness={0.5} /></mesh>
            ))}
            <mesh position={[0.05, 0.6, 0.05]}><sphereGeometry args={[0.018, 8, 8]} /><meshStandardMaterial ref={bead} color="#6b7178" /></mesh>
            <group position={[0.05, 0, -0.72]}>
              <Worker pose={pose} suit="#1e40af" gear="welder" lens={lens} tool={<Torch tip={tip} />} />
            </group>
          </>
        )}
        {/* arc halo + its glow on the ground (no real light here; one shared light follows the brightest arc) */}
        <sprite ref={halo} visible={false}>
          <spriteMaterial map={getGlow()} color="#d6ecff" transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </sprite>
        <mesh ref={floorGlow} rotation-x={-Math.PI / 2} visible={false}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={getGlow()} color="#9fd0ff" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      </group>
    );
  };

/** One real light for all the arcs: it jumps to whichever arc is brightest. */
const ArcLight: React.FC<{ arcs: Arc[] }> = ({ arcs }) => {
  const light = useRef<THREE.PointLight>(null);
  useFrame(() => {
    let best: Arc | null = null;
    for (const a of arcs) if (a.level > 0 && (!best || a.level > best.level)) best = a;
    if (!light.current) return;
    if (best) { light.current.position.set(best.pos.x, best.pos.y + 0.1, best.pos.z + 0.25); light.current.intensity = best.level * 9; }
    else light.current.intensity = 0;
  });
  return <pointLight ref={light} color="#9fd0ff" intensity={0} distance={4} decay={2} />;
};

/** Cold work: a beam on trestles. The painter walks it with the spray gun; the coat builds behind him. */
const PaintBay: React.FC<{ pos: V3t; rotY?: number; phase: number; coat: Finish; len: number; mist: ParticlePool | null; audio: YardAudio }> =
  ({ pos, rotY = 0, phase, coat, len: L, mist, audio }) => {
    const geo = useMemo(() => memberGeometry({ kind: 'beam', dims: { h: 200, b: 100, t: 8.5 }, length: L, finish: 'mill', label: '' }), [L]);
    useEffect(() => () => geo.dispose(), [geo]);
    const coatRef = useRef<THREE.Group>(null);
    const tip = useRef<THREE.Object3D>(null);
    const pass = useRef(-1);
    const world = useMemo(() => new THREE.Vector3(), []);
    const pose = useRef<Pose>(makePose({ x: -L / 2 }));
    const y = 0.52;

    useFrame((state) => {
      const cycle = 9, back = 2; // spray one way, walk back to the start
      const t = state.clock.elapsedTime + phase;
      const ph = t % cycle;
      const spraying = ph < cycle - back;
      const k = Math.min(1, ph / (cycle - back));
      if (coatRef.current) coatRef.current.scale.x = Math.max(0.0001, k);
      const gx = spraying ? -L / 2 + k * L : L / 2 - ((ph - (cycle - back)) / back) * L;
      const p = pose.current;
      p.x = gx;
      p.stride = gx * 6.5;
      p.strideAmp = 0.32;
      p.lean = spraying ? 0.12 : 0.05;
      p.head = spraying ? 0.28 : 0.02;
      p.headYaw = spraying ? 0 : -0.5;
      setArm(p.armR, spraying ? [0, 0.5, 1.1] : [0.15, -0.05, 0]);
      setArm(p.armL, spraying ? [0.1, 0, 0.1] : [0, 0, 0.2]);
      if (spraying && pass.current !== Math.floor(t / cycle)) {
        pass.current = Math.floor(t / cycle);
        audio.hiss((cycle - back) * (1 - k), pos[0] / 10);
      }
      if (spraying && mist && tip.current && Math.random() < 0.7) {
        tip.current.getWorldPosition(world);
        mist.spawn(world.x, world.y, world.z, 2, 0.25, 0.25, 0.9, 0.12);
      }
    });

    return (
      <group position={pos} rotation-y={rotY}>
        {[-L / 2 + 0.3, L / 2 - 0.3].map((dx) => (
          <mesh key={dx} position={[dx, 0.2, 0]} castShadow>
            <boxGeometry args={[0.1, 0.4, 0.6]} /><meshStandardMaterial color="#5b3b22" roughness={0.9} />
          </mesh>
        ))}
        <mesh geometry={geo} position={[0, y, 0]} castShadow receiveShadow><meshStandardMaterial {...FINISHES.mill} /></mesh>
        <group ref={coatRef} position={[-L / 2, y, 0]}>
          <mesh geometry={geo} position={[L / 2, 0, 0]} scale={[1.001, 1.03, 1.06]}>
            <meshStandardMaterial {...FINISHES[coat]} />
          </mesh>
        </group>
        {/* the painter works from the far side, facing the camera */}
        <group position={[0, 0, -0.75]}>
          <Worker pose={pose} suit="#e7e5e4" gear="painter" tool={<SprayGun tip={tip} />} />
        </group>
      </group>
    );
  };

/** Cold work: an open blast booth. The blaster sweeps the nozzle over the member; grit haze rolls out. */
const BlastBay: React.FC<{ pos: V3t; rotY?: number; phase: number; haze: ParticlePool | null }> =
  ({ pos, rotY = 0, phase, haze }) => {
    const tip = useRef<THREE.Object3D>(null);
    const booth = useRef<THREE.Group>(null);
    const last = useRef(0);
    const world = useMemo(() => new THREE.Vector3(), []);
    const pose = useRef<Pose>(makePose({ hip: 0.85, lean: 0.25 }));
    useFrame((state) => {
      const t = state.clock.elapsedTime + phase;
      const ph = t % 6;
      const blasting = ph < 4.5;
      const p = pose.current;
      p.hip = blasting ? 0.85 : 0.92;
      p.lean = blasting ? 0.25 : 0.08;
      p.head = blasting ? 0.15 : 0;
      p.headYaw = blasting ? 0 : Math.sin(t * 0.7) * 0.3;
      setArm(p.armR, blasting ? [0.3, 0.5 + Math.sin(t * 2.2) * 0.28, 1.1] : [0.1, 0.1, 0.6]);
      setArm(p.armL, blasting ? [0, 0.5, 1.4] : [0, 0, 0.3]);
      if (!haze || !blasting || t - last.current < 0.12) return;
      last.current = t;
      if (tip.current) {
        tip.current.getWorldPosition(world);
        haze.spawn(world.x, world.y, world.z, 2, 0.35, 0.2, 2.2, 0.25);
      }
      if (booth.current && Math.random() < 0.35) {
        world.set((Math.random() - 0.5) * 1.4, 0.4 + Math.random() * 1.1, 1.05).applyMatrix4(booth.current.matrixWorld);
        haze.spawn(world.x, world.y, world.z, 3, 0.3, 0.22, 2.4, 0.4);
      }
    });
    const wall = { color: '#4a5058', metalness: 0.5, roughness: 0.6 };
    return (
      <group position={pos} rotation-y={rotY}>
        <group ref={booth} scale={0.85}>
          <mesh position={[0, 1.1, -1]} castShadow receiveShadow><boxGeometry args={[3, 2.2, 0.08]} /><meshStandardMaterial {...wall} /></mesh>
          <mesh position={[-1.5, 1.1, 0]} castShadow receiveShadow><boxGeometry args={[0.08, 2.2, 2]} /><meshStandardMaterial {...wall} /></mesh>
          <mesh position={[1.5, 1.1, 0]} castShadow receiveShadow><boxGeometry args={[0.08, 2.2, 2]} /><meshStandardMaterial {...wall} /></mesh>
          <mesh position={[0, 2.22, 0]} castShadow receiveShadow><boxGeometry args={[3.1, 0.08, 2.1]} /><meshStandardMaterial {...wall} /></mesh>
          <mesh position={[0, 0.5, -0.2]}><boxGeometry args={[2.2, 0.2, 0.15]} /><meshStandardMaterial color="#9aa1a8" metalness={0.7} roughness={0.55} /></mesh>
          <mesh position={[0.6, 2.32, 0]}><boxGeometry args={[0.5, 0.12, 0.3]} /><meshStandardMaterial color="#f2b21b" roughness={0.6} /></mesh>
        </group>
        {/* the blaster stands in the booth mouth, three-quarters on to the camera */}
        <group position={[0.45, 0, 0.55]} rotation-y={-Math.PI * 0.86}>
          <Worker pose={pose} suit="#8a7f66" gear="blaster" tool={<BlastNozzle tip={tip} />} />
        </group>
      </group>
    );
  };

/** Red welding curtain between hot and cold work: keeps the arc's glare and spatter off the painters. */
const WeldCurtain: React.FC<{ pos: V3t; rotY?: number; len: number }> = ({ pos, rotY = 0, len }) => {
  const n = Math.max(2, Math.round(len / 0.9));
  const w = len / n;
  const panels = useRef<THREE.Group>(null);
  useFrame((state) => {
    panels.current?.children.forEach((c, i) => { c.rotation.y = Math.sin(state.clock.elapsedTime * 0.8 + i * 1.7) * 0.05; });
  });
  return (
    <group position={pos} rotation-y={rotY}>
      {Array.from({ length: n + 1 }, (_, i) => -len / 2 + i * w).map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh position={[0, 0.95, 0]} castShadow><cylinderGeometry args={[0.022, 0.022, 1.9, 8]} /><meshStandardMaterial color="#3f444b" metalness={0.6} roughness={0.45} /></mesh>
          <mesh position={[0, 0.02, 0]}><boxGeometry args={[0.05, 0.04, 0.45]} /><meshStandardMaterial color="#3f444b" /></mesh>
        </group>
      ))}
      <mesh position={[0, 1.9, 0]} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.018, 0.018, len, 8]} /><meshStandardMaterial color="#3f444b" metalness={0.6} /></mesh>
      <group ref={panels}>
        {Array.from({ length: n }, (_, i) => (
          <mesh key={i} position={[-len / 2 + w * (i + 0.5), 1.02, 0]} castShadow>
            <planeGeometry args={[w - 0.06, 1.62]} />
            <meshStandardMaterial color="#c81e1e" emissive="#7f1d1d" emissiveIntensity={0.18} transparent opacity={0.7}
              side={THREE.DoubleSide} roughness={0.9} depthWrite={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
};

// Notes scoped to the three original areas (career stays the one shown).
type Zone = 'cut' | 'career' | 'nest';

// ── the yard plan: cold work on the left, a curtain, hot work at the far middle ──
// FACE turns a bay broadside to the camera; ALONG runs the curtain down the line of sight.
// Two plans so every bay stays in frame: COMPACT (under 1024 px, text on top) and WIDE.
const FACE = 0.67;
const ALONG = 2.24;
type Station =
  | { type: 'weld'; kind: BayKind; pos: V3t; rotY?: number; phase: number }
  | { type: 'paint'; pos: V3t; rotY?: number; phase: number; coat: Finish; len: number }
  | { type: 'blast'; pos: V3t; rotY?: number; phase: number }
  | { type: 'curtain'; pos: V3t; rotY?: number; len: number };

const YARD_WIDE: Station[] = [
  { type: 'paint', pos: [-6.99, 0, -2.35], rotY: FACE, phase: 0, coat: 'yellow', len: 3 },
  { type: 'blast', pos: [-11.13, 0, -5.39], rotY: FACE, phase: 1.3 },
  { type: 'curtain', pos: [-7.16, 0, -4.94], rotY: ALONG, len: 2.8 },
  { type: 'weld', kind: 'spool', pos: [-2.6, 0, -5.0], rotY: FACE, phase: 0 },
  { type: 'weld', kind: 'fitup', pos: [-0.9, 0, -6.3], rotY: FACE, phase: 2.6 },
];
const YARD_COMPACT: Station[] = [
  { type: 'paint', pos: [-4.64, 0, -3.68], rotY: FACE, phase: 0, coat: 'yellow', len: 2.5 },
  { type: 'blast', pos: [-6.76, 0, -6.1], rotY: FACE, phase: 1.3 },
  { type: 'curtain', pos: [-4.47, 0, -5.73], rotY: ALONG, len: 2.4 },
  { type: 'weld', kind: 'spool', pos: [-2.68, 0, -5.74], rotY: FACE, phase: 0 },
  { type: 'weld', kind: 'fitup', pos: [-4.04, 0, -7.9], rotY: FACE, phase: 2.6 },
];

const WorkYard: React.FC<{ sparks: ParticlePool; haze: ParticlePool | null; mist: ParticlePool | null; audio: YardAudio }> =
  ({ sparks, haze, mist, audio }) => {
    const arcs = useMemo<Arc[]>(() => [], []);
    const compact = useThree((st) => st.size.width < 1024);
    const plan = compact ? YARD_COMPACT : YARD_WIDE;
    return (
      <>
        {plan.map((s, i) => {
          const key = `${compact ? 'c' : 'w'}${i}`;
          if (s.type === 'weld') return <WeldBay key={key} kind={s.kind} pos={s.pos} rotY={s.rotY} phase={s.phase} sparks={sparks} audio={audio} arcs={arcs} />;
          if (s.type === 'paint') return <PaintBay key={key} pos={s.pos} rotY={s.rotY} phase={s.phase} coat={s.coat} len={s.len} mist={mist} audio={audio} />;
          if (s.type === 'blast') return <BlastBay key={key} pos={s.pos} rotY={s.rotY} phase={s.phase} haze={haze} />;
          return <WeldCurtain key={key} pos={s.pos} rotY={s.rotY} len={s.len} />;
        })}
        <ArcLight arcs={arcs} />
      </>
    );
  };

const YardScene: React.FC<{ drops: Spawned[]; audio: YardAudio; paused: boolean; theme: SceneTheme }> =
  ({ drops, audio, paused, theme }) => {
    const shake = useRef(0);
    const dust = useMemo(() => new ParticlePool(280), []);
    const sparks = useMemo(() => new ParticlePool(260), []);
    const haze = useMemo(() => new ParticlePool(160), []);
    const mist = useMemo(() => new ParticlePool(160), []);
    const small = useThree((st) => st.size.width < NARROW_W); // phones: tighter pen
    const wallX = small ? 2.5 : 5.3;
    const wallZ = small ? 2.4 : 3.1;
    const wideScreen = useThree((st) => st.size.width >= 1024);
    const [ox, , oz] = wideScreen ? PILE_OFFSET_WIDE : NO_OFFSET;
    const yard = useMemo<YardApi>(() => ({
      unlock: () => audio.unlock(),
      impact: ({ x, y, z, intensity, tone, otherTone, steelOther, kg }) => {
        const pan = Math.max(-1, Math.min(1, x / 4));
        audio.strike(tone, intensity, pan, { thud: !steelOther, metal: steelOther });
        if (steelOther && otherTone) audio.strike(otherTone, intensity * 0.55, pan, { thud: false, metal: true });
        if (!steelOther || y < 0.45) dust.spawn(x, 0.06, z, Math.round(6 + intensity * 28), 0.4 + intensity * 1.6, 0.6, 1.5, 0.9);
        if (steelOther && intensity > 0.3) sparks.spawn(x, y + 0.05, z, Math.round(intensity * 36), 1 + intensity * 3, 2.4, 0.6, 0.2);
        shake.current = Math.min(0.12, shake.current + intensity * 0.07 * Math.min(1.6, kg / 140));
      },
    }), [audio, dust, sparks]);

    return (
      <>
        <color attach="background" args={[theme.bg]} />
        <fog attach="fog" args={[theme.bg, FOG_NEAR, FOG_FAR]} />
        <CameraRig shake={shake} />

        <ambientLight intensity={theme.ambient} />
        <directionalLight position={[-3.6, 7, -1.8]} intensity={theme.keyI} color={theme.key} castShadow
          shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02}
          shadow-camera-left={-13} shadow-camera-right={13} shadow-camera-top={8} shadow-camera-bottom={-8} />
        <directionalLight position={[5, 3, 5]} intensity={theme.fillI} color={theme.fill} />
        <Environment resolution={256} frames={1} environmentIntensity={theme.env}>
          <Lightformer form="rect" intensity={2.4} color="#ffb366" position={[0, 5, -2]} rotation-x={Math.PI / 2} scale={[10, 2, 1]} />
          <Lightformer form="rect" intensity={1.1} color="#7fb2ff" position={[-6, 2, 2]} rotation-y={Math.PI / 2} scale={[6, 2, 1]} />
          <Lightformer form="rect" intensity={0.8} color="#ffffff" position={[6, 1.5, -1]} rotation-y={-Math.PI / 2} scale={[4, 1, 1]} />
        </Environment>

        <mesh rotation-x={-Math.PI / 2} receiveShadow>
          <planeGeometry args={[80, 80]} />
          <meshStandardMaterial color={theme.ground} roughness={0.95} />
        </mesh>
        {[-2.7, 2.7].map((z) => (
          <mesh key={z} rotation-x={-Math.PI / 2} position={[0, 0.004, z]}>
            <planeGeometry args={[26, 0.09]} />
            <meshStandardMaterial color={theme.lane} emissive={theme.lane} emissiveIntensity={0.12} roughness={0.7} />
          </mesh>
        ))}

        <group position={[0.6, 0, -5.0]}>
          <mesh position={[0, 2.6, 0]} castShadow><cylinderGeometry args={[0.05, 0.07, 5.2, 10]} /><meshStandardMaterial color="#2b2f35" metalness={0.6} roughness={0.5} /></mesh>
          <mesh position={[0.25, 5.2, 0]}><boxGeometry args={[0.6, 0.1, 0.26]} /><meshBasicMaterial color={theme.lamp} toneMapped={false} /></mesh>
          {theme.cone && (
            <mesh position={[0.25, 2.6, 0]}>
              <coneGeometry args={[2.3, 5.2, 32, 1, true]} />
              <meshBasicMaterial color="#ffb35c" transparent opacity={0.045} depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
            </mesh>
          )}
        </group>

        <WorkYard sparks={sparks} haze={haze} mist={mist} audio={audio} />

        <Physics gravity={[0, -9.81, 0]} paused={paused}>
          {/* invisible pen; remounts when the screen crosses the phone width */}
          <RigidBody key={`pen-${small ? 's' : 'w'}-${wideScreen ? 'd' : 'm'}`} type="fixed" colliders={false} friction={0.8}>
            <CuboidCollider args={[14, 0.1, 14]} position={[0, -0.1, 0]} />
            <CuboidCollider args={[0.1, 3, wallZ + 3]} position={[ox + wallX, 3, oz]} />
            <CuboidCollider args={[0.1, 3, wallZ + 3]} position={[ox - wallX, 3, oz]} />
            <CuboidCollider args={[wallX + 0.7, 3, 0.1]} position={[ox, 3, oz + wallZ]} />
            <CuboidCollider args={[wallX + 0.7, 3, 0.1]} position={[ox, 3, oz - wallZ]} />
          </RigidBody>
          <RigidBody key={`dunnage-${wideScreen ? 'd' : 'm'}`} type="fixed" colliders="cuboid" friction={0.9}>
            {[-1.35, 1.35].map((x) => (
              <mesh key={x} position={[ox + x, 0.075, oz]} castShadow receiveShadow>
                <boxGeometry args={[0.16, 0.15, 2.7]} />
                <meshStandardMaterial color="#5b3b22" roughness={0.92} />
              </mesh>
            ))}
          </RigidBody>
          {drops.map((m) => <SteelMember key={m.id} m={m} yard={yard} />)}
        </Physics>

        <Particles pool={dust} type="dust" color={theme.dust} />
        <Particles pool={sparks} type="spark" color="#ff9a2e" />
        <Particles pool={haze} type="dust" color={theme.dust} />
        <Particles pool={mist} type="dust" color="#f2b21b" />
      </>
    );
  };

// ── the typed job: straight on the yard, no box, so the steel stays visible and tossable ──
type Seg = { text: string; style: 'period' | 'role' | 'org' | 'duty' | 'end'; speed: number; pause: number; drop?: YardDrop[] };
const SCRIPT: Seg[] = [
  { text: NOW_JOB.period, style: 'period', speed: 22, pause: 180 },
  { text: NOW_JOB.role, style: 'role', speed: 40, pause: 160 },
  { text: `${NOW_JOB.org} · ${NOW_JOB.where}`, style: 'org', speed: 22, pause: 450 },
  ...NOW_JOB.duties.map((d) => ({ text: d.text, style: 'duty' as const, speed: 24, pause: 1200, drop: d.drop })),
  { text: '', style: 'end', speed: 0, pause: 0 },
];

// a soft halo in the page colour behind every letter, instead of a card
const INK = '[text-shadow:0_1px_1px_rgba(255,255,255,.75),0_0_14px_rgba(255,255,255,.95),0_0_30px_rgba(255,255,255,.7)] dark:[text-shadow:0_1px_2px_rgba(0,0,0,.8),0_0_14px_rgba(0,0,0,.9),0_0_30px_rgba(0,0,0,.6)]';

const TypedJob: React.FC<{ run: number; reduced: boolean; onDrop: (d: YardDrop[]) => void }> = ({ run, reduced, onDrop }) => {
  const [seg, setSeg] = useState(-1);
  const [ch, setCh] = useState(0);
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;

  useEffect(() => {
    if (!run) return;
    let dead = false;
    if (reduced) {
      const t = setTimeout(() => { setSeg(SCRIPT.length); dropRef.current(SCRIPT.flatMap((s) => s.drop ?? [])); }, 0);
      return () => clearTimeout(t);
    }
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      for (let i = 0; i < SCRIPT.length; i++) {
        const s = SCRIPT[i];
        setSeg(i); setCh(0);
        for (let c = 1; c <= s.text.length; c++) {
          if (dead) return;
          setCh(c);
          await sleep(s.speed);
        }
        if (dead) return;
        if (s.drop) dropRef.current(s.drop);
        await sleep(s.pause);
      }
      if (!dead) setSeg(SCRIPT.length);
    })();
    return () => { dead = true; };
  }, [run, reduced]);

  const shown = (i: number) => (i < seg ? SCRIPT[i].text : i === seg ? SCRIPT[i].text.slice(0, ch) : null);
  const caret = (i: number) => i === seg && SCRIPT[i].text && <span className="eng-caret ml-0.5 inline-block h-[0.95em] w-[6px] translate-y-[2px] bg-amber-500 dark:bg-amber-400" />;

  return (
    <div className={INK}>
      {/* the full text for screen readers and search engines, whatever the animation is doing */}
      <div className="sr-only">
        <p>{NOW_JOB.role}, {NOW_JOB.org}, {NOW_JOB.where}. {NOW_JOB.period}.</p>
        <ul>{NOW_JOB.duties.map((d) => <li key={d.text}>{d.text}</li>)}</ul>
      </div>
      <div aria-hidden>
        {SCRIPT.map((s, i) => {
          const text = shown(i);
          if (text === null || s.style === 'end') return null;
          if (s.style === 'period') return (
            <p key={i} className="flex items-center gap-2 font-mono text-[10px] font-semibold tracking-[0.18em] text-amber-700 dark:text-amber-400">
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500/70" /><span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" /></span>
              NOW · {text}{caret(i)}
            </p>
          );
          if (s.style === 'role') return <h3 key={i} className="mt-1.5 text-xl font-bold leading-tight text-neutral-900 sm:mt-2 sm:text-3xl lg:text-4xl dark:text-white">{text}{caret(i)}</h3>;
          if (s.style === 'org') return <p key={i} className="mt-1 text-[13px] font-medium text-neutral-700 sm:mt-1.5 sm:text-[15px] dark:text-neutral-200">{text}{caret(i)}</p>;
          const d = s.drop![0];
          return (
            <div key={i} className={`flex items-start gap-2 sm:gap-2.5 ${i === 3 ? 'mt-3 sm:mt-6' : 'mt-1.5 sm:mt-3'}`}>
              <svg viewBox="0 0 24 24" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-500 sm:h-4 sm:w-4 dark:text-neutral-300"
                style={d.finish === 'galv' || d.finish === 'coated' ? undefined : { color: FINISHES[d.finish].color }}>
                <path d={yardIcon(d.kind)} fill="currentColor" fillRule="evenodd" />
              </svg>
              <div className="min-w-0">
                <p className="text-[12px] font-medium leading-snug text-neutral-900 sm:text-sm dark:text-neutral-50">{text}{caret(i)}</p>
              </div>
            </div>
          );
        })}
      </div>
      {seg >= 0 && (
        <div className="flex lg:justify-end">
        <a href={CV_URL} target="_blank" rel="noopener noreferrer"
          className="eng-fill pointer-events-auto mt-3 inline-flex items-center gap-2 rounded-full border border-neutral-900/20 bg-white/70 px-3.5 py-1.5 text-xs sm:mt-5 sm:px-4 sm:py-2 font-medium text-neutral-900 backdrop-blur [text-shadow:none] transition-colors hover:border-amber-500 hover:text-amber-700 dark:border-white/20 dark:bg-neutral-950/60 dark:text-white dark:hover:text-amber-300">
          View my CV <Download size={13} />
        </a>
        </div>
      )}
    </div>
  );
};

// ── the tape: a steel tape measure, bottom-left. Pull it to open the calculator ──
const TapeMeasure: React.FC<{ out: boolean; onPull: () => void }> = ({ out, onPull }) => {
  const reduced = useReducedMotion();
  return (
    <div className="relative">
      <button type="button" onClick={onPull} aria-haspopup="dialog" aria-expanded={out}
        aria-label="Calculate lengths and sheets"
        className="group pointer-events-auto relative flex items-end rounded-2xl outline-none">
        {/* pulse ring around the case while it waits */}
        {!out && !reduced && <span aria-hidden className="eng-ring pointer-events-none absolute left-0 top-0 h-11 w-11 rounded-xl border-2 border-amber-400" />}

        {/* the case: breathes in and out (with a warm glow) to say "pull me" */}
        <span className={`relative z-10 shrink-0 rounded-xl ${out || reduced ? 'eng-glow-still' : 'eng-breathe'}`}>
        <span className="relative grid h-11 w-11 place-items-center rounded-xl border-2 border-amber-800 bg-amber-500 shadow-[0_6px_16px_rgba(0,0,0,.35),inset_0_-3px_0_rgba(120,53,15,.35)] transition-transform duration-200 group-hover:-rotate-6 group-active:scale-95 group-focus-visible:ring-4 group-focus-visible:ring-blue-500/60">
          <span className="absolute -top-1 left-2 h-2 w-3.5 rounded-sm border-[1.5px] border-amber-800 bg-neutral-800" />
          <span className="grid h-6 w-6 place-items-center rounded-full border-2 border-amber-800 bg-amber-300"
            style={{ transform: `rotate(${out ? -720 : 0}deg)`, transition: reduced ? undefined : 'transform .7s cubic-bezier(.2,.9,.2,1)' }}>
            <span className="h-1.5 w-1.5 rounded-full bg-amber-950" />
            <span className="absolute h-2.5 w-0.5 -translate-y-1.5 rounded bg-amber-900/60" />
          </span>
        </span>
        </span>

        {/* the blade: peeks out, then runs to the right with the label on it */}
        <span aria-hidden className={`eng-blade relative z-0 -ml-1 mb-1 h-[22px] overflow-hidden rounded-r-sm border-y border-r border-amber-700/70 ${out ? 'is-out' : ''} ${reduced ? 'is-still' : ''}`}>
          <span className="absolute left-2.5 top-[10px] whitespace-nowrap font-mono text-[9px] font-bold tracking-[0.1em] text-amber-950">
            CALCULATE LENGTHS &amp; SHEETS ›
          </span>
          <span className="absolute inset-y-0 right-0 w-1 bg-neutral-800" />
        </span>
      </button>
    </div>
  );
};

// ── the calculator: an overlay sheet with a Lengths | Sheets toggle. Both tools stay mounted
//    so what you typed survives switching; the yard keeps animating behind it. ──
const CALC_COPY: Record<CalcTool, { tab: string; title: string; body: string }> = {
  cut: {
    tab: 'Lengths',
    title: 'Curious to know how many lengths you need to order? Find out!',
    body: 'Pick any section. Pipes come with their schedule. Choose a standard length and a markup, then add the lengths you need. Markup is a percentage of the total length you cut, drawn in amber on the bars. Blue is steel used, red is what is left over.',
  },
  nest: {
    tab: 'Sheets',
    title: 'Curious to know how many sheets you need to order? Find out!',
    body: 'Pick a plate and a markup, then add the rectangles and circles you need. It nests them on the fewest plates and traces the cutting path. Blue is steel used, amber is the markup, red is what is left over.',
  },
};

const CALC_FADE_MS = 1400; // how long × takes to melt the calculator back into the yard
const CalcOverlay: React.FC<{ open: boolean; tool: CalcTool; onTool: (t: CalcTool) => void; onClose: () => void }> =
  ({ open, tool, onTool, onClose }) => {
    const reduced = useReducedMotion();
    const closeRef = useRef<HTMLButtonElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    // vis: in the page at all. risen: slid up. Opening slides up; closing only fades, then resets out of sight.
    const [vis, setVis] = useState(open);
    const [risen, setRisen] = useState(open);
    useEffect(() => {
      if (open) {
        setVis(true);
        let id2 = 0;
        const id = requestAnimationFrame(() => { id2 = requestAnimationFrame(() => setRisen(true)); });
        return () => { cancelAnimationFrame(id); cancelAnimationFrame(id2); };
      }
      const t = setTimeout(() => { setVis(false); setRisen(false); }, reduced ? 0 : CALC_FADE_MS + 60);
      return () => clearTimeout(t);
    }, [open, reduced]);

    // lock the page behind, close on Escape, put focus on the sheet
    useEffect(() => {
      if (!open) return;
      const root = document.documentElement;
      const prev = root.style.overflow;
      root.style.overflow = 'hidden';
      const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
      window.addEventListener('keydown', onKey);
      const t = setTimeout(() => closeRef.current?.focus({ preventScroll: true }), reduced ? 0 : 420);
      return () => { root.style.overflow = prev; window.removeEventListener('keydown', onKey); clearTimeout(t); };
    }, [open, onClose, reduced]);

    useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }); }, [tool]);

    if (typeof document === 'undefined') return null;
    const copy = CALC_COPY[tool];
    return createPortal(
      <div role="dialog" aria-modal="true" aria-label="Material calculator" aria-hidden={!open} data-eng-overlay=""
        className="fixed inset-0 z-[60] flex items-end justify-center"
        style={{ visibility: vis ? 'visible' : 'hidden' }}>
        {/* no scrim: tapping the yard above the sheet closes it */}
        <div className={`absolute inset-0 ${open ? '' : 'pointer-events-none'}`} onClick={onClose} />

        <div className={`relative flex w-full max-w-7xl flex-col overflow-hidden rounded-t-2xl border border-b-0 border-white/30 bg-white/60 shadow-[0_-12px_40px_rgba(0,0,0,.14)] sm:mx-4 dark:border-white/10 dark:bg-neutral-950/60 ${open ? '' : 'pointer-events-none'}`}
          style={{
            height: 'min(86svh, 880px)',
            opacity: open ? 1 : 0,
            // closing: a slow fade with a soft blur and a breath of shrink, so it dissolves into the yard
            filter: open ? 'none' : 'blur(6px)',
            transform: open && !risen ? 'translateY(104%)' : !vis ? 'translateY(104%)' : open ? 'none' : 'scale(.985)',
            transition: reduced ? undefined : open
              ? 'transform .5s cubic-bezier(.2,.8,.2,1), opacity .2s ease, filter .2s ease'
              : `opacity ${CALC_FADE_MS}ms cubic-bezier(.4,0,.2,1), filter ${CALC_FADE_MS}ms ease, transform ${CALC_FADE_MS}ms ease`,
          }}>
          {/* tape edge along the top of the sheet */}
          <div aria-hidden className="eng-tape-edge h-2 shrink-0" />

          <header className="shrink-0 border-b border-border bg-white/60 px-4 pb-3 pt-3 sm:px-6 dark:bg-neutral-950/60">
            <div className="flex items-center gap-3">
              <div role="tablist" aria-label="Calculator" className="grid flex-1 grid-cols-2 gap-1 rounded-lg bg-neutral-900/5 p-1 sm:max-w-xs dark:bg-white/10">
                {(Object.keys(CALC_COPY) as CalcTool[]).map((t) => (
                  <button key={t} type="button" role="tab" aria-selected={tool === t}
                    onClick={() => onTool(t)}
                    onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); onTool(t === 'cut' ? 'nest' : 'cut'); } }}
                    className={`flex h-9 items-center justify-center gap-1.5 rounded-md font-mono text-[11px] font-semibold uppercase tracking-wider transition-colors ${
                      tool === t
                        ? 'bg-amber-400 text-amber-950 shadow-sm'
                        : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white'
                    }`}>
                    {t === 'cut' ? <Ruler size={13} /> : <LayoutGrid size={13} />}
                    {CALC_COPY[t].tab}
                  </button>
                ))}
              </div>
              <button ref={closeRef} type="button" onClick={onClose} aria-label="Close calculator"
                className="ml-auto grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-neutral-700 transition-colors hover:border-accent hover:text-accent dark:text-neutral-200">
                <X size={16} />
              </button>
            </div>
            <h3 className="mt-3 text-base font-semibold text-neutral-900 sm:text-lg dark:text-white">{copy.title}</h3>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted-light dark:text-muted">{copy.body}</p>
          </header>

          <div ref={bodyRef} className="eng-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-16 pt-4 sm:px-6">
            <div className={tool === 'cut' ? '' : 'hidden'}>
              <EngineeringErrorBoundary><CutTool /></EngineeringErrorBoundary>
              {FIELD_NOTES.cut && <FieldNote text={FIELD_NOTES.cut} />}
            </div>
            <div className={tool === 'nest' ? '' : 'hidden'}>
              <EngineeringErrorBoundary><PlateTool /></EngineeringErrorBoundary>
              {FIELD_NOTES.nest && <FieldNote text={FIELD_NOTES.nest} />}
            </div>
          </div>
        </div>
      </div>,
      document.body,
    );
  };

/** True while the element is on screen AND not covered by the next stacked section. */
function useShowing<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  const [onTop, setOnTop] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { rootMargin: '80px' });
    io.observe(el);
    let raf = 0;
    const check = () => {
      raf = 0;
      const hit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight * 0.6);
      // the calculator overlay floats over the yard, so being under it still counts as showing
      setOnTop(!!hit && (el.contains(hit) || !!hit.closest('[data-eng-overlay]')));
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(check); };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    const timer = setInterval(queue, 800); // catches overlays like a preloader going away
    queue();
    return () => { io.disconnect(); window.removeEventListener('scroll', queue); window.removeEventListener('resize', queue); clearInterval(timer); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return [ref, inView && onTop] as const;
}

// ─────────────────────────────────────────────────────────────
// Engineering — the yard is the whole section. Everything floats on it.
// ─────────────────────────────────────────────────────────────
const CV_URL = cvFile; // put the PDF in /public

// Your own words from site. Leave a note empty ('') and it won't render.
const FIELD_NOTES: Record<Zone, string> = {
  career: '',
  cut: '',
  nest: '',
};

// Screen height available to the section (below a fixed navbar and the stack tab, if any).
const STAGE_H = 'max(560px, calc(100svh - var(--stack-top, 0px)))';

const EngineeringSection: React.FC = () => {
  const reduced = useReducedMotion();
  const [dark, Probe] = useDarkMode();
  const [stageRef, showing] = useShowing<HTMLDivElement>();
  const [mounted, setMounted] = useState(false);
  const [sound, setSound] = useState(true);
  const [run, setRun] = useState(0);
  const [drops, setDrops] = useState<Spawned[]>([]);
  const [calcOpen, setCalcOpen] = useState(false);
  const [bladeOut, setBladeOut] = useState(false);
  const [calcTool, setCalcTool] = useState<CalcTool>('cut');
  const [calcMounted, setCalcMounted] = useState(false); // stays true after the first pull, so inputs survive closing
  const idRef = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const audio = useMemo(() => new YardAudio(), []);
  const clickTone = useMemo(() => steelTone({ kind: 'angle', dims: { h: 65, b: 65, t: 6 }, length: 0.6, finish: 'mill', label: '' }), []);

  // the overlay covers the stage, so "showing" would pause the yard; keep it running while the calculator is open
  const live = showing || calcOpen;

  useEffect(() => { if (showing) setMounted(true); }, [showing]);
  useEffect(() => { audio.muted = !sound; }, [audio, sound]);
  useEffect(() => () => { audio.close(); clearTimeout(timer.current); }, [audio]);

  // browsers keep sound locked until the visitor's first tap or key press, anywhere on the page
  useEffect(() => {
    const unlock = () => audio.unlock();
    const opts = { capture: true, passive: true } as const;
    ['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.addEventListener(ev, unlock, opts));
    return () => ['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.removeEventListener(ev, unlock, opts));
  }, [audio]);

  // the drop starts by itself the first time the yard is really on screen
  useEffect(() => {
    if (!showing || run) return;
    const t = setTimeout(() => setRun(1), reduced ? 0 : 700);
    return () => clearTimeout(t);
  }, [showing, run, reduced]);

  const replay = () => {
    audio.unlock();
    setDrops([]);
    setRun((r) => r + 1);
  };

  const spawn = useCallback((list: YardDrop[]) => {
    const narrow = typeof window !== 'undefined' && window.innerWidth < NARROW_W;
    const [ox, , oz] = pileOffset(typeof window !== 'undefined' ? window.innerWidth : 0);
    setDrops((prev) => [...prev, ...list.map((d, k): Spawned => {
      const r = Math.random;
      return {
        ...d,
        length: narrow ? Math.min(d.length, NARROW_MAX_LEN) : d.length, // fits a portrait screen
        id: ++idRef.current,
        pos: reduced
          ? [ox + (r() - 0.5) * 1.6, 0.5 + (prev.length + k) * 0.3, oz + (r() - 0.5) * 1.2]
          : [ox + (r() - 0.5) * (narrow ? 1 : 2) + k * 0.05, 6.6 + k * 0.3, oz + (r() - 0.5) * 1.3 + (k - 1) * 0.22],
        rot: [(r() - 0.5) * 0.6, (r() - 0.5) * 0.7, (r() - 0.5) * 0.36],
        spin: reduced ? [0, 0, 0] : [(r() - 0.5) * 1.5, (r() - 0.5) * 1.2, (r() - 0.5) * 2.4],
      };
    })]);
  }, [reduced]);

  // pull the tape: the blade runs out, then the calculator rises
  const pull = () => {
    audio.unlock();
    audio.strike(clickTone, 0.3, -0.6, { thud: false, metal: true });
    setCalcMounted(true);
    setBladeOut(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCalcOpen(true), reduced ? 0 : 650);
  };

  // close: the sheet drops, then the blade snaps back into the case
  const closeCalc = useCallback(() => {
    setCalcOpen(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setBladeOut(false);
      audio.strike(clickTone, 0.22, -0.6, { thud: false, metal: true });
    }, reduced ? 0 : CALC_FADE_MS - 200);
  }, [audio, clickTone, reduced]);

  const pickTool = (t: CalcTool) => {
    if (t !== calcTool) audio.strike(clickTone, 0.18, 0, { thud: false, metal: true });
    setCalcTool(t);
  };

  const theme = SCENES[dark ? 'night' : 'day'];

  return (
    <section id="engineering" className="relative" style={{ overflow: 'clip' }} aria-label="Engineering">
      <EngStyles />
      <Probe />
      <h2 className="sr-only">Engineering</h2>

      {/* ── the yard: stays put behind everything while you scroll this section ── */}
      <div ref={stageRef} className="sticky z-0 overflow-hidden" style={{ top: 'var(--stack-top, 0px)', height: STAGE_H, background: theme.bg }}>
        {mounted && (
          <EngineeringErrorBoundary>
          <Canvas shadows dpr={[1, 1.5]} frameloop={live ? 'always' : 'never'}
            camera={{ position: [5.4, 3.2, 6.4], fov: 35, near: 0.1, far: 80 }}
            gl={{ antialias: true, powerPreference: 'high-performance' }}>
            <Suspense fallback={null}>
              <YardScene drops={drops} audio={audio} paused={!live} theme={theme} />
            </Suspense>
          </Canvas>
          </EngineeringErrorBoundary>
        )}
        {/* soft fades in the page colour so text and the tape read cleanly — no boxes */}
        <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[58%] bg-gradient-to-l from-panel-light/90 via-panel-light/45 to-transparent lg:block dark:from-[#171614]/90 dark:via-[#171614]/45" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[40%] bg-gradient-to-b from-panel-light/85 via-panel-light/45 to-transparent lg:hidden dark:from-[#171614]/85 dark:via-[#171614]/45" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[30%] bg-gradient-to-t from-panel-light/70 via-panel-light/20 to-transparent dark:from-[#171614]/70 dark:via-[#171614]/20" />
      </div>

      {/* ── everything on top of the yard; clicks fall through to the steel except on controls ── */}
      <div className="pointer-events-none relative z-10" style={{ marginTop: `calc(-1 * ${STAGE_H})` }}>
        <div className="relative" style={{ height: STAGE_H }}>
          <div className="pointer-events-auto absolute right-3 top-3 flex gap-1.5 sm:right-5 sm:top-5">
            <ToolBtn onClick={() => { audio.unlock(); setSound((s) => !s); }} label={sound ? 'Mute' : 'Sound on'} active={sound}>
              {sound ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </ToolBtn>
            <ToolBtn onClick={replay} label="Drop it again"><RotateCcw size={14} /></ToolBtn>
          </div>

          {/* the job, typed straight onto the yard (right on desktop, top on phones) */}
          <div className="absolute left-5 right-16 top-5 sm:left-8 sm:top-8 lg:left-auto lg:right-12 lg:top-1/2 lg:w-[min(460px,40%)] lg:-translate-y-[58%]">
            <TypedJob key={run} run={run} reduced={reduced} onDrop={spawn} />
            {FIELD_NOTES.career && <FieldNote text={FIELD_NOTES.career} />}
          </div>

          {/* the tape, bottom-left — clear of the job text and the CV button */}
          <div className="absolute bottom-6 left-4 sm:bottom-8 sm:left-8 lg:bottom-10 lg:left-12"
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
            <TapeMeasure out={bladeOut} onPull={pull} />
          </div>
        </div>
      </div>

      {calcMounted && <CalcOverlay open={calcOpen} tool={calcTool} onTool={pickTool} onClose={closeCalc} />}
    </section>
  );
};

const FieldNote: React.FC<{ text: string }> = ({ text }) => (
  <blockquote className="mt-5 border-l-2 border-accent pl-3 text-xs italic leading-relaxed text-neutral-700 dark:text-neutral-300">
    <span className="mb-1 block font-mono text-[10px] not-italic uppercase tracking-wider text-accent">Field note · GTP</span>
    {text}
  </blockquote>
);

// Keyframes + blueprint grid. Everything turns off under prefers-reduced-motion.
const EngStyles = () => (
  <style>{`
.eng-grid {
  background-image:
    linear-gradient(rgba(127,127,127,.16) 1px, transparent 1px),
    linear-gradient(90deg, rgba(127,127,127,.16) 1px, transparent 1px),
    linear-gradient(rgba(127,127,127,.07) 1px, transparent 1px),
    linear-gradient(90deg, rgba(127,127,127,.07) 1px, transparent 1px);
  background-size: 100px 100px, 100px 100px, 20px 20px, 20px 20px;
}
.eng-draw { stroke-dasharray: 1; stroke-dashoffset: 1; animation: engDraw 1.4s cubic-bezier(.6,0,.2,1) forwards; }
.eng-fill { opacity: 0; animation: engFill .35s ease forwards; }
.eng-cut  { animation: engCut .55s cubic-bezier(.2,.8,.2,1) both; }
.eng-cut.eng-static { animation: none; }
.eng-weld { transform-box: fill-box; transform-origin: center; animation: engWeld 1.1s ease-out forwards; }
.eng-pulse { transform-box: fill-box; transform-origin: center; animation: engPulse 2s ease-out infinite; }
.eng-caret { animation: engCaret 1s steps(1) infinite; }
.eng-meter { transition: width .8s cubic-bezier(.2,.8,.2,1); }
.eng-bar-in { animation: engBarIn .45s cubic-bezier(.2,.8,.2,1) both; }
.eng-piece { transform-origin: left center; animation: engPiece .5s cubic-bezier(.2,.8,.2,1) both; }
.eng-pop { display: inline-block; animation: engPop .45s cubic-bezier(.3,1.6,.5,1) both; }
.eng-morph { transition: d .45s cubic-bezier(.2,.8,.2,1); }
.eng-dock { animation: engDock .32s cubic-bezier(.2,.8,.2,1) both; }
.eng-drawer { animation: engDrawer .45s cubic-bezier(.2,.8,.2,1) both; }
.eng-ring    { animation: engRing 4s ease-out infinite; }
.eng-breathe { animation: engBreathe 4s ease-in-out infinite; }
.eng-glow-still { box-shadow: 0 0 18px 3px rgba(251,191,36,.35); }

/* the tape blade: real ticks every 8px, big ticks every 40px; it peeks out, then runs */
.eng-blade {
  width: 15px;
  background-color: #fcd34d;
  background-image:
    repeating-linear-gradient(90deg, rgba(69,26,3,.85) 0 1px, transparent 1px 6px),
    repeating-linear-gradient(90deg, rgba(69,26,3,.95) 0 1.5px, transparent 1.5px 30px);
  background-size: 100% 5px, 100% 9px;
  background-repeat: repeat-x;
  transition: width .7s cubic-bezier(.2,.9,.2,1.08);
  animation: engPeek 4s ease-in-out infinite;
}
.eng-blade.is-out { width: min(calc(100vw - 6rem), 270px); animation: none; }
.eng-blade.is-still { animation: none; transition: none; }
.eng-tape-edge {
  background-color: #fbbf24;
  background-image: repeating-linear-gradient(90deg, rgba(69,26,3,.7) 0 1px, transparent 1px 10px);
}

/* the markup allowance: hatched amber, readable without colour */
.eng-allow {
  background-color: #fbbf24;
  background-image: repeating-linear-gradient(45deg, rgba(120,53,15,.26) 0 3px, rgba(0,0,0,0) 3px 7px);
}

/* the drawing office scrolls in its own ink, not the browser's grey */
.eng-scroll { scrollbar-width: thin; scrollbar-color: rgba(59,130,246,.65) rgba(127,127,127,.12); }
.eng-scroll::-webkit-scrollbar { width: 10px; height: 10px; }
.eng-scroll::-webkit-scrollbar-track { background: rgba(127,127,127,.12); border-radius: 999px; }
.eng-scroll::-webkit-scrollbar-thumb {
  background: linear-gradient(180deg, #60a5fa, #1d4ed8);
  border: 2px solid transparent; background-clip: padding-box; border-radius: 999px;
}
.eng-scroll::-webkit-scrollbar-thumb:hover { background: linear-gradient(180deg, #93c5fd, #2563eb); background-clip: padding-box; }
.eng-scroll::-webkit-scrollbar-corner { background: transparent; }

/* desktop: two docked panes, each scrolling on its own — the plan never leaves the screen */
@media (min-width: 1024px) {
  .eng-cut-panes { height: clamp(430px, calc(100vh - 26rem), 780px); grid-template-rows: minmax(0, 1fr); }
  .eng-cut-pane { min-height: 0; overflow-y: auto; }
  .eng-pane-head { position: sticky; top: 0; z-index: 5; }
}

@keyframes engDraw  { to { stroke-dashoffset: 0; } }
@keyframes engFill  { to { opacity: 1; } }
@keyframes engCut   { from { clip-path: inset(0 100% 0 0); filter: brightness(1.8); } to { clip-path: inset(0 0 0 0); filter: none; } }
@keyframes engWeld  { 0% { opacity: 1; transform: scale(.4); } 100% { opacity: 0; transform: scale(2.2); } }
@keyframes engPulse { 0% { opacity: .8; transform: scale(.8); } 100% { opacity: 0; transform: scale(1.6); } }
@keyframes engCaret { 50% { opacity: 0; } }
@keyframes engBarIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes engPiece { from { opacity: 0; transform: scaleX(0); } to { opacity: 1; transform: none; } }
@keyframes engPop   { from { opacity: 0; transform: scale(.6); } to { opacity: 1; transform: none; } }
@keyframes engDock  { from { transform: translateY(100%); } to { transform: none; } }
@keyframes engDrawer { from { opacity: 0; transform: translateY(-14px); } to { opacity: 1; transform: none; } }
/* one 4 s loop: the case swells and glows, the blade peeks at the top of the breath, a ring goes out */
@keyframes engBreathe {
  0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(251,191,36,0); }
  50% { transform: scale(1.07); box-shadow: 0 0 20px 5px rgba(251,191,36,.55); }
}
@keyframes engPeek { 0%, 40%, 74%, 100% { width: 15px; } 52% { width: 46px; } 58% { width: 39px; } 64% { width: 42px; } }
@keyframes engRing { 0%, 46% { opacity: 0; transform: scale(1); } 50% { opacity: .7; transform: scale(1); } 85%, 100% { opacity: 0; transform: scale(1.6); } }

@media (prefers-reduced-motion: reduce) {
  .eng-draw, .eng-fill, .eng-cut, .eng-weld, .eng-pulse, .eng-caret, .eng-bar-in, .eng-piece, .eng-pop, .eng-dock, .eng-drawer, .eng-ring, .eng-breathe {
    animation: none !important; opacity: 1; stroke-dashoffset: 0;
  }
  .eng-meter, .eng-morph { transition: none; }
}
`}</style>
);

export default EngineeringSection;
