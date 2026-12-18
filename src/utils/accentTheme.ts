import type { AccentPreset } from '../types/config';

export interface AccentPalette {
  id: AccentPreset;
  label: string;
  swatch: string;
  solidBg: string;
  solidHover: string;
  softBg: string;
  border: string;
  ring: string;
  text: string;
  textLight: string;
}

export const ACCENT_PALETTES: Record<AccentPreset, AccentPalette> = {
  violet: {
    id: 'violet',
    label: 'بنفسجي ملكي',
    swatch: '#8b5cf6',
    solidBg: 'bg-violet-600',
    solidHover: 'hover:bg-violet-500',
    softBg: 'bg-violet-600/20',
    border: 'border-violet-400',
    ring: 'focus-visible:ring-violet-400',
    text: 'text-violet-400',
    textLight: 'text-violet-200',
  },
  emerald: {
    id: 'emerald',
    label: 'أخضر رياضي',
    swatch: '#10b981',
    solidBg: 'bg-emerald-600',
    solidHover: 'hover:bg-emerald-500',
    softBg: 'bg-emerald-600/20',
    border: 'border-emerald-400',
    ring: 'focus-visible:ring-emerald-400',
    text: 'text-emerald-400',
    textLight: 'text-emerald-200',
  },
  amber: {
    id: 'amber',
    label: 'ذهبي سينمائي',
    swatch: '#f59e0b',
    solidBg: 'bg-amber-600',
    solidHover: 'hover:bg-amber-500',
    softBg: 'bg-amber-600/20',
    border: 'border-amber-400',
    ring: 'focus-visible:ring-amber-400',
    text: 'text-amber-400',
    textLight: 'text-amber-200',
  },
  cyan: {
    id: 'cyan',
    label: 'سماوي تقني',
    swatch: '#06b6d4',
    solidBg: 'bg-cyan-600',
    solidHover: 'hover:bg-cyan-500',
    softBg: 'bg-cyan-600/20',
    border: 'border-cyan-400',
    ring: 'focus-visible:ring-cyan-400',
    text: 'text-cyan-400',
    textLight: 'text-cyan-200',
  },
  rose: {
    id: 'rose',
    label: 'أحمر مباشر',
    swatch: '#e11d48',
    solidBg: 'bg-rose-600',
    solidHover: 'hover:bg-rose-500',
    softBg: 'bg-rose-600/20',
    border: 'border-rose-400',
    ring: 'focus-visible:ring-rose-400',
    text: 'text-rose-400',
    textLight: 'text-rose-200',
  },
};

export function getAccentPalette(preset?: AccentPreset): AccentPalette {
  return ACCENT_PALETTES[preset || 'violet'] || ACCENT_PALETTES.violet;
}
