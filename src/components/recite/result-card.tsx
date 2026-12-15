/** How the reading went: the percentage first, then where to look again. */

import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { IslamicFonts, Spacing } from '@/constants/theme';
import { getIndex } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/lib/i18n';
import {
  summarize,
  type Reading,
  type ReciteWord,
  type WordMark,
} from '@/lib/recite-tracker';
import { useSettings } from '@/store/settings';

import { markStyle, useRecitePalette } from './mushaf-page';

const RING = 112;
const STROKE = 9;
const RADIUS = (RING - STROKE) / 2;
const LENGTH = 2 * Math.PI * RADIUS;

export type SaveState = { status: 'none' } | { status: 'saved'; xp: number } | { status: 'failed' };

interface ResultCardProps {
  reading: Reading;
  words: readonly ReciteWord[];
  save: SaveState;
  /** The plan's lesson was shown, so reading it to the end matters. */
  forPlan: boolean;
  nextLabel: string;
  onNext: () => void;
  /** Hear the reciter for an ayah. */
  onListen: (surah: number, ayah: number) => void;
  /** Null when there is no recording to play. */
  onPlayRecording: (() => void) | null;
  playing: boolean;
}

interface AyahIssue {
  surah: number;
  ayah: number;
  kind: WordMark['kind'];
  words: ReciteWord[];
}

/** Confirmed mistakes in reading order; neighbouring words of one kind together. */
function issuesOf(reading: Reading, words: readonly ReciteWord[]): AyahIssue[] {
  const issues: AyahIssue[] = [];
  let lastIndex = -2;
  words.forEach((word, index) => {
    const mark = reading.marks.get(word.key);
    if (!mark?.confirmed) return;
    const kind = mark.kind === 'skipped' ? 'missed' : mark.kind;
    const last = issues[issues.length - 1];
    if (
      last &&
      lastIndex === index - 1 &&
      last.kind === kind &&
      last.ayah === word.ayah &&
      last.surah === word.surah
    ) {
      last.words.push(word);
    } else {
      issues.push({ surah: word.surah, ayah: word.ayah, kind, words: [word] });
    }
    lastIndex = index;
  });
  return issues;
}

const ISSUE_LABELS: Record<string, string> = {
  wrong: 'recite.wrongWord',
  missed: 'recite.missedWords',
  added: 'recite.addedWord',
};

export function ResultCard({
  reading,
  words,
  save,
  forPlan,
  nextLabel,
  onNext,
  onListen,
  onPlayRecording,
  playing,
}: ResultCardProps) {
  const theme = useTheme();
  const t = useT();
  const palette = useRecitePalette();
  const isArabic = useSettings((state) => state.language) === 'ar';
  const summary = summarize(reading);
  const issues = issuesOf(reading, words);
  const { surahs } = getIndex();

  if (summary.wordsRead === 0) {
    return (
      <View
        testID="recite-nothing-heard"
        style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
        <ThemedText>{t('recite.nothingHeard')}</ThemedText>
      </View>
    );
  }

  return (
    <View
      testID="recite-result"
      style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <View style={styles.top}>
        <View style={styles.ring}>
          <Svg width={RING} height={RING}>
            <Circle
              cx={RING / 2}
              cy={RING / 2}
              r={RADIUS}
              stroke={theme.backgroundSelected}
              strokeWidth={STROKE}
              fill="none"
            />
            <Circle
              cx={RING / 2}
              cy={RING / 2}
              r={RADIUS}
              stroke={theme.accent}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={[(LENGTH * summary.percent) / 100, LENGTH]}
              fill="none"
              transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
            />
          </Svg>
          <View style={styles.ringText}>
            <Text testID="recite-percent" style={[styles.percent, { color: theme.text }]}>
              {summary.percent}%
            </Text>
            <Text style={[styles.percentLabel, { color: theme.textSecondary }]}>
              {t('recite.correct')}
            </Text>
          </View>
        </View>
        <View style={styles.topText}>
          <ThemedText type="smallBold">{t('recite.wordsRead', { n: summary.wordsRead })}</ThemedText>
          {issues.length === 0 ? (
            <ThemedText type="small">{t('recite.flawless')}</ThemedText>
          ) : null}
          {save.status === 'saved' ? (
            <ThemedText type="small" testID="recite-saved">
              {t('recite.saved', { xp: save.xp })}
            </ThemedText>
          ) : save.status === 'failed' ? (
            <ThemedText type="small" style={{ color: palette.mistake }}>
              {t('recite.errors.save')}
            </ThemedText>
          ) : forPlan ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('recite.notFinished')}
            </ThemedText>
          ) : null}
        </View>
      </View>

      {issues.length > 0 ? (
        <View style={styles.issues}>
          <ThemedText type="smallBold">{t('recite.lookAgain')}</ThemedText>
          {issues.map((issue) => (
            <Pressable
              key={issue.words[0].key}
              onPress={() => onListen(issue.surah, issue.ayah)}
              accessibilityRole="button"
              accessibilityLabel={`${t('mushaf.listen')}: ${surahs[issue.surah - 1]?.englishName} ${issue.ayah}`}
              testID={`recite-issue-${issue.words[0].key}`}
              style={({ pressed }) => [
                styles.issue,
                { borderTopColor: theme.border },
                pressed && styles.pressed,
              ]}>
              <ThemedText type="small" themeColor="textSecondary" style={styles.issueRef}>
                {issue.surah}:{issue.ayah}
              </ThemedText>
              <Text style={[styles.issueText, { color: theme.text }]}>
                {t(ISSUE_LABELS[issue.kind], { words: '' })}
                <Text
                  style={[
                    styles.issueWords,
                    markStyle({ kind: issue.kind, confirmed: true }, palette),
                  ]}>
                  {issue.words.map((word) => word.text).join(' ')}
                </Text>
              </Text>
              <Ionicons name="volume-medium-outline" size={20} color={theme.textSecondary} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          onPress={onNext}
          accessibilityRole="button"
          testID="recite-next"
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: theme.accent, borderColor: theme.accent },
            pressed && styles.pressed,
          ]}>
          <Text style={[styles.buttonText, { color: theme.backgroundElement }]}>{nextLabel}</Text>
          <Ionicons
            name={isArabic ? 'arrow-back' : 'arrow-forward'}
            size={16}
            color={theme.backgroundElement}
          />
        </Pressable>
        {onPlayRecording ? (
          <Pressable
            onPress={onPlayRecording}
            accessibilityRole="button"
            testID="recite-play-recording"
            style={({ pressed }) => [
              styles.button,
              { borderColor: theme.border },
              pressed && styles.pressed,
            ]}>
            <Ionicons name={playing ? 'stop' : 'play'} size={16} color={theme.text} />
            <Text style={[styles.buttonText, { color: theme.text }]}>
              {t(playing ? 'recite.stopPlaying' : 'recite.playRecording')}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
        {t('recite.autoNote')}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: Spacing.three, gap: Spacing.three },
  top: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  topText: { flex: 1, gap: Spacing.one },
  ring: { width: RING, height: RING },
  ringText: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  percent: { fontSize: 28, lineHeight: 34, fontWeight: 800 },
  percentLabel: { fontSize: 12, lineHeight: 16 },
  issues: { gap: Spacing.one },
  issue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderTopWidth: 1,
    paddingVertical: Spacing.two,
    minHeight: 44,
  },
  issueRef: { minWidth: 48 },
  issueText: { flex: 1, fontSize: 14, lineHeight: 34 },
  issueWords: { fontFamily: IslamicFonts.arabic, fontSize: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  button: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: Spacing.three,
  },
  buttonText: { fontSize: 15, fontWeight: 700 },
  note: { fontSize: 12, lineHeight: 17 },
  pressed: { opacity: 0.7 },
});
