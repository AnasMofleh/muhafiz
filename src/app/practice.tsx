import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IslamicScreen, ScreenHeader } from '@/components/islamic/screen';
import { NumberField, SurahField } from '@/components/session-pickers';
import { ThemedText } from '@/components/themed-text';
import { Brand, Spacing } from '@/constants/theme';
import { juzOfGlobal, juzRange, pageOfGlobal, pageRange } from '@/data/juz';
import { getIndex, globalAyahNumber } from '@/data/quran';
import type { AyahRef } from '@/data/types';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/lib/i18n';
import { loadPlanSession, type PlanSession } from '@/lib/modes';
import { rangeLabel, spanLabel, type AyahRange } from '@/lib/practice-session';
import { mergeUnits } from '@/lib/scheduler';
import { useSettings } from '@/store/settings';

type IconName = ComponentProps<typeof Ionicons>['name'];
type Source = 'plan' | 'surah' | 'juz' | 'page';
type Mode = 'hide-ayah' | 'flashcards' | 'quiz';

const SOURCES: { key: Source; labelKey: string }[] = [
  { key: 'plan', labelKey: 'practice.sourcePlan' },
  { key: 'surah', labelKey: 'practice.sourceSurah' },
  { key: 'juz', labelKey: 'practice.sourceJuz' },
  { key: 'page', labelKey: 'practice.sourcePage' },
];

/** The first mode is the default one. */
const MODES: { key: Mode; labelKey: string; captionKey: string; icon: IconName }[] = [
  {
    key: 'hide-ayah',
    labelKey: 'practice.hideAyah',
    captionKey: 'practice.hideAyahCaption',
    icon: 'eye-off-outline',
  },
  {
    key: 'flashcards',
    labelKey: 'practice.flashcards',
    captionKey: 'practice.flashcardsCaption',
    icon: 'albums-outline',
  },
  {
    key: 'quiz',
    labelKey: 'practice.quiz',
    captionKey: 'practice.quizCaption',
    icon: 'help-circle-outline',
  },
];

interface Setup {
  source: Source;
  mode: Mode;
  start: AyahRef;
  end: AyahRef;
  juzFrom: number;
  juzTo: number;
  page: number;
}

function ayahCountOf(surah: number): number {
  return getIndex().surahs[surah - 1]?.ayahCount ?? 1;
}

/**
 * A fresh setup: continue the plan with Hide & Recite. The other sources start
 * at the plan's surah, juz and page, so switching to them stays close by.
 */
function newSetup(session: PlanSession | null): Setup {
  const card = session?.lesson[0] ?? session?.review[0];
  const ref: AyahRef = card ? { surah: card.surah, ayah: card.startAyah } : { surah: 1, ayah: 1 };
  const global = globalAyahNumber(ref);
  const juz = juzOfGlobal(global);
  return {
    source: session?.plan ? 'plan' : 'surah',
    mode: 'hide-ayah',
    start: { surah: ref.surah, ayah: 1 },
    end: { surah: ref.surah, ayah: ayahCountOf(ref.surah) },
    juzFrom: juz,
    juzTo: juz,
    page: pageOfGlobal(global),
  };
}

/** The chosen ayahs; null for the plan. Reversed ends are put in order. */
function chosenRange(setup: Setup): AyahRange | null {
  switch (setup.source) {
    case 'plan':
      return null;
    case 'surah': {
      const a = globalAyahNumber(setup.start);
      const b = globalAyahNumber(setup.end);
      return { from: Math.min(a, b), to: Math.max(a, b) };
    }
    case 'juz':
      return {
        from: juzRange(Math.min(setup.juzFrom, setup.juzTo))[0],
        to: juzRange(Math.max(setup.juzFrom, setup.juzTo))[1],
      };
    case 'page': {
      const [from, to] = pageRange(setup.page);
      return { from, to };
    }
  }
}

/**
 * Every visit sets up a new session: what to train (the plan, or a span of
 * surahs, juz or one page), then how.
 */
export default function PracticeScreen() {
  const theme = useTheme();
  const isDark = useColorScheme() === 'dark';
  const router = useRouter();
  const t = useT();
  const language = useSettings((state) => state.language);
  const accent = isDark ? '#43D6A3' : Brand.emerald;
  const onAccent = isDark ? '#06231B' : '#fff';

  const [session, setSession] = useState<PlanSession | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const begin = (next: PlanSession | null) => {
        if (!active) return;
        setSession(next);
        setSetup(newSetup(next));
        setFailed(next === null);
      };
      loadPlanSession().then(begin, () => begin(null));
      return () => {
        active = false;
      };
    }, [])
  );

  if (!setup) {
    return (
      <IslamicScreen>
        <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
          <ScreenHeader title={t('practice.title')} backTestID="practice-back" />
          <View style={styles.center}>
            <ActivityIndicator size="large" color={accent} />
          </View>
        </SafeAreaView>
      </IslamicScreen>
    );
  }

  const update = (patch: Partial<Setup>) => setSetup({ ...setup, ...patch });
  const range = chosenRange(setup);

  const lesson = session?.lesson ?? [];
  const review = session?.review ?? [];
  const planUnits = lesson.length > 0 ? lesson : review;
  const planSpan = mergeUnits(planUnits.map((card) => card.unitKey))[0];
  const canStart = range !== null || planSpan !== undefined;

  const start = () =>
    router.push({
      pathname: `/practice/${setup.mode}`,
      params: range ? { from: String(range.from), to: String(range.to) } : {},
    });

  const planTitle = session?.repeat
    ? t('practice.planRepeat')
    : lesson.length > 0
      ? t('practice.planLesson')
      : t('practice.planReview');

  return (
    <IslamicScreen>
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        <ScreenHeader
          title={t('practice.title')}
          subtitle={t('practice.newSession')}
          backTestID="practice-back"
        />

        <ScrollView
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">
          {failed ? (
            <ThemedText style={styles.note} themeColor="textSecondary">
              {t('practice.loadFailed')}
            </ThemedText>
          ) : null}

          <ThemedText style={styles.sectionTitle}>{t('practice.whatTitle')}</ThemedText>
          <View style={styles.sourceRow}>
            {SOURCES.map(({ key, labelKey }) => {
              const selected = setup.source === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => update({ source: key })}
                  style={[
                    styles.sourceChip,
                    {
                      borderColor: selected ? accent : theme.border,
                      backgroundColor: selected ? accent : theme.backgroundElement,
                    },
                  ]}
                  accessibilityRole="radio"
                  aria-checked={selected}
                  testID={`practice-source-${key}`}>
                  <ThemedText
                    style={[styles.sourceText, { color: selected ? onAccent : theme.text }]}
                    numberOfLines={1}>
                    {t(labelKey)}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.sourceBody, { backgroundColor: theme.backgroundElement }]}>
            {setup.source === 'plan' ? (
              planSpan ? (
                <>
                  <ThemedText style={styles.note} themeColor="textSecondary">
                    {planTitle}
                  </ThemedText>
                  <ThemedText style={styles.rangeText} testID="practice-range">
                    {spanLabel(planSpan, language)}
                  </ThemedText>
                  {lesson.length > 0 && review.length > 0 ? (
                    <ThemedText style={styles.note} themeColor="textSecondary">
                      {t('practice.planThenReview', { count: review.length })}
                    </ThemedText>
                  ) : null}
                </>
              ) : (
                <>
                  <ThemedText style={styles.note} themeColor="textSecondary">
                    {session?.plan ? t('practice.planEmpty') : t('practice.planMissing')}
                  </ThemedText>
                  {session?.plan ? null : (
                    <Pressable
                      onPress={() => router.push('/onboarding')}
                      style={({ pressed }) => [
                        styles.secondaryBtn,
                        { borderColor: accent },
                        pressed && styles.pressed,
                      ]}
                      accessibilityRole="button"
                      testID="practice-create-plan">
                      <ThemedText style={[styles.secondaryBtnText, { color: accent }]}>
                        {t('path.createPlan')}
                      </ThemedText>
                    </Pressable>
                  )}
                </>
              )
            ) : null}

            {setup.source === 'surah' ? (
              <>
                <View style={styles.fieldRow}>
                  <SurahField
                    label={t('practice.fromSurah')}
                    value={setup.start.surah}
                    onChange={(surah) =>
                      update({
                        start: { surah, ayah: 1 },
                        end: { surah, ayah: ayahCountOf(surah) },
                      })
                    }
                    testID="practice-from-surah"
                  />
                  <NumberField
                    label={t('common.ayah')}
                    value={setup.start.ayah}
                    max={ayahCountOf(setup.start.surah)}
                    onChange={(ayah) => update({ start: { ...setup.start, ayah } })}
                    testID="practice-from-ayah"
                  />
                </View>
                <View style={styles.fieldRow}>
                  <SurahField
                    label={t('practice.toSurah')}
                    value={setup.end.surah}
                    onChange={(surah) =>
                      update({
                        start: surah < setup.start.surah ? { surah, ayah: 1 } : setup.start,
                        end: { surah, ayah: ayahCountOf(surah) },
                      })
                    }
                    testID="practice-to-surah"
                  />
                  <NumberField
                    label={t('common.ayah')}
                    value={setup.end.ayah}
                    max={ayahCountOf(setup.end.surah)}
                    onChange={(ayah) => update({ end: { ...setup.end, ayah } })}
                    testID="practice-to-ayah"
                  />
                </View>
              </>
            ) : null}

            {setup.source === 'juz' ? (
              <View style={styles.fieldRow}>
                <NumberField
                  label={t('practice.fromJuz')}
                  value={setup.juzFrom}
                  max={30}
                  onChange={(juzFrom) => update({ juzFrom })}
                  testID="practice-from-juz"
                />
                <NumberField
                  label={t('practice.toJuz')}
                  value={setup.juzTo}
                  max={30}
                  onChange={(juzTo) => update({ juzTo })}
                  testID="practice-to-juz"
                />
              </View>
            ) : null}

            {setup.source === 'page' ? (
              <NumberField
                label={t('practice.pageNumber')}
                value={setup.page}
                max={getIndex().pageStarts.length}
                onChange={(page) => update({ page })}
                testID="practice-page"
              />
            ) : null}

            {range ? (
              <ThemedText style={styles.note} themeColor="textSecondary" testID="practice-range">
                {rangeLabel(range, language)}
                {range.to > range.from
                  ? ` · ${range.to - range.from + 1} ${t('common.ayahs')}`
                  : ''}
              </ThemedText>
            ) : null}
          </View>

          <ThemedText style={styles.sectionTitle}>{t('practice.howTitle')}</ThemedText>
          {MODES.map((mode) => {
            const selected = setup.mode === mode.key;
            return (
              <Pressable
                key={mode.key}
                onPress={() => update({ mode: mode.key })}
                accessibilityRole="radio"
                accessibilityLabel={`${t(mode.labelKey)} — ${t(mode.captionKey)}`}
                aria-checked={selected}
                testID={`practice-mode-${mode.key}`}
                style={({ pressed }) => [
                  styles.modeRow,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: selected ? accent : 'transparent',
                  },
                  pressed && styles.pressed,
                ]}>
                <View
                  style={[
                    styles.modeIcon,
                    { backgroundColor: isDark ? Brand.emeraldDark : Brand.emeraldSoft },
                  ]}>
                  <Ionicons
                    name={mode.icon}
                    size={20}
                    color={isDark ? '#fff' : Brand.emeraldDark}
                  />
                </View>
                <View style={styles.modeText}>
                  <ThemedText style={styles.modeLabel}>{t(mode.labelKey)}</ThemedText>
                  <ThemedText style={styles.modeCaption} themeColor="textSecondary">
                    {t(mode.captionKey)}
                  </ThemedText>
                </View>
                <Ionicons
                  name={selected ? 'radio-button-on' : 'radio-button-off'}
                  size={22}
                  color={selected ? accent : theme.textSecondary}
                />
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.actions}>
          <Pressable
            onPress={start}
            disabled={!canStart}
            style={({ pressed }) => [
              styles.primaryBtn,
              { backgroundColor: accent },
              (pressed || !canStart) && styles.pressed,
              !canStart && styles.disabled,
            ]}
            accessibilityRole="button"
            aria-disabled={!canStart}
            testID="practice-start">
            <Ionicons name="play" size={18} color={onAccent} />
            <ThemedText style={[styles.primaryBtnText, { color: onAccent }]}>
              {t('practice.start')}
            </ThemedText>
          </Pressable>
        </View>
      </SafeAreaView>
    </IslamicScreen>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  sectionTitle: { fontSize: 16, fontWeight: 700, marginTop: Spacing.two },
  sourceRow: { flexDirection: 'row', gap: Spacing.two },
  sourceChip: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.one,
  },
  sourceText: { fontSize: 14, fontWeight: 700 },
  sourceBody: { borderRadius: 16, padding: Spacing.three, gap: Spacing.two },
  rangeText: { fontSize: 22, lineHeight: 32, fontWeight: 700 },
  note: { fontSize: 13, lineHeight: 20 },
  fieldRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: Spacing.two,
  },
  secondaryBtn: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
  },
  secondaryBtnText: { fontSize: 15, fontWeight: 700 },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: 16,
    borderWidth: 2,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
  },
  modeIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeText: { flex: 1 },
  modeLabel: { fontSize: 16, lineHeight: 22, fontWeight: 700 },
  modeCaption: { fontSize: 12, lineHeight: 16 },
  actions: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: 14,
    paddingVertical: Spacing.three,
  },
  primaryBtnText: { fontSize: 16, fontWeight: 700 },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.4 },
});
