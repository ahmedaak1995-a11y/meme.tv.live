import type { AccentPreset, SiteTemplateId } from '../types/config';

export interface AccentPalette {
  id: AccentPreset;
  label: string;
  swatch: string;
  glowRgb: string;
  solidBg: string;
  solidHover: string;
  softBg: string;
  border: string;
  ring: string;
  text: string;
  textLight: string;
}

export interface SiteTemplateDef {
  id: SiteTemplateId;
  name: string;
  description: string;
  defaultAccent: AccentPreset;
  previewGradient: string;
  pageBg: string;
  railBg: string;
  headerBg: string;
  surfaceBg: string;
  cardBg: string;
  cardHoverBg: string;
  borderClass: string;
  heroScrim: string;
  stageBg: string;
  glassClass: string;
}

export const ACCENT_PALETTES: Record<AccentPreset, AccentPalette> = {
  violet: {
    id: 'violet',
    label: 'أزرق فولاذي',
    swatch: '#3b82f6',
    glowRgb: '59, 130, 246',
    solidBg: 'bg-blue-600',
    solidHover: 'hover:bg-blue-500',
    softBg: 'bg-blue-500/15',
    border: 'border-blue-500',
    ring: 'focus-visible:ring-blue-400',
    text: 'text-blue-400',
    textLight: 'text-blue-300',
  },
  emerald: {
    id: 'emerald',
    label: 'أخضر هادئ',
    swatch: '#10b981',
    glowRgb: '16, 185, 129',
    solidBg: 'bg-emerald-600',
    solidHover: 'hover:bg-emerald-500',
    softBg: 'bg-emerald-500/15',
    border: 'border-emerald-500',
    ring: 'focus-visible:ring-emerald-400',
    text: 'text-emerald-400',
    textLight: 'text-emerald-300',
  },
  amber: {
    id: 'amber',
    label: 'ذهبي دافئ',
    swatch: '#d97706',
    glowRgb: '217, 119, 6',
    solidBg: 'bg-amber-600',
    solidHover: 'hover:bg-amber-500',
    softBg: 'bg-amber-500/15',
    border: 'border-amber-500',
    ring: 'focus-visible:ring-amber-400',
    text: 'text-amber-400',
    textLight: 'text-amber-300',
  },
  cyan: {
    id: 'cyan',
    label: 'سماوي نقي',
    swatch: '#0284c7',
    glowRgb: '2, 132, 199',
    solidBg: 'bg-sky-600',
    solidHover: 'hover:bg-sky-500',
    softBg: 'bg-sky-500/15',
    border: 'border-sky-500',
    ring: 'focus-visible:ring-sky-400',
    text: 'text-sky-400',
    textLight: 'text-sky-300',
  },
  rose: {
    id: 'rose',
    label: 'أحمر تحريري',
    swatch: '#e11d48',
    glowRgb: '225, 29, 72',
    solidBg: 'bg-rose-600',
    solidHover: 'hover:bg-rose-500',
    softBg: 'bg-rose-500/15',
    border: 'border-rose-500',
    ring: 'focus-visible:ring-rose-400',
    text: 'text-rose-400',
    textLight: 'text-rose-300',
  },
};

export const SITE_TEMPLATES: Record<SiteTemplateId, SiteTemplateDef> = {
  'android-tv': {
    id: 'android-tv',
    name: 'Classic Flat Dark',
    description: 'تصميم مسطح واضح ومتزن لجميع الشاشات وأجهزة التلفزيون.',
    defaultAccent: 'violet',
    previewGradient: 'linear-gradient(135deg, #090A0D 0%, #141821 100%)',
    pageBg: 'bg-[#090A0D]',
    railBg: 'bg-[#0D0F14]',
    headerBg: 'bg-[#090A0D]/95',
    surfaceBg: 'bg-[#111318]',
    cardBg: 'bg-[#111318]',
    cardHoverBg: 'hover:bg-[#171A22]',
    borderClass: 'border-white/[0.08]',
    heroScrim: 'from-[#090A0D] via-[#090A0D]/75 to-transparent',
    stageBg: 'bg-[#0D0F14]',
    glassClass: '',
  },
  'tod-cinema': {
    id: 'tod-cinema',
    name: 'Editorial Cinema',
    description: 'واجهة مسطحة نظيفة عالية التباين بدون مؤثرات ثلاثية الأبعاد أو نيون.',
    defaultAccent: 'emerald',
    previewGradient: 'linear-gradient(135deg, #090A0D 0%, #111318 100%)',
    pageBg: 'bg-[#090A0D]',
    railBg: 'bg-[#0D0F14]',
    headerBg: 'bg-[#090A0D]/95',
    surfaceBg: 'bg-[#111318]',
    cardBg: 'bg-[#111318]',
    cardHoverBg: 'hover:bg-[#171A22]',
    borderClass: 'border-white/[0.08]',
    heroScrim: 'from-[#090A0D] via-[#090A0D]/78 to-transparent',
    stageBg: 'bg-[#0D0F14]',
    glassClass: '',
  },
  'apple-glass': {
    id: 'apple-glass',
    name: 'Slate Studio',
    description: 'تدرجات فحمية هادئة مع فواصل دقيقة ووضوح عالٍ للنصوص.',
    defaultAccent: 'cyan',
    previewGradient: 'linear-gradient(135deg, #0B0E14 0%, #171D28 100%)',
    pageBg: 'bg-[#0B0E14]',
    railBg: 'bg-[#0F131B]',
    headerBg: 'bg-[#0B0E14]/95',
    surfaceBg: 'bg-[#121721]',
    cardBg: 'bg-[#121721]',
    cardHoverBg: 'hover:bg-[#1A202D]',
    borderClass: 'border-white/[0.09]',
    heroScrim: 'from-[#0B0E14] via-[#0B0E14]/75 to-transparent',
    stageBg: 'bg-[#0F131B]',
    glassClass: '',
  },
  'stadium-gold': {
    id: 'stadium-gold',
    name: 'Warm Graphite',
    description: 'خلفية داكنة دافئة مع لمسة كهرمانية متزنة.',
    defaultAccent: 'amber',
    previewGradient: 'linear-gradient(135deg, #0C0B09 0%, #1C1915 100%)',
    pageBg: 'bg-[#0C0B09]',
    railBg: 'bg-[#11100D]',
    headerBg: 'bg-[#0C0B09]/95',
    surfaceBg: 'bg-[#141310]',
    cardBg: 'bg-[#141310]',
    cardHoverBg: 'hover:bg-[#1D1B16]',
    borderClass: 'border-white/[0.08]',
    heroScrim: 'from-[#0C0B09] via-[#0C0B09]/76 to-transparent',
    stageBg: 'bg-[#11100D]',
    glassClass: '',
  },
  'neon-arena': {
    id: 'neon-arena',
    name: 'Obsidian Clean',
    description: 'واجهة مسطحة عالية التباين بدون نيون وبإطار تحريري واضح.',
    defaultAccent: 'rose',
    previewGradient: 'linear-gradient(135deg, #0A0A0D 0%, #18171E 100%)',
    pageBg: 'bg-[#0A0A0D]',
    railBg: 'bg-[#0E0E13]',
    headerBg: 'bg-[#0A0A0D]/95',
    surfaceBg: 'bg-[#121218]',
    cardBg: 'bg-[#121218]',
    cardHoverBg: 'hover:bg-[#1A1A22]',
    borderClass: 'border-white/[0.08]',
    heroScrim: 'from-[#0A0A0D] via-[#0A0A0D]/76 to-transparent',
    stageBg: 'bg-[#0E0E13]',
    glassClass: '',
  },
};

export function getAccentPalette(preset?: AccentPreset): AccentPalette {
  return ACCENT_PALETTES[preset || 'violet'] || ACCENT_PALETTES.violet;
}

export function getSiteTemplate(id?: SiteTemplateId): SiteTemplateDef {
  return SITE_TEMPLATES[id || 'android-tv'] || SITE_TEMPLATES['android-tv'];
}
