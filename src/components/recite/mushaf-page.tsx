/**
 * One mushaf page for reciting: the marker sits on the word just recited and
 * mistakes are underlined where they happened.
 */

import { memo, useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View, type TextStyle } from 'react-native';

import { resolveTextColor, toArabicIndic } from '@/components/mushaf-text';
import { IslamicFonts, Semantic, Spacing } from '@/constants/theme';
import { getIndex } from '@/data/quran';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import type { MushafPage } from '@/lib/recite-session';
import type { Reading, WordMark } from '@/lib/recite-tracker';
import { useSettings } from '@/store/settings';

const BASMALA = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';

/** Each kind has its own line, so color is never the only sign. */
const LINE_STYLES: Record<WordMark['kind'], TextStyle['textDecorationStyle']> = {
  wrong: 'solid',
  missed: 'dashed',
  skipped: 'dashed',
  added: 'dotted',
};

export interface RecitePalette {
  current: string;
  onCurrent: string;
  read: string;
  mistake: string;
  mistakeSoft: string;
  unsure: string;
}

export function useRecitePalette(): RecitePalette {
  const isDark = useColorScheme() === 'dark';
  return isDark
    ? {
        current: '#E2BE62',
        onCurrent: '#08201A',
        read: '#7FDBA6',
        mistake: '#FFA79E',
        mistakeSoft: '#4A211D',
        unsure: '#F0D98A',
      }
    : {
        current: '#F1C152',
        onCurrent: '#1C2A22',
        read: Semantic.success,
        mistake: Semantic.danger,
        mistakeSoft: Semantic.dangerSoft,
        unsure: Semantic.warningDark,
      };
}

export function markStyle(mark: WordMark, palette: RecitePalette): TextStyle {
  const color = mark.confirmed ? palette.mistake : palette.unsure;
  return {
    color,
    textDecorationLine: 'underline',
    textDecorationStyle: mark.confirmed ? LINE_STYLES[mark.kind] : 'dotted',
    textDecorationColor: color,
    ...(mark.confirmed ? { backgroundColor: palette.mistakeSoft } : null),
  };
}

type WordState = 'plain' | 'read' | 'current' | 'hidden' | 'outside';

const Word = memo(function Word({
  id,
  text,
  state,
  kind,
  confirmed,
  palette,
  onPress,
}: {
  id: number;
  text: string;
  state: WordState;
  kind?: WordMark['kind'];
  confirmed?: boolean;
  palette: RecitePalette;
  onPress: (key: number) => void;
}) {
  return (
    <Text
      testID={`recite-word-${id}`}
      suppressHighlighting
      onPress={() => onPress(id)}
      style={[
        state === 'read' && { color: palette.read },
        state === 'outside' && styles.outside,
        kind && markStyle({ kind, confirmed: Boolean(confirmed) }, palette),
        state === 'current' && [
          styles.current,
          { backgroundColor: palette.current, color: palette.onCurrent },
        ],
        state === 'hidden' && styles.hidden,
      ]}>
      {text}
    </Text>
  );
});

interface RecitePageProps {
  page: MushafPage;
  reading: Reading;
  /** Word the reader is at. */
  currentKey: number | null;
  /** True for words the reader is meant to recite now; the rest is dimmed. */
  isTarget: (surah: number, ayah: number) => boolean;
  /** Ayah the reader tapped, as "surah:ayah". */
  selected: string | null;
  hideText: boolean;
  peeked: ReadonlySet<string>;
  onAyahPress: (surah: number, ayah: number) => void;
  onWordPress: (key: number) => void;
}

export function RecitePage({
  page,
  reading,
  currentKey,
  isTarget,
  selected,
  hideText,
  peeked,
  onAyahPress,
  onWordPress,
}: RecitePageProps) {
  const theme = useTheme();
  const isDark = useColorScheme() === 'dark';
  const palette = useRecitePalette();
  const { fontScale, mushafTextColor, mushafParchment } = useSettings();
  useFollow(currentKey);

  const { surahs } = getIndex();
  const textStyle = {
    color: resolveTextColor(mushafTextColor, isDark, theme.text),
    fontSize: 26 * fontScale,
    lineHeight: 54 * fontScale,
  };

  // Continuous text, broken only where a new surah starts.
  const sections: (typeof page.ayahs)[] = [];
  for (const ayah of page.ayahs) {
    if (sections.length === 0 || ayah.number === 1) sections.push([ayah]);
    else sections[sections.length - 1].push(ayah);
  }

  return (
    <View
      testID={`recite-page-${page.page}`}
      style={[
        styles.frame,
        {
          borderColor: theme.gold,
          backgroundColor: mushafParchment ? (isDark ? '#26221A' : '#FBF3DD') : theme.backgroundElement,
        },
      ]}>
      {sections.map((ayahs) => (
        <View key={ayahs[0].surah}>
          {ayahs[0].number === 1 ? (
            <View style={[styles.surahTitle, { borderColor: theme.gold }]}>
              <Text style={[styles.surahName, { color: theme.goldText }]}>
                {surahs[ayahs[0].surah - 1]?.name}
              </Text>
            </View>
          ) : null}
          {ayahs[0].basmala ? (
            <Text
              style={[
                styles.basmala,
                { color: theme.goldText, fontSize: 23 * fontScale, lineHeight: 46 * fontScale },
              ]}>
              {BASMALA}
            </Text>
          ) : null}
          <Text style={[styles.text, textStyle]}>
            {ayahs.map((ayah) => {
              const id = `${ayah.surah}:${ayah.number}`;
              const target = isTarget(ayah.surah, ayah.number);
              return (
                <Text key={id}>
                  {ayah.words.map((word) => {
                    const mark = reading.marks.get(word.key);
                    const recited = reading.read.has(word.key);
                    const state: WordState =
                      word.key === currentKey
                        ? 'current'
                        : recited
                          ? 'read'
                          : hideText && !peeked.has(id)
                            ? 'hidden'
                            : target
                              ? 'plain'
                              : 'outside';
                    return (
                      <Text key={word.key}>
                        <Word
                          id={word.key}
                          text={word.text}
                          state={state}
                          kind={mark?.kind}
                          confirmed={mark?.confirmed}
                          palette={palette}
                          onPress={onWordPress}
                        />{' '}
                      </Text>
                    );
                  })}
                  <Text
                    testID={`recite-ayah-${ayah.surah}-${ayah.number}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${surahs[ayah.surah - 1]?.englishName} ${ayah.number}`}
                    suppressHighlighting
                    onPress={() => onAyahPress(ayah.surah, ayah.number)}
                    style={[
                      styles.marker,
                      { color: theme.goldText, fontSize: 19 * fontScale },
                      selected === id && {
                        backgroundColor: palette.current,
                        color: palette.onCurrent,
                      },
                    ]}>
                    {`﴿${toArabicIndic(ayah.number)}﴾`}
                  </Text>{' '}
                </Text>
              );
            })}
          </Text>
        </View>
      ))}
      <Text style={[styles.pageNumber, { color: theme.goldText }]}>{toArabicIndic(page.page)}</Text>
    </View>
  );
}

/** Keeps the marker away from the screen edges and the microphone bar (web). */
function useFollow(currentKey: number | null) {
  useEffect(() => {
    if (Platform.OS !== 'web' || currentKey === null) return;
    const word = document.querySelector(`[data-testid="recite-word-${currentKey}"]`);
    if (!word) return;
    const { top, bottom } = word.getBoundingClientRect();
    if (top > 130 && bottom < window.innerHeight - 240) return;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduceMotion) => {
      word.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }, [currentKey]);
}

const styles = StyleSheet.create({
  frame: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  surahTitle: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: Spacing.one,
    marginVertical: Spacing.two,
    alignItems: 'center',
  },
  surahName: { fontFamily: IslamicFonts.arabicBold, fontSize: 20, lineHeight: 36 },
  basmala: { fontFamily: IslamicFonts.arabic, textAlign: 'center', marginBottom: Spacing.one },
  text: { fontFamily: IslamicFonts.arabic, textAlign: 'justify', writingDirection: 'rtl' },
  current: { borderRadius: 6 },
  outside: { opacity: 0.45 },
  hidden: { opacity: 0 },
  marker: { fontFamily: IslamicFonts.arabic, borderRadius: 6 },
  pageNumber: {
    fontFamily: IslamicFonts.arabic,
    fontSize: 15,
    lineHeight: 26,
    textAlign: 'center',
    marginTop: Spacing.two,
  },
});
