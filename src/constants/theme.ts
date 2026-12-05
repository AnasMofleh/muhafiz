/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

/**
 * Islamic design palette — warm parchment & ink by day, deep night-emerald
 * & antique gold by night. Every screen reads these tokens via useTheme(),
 * so the whole app shares one look.
 */
export const Colors = {
  light: {
    text: '#1C2A22', // ink
    background: '#F6F0E1', // parchment
    backgroundElement: '#FFFBF1', // ivory card
    backgroundSelected: '#EEE3C9', // pressed / track
    textSecondary: '#6B634D',
    /** hairline ornament borders */
    border: '#E2D2A8',
    /** primary action / mastered */
    accent: '#196F15',
    /** decorative gold (strokes, stars) */
    gold: '#B8913A',
    /** gold that is readable as text (≥ 4.5:1 on ivory) */
    goldText: '#8A6A12',
  },
  dark: {
    text: '#F4ECD8',
    background: '#08201A', // night emerald
    backgroundElement: '#0F2D25',
    backgroundSelected: '#173D33',
    textSecondary: '#B6AE93',
    border: '#2A4B3F',
    accent: '#5DCB8A',
    gold: '#E2BE62',
    goldText: '#E9C979',
  },
} as const;

/** Jewel tones used for medallions (emerald, lapis, gold, turquoise, garnet, indigo). */
export const Jewel = {
  emerald: '#196F15',
  lapis: '#15546F',
  gold: '#A57E26',
  turquoise: '#0E7C7B',
  garnet: '#8A3240',
  indigo: '#3A4A7A',
} as const;

/** Font families loaded in the root layout. Amiri also carries Latin glyphs. */
export const IslamicFonts = {
  display: 'Amiri-Bold',
  arabic: 'Amiri',
  arabicBold: 'Amiri-Bold',
} as const;

/** Semantic status colors shared across practice modes (theme-independent). */
export const Semantic = {
  danger: '#B3261E',
  dangerSoft: '#FDECEA',
  warning: '#C19A42',
  warningDark: '#8A6A12',
  success: '#196F15',
  successBright: '#43D6A3', // readable on dark backgrounds
} as const;

/**
 * Brand palette — the Alsalam color template: mosque green (#196F15),
 * teal-navy (#15546F), gold (#F1C152 / #C19A42) on white.
 */
export const Brand = {
  emerald: '#196F15',
  emeraldSoft: '#E6F0E6',
  emeraldDark: '#0F4A0C',
  teal: '#15546F',
  tealSoft: '#E3EDF2',
  gold: '#F1C152',
  /** deeper gold for light-mode text/borders (contrast ≥ 4.5:1) */
  goldDark: '#8A6A12',
  goldSoft: '#FBF3DD',
  ayahHighlight: '#F5EFD8', // parchment tone behind the active ayah
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
