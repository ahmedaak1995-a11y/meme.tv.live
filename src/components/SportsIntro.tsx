import { useEffect, useState } from 'react';
import '../styles/sportsIntro.css';

interface SportsIntroProps {
  logoUrl: string;
  siteName: string;
  onComplete: () => void;
}

const INTRO_HOLD_MS = 4000;
const INTRO_FADE_MS = 520;
const INTRO_POSTER_SRC = '/assets/sports-intro-stadium.jpg';

/**
 * Clean, smooth, strictly unskippable 4-second cinematic sports stadium intro.
 * Contains zero skip buttons, zero countdown timers, zero progress bars, and zero loading labels.
 */
export function SportsIntro({ logoUrl, siteName, onComplete }: SportsIntroProps) {
  const [fading, setFading] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => {
      setFading(true);
    }, INTRO_HOLD_MS);

    const finishTimer = window.setTimeout(() => {
      onComplete();
    }, INTRO_HOLD_MS + INTRO_FADE_MS);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(finishTimer);
    };
  }, [onComplete]);

  return (
    <div
      role="presentation"
      aria-hidden="true"
      className={`fixed inset-0 z-[120] overflow-hidden bg-[#05070B] select-none transition-opacity duration-500 ease-out ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Massive Panoramic Sports Stadium Poster with smooth cinematic zoom */}
      <img
        src={INTRO_POSTER_SRC}
        alt=""
        decoding="sync"
        loading="eager"
        draggable={false}
        className="intro-stadium-motion absolute inset-0 h-full w-full object-cover object-center"
      />

      {/* Atmospheric vignette & deep contrast gradient for crisp logo presence */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#05070B]/88 via-[#05070B]/35 to-[#05070B]/70" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(37,99,235,0.16),transparent_62%)]" />

      {/* Optical broadcast light sweep */}
      <div className="intro-sweep-beam pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent" />

      {/* Centered Platform Logo & Identity (No timer, no progress bar, no skip button) */}
      <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-6 text-center">
        <div className="intro-logo-motion flex flex-col items-center gap-4">
          {logoUrl && !logoFailed ? (
            <img
              src={logoUrl}
              alt={siteName}
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              className="h-24 w-24 sm:h-32 sm:w-32 md:h-36 md:w-36 rounded-3xl object-cover border border-white/25 shadow-2xl shadow-black/70"
            />
          ) : (
            <div className="flex h-24 w-24 sm:h-32 sm:w-32 items-center justify-center rounded-3xl bg-blue-600 text-4xl sm:text-5xl font-black text-white shadow-2xl shadow-black/70">
              {siteName.slice(0, 1)}
            </div>
          )}

          <span className="font-display text-2xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.85)]">
            {siteName}
          </span>
        </div>
      </div>
    </div>
  );
}
