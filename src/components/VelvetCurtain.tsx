import React, { useEffect, useRef } from 'react';
import type { MotionValue } from 'framer-motion';
import {
  DARK_PALETTE,
  LIGHT_PALETTE,
  mixPalette,
  renderCurtain,
} from './curtainRenderer';

interface VelvetCurtainProps {
  progress: MotionValue<number>;
  /** Fraction of the width the leading edge travels. 0.7 → ends at 30%. */
  travel?: number;
  /** Gap between the hem and the bottom edge, as a fraction of height. */
  hemGap?: number;
}

// 128×128 tile of fine light/dark specks → the pile of the velvet
function makeGrainTile(): HTMLCanvasElement {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const r = Math.random();
    const light = r > 0.5;
    const o = i * 4;
    const v = light ? 255 : 0;
    img.data[o] = v;
    img.data[o + 1] = v;
    img.data[o + 2] = v;
    img.data[o + 3] = (light ? 20 : 26) * Math.random() + 4;
  }
  g.putImageData(img, 0, 0);
  return c;
}

const VelvetCurtain: React.FC<VelvetCurtainProps> = ({
  progress,
  travel = 0.7,
  hemGap = 0.02,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const buffer = document.createElement('canvas');
    const bctx = buffer.getContext('2d');
    if (!bctx) return;

    const grain = makeGrainTile();
    const grainPattern = ctx.createPattern(grain, 'repeat');

    const reduceMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const wind = reduceMotion ? 0 : 1;

    // ---------- state ----------
    let cssW = 0;
    let cssH = 0;
    let dpr = 1;
    let scale = 0.4; // low-res buffer scale (adaptive)
    let maxScale = 0.5;
    let bw = 0;
    let bh = 0;
    let image: ImageData | null = null;

    let dark = wrap.closest('.dark') !== null;
    let themeMix = dark ? 1 : 0;

    let lag = 0;
    let lagVel = 0;
    let prevEdge = travel * cssW * progress.get();
    let lastTime = performance.now();
    let lastDraw = 0;
    let t = Math.random() * 20; // random wind phase per visit
    let frameCost = 6;
    let frames = 0;
    let visible = true;
    let raf = 0;
    let dirty = true;

    // ---------- sizing ----------
    const allocBuffer = () => {
      bw = Math.max(32, Math.round(cssW * scale));
      bh = Math.max(32, Math.round(cssH * scale));
      buffer.width = bw;
      buffer.height = bh;
      image = bctx.createImageData(bw, bh);
      dirty = true;
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      cssW = rect.width;
      cssH = rect.height;
      // keep big screens at 1x (the cloth is soft), phones up to 1.5x
      dpr = Math.min(window.devicePixelRatio || 1, cssW > 900 ? 1 : 1.5);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      maxScale = Math.min(0.55, Math.sqrt(190000 / (cssW * cssH)));
      scale = Math.min(maxScale, Math.sqrt(140000 / (cssW * cssH)), 0.5);
      prevEdge = travel * cssW * progress.get();
      allocBuffer();
    };

    // ---------- theme ----------
    const readTheme = () => {
      dark = wrap.closest('.dark') !== null;
      dirty = true;
    };
    const themeObserver = new MutationObserver(readTheme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    if (document.body) {
      themeObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }

    // ---------- frame ----------
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible || document.hidden || !image) return;
      if (now - lastDraw < 14) return; // cap at ~60fps on 120Hz screens
      const dt = Math.min((now - lastTime) / 1000, 1 / 30);
      lastTime = now;
      lastDraw = now;

      const p = progress.get();
      const edge = travel * cssW * p;
      const vel = dt > 0 ? (edge - prevEdge) / dt : 0;
      prevEdge = edge;

      // hem drag: spring towards a target proportional to the speed
      const target = Math.max(-cssW * 0.07, Math.min(cssW * 0.07, -vel * 0.085));
      const acc = 34 * (target - lag) - 3.4 * lagVel;
      lagVel += acc * dt;
      lag += lagVel * dt;

      const settled =
        Math.abs(lag) < 0.02 && Math.abs(lagVel) < 0.02 && Math.abs(vel) < 0.01;
      if (wind === 0 && settled && !dirty) return;
      dirty = false;

      t += dt;
      const goal = dark ? 1 : 0;
      themeMix += (goal - themeMix) * Math.min(1, dt * 7);
      if (Math.abs(goal - themeMix) < 0.002) themeMix = goal;

      const t0 = performance.now();
      renderCurtain(image.data, bw, bh, {
        width: cssW,
        height: cssH,
        progress: p,
        travel,
        time: t,
        lag,
        wind,
        palette: mixPalette(LIGHT_PALETTE, DARK_PALETTE, themeMix),
        hemGap,
      });
      bctx.putImageData(image, 0, 0);

      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(buffer, 0, 0, bw, bh, 0, 0, canvas.width, canvas.height);

      // fine velvet pile, only painted where there is cloth
      if (grainPattern) {
        ctx.globalCompositeOperation = 'source-atop';
        ctx.save();
        ctx.translate((edge * dpr) % 128, 0);
        ctx.fillStyle = grainPattern;
        ctx.fillRect(-128, 0, canvas.width + 128, canvas.height);
        ctx.restore();
        ctx.globalCompositeOperation = 'source-over';
      }

      // adaptive resolution: stay smooth on weak phones
      frameCost = frameCost * 0.9 + (performance.now() - t0) * 0.1;
      frames++;
      if (frames % 40 === 0) {
        if (frameCost > 11 && scale > 0.24) {
          scale = Math.max(0.24, scale * 0.85);
          allocBuffer();
        } else if (frameCost < 4 && scale < maxScale * 0.98) {
          scale = Math.min(maxScale, scale * 1.1);
          allocBuffer();
        }
      }
    };

    // ---------- wiring ----------
    resize();
    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(resize);
    });
    ro.observe(wrap);

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible) {
          lastTime = performance.now();
          dirty = true;
        }
      },
      { threshold: 0 },
    );
    io.observe(wrap);

    const unsubscribe = progress.on('change', () => {
      dirty = true;
    });

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      io.disconnect();
      themeObserver.disconnect();
      unsubscribe();
    };
  }, [progress, travel, hemGap]);

  return (
    <div ref={wrapRef} className="velvet-curtain" aria-hidden="true">
      <canvas ref={canvasRef} className="velvet-curtain__canvas" />
    </div>
  );
};

export default VelvetCurtain;