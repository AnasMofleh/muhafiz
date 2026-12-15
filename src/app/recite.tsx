import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HeaderButton, IslamicScreen, ScreenHeader } from '@/components/islamic/screen';
import { markStyle, RecitePage, useRecitePalette } from '@/components/recite/mushaf-page';
import { OptionsSheet } from '@/components/recite/options-sheet';
import { ResultCard, type SaveState } from '@/components/recite/result-card';
import {
  EvaluationCard,
  PasteEvaluation,
  SendToTeacherCard,
} from '@/components/recite/teacher-card';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { pageOfGlobal, pageRange } from '@/data/juz';
import { ayahRefOfGlobal, getIndex, globalAyahNumber } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';
import { assertCanTranscribe, AsrError, transcribe } from '@/lib/asr';
import { parseGradingResult, type GradingResult } from '@/lib/grading-links';
import { useT } from '@/lib/i18n';
import {
  isLiveEngineLoaded,
  LIVE_SUPPORTED,
  LiveEngineError,
  loadLiveEngine,
  startLive,
  type LiveRun,
} from '@/lib/live-engine';
import { rangeLabel, rangeSpans, type AyahRange } from '@/lib/practice-session';
import {
  loadMushafPage,
  loadPlanPassage,
  passageFor,
  readingOfTranscript,
  saveReading,
  spansRead,
  wordsInRange,
  type MushafPage,
  type PlanPassage,
} from '@/lib/recite-session';
import {
  applyLiveEvent,
  ayahOfKey,
  EMPTY_TRACK,
  readingOf,
  type Reading,
  type ReciteWord,
  type TrackState,
  type WordMark,
  withPassedMistakes,
} from '@/lib/recite-tracker';
import { ayahAudioUrl, getReciter } from '@/lib/reciters';
import { useVoiceCapture } from '@/lib/use-voice-capture';
import { useReciteStore } from '@/store/recite';
import { useSettings } from '@/store/settings';

const LAST_PAGE = 604;
/** Silence after the last word of the passage that ends the reading. */
const FINISH_AFTER_MS = 4000;
/** Words in a row on a far-away page before the screen follows there. */
const FOLLOW_AFTER_WORDS = 3;

/** 'ready' is idle right after the download: the next tap starts. */
type Phase = 'idle' | 'loading' | 'ready' | 'starting' | 'listening' | 'checking' | 'done';

type Source = 'plan' | 'page';

const STATUS_KEYS: Record<Exclude<Phase, 'loading' | 'idle'>, string> = {
  ready: 'recite.ready',
  starting: 'recite.preparing',
  listening: 'recite.listening',
  checking: 'recite.checking',
  done: 'recite.readAgain',
};

const LEGEND: { labelKey: string; mark: WordMark }[] = [
  { labelKey: 'recite.legend.unsure', mark: { kind: 'wrong', confirmed: false } },
  { labelKey: 'recite.legend.wrong', mark: { kind: 'wrong', confirmed: true } },
  { labelKey: 'recite.legend.missed', mark: { kind: 'missed', confirmed: true } },
  { labelKey: 'recite.legend.added', mark: { kind: 'added', confirmed: true } },
];

const LIVE_ERROR_KEYS: Record<LiveEngineError['code'], string> = {
  'mic-denied': 'recite.errors.micDenied',
  'mic-unavailable': 'recite.errors.micUnavailable',
  download: 'recite.errors.download',
  storage: 'recite.errors.storage',
  failed: 'recite.errors.failed',
};

const ASR_ERROR_KEYS: Record<AsrError['code'], string> = {
  'missing-key': 'recite.errors.missingKey',
  'too-short': 'recite.errors.tooShort',
  quota: 'recite.errors.quota',
  'request-failed': 'recite.errors.groq',
};

const EMPTY_READING: Reading = { read: new Set(), marks: new Map() };

function errorKey(error: unknown): string {
  if (error instanceof LiveEngineError) return LIVE_ERROR_KEYS[error.code];
  if (error instanceof AsrError) return ASR_ERROR_KEYS[error.code];
  return 'recite.errors.failed';
}

function pageOfKey(key: number): number {
  return pageOfGlobal(globalAyahNumber(ayahOfKey(key)));
}

/**
 * Recite: shows the mushaf page the plan is at, follows the reader word by
 * word, marks mistakes as they happen and ends with how much was correct.
 */
export default function ReciteScreen() {
  const theme = useTheme();
  const t = useT();
  const router = useRouter();
  const palette = useRecitePalette();
  const params = useLocalSearchParams<{ result?: string }>();
  const { language, reciterId, playbackRate } = useSettings();
  const { hideText, modelReady, setModelReady, setLastPage } = useReciteStore();
  const chosenEngine = useReciteStore((state) => state.engine);
  const engine = LIVE_SUPPORTED ? chosenEngine : 'groq';

  // What is on screen
  const [plan, setPlan] = useState<PlanPassage | null>(null);
  const [source, setSource] = useState<Source>('page');
  const [page, setPage] = useState<number | null>(null);
  const [pages, setPages] = useState<Record<number, MushafPage>>({});
  const [target, setTarget] = useState<AyahRange | null>(null);
  const [startAt, setStartAt] = useState<number | null>(null); // global ayah
  const [selected, setSelected] = useState<{ surah: number; ayah: number } | null>(null);
  const [peeked, setPeeked] = useState<ReadonlySet<string>>(new Set());
  const [optionsOpen, setOptionsOpen] = useState(false);

  // The take
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [track, setTrack] = useState<TrackState>(EMPTY_TRACK);
  const [checked, setChecked] = useState<Reading | null>(null); // checked afterwards (Groq)
  const [recording, setRecording] = useState<Blob | null>(null);
  const [save, setSave] = useState<SaveState>({ status: 'none' });
  const [upNext, setUpNext] = useState<PlanPassage | null>(null); // what the plan has left
  const [level, setLevel] = useState(0);
  const [pastedResult, setPastedResult] = useState<GradingResult | null>(null);

  const alive = useRef(true);
  const run = useRef<LiveRun | null>(null);
  const trackRef = useRef<TrackState>(EMPTY_TRACK);
  const pageRef = useRef<number | null>(null);
  const farWords = useRef(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const capture = useVoiceCapture();
  const player = useAudioPlayer(null);
  const playing = useAudioPlayerStatus(player).playing;

  const linkedResult = useMemo(
    () => (params.result ? parseGradingResult(params.result) : null),
    [params.result]
  );
  const evaluation = pastedResult ?? linkedResult;

  const showPage = (next: number) => {
    pageRef.current = next;
    setPage(next);
  };

  // Open on the page the plan is at.
  useEffect(() => {
    let active = true;
    loadPlanPassage()
      .catch(() => null)
      .then((passage) => {
        if (!active) return;
        const first = passage ? pageOfGlobal(passage.from) : useReciteStore.getState().lastPage;
        const [from, to] = pageRange(first);
        setPlan(passage);
        setSource(passage ? 'plan' : 'page');
        setTarget(passage ? { from: passage.from, to: passage.to } : { from, to });
        pageRef.current = first;
        setPage(first);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load the page on screen, then the next one so the reading can run on.
  const missingPage =
    page === null ? undefined : [page, page + 1].find((n) => n <= LAST_PAGE && !pages[n]);
  useEffect(() => {
    if (missingPage === undefined) return;
    let active = true;
    loadMushafPage(missingPage)
      .then((loaded) => {
        if (active) setPages((current) => ({ ...current, [missingPage]: loaded }));
      })
      .catch(() => {
        if (active) setError('recite.errors.failed');
      });
    return () => {
      active = false;
    };
  }, [missingPage]);

  // Warm the engine up early once the model is on this device.
  useEffect(() => {
    if (engine === 'live' && modelReady) loadLiveEngine().catch(() => {});
  }, [engine, modelReady]);

  // Leaving the screen closes the microphone.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      run.current?.cancel();
      run.current = null;
      void capture.stop().catch(() => {});
    };
  }, [capture]);

  const range = useMemo<AyahRange | null>(() => {
    if (!target || startAt === null) return target;
    return { from: startAt, to: Math.max(startAt, target.to) };
  }, [target, startAt]);

  const loadedPages = useMemo(
    () => Object.values(pages).sort((a, b) => a.page - b.page),
    [pages]
  );
  const words = useMemo<ReciteWord[]>(
    () => loadedPages.flatMap((loaded) => loaded.ayahs.flatMap((ayah) => ayah.words)),
    [loadedPages]
  );
  const done = phase === 'done';
  const reading = useMemo(() => {
    if (checked) return checked;
    if (track.trail.length === 0) return EMPTY_READING;
    const heard = readingOf(track, words);
    return done ? heard : withPassedMistakes(heard, track);
  }, [checked, track, words, done]);
  const lastTargetKey = useMemo(
    () => (range ? (wordsInRange(words, range).at(-1)?.key ?? null) : null),
    [range, words]
  );
  const spans = useMemo(() => {
    const read = spansRead(reading);
    return read.length > 0 || !range ? read : rangeSpans(range);
  }, [reading, range]);

  const listening = phase === 'listening';
  const busy = phase === 'loading' || phase === 'starting' || phase === 'checking';
  const currentKey = listening ? (track.trail.at(-1) ?? null) : null;

  const resetTake = () => {
    player.pause();
    trackRef.current = EMPTY_TRACK;
    farWords.current = 0;
    setTrack(EMPTY_TRACK);
    setChecked(null);
    setRecording(null);
    setSave({ status: 'none' });
    setError(null);
    setPeeked(new Set());
    setSelected(null);
  };

  const open = (next: number, nextSource: Source, passage: AyahRange) => {
    resetTake();
    setPhase('idle');
    setSource(nextSource);
    setTarget({ from: passage.from, to: passage.to });
    setStartAt(null);
    showPage(next);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  const openPage = (wanted: number) => {
    const next = Math.min(LAST_PAGE, Math.max(1, wanted));
    const [from, to] = pageRange(next);
    open(next, 'page', { from, to });
  };

  const openPlan = (passage: PlanPassage) => {
    setPlan(passage);
    open(pageOfGlobal(passage.from), 'plan', passage);
  };

  /** Arrows: without live following, the reader turns the page themselves. */
  const turnPage = (step: number) => {
    const next = (page ?? 1) + step;
    if (listening) {
      showPage(next);
      scroll.current?.scrollTo({ y: 0, animated: false });
    } else {
      openPage(next);
    }
  };

  /** Turn the page with the reader; a far jump needs a few words to be sure. */
  const followTo = (key: number) => {
    const next = pageOfKey(key);
    const current = pageRef.current ?? next;
    if (next === current) {
      farWords.current = 0;
      return;
    }
    farWords.current += 1;
    if (Math.abs(next - current) > 1 && farWords.current < FOLLOW_AFTER_WORDS) return;
    farWords.current = 0;
    showPage(next);
  };

  const finish = async (final: Reading, blob: Blob | null) => {
    setRecording(blob);
    if (final.read.size > 0) setLastPage(pageOfKey(Math.max(...final.read)));
    try {
      const { units, xp } = await saveReading(final, words);
      if (units > 0) setSave({ status: 'saved', xp });
    } catch {
      setSave({ status: 'failed' });
    }
    const next = source === 'plan' ? await loadPlanPassage().catch(() => null) : null;
    setUpNext(next?.repeat ? null : next);
    setPhase('done');
    scroll.current?.scrollTo({ y: 0, animated: true });
  };

  const startListening = async () => {
    if (!range) return;
    const firstPage = pageOfGlobal(range.from);
    resetTake();
    showPage(firstPage);
    setPhase('starting');
    try {
      if (engine === 'groq') {
        assertCanTranscribe();
        await capture.start();
        if (!alive.current) {
          void capture.stop();
          return;
        }
      } else {
        const live = await startLive({
          passage: passageFor(range),
          onLevel: setLevel,
          onEvent: (event) => {
            trackRef.current = applyLiveEvent(trackRef.current, event);
            setTrack(trackRef.current);
            const latest = trackRef.current.trail.at(-1);
            if (event.type === 'position' && event.sure && latest !== undefined) followTo(latest);
          },
          onError: () => setError('recite.errors.failed'),
        });
        if (!alive.current) {
          live.cancel();
          return;
        }
        run.current = live;
      }
      setPhase('listening');
    } catch (caught) {
      setError(errorKey(caught));
      setPhase('idle');
    }
  };

  const stopListening = async () => {
    setPhase('checking');
    setLevel(0);
    try {
      if (engine === 'groq') {
        const take = await capture.stop();
        if (!take || !range) throw new AsrError('too-short', 'Nothing was recorded.');
        const transcript = await transcribe(take);
        const ayahs = loadedPages
          .flatMap((loaded) => loaded.ayahs)
          .filter((ayah) => {
            const global = globalAyahNumber({ surah: ayah.surah, ayah: ayah.number });
            return global >= range.from && global <= range.to;
          });
        const result = readingOfTranscript(ayahs, transcript);
        setChecked(result);
        await finish(result, 'blob' in take ? take.blob : null);
      } else {
        const blob = (await run.current?.stop()) ?? null;
        run.current = null;
        // The last mistakes are decided while stopping.
        await finish(readingOf(trackRef.current, words), blob);
      }
    } catch (caught) {
      run.current = null;
      setError(errorKey(caught));
      setPhase('idle');
    }
  };

  const loadEngine = async () => {
    setError(null);
    setProgress(0);
    setPhase('loading');
    try {
      await loadLiveEngine(setProgress);
      setModelReady(true);
      // The microphone must open from a fresh tap (iOS), so ask for one.
      setPhase('ready');
    } catch (caught) {
      setError(errorKey(caught));
      setPhase('idle');
    }
  };

  const onMicPress = () => {
    if (listening) void stopListening();
    else if (engine === 'live' && !isLiveEngineLoaded()) void loadEngine();
    else void startListening();
  };

  // Finish by itself once the last word has been read and nothing follows.
  const atEnd = currentKey !== null && currentKey === lastTargetKey;
  const stopRef = useRef(stopListening);
  useEffect(() => {
    stopRef.current = stopListening;
  });
  useEffect(() => {
    if (!atEnd) return;
    const timer = setTimeout(() => void stopRef.current(), FINISH_AFTER_MS);
    return () => clearTimeout(timer);
  }, [atEnd]);

  const listenTo = (surah: number, ayah: number) => {
    player.replace(ayahAudioUrl(getReciter(reciterId), surah, ayah));
    player.setPlaybackRate(playbackRate, 'high');
    player.play();
  };

  const recordingUrl = useMemo(
    () => (recording ? URL.createObjectURL(recording) : null),
    [recording]
  );
  useEffect(() => {
    if (!recordingUrl) return;
    return () => URL.revokeObjectURL(recordingUrl);
  }, [recordingUrl]);

  const playRecording = () => {
    if (playing) {
      player.pause();
      return;
    }
    player.replace(recordingUrl);
    player.setPlaybackRate(1, 'high');
    player.play();
  };

  const selectAyah = (surah: number, ayah: number) => {
    const id = `${surah}:${ayah}`;
    if (hideText) setPeeked((current) => new Set(current).add(id));
    if (listening || busy) return;
    const same = selected?.surah === surah && selected.ayah === ayah;
    setSelected(same ? null : { surah, ayah });
  };

  const startFromSelected = () => {
    if (!selected) return;
    const from = globalAyahNumber(selected);
    resetTake();
    setPhase('idle');
    setStartAt(from);
    // Starting outside the plan's passage means reading the page instead.
    if (target && (from < target.from || from > target.to)) {
      const [first, last] = pageRange(pageOfGlobal(from));
      setSource('page');
      setTarget({ from: first, to: last });
    }
  };

  /** After a reading: the plan's next passage, or simply the next page. */
  const goOn = () => {
    if (upNext) openPlan(upNext);
    else openPage((page ?? 0) + 1);
  };

  const shown = page === null ? undefined : pages[page];
  const { surahs } = getIndex();
  const title = shown
    ? [...new Set(shown.ayahs.map((ayah) => ayah.surah))]
        .map((n) => (language === 'ar' ? surahs[n - 1].name : surahs[n - 1].englishName))
        .join(' · ')
    : t('recite.title');
  const isTarget = (surah: number, ayah: number) => {
    const global = globalAyahNumber({ surah, ayah });
    return range !== null && global >= range.from && global <= range.to;
  };
  const isRtl = language === 'ar';
  const locked = busy || listening || page === null;
  // Live following turns the pages; with Groq the reader does.
  const canTurn = page !== null && !busy && !(listening && engine === 'live');

  let status: string;
  if (phase === 'loading') {
    status =
      progress > 0 && progress < 1
        ? t('recite.downloading', { percent: Math.round(progress * 100) })
        : t('recite.preparing');
  } else if (phase === 'idle') {
    status =
      startAt === null
        ? t('recite.start')
        : t('recite.startFrom', { n: ayahRefOfGlobal(startAt).ayah });
  } else {
    status = t(STATUS_KEYS[phase]);
  }

  return (
    <IslamicScreen pattern={false}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        <ScreenHeader
          title={title}
          subtitle={shown ? t('recite.pageInfo', { page: shown.page, juz: shown.juz }) : undefined}
          backTestID="recite-back"
          plain
          right={
            <HeaderButton
              icon="options-outline"
              label={t('mushaf.readingOptions')}
              onPress={() => setOptionsOpen(true)}
              testID="recite-settings"
            />
          }
        />

        <ScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          {evaluation ? (
            <EvaluationCard
              key={`${evaluation.surah}:${evaluation.fromAyah}-${evaluation.toAyah}:${evaluation.seed}`}
              result={evaluation}
              onDone={() => {
                // Keep the card, but make sure a reload cannot save it twice.
                setPastedResult(evaluation);
                router.setParams({ result: undefined });
              }}
            />
          ) : null}

          {done ? (
            <>
              <ResultCard
                reading={reading}
                words={words}
                save={save}
                forPlan={source === 'plan'}
                nextLabel={t(upNext ? 'recite.continuePlan' : 'recite.nextPage')}
                onNext={goOn}
                onListen={listenTo}
                onPlayRecording={recordingUrl ? playRecording : null}
                playing={playing}
              />
              <SendToTeacherCard spans={spans} recording={recording} />
            </>
          ) : null}

          <View style={styles.nav}>
            <NavButton
              icon={isRtl ? 'chevron-forward' : 'chevron-back'}
              label={t('recite.previousPage')}
              disabled={!canTurn || page <= 1}
              onPress={() => turnPage(-1)}
              testID="recite-prev-page"
            />
            <View style={styles.sources}>
              {plan ? (
                <SourceChip
                  label={`${t(plan.kind === 'lesson' ? 'recite.lesson' : 'recite.review')}: ${rangeLabel(plan, language)}`}
                  selected={source === 'plan'}
                  disabled={locked}
                  onPress={() => openPlan(plan)}
                  testID="recite-source-plan"
                />
              ) : null}
              <SourceChip
                label={t('recite.wholePage')}
                selected={source === 'page'}
                disabled={locked}
                onPress={() => openPage(page ?? 1)}
                testID="recite-source-page"
              />
            </View>
            <NavButton
              icon={isRtl ? 'chevron-back' : 'chevron-forward'}
              label={t('recite.nextPage')}
              disabled={!canTurn || page >= LAST_PAGE}
              onPress={() => turnPage(1)}
              testID="recite-next-page"
            />
          </View>

          {shown ? (
            <RecitePage
              page={shown}
              reading={reading}
              currentKey={currentKey}
              isTarget={isTarget}
              selected={selected ? `${selected.surah}:${selected.ayah}` : null}
              hideText={hideText && !done}
              peeked={peeked}
              onAyahPress={selectAyah}
              onWordPress={(key) => {
                const { surah, ayah } = ayahOfKey(key);
                selectAyah(surah, ayah);
              }}
            />
          ) : (
            <ActivityIndicator color={theme.accent} style={styles.loading} />
          )}

          {reading.marks.size > 0 ? (
            <View style={styles.legend}>
              {LEGEND.map(({ labelKey, mark }) => (
                <Text
                  key={labelKey}
                  style={[styles.legendItem, { color: theme.text }, markStyle(mark, palette)]}>
                  {t(labelKey)}
                </Text>
              ))}
            </View>
          ) : null}

          {locked ? null : <PasteEvaluation onResult={setPastedResult} />}
        </ScrollView>

        <View
          style={[
            styles.dock,
            { backgroundColor: theme.backgroundElement, borderTopColor: theme.border },
          ]}>
          {error ? (
            <Text
              accessibilityRole="alert"
              testID="recite-error"
              style={[styles.error, { color: palette.mistake }]}>
              {t(error)}
            </Text>
          ) : null}
          {selected && !locked ? (
            <View style={styles.ayahActions}>
              <DockButton
                icon="volume-medium-outline"
                label={`${t('mushaf.listen')} ${selected.surah}:${selected.ayah}`}
                onPress={() => listenTo(selected.surah, selected.ayah)}
                testID="recite-listen-ayah"
              />
              <DockButton
                icon="flag-outline"
                label={t('recite.startHere')}
                onPress={startFromSelected}
                testID="recite-start-here"
              />
            </View>
          ) : null}
          <View style={styles.micArea}>
            {listening ? (
              <View
                style={[
                  styles.level,
                  { backgroundColor: palette.mistake, transform: [{ scale: 1 + level * 0.4 }] },
                ]}
              />
            ) : null}
            <Pressable
              onPress={onMicPress}
              disabled={busy || !range}
              accessibilityRole="button"
              accessibilityLabel={status}
              aria-busy={busy}
              testID="recite-record"
              style={({ pressed }) => [
                styles.mic,
                { backgroundColor: listening ? palette.mistake : theme.accent },
                (pressed || busy) && styles.pressed,
              ]}>
              {busy ? (
                <ActivityIndicator color={theme.backgroundElement} />
              ) : (
                <Ionicons
                  name={listening ? 'stop' : 'mic'}
                  size={30}
                  color={theme.backgroundElement}
                />
              )}
            </Pressable>
          </View>
          <ThemedText type="smallBold" style={styles.dockText} testID="recite-status">
            {status}
          </ThemedText>
          {phase === 'loading' ? (
            <View style={[styles.progress, { backgroundColor: theme.backgroundSelected }]}>
              <View
                style={[
                  styles.progressBar,
                  { backgroundColor: theme.accent, width: `${Math.round(progress * 100)}%` },
                ]}
              />
            </View>
          ) : null}
          {engine === 'live' && !modelReady && !listening ? (
            <ThemedText type="small" themeColor="textSecondary" style={styles.dockText}>
              {t('recite.firstTime')}
            </ThemedText>
          ) : null}
        </View>
      </SafeAreaView>

      <OptionsSheet
        visible={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        page={page ?? 1}
        onPage={openPage}
        engine={engine}
        locked={locked}
      />
    </IslamicScreen>
  );
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function NavButton({
  icon,
  label,
  disabled,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => [styles.navButton, (pressed || disabled) && styles.faded]}>
      <Ionicons name={icon} size={24} color={theme.text} />
    </Pressable>
  );
}

function SourceChip({
  label,
  selected,
  disabled,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      aria-pressed={selected}
      testID={testID}
      style={[
        styles.chip,
        { borderColor: selected ? theme.accent : theme.border },
        selected && { backgroundColor: theme.backgroundSelected },
      ]}>
      <Text
        numberOfLines={1}
        style={[styles.chipText, { color: theme.text }, selected && styles.bold]}>
        {label}
      </Text>
    </Pressable>
  );
}

function DockButton({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [
        styles.dockButton,
        { borderColor: theme.border },
        pressed && styles.pressed,
      ]}>
      <Ionicons name={icon} size={18} color={theme.text} />
      <Text style={[styles.chipText, styles.bold, { color: theme.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    padding: Spacing.three,
    paddingBottom: Spacing.five,
    gap: Spacing.three,
  },
  loading: { marginVertical: Spacing.six },
  nav: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  navButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sources: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  chip: {
    maxWidth: '100%',
    minHeight: 36,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
  },
  chipText: { fontSize: 14, lineHeight: 20 },
  bold: { fontWeight: 700 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Spacing.three },
  legendItem: { fontSize: 13, lineHeight: 22 },
  dock: {
    alignItems: 'center',
    gap: Spacing.two,
    borderTopWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  dockText: { textAlign: 'center' },
  error: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  ayahActions: { flexDirection: 'row', gap: Spacing.two },
  dockButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
  },
  micArea: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
  level: { ...StyleSheet.absoluteFill, borderRadius: 36, opacity: 0.2 },
  mic: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  progress: { width: '100%', maxWidth: 320, height: 6, borderRadius: 3, overflow: 'hidden' },
  progressBar: { height: 6, borderRadius: 3 },
  pressed: { opacity: 0.7 },
  faded: { opacity: 0.35 },
});
