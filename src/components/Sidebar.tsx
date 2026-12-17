import React, { useState, useEffect } from 'react';
import {
  Home,
  Wrench,
  Code2,
  Palette,
  Crown,
  Sun,
  Moon,
} from 'lucide-react';
import { navItems } from '../data/portfolioData';
import { useTheme } from '../context/ThemeContext';
import type { NavItem } from '../types';

const iconMap: Record<NavItem['icon'], React.ReactNode> = {
  home: <Home size={16} strokeWidth={1.8} />,
  engineering: <Wrench size={16} strokeWidth={1.8} />,
  webdev: <Code2 size={16} strokeWidth={1.8} />,
  art: <Palette size={16} strokeWidth={1.8} />,
  chess: <Crown size={16} strokeWidth={1.8} />,
};

interface NavbarProps {
  activeSection: string;
  onNavigate: (id: string) => void;
}

const Navbar: React.FC<NavbarProps> = ({
  activeSection,
  onNavigate,
}) => {
  const { theme, toggleTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);

  useEffect(() => {
    requestAnimationFrame(() => setMounted(true));
  }, []);

  return (
    <>
      <style>
        {`
          @keyframes liquidFloat {
            0%, 100% {
              transform: translateY(0) scale(1);
            }

            50% {
              transform: translateY(-4px) scale(1.012);
            }
          }
        `}
      </style>

      <nav
        className={`fixed top-4 left-1/2 z-50
                    w-auto md:w-[calc(100%-1.5rem)]
                    max-w-xl -translate-x-1/2
                    transition-all duration-700 ${
                      mounted
                        ? 'translate-y-0 opacity-100'
                        : '-translate-y-16 opacity-0'
                    }`}
        style={{
          transitionTimingFunction:
            'cubic-bezier(0.34, 1.56, 0.64, 1)',
        }}
      >
        {/* Outer Liquid Glass Shell */}
        <div
          className="
            relative flex items-center justify-center gap-1
            rounded-full
            border border-white/40 dark:border-white/[0.14]
            bg-white/35 dark:bg-white/[0.07]
            px-2 py-2
            max-md:px-1.5 max-md:py-1.5
            backdrop-blur-[30px]
            backdrop-saturate-[180%]
            shadow-[0_8px_30px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.7),inset_0_-1px_0_rgba(255,255,255,0.15)]
            dark:shadow-[0_12px_45px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.18),inset_0_-1px_0_rgba(255,255,255,0.04)]
            overflow-hidden
          "
          style={{
            animation: 'liquidFloat 4s ease-in-out infinite',
          }}
        >
          {/* Glass Highlight */}
          <div
            className="
              pointer-events-none absolute inset-x-4 top-0 h-px
              bg-gradient-to-r from-transparent via-white/80 to-transparent
              dark:via-white/30
            "
          />

          {/* Soft Internal Reflection */}
          <div
            className="
              pointer-events-none absolute inset-0
              rounded-full
              bg-gradient-to-b
              from-white/25 via-transparent to-transparent
              dark:from-white/[0.08]
            "
          />

          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            const isHovered = hoveredItem === item.id;
            const showLabel = isActive || isHovered;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                onMouseEnter={() => setHoveredItem(item.id)}
                onMouseLeave={() => setHoveredItem(null)}
                className={`
                  group relative z-10
                  flex shrink-0 items-center
                  rounded-full
                  px-3 py-2
                  max-md:px-2 max-md:py-1.5
                  text-[13px] font-medium
                  touch-manipulation
                  transition-all duration-300
                  ease-[cubic-bezier(0.4,0,0.2,1)]
                  ${
                    isActive
                      ? 'text-neutral-900 dark:text-white'
                      : 'text-neutral-500 dark:text-white/50 hover:text-neutral-900 dark:hover:text-white'
                  }
                `}
              >
                {/* Active / Hover Glass Pill */}
                {(isActive || isHovered) && (
                  <span
                    className={`
                      absolute inset-0 -z-10
                      rounded-full
                      border
                      backdrop-blur-xl
                      transition-all duration-300
                      ${
                        isActive
                          ? `
                            border-white/60
                            bg-white/60
                            shadow-[0_3px_14px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.9)]
                            dark:border-white/20
                            dark:bg-white/[0.14]
                            dark:shadow-[0_3px_18px_rgba(0,0,0,0.25),inset_0_1px_0_rgba(255,255,255,0.18)]
                          `
                          : `
                            border-white/40
                            bg-white/35
                            shadow-[0_2px_10px_rgba(0,0,0,0.05),inset_0_1px_0_rgba(255,255,255,0.7)]
                            dark:border-white/10
                            dark:bg-white/[0.07]
                          `
                      }
                    `}
                  />
                )}

                {/* Icon */}
                <span
                  className="
                    shrink-0
                    transition-transform duration-300
                    ease-[cubic-bezier(0.34,1.56,0.64,1)]
                  "
                  style={{
                    transform:
                      showLabel && !isActive
                        ? 'scale(1.1)'
                        : 'scale(1)',
                  }}
                >
                  {iconMap[item.icon]}
                </span>

                {/* Desktop Labels */}
                <span
                  className={`
                    hidden md:block
                    overflow-hidden
                    whitespace-nowrap
                    transition-all duration-300
                    ease-[cubic-bezier(0.4,0,0.2,1)]
                    ${
                      showLabel
                        ? 'ml-1.5 max-w-[120px] opacity-100'
                        : 'ml-0 max-w-0 opacity-0'
                    }
                  `}
                >
                  {item.label}
                </span>
              </button>
            );
          })}

          {/* Glass Divider */}
          <div
            className="
              h-5 w-px
              max-md:h-4
              bg-gradient-to-b
              from-transparent
              via-black/15
              to-transparent
              dark:via-white/15
            "
          />

          {/* Theme Button */}
          <button
            type="button"
            onClick={toggleTheme}
            className="
              flex shrink-0 items-center justify-center
              rounded-full p-2
              max-md:p-1.5
              text-neutral-500 dark:text-white/50
              transition-all duration-300
              hover:bg-white/30
              hover:text-neutral-900
              dark:hover:bg-white/[0.07]
              dark:hover:text-white
            "
            aria-label={`Switch to ${
              theme === 'dark' ? 'light' : 'dark'
            } mode`}
          >
            <span
              className="
                transition-transform duration-500
                ease-[cubic-bezier(0.34,1.56,0.64,1)]
              "
              style={{
                transform:
                  theme === 'dark'
                    ? 'rotate(0deg)'
                    : 'rotate(-360deg)',
              }}
            >
              {theme === 'dark' ? (
                <Sun size={16} strokeWidth={1.8} />
              ) : (
                <Moon size={16} strokeWidth={1.8} />
              )}
            </span>
          </button>
        </div>
      </nav>
    </>
  );
};

export default Navbar;