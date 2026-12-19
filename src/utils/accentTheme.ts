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
    label: 'بنفسجي ملكي',
    swatch: '#8b5cf6',
    glowRgb: '139, 92, 246',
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
    glowRgb: '16, 185, 129',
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
    glowRgb: '245, 158, 11',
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
    glowRgb: '6, 182, 212',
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
    glowRgb: '225, 29, 72',
    solidBg: 'bg-rose-600',
    solidHover: 'hover:bg-rose-500',
    softBg: 'bg-rose-600/20',
    border: 'border-rose-400',
    ring: 'focus-visible:ring-rose-400',
    text: 'text-rose-400',
    textLight: 'text-rose-200',
  },
};

export const SITE_TEMPLATES: Record<SiteTemplateId, SiteTemplateDef> = {
  'android-tv': {
    id: 'android-tv',
    name: 'Android TV',
    description: 'تصميم تلفزيون أندرويد عصري ببطاقات عريضة وحركات سلسة.',
    defaultAccent: 'violet',
    previewGradient: 'linear-gradient(135deg, #06070A 0%, #1c1638 60%, #7c3aed 100%)',
    pageBg: 'bg-[#06070A]',
    railBg: 'bg-[#080A0F]',
    headerBg: 'bg-[#06070A]/92',
    surfaceBg: 'bg-[#0D1017]',
    cardBg: 'bg-[#0D1017]',
    cardHoverBg: 'hover:bg-[#131722]',
    borderClass: 'border-white/[0.08]',
    heroScrim: 'from-[#06070A] via-[#06070A]/68 to-transparent',
    stageBg: 'bg-[#090B10]',
    glassClass: '',
  },
  'tod-cinema': {
    id: 'tod-cinema',
    name: 'TOD Sports Cinema',
    description: 'سينما داكنة فاخرة مستوحاة من TOD وApple TV ببطاقات واسعة وتباين ناعم.',
    defaultAccent: 'emerald',
    previewGradient: 'linear-gradient(135deg, #050608 0%, #101622 60%, #8b5cf6 100%)',
    pageBg: 'bg-[#06070A]',
    railBg: 'bg-[#07090D]',
    headerBg: 'bg-[#06070A]/92',
    surfaceBg: 'bg-[#0C0F16]',
    cardBg: 'bg-[#0C0F16]',
    cardHoverBg: 'hover:bg-[#121621]',
    borderClass: 'border-white/[0.08]',
    heroScrim: 'from-[#06070A] via-[#06070A]/70 to-transparent',
    stageBg: 'bg-[#080A0F]',
    glassClass: '',
  },
  'apple-glass': {
    id: 'apple-glass',
    name: 'Spatial Glass',
    description: 'واجهات زجاجية شفافة فاخرة بلمسة ضبابية وإطارات ناعمة.',
    defaultAccent: 'cyan',
    previewGradient: 'linear-gradient(135deg, #0c1220 0%, #162a3e 55%, #06b6d4 100%)',
    pageBg: 'bg-[#090F1A]',
    railBg: 'bg-[#0D1524]/80 backdrop-blur-xl',
    headerBg: 'bg-[#0D1524]/75 backdrop-blur-xl',
    surfaceBg: 'bg-white/[0.05] backdrop-blur-xl',
    cardBg: 'bg-white/[0.045] backdrop-blur-md',
    cardHoverBg: 'hover:bg-white/[0.1]',
    borderClass: 'border-white/15',
    heroScrim: 'from-[#090F1A] via-[#090F1A]/60 to-transparent',
    stageBg: 'bg-[#0C1423]/90 backdrop-blur-xl',
    glassClass: 'backdrop-blur-xl',
  },
  'stadium-gold': {
    id: 'stadium-gold',
    name: 'Stadium VIP Gold',
    description: 'قالب فاخر بلمسات ذهبية دافئة وتباين سينمائي للمباريات الكبرى.',
    defaultAccent: 'amber',
    previewGradient: 'linear-gradient(135deg, #0d0b08 0%, #2b2110 55%, #d97706 100%)',
    pageBg: 'bg-[#0B0907]',
    railBg: 'bg-[#100D09]',
    headerBg: 'bg-[#0B0907]/95',
    surfaceBg: 'bg-[#15110C]',
    cardBg: 'bg-[#16120C]',
    cardHoverBg: 'hover:bg-[#221B12]',
    borderClass: 'border-amber-400/18',
    heroScrim: 'from-[#0B0907] via-[#0B0907]/68 to-transparent',
    stageBg: 'bg-[#110E0A]',
    glassClass: '',
  },
  'neon-arena': {
    id: 'neon-arena',
    name: 'Neon Arena',
    description: 'حيوية رياضية بإضاءات نيون خفيفة وتفاعل حركي بارز للبطاقات.',
    defaultAccent: 'rose',
    previewGradient: 'linear-gradient(135deg, #0a0616 0%, #2d1236 55%, #e11d48 100%)',
    pageBg: 'bg-[#090613]',
    railBg: 'bg-[#0E091C]',
    headerBg: 'bg-[#090613]/95',
    surfaceBg: 'bg-[#130C24]',
    cardBg: 'bg-[#140D26]',
    cardHoverBg: 'hover:bg-[#21153D]',
    borderClass: 'border-rose-400/18',
    heroScrim: 'from-[#090613] via-[#090613]/65 to-transparent',
    stageBg: 'bg-[#0E081B]',
    glassClass: '',
  },
};

export function getAccentPalette(preset?: AccentPreset): AccentPalette {
  return ACCENT_PALETTES[preset || 'violet'] || ACCENT_PALETTES.violet;
}

export function getSiteTemplate(id?: SiteTemplateId): SiteTemplateDef {
  return SITE_TEMPLATES[id || 'android-tv'] || SITE_TEMPLATES['android-tv'];
}
