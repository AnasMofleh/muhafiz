import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MushafText } from '@/components/mushaf-text';
import { IslamicScreen, ScreenHeader } from '@/components/islamic/screen';
import { ThemedText } from '@/components/themed-text';
import { Brand, Spacing } from '@/constants/theme';
import { getSurah } from '@/data/quran';
import type { SurahData } from '@/data/types';
import { ensureDb, localDateKey, recordActivity } from '@/lib/db';
import { useT } from '@/lib/i18n';
import { markCardPracticed } from '@/lib/modes';
import {
  loadReciteSession,
  spanLabel,
  useSessionRange,
  type ReciteSession,
} from '@/lib/practice-session';
import { useSettings } from '@/store/settings';

/** The passage on screen. */
interface Passage {
  session: ReciteSession;
  index: number;
  surah: SurahData;
  /** Last revealed ayah. */
  current: number;
}

async function openPassage(session: ReciteSession, index: number): Promise<Passage | null> {
  const span = session.spans[index];
  const surah = span ? await getSurah(span.surah) : undefined;
  return span && surah ? { session, index, surah, current: span.startAyah } : null;
}

/**
 * Hide & Recite — read the session's passages as they appear in the mushaf
 * (continuous flow) with EVERYTHING after the current ayah fully hidden. Each
 * tap reveals only the next ayah. No grading; it keeps the daily streak alive
 * and moves the plan past every unit recited to its end.
 */
export default function HideAyahScreen() {
  const router = useRouter();
  const t = useT();
  const range = useSessionRange();
  const { mushafTextColor, mushafParchment, fontScale, language } = useSettings();

  const [passage, setPassage] = useState<Passage | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const recorded = useRef(new Set<string>());

  const show = useCallback((next: Passage | null, emptyKey: string) => {
    setPassage(next);
    setMessage(next ? null : emptyKey);
  }, []);

  useEffect(() => {
    let active = true;
    loadReciteSession(range)
      .then((session) => openPassage(session, 0))
      .then((first) => {
        if (active) show(first, 'practice.planEmpty');
      })
      .catch(() => {
        if (active) show(null, 'practice.loadFailed');
      });
    return () => {
      active = false;
    };
  }, [range, show]);

  const span = passage ? passage.session.spans[passage.index] : null;
  const isLastPassage = passage ? passage.index + 1 >= passage.session.spans.length : true;

  /** Reciting counts as activity, and completes the plan units it covers. */
  const record = async (ayah: number) => {
    if (!passage || !span) return;
    const recited = passage.session.units.filter(
      (unit) =>
        unit.surah === span.surah &&
        unit.startAyah >= span.startAyah &&
        unit.endAyah <= ayah &&
        !recorded.current.has(unit.unitKey)
    );
    recited.forEach((unit) => recorded.current.add(unit.unitKey));
    try {
      await ensureDb();
      await recordActivity(localDateKey());
      for (const unit of recited) await markCardPracticed(unit);
    } catch {
      // Reciting must go on even when progress cannot be saved.
    }
  };

  const reveal = () => {
    if (!passage || !span || passage.current >= span.endAyah) return;
    const next = passage.current + 1;
    setPassage({ ...passage, current: next });
    void record(next);
  };

  const advance = async () => {
    if (!passage || !span) return;
    await record(span.endAyah);
    if (isLastPassage) {
      if (router.canGoBack()) router.back();
      else router.replace('/practice');
      return;
    }
    show(
      await openPassage(passage.session, passage.index + 1).catch(() => null),
      'mushaf.surahNotFound'
    );
  };

  // Everything AFTER the current ayah is fully hidden; a tap reveals only
  // the next one.
  const hidden = new Set<number>();
  if (passage && span) {
    for (let ayah = passage.current + 1; ayah <= span.endAyah; ayah += 1) hidden.add(ayah);
  }

  const position =
    passage && passage.session.spans.length > 1
      ? ` · ${passage.index + 1}/${passage.session.spans.length}`
      : '';

  return (
    <IslamicScreen>
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        <ScreenHeader
          title={t('hideAyah.title')}
          subtitle={span ? `${spanLabel(span, language)}${position}` : undefined}
          backTestID="hide-back"
        />

        <ThemedText style={styles.hint} themeColor="textSecondary">
          {t('hideAyah.hint')}
        </ThemedText>

        {passage && span ? (
          <>
            <ScrollView key={passage.index} contentContainerStyle={styles.body}>
              <MushafText
                surah={passage.surah}
                fromAyah={span.startAyah}
                toAyah={span.endAyah}
                layout="flow"
                textColor={mushafTextColor}
                parchment={mushafParchment}
                fontScale={fontScale}
                currentAyah={passage.current}
                hiddenAyahs={hidden}
                // Tapping the hidden area reveals only the next ayah.
                onAyahTap={reveal}
                testIDPrefix="hide-ayah"
              />

              <ThemedText style={styles.progress} themeColor="textSecondary">
                {t('hideAyah.progress', { current: passage.current, total: span.endAyah })}
              </ThemedText>
            </ScrollView>

            <View style={styles.actions}>
              {passage.current < span.endAyah ? (
                <Pressable
                  onPress={reveal}
                  style={[styles.primaryBtn, { backgroundColor: Brand.emerald }]}
                  accessibilityRole="button"
                  accessibilityLabel={t('hideAyah.tapToReveal')}
                  testID="hide-reveal">
                  <Ionicons name="eye-outline" size={20} color="#fff" />
                  <ThemedText style={styles.primaryBtnText}>{t('hideAyah.tapToReveal')}</ThemedText>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => void advance()}
                  style={[styles.primaryBtn, { backgroundColor: Brand.teal }]}
                  accessibilityRole="button"
                  testID={isLastPassage ? 'hide-finish' : 'hide-next'}>
                  <ThemedText style={styles.primaryBtnText}>
                    {isLastPassage ? t('common.finish') : t('common.next')}
                  </ThemedText>
                  <Ionicons
                    name={
                      isLastPassage
                        ? 'checkmark'
                        : language === 'ar'
                          ? 'arrow-back'
                          : 'arrow-forward'
                    }
                    size={20}
                    color="#fff"
                  />
                </Pressable>
              )}
            </View>
          </>
        ) : (
          <View style={styles.center}>
            <ThemedText themeColor="textSecondary">{t(message ?? 'common.loading')}</ThemedText>
          </View>
        )}
      </SafeAreaView>
    </IslamicScreen>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  hint: { fontSize: 13, textAlign: 'center', paddingHorizontal: Spacing.four, marginBottom: Spacing.two },
  body: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.four },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  progress: { textAlign: 'center', marginTop: Spacing.two },
  actions: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: 14,
    paddingVertical: Spacing.three,
  },
  primaryBtnText: { color: '#fff', fontSize: 16, fontWeight: 700 },
});
