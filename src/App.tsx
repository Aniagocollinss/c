import React, { useEffect, useRef, useState } from 'react';
import Preloader from './components/Preloader';
import Sidebar from './components/Sidebar';
import Hero from './components/Hero';
import EngineeringSection from './components/EngineeringSection';
import WebDevSection from './components/WebDevSection';
import ArtSection from './components/ArtSection';
import ChessSection from './components/ChessSection';


import { navItems } from './data/portfolioData';

// ─────────────────────────────────────────────────────────────
// Stacked sections: each one scrolls normally until its bottom reaches
// the bottom of the screen, then pauses there while the next one slides
// over it. A numbered folder tab rides on top of each section.
// Pure CSS `position: sticky` — the JS only measures heights.
// ─────────────────────────────────────────────────────────────
const STACK: { label: string; node: React.ReactNode }[] = [
  { label: 'Engineering', node: <EngineeringSection /> },
  { label: 'Web Dev', node: <WebDevSection /> },
  { label: 'Art', node: <ArtSection /> },
  { label: 'Chess', node: <ChessSection /> },
];

/** Height of a fixed/sticky top navbar, if there is one (0 otherwise). */
function navOffset() {
  let h = 0;
  document.querySelectorAll<HTMLElement>('header, nav, [data-navbar]').forEach((el) => {
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') return;
    const r = el.getBoundingClientRect();
    if (r.top <= 1 && r.bottom > 0 && r.height < window.innerHeight * 0.4 && r.width > window.innerWidth * 0.5) {
      h = Math.max(h, r.bottom);
    }
  });
  return Math.round(h);
}

const TAB_H = 22; // height of the number box, px

const StackedSections: React.FC = () => {
  const items = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      // pause just low enough that the number box stays visible
      const top = navOffset() + TAB_H;
      document.documentElement.style.setProperty('--stack-top', `${top}px`);
      const vh = window.innerHeight;
      items.current.forEach((el) => {
        // short sections pause at the top; tall ones pause when their bottom meets the screen bottom
        if (el) el.style.top = `${Math.min(top, vh - el.offsetHeight)}px`;
      });
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(measure); };
    measure();
    const ro = new ResizeObserver(queue);
    items.current.forEach((el) => el && ro.observe(el));
    window.addEventListener('resize', queue);
    const late = setTimeout(queue, 2700); // after the preloader, once the navbar has settled
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', queue);
      clearTimeout(late);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className="[--tab-step:58px] lg:[--tab-step:176px]">
      <style>{`.stack-tab { clip-path: polygon(8px 0, calc(100% - 8px) 0, 100% 100%, 0 100%); }`}</style>
      {STACK.map((s, i) => {
        const num = String(i + 1).padStart(3, '0');
        return (
          <React.Fragment key={s.label}>
            {/* where this section starts in the normal flow — used by the navbar links */}
            <div data-stack-marker aria-hidden />
            <div data-stack-item ref={(el) => { items.current[i] = el; }} className="sticky" style={{ zIndex: i + 1 }}>
              {/* the small number box: sits on the section's top edge, takes no space of its own */}
              <span className="stack-tab absolute bottom-full flex items-center gap-1.5 bg-panel-light px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-900 dark:bg-[#171614] dark:text-white"
                style={{ height: TAB_H, left: `calc(12px + var(--tab-step) * ${i})` }}>
                <span className="hidden h-1.5 w-1.5 bg-accent lg:block" />
                {num}<span className="hidden whitespace-nowrap lg:inline">· {s.label}</span>
              </span>
              {/* the section itself, unchanged */}
              <div className="relative bg-panel-light dark:bg-[#171614]">
                {s.node}
              </div>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
};

const App: React.FC = () => {
  const [isLoading, setIsLoading] = useState(true);
  const [activeSection, setActiveSection] = useState('home');
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsLoading(false);
    }, 2500);

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    // Stacked sections stay on screen underneath the one covering them,
    // so the active one is the LAST section in the middle band, not the first.
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        });
        const current = [...navItems].reverse().find((item) => visible.has(item.id));
        if (current) setActiveSection(current.id);
      },
      {
        rootMargin: '-40% 0px -50% 0px',
        threshold: 0,
      }
    );

    navItems.forEach((item) => {
      const el = document.getElementById(item.id);

      if (el) {
        sectionRefs.current[item.id] = el;
        observer.observe(el);
      }
    });

    return () => observer.disconnect();
  }, []);

  const handleNavigate = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    // a pinned (sticky) section reports where it is pinned, not where it starts,
    // so scroll to the marker that sits at its real start
    const item = el.closest('[data-stack-item]');
    const marker = item?.previousElementSibling;
    if (marker instanceof HTMLElement && marker.hasAttribute('data-stack-marker')) {
      const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stack-top')) || 0;
      window.scrollTo({ top: marker.getBoundingClientRect().top + window.scrollY - nav, behavior: 'smooth' });
      return;
    }
    el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <>
      {/* Portfolio */}
      <div className="min-h-screen w-full bg-panel-light text-neutral-900 dark:bg-[#171614] dark:text-white">

        {/* Top Navbar */}
        <Sidebar
          activeSection={activeSection}
          onNavigate={handleNavigate}
        />

        {/* Main Content */}
        <main className="w-full">
          <Hero />

          <StackedSections />
        </main>
      </div>

      {/* Preloader */}
      <Preloader
        isLoading={isLoading}
        duration={2500}
      />
    </>
  );
};

export default App;
