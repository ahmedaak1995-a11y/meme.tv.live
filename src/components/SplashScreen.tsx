import { useEffect, useState } from 'react';
import { ArrowLeft, Play } from 'lucide-react';
import type { PublicSiteConfig } from '../types/config';
import { getAccentPalette } from '../utils/accentTheme';

interface SplashScreenProps {
  ready: boolean;
  onEnter: () => void;
  siteConfig?: PublicSiteConfig;
}

const DEFAULT_POSTER_SRC = '/src/assets/images/memi_channels_poster_1797448220605.jpg';
const DEFAULT_APP_ICON_SRC = '/assets/aistudio/file_00000000eea88210839f71284307351e_f7aa0987.png';

export function SplashScreen({ ready, onEnter, siteConfig }: SplashScreenProps) {
  const [closing, setClosing] = useState(false);
  const [posterError, setPosterError] = useState(false);
  const [iconError, setIconError] = useState(false);

  const siteName = siteConfig?.siteName || 'ميمي';
  const brandTag = siteConfig?.siteBrandTag || 'MEMI';
  const subtitle =
    siteConfig?.siteSubtitle ||
    'بث مباشر فائق الجودة للرياضة والقنوات التلفزيونية والإذاعية حتى دقة 4K';
  const posterSrc = siteConfig?.splashPosterUrl || DEFAULT_POSTER_SRC;
  const iconSrc = siteConfig?.logoUrl || DEFAULT_APP_ICON_SRC;
  const durationMs = siteConfig?.splashDurationMs || 2600;
  const accent = getAccentPalette(siteConfig?.accentPreset);

  const handleDismiss = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onEnter, 260);
  };

  useEffect(() => {
    const autoTimer = window.setTimeout(() => {
      handleDismiss();
    }, ready ? durationMs : Math.max(durationMs, 3000));
    return () => window.clearTimeout(autoTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, durationMs]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`شاشة الترحيب منصة ${siteName}`}
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#06070D] transition-opacity duration-300 ${
        closing ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Full-bleed channels & sports broadcast poster */}
      {!posterError && (
        <img
          src={posterSrc}
          alt={`بوستر قنوات ${siteName} للبث المباشر`}
          referrerPolicy="no-referrer"
          onError={() => setPosterError(true)}
          className="absolute inset-0 h-full w-full object-cover object-center scale-[1.02]"
        />
      )}

      {/* Measured contrast scrim */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-[#06070D] via-[#06070D]/75 to-[#06070D]/65"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(124,58,237,0.22)_0%,rgba(6,7,13,0.9)_72%)]"
      />

      {/* Centered Brand Lockup & Entry CTA */}
      <div className="relative z-10 mx-auto flex w-full max-w-xl flex-col items-center px-6 text-center">
        <div className="mb-6 rounded-3xl p-1.5 bg-gradient-to-b from-white/30 via-white/10 to-amber-400/35 shadow-2xl shadow-black/70">
          <div className="h-28 w-28 sm:h-36 sm:w-36 overflow-hidden rounded-[20px] bg-[#0B0B14]">
            {!iconError ? (
              <img
                src={iconSrc}
                alt={`شعار ${siteName} ${brandTag}`}
                referrerPolicy="no-referrer"
                onError={() => setIconError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className={`flex h-full w-full items-center justify-center ${accent.solidBg} text-3xl font-extrabold text-white`}>
                {siteName.slice(0, 1)}
              </div>
            )}
          </div>
        </div>

        <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
          {siteName} <span className={accent.text}>· {brandTag}</span>
        </h1>

        <p className="mt-3 max-w-md text-sm sm:text-base text-slate-200/90 leading-relaxed">
          {subtitle}
        </p>

        {/* Subtle progress bar */}
        <div className="mt-6 h-1 w-48 overflow-hidden rounded-full bg-white/15">
          <div
            className={`h-full rounded-full ${accent.solidBg} transition-all duration-700 ${
              ready ? 'w-full' : 'w-2/3'
            }`}
          />
        </div>

        <div className="mt-7 flex items-center gap-3">
          <button
            type="button"
            onClick={handleDismiss}
            className={`inline-flex min-h-[46px] items-center gap-2.5 whitespace-nowrap rounded-xl ${accent.solidBg} ${accent.solidHover} px-6 py-3 text-sm font-bold text-white shadow-lg shadow-black/60 transition-colors focus:outline-none focus-visible:ring-2 ${accent.ring}`}
          >
            <Play className="h-4 w-4 fill-white" />
            <span>ابدأ المشاهدة الآن</span>
            <ArrowLeft className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
