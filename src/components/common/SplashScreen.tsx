import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';

export const SplashScreen: React.FC = () => {
  const [visible, setVisible] = useState(() => {
    try {
      return !sessionStorage.getItem('mfm_splash_shown');
    } catch {
      return true;
    }
  });

  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!visible) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = prefersReducedMotion ? 500 : 1750;
    const fadeDuration = prefersReducedMotion ? 150 : 380;

    const timer = setTimeout(() => {
      setFading(true);
      const closeTimer = setTimeout(() => {
        setVisible(false);
        try {
          sessionStorage.setItem('mfm_splash_shown', 'true');
        } catch {
          // Ignore storage quota errors
        }
      }, fadeDuration);

      return () => clearTimeout(closeTimer);
    }, duration);

    return () => clearTimeout(timer);
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white text-[#06233f] overflow-hidden transition-opacity duration-400 ease-out select-none ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      aria-hidden="true"
    >
      {/* Top-Left Layered Curved Emerald & Mint Waves */}
      <motion.svg
        initial={{ opacity: 0, x: -32, y: -32 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        viewBox="0 0 400 260"
        preserveAspectRatio="none"
        className="absolute top-0 left-0 w-[85vw] max-w-[440px] h-[24vh] max-h-[220px] pointer-events-none"
      >
        {/* Outer pale mint wave */}
        <path
          d="M 0 0 L 390 0 C 310 25, 275 85, 200 135 C 125 185, 55 180, 0 245 Z"
          fill="#d1fae5"
          opacity="0.7"
        />
        {/* Mid soft emerald wave */}
        <path
          d="M 0 0 L 315 0 C 245 35, 210 95, 140 130 C 80 160, 35 165, 0 215 Z"
          fill="#6ee7b7"
          opacity="0.65"
        />
        {/* Inner rich emerald wave */}
        <path
          d="M 0 0 L 210 0 C 165 40, 125 85, 70 110 C 35 125, 15 140, 0 165 Z"
          fill="#00b86b"
          opacity="0.88"
        />
      </motion.svg>

      {/* Bottom Layered Curved Emerald & Deep Navy Waves */}
      <motion.svg
        initial={{ opacity: 0, y: 36 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        viewBox="0 0 500 220"
        preserveAspectRatio="none"
        className="absolute bottom-0 left-0 w-full h-[22vh] max-h-[210px] pointer-events-none"
      >
        {/* Top light mint wave */}
        <path
          d="M 0 175 C 130 140, 265 185, 390 120 C 440 94, 475 58, 500 22 L 500 220 L 0 220 Z"
          fill="#bbf7d0"
          opacity="0.75"
        />
        {/* Mid bright emerald wave */}
        <path
          d="M 0 192 C 155 152, 295 190, 420 128 C 460 108, 485 82, 500 58 L 500 220 L 0 220 Z"
          fill="#00b86b"
          opacity="0.92"
        />
        {/* Deep navy bottom crest */}
        <path
          d="M 0 208 C 160 185, 310 205, 435 148 C 468 133, 488 112, 500 94 L 500 220 L 0 220 Z"
          fill="#051c33"
        />
      </motion.svg>

      {/* Centered Animated Brand Logo, Tagline & Progress Loader */}
      <div className="relative z-10 flex flex-col items-center text-center px-6 w-full max-w-sm">
        {/* Official Brand Logo (Zoom + Reveal Animation) */}
        <motion.div
          initial={{ opacity: 0, scale: 0.78, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          className="flex items-center justify-center"
        >
          <img
            src="/assets/aistudio/image_e11f9498.png"
            alt="My Finance Manager"
            className="w-64 sm:w-72 h-auto object-contain"
          />
        </motion.div>

        {/* Tagline: Track • Manage • Grow */}
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25, duration: 0.45 }}
          className="mt-2.5 text-sm sm:text-base font-medium italic tracking-wide text-[#0b243e]"
        >
          <span>Track</span>
          <span className="text-[#00b86b] mx-2 not-italic">•</span>
          <span>Manage</span>
          <span className="text-[#00b86b] mx-2 not-italic">•</span>
          <span>Grow</span>
        </motion.p>

        {/* Emerald Progress Bar */}
        <motion.div
          initial={{ opacity: 0, scaleX: 0.9 }}
          animate={{ opacity: 1, scaleX: 1 }}
          transition={{ delay: 0.35, duration: 0.35 }}
          className="w-56 sm:w-64 h-1.5 bg-[#d1fae5] rounded-full mt-8 overflow-hidden"
        >
          <motion.div
            initial={{ width: '6%' }}
            animate={{ width: '100%' }}
            transition={{ duration: 1.35, ease: [0.25, 0.8, 0.25, 1] }}
            className="h-full bg-gradient-to-r from-[#059669] to-[#00c875] rounded-full"
          />
        </motion.div>

        {/* Loading Caption */}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.45, duration: 0.4 }}
          className="text-xs text-[#476078] font-medium mt-3 tracking-tight"
        >
          Loading your financial dashboard...
        </motion.p>
      </div>
    </div>
  );
};
