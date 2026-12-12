/**
 * Verse-by-verse reader building blocks: one card per ayah with its verse key,
 * actions, the Uthmani text and the translation underneath, plus the surah
 * intro shown above the first ayah.
 */

import { Ionicons } from '@expo/vector-icons';
import { memo, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { toArabicIndic } from '@/components/mushaf-text';
import { Brand, IslamicFonts, Spacing } from '@/constants/theme';
import type { Ayah, SurahData } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/lib/i18n';

/** Uthmani text face for the reader. */
export const QURAN_FONT = 'Amiri';

const BASMALA_TEXT = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';

/** Text sizes at fontScale 1; everything scales with the reader's text size. */
const ARABIC_SIZE = 28;
const ARABIC_LINE = 2.05;
const TRANSLATION_SIZE_LTR = 16;
const TRANSLATION_SIZE_RTL = 17;

type IconName = ComponentProps<typeof Ionicons>['name'];

function ActionButton({
  icon,
  label,
  color,
  active,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  color: string;
  active?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={active === undefined ? undefined : { selected: active }}
      testID={testID}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
      <Ionicons name={icon} size={19} color={color} />
    </Pressable>
  );
}

interface VerseCardProps {
  surahNumber: number;
  ayah: Ayah;
  translation?: string;
  translationRtl: boolean;
  fontScale: number;
  /** Resolved Quran text color (honors the reader's text color option). */
  textColor: string;
  isCurrent: boolean;
  isPlaying: boolean;
  /** Background for the ayah that is playing. */
  highlight: string;
  onPlay: (ayah: number) => void;
  onShare: (ayah: number) => void;
}

export const VerseCard = memo(function VerseCard({
  surahNumber,
  ayah,
  translation,
  translationRtl,
  fontScale,
  textColor,
  isCurrent,
  isPlaying,
  highlight,
  onPlay,
  onShare,
}: VerseCardProps) {
  const theme = useTheme();
  const t = useT();
  const ref = `${surahNumber}:${ayah.number}`;
  const playingThis = isCurrent && isPlaying;
  const arabicSize = ARABIC_SIZE * fontScale;
  const translationSize = (translationRtl ? TRANSLATION_SIZE_RTL : TRANSLATION_SIZE_LTR) * fontScale;

  return (
    <View
      testID={`verse-${ayah.number}`}
      style={[
        styles.verse,
        { borderBottomColor: theme.border },
        isCurrent && { backgroundColor: highlight },
      ]}>
      <View style={styles.verseTop}>
        <View style={[styles.keyPill, { borderColor: theme.border }]}>
          <Text style={[styles.keyText, { color: theme.textSecondary }]}>{ref}</Text>
        </View>
        <View style={styles.flex} />
        <ActionButton
          icon={playingThis ? 'pause' : 'play'}
          label={t(playingThis ? 'mushaf.pauseAyah' : 'mushaf.playAyah', { ref })}
          color={isCurrent ? theme.accent : theme.textSecondary}
          active={playingThis}
          onPress={() => onPlay(ayah.number)}
          testID={`verse-play-${ayah.number}`}
        />
        <ActionButton
          icon="share-outline"
          label={t('mushaf.shareAyah', { ref })}
          color={theme.textSecondary}
          onPress={() => onShare(ayah.number)}
          testID={`verse-share-${ayah.number}`}
        />
      </View>

      <Text
        selectable
        style={[
          styles.arabic,
          { fontSize: arabicSize, lineHeight: arabicSize * ARABIC_LINE, color: textColor },
        ]}>
        {ayah.text_uthmani}
        {ayah.sajda ? ' ۩' : ''}
        {' '}
        <Text style={[styles.marker, { color: theme.goldText, fontSize: arabicSize * 0.72 }]}>
          {'﴿'}
          {toArabicIndic(ayah.number)}
          {'﴾'}
        </Text>
      </Text>

      {translation ? (
        <Text
          selectable
          style={[
            styles.translation,
            translationRtl ? styles.rtl : styles.ltr,
            {
              color: theme.text,
              fontSize: translationSize,
              lineHeight: translationSize * (translationRtl ? 1.9 : 1.6),
            },
          ]}>
          {translation}
        </Text>
      ) : null}
    </View>
  );
});

interface SurahIntroProps {
  surah: SurahData;
  fontScale: number;
  /** Translation credit line; omitted when translations are hidden. */
  credit?: string;
  onListen: () => void;
}

/** Block above the first ayah: surah facts, a Listen button and the basmala. */
export function SurahIntro({ surah, fontScale, credit, onListen }: SurahIntroProps) {
  const theme = useTheme();
  const t = useT();
  const firstJuz = surah.ayahs[0]?.juz ?? 1;
  const lastJuz = surah.ayahs[surah.ayahs.length - 1]?.juz ?? firstJuz;
  const juz = t('mushaf.juz', { n: firstJuz === lastJuz ? firstJuz : `${firstJuz}–${lastJuz}` });
  const showBasmala = surah.ayahs[0]?.basmalaStripped === true;
  const basmalaSize = 26 * fontScale;

  return (
    <View style={[styles.intro, { borderBottomColor: theme.border }]}>
      <Text style={[styles.introMeaning, { color: theme.text }]}>{surah.englishNameTranslation}</Text>
      <Text style={[styles.introMeta, { color: theme.textSecondary }]}>
        {surah.revelationType === 'Meccan' ? t('mushaf.meccan') : t('mushaf.medinan')} ·{' '}
        {surah.ayahCount} {t('common.ayahs')} · {juz}
      </Text>
      <Pressable
        onPress={onListen}
        accessibilityRole="button"
        accessibilityLabel={t('mushaf.listen')}
        testID="surah-listen"
        style={({ pressed }) => [styles.listenBtn, pressed && styles.pressed]}>
        <Ionicons name="play" size={16} color="#fff" />
        <Text style={styles.listenText}>{t('mushaf.listen')}</Text>
      </Pressable>
      {showBasmala ? (
        <Text
          style={[
            styles.basmala,
            { color: theme.goldText, fontSize: basmalaSize, lineHeight: basmalaSize * 1.9 },
          ]}>
          {BASMALA_TEXT}
        </Text>
      ) : null}
      {credit ? (
        <Text style={[styles.credit, { color: theme.textSecondary }]}>{credit}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  verse: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  verseTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  keyPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  keyText: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  action: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arabic: {
    fontFamily: QURAN_FONT,
    fontWeight: '400',
    textAlign: 'right',
    writingDirection: 'rtl',
    marginTop: Spacing.two,
  },
  marker: { fontFamily: QURAN_FONT },
  translation: { marginTop: Spacing.three },
  rtl: { textAlign: 'right', writingDirection: 'rtl' },
  ltr: { textAlign: 'left', writingDirection: 'ltr' },
  intro: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  introMeaning: { fontFamily: IslamicFonts.display, fontSize: 20, lineHeight: 28, textAlign: 'center' },
  introMeta: { fontSize: 13, textAlign: 'center' },
  listenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Brand.emerald,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: 8,
    marginTop: Spacing.one,
  },
  listenText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  basmala: { fontFamily: QURAN_FONT, textAlign: 'center', marginTop: Spacing.two },
  credit: { fontSize: 12, textAlign: 'center' },
});
