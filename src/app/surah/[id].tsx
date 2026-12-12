import { Ionicons } from '@expo/vector-icons';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import {
  AccessibilityInfo,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IslamicScreen, ScreenHeader } from '@/components/islamic/screen';
import { MushafText, resolveTextColor, toArabicIndic } from '@/components/mushaf-text';
import { ThemedText } from '@/components/themed-text';
import { SurahIntro, VerseCard } from '@/components/verse-by-verse';
import { Brand, Spacing } from '@/constants/theme';
import { getSurah } from '@/data/quran';
import { getTranslation, TRANSLATIONS } from '@/data/translations';
import type { Ayah, AyahRef, SurahData } from '@/data/types';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/lib/i18n';
import { ayahAudioUrl, getReciter, PLAYBACK_RATES, RECITERS, REPEAT_OPTIONS } from '@/lib/reciters';
import { shareText } from '@/lib/share';
import { useSettings, type MushafLayout, type MushafTextColor } from '@/store/settings';

type IconName = ComponentProps<typeof Ionicons>['name'];

const COLOR_OPTIONS: { id: MushafTextColor; icon: IconName }[] = [
  { id: 'classic', icon: 'text-outline' },
  { id: 'green', icon: 'leaf-outline' },
  { id: 'gold', icon: 'star-outline' },
  { id: 'teal', icon: 'water-outline' },
];

const LAYOUTS: { id: MushafLayout; labelKey: string }[] = [
  { id: 'lines', labelKey: 'mushaf.layoutLines' },
  { id: 'flow', labelKey: 'mushaf.layoutFlow' },
  { id: 'pages', labelKey: 'mushaf.layoutPages' },
];

const FONT_SCALES = [0.85, 1, 1.15, 1.3] as const;
const FONT_SCALE_LABELS = ['A−', 'A', 'A+', 'A++'];

/** Widest the reading column gets on tablets and desktop. */
const READER_MAX_WIDTH = 760;

export default function SurahScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const surahNumber = Number(id);
  const theme = useTheme();
  const isDark = useColorScheme() === 'dark';
  const router = useRouter();
  const t = useT();

  const {
    reciterId,
    autoAdvance,
    fontScale,
    language,
    mushafLayout,
    mushafTextColor,
    mushafParchment,
    showTranslation,
    setFontScale,
    setMushafLayout,
    setMushafTextColor,
    setMushafParchment,
    setShowTranslation,
  } = useSettings();
  const reciter = getReciter(reciterId);

  // Surah data loads on demand (per-surah code splitting). Results are tagged
  // with what they were loaded for, so a stale result never shows.
  const [loadedSurah, setLoadedSurah] = useState<{ number: number; data: SurahData | null } | null>(
    null
  );
  useEffect(() => {
    let cancelled = false;
    getSurah(surahNumber).then((data) => {
      if (!cancelled) setLoadedSurah({ number: surahNumber, data: data ?? null });
    });
    return () => {
      cancelled = true;
    };
  }, [surahNumber]);
  const surahLoaded = loadedSurah?.number === surahNumber;
  const surah = surahLoaded ? loadedSurah.data : null;
  const invalid = surahLoaded && !loadedSurah.data;

  // Translation in the app language, loaded per surah only while it is shown.
  const translationKey = `${language}-${surahNumber}`;
  const [loadedTranslation, setLoadedTranslation] = useState<{ key: string; texts: string[] } | null>(
    null
  );
  useEffect(() => {
    if (!showTranslation) return;
    let cancelled = false;
    getTranslation(language, surahNumber)
      .then((texts) => {
        if (!cancelled && texts) setLoadedTranslation({ key: `${language}-${surahNumber}`, texts });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [language, surahNumber, showTranslation]);
  const translation =
    showTranslation && loadedTranslation?.key === translationKey ? loadedTranslation.texts : null;
  const translationInfo = TRANSLATIONS[language];

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [reciterOpen, setReciterOpen] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Reading always starts at 1× speed and plays each ayah once. Changes made in
  // the player last for this visit only; the memorization settings stay as is.
  const [rate, setRate] = useState(1);
  const [repeat, setRepeat] = useState(1);
  // Continue to the next ayah when one finishes: the Auto-advance setting, or
  // always after "Listen" starts the whole surah.
  const [continuous, setContinuous] = useState(autoAdvance);

  // One stable player for the whole screen — never recreate it (useAudioPlayer
  // releases and rebuilds its player whenever the source changes, which would
  // orphan every play() call). Switch sources with player.replace() instead.
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);

  const [current, setCurrent] = useState<AyahRef | null>(null);
  const playsDoneRef = useRef(0); // plays of the current ayah so far (incl. the first)
  const currentRef = useRef<AyahRef | null>(null);
  const listRef = useRef<FlatList<Ayah>>(null);

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);

  // 'high' quality also enables pitch preservation on web.
  useEffect(() => {
    player.setPlaybackRate(rate, 'high');
  }, [rate, player]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(timer);
  }, [toast]);

  const hasEnded = () =>
    status.didJustFinish ||
    (status.duration > 0 && status.currentTime >= status.duration - 0.1);

  /** Plays an ayah from the start, or resumes it when it is paused midway. */
  const startAyah = (ref: AyahRef) => {
    const cur = currentRef.current;
    const same = cur !== null && cur.surah === ref.surah && cur.ayah === ref.ayah;
    if (!same) {
      player.replace(ayahAudioUrl(reciter, ref.surah, ref.ayah));
      player.setPlaybackRate(rate, 'high'); // replace resets the rate
      playsDoneRef.current = 1;
    } else if (hasEnded()) {
      player.seekTo(0);
      playsDoneRef.current = 1;
    }
    currentRef.current = ref;
    setCurrent(ref);
    player.play();
  };

  /** Keeps the playing ayah in view (verse-by-verse layout only). */
  const scrollToAyah = (ayah: number) => {
    if (mushafLayout !== 'lines') return;
    listRef.current?.scrollToIndex({ index: ayah - 1, animated: !reduceMotion, viewPosition: 0.1 });
  };

  const togglePlay = () => {
    const cur = currentRef.current;
    if (!cur) return;
    if (player.playing) player.pause();
    else startAyah(cur);
  };

  const step = (delta: 1 | -1) => {
    const cur = currentRef.current;
    if (!cur || !surah) return;
    const ayah = cur.ayah + delta;
    if (ayah < 1 || ayah > surah.ayahCount) return;
    startAyah({ surah: cur.surah, ayah });
    scrollToAyah(ayah);
  };

  const closePlayer = () => {
    player.pause();
    currentRef.current = null;
    setCurrent(null);
    setContinuous(autoAdvance);
  };

  const listen = () => {
    setContinuous(true);
    startAyah({ surah: surahNumber, ayah: 1 });
    scrollToAyah(1);
  };

  const playOrPauseAyah = (ayah: number) => {
    const cur = currentRef.current;
    if (cur?.surah === surahNumber && cur.ayah === ayah && player.playing) {
      player.pause();
      return;
    }
    startAyah({ surah: surahNumber, ayah });
  };

  const shareAyah = async (ayah: number) => {
    const data = surah?.ayahs[ayah - 1];
    if (!surah || !data) return;
    const meaning = translation?.[ayah - 1];
    const text = [
      `${data.text_uthmani} ﴿${toArabicIndic(ayah)}﴾`,
      meaning ? `\n${meaning}` : '',
      `\n— ${surah.englishName} (${surah.name}) ${surahNumber}:${ayah}`,
    ].join('\n');
    const result = await shareText(text);
    if (result.message) setToast(result.message);
  };

  // Switching reciter mid-play keeps the current ayah and playback intent.
  useEffect(() => {
    const cur = currentRef.current;
    if (!cur) return;
    const wasPlaying = player.playing;
    player.replace(ayahAudioUrl(getReciter(reciterId), cur.surah, cur.ayah));
    player.setPlaybackRate(rate, 'high');
    if (wasPlaying) player.play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reciterId]);

  // Ayah finished: repeat it, or continue to the next one.
  useEffect(() => {
    if (!status.didJustFinish) return;
    if (playsDoneRef.current < repeat) {
      playsDoneRef.current += 1;
      player.seekTo(0);
      player.play();
      return;
    }
    const cur = currentRef.current;
    if (continuous && cur && surah && cur.ayah < surah.ayahCount) {
      startAyah({ surah: cur.surah, ayah: cur.ayah + 1 });
      scrollToAyah(cur.ayah + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.didJustFinish, repeat, continuous, surah]);

  // Verse cards are memoized, so they get stable callbacks that always call
  // the latest handlers. The once-registered keyboard listener uses the same ref.
  const handlersRef = useRef({ playOrPauseAyah, shareAyah, togglePlay });
  useEffect(() => {
    handlersRef.current = { playOrPauseAyah, shareAyah, togglePlay };
  });
  const onVersePlay = useCallback((ayah: number) => handlersRef.current.playOrPauseAyah(ayah), []);
  const onVerseShare = useCallback((ayah: number) => {
    void handlersRef.current.shareAyah(ayah);
  }, []);

  // Web keyboard shortcut: space toggles playback.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        handlersRef.current.togglePlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (invalid) {
    return (
      <IslamicScreen pattern={false}>
        <SafeAreaView edges={['top', 'bottom']} style={styles.centerWrap}>
          <ThemedText style={styles.notFoundTitle}>{t('mushaf.surahNotFound')}</ThemedText>
          <ThemedText style={styles.notFoundSub} themeColor="textSecondary">
            {t('mushaf.surahNotFoundBody')}
          </ThemedText>
          <Pressable
            onPress={() => router.replace('/')}
            style={[styles.backHomeBtn, { backgroundColor: Brand.emerald }]}
            accessibilityRole="button"
            accessibilityLabel={t('mushaf.backToList')}>
            <ThemedText style={styles.backHomeText}>{t('mushaf.backToList')}</ThemedText>
          </Pressable>
        </SafeAreaView>
      </IslamicScreen>
    );
  }

  if (!surah) {
    return (
      <IslamicScreen pattern={false}>
        <SafeAreaView edges={['top', 'bottom']} style={styles.centerWrap}>
          <ThemedText themeColor="textSecondary">{t('common.loading')}</ThemedText>
        </SafeAreaView>
      </IslamicScreen>
    );
  }

  const parchmentBg = isDark ? '#26221A' : '#FBF3DD';
  const readerBg = mushafParchment ? parchmentBg : theme.backgroundElement;
  const quranColor = resolveTextColor(mushafTextColor, isDark, theme.text);
  const highlight = isDark ? '#1E3B33' : '#F3E7C4';
  const currentAyah = current?.surah === surahNumber ? current.ayah : undefined;
  const isPlaying = status.playing;
  // The player row mirrors in Arabic, so its skip arrows mirror too (like the back arrow).
  const isRtl = language === 'ar';
  const credit = showTranslation
    ? t('mushaf.translationCredit', { name: translationInfo.name })
    : undefined;

  const chipStyle = (selected: boolean) => [
    styles.option,
    {
      borderColor: selected ? Brand.emerald : theme.backgroundSelected,
      backgroundColor: selected ? Brand.emeraldSoft : 'transparent',
    },
  ];
  const chipTextStyle = (selected: boolean) => [
    styles.optionText,
    { color: selected ? Brand.emeraldDark : theme.text },
  ];

  return (
    <IslamicScreen pattern={false}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        <ScreenHeader
          title={surah.name}
          subtitle={`${surahNumber}. ${surah.englishName}`}
          plain
        />

        {/* Reading mode + reading options */}
        <View style={styles.toolbar}>
          <View
            style={[styles.segmented, { backgroundColor: theme.backgroundSelected }]}
            accessibilityRole="tablist">
            {LAYOUTS.map(({ id: layoutId, labelKey }) => {
              const selected = mushafLayout === layoutId;
              return (
                <Pressable
                  key={layoutId}
                  onPress={() => setMushafLayout(layoutId)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  testID={`mushaf-layout-${layoutId}`}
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
                    {t(labelKey)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable
            onPress={() => setOptionsOpen(true)}
            hitSlop={6}
            style={[styles.optionsBtn, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}
            accessibilityRole="button"
            accessibilityLabel={t('mushaf.readingOptions')}
            testID="mushaf-options">
            <Ionicons name="options-outline" size={20} color={theme.text} />
          </Pressable>
        </View>

        {mushafLayout === 'lines' ? (
          <FlatList
            ref={listRef}
            data={surah.ayahs}
            keyExtractor={(ayah) => String(ayah.number)}
            style={[styles.reader, { backgroundColor: readerBg, borderTopColor: theme.border }]}
            contentContainerStyle={styles.readerContent}
            ListHeaderComponent={
              <SurahIntro surah={surah} fontScale={fontScale} credit={credit} onListen={listen} />
            }
            renderItem={({ item }) => (
              <VerseCard
                surahNumber={surahNumber}
                ayah={item}
                translation={translation?.[item.number - 1]}
                translationRtl={translationInfo.rtl}
                fontScale={fontScale}
                textColor={quranColor}
                isCurrent={currentAyah === item.number}
                isPlaying={isPlaying}
                highlight={highlight}
                onPlay={onVersePlay}
                onShare={onVerseShare}
              />
            )}
            extraData={`${currentAyah}-${isPlaying}-${fontScale}-${quranColor}-${translation ? 1 : 0}-${readerBg}`}
            initialNumToRender={6}
            maxToRenderPerBatch={8}
            windowSize={9}
            onScrollToIndexFailed={(info) => {
              // Rows have varying heights: jump near the target, then settle on it.
              listRef.current?.scrollToOffset({
                offset: info.averageItemLength * info.index,
                animated: false,
              });
              setTimeout(() => {
                listRef.current?.scrollToIndex({ index: info.index, animated: false, viewPosition: 0.1 });
              }, 120);
            }}
          />
        ) : (
          <ScrollView
            style={[styles.reader, { backgroundColor: readerBg, borderTopColor: theme.border }]}
            contentContainerStyle={[styles.readerContent, styles.mushafContent]}>
            <MushafText
              surah={surah}
              layout={mushafLayout}
              textColor={mushafTextColor}
              parchment={mushafParchment}
              fontScale={fontScale}
              currentAyah={currentAyah}
              onAyahTap={onVersePlay}
            />
          </ScrollView>
        )}

        {toast ? (
          <View pointerEvents="none" style={styles.toastWrap}>
            <Text style={styles.toast}>{toast}</Text>
          </View>
        ) : null}

        {/* Player bar, docked at the bottom once audio has started */}
        {current && (
          <View
            style={[styles.playerBar, { backgroundColor: theme.backgroundElement, borderTopColor: theme.border }]}
            testID="player-bar">
            <View style={styles.playerInner}>
              <Pressable
                onPress={() => setReciterOpen(true)}
                style={styles.playerInfo}
                accessibilityRole="button"
                accessibilityLabel={`${t('mushaf.reciter')}: ${reciter.name}`}>
                <Text style={[styles.playerRef, { color: theme.text }]}>
                  {surahNumber}:{current.ayah}
                </Text>
                <View style={styles.playerReciterRow}>
                  <Text style={[styles.playerReciter, { color: theme.textSecondary }]} numberOfLines={1}>
                    {reciter.name}
                  </Text>
                  <Ionicons name="chevron-down" size={12} color={theme.textSecondary} />
                </View>
              </Pressable>

              <PlayerButton
                icon={isRtl ? 'play-skip-forward' : 'play-skip-back'}
                label={t('mushaf.previousAyah')}
                color={theme.text}
                disabled={current.ayah <= 1}
                onPress={() => step(-1)}
              />
              <Pressable
                onPress={togglePlay}
                style={({ pressed }) => [styles.playBtn, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={isPlaying ? t('mushaf.pause') : t('mushaf.play')}
                accessibilityState={{ selected: isPlaying }}
                testID="player-toggle">
                <Ionicons name={isPlaying ? 'pause' : 'play'} size={22} color="#fff" />
              </Pressable>
              <PlayerButton
                icon={isRtl ? 'play-skip-back' : 'play-skip-forward'}
                label={t('mushaf.nextAyah')}
                color={theme.text}
                disabled={current.ayah >= surah.ayahCount}
                onPress={() => step(1)}
              />

              <Pressable
                onPress={() => {
                  const i = PLAYBACK_RATES.indexOf(rate as (typeof PLAYBACK_RATES)[number]);
                  setRate(PLAYBACK_RATES[(i + 1) % PLAYBACK_RATES.length]);
                }}
                style={[styles.chip, { borderColor: theme.border }]}
                accessibilityRole="button"
                accessibilityLabel={t('mushaf.speedValue', { value: rate })}
                testID="player-speed">
                <Text style={[styles.chipText, { color: theme.text }]}>{rate}×</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const i = REPEAT_OPTIONS.indexOf(repeat as (typeof REPEAT_OPTIONS)[number]);
                  setRepeat(REPEAT_OPTIONS[(i + 1) % REPEAT_OPTIONS.length]);
                }}
                style={[styles.chip, styles.chipRow, { borderColor: theme.border }]}
                accessibilityRole="button"
                accessibilityLabel={t('mushaf.repeatValue', { value: repeat })}
                testID="player-repeat">
                <Ionicons name="repeat" size={13} color={theme.text} />
                <Text style={[styles.chipText, { color: theme.text }]}>{repeat}×</Text>
              </Pressable>

              <PlayerButton
                icon="close"
                label={t('mushaf.closePlayer')}
                color={theme.textSecondary}
                onPress={closePlayer}
              />
            </View>
          </View>
        )}

        {/* Reading options */}
        <Modal
          visible={optionsOpen}
          transparent
          animationType={reduceMotion ? 'none' : 'slide'}
          onRequestClose={() => setOptionsOpen(false)}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setOptionsOpen(false)}
            testID="mushaf-options-backdrop">
            <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: theme.background }]}>
              <Pressable onPress={() => {}} style={styles.sheetInner}>
                <ThemedText style={styles.sheetTitle}>{t('mushaf.readingOptions')}</ThemedText>

                <ThemedText style={styles.sheetLabel} themeColor="textSecondary">
                  {t('mushaf.textSize')}
                </ThemedText>
                <View style={styles.optionRow}>
                  {FONT_SCALES.map((scale, i) => (
                    <Pressable
                      key={scale}
                      onPress={() => setFontScale(scale)}
                      style={chipStyle(fontScale === scale)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: fontScale === scale }}
                      accessibilityLabel={`${t('mushaf.textSize')} ${FONT_SCALE_LABELS[i]}`}>
                      <Text style={chipTextStyle(fontScale === scale)}>{FONT_SCALE_LABELS[i]}</Text>
                    </Pressable>
                  ))}
                </View>

                <View style={styles.switchRow}>
                  <ThemedText style={styles.switchLabel}>{t('mushaf.showTranslation')}</ThemedText>
                  <Switch
                    value={showTranslation}
                    onValueChange={setShowTranslation}
                    trackColor={{ true: Brand.emerald }}
                    accessibilityLabel={t('mushaf.showTranslation')}
                    testID="mushaf-translation-switch"
                  />
                </View>

                <ThemedText style={styles.sheetLabel} themeColor="textSecondary">
                  {t('mushaf.textColor')}
                </ThemedText>
                <View style={styles.optionRow}>
                  {COLOR_OPTIONS.map((option) => (
                    <Pressable
                      key={option.id}
                      onPress={() => setMushafTextColor(option.id)}
                      style={[
                        styles.colorOption,
                        {
                          borderColor:
                            mushafTextColor === option.id ? Brand.gold : theme.backgroundSelected,
                          backgroundColor:
                            mushafTextColor === option.id ? Brand.goldSoft : 'transparent',
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: mushafTextColor === option.id }}
                      accessibilityLabel={t(`mushaf.color${option.id[0].toUpperCase()}${option.id.slice(1)}`)}>
                      <Ionicons
                        name={option.icon}
                        size={20}
                        color={
                          option.id === 'classic'
                            ? theme.text
                            : option.id === 'green'
                              ? Brand.emerald
                              : option.id === 'gold'
                                ? Brand.gold
                                : Brand.teal
                        }
                      />
                    </Pressable>
                  ))}
                </View>

                <View style={styles.switchRow}>
                  <ThemedText style={styles.switchLabel}>{t('mushaf.parchment')}</ThemedText>
                  <Switch
                    value={mushafParchment}
                    onValueChange={setMushafParchment}
                    trackColor={{ true: Brand.emerald }}
                    accessibilityLabel={t('mushaf.parchment')}
                  />
                </View>
              </Pressable>
            </SafeAreaView>
          </Pressable>
        </Modal>

        {/* Reciter picker */}
        <Modal
          visible={reciterOpen}
          transparent
          animationType={reduceMotion ? 'none' : 'slide'}
          onRequestClose={() => setReciterOpen(false)}>
          <Pressable style={styles.modalBackdrop} onPress={() => setReciterOpen(false)}>
            <SafeAreaView
              edges={['bottom']}
              style={[styles.sheet, { backgroundColor: theme.background }]}>
              <Pressable onPress={() => {}} style={styles.sheetInner}>
                <ThemedText style={styles.sheetTitle}>{t('mushaf.reciter')}</ThemedText>
                <FlatList
                  data={RECITERS}
                  keyExtractor={(r) => r.id}
                  renderItem={({ item }) => (
                    <Pressable
                      onPress={() => {
                        useSettings.getState().setReciter(item.id);
                        setReciterOpen(false);
                      }}
                      style={styles.reciterRow}
                      accessibilityRole="button"
                      accessibilityState={{ selected: item.id === reciterId }}>
                      <View style={styles.reciterText}>
                        <ThemedText style={styles.reciterName}>{item.name}</ThemedText>
                        {item.note ? (
                          <ThemedText style={styles.reciterNote} themeColor="textSecondary">
                            {item.note}
                          </ThemedText>
                        ) : null}
                      </View>
                      {item.id === reciterId && <Ionicons name="checkmark-circle" size={22} color={Brand.emerald} />}
                    </Pressable>
                  )}
                />
              </Pressable>
            </SafeAreaView>
          </Pressable>
        </Modal>
      </SafeAreaView>
    </IslamicScreen>
  );
}

function PlayerButton({
  icon,
  label,
  color,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  color: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => [styles.playerBtn, (pressed || disabled) && styles.pressed]}>
      <Ionicons name={icon} size={20} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  pressed: { opacity: 0.45 },
  centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.two, padding: Spacing.four },
  notFoundTitle: { fontSize: 24, fontWeight: 700 },
  notFoundSub: { fontSize: 15, textAlign: 'center' },
  backHomeBtn: { marginTop: Spacing.three, borderRadius: 999, paddingHorizontal: Spacing.four, paddingVertical: Spacing.two },
  backHomeText: { color: '#fff', fontSize: 15, fontWeight: 600 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.two,
    width: '100%',
    maxWidth: READER_MAX_WIDTH,
    alignSelf: 'center',
  },
  segmented: { flex: 1, flexDirection: 'row', borderRadius: 999, padding: 3 },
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
  segmentText: { fontSize: 13, fontWeight: '500' },
  segmentTextSelected: { fontWeight: '700' },
  optionsBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reader: { flex: 1, borderTopWidth: StyleSheet.hairlineWidth },
  readerContent: {
    width: '100%',
    maxWidth: READER_MAX_WIDTH,
    alignSelf: 'center',
    paddingBottom: Spacing.five,
  },
  mushafContent: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three },
  toastWrap: { position: 'absolute', left: 0, right: 0, bottom: 96, alignItems: 'center' },
  toast: {
    backgroundColor: 'rgba(28,42,34,0.92)',
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    overflow: 'hidden',
  },
  playerBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
  },
  playerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: '100%',
    maxWidth: READER_MAX_WIDTH,
    alignSelf: 'center',
  },
  playerInfo: { flex: 1, minWidth: 0, paddingHorizontal: 4 },
  playerRef: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  playerReciterRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  playerReciter: { fontSize: 11, flexShrink: 1 },
  playerBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  playBtn: {
    backgroundColor: Brand.emerald,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  chipText: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '80%',
    width: '100%',
    maxWidth: READER_MAX_WIDTH,
    alignSelf: 'center',
  },
  sheetInner: { padding: Spacing.four, gap: Spacing.two },
  sheetTitle: { fontSize: 20, fontWeight: 700 },
  sheetLabel: { fontSize: 12, fontWeight: 700, marginTop: Spacing.two },
  optionRow: { flexDirection: 'row', gap: Spacing.two },
  option: {
    flex: 1,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
  },
  optionText: { fontSize: 15, fontWeight: '700' },
  colorOption: {
    flex: 1,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: Spacing.three,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.two,
  },
  switchLabel: { fontSize: 15, fontWeight: 600 },
  reciterRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: Spacing.three, gap: Spacing.two },
  reciterText: { flex: 1 },
  reciterName: { fontSize: 16, fontWeight: 600 },
  reciterNote: { fontSize: 12 },
});
