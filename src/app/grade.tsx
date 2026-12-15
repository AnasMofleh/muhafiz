import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IslamicScreen, ScreenHeader } from '@/components/islamic/screen';
import { MushafText } from '@/components/mushaf-text';
import { RATING_KEYS } from '@/components/recite/teacher-card';
import { ThemedText } from '@/components/themed-text';
import { Brand, Spacing } from '@/constants/theme';
import { getSurah } from '@/data/quran';
import type { SurahData } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/lib/i18n';
import {
  gradingResultLink,
  parseGradingRequest,
  type GradingRequest,
} from '@/lib/grading-links';
import { APP_URL, shareText, waLink } from '@/lib/share';
import { useSettings } from '@/store/settings';
import type { Rating } from '@/lib/scheduler';

const RATINGS: Rating[] = [1, 2, 3, 4];

export default function GradeScreen() {
  const theme = useTheme();
  const t = useT();
  const { p } = useLocalSearchParams<{ p?: string }>();
  const { fontScale, mushafTextColor, mushafParchment } = useSettings();

  const [paste, setPaste] = useState('');
  const [pasted, setPasted] = useState<GradingRequest | null>(null);
  const [loaded, setLoaded] = useState<SurahData | null>(null);
  const [ratings, setRatings] = useState<Record<number, Rating>>({});
  const [invalid, setInvalid] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const linked = useMemo(() => (p ? parseGradingRequest(p) : null), [p]);
  const request = pasted ?? linked;
  const showInvalid = invalid || (!!p && !linked);
  const surah = request && loaded?.number === request.surah ? loaded : null;

  const loadPasted = () => {
    const parsed = parseGradingRequest(paste);
    setInvalid(!parsed);
    if (!parsed) return;
    setPasted(parsed);
    setRatings({});
  };

  const surahNumber = request?.surah;
  useEffect(() => {
    if (surahNumber === undefined) return;
    let active = true;
    void getSurah(surahNumber).then((data) => {
      if (active) setLoaded(data ?? null);
    });
    return () => {
      active = false;
    };
  }, [surahNumber]);

  const ayahs = useMemo(() => {
    if (!surah || !request) return [];
    return surah.ayahs.filter(
      (a) => a.number >= request.fromAyah && a.number <= request.toAyah
    );
  }, [surah, request]);

  const resultText = request
    ? `${t('grade.resultMessage')}\n${gradingResultLink(request, ratings, APP_URL)}`
    : '';

  const handleShare = async () => {
    const result = await shareText(resultText);
    if (result.message) setFeedback(result.message);
  };

  const handleWhatsApp = async () => {
    try {
      await Linking.openURL(waLink(resultText));
    } catch {
      await handleShare();
    }
  };

  return (
    <IslamicScreen>
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        <ScreenHeader title={t('grade.title')} />

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {!request ? (
            <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
              <ThemedText style={styles.pasteLabel} themeColor="textSecondary">
                {t('grade.pasteRequest')}
              </ThemedText>
              <TextInput
                value={paste}
                onChangeText={setPaste}
                autoCapitalize="none"
                autoCorrect={false}
                multiline
                placeholder="GR:…"
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.pasteInput,
                  {
                    backgroundColor: theme.background,
                    color: theme.text,
                    borderColor: theme.backgroundSelected,
                  },
                ]}
                testID="grade-paste-input"
              />
              <Pressable
                onPress={loadPasted}
                style={[styles.primaryBtn, { backgroundColor: Brand.emerald }]}
                accessibilityRole="button"
                accessibilityLabel={t('grade.applyBtn')}
                testID="grade-load">
                <ThemedText style={styles.primaryBtnText}>{t('grade.applyBtn')}</ThemedText>
              </Pressable>
              {showInvalid ? (
                <ThemedText type="small" style={styles.errorText}>
                  {t('grade.invalid')}
                </ThemedText>
              ) : null}
            </View>
          ) : (
            <>
              <ThemedText style={styles.hint} themeColor="textSecondary">
                {t('grade.hint')}
              </ThemedText>
              {surah ? (
                <MushafText
                  surah={surah}
                  fromAyah={request.fromAyah}
                  toAyah={request.toAyah}
                  layout="flow"
                  textColor={mushafTextColor}
                  parchment={mushafParchment}
                  fontScale={fontScale}
                />
              ) : (
                <ThemedText themeColor="textSecondary">{t('common.loading')}</ThemedText>
              )}

              {ayahs.map((ayah) => (
                <View
                  key={ayah.number}
                  style={[styles.ayahGradeRow, { backgroundColor: theme.backgroundElement }]}>
                  <ThemedText style={styles.ayahGradeLabel} type="smallBold">
                    {t('grade.ayahLabel', { n: ayah.number })}
                  </ThemedText>
                  <View style={styles.ratingRow}>
                    {RATINGS.map((rating) => {
                      const label = t(RATING_KEYS[rating]);
                      const selected = ratings[ayah.number] === rating;
                      return (
                        <Pressable
                          key={rating}
                          onPress={() =>
                            setRatings((previous) => ({ ...previous, [ayah.number]: rating }))
                          }
                          style={[
                            styles.ratingBtn,
                            {
                              borderColor: selected ? Brand.emerald : theme.backgroundSelected,
                              backgroundColor: selected ? Brand.emerald : 'transparent',
                            },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`${t('grade.ayahLabel', { n: ayah.number })}: ${label}`}
                          accessibilityState={{ selected }}
                          testID={`grade-ayah-${ayah.number}-${rating}`}>
                          <ThemedText
                            type="smallBold"
                            style={{ color: selected ? '#fff' : theme.text }}>
                            {label}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}

              <View style={styles.resultActions}>
                <Pressable
                  onPress={() => void handleWhatsApp()}
                  style={[styles.primaryBtn, styles.grow, { backgroundColor: Brand.emerald }]}
                  accessibilityRole="button"
                  testID="grade-share-wa">
                  <Ionicons name="logo-whatsapp" size={18} color="#fff" />
                  <ThemedText style={styles.primaryBtnText}>{t('grade.shareResult')}</ThemedText>
                </Pressable>
                <Pressable
                  onPress={() => void handleShare()}
                  style={[styles.secondaryBtn, { borderColor: theme.backgroundSelected }]}
                  accessibilityRole="button"
                  testID="grade-copy-result">
                  <Ionicons name="copy-outline" size={16} color={theme.text} />
                  <ThemedText type="smallBold">{t('grade.copyResult')}</ThemedText>
                </Pressable>
              </View>

              {feedback ? (
                <ThemedText type="small" style={{ color: Brand.emerald }}>
                  {feedback}
                </ThemedText>
              ) : null}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </IslamicScreen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1 },
  body: { padding: Spacing.three, paddingBottom: Spacing.six, gap: Spacing.three },
  hint: { fontSize: 13, textAlign: 'center' },
  card: { borderRadius: 14, padding: Spacing.three, gap: Spacing.two },
  pasteLabel: { fontSize: 11, fontWeight: 700, letterSpacing: 1 },
  pasteInput: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    fontSize: 14,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: 12,
    paddingVertical: Spacing.three,
  },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: 700 },
  errorText: { color: '#B3261E' },
  ayahGradeRow: {
    borderRadius: 12,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  ayahGradeLabel: { fontSize: 13 },
  ratingRow: { flexDirection: 'row', gap: Spacing.two },
  ratingBtn: {
    flex: 1,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: Spacing.two,
  },
  grow: { flexGrow: 1 },
  resultActions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: Spacing.two,
  },
});
