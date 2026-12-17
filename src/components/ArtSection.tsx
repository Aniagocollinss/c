import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useAnimation, useInView, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Sun, X } from 'lucide-react';

/* ------------------------------------------------------------------ */
/* Your pieces. Images live in /public/ (e.g. public/images/AA.jpg ->   */
/* src: '/images/AA.jpg').                                              */
/* `size` and `year` are optional: fill them in and they show on the    */
/* museum label.                                                        */
/* ------------------------------------------------------------------ */

const ARTIST = 'Collins';

type Piece = {
  id: string;
  title: string;
  medium: string;
  note: string;
  src: string;
  kind: 'frame' | 'window';
  /** Glass piece only: the same work lying flat, without light behind it. */
  unlitSrc?: string;
  size?: string;
  year?: string;
  /** Relative size on the wall (1 = standard). */
  scale: number;
  /** Small vertical offset in px so the hang feels natural, not grid-perfect. */
  nudge: number;
};

const PIECES: Piece[] = [
  {
    id: 'aa',
    title: 'Wrinkles',
    medium: 'Ballpoint pen on paper',
    note: 'Each wrinkle and strand of hair is drawn stroke by stroke with a single ballpoint pen.',
    src: '/images/AA.JPG',
    kind: 'frame',
    scale: 1,
    nudge: -8,
  },
  {
    id: 'bb',
    title: 'Lady in Blue',
    medium: 'Ballpoint pen on paper',
    note: 'The checked fabric, braids and beads are all worked in the same blue pen.',
    src: '/images/BB.JPG',
    kind: 'frame',
    scale: 0.92,
    nudge: 10,
  },
  {
    id: 'cc',
    title: 'Freedom',
    medium: 'Ballpoint pen on paper',
    note: 'Every tone here, from the glasses to the border, is built up from layers of small ballpoint strokes.',
    src: '/images/CC.JPG',
    kind: 'frame',
    scale: 0.97,
    nudge: -2,
  },
  {
    id: 'dd',
    title: 'Hidden in the Light',
    medium: 'Tape on Glass',
    note: 'Layers of masking tape on a sheet of glass. Flat on the ground it is just tape. Held up to the sky, the layers turn into a face.',
    src: '/images/DD.JPG',
    unlitSrc: '/images/AZZ.JPG',
    kind: 'frame',
    scale: 1.02,
    nudge: 4,
  },
];

/* ------------------------------------------------------------------ */
/* Room pieces                                                          */
/* ------------------------------------------------------------------ */

// Fine plaster grain for the wall.
const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.09 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

const RAIL_H = 34; // ceiling track height in px

/** Each lamp breathes on its own slow cycle, so the row never pulses in unison. */
const pulseTiming = (index: number) => ({
  duration: 3.4 + index * 0.55,
  ease: 'easeInOut' as const,
  repeat: Infinity,
  delay: index * 0.4,
});

/** Warm pool of light on the wall behind a piece, breathing with its lamp. */
const LightPool: React.FC<{ index: number }> = ({ index }) => {
  const reduce = useReducedMotion();
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute -inset-[35%] -z-10 bg-[radial-gradient(ellipse_at_center,rgba(255,208,150,0.26),transparent_62%)]"
      animate={reduce ? undefined : { opacity: [0.55, 1, 0.55] }}
      transition={pulseTiming(index)}
    />
  );
};

/** Ceiling spot + the cone of light it throws down onto the piece. */
const SpotLight: React.FC<{ index: number }> = ({ index }) => {
  const reduce = useReducedMotion();
  const beamRef = useRef<HTMLDivElement>(null);
  const inView = useInView(beamRef, { once: true, amount: 0.3 });
  const beam = useAnimation();

  // Fade the beam in once, then let it glow in and out forever.
  useEffect(() => {
    if (!inView) return;
    let cancelled = false;
    (async () => {
      await beam.start({ opacity: 1, transition: { duration: 0.9, delay: 0.25 + index * 0.22 } });
      if (cancelled || reduce) return;
      beam.start({ opacity: [1, 0.5, 1], transition: pulseTiming(index) });
    })();
    return () => {
      cancelled = true;
      beam.stop();
    };
  }, [inView, reduce, index, beam]);

  return (
    <>
      {/* Fixture hanging from the track */}
      <div className="absolute left-1/2 z-30 -translate-x-1/2" style={{ top: RAIL_H - 4 }}>
        {/* Halo around the bulb */}
        <div className="pointer-events-none absolute left-1/2 top-[36px] -translate-x-1/2 -translate-y-1/2">
          <motion.div
            className="h-20 w-20 rounded-full bg-[radial-gradient(circle,rgba(255,226,176,0.85)_0%,rgba(255,196,110,0.35)_35%,transparent_70%)]"
            animate={reduce ? undefined : { opacity: [0.45, 1, 0.45], scale: [0.85, 1.25, 0.85] }}
            transition={pulseTiming(index)}
          />
        </div>
        <div className="mx-auto h-3 w-1.5 bg-[#1a1714]" />
        <div className="h-6 w-5 rounded-b-md rounded-t-sm bg-gradient-to-b from-[#3a342e] to-[#1a1714] shadow-[0_2px_4px_rgba(0,0,0,0.6)]" />
        <motion.div
          className="mx-auto -mt-0.5 h-1 w-4 rounded-full bg-[#ffe2b0] shadow-[0_0_10px_3px_rgba(255,214,150,0.7)]"
          animate={reduce ? undefined : { opacity: [0.75, 1, 0.75] }}
          transition={pulseTiming(index)}
        />
      </div>
      {/* Beam (one element only, so the blend mode still reaches the wall behind it) */}
      <motion.div
        ref={beamRef}
        aria-hidden
        className="pointer-events-none absolute left-1/2 z-10 w-[230%] -translate-x-1/2 mix-blend-soft-light blur-[6px] dark:mix-blend-screen"
        style={{
          top: RAIL_H + 26,
          bottom: '12%',
          clipPath: 'polygon(46% 0, 54% 0, 100% 100%, 0 100%)',
          background: 'linear-gradient(to bottom, var(--beam), var(--beam-mid) 60%, transparent 100%)',
        }}
        initial={{ opacity: 0 }}
        animate={beam}
      />
    </>
  );
};

const Placard: React.FC<{ piece: Piece }> = ({ piece }) => (
  <div className="mx-auto mt-4 w-fit max-w-full rounded-[2px] bg-[#f4efe6] px-2.5 py-1.5 text-left shadow-[0_2px_5px_rgba(0,0,0,0.5)]">
    <p className="truncate text-[10px] font-semibold leading-tight text-neutral-800">{piece.title}</p>
    <p className="truncate text-[9px] leading-tight text-neutral-500">{piece.medium}</p>
  </div>
);

const FramedArt: React.FC<{ piece: Piece }> = ({ piece }) => (
  <div className="rounded-[3px] bg-gradient-to-br from-[#3b2c21] via-[#2a1f17] to-[#160f0b] p-[7px] shadow-[0_26px_40px_-12px_rgba(0,0,0,0.75),0_6px_10px_rgba(0,0,0,0.35)] ring-1 ring-black/50 transition-shadow duration-300 group-hover:shadow-[0_38px_55px_-14px_rgba(0,0,0,0.85),0_8px_14px_rgba(0,0,0,0.4)] sm:p-[9px]">
    {/* Mat board */}
    <div className="bg-[#f8f5ef] p-[9%] shadow-[inset_0_2px_6px_rgba(0,0,0,0.3)]">
      <Magnifier
        src={piece.src}
        alt={piece.title}
        zoom={2.4}
        mouseOnly
        maxLens={150}
        imgClassName="block w-full shadow-[0_0_0_1px_rgba(0,0,0,0.08)]"
      />
    </div>
  </div>
);

const WindowArt: React.FC<{ piece: Piece }> = ({ piece }) => (
  <div className="relative">
    {/* Painted window frame */}
    <div className="rounded-[3px] bg-[#ebe5da] p-[8px] shadow-[0_26px_40px_-12px_rgba(0,0,0,0.75),inset_0_0_0_1px_rgba(0,0,0,0.08)] sm:p-[10px]">
      <div className="relative aspect-[4/5] overflow-hidden shadow-[inset_0_3px_8px_rgba(0,0,0,0.35)]">
        <img
          src={piece.src}
          alt={piece.title}
          loading="lazy"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
        />
        {/* Glass sheen */}
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,rgba(255,255,255,0.28)_0%,transparent_32%,transparent_70%,rgba(255,255,255,0.12)_100%)]" />
        {/* Mullions */}
        <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[5px] -translate-x-1/2 bg-[#ebe5da] shadow-[0_0_3px_rgba(0,0,0,0.3)]" />
        <div className="pointer-events-none absolute inset-x-0 top-[42%] h-[5px] bg-[#ebe5da] shadow-[0_0_3px_rgba(0,0,0,0.3)]" />
      </div>
    </div>
    {/* Sill */}
    <div className="mx-[-8%] h-3 rounded-[2px] bg-gradient-to-b from-[#efe9de] to-[#c9c1b3] shadow-[0_10px_14px_-4px_rgba(0,0,0,0.6)]" />
  </div>
);

/** One bay of the room: ceiling spot, beam, the piece and its label. */
const Bay: React.FC<{ piece: Piece; index: number; width: string; onOpen: () => void; className?: string }> = ({
  piece,
  index,
  width,
  onOpen,
  className = '',
}) => (
  <div className={`relative flex h-full shrink-0 flex-col items-center ${className}`} style={{ width }}>
    <SpotLight index={index} />
    <div className="flex w-full flex-1 items-center justify-center pb-[calc(13svh+52px)] pt-[235px] sm:pt-[270px] lg:pt-[185px]">
      <motion.button
        type="button"
        onClick={onOpen}
        aria-label={`Step closer to ${piece.title}`}
        whileHover={{ y: -4 }}
        transition={{ type: 'spring', stiffness: 300, damping: 24 }}
        className="group relative z-20 w-full cursor-zoom-in text-left"
        style={{ translate: `0 ${piece.nudge}px` }}
      >
        {/* Warm pool of light on the wall behind the piece */}
        <LightPool index={index} />
        {piece.kind === 'frame' ? <FramedArt piece={piece} /> : <WindowArt piece={piece} />}
        <Placard piece={piece} />
      </motion.button>
    </div>
  </div>
);

/* ------------------------------------------------------------------ */
/* The room                                                             */
/* ------------------------------------------------------------------ */

const GalleryRoom: React.FC<{ onOpen: (index: number) => void }> = ({ onOpen }) => {
  const roomRef = useRef<HTMLDivElement>(null);

  // Full-bleed, whatever layout the section sits in: measure where the section starts on
  // the page and stretch the room from the left edge to the right edge of the viewport.
  // (clientWidth excludes the scrollbar, so there's no sideways scrolling.)
  const [bleed, setBleed] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const host = roomRef.current?.parentElement;
    if (!host) return;
    const measure = () =>
      setBleed({
        left: host.getBoundingClientRect().left,
        width: document.documentElement.clientWidth,
      });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    ro.observe(document.documentElement);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  // Torch-like light that follows the cursor, without re-rendering React.
  const moveLight = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = roomRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--lx', `${e.clientX - r.left}px`);
    el.style.setProperty('--ly', `${e.clientY - r.top}px`);
  };
  const resetLight = () => {
    roomRef.current?.style.setProperty('--lx', '50%');
    roomRef.current?.style.setProperty('--ly', '50%');
  };

  return (
    <div
      ref={roomRef}
      onMouseMove={moveLight}
      onMouseLeave={resetLight}
      className={[
        'relative h-[100svh] min-h-[620px] overflow-hidden transition-colors duration-500',
        // Light mode: bright gallery. Dark mode: moody room.
        'bg-[#ece5da] [--beam:rgba(255,190,115,0.5)] [--beam-mid:rgba(255,190,115,0.14)] [--torch:rgba(70,48,25,0.13)]',
        'dark:bg-[#2b2520] dark:[--beam:rgba(255,214,160,0.42)] dark:[--beam-mid:rgba(255,214,160,0.10)] dark:[--torch:rgba(6,4,2,0.38)]',
      ].join(' ')}
      style={{
        backgroundImage: GRAIN,
        width: bleed ? bleed.width : '100vw',
        marginLeft: bleed ? -bleed.left : 0,
        maxWidth: 'none',
      }}
    >
      {/* Ceiling shadow */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[35%] bg-gradient-to-b from-black/[0.12] to-transparent dark:from-black/55" />

      {/* Ceiling track */}
      <div
        className="absolute inset-x-0 top-0 z-30 bg-[#191613] shadow-[0_3px_8px_rgba(0,0,0,0.6)]"
        style={{ height: RAIL_H }}
      >
        <div className="absolute inset-x-0 bottom-1.5 h-1 bg-gradient-to-b from-[#4a423a] to-[#2a2520]" />
      </div>

      {/* Wall text, the way exhibitions title a room */}
      <div
        className="pointer-events-none absolute inset-x-0 z-30 px-5 sm:px-8 lg:right-auto lg:w-[300px] lg:px-10"
        style={{ top: RAIL_H + 64 }}
      >
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8 }}
        >
          <p className="text-[10px] uppercase tracking-[0.32em] text-[#8a7a62] dark:text-[#a8997f] sm:text-[11px]">
            03 / Artworks
          </p>
          <h2 className="mt-2 max-w-md font-serif text-[24px] leading-[1.12] text-[#2a221b] dark:text-[#f1e8d9] dark:[text-shadow:0_2px_12px_rgba(0,0,0,0.6)] sm:text-3xl lg:text-[28px] xl:text-[34px]">
            Capturing people through art…
          </h2>
          <span aria-hidden className="mt-3 block h-px w-10 bg-[#8a7a62]/60 dark:bg-[#a8997f]/60" />
          <p className="mt-2.5 max-w-[22rem] text-xs leading-relaxed text-[#6b5e4d] dark:text-[#b8ab97] sm:text-[13px]">
            Ballpoint pen, one layer of strokes at a time. The fourth is tape on glass, made to glow in sunlight.
          </p>
        </motion.div>
      </div>

      {/* Desktop / tablet: the four bays side by side */}
      <div className="relative z-20 hidden h-full items-stretch justify-center gap-[3vw] px-10 [--bw:16vw] md:flex lg:pl-[300px] lg:pr-8 lg:[--bw:12vw] xl:[--bw:15vw]">
        {PIECES.map((p, i) => (
          <Bay
            key={p.id}
            piece={p}
            index={i}
            onOpen={() => onOpen(i)}
            width={`clamp(130px, calc(min(var(--bw), 26svh) * ${p.scale}), 290px)`}
          />
        ))}
      </div>

      {/* Phones: walk along the wall */}
      <div className="relative z-20 flex h-full snap-x snap-mandatory gap-[14vw] overflow-x-auto px-[20vw] [scrollbar-width:none] md:hidden [&::-webkit-scrollbar]:hidden">
        {PIECES.map((p, i) => (
          <Bay
            key={p.id}
            piece={p}
            index={i}
            onOpen={() => onOpen(i)}
            width={`min(60vw, calc(28svh * ${p.scale}))`}
            className="snap-center"
          />
        ))}
      </div>

      {/* Torch: darkens the room except where the cursor points */}
      <div
        className="pointer-events-none absolute inset-0 z-[25]"
        style={{
          background:
            'radial-gradient(700px circle at var(--lx, 50%) var(--ly, 50%), transparent 0%, transparent 30%, var(--torch) 85%)',
        }}
      />

      {/* Skirting + floor in perspective */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[26]" style={{ height: '13svh', minHeight: 80 }}>
        <div className="h-3 bg-[#ddd4c6] shadow-[0_-1px_3px_rgba(0,0,0,0.2)] dark:bg-[#3a332c] dark:shadow-[0_-1px_2px_rgba(0,0,0,0.4)]" />
        <div className="relative h-[calc(100%-12px)] overflow-hidden [perspective:420px]">
          <div
            className="absolute -inset-x-[40%] -bottom-[60%] top-0 origin-top bg-[repeating-linear-gradient(90deg,#b88a5c_0px,#b88a5c_86px,#a37750_86px,#a37750_88px)] dark:bg-[repeating-linear-gradient(90deg,#5c412b_0px,#5c412b_86px,#4a3322_86px,#4a3322_88px)]"
            style={{ transform: 'rotateX(58deg)' }}
          />
          {/* Light reflected on the floor + depth shading */}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_90%_at_50%_0%,rgba(255,205,150,0.14),transparent_70%)]" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-black/5 to-black/20 dark:from-black/50 dark:via-black/15 dark:to-black/45" />
        </div>
      </div>

      <p className="pointer-events-none absolute inset-x-0 bottom-[calc(13svh+14px)] z-30 text-center text-[11px] text-[#7d705f] dark:text-[#bfb3a3]">
        <span className="hidden md:inline">Hover a piece to look closer. Click to step up to it.</span>
        <span className="md:hidden">Swipe along the wall. Tap a piece to step up to it.</span>
      </p>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Magnifier                                                            */
/* ------------------------------------------------------------------ */

type Lens = { x: number; y: number; w: number; h: number; touch: boolean };

type MagnifierProps = {
  src: string;
  alt: string;
  zoom?: number;
  /** On the wall the loupe follows the mouse only, so touch can still scroll. */
  mouseOnly?: boolean;
  imgClassName?: string;
  maxLens?: number;
};

const Magnifier: React.FC<MagnifierProps> = ({
  src,
  alt,
  zoom = 2.6,
  mouseOnly = false,
  imgClassName = 'block max-h-[62vh] w-auto max-w-full rounded-sm shadow-2xl md:max-h-[78vh]',
  maxLens = 190,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [lens, setLens] = useState<Lens | null>(null);

  const track = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' && (mouseOnly || e.buttons === 0)) return; // touch: only while pressed
    const r = ref.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return setLens(null);
    setLens({ x, y, w: r.width, h: r.height, touch: e.pointerType !== 'mouse' });
  };

  const size = lens ? Math.round(Math.min(maxLens, Math.max(110, lens.w * 0.4))) : 0;

  return (
    <div
      ref={ref}
      onPointerDown={track}
      onPointerMove={track}
      onPointerLeave={() => setLens(null)}
      onPointerUp={(e) => e.pointerType !== 'mouse' && setLens(null)}
      onPointerCancel={() => setLens(null)}
      className={`relative select-none ${mouseOnly ? '' : 'touch-none'} ${
        lens && !lens.touch ? 'cursor-none' : 'cursor-zoom-in'
      }`}
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        className={imgClassName}
      />
      {lens && (
        <div
          className="pointer-events-none absolute z-40 rounded-full border-[3px] border-white/90 shadow-[0_12px_30px_rgba(0,0,0,0.55)]"
          style={{
            width: size,
            height: size,
            left: lens.x - size / 2,
            // On touch, float the lens above the finger so it isn't hidden.
            top: lens.y - size / 2 - (lens.touch ? size * 0.8 : 0),
            backgroundImage: `url(${src})`,
            backgroundRepeat: 'no-repeat',
            backgroundSize: `${lens.w * zoom}px ${lens.h * zoom}px`,
            backgroundPosition: `${-(lens.x * zoom - size / 2)}px ${-(lens.y * zoom - size / 2)}px`,
          }}
        />
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Stepping closer: dark viewing room with a museum label               */
/* ------------------------------------------------------------------ */

const Viewer: React.FC<{ index: number | null; onClose: () => void; onNav: (dir: 1 | -1) => void }> = ({
  index,
  onClose,
  onNav,
}) => {
  const [lit, setLit] = useState(true);
  const piece = index === null ? null : PIECES[index];

  useEffect(() => setLit(true), [index]);

  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') onNav(1);
      if (e.key === 'ArrowLeft') onNav(-1);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [index, onClose, onNav]);

  const src = piece ? (piece.unlitSrc && !lit ? piece.unlitSrc : piece.src) : '';

  return (
    <AnimatePresence>
      {piece && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={piece.title}
          className="fixed inset-0 z-50 overflow-y-auto bg-[#ebe5db] dark:bg-[#0f0d0b]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          {/* Overhead light pooling on the piece */}
          <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_40%_35%,rgba(255,255,255,0.7),transparent_60%)] dark:bg-[radial-gradient(ellipse_at_40%_35%,rgba(255,236,205,0.10),transparent_60%)]" />

          <div className="relative flex min-h-full flex-col items-center justify-center gap-8 px-4 pb-24 pt-16 md:flex-row md:pb-16 md:gap-12 md:px-16">
            <motion.div
              key={`${piece.id}-${lit}`}
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 220, damping: 26 }}
              onClick={(e) => e.stopPropagation()}
              className="flex min-w-0 justify-center"
            >
              <Magnifier src={src} alt={piece.title} />
            </motion.div>

            {/* Museum label */}
            <motion.aside
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm shrink-0 rounded-sm bg-[#fbf9f5] p-5 text-neutral-800 shadow-2xl ring-1 ring-black/5 md:w-72"
            >
              <p className="text-[11px] uppercase tracking-[0.18em] text-neutral-500">
                {ARTIST}
                {piece.year ? `, ${piece.year}` : ''}
              </p>
              <h3 className="mt-2 font-serif text-xl font-semibold leading-snug">{piece.title}</h3>
              <p className="mt-1 text-sm italic text-neutral-600">{piece.medium}</p>
              {piece.size && <p className="text-xs text-neutral-500">{piece.size}</p>}
              <p className="mt-4 text-sm leading-relaxed text-neutral-700">{piece.note}</p>

              {piece.unlitSrc && (
                <button
                  type="button"
                  onClick={() => setLit((l) => !l)}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-neutral-900 px-4 py-2.5 text-sm text-white transition-opacity hover:opacity-85"
                >
                  <Sun size={15} />
                  {lit ? 'See it without the light' : 'Hold it up to the sky'}
                </button>
              )}

              <p className="mt-5 border-t border-neutral-300 pt-3 text-[11px] text-neutral-500">
                <span className="hidden md:inline">
                  Move over the piece to look closer at the {piece.kind === 'frame' ? 'details' : 'layers'}.
                </span>
                <span className="md:hidden">Press and drag on the piece to look closer.</span>
              </p>
            </motion.aside>
          </div>

          {/* Controls */}
          <button
            type="button"
            aria-label="Step back"
            onClick={onClose}
            className="fixed right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-black/10 text-neutral-900 backdrop-blur hover:bg-black/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
          >
            <X size={20} />
          </button>
          <button
            type="button"
            aria-label="Previous piece"
            onClick={(e) => {
              e.stopPropagation();
              onNav(-1);
            }}
            className="fixed left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/10 text-neutral-900 backdrop-blur hover:bg-black/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20 max-md:top-auto max-md:bottom-4 max-md:translate-y-0"
          >
            <ChevronLeft size={22} />
          </button>
          <button
            type="button"
            aria-label="Next piece"
            onClick={(e) => {
              e.stopPropagation();
              onNav(1);
            }}
            className="fixed right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/10 text-neutral-900 backdrop-blur hover:bg-black/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20 max-md:top-auto max-md:bottom-4 max-md:translate-y-0"
          >
            <ChevronRight size={22} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/* ------------------------------------------------------------------ */
/* Section                                                             */
/* ------------------------------------------------------------------ */

const ArtSection: React.FC = () => {
  const [open, setOpen] = useState<number | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const nav = useCallback(
    (dir: 1 | -1) => setOpen((i) => (i === null ? i : (i + dir + PIECES.length) % PIECES.length)),
    [],
  );

  return (
    <section id="art" aria-label="Artworks" className="scroll-mt-0">
      <GalleryRoom onOpen={setOpen} />
      <Viewer index={open} onClose={close} onNav={nav} />
    </section>
  );
};

export default ArtSection;
