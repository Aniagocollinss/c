import React, { useEffect, useState } from 'react';
import { ArrowDown, MapPin } from 'lucide-react';
import { motion, animate, useMotionValue } from 'framer-motion';
import VelvetCurtain from './VelvetCurtain';

// ============================================================
// HERO
// ============================================================

const Hero: React.FC = () => {
  const names = ['ANIAGO', 'Chiwendu', 'Collins'];

  const [typedNames, setTypedNames] = useState<string[]>(['', '', '']);
  const [typingStarted, setTypingStarted] = useState(false);
  const [typingFinished, setTypingFinished] = useState(false);

  // 0 = curtain closed, 1 = drawn aside (rests on the last 30% of the screen)
  const curtainProgress = useMotionValue(0);

  // ============================================================
  // CURTAIN: MOVE FIRST, THEN START TYPING
  // ============================================================

  useEffect(() => {
    let controls: ReturnType<typeof animate> | undefined;

    const timer = window.setTimeout(() => {
      controls = animate(curtainProgress, 1, {
        duration: 2.0,
        ease: [0.76, 0, 0.24, 1],
        onComplete: () => setTypingStarted(true),
      });
    }, 2300);

    return () => {
      window.clearTimeout(timer);
      controls?.stop();
    };
  }, [curtainProgress]);

  // ============================================================
  // NAME TYPING
  // ============================================================

  useEffect(() => {
    if (!typingStarted) return;

    let cancelled = false;
    let timer: number | undefined;

    const wait = (duration: number) =>
      new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, duration);
      });

    const typeNames = async () => {
      for (let nameIndex = 0; nameIndex < names.length; nameIndex++) {
        const name = names[nameIndex];

        for (let i = 0; i <= name.length; i++) {
          if (cancelled) return;

          setTypedNames((previous) => {
            const updated = [...previous];
            updated[nameIndex] = name.slice(0, i);
            return updated;
          });

          await wait(95);
        }

        await wait(180);
      }

      if (!cancelled) setTypingFinished(true);
    };

    typeNames();

    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [typingStarted]);

  // ============================================================
  // WHATSAPP
  // ============================================================

  const WHATSAPP_NUMBER = '2349045598704';

  const whatsappMessage = encodeURIComponent(
    "Hi Collins, I came across your portfolio and I'd like to give you a job."
  );

  // ============================================================
  // RENDER
  // ============================================================

  return (
    <section
      id="home"
      className="relative isolate flex min-h-[560px] h-[100svh] w-full overflow-hidden bg-[#FFFDF7] dark:bg-[#191815]"
    >
      {/* HERO CONTENT */}

      <div className="relative z-10 mx-auto flex w-full max-w-7xl items-center px-5 pb-12 pt-20 sm:px-10 sm:pt-24 lg:px-12">

        <div className="flex w-full flex-col items-start justify-center">

          {/* INTRODUCTION */}

          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={
              typingStarted
                ? { opacity: 1, y: 0 }
                : { opacity: 0, y: 15 }
            }
            transition={{ duration: 0.7, ease: 'easeOut' }}
            className="mb-4 flex items-center gap-3 sm:mb-5 sm:gap-4"
          >
            <p className="text-[10px] font-medium tracking-[0.25em] text-neutral-600 dark:text-[#B8B1A6] sm:text-sm sm:tracking-[0.3em]">
              HELLO, I'M
            </p>

            <div className="h-px w-10 bg-neutral-400 dark:bg-[#555047] sm:w-20" />
          </motion.div>

          {/* NAME */}

          <div className="w-full text-neutral-900 dark:text-[#F4F0E8]">
            <h1 className="text-[clamp(3.1rem,13.5vw,6.2rem)] font-bold leading-[0.91] tracking-[-0.055em] sm:text-6xl md:text-7xl lg:text-[5.5rem] xl:text-[6.2rem]">
              <span className="block">{typedNames[0]}</span>
              <span className="block">{typedNames[1]}</span>
              <span className="block text-neutral-500 dark:text-[#AFA89C]">
                {typedNames[2]}
              </span>
            </h1>
          </div>

          {/* PROFESSION */}

          <motion.p
            initial={{ opacity: 0, y: 15 }}
            animate={
              typingFinished
                ? { opacity: 1, y: 0 }
                : { opacity: 0, y: 15 }
            }
            transition={{ duration: 0.7, ease: 'easeOut' }}
            className="mt-5 max-w-md text-[12px] leading-6 text-neutral-600 dark:text-[#B8B1A6] sm:mt-6 sm:max-w-xl sm:text-base sm:leading-7"
          >
            Mechanical Engineer
            <span className="mx-1.5 sm:mx-2">·</span>
            Front-End Developer
            <span className="mx-1.5 sm:mx-2">·</span>
            Artist
          </motion.p>

          {/* CONTACT BUTTON */}

          <motion.a
            href={`https://wa.me/${WHATSAPP_NUMBER}?text=${whatsappMessage}`}
            target="_blank"
            rel="noopener noreferrer"
            initial={{ opacity: 0, y: 15 }}
            animate={
              typingFinished
                ? { opacity: 1, y: [0, -4, 0] }
                : { opacity: 0, y: 15 }
            }
            transition={
              typingFinished
                ? {
                    opacity: {
                      delay: 0.2,
                      duration: 0.7,
                    },
                    y: {
                      duration: 3.5,
                      repeat: Infinity,
                      ease: 'easeInOut',
                      delay: 0.9,
                    },
                  }
                : { duration: 0.7 }
            }
            whileHover={{ scale: 1.04, y: 0 }}
            whileTap={{ scale: 0.97 }}
            className="mt-6 inline-flex items-center gap-3 rounded-full bg-neutral-900 px-5 py-3 text-xs font-medium text-white shadow-sm transition-shadow hover:shadow-xl sm:mt-7 sm:px-6 sm:text-sm dark:bg-[#F4F0E8] dark:text-[#191815]"
          >
            Send me a DM
            <ArrowDown size={15} />
          </motion.a>

          {/* LOCATION AND AVAILABILITY */}

          <motion.div
            initial={{ opacity: 0 }}
            animate={typingFinished ? { opacity: 1 } : { opacity: 0 }}
            transition={{ delay: 0.4, duration: 0.7 }}
            className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-3 text-[11px] text-neutral-500 dark:text-[#9E978C] sm:mt-6 sm:gap-3 sm:text-sm"
          >
            <div className="flex items-center gap-2">
              <MapPin size={13} strokeWidth={1.8} />
              <span>Port Harcourt, Nigeria</span>
            </div>

            <span className="hidden h-4 w-px bg-neutral-300 dark:bg-[#45423D] sm:block" />

            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-green-500" />
              Open to opportunities
            </span>
          </motion.div>

        </div>
      </div>

      {/* ========================================================
          CURTAIN
      ======================================================== */}

      <VelvetCurtain progress={curtainProgress} travel={0.7} hemGap={0.00001}
       />

    </section>
  );
};

export default Hero;