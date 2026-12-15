import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { JourneyMap, type JourneyLevel } from '@/components/islamic/journey-map';
import { Medallion } from '@/components/islamic/ornaments';
import { IslamicScreen, ScreenHeader } from '@/components/islamic/screen';
import { IslamicFonts, Jewel, Spacing } from '@/constants/theme';
import {
  JUZ_NAMES_AR,
  juzOfGlobal,
  juzRange,
  pageOfGlobal,
  pageRange,
  surahOfGlobal,
  surahRange,
  surahShortNameAr,
} from '@/data/juz';
import { getIndex, globalAyahNumber } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';
import {
  ensureDb,
  getActivePlan,
  getAllCards,
  getReviewLogsSince,
  type CardRow,
  type PlanRow,
  type ReviewLogRow,
} from '@/lib/db';
import { useT } from '@/lib/i18n';
import { getGoalAyahCount, getPlanSurahs } from '@/lib/scheduler';
import { useSettings, type JourneyUnit } from '@/store/settings';

const DAY_MS = 24 * 60 * 60 * 1000;
const FORECAST_DAYS = 14;
const PAGE_COUNT = 604;

const UNITS: { id: JourneyUnit; labelKey: string; testIDPrefix: string }[] = [
  { id: 'juz', labelKey: 'path.unitJuz', testIDPrefix: 'path-juz' },
  { id: 'surah', labelKey: 'path.unitSurahs', testIDPrefix: 'path-surah-level' },
  { id: 'page', labelKey: 'path.unitPages', testIDPrefix: 'path-page' },
];

/** Global-ayah range [start, end] of one journey level. */
function unitRange(unit: JourneyUnit, id: number): [number, number] {
  return unit === 'juz' ? juzRange(id) : unit === 'surah' ? surahRange(id) : pageRange(id);
}

interface StartedSurah {
  surah: number;
  ayahCount: number;
  masteredAyahs: number;
  /** ayahs practised but not yet mastered */
  learningAyahs: number;
  percent: number;
  learningPercent: number;
}

/** Prefix sums over a 1-based per-ayah 0/1 array for O(1) range counts. */
function prefix(marks: Uint8Array): Int32Array {
  const out = new Int32Array(marks.length);
  for (let i = 1; i < marks.length; i += 1) out[i] = out[i - 1] + marks[i];
  return out;
}

function countRange(pre: Int32Array, from: number, to: number): number {
  if (to < from) return 0;
  return pre[to] - pre[from - 1];
}

function pct(part: number, whole: number): number {
  if (whole <= 0 || part <= 0) return 0;
  return Math.min(100, Math.max(1, Math.round((part / whole) * 100)));
}

export default function PathScreen() {
  const theme = useTheme();
  const router = useRouter();
  const t = useT();
  const index = getIndex();

  const [plan, setPlan] = useState<PlanRow | null>(null);
  const [cards, setCards] = useState<CardRow[]>([]);
  const [logs, setLogs] = useState<ReviewLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isArabic = useSettings((state) => state.language) === 'ar';
  const unit = useSettings((state) => state.journeyUnit);
  const setJourneyUnit = useSettings((state) => state.setJourneyUnit);
  // The selection belongs to the unit it was made in, so switching unit clears it.
  const [selection, setSelection] = useState<{ unit: JourneyUnit; id: number } | null>(null);
  const selectedId = selection?.unit === unit ? selection.id : null;
  const onSelectLevel = useCallback(
    (id: number) =>
      setSelection((prev) => (prev?.unit === unit && prev.id === id ? null : { unit, id })),
    [unit]
  );

  const refresh = useCallback(async () => {
    try {
      await ensureDb();
      const active = await getActivePlan();
      const [allCards, recentLogs] = await Promise.all([
        getAllCards(),
        active ? getReviewLogsSince(Date.now() - FORECAST_DAYS * DAY_MS) : Promise.resolve([]),
      ]);
      setPlan(active);
      setCards(allCards);
      setLogs(recentLogs);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your progress.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {};
    }, [refresh])
  );

  // Per-ayah coverage: mastered, and "touched" (practised at least once).
  const coverage = useMemo(() => {
    const mastered = new Uint8Array(index.ayahCount + 1);
    const touched = new Uint8Array(index.ayahCount + 1);
    for (const card of cards) {
      const isMastered = card.status === 'mastered';
      const isTouched = isMastered || card.status !== 'new' || card.reps > 0;
      if (!isTouched) continue;
      const from = Math.max(1, globalAyahNumber({ surah: card.surah, ayah: card.startAyah }));
      const to = Math.min(index.ayahCount, globalAyahNumber({ surah: card.surah, ayah: card.endAyah }));
      for (let g = from; g <= to; g += 1) {
        touched[g] = 1;
        if (isMastered) mastered[g] = 1;
      }
    }
    return { mastered: prefix(mastered), touched: prefix(touched) };
  }, [cards, index.ayahCount]);

  /** Plan surahs clipped to the goal range, as global ayah ranges. */
  const goalRanges = useMemo<[number, number][]>(() => {
    if (!plan) return [];
    return getPlanSurahs(plan)
      .map((surah) => {
        const [s, e] = surahRange(surah);
        return [Math.max(s, plan.goalStart), Math.min(e, plan.goalEnd)] as [number, number];
      })
      .filter(([s, e]) => e >= s);
  }, [plan]);

  const planJuz = useMemo(() => {
    const set = new Set<number>();
    for (const [s, e] of goalRanges) {
      for (let juz = juzOfGlobal(s); juz <= juzOfGlobal(e); juz += 1) set.add(juz);
    }
    return set;
  }, [goalRanges]);

  /** Ayahs of [s, e] that are inside the plan goal (all of them without a plan). */
  const measure = useCallback(
    (s: number, e: number) => {
      const parts: [number, number][] = plan
        ? goalRanges
            .map(([gs, ge]) => [Math.max(s, gs), Math.min(e, ge)] as [number, number])
            .filter(([a, b]) => b >= a)
        : [[s, e]];
      let size = 0;
      let done = 0;
      let touched = 0;
      for (const [a, b] of parts) {
        size += b - a + 1;
        done += countRange(coverage.mastered, a, b);
        touched += countRange(coverage.touched, a, b);
      }
      // First ayah of the range that is in the goal (names the level's surah).
      const first = parts[0]?.[0] ?? s;
      return { size, done, touched, first };
    },
    [plan, goalRanges, coverage]
  );

  // Journey levels for the chosen unit. Juz shows all 30 with the ones outside
  // the plan dimmed; surahs and pages show only what the plan covers.
  const levels = useMemo<JourneyLevel[]>(() => {
    if (unit === 'juz') {
      return Array.from({ length: 30 }, (_, i) => {
        const juz = i + 1;
        const [s, e] = juzRange(juz);
        const size = e - s + 1;
        const done = countRange(coverage.mastered, s, e);
        const touched = countRange(coverage.touched, s, e);
        const inPlan = plan ? planJuz.has(juz) : true;
        const state: JourneyLevel['state'] =
          size > 0 && done >= size ? 'complete' : touched > 0 ? 'active' : inPlan ? 'idle' : 'outside';
        return { id: juz, label: t('path.juz', { n: juz }), sub: JUZ_NAMES_AR[juz - 1], percent: pct(done, size), state };
      });
    }

    let ids: number[];
    if (unit === 'surah') {
      ids = plan ? getPlanSurahs(plan) : Array.from({ length: 114 }, (_, i) => i + 1);
    } else if (plan) {
      const pages = new Set<number>();
      for (const [s, e] of goalRanges) {
        for (let page = pageOfGlobal(s); page <= pageOfGlobal(e); page += 1) pages.add(page);
      }
      ids = [...pages].sort((a, b) => a - b);
    } else {
      ids = Array.from({ length: PAGE_COUNT }, (_, i) => i + 1);
    }

    return ids.map((id) => {
      const [s, e] = unitRange(unit, id);
      const { size, done, touched, first } = measure(s, e);
      const state: JourneyLevel['state'] =
        size > 0 && done >= size ? 'complete' : touched > 0 ? 'active' : 'idle';
      if (unit === 'surah') {
        const english = index.surahs[id - 1]?.englishName ?? '';
        const arabic = surahShortNameAr(id);
        return {
          id,
          label: isArabic ? arabic : english,
          labelArabic: isArabic,
          sub: isArabic ? english : arabic,
          percent: pct(done, size),
          state,
        };
      }
      return {
        id,
        label: t('path.page', { n: id }),
        sub: surahShortNameAr(surahOfGlobal(first)),
        percent: pct(done, size),
        state,
      };
    });
  }, [unit, plan, planJuz, goalRanges, coverage, measure, index.surahs, isArabic, t]);

  const cursor = plan ? Math.min(plan.cursorGlobal, plan.goalEnd) : null;
  const currentId =
    cursor === null
      ? null
      : unit === 'juz'
        ? juzOfGlobal(cursor)
        : unit === 'surah'
          ? surahOfGlobal(cursor)
          : pageOfGlobal(cursor);
  const unitInfo = UNITS.find((u) => u.id === unit) ?? UNITS[0];
  const selectedLevel = selectedId === null ? null : levels.find((l) => l.id === selectedId) ?? null;

  const goalAyahs = useMemo(() => (plan ? getGoalAyahCount(plan) : 0), [plan]);
  const masteredInGoal = useMemo(
    () => goalRanges.reduce((sum, [s, e]) => sum + countRange(coverage.mastered, s, e), 0),
    [goalRanges, coverage]
  );
  const overallPercent = goalAyahs > 0 ? Math.min(100, Math.round((masteredInGoal / goalAyahs) * 100)) : 0;
  const remainingAyahs = Math.max(0, goalAyahs - masteredInGoal);

  const forecastDays = useMemo(() => {
    if (remainingAyahs <= 0) return 0;
    if (logs.length === 0) return null;
    const cardByKey = new Map(cards.map((c) => [c.unitKey, c]));
    let reviewedAyahs = 0;
    for (const key of new Set(logs.map((log) => log.cardKey))) {
      const card = cardByKey.get(key);
      reviewedAyahs += card ? Math.max(1, card.endAyah - card.startAyah + 1) : 6;
    }
    const perDay = reviewedAyahs / FORECAST_DAYS;
    return perDay > 0 ? Math.ceil(remainingAyahs / perDay) : null;
  }, [cards, logs, remainingAyahs]);

  const started = useMemo<StartedSurah[]>(() => {
    const out: StartedSurah[] = [];
    for (const meta of index.surahs) {
      const [s, e] = surahRange(meta.number);
      const touched = countRange(coverage.touched, s, e);
      if (touched === 0) continue;
      const done = countRange(coverage.mastered, s, e);
      out.push({
        surah: meta.number,
        ayahCount: meta.ayahCount,
        masteredAyahs: done,
        learningAyahs: touched - done,
        percent: done >= meta.ayahCount ? 100 : Math.min(99, pct(done, meta.ayahCount)),
        learningPercent: pct(touched - done, meta.ayahCount),
      });
    }
    return out;
  }, [coverage, index.surahs]);

  const visible = useMemo(() => {
    if (selectedId === null) return started;
    const [js, je] = unitRange(unit, selectedId);
    return started.filter((row) => {
      const [s, e] = surahRange(row.surah);
      return s <= je && e >= js;
    });
  }, [started, selectedId, unit]);

  const sectionTitle =
    selectedId === null
      ? t('path.startedSurahs')
      : unit === 'juz'
        ? t('path.startedInJuz', { juz: selectedId })
        : t('path.startedIn', { label: (selectedLevel?.label ?? String(selectedId)).toUpperCase() });

  const goalLabel = !plan
    ? undefined
    : plan.kind === 'quran'
      ? t('path.goalQuran')
      : plan.kind === 'juz'
        ? plan.juzFrom === plan.juzTo
          ? t('path.juz', { n: plan.juzFrom })
          : t('path.goalJuzRange', { from: plan.juzFrom, to: plan.juzTo })
        : t('path.goalSurahs', { count: plan.surahs.length });

  return (
    <IslamicScreen>
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        <ScreenHeader title={t('path.title')} subtitle={goalLabel} />

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={theme.accent} />
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {error ? (
              <Text style={[styles.errorText, { color: theme.textSecondary }]}>{error}</Text>
            ) : null}

            {plan ? (
              <View style={[styles.summary, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
                <Medallion size={78} fill={Jewel.emerald} stroke={theme.gold} ring="#FFFFFF" strokeWidth={2}>
                  <Text style={styles.summaryPercent} accessibilityLabel={`${overallPercent} percent of your goal mastered`}>
                    {overallPercent}%
                  </Text>
                </Medallion>
                <View style={styles.summaryText}>
                  <Text style={[styles.eyebrow, { color: theme.goldText }]}>{t('path.overall').toUpperCase()}</Text>
                  <Text style={[styles.summaryTitle, { color: theme.text }]}>
                    {t('path.ayahsOf', {
                      done: masteredInGoal.toLocaleString(),
                      total: goalAyahs.toLocaleString(),
                    })}
                  </Text>
                  <View style={[styles.pill, { backgroundColor: theme.backgroundSelected }]}>
                    <Ionicons name="calendar-outline" size={13} color={theme.text} />
                    <Text style={[styles.pillText, { color: theme.text }]} numberOfLines={1}>
                      {remainingAyahs <= 0
                        ? t('path.goalComplete')
                        : forecastDays === null
                          ? t('path.forecastStart')
                          : t('path.forecastDays', { days: forecastDays.toLocaleString() })}
                    </Text>
                  </View>
                </View>
              </View>
            ) : (
              <View style={[styles.summary, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
                <Medallion size={64} fill={Jewel.lapis} stroke={theme.gold} ring="#FFFFFF">
                  <Ionicons name="map" size={24} color="#FFFFFF" />
                </Medallion>
                <View style={styles.summaryText}>
                  <Text style={[styles.summaryTitle, { color: theme.text }]}>{t('path.noPlanTitle')}</Text>
                  <Text style={[styles.summaryBody, { color: theme.textSecondary }]}>{t('path.noPlan')}</Text>
                  <Pressable
                    onPress={() => router.push('/onboarding')}
                    accessibilityRole="button"
                    testID="path-create-plan"
                    style={({ pressed }) => [styles.primaryBtn, { backgroundColor: Jewel.emerald }, pressed && styles.pressed]}>
                    <Text style={styles.primaryBtnText}>{t('path.createPlan')}</Text>
                    <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
                  </Pressable>
                </View>
              </View>
            )}

            <View
              style={[styles.segmented, { backgroundColor: theme.backgroundSelected }]}
              accessibilityRole="tablist"
              accessibilityLabel={t('path.journeyBy')}>
              {UNITS.map((option) => {
                const selected = option.id === unit;
                return (
                  <Pressable
                    key={option.id}
                    onPress={() => setJourneyUnit(option.id)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    testID={`path-unit-${option.id}`}
                    style={[
                      styles.segment,
                      selected && [styles.segmentSelected, { backgroundColor: theme.backgroundElement }],
                    ]}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.segmentText,
                        { color: selected ? theme.text : theme.textSecondary },
                        selected && styles.segmentTextSelected,
                      ]}>
                      {t(option.labelKey)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <JourneyMap
              key={unit}
              levels={levels}
              currentId={currentId}
              selectedId={selectedId}
              onSelect={onSelectLevel}
              youAreHere={t('path.youAreHere')}
              scrollLabels={{ previous: t('path.scrollBack'), next: t('path.scrollForward') }}
              testIDPrefix={unitInfo.testIDPrefix}
            />

            <View style={styles.legend}>
              <LegendDot color="#D2A93F" label={t('path.histogramLegendFilled')} />
              <LegendDot color={Jewel.emerald} label={t('path.histogramLegendPartial')} />
              <LegendDot color={theme.backgroundSelected} border={theme.gold} label={t('path.histogramLegendEmpty')} />
            </View>

            <View style={styles.sectionRow}>
              <Text style={[styles.sectionTitle, { color: theme.goldText }]}>{sectionTitle}</Text>
              {selectedId !== null ? (
                <Pressable
                  onPress={() => setSelection(null)}
                  accessibilityRole="button"
                  testID="path-show-all"
                  style={({ pressed }) => [styles.chip, { borderColor: theme.gold }, pressed && styles.pressed]}>
                  <Text style={[styles.chipText, { color: theme.text }]}>{t('path.showAll')}</Text>
                  <Ionicons name="close" size={13} color={theme.text} />
                </Pressable>
              ) : null}
            </View>

            {visible.length === 0 ? (
              <View style={[styles.empty, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
                <Ionicons name="leaf-outline" size={26} color={theme.gold} />
                <Text style={[styles.emptyTitle, { color: theme.text }]}>
                  {selectedId === null
                    ? t('path.noStartedTitle')
                    : unit === 'juz'
                      ? t('path.noStartedInJuz')
                      : t('path.noStartedHere')}
                </Text>
                {selectedId === null ? (
                  <>
                    <Text style={[styles.emptyBody, { color: theme.textSecondary }]}>{t('path.noStartedBody')}</Text>
                    {plan ? (
                      <Pressable
                        onPress={() => router.push('/practice')}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.primaryBtn, { backgroundColor: Jewel.emerald }, pressed && styles.pressed]}>
                        <Ionicons name="play" size={15} color="#FFFFFF" />
                        <Text style={styles.primaryBtnText}>{t('path.startPractice')}</Text>
                      </Pressable>
                    ) : null}
                  </>
                ) : null}
              </View>
            ) : (
              visible.map((row) => (
                <SurahProgressRow
                  key={row.surah}
                  row={row}
                  onPress={() => router.push({ pathname: '/surah/[id]', params: { id: String(row.surah) } })}
                />
              ))
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </IslamicScreen>
  );
}

function LegendDot({ color, border, label }: { color: string; border?: string; label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color, borderColor: border ?? color }]} />
      <Text style={[styles.legendText, { color: theme.textSecondary }]}>{label}</Text>
    </View>
  );
}

function SurahProgressRow({ row, onPress }: { row: StartedSurah; onPress: () => void }) {
  const theme = useTheme();
  const t = useT();
  const meta = getIndex().surahs[row.surah - 1];
  const complete = row.percent >= 100;
  return (
    <Pressable
      testID={`path-surah-${row.surah}`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${meta.englishName}, ${row.percent} percent mastered`}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: theme.backgroundElement, borderColor: complete ? theme.gold : theme.border },
        pressed && { backgroundColor: theme.backgroundSelected },
      ]}>
      <Medallion
        size={46}
        fill={complete ? '#D2A93F' : Jewel.lapis}
        stroke={complete ? '#FFF3C4' : theme.gold}
        ring={complete ? '#FFF3C4' : '#FFFFFF'}>
        <Text style={[styles.rowNumber, { color: complete ? '#3A2A05' : '#FFFFFF' }]}>{row.surah}</Text>
      </Medallion>

      <View style={styles.rowMain}>
        <View style={styles.rowTitleLine}>
          <Text style={[styles.rowEnglish, { color: theme.text }]} numberOfLines={1}>
            {meta.englishName}
          </Text>
          <Text style={[styles.rowArabic, { color: theme.goldText }]} numberOfLines={1}>
            {meta.name}
          </Text>
        </View>

        <View
          style={[styles.track, { backgroundColor: theme.backgroundSelected, borderColor: theme.border }]}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: row.percent }}>
          <View style={[styles.fill, { width: `${row.percent}%`, backgroundColor: complete ? '#D2A93F' : theme.accent }]} />
          {row.learningPercent > 0 && !complete ? (
            <View
              style={[
                styles.fill,
                styles.fillLearning,
                { width: `${Math.min(100 - row.percent, row.learningPercent)}%`, backgroundColor: theme.gold },
              ]}
            />
          ) : null}
        </View>

        <Text style={[styles.rowMeta, { color: theme.textSecondary }]} numberOfLines={1}>
          {row.masteredAyahs}/{row.ayahCount} {t('path.mastered')}
          {row.learningAyahs > 0 ? ` · ${row.learningAyahs} ${t('path.learning')}` : ''}
        </Text>
      </View>

      <Text style={[styles.rowPercent, { color: complete ? theme.goldText : theme.text }]}>{row.percent}%</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.three },
  body: {
    padding: Spacing.three,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
    maxWidth: 800,
    width: '100%',
    alignSelf: 'center',
  },
  errorText: { fontSize: 12 },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.three,
  },
  summaryPercent: { color: '#FFFFFF', fontSize: 18, fontWeight: 800 },
  summaryText: { flex: 1, gap: 4, alignItems: 'flex-start' },
  eyebrow: { fontSize: 10, fontWeight: 800, letterSpacing: 1.2 },
  summaryTitle: { fontFamily: IslamicFonts.display, fontSize: 19, lineHeight: 26 },
  summaryBody: { fontSize: 13, lineHeight: 18 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  pillText: { fontSize: 12, fontWeight: 700, flexShrink: 1 },
  segmented: { flexDirection: 'row', borderRadius: 999, padding: 3, marginBottom: -Spacing.one },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    paddingVertical: 7,
    paddingHorizontal: 4,
  },
  segmentSelected: {
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: { fontSize: 13, fontWeight: 500 },
  segmentTextSelected: { fontWeight: 700 },
  legend: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.three, marginTop: -Spacing.one },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1 },
  legendText: { fontSize: 11, fontWeight: 600 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Spacing.one },
  sectionTitle: { fontSize: 11, fontWeight: 800, letterSpacing: 1.2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  chipText: { fontSize: 12, fontWeight: 700 },
  empty: {
    borderRadius: 18,
    borderWidth: 1,
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyTitle: { fontFamily: IslamicFonts.display, fontSize: 18, lineHeight: 26, textAlign: 'center' },
  emptyBody: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: Spacing.three,
    marginTop: Spacing.one,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: 700 },
  pressed: { opacity: 0.8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
  },
  rowNumber: { fontSize: 13, fontWeight: 800 },
  rowMain: { flex: 1, gap: 5 },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  rowEnglish: { fontSize: 15, fontWeight: 700, flexShrink: 1 },
  rowArabic: { fontFamily: IslamicFonts.arabic, fontSize: 16, lineHeight: 24 },
  track: { height: 9, borderRadius: 5, borderWidth: 1, overflow: 'hidden', flexDirection: 'row' },
  fill: { height: '100%' },
  fillLearning: { opacity: 0.55 },
  rowMeta: { fontSize: 11 },
  rowPercent: { fontSize: 16, fontWeight: 800, minWidth: 44, textAlign: 'right' },
});
