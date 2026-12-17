import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, Image as ImageIcon, MousePointer2, RotateCcw } from 'lucide-react';

/* ============================================================
   EDIT ME — everything you'll want to change lives up here
   ============================================================ */

const SECTION = {
  label: '02 / Web Dev', // EDIT: section label
  heading: 'My Front-End journey so far...', // EDIT
  subtext: 'Learning, Creating and getting better with every project.', // EDIT
  fileName: 'webdev.tsx', // EDIT: file name shown on the code panel
  finalLine: '// shipped ✓', // EDIT: last line typed in the code panel
  replay: 'Rebuild', // EDIT: replay button text
  builtIn: 'Built in', // EDIT: text on the badge at the end, e.g. "Built in 14.2s"
};

// EDIT: your 3 websites. Add `image: '/images/site1.webp'` to swap the placeholder for a screenshot.
const SITES: Site[] = [
  {
    name: 'Productivity Webpage',
    tagline: '',
    stack: 'HTML · CSS · JavaScript',
    description: '',
    url: 'https://aniagocollinss.github.io/Aniagocollins/',
    image: '/images/AC.png',
  },
  {
    name: 'Shopping Webpage',
    tagline: '',
    stack: 'HTML · Bootstrap',
    description: '',
    url: 'https://aniagocollinss.github.io/ShopEasyyyy/',
    image: '/images/AD.png',
  },
  {
    name: 'Fitness Webpage',
    tagline: '',
    stack: 'React · TailwindCSS',
    description: '',
    url: 'https://waulk.vercel.app/',
    image: '/images/AE.png',
  },
];

// EDIT: the lines that "type" in the code panel. Keep the count the same (4 CSS, 1 JS, 2 motion),
// because each line triggers a specific change in the preview, in this order.
const CODE = {
  css: [
    'body { font-family: Inter }', // → real font + theme colours, blueprint grid fades
    'h2, p { type-scale: tight }', // → headings and text tidy up
    '.card { border; radius: 12px }', // → list items morph into cards
    '.grid { columns: 3 }', // → cards slide into a row
  ],
  js: [
    'card.onclick = () => open(card)', // → first card gets "tapped" and opens
  ],
  motion: [
    '.card:hover { lift: 6px }', // → cards bounce, then gently lift
    "cursor.on('move', follow)", // → the two cursors appear
  ],
};

/* ============================================================
   You shouldn't need to edit below this line
   ============================================================ */

type Site = {
  name: string;
  tagline: string;
  stack: string;
  description: string;
  url: string;
  image?: string;
};

type Flag = 'font' | 'type' | 'card' | 'grid';
type Phase = 0 | 1 | 2 | 3;
type Step = { phase: Phase; code: string; target: string; label: string; run: () => void | Promise<void> };
type Highlight = { target: string; label: string; phase: Phase } | null;

const PHASES = ['HTML', 'CSS', 'JS', 'Motion'];
const FLAG_ORDER: Flag[] = ['font', 'type', 'card', 'grid'];
const CSS_TARGETS = ['stage', 'h2', 'cards', 'cards'];

// Phase colours (static strings so Tailwind keeps them).
const BAR = ['bg-orange-500', 'bg-sky-500', 'bg-amber-400', 'bg-violet-500'];
const PHASE_TEXT = [
  'text-orange-600 dark:text-orange-400',
  'text-sky-600 dark:text-sky-400',
  'text-amber-600 dark:text-amber-300',
  'text-violet-600 dark:text-violet-400',
];
const CHIP = [
  'bg-orange-500 text-white',
  'bg-sky-500 text-white',
  'bg-amber-400 text-amber-950',
  'bg-violet-500 text-white',
];
const RING = ['ring-orange-500', 'ring-sky-500', 'ring-amber-400', 'ring-violet-500'];
const CURSOR_COLORS = ['text-red-500', 'text-blue-500'];
const BEAM = ['#f97316', '#0ea5e9', '#fbbf24', '#8b5cf6'];

// Background mood per phase (low alpha so text stays readable in light and dark).
const PHASE_BG = [
  '',
  'radial-gradient(ellipse at 10% 0%, rgba(14,165,233,0.16), transparent 60%)',
  'radial-gradient(ellipse at 100% 100%, rgba(251,191,36,0.16), transparent 55%), radial-gradient(ellipse at 0% 0%, rgba(14,165,233,0.06), transparent 50%)',
  '',
];

type Tilt = { i: number; rx: number; ry: number; mx: number; my: number };
type Beam = { key: number; phase: Phase; paths: string[] };

// Lightweight syntax highlighting for the code panel.
const TOKEN_RE =
  /(\/\/.*$)|(<\/?[a-z0-9]+>)|('[^']*'|"[^"]*")|(^[.\w,\s:-]+(?=\{))|([a-z-]+)(?=\s*:)|(\b\d+(?:px|%|s)?\b)|(=>|[{}();=])|(\b\w+(?=\.))/gi;
const TOKEN_CLASS = [
  'italic text-neutral-400 dark:text-neutral-500', // comment
  'text-orange-600 dark:text-orange-400', // html tag
  'text-emerald-600 dark:text-emerald-400', // string
  'text-sky-600 dark:text-sky-400', // css selector
  'text-violet-600 dark:text-violet-400', // css property
  'text-emerald-600 dark:text-emerald-400', // number
  'text-neutral-400 dark:text-neutral-500', // punctuation
  'text-sky-600 dark:text-sky-400', // js object
];

function highlight(line: string) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(line.slice(last, idx));
    const group = m.slice(1).findIndex((g) => g !== undefined);
    out.push(
      <span key={idx} className={TOKEN_CLASS[group]}>
        {m[0]}
      </span>
    );
    last = idx + m[0].length;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const WebDevSection: React.FC = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fitBoxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLLIElement | null)[]>([]);
  const flipFrom = useRef<Map<number, DOMRect> | null>(null);
  const scaleRef = useRef(1);
  const runId = useRef(0);
  const codeRef = useRef<HTMLDivElement>(null);
  const typingRef = useRef<HTMLSpanElement>(null);
  const h2Ref = useRef<HTMLHeadingElement>(null);
  const pRef = useRef<HTMLParagraphElement>(null);
  const isPhoneRef = useRef(false);

  const [shown, setShown] = useState(0);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [jsOn, setJsOn] = useState(false);
  const [motionOn, setMotionOn] = useState(false);
  const [cursorsOn, setCursorsOn] = useState(false);
  const [bounce, setBounce] = useState(false);
  const [openCard, setOpenCard] = useState<number | null>(null);
  const [tapCard, setTapCard] = useState<number | null>(null);
  const [touchCard, setTouchCard] = useState<number | null>(null);
  const [tilt, setTilt] = useState<Tilt | null>(null);
  const [beam, setBeam] = useState<Beam | null>(null);
  const [hovering, setHovering] = useState(false);
  const [ripple, setRipple] = useState<{ target: string; key: number } | null>(null);
  const [hl, setHl] = useState<Highlight>(null);
  const [sweep, setSweep] = useState(0);
  const [lines, setLines] = useState<string[]>([]);
  const [typing, setTyping] = useState('');
  const [doneSteps, setDoneSteps] = useState(0);
  const [elapsed, setElapsed] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState([
    { x: 40, y: 60 },
    { x: 180, y: 140 },
  ]);

  // Layout state measured from the real screen, so it never depends on breakpoints.
  const [isPhone, setIsPhone] = useState(false); // under 640px wide: code on top, build below
  const [stageW, setStageW] = useState(800);
  const [scale, setScale] = useState(1);

  const has = (f: Flag) => flags.includes(f);
  const totalEls = 2 + SITES.length;
  const roomyStage = stageW >= 560; // cards in a row of 3 when the preview is wide enough

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => {
      setIsPhone(mq.matches);
      isPhoneRef.current = mq.matches;
    };
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Shrink the preview content (never crop it) when it is taller than the space available.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const box = fitBoxRef.current;
    const content = contentRef.current;
    if (!stage || !box || !content) return;
    const fit = () => {
      const cs = getComputedStyle(box);
      const availH = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const h = content.offsetHeight;
      const s = h > availH && h > 0 ? Math.max(availH / h, 0.35) : 1;
      scaleRef.current = s;
      setScale(s);
      setStageW(stage.clientWidth);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    ro.observe(content);
    fit();
    return () => ro.disconnect();
  }, []);

  // Record card positions right before a layout change, so they can slide (FLIP).
  const captureCards = () => {
    const m = new Map<number, DOMRect>();
    cardRefs.current.forEach((el, i) => el && m.set(i, el.getBoundingClientRect()));
    flipFrom.current = m;
  };

  useLayoutEffect(() => {
    const from = flipFrom.current;
    if (!from) return;
    flipFrom.current = null;
    const s = scaleRef.current || 1;
    cardRefs.current.forEach((el, i) => {
      const prev = from.get(i);
      if (!el || !prev) return;
      const now = el.getBoundingClientRect();
      const dx = (prev.left - now.left) / s;
      const dy = (prev.top - now.top) / s;
      const sx = now.width ? prev.width / now.width : 1;
      const sy = now.height ? prev.height / now.height : 1;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
      el.animate(
        [
          { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
          { transformOrigin: 'top left', transform: 'none' },
        ],
        { duration: 700, easing: 'cubic-bezier(.2,.9,.2,1)', delay: i * 60, fill: 'backwards' }
      );
    });
  }, [flags]);

  // Draw a glowing line from the code being typed to the element(s) it just changed.
  const fireBeam = (target: string, phase: Phase) => {
    const sec = sectionRef.current;
    const from = typingRef.current;
    if (!sec || !from) return;
    const sr = sec.getBoundingClientRect();
    const fr = from.getBoundingClientRect();
    const els: (Element | null)[] =
      target === 'cards'
        ? cardRefs.current.slice(0, SITES.length)
        : target === 'stage'
          ? [stageRef.current]
          : target === 'h2'
            ? [h2Ref.current]
            : target === 'p'
              ? [pRef.current]
              : target.startsWith('li-')
                ? [cardRefs.current[Number(target.slice(3))]]
                : [];
    const x1 = fr.right - sr.left + 6;
    const y1 = fr.top - sr.top + fr.height / 2;
    const paths = els
      .filter((el): el is Element => !!el)
      .map((el) => {
        const t = el.getBoundingClientRect();
        if (isPhoneRef.current) {
          const x2 = t.left - sr.left + Math.min(28, t.width / 2);
          const y2 = t.top - sr.top;
          const my = (y1 + y2) / 2;
          return `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;
        }
        const x2 = t.left - sr.left;
        const y2 = t.top - sr.top + Math.min(t.height / 2, 28);
        const mx = (x1 + x2) / 2;
        return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
      });
    if (paths.length) setBeam({ key: Date.now(), phase, paths });
  };

  const steps: Step[] = useMemo(() => {
    const html: Step[] = [
      { phase: 0, code: `<h2>${SECTION.heading.slice(0, 22)}…</h2>`, target: 'h2', label: '<h2>', run: () => setShown(1) },
      { phase: 0, code: `<p>${SECTION.subtext.slice(0, 24)}…</p>`, target: 'p', label: '<p>', run: () => setShown(2) },
      ...SITES.map((s, i) => ({
        phase: 0 as Phase,
        code: `<li>${s.name}</li>`,
        target: `li-${i}`,
        label: '<li>',
        run: () => setShown(3 + i),
      })),
    ];
    const css: Step[] = CODE.css.map((code, i) => ({
      phase: 1 as Phase,
      code,
      target: CSS_TARGETS[i],
      label: code.split('{')[0].trim(),
      run: () => {
        if (FLAG_ORDER[i] === 'card' || FLAG_ORDER[i] === 'grid') captureCards();
        setFlags((f) => [...f, FLAG_ORDER[i]]);
      },
    }));
    const js: Step[] = [
      {
        phase: 2,
        code: CODE.js[0],
        target: 'li-0',
        label: 'onclick',
        run: async () => {
          setJsOn(true);
          setRipple({ target: 'li-0', key: Date.now() });
          setTapCard(0);
          await sleep(180);
          setTapCard(null);
          setOpenCard(0);
          await sleep(900);
          setRipple(null);
        },
      },
    ];
    const motion: Step[] = [
      {
        phase: 3,
        code: CODE.motion[0],
        target: 'cards',
        label: ':hover',
        run: async () => {
          setMotionOn(true);
          setOpenCard(null);
          setBounce(true);
          await sleep(1000);
          setBounce(false);
        },
      },
      { phase: 3, code: CODE.motion[1], target: 'stage', label: 'cursor', run: () => setCursorsOn(true) },
    ];
    return [...html, ...css, ...js, ...motion];
  }, []);

  const phaseTotals = PHASES.map((_, p) => steps.filter((s) => s.phase === p).length);
  const phaseDone = PHASES.map((_, p) => steps.slice(0, doneSteps).filter((s) => s.phase === p).length);
  const finished = doneSteps >= steps.length;
  const activePhase: Phase = finished ? 3 : steps[doneSteps].phase;
  const pct = Math.round((doneSteps / steps.length) * 100);
  const bgPhase = !flags.includes('font') ? -1 : finished ? 3 : activePhase;

  const showFinal = useCallback(() => {
    setShown(totalEls);
    setFlags(FLAG_ORDER);
    setJsOn(true);
    setMotionOn(true);
    setCursorsOn(false);
    setLines([SECTION.finalLine]);
    setTyping('');
    setDoneSteps(steps.length);
  }, [steps.length, totalEls]);

  const run = useCallback(async () => {
    const id = ++runId.current;
    const alive = () => runId.current === id;
    const start = performance.now();

    setShown(0);
    setFlags([]);
    setJsOn(false);
    setMotionOn(false);
    setCursorsOn(false);
    setBounce(false);
    setOpenCard(null);
    setTapCard(null);
    setTouchCard(null);
    setTilt(null);
    setBeam(null);
    setRipple(null);
    setHl(null);
    setLines(['// 02 / web dev']);
    setTyping('');
    setDoneSteps(0);
    setElapsed(null);

    await sleep(500);
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      for (let c = 1; c <= step.code.length; c++) {
        if (!alive()) return;
        setTyping(step.code.slice(0, c));
        await sleep(20);
      }
      await sleep(140);
      if (!alive()) return;
      setHl({ target: step.target, label: step.label, phase: step.phase });
      if (step.phase === 1) setSweep((k) => k + 1);
      await step.run();
      if (!alive()) return;
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      fireBeam(step.target, step.phase);
      setLines((l) => [...l, step.code].slice(-40));
      setTyping('');
      setDoneSteps(i + 1);
      await sleep(step.phase === 1 ? 750 : 520);
      if (!alive()) return;
      setHl(null);
    }
    setLines((l) => [...l, SECTION.finalLine].slice(-40));
    setElapsed(((performance.now() - start) / 1000).toFixed(1));
  }, [steps]);

  // Code fills from the top; once the panel is full, keep the newest line in view.
  useEffect(() => {
    const el = codeRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, typing]);

  // Start the build the first time the section scrolls into view.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      showFinal();
      return;
    }
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          run();
          io.disconnect();
        }
      },
      { threshold: 0.35 }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      runId.current++;
    };
  }, [run, showFinal]);

  // Cursors that use the page: glide to a card, hover it (tilt + lift), sometimes click it open.
  useEffect(() => {
    if (!cursorsOn || hovering) {
      setTouchCard(null);
      return;
    }
    const timers: ReturnType<typeof setTimeout>[] = [];
    let k = 0;
    const tour = () => {
      const stage = stageRef.current;
      if (!stage) return;
      const sr = stage.getBoundingClientRect();
      const i = k % SITES.length;
      const card = cardRefs.current[i];
      const pts = [{ x: sr.width * 0.5, y: sr.height * 0.4 }];
      if (card) {
        const r = card.getBoundingClientRect();
        pts[0] = { x: r.left - sr.left + r.width * 0.62, y: r.top - sr.top + r.height * 0.55 };
      }
      pts.push({ x: 16 + Math.random() * Math.max(sr.width - 50, 20), y: 16 + Math.random() * Math.max(sr.height * 0.35, 20) });
      setTouchCard(null);
      setOpenCard(null);
      setCursorPos(pts);
      const willClick = k % 3 === 2;
      timers.push(
        setTimeout(() => {
          setTouchCard(i);
          if (willClick) {
            timers.push(
              setTimeout(() => {
                setRipple({ target: `li-${i}`, key: Date.now() });
                setOpenCard(i);
              }, 450)
            );
          }
        }, 1300)
      );
      k++;
    };
    tour();
    const t = setInterval(tour, 3200);
    return () => {
      clearInterval(t);
      timers.forEach(clearTimeout);
    };
  }, [cursorsOn, hovering]);

  // Mouse spotlight: update CSS variables directly (no re-render).
  const onStageMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--sx', `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty('--sy', `${e.clientY - r.top}px`);
  };

  const onCardMove = (i: number, e: React.MouseEvent<HTMLLIElement>) => {
    if (!motionOn) return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    setTilt({ i, rx: (0.5 - py) * 10, ry: (px - 0.5) * 12, mx: px * 100, my: py * 100 });
  };

  const isHl = (t: string) => !!hl && (hl.target === t || (hl.target === 'cards' && t.startsWith('li-')));
  const showChip = (t: string) => !!hl && (hl.target === t || (hl.target === 'cards' && t === 'li-0'));
  const ringFor = (t: string) =>
    isHl(t) && hl ? cx('ring-2 ring-offset-4 ring-offset-white dark:ring-offset-neutral-950', RING[hl.phase]) : '';

  const chip = (t: string, inside?: boolean) =>
    showChip(t) && hl ? (
      <span
        className={cx(
          'wd-pop pointer-events-none absolute z-30 whitespace-nowrap rounded px-1.5 py-1 font-mono text-[10px] leading-none',
          inside ? 'left-3 top-3' : '-top-3 left-2',
          CHIP[hl.phase]
        )}
      >
        {hl.label}
      </span>
    ) : null;

  const rippleFor = (t: string) =>
    ripple?.target === t ? (
      <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
        <span key={ripple.key} className="wd-ripple absolute left-1/2 top-1/2 h-16 w-16 rounded-full bg-amber-400/50" />
      </span>
    ) : null;

  const cardTilt = (i: number) =>
    tilt?.i === i ? tilt : touchCard === i && !hovering ? { i, rx: 4, ry: -6, mx: 65, my: 35 } : null;

  const cardStyle = (i: number): React.CSSProperties | undefined => {
    if (bounce) return { animationDelay: `${i * 110}ms` };
    const t = motionOn ? cardTilt(i) : null;
    if (!t) return undefined;
    return {
      transform: `perspective(900px) rotateX(${t.rx}deg) rotateY(${t.ry}deg) translateY(-6px)`,
      transition: tilt?.i === i ? 'transform .12s ease-out' : 'transform .5s cubic-bezier(.2,.9,.2,1)',
    };
  };

  const toggleCard = (i: number) => jsOn && setOpenCard((o) => (o === i ? null : i));

  return (
    <section
      ref={sectionRef}
      id="webdev"
      className="relative w-full px-4 py-4 sm:px-6 sm:py-6 md:px-10 lg:px-12 lg:py-8"
      style={{ height: '100svh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxSizing: 'border-box' }}
    >
      <style>{`
        @keyframes wdPop { from { opacity: 0; transform: translateY(8px) scale(.98); filter: blur(4px) } to { opacity: 1; transform: none; filter: none } }
        .wd-pop { animation: wdPop .5s cubic-bezier(.2,.9,.2,1) both }
        @keyframes wdBlink { 50% { opacity: 0 } }
        .wd-caret::after { content: ''; display: inline-block; width: 7px; height: 13px; margin-left: 2px;
          vertical-align: -2px; background: currentColor; animation: wdBlink 1s steps(1) infinite }
        @keyframes wdSweep { from { transform: translateX(-120%) } to { transform: translateX(420%) } }
        .wd-sweep { animation: wdSweep .9s ease-in-out both }
        @keyframes wdRipple { from { transform: translate(-50%,-50%) scale(0); opacity: .8 } to { transform: translate(-50%,-50%) scale(7); opacity: 0 } }
        .wd-ripple { animation: wdRipple .7s ease-out both }
        @keyframes wdBounce { 0%,100% { transform: none } 30% { transform: translateY(-14px) } 55% { transform: translateY(0) } 75% { transform: translateY(-5px) } }
        .wd-bounce { animation: wdBounce .8s cubic-bezier(.3,.7,.4,1) both }
        .wd-beam { stroke-dasharray: 1; animation: wdBeam 1.2s ease-out both }
        @keyframes wdBeam { 0% { stroke-dashoffset: 1; opacity: 1 } 40% { stroke-dashoffset: 0; opacity: 1 } 100% { stroke-dashoffset: 0; opacity: 0 } }
        .wd-comet { offset-distance: 0%; animation: wdComet 1.2s ease-out both }
        @keyframes wdComet { 0% { offset-distance: 0%; opacity: 1 } 40% { offset-distance: 100%; opacity: 1 } 100% { offset-distance: 100%; opacity: 0; transform: scale(2.5) } }
        @keyframes wdAuroraA { from { transform: translate(0,0) scale(1) } to { transform: translate(25%,20%) scale(1.15) } }
        @keyframes wdAuroraB { from { transform: translate(0,0) scale(1.1) } to { transform: translate(-20%,-15%) scale(.95) } }
        .wd-aurora-a { animation: wdAuroraA 11s ease-in-out infinite alternate }
        .wd-aurora-b { animation: wdAuroraB 13s ease-in-out infinite alternate }
        @media (prefers-reduced-motion: reduce) { .wd-pop, .wd-sweep, .wd-ripple, .wd-bounce, .wd-beam, .wd-comet, .wd-aurora-a, .wd-aurora-b { animation: none } .wd-beam, .wd-comet { display: none } }
      `}</style>

      <p className="mb-3 text-sm text-muted-light dark:text-muted sm:mb-4" style={{ flexShrink: 0 }}>
        {SECTION.label}
      </p>

      {/* Two panes: code on the left, live build on the right (stacked only on phones) */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: isPhone ? 'column' : 'row',
          gap: isPhone ? 12 : 24,
        }}
      >
        {/* ---------- Left: phases + code editor ---------- */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            minHeight: 0,
            minWidth: 0,
            ...(isPhone ? { height: '34%', flexShrink: 0 } : { width: '34%', flexShrink: 0 }),
          }}
        >
          <div className="flex gap-2" style={{ flexShrink: 0 }}>
            {PHASES.map((name, p) => (
              <div key={name} className="flex-1">
                <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-panel-light dark:bg-panel">
                  <div
                    className={cx('h-full rounded-full transition-all duration-500', BAR[p])}
                    style={{ width: `${(phaseDone[p] / phaseTotals[p]) * 100}%` }}
                  />
                </div>
                <p
                  className={cx(
                    'text-[11px] transition-colors duration-300 sm:text-xs',
                    p === activePhase && !finished
                      ? cx('font-semibold', PHASE_TEXT[p])
                      : phaseDone[p] === phaseTotals[p]
                        ? 'text-neutral-900 dark:text-white'
                        : 'text-muted-light dark:text-muted'
                  )}
                >
                  {name}
                </p>
              </div>
            ))}
          </div>

          <div
            className="overflow-hidden rounded-xl border border-border bg-panel-light dark:bg-panel"
            style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
          >
            <div className="flex items-center gap-1.5 border-b border-border px-4 py-2.5" style={{ flexShrink: 0 }}>
              <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <span className="ml-2 font-mono text-[11px] text-muted-light dark:text-muted">{SECTION.fileName}</span>
            </div>
            <div
              className="gap-1 p-3 font-mono text-[11px] leading-relaxed sm:p-4 sm:text-xs xl:text-[13px]"
              ref={codeRef}
              style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', overflow: 'hidden' }}
            >
              {lines.map((l, i) => (
                <div key={`${i}-${l}`} className="truncate text-neutral-500 opacity-60 dark:text-neutral-400" style={{ flexShrink: 0 }}>
                  {highlight(l)}
                </div>
              ))}
              <div className="wd-caret truncate text-neutral-900 dark:text-white" style={{ flexShrink: 0 }}>
                <span ref={typingRef}>{highlight(typing)}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3" style={{ flexShrink: 0 }}>
            <p className="font-mono text-xs text-muted-light dark:text-muted">
              {finished ? (
                <span className="text-emerald-600 dark:text-emerald-400">ready</span>
              ) : (
                <>
                  <span className={PHASE_TEXT[activePhase]}>{PHASES[activePhase]}</span> · {pct}%
                </>
              )}
            </p>
            <button
              onClick={run}
              className="group flex items-center gap-2 rounded-full border border-border px-4 py-2 text-xs text-neutral-900 transition-all duration-200 hover:border-neutral-400 hover:bg-panel-light active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:text-white dark:hover:border-neutral-500 dark:hover:bg-panel"
            >
              <RotateCcw size={13} className="transition-transform duration-500 group-hover:-rotate-180" />
              {SECTION.replay}
            </button>
          </div>
        </div>

        {/* ---------- Right: the live-building preview ---------- */}
        <div
          ref={stageRef}
          onMouseEnter={() => setHovering(true)}
          onMouseLeave={() => {
            setHovering(false);
            setTilt(null);
          }}
          onMouseMove={onStageMove}
          className={cx(
            'transition-all duration-700',
            has('font')
              ? 'rounded-2xl border border-border font-sans text-neutral-900 dark:text-white'
              : 'rounded-none border border-dashed border-neutral-400 bg-white font-serif text-black dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200',
            ringFor('stage')
          )}
          style={{ position: 'relative', flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}
        >
          {/* Blueprint grid that fades once CSS arrives */}
          <div
            aria-hidden="true"
            className={cx('pointer-events-none transition-opacity duration-1000', has('font') ? 'opacity-0' : 'opacity-100')}
            style={{
              position: 'absolute',
              inset: 0,
              backgroundImage: 'radial-gradient(circle, rgba(128,128,128,0.35) 1px, transparent 1px)',
              backgroundSize: '18px 18px',
            }}
          />

          {/* Phase mood: blue wash (CSS), warm glow (JS), drifting aurora (Motion) */}
          {[1, 2].map((p) => (
            <div
              key={p}
              aria-hidden="true"
              className="pointer-events-none transition-opacity duration-1000"
              style={{ position: 'absolute', inset: 0, background: PHASE_BG[p], opacity: bgPhase === p ? 1 : 0 }}
            />
          ))}
          <div
            aria-hidden="true"
            className="pointer-events-none transition-opacity duration-1000"
            style={{ position: 'absolute', inset: 0, overflow: 'hidden', opacity: bgPhase === 3 ? 1 : 0 }}
          >
            <div className="wd-aurora-a" style={{ position: 'absolute', width: '60%', height: '70%', left: '-10%', top: '-20%', borderRadius: '50%', background: 'rgba(139,92,246,0.18)', filter: 'blur(70px)' }} />
            <div className="wd-aurora-b" style={{ position: 'absolute', width: '55%', height: '60%', right: '-10%', bottom: '-20%', borderRadius: '50%', background: 'rgba(14,165,233,0.14)', filter: 'blur(70px)' }} />
          </div>

          {/* Mouse spotlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none transition-opacity duration-500"
            style={{
              position: 'absolute',
              inset: 0,
              opacity: hovering && has('font') ? 1 : 0,
              background: 'radial-gradient(380px circle at var(--sx, 50%) var(--sy, 50%), rgba(139,92,246,0.13), transparent 65%)',
            }}
          />

          {/* Scan sweep on every CSS rule */}
          {sweep > 0 && (
            <div
              key={sweep}
              aria-hidden="true"
              className="wd-sweep pointer-events-none bg-gradient-to-r from-transparent via-sky-400/25 to-transparent"
              style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: '33%', zIndex: 20 }}
            />
          )}

          {chip('stage', true)}

          {elapsed && (
            <span className="wd-pop absolute right-4 top-4 z-30 flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <Check size={12} /> {SECTION.builtIn} {elapsed}s
            </span>
          )}

          {/* Fit box: content is scaled down to fit, never cropped */}
          <div
            ref={fitBoxRef}
            className="p-4 sm:p-6 lg:p-10"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxSizing: 'border-box',
            }}
          >
            <div
              ref={contentRef}
              style={{ width: '100%', transform: `scale(${scale})`, transformOrigin: 'center center', transition: 'transform .3s ease' }}
            >
              {shown === 0 && (
                <p className="font-mono text-xs text-neutral-400 dark:text-neutral-600">{'<!-- waiting for markup -->'}</p>
              )}

              {shown >= 1 && (
                <h2
                  ref={h2Ref}
                  className={cx(
                    'wd-pop relative w-fit max-w-3xl transition-all duration-500',
                    has('type')
                      ? cx('mb-2 font-bold leading-[1.1] tracking-tight', roomyStage ? 'text-4xl xl:text-5xl' : 'text-2xl sm:text-3xl')
                      : 'mb-2 text-xl sm:text-2xl',
                    ringFor('h2')
                  )}
                >
                  {chip('h2')}
                  {SECTION.heading}
                </h2>
              )}

              {shown >= 2 && (
                <p
                  ref={pRef}
                  className={cx(
                    'wd-pop relative w-fit transition-all duration-500',
                    has('type') ? 'mb-6 text-sm text-muted-light dark:text-muted lg:text-base' : 'mb-3 text-base',
                    ringFor('p')
                  )}
                >
                  {chip('p')}
                  {SECTION.subtext}
                </p>
              )}

              <ul
                className={cx('transition-all duration-500', has('card') ? 'grid list-none gap-3 pl-0 lg:gap-4' : 'list-disc space-y-1 pl-6')}
                style={has('grid') && roomyStage ? { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' } : undefined}
              >
                {SITES.map((site, i) =>
                  shown >= 3 + i ? (
                    <li
                      key={site.name + i}
                      ref={(el) => {
                        cardRefs.current[i] = el;
                      }}
                      role={jsOn ? 'button' : undefined}
                      tabIndex={jsOn ? 0 : -1}
                      aria-expanded={jsOn ? openCard === i : undefined}
                      onClick={() => toggleCard(i)}
                      onMouseMove={(e) => onCardMove(i, e)}
                      onMouseLeave={() => setTilt(null)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleCard(i);
                        }
                      }}
                      className={cx(
                        'wd-pop group relative transition-all duration-300',
                        has('card') && 'rounded-xl border border-border',
                        has('card') && (roomyStage ? 'block p-4' : 'flex items-center gap-3 p-2.5 sm:p-3'),
                        has('card') &&
                          'hover:border-neutral-400 hover:bg-panel-light hover:shadow-xl hover:shadow-black/5 dark:hover:border-neutral-500 dark:hover:bg-panel dark:hover:shadow-black/40',
                        jsOn && 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                        tapCard === i && 'scale-95',
                        bounce && 'wd-bounce',
                        motionOn &&
                          (tilt?.i === i || (touchCard === i && !hovering)) &&
                          'border-neutral-400 shadow-xl shadow-black/5 dark:border-neutral-500 dark:shadow-black/40',
                        ringFor(`li-${i}`)
                      )}
                      style={cardStyle(i)}
                    >
                      {has('card') && motionOn && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
                          style={{
                            opacity: cardTilt(i) ? 1 : 0,
                            background: `radial-gradient(circle at ${cardTilt(i)?.mx ?? 50}% ${cardTilt(i)?.my ?? 50}%, rgba(139,92,246,0.14), transparent 60%)`,
                          }}
                        />
                      )}
                      {chip(`li-${i}`)}
                      {rippleFor(`li-${i}`)}

                      {has('card') && (
                        <>
                          <div
                            className={cx(
                              'wd-pop flex items-center justify-center overflow-hidden rounded-lg bg-panel-light text-muted-light dark:bg-panel dark:text-muted',
                              roomyStage ? 'mb-3 h-28 w-full xl:h-36' : 'h-14 w-20 shrink-0 sm:h-16 sm:w-24'
                            )}
                          >
                            {site.image ? (
                              <img
                                src={site.image}
                                alt={`${site.name} screenshot`}
                                className="h-full w-full object-cover object-top transition-transform duration-700 group-hover:scale-105"
                              />
                            ) : (
                              <ImageIcon size={20} className="transition-transform duration-500 group-hover:scale-110" />
                            )}
                          </div>
                          <ArrowUpRight
                            size={16}
                            className="absolute right-4 top-4 rounded-full bg-white p-0.5 text-neutral-900 opacity-0 transition-all duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:opacity-100 dark:bg-neutral-900 dark:text-white"
                          />
                        </>
                      )}

                      <div className={cx(has('card') && !roomyStage && 'min-w-0 flex-1')}>
                        <span
                          className={cx(
                            'transition-all duration-500',
                            has('type')
                              ? 'text-sm font-semibold text-neutral-900 no-underline dark:text-white sm:text-base'
                              : has('font')
                                ? 'underline'
                                : 'text-blue-700 underline dark:text-blue-400'
                          )}
                        >
                          {site.name}
                        </span>
                        <span
                          className={cx(
                            'transition-all duration-500',
                            has('type') ? 'mt-0.5 block text-xs text-muted-light dark:text-muted' : 'text-sm'
                          )}
                        >
                          {has('type') ? `${site.tagline} · ${site.stack}` : ` - ${site.tagline}`}
                        </span>

                        <div
                          className={cx(
                            'overflow-hidden text-xs text-muted-light transition-all duration-500 dark:text-muted',
                            openCard === i ? 'mt-3 max-h-32 opacity-100' : 'max-h-0 opacity-0'
                          )}
                        >
                          <p className="mb-2">{site.description}</p>
                          <a
                            href={site.url}
                            target="_blank"
                            rel="noreferrer"
                            tabIndex={openCard === i ? 0 : -1}
                            onClick={(e) => e.stopPropagation()}
                            className="group/link inline-flex items-center gap-1 bg-gradient-to-r from-current to-current bg-[length:0%_1px] bg-left-bottom bg-no-repeat pb-0.5 font-medium text-neutral-900 transition-[background-size] duration-300 hover:bg-[length:100%_1px] dark:text-white"
                          >
                            Visit live
                            <ArrowUpRight
                              size={12}
                              className="transition-transform duration-300 group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5"
                            />
                          </a>
                        </div>
                      </div>
                    </li>
                  ) : null
                )}
              </ul>
            </div>
          </div>

          {/* Moving cursors (arrows only) */}
          {CURSOR_COLORS.map((color, i) => (
            <div
              key={color}
              aria-hidden="true"
              className={cx('pointer-events-none transition-all ease-in-out', cursorsOn && !hovering ? 'opacity-100' : 'opacity-0')}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                zIndex: 40,
                transform: `translate(${cursorPos[i]?.x ?? 0}px, ${cursorPos[i]?.y ?? 0}px)`,
                transitionDuration: '1400ms',
              }}
            >
              <MousePointer2 size={20} className={cx('fill-current drop-shadow', color)} />
            </div>
          ))}
        </div>
      </div>
      {/* Code → element beams */}
      {beam && (
        <>
          <svg
            key={beam.key}
            aria-hidden="true"
            className="pointer-events-none"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', zIndex: 60 }}
          >
            {beam.paths.map((d, i) => (
              <path
                key={i}
                d={d}
                pathLength={1}
                fill="none"
                stroke={BEAM[beam.phase]}
                strokeWidth={2}
                strokeLinecap="round"
                className="wd-beam"
                style={{ filter: `drop-shadow(0 0 6px ${BEAM[beam.phase]})` }}
              />
            ))}
          </svg>
          {beam.paths.map((d, i) => (
            <span
              key={`${beam.key}-${i}`}
              aria-hidden="true"
              className="wd-comet pointer-events-none"
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: 8,
                height: 8,
                borderRadius: 9999,
                zIndex: 61,
                background: BEAM[beam.phase],
                boxShadow: `0 0 12px 3px ${BEAM[beam.phase]}`,
                offsetPath: `path('${d}')`,
                offsetRotate: '0deg',
              }}
            />
          ))}
        </>
      )}
    </section>
  );
};

export default WebDevSection;
