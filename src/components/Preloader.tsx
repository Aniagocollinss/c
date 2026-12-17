import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
interface PreloaderProps {
  isLoading: boolean;
  onComplete?: () => void;
  duration?: number;
}
const Preloader: React.FC<PreloaderProps> = ({
  isLoading,
  onComplete,
  duration = 2500
}) => {
  const [progress, setProgress] = useState(0);
  const name = 'COLLINS ANIAGO';
  const letters = name.split('');
  useEffect(() => {
    if (!isLoading) {
      const timer = setTimeout(() => {
        onComplete?.();
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [isLoading, onComplete]);
  /*
   * Progress is deliberately independent from the name finishing.
   * This allows both animations to happen together.
   */
  useEffect(() => {
    if (!isLoading) return;
    setProgress(0);
    const startTime = performance.now();
    const updateProgress = (currentTime: number) => {
      const elapsed = currentTime - startTime;
      const percentage = Math.min((elapsed / duration) * 100, 100);
      setProgress(percentage);
      if (percentage < 100) {
        requestAnimationFrame(updateProgress);
      }
    };
    const animationFrame = requestAnimationFrame(updateProgress);
    return () => cancelAnimationFrame(animationFrame);
  }, [isLoading, duration]);
  /*
   * The underline follows the approximate timing of the letters.
   * It starts early and completes around the same time as the name.
   */
  const underlineDelay = 0.45;
  return (
    <AnimatePresence mode="wait">
      {isLoading && (
        <motion.div
          className="fixed inset-0 z-[9999] flex flex-col items-center justify-center overflow-hidden bg-[#F5F2EB]"
          initial={{
            y: 0,
            backgroundColor: '#F5F2EB'
          }}
       exit={{
  y: '100%',
  opacity: 0,
  transition: {
    y: {
      duration: 1.2,
      ease: [0.76, 0, 0.24, 1]
    },
    opacity: {
      duration: 1.2,
      ease: 'easeInOut'
    }
  }
}}
        >
          <div className="text-center px-4 w-full max-w-5xl">
            {/* WelcomE */}
            <motion.p
              className="text-xs md:text-sm tracking-[0.35em] text-[#8A918C] mb-6 font-medium uppercase"
              initial={{
                opacity: 0,
                y: 15
              }}
              animate={{
                opacity: 1,
                y: 0
              }}
              transition={{
                delay: 0.2,
                duration: 0.5,
                ease: 'easeOut'
              }}
            >
              Welcome 
            </motion.p>
            {/* Name + Curved Underline */}
            <div className="relative inline-block mb-12">
              <motion.h1
                className="
                  text-[2.8rem]
                  sm:text-5xl
                  md:text-7xl
                  lg:text-8xl
                  font-bold
                  text-[#1C241E]
                  tracking-[-0.025em]
                  flex
                  justify-center
                  flex-wrap
                  whitespace-pre
                  leading-none
                "
                initial={{ opacity: 1 }}
              >
                {letters.map((letter, index) => {
                  /*
                   * Slightly different rotations create a playful,
                   * hand-crafted feeling without making the text messy.
                   */
                  const rotation =
                    index % 3 === 0
                      ? -3
                      : index % 3 === 1
                        ? 2
                        : -1;
                  return (
                    <motion.span
                      key={index}
                      className="inline-block"
                      initial={{
                        opacity: 0,
                        y: 55,
                        scale: 0.75,
                        rotate: rotation * 2
                      }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        scale: 1,
                        rotate: rotation
                      }}
                      transition={{
                        delay: 0.35 + index * 0.075,
                        type: 'spring',
                        stiffness: 280,
                        damping: 12,
                        mass: 0.65
                      }}
                    >
                      {letter === ' ' ? '\u00A0' : letter}
                    </motion.span>
                  );
                })}
              </motion.h1>
              {/* More Curvy Hand-Drawn Underline */}
              <motion.svg
                className="
                  absolute
                  left-[-5%]
                  -bottom-7
                  w-[110%]
                  h-8
                  overflow-visible
                "
                viewBox="0 0 600 45"
                preserveAspectRatio="none"
              >
                <motion.path
                  d="
                    M 5 18
                    C 45 5, 80 38, 125 20
                    C 165 4, 205 39, 250 19
                    C 295 1, 335 40, 380 20
                    C 425 3, 465 37, 505 18
                    C 540 5, 565 28, 595 15
                  "
                  fill="none"
                  stroke="#1C241E"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={1}
                  initial={{
                    pathLength: 0,
                    opacity: 0
                  }}
                  animate={{
                    pathLength: 1,
                    opacity: 1
                  }}
                  transition={{
                    delay: underlineDelay,
                    duration: 1.45,
                    ease: 'easeInOut'
                  }}
                />
              </motion.svg>
            </div>
            {/* Tagline */}
            <motion.p
              className="
                text-xs
                md:text-sm
                tracking-[0.2em]
                text-[#8A918C]
                font-medium
                uppercase
              "
              initial={{
                opacity: 0,
                y: 15
              }}
              animate={{
                opacity: 1,
                y: 0
              }}
              transition={{
                delay: 1.25,
                duration: 0.6,
                ease: 'easeOut'
              }}
            >
              Mechanical Engineer • Front-End Web Developer • Artist 
            </motion.p>
            {/* Progress Bar */}
            <div className="w-52 h-[2px] bg-[#D8D4CD] mt-16 mx-auto overflow-hidden rounded-full">
              <motion.div
                className="h-full bg-[#1C241E] rounded-full"
                style={{
                  width: `${progress}%`
                }}
              />
            </div>
            {/* Progress Percentage */}
            <motion.div
              className="
                mt-3
                text-[9px]
                tracking-[0.25em]
                text-[#8A918C]
                font-medium
              "
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{
                delay: 0.4,
                duration: 0.4
              }}
            >
              {Math.round(progress).toString().padStart(3, '')}%
            </motion.div>
          </div>
          {/* Bottom Details */}
          <motion.div
            className="
              absolute
              bottom-8
              left-8
              text-[9px]
              tracking-[0.3em]
              text-[#8A918C]
              uppercase
            "
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{
              delay: 0.8,
              duration: 0.5
            }}
          >
             {/*  Portfolio / 2026 */}
          </motion.div>
          <motion.div
            className="
              absolute
              bottom-8
              right-8
              text-[9px]
              tracking-[0.3em]
              text-[#8A918C]
              uppercase
            "
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{
              delay: 0.8,
              duration: 0.5
            }}
          >
             {/*  Engineering • Design • Code */}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
export default Preloader;