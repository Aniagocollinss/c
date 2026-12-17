import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';

// ============================================================
// CHESS SECTION — "I Think. I Play. I Blunder."
// The heading IS the navigation: tap a line to replay it.
//   I Think.   -> the engine hesitates
//   I Play.    -> Philidor's smothered mate (Qg8+!! Rxg8 Nf7#)
//   I Blunder. -> same start, one greedy move, game over
// ============================================================

type Sq = [number, number]; // [row, col] — row 0 = rank 8, col 0 = file a

type Piece = {
  id: string;
  glyph: string;
  white: boolean;
  r: number;
  c: number;
  dead?: boolean;
};

type Badge = '+' | '#' | '??';

type Move = {
  id: string;
  to: Sq;
  takes?: string;
  san: string;
  note: string;
  badge?: Badge;
  hitKing?: boolean;
};

type Scenario = {
  key: 'think' | 'play' | 'blunder';
  intro: string;
  moves: Move[];
};

// "\uFE0E" forces text (not emoji) rendering on phones.
const T = '\uFE0E';

const BASE: Piece[] = [
  // Black
  { id: 'bK', glyph: '♚' + T, white: false, r: 0, c: 7 },
  { id: 'bR', glyph: '♜' + T, white: false, r: 0, c: 5 },
  { id: 'bg', glyph: '♟' + T, white: false, r: 1, c: 6 },
  { id: 'bh', glyph: '♟' + T, white: false, r: 1, c: 7 },
  { id: 'ba', glyph: '♟' + T, white: false, r: 1, c: 0 },
  { id: 'bb', glyph: '♟' + T, white: false, r: 1, c: 1 },
  { id: 'bc', glyph: '♟' + T, white: false, r: 2, c: 2 },
  // White
  { id: 'wQ', glyph: '♛' + T, white: true, r: 2, c: 4 },
  { id: 'wB', glyph: '♝' + T, white: true, r: 4, c: 2 },
  { id: 'wN', glyph: '♞' + T, white: true, r: 3, c: 4 },
  { id: 'wK', glyph: '♚' + T, white: true, r: 7, c: 6 },
  { id: 'wR', glyph: '♜' + T, white: true, r: 7, c: 5 },
  { id: 'wa', glyph: '♟' + T, white: true, r: 6, c: 0 },
  { id: 'wb', glyph: '♟' + T, white: true, r: 6, c: 1 },
  { id: 'wf', glyph: '♟' + T, white: true, r: 6, c: 5 },
  { id: 'wg', glyph: '♟' + T, white: true, r: 6, c: 6 },
  { id: 'wh', glyph: '♟' + T, white: true, r: 6, c: 7 },
];

const QUEEN_SAC: Move[] = [
  {
    id: 'wQ',
    to: [0, 6],
    san: 'Qg8+',
    note: 'The queen walks into the one square that looks illegal.',
    badge: '+',
    hitKing: true,
  },
  {
    id: 'bR',
    to: [0, 6],
    takes: 'wQ',
    san: 'Rxg8',
    note: 'Forced. Black takes the queen and feels great about it.',
  },
];

const SCENARIOS: Scenario[] = [
  {
    key: 'think',
    intro: "Three candidate moves. One of them looks insane. That's the one.",
    moves: [],
  },
  {
    key: 'play',
    intro: 'Calculated. Committed. No take-backs.',
    moves: [
      ...QUEEN_SAC,
      {
        id: 'wN',
        to: [1, 5],
        san: 'Nf7#',
        note: 'Smothered mate. His own pieces built the coffin.',
        badge: '#',
        hitKing: true,
      },
    ],
  },
  {
    key: 'blunder',
    intro: 'Same position. Same plan. Different brain cell.',
    moves: [
      ...QUEEN_SAC,
      {
        id: 'wB',
        to: [0, 6],
        takes: 'bR',
        san: 'Bxg8??',
        note: 'Greedy. Pretty. Mate was one move away.',
        badge: '??',
      },
      {
        id: 'bK',
        to: [0, 6],
        takes: 'wB',
        san: 'Kxg8',
        note: 'And that is how you lose a won game.',
      },
    ],
  },
];

function applyMoves(moves: Move[], n: number) {
  const pieces = BASE.map((p) => ({ ...p }));
  let last: { from: Sq; to: Sq; id: string; move: Move } | null = null;

  for (let i = 0; i < n; i++) {
    const m = moves[i];
    const mover = pieces.find((p) => p.id === m.id)!;
    const from: Sq = [mover.r, mover.c];
    if (m.takes) {
      pieces.find((p) => p.id === m.takes)!.dead = true;
    }
    mover.r = m.to[0];
    mover.c = m.to[1];
    last = { from, to: m.to, id: m.id, move: m };
  }
  return { pieces, last };
}

const BADGE_STYLE: Record<Badge, string> = {
  '+': 'bg-amber-500',
  '#': 'bg-emerald-500',
  '??': 'bg-red-500',
};

// ------------------------------------------------------------
// Small helpers
// ------------------------------------------------------------

/** Types text out one character at a time. */
const Typewriter: React.FC<{ text: string }> = ({ text }) => {
  const [n, setN] = useState(0);

  useEffect(() => {
    setN(0);
    const t = setInterval(() => {
      setN((v) => {
        if (v >= text.length) {
          clearInterval(t);
          return v;
        }
        return v + 1;
      });
    }, 22);
    return () => clearInterval(t);
  }, [text]);

  return (
    <span>
      {text.slice(0, n)}
      <span className="chess-anim chess-caret ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] bg-current" />
    </span>
  );
};

/**
 * Link with a 3D tilt + cursor spotlight (mouse only) and a light sheen on hover.
 * Touch devices still get the idle animations inside each card.
 */
const FancyLink: React.FC<{
  href: string;
  className?: string;
  spot: string;
  children: React.ReactNode;
}> = ({ href, className = '', spot, children }) => {
  const ref = useRef<HTMLAnchorElement>(null);

  const onMove = (e: React.PointerEvent<HTMLAnchorElement>) => {
    if (e.pointerType !== 'mouse') return;
    const el = ref.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width;
    const y = (e.clientY - b.top) / b.height;
    el.style.setProperty('--rx', `${(0.5 - y) * 10}deg`);
    el.style.setProperty('--ry', `${(x - 0.5) * 12}deg`);
    el.style.setProperty('--mx', `${x * 100}%`);
    el.style.setProperty('--my', `${y * 100}%`);
    el.style.setProperty('--ty', '-4px');
  };

  const onLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--ty', '0px');
  };

  return (
    <a
      ref={ref}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className={`group focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${className}`}
      style={{
        transform:
          'perspective(900px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg)) translateY(var(--ty,0px))',
        transition: 'transform 250ms ease-out',
        willChange: 'transform',
      }}
    >
      {children}

      {/* cursor spotlight */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{
          background: `radial-gradient(260px circle at var(--mx,50%) var(--my,50%), ${spot}, transparent 70%)`,
        }}
      />

      {/* sheen sweep */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/20 opacity-0 group-hover:animate-[chess-sheen_0.9s_ease-out_1]"
      />
    </a>
  );
};

// ------------------------------------------------------------
// Component
// ------------------------------------------------------------

const ChessSection: React.FC = () => {
  const [idx, setIdx] = useState(0);
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);

  const scenario = SCENARIOS[idx];
  const { pieces, last } = useMemo(
    () => applyMoves(scenario.moves, step),
    [scenario, step]
  );

  // Autoplay: step through moves, then roll into the next scenario.
  useEffect(() => {
    if (paused) return;
    const atEnd = step >= scenario.moves.length;
    const delay = atEnd ? 3200 : step === 0 ? 1800 : 1500;
    const t = setTimeout(() => {
      if (atEnd) {
        setIdx((i) => (i + 1) % SCENARIOS.length);
        setStep(0);
      } else {
        setStep((s) => s + 1);
      }
    }, delay);
    return () => clearTimeout(t);
  }, [idx, step, paused, scenario.moves.length]);

  const pick = (i: number) => {
    setIdx(i);
    setStep(0);
  };

  const note = last ? last.move.note : scenario.intro;
  const isBlunder = last?.move.badge === '??';
  const blackKing = pieces.find((p) => p.id === 'bK' && !p.dead);
  const showKingGlow = last?.move.hitKing && blackKing;

  const goldIdle = '0 0 10px rgba(245,158,11,0.30), 0 0 26px rgba(245,158,11,0.15)';
  const redIdle = '0 0 10px rgba(239,68,68,0.30), 0 0 26px rgba(239,68,68,0.15)';

  return (
    <section
      id="chess"
      className="
        relative flex w-full scroll-mt-24 flex-col justify-center
        px-5 py-6
        md:px-10 md:py-5
        lg:min-h-[75svh] lg:h-auto
        lg:px-12 lg:py-6
        xl:px-16
      "
    >
      {/* All keyframes live here so the file stays drop-in */}
      <style>{`
        @keyframes chess-glow-gold {
          0%,100% { text-shadow: 0 0 8px rgba(245,158,11,.45), 0 0 22px rgba(245,158,11,.25); }
          50%     { text-shadow: 0 0 14px rgba(245,158,11,.95), 0 0 38px rgba(245,158,11,.55), 0 0 72px rgba(245,158,11,.30); }
        }
        @keyframes chess-glow-red {
          0%,18%,22%,56%,100% { text-shadow: 0 0 10px rgba(239,68,68,.9), 0 0 32px rgba(239,68,68,.6), 0 0 64px rgba(239,68,68,.35); }
          20%,54%             { text-shadow: 0 0 4px rgba(239,68,68,.25); }
        }
        @keyframes chess-caret { 0%,49% { opacity: 1 } 50%,100% { opacity: 0 } }
        @keyframes chess-dot { 0%,80%,100% { transform: translateY(0); opacity:.35 } 40% { transform: translateY(-4px); opacity:1 } }
        @keyframes chess-slide { to { background-position: 36px 36px; } }
        @keyframes chess-knight {
          0%,100% { transform: translate(0,0) rotate(0deg); }
          30%     { transform: translate(0,-11px) rotate(-8deg); }
          65%     { transform: translate(10px,-11px) rotate(8deg); }
          85%     { transform: translate(10px,0) rotate(0deg); }
        }
        @keyframes chess-bar { 0%,100% { transform: scaleY(.25); } 50% { transform: scaleY(1); } }
        @keyframes chess-note {
          0%   { opacity: 0; transform: translate(0,8px) rotate(0deg); }
          30%  { opacity: .9; }
          100% { opacity: 0; transform: translate(12px,-28px) rotate(18deg); }
        }
        @keyframes chess-spin {
          from { transform: translate(-50%,-50%) rotate(0deg); }
          to   { transform: translate(-50%,-50%) rotate(360deg); }
        }
        @keyframes chess-sheen {
          0%   { opacity: 0; transform: translateX(0) skewX(-12deg); }
          20%  { opacity: 1; }
          100% { opacity: 0; transform: translateX(520%) skewX(-12deg); }
        }
        .chess-glow-gold  { animation: chess-glow-gold 2.6s ease-in-out infinite; }
        .chess-glow-red   { animation: chess-glow-red 3.2s linear infinite; }
        .chess-caret      { animation: chess-caret 1s steps(1) infinite; }
        .chess-dot        { animation: chess-dot 1.1s ease-in-out infinite; }
        .chess-checker    {
          background-image: conic-gradient(currentColor 25%, transparent 0 50%, currentColor 0 75%, transparent 0);
          background-size: 36px 36px;
          animation: chess-slide 8s linear infinite;
        }
        .chess-knight     { animation: chess-knight 2.8s ease-in-out infinite; }
        .chess-bar        { animation: chess-bar 1.1s ease-in-out infinite; transform-origin: bottom; }
        .chess-note       { animation: chess-note 2.6s ease-out infinite; }
        .chess-spin       { animation: chess-spin 4.5s linear infinite; }
        @media (prefers-reduced-motion: reduce) {
          .chess-anim, .chess-glow-gold, .chess-glow-red { animation: none !important; }
        }
      `}</style>

      <div className="grid w-full grid-cols-1 items-center gap-8 lg:grid-cols-2 lg:gap-12 xl:gap-16">
        {/* ============ BOARD + CAPTION ============ */}
        <div className="mx-auto w-full max-w-[540px] lg:mx-0 lg:max-w-none">
          <div
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
          >
            <div
              className={`
                relative w-full overflow-hidden rounded-xl border shadow-sm
                transition-colors duration-500
                ${isBlunder ? 'border-red-500' : 'border-border'}
              `}
              style={{ containerType: 'inline-size' }}
            >
              {/* Squares */}
              <div className="grid grid-cols-8">
                {Array.from({ length: 64 }).map((_, i) => {
                  const r = Math.floor(i / 8);
                  const c = i % 8;
                  const isDark = (r + c) % 2 === 1;
                  const isLast =
                    last &&
                    ((last.from[0] === r && last.from[1] === c) ||
                      (last.to[0] === r && last.to[1] === c));
                  const isKingHit =
                    showKingGlow && blackKing!.r === r && blackKing!.c === c;
                  return (
                    <div
                      key={i}
                      className={`
                        relative aspect-square
                        ${
                          isDark
                            ? 'bg-neutral-400 dark:bg-neutral-700'
                            : 'bg-neutral-200 dark:bg-neutral-800'
                        }
                      `}
                    >
                      {isLast && (
                        <div className="absolute inset-0 bg-amber-300/50 dark:bg-amber-400/30" />
                      )}
                      {isKingHit && (
                        <div className="absolute inset-0 bg-[radial-gradient(circle,rgba(239,68,68,0.85)_0%,rgba(239,68,68,0)_70%)]" />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Pieces — absolutely positioned so they glide */}
              {pieces.map((p) => (
                <div
                  key={p.id}
                  className={`
                    pointer-events-none absolute flex items-center justify-center
                    transition-all duration-700 ease-in-out
                    ${p.dead ? 'scale-50 opacity-0' : 'opacity-100'}
                    ${last?.id === p.id ? 'z-10' : 'z-0'}
                  `}
                  style={{
                    width: '12.5%',
                    height: '12.5%',
                    left: `${p.c * 12.5}%`,
                    top: `${p.r * 12.5}%`,
                  }}
                >
                  <span
                    className={`
                      select-none leading-none
                      ${
                        p.white
                          ? 'text-neutral-50'
                          : 'text-neutral-900 dark:text-neutral-950'
                      }
                    `}
                    style={{
                      fontSize: '9.4cqw',
                      textShadow: p.white
                        ? '0 0 1px #000, 0 1px 2px rgba(0,0,0,0.6)'
                        : '0 0 1px rgba(255,255,255,0.6), 0 1px 2px rgba(0,0,0,0.25)',
                    }}
                  >
                    {p.glyph}
                  </span>
                </div>
              ))}

              {/* Move annotation badge (+ / # / ??) */}
              {last?.move.badge && (
                <div
                  key={`${idx}-${step}`}
                  className={`
                    pointer-events-none absolute z-20 flex h-[5.2%] min-h-[18px]
                    w-[5.2%] min-w-[18px] -translate-y-1/3 translate-x-1/3
                    animate-bounce items-center justify-center rounded-full
                    text-[10px] font-bold text-white shadow-md
                    ${BADGE_STYLE[last.move.badge]}
                  `}
                  style={{
                    left: `${(last.to[1] + 0.62) * 12.5}%`,
                    top: `${last.to[0] * 12.5}%`,
                    animationIterationCount: 2,
                  }}
                >
                  {last.move.badge}
                </div>
              )}
            </div>

            {/* Scoresheet + typed commentary (no box, no tabs) */}
            <div className="mt-4 min-h-[5rem] px-1">
              <div className="flex min-h-[1.5rem] flex-wrap items-baseline gap-x-2.5 gap-y-1 font-mono text-sm">
                {scenario.moves.slice(0, step).map((m, i) => {
                  const isLastMove = i === step - 1;
                  const tone =
                    m.badge === '??'
                      ? 'text-red-500'
                      : m.badge === '#'
                      ? 'text-emerald-500'
                      : isLastMove
                      ? 'text-neutral-900 dark:text-white'
                      : 'text-muted-light dark:text-muted';
                  return (
                    <span
                      key={i}
                      className={`${tone} ${isLastMove ? 'font-bold' : ''}`}
                    >
                      {i % 2 === 0 && (
                        <span className="mr-1 font-normal text-muted-light dark:text-muted">
                          {i / 2 + 1}.
                        </span>
                      )}
                      {m.san}
                    </span>
                  );
                })}

                {step === 0 && (
                  <span
                    className="inline-flex items-center gap-1 text-muted-light dark:text-muted"
                    aria-label="thinking"
                  >
                    {[0, 1, 2].map((d) => (
                      <span
                        key={d}
                        className="chess-anim chess-dot inline-block h-1.5 w-1.5 rounded-full bg-current"
                        style={{ animationDelay: `${d * 0.16}s` }}
                      />
                    ))}
                  </span>
                )}
              </div>

              <p className="mt-1.5 text-sm italic leading-relaxed text-muted-light dark:text-muted">
                <Typewriter key={`${idx}-${step}`} text={note} />
              </p>
            </div>
          </div>
        </div>

        {/* ============ CONTENT ============ */}
        <div className="flex min-w-0 flex-col">
          <div>
            <p className="mb-3 text-[10px] font-medium uppercase tracking-[0.25em] text-muted-light dark:text-muted md:text-xs">
              The strategy side
            </p>

            {/* Glowing heading — each line is a button that replays its scenario */}
            <h2 className="text-4xl font-bold leading-[1.08] tracking-tight text-neutral-900 dark:text-white sm:text-5xl xl:text-6xl 2xl:text-7xl">
              <button
                type="button"
                onClick={() => pick(0)}
                aria-label="Replay: I think"
                className={`cursor-pointer appearance-none bg-transparent p-0 text-left font-[inherit] ${
                  idx === 0 ? 'chess-glow-gold' : ''
                }`}
                style={idx === 0 ? undefined : { textShadow: goldIdle }}
              >
                I Think
              </button>{' '}
              <button
                type="button"
                onClick={() => pick(1)}
                aria-label="Replay: I play"
                className={`cursor-pointer appearance-none bg-transparent p-0 text-left font-[inherit] ${
                  idx === 1 ? 'chess-glow-gold' : ''
                }`}
                style={idx === 1 ? undefined : { textShadow: goldIdle }}
              >
                I Play,
              </button>
              <button
                type="button"
                onClick={() => pick(2)}
                aria-label="Replay: I blunder"
                className={`
                  mt-1 block cursor-pointer appearance-none bg-transparent p-0
                  text-left font-[inherit] font-normal italic
                  transition-colors duration-500
                  ${
                    idx === 2
                      ? 'chess-glow-red text-red-500'
                      : 'text-muted-light dark:text-muted'
                  }
                `}
                style={idx === 2 ? undefined : { textShadow: redIdle }}
              >
                I Blunder.
              </button>
            </h2>

            <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-light dark:text-muted md:text-base">
              Chess is the weapon fashioned against me.
              We move regardless...
            </p>
          </div>

          {/* ACTION CARDS */}
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:mt-7">
            {/* CHESS.COM — drifting checkerboard + a knight that keeps hopping */}
            <FancyLink
              href="https://www.chess.com/member/aniagocollins"
              spot="rgba(245,158,11,0.28)"
              className="relative flex flex-col justify-between overflow-hidden rounded-xl bg-neutral-900 p-4 text-white dark:bg-white dark:text-neutral-900 sm:p-5"
            >
              <span
                aria-hidden
                className="chess-anim chess-checker pointer-events-none absolute inset-0 opacity-[0.07]"
              />

              <div className="relative flex items-center justify-between">
                <span className="text-[9px] uppercase tracking-[0.2em] opacity-70 sm:text-[10px]">
                  Your move
                  <span className="chess-anim chess-caret ml-1 inline-block h-[0.9em] w-[2px] translate-y-[1px] bg-current" />
                </span>
                <ArrowUpRight
                  size={17}
                  className="transition-transform duration-300 group-hover:-translate-y-1 group-hover:translate-x-1"
                />
              </div>

              <div className="relative mt-5 flex items-center gap-3">
                <span className="chess-anim chess-knight inline-block text-3xl group-hover:[animation-duration:0.9s] sm:text-4xl">
                  ♞{T}
                </span>
                <div>
                  <h3 className="text-base font-bold sm:text-lg">Challenge me</h3>
                  <p className="mt-1 text-[11px] opacity-70 sm:text-xs">
                    Find me on Chess.com
                  </p>
                </div>
              </div>
            </FancyLink>

            {/* TIKTOK — spinning gradient border + equalizer + floating notes */}
            <FancyLink
              href="https://www.tiktok.com/@collinsplayschess"
              spot="rgba(254,44,85,0.18)"
              className="relative flex overflow-hidden rounded-xl p-[1.5px]"
            >
              <span
                aria-hidden
                className="chess-anim chess-spin pointer-events-none absolute left-1/2 top-1/2 aspect-square w-[250%]"
                style={{
                  background:
                    'conic-gradient(from 0deg, transparent 0 60%, #25f4ee 75%, #fe2c55 90%, transparent 100%)',
                }}
              />

              <div className="relative z-10 flex flex-1 flex-col justify-between rounded-[10px] bg-panel-light p-4 text-neutral-900 dark:bg-panel dark:text-white sm:p-5">
                <div className="flex items-center justify-between">
                  <span className="text-[9px] uppercase tracking-[0.2em] text-muted-light dark:text-muted sm:text-[10px]">
                    TikTok
                  </span>
                  <ArrowUpRight
                    size={17}
                    className="transition-transform duration-300 group-hover:-translate-y-1 group-hover:translate-x-1"
                  />
                </div>

                <div className="mt-5 flex items-center gap-3">
                  <div className="relative flex h-8 w-9 shrink-0 items-end gap-[3px] sm:h-10 sm:w-10" aria-hidden>
                    {[0, 1, 2, 3, 4].map((b) => (
                      <span
                        key={b}
                        className="chess-anim chess-bar h-full w-1 rounded-full bg-gradient-to-t from-[#25f4ee] to-[#fe2c55] group-hover:[animation-duration:0.45s]"
                        style={{ animationDelay: `${b * 0.13}s` }}
                      />
                    ))}
                    <span className="chess-anim chess-note absolute -top-1 left-1 text-xs text-[#fe2c55]">
                      ♪
                    </span>
                    <span
                      className="chess-anim chess-note absolute -top-1 left-4 text-xs text-[#25f4ee]"
                      style={{ animationDelay: '1.3s' }}
                    >
                      ♫
                    </span>
                  </div>

                  <div className="min-w-0">
                    <h3 className="text-base font-bold sm:text-lg">Watch Me Play</h3>
                    <p className="mt-1 truncate text-[11px] text-muted-light dark:text-muted sm:text-xs">
                      @collinsplayschess
                    </p>
                  </div>
                </div>
              </div>
            </FancyLink>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ChessSection;