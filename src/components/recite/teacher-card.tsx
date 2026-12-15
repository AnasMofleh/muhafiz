/**
 * Evaluation by a person: send the recording and a link on WhatsApp, then
 * show the evaluation that comes back.
 */

import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { getIndex } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';
import {
  applyGradingResult,
  gradingRequestLink,
  newGradingRequest,
  parseGradingResult,
  type GradingResult,
} from '@/lib/grading-links';
import { useT } from '@/lib/i18n';
import { spanLabel, type AyahSpan } from '@/lib/practice-session';
import { APP_URL, shareText, shareVoiceNote, waLink } from '@/lib/share';
import type { Rating } from '@/lib/scheduler';
import { useReciteStore } from '@/store/recite';
import { useSettings } from '@/store/settings';

export const RATING_KEYS: Record<Rating, string> = {
  1: 'practice.grades.again',
  2: 'practice.grades.hard',
  3: 'practice.grades.good',
  4: 'practice.grades.easy',
};

interface ButtonProps {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  testID: string;
  primary?: boolean;
}

function CardButton({ icon, label, onPress, testID, primary }: ButtonProps) {
  const theme = useTheme();
  const color = primary ? theme.backgroundElement : theme.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: theme.accent, borderColor: theme.accent }
          : { borderColor: theme.border },
        pressed && styles.pressed,
      ]}>
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/** Send the take to someone: the recording, then the link to mark it. */
export function SendToTeacherCard({ spans, recording }: { spans: AyahSpan[]; recording: Blob | null }) {
  const theme = useTheme();
  const t = useT();
  const language = useSettings((state) => state.language);
  const [hint, setHint] = useState<string | null>(null);

  const sendRecording = async () => {
    if (!recording) return;
    const name = spans
      .map((span) => {
        const surah = getIndex().surahs[span.surah - 1]?.englishName.replace(/[^\w-]+/g, '-');
        return `${surah}-${span.startAyah}-${span.endAyah}`;
      })
      .join('_');
    const outcome = await shareVoiceNote(recording, name);
    if (outcome === 'shared') setHint(t('recite.recordingShared'));
    if (outcome === 'downloaded') setHint(t('recite.recordingDownloaded'));
  };

  const sendLink = async () => {
    const links = spans.map(
      (span) =>
        `${spanLabel(span, language)}: ${gradingRequestLink(
          newGradingRequest(span.surah, span.startAyah, span.endAyah),
          APP_URL
        )}`
    );
    const message = [t('recite.requestMessage'), ...links].join('\n');
    try {
      await Linking.openURL(waLink(message));
    } catch {
      await shareText(message);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <ThemedText type="smallBold">{t('recite.teacherTitle')}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('recite.teacherHint')}
      </ThemedText>
      <View style={styles.row}>
        {recording ? (
          <CardButton
            icon="mic-outline"
            label={t('recite.sendRecording')}
            onPress={() => void sendRecording()}
            testID="recite-send-recording"
          />
        ) : null}
        <CardButton
          icon="logo-whatsapp"
          label={t('recite.sendLink')}
          onPress={() => void sendLink()}
          testID="recite-send-link"
        />
      </View>
      {hint ? (
        <ThemedText type="small" testID="recite-send-hint">
          {hint}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** Paste field for an evaluation that did not arrive as a tappable link. */
export function PasteEvaluation({ onResult }: { onResult: (result: GradingResult) => void }) {
  const theme = useTheme();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);

  if (!open) {
    return (
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        testID="recite-paste-result"
        style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
        <Ionicons name="clipboard-outline" size={16} color={theme.textSecondary} />
        <ThemedText type="small" themeColor="textSecondary">
          {t('recite.pasteResult')}
        </ThemedText>
      </Pressable>
    );
  }

  const apply = () => {
    const result = parseGradingResult(text);
    setInvalid(!result);
    if (!result) return;
    setOpen(false);
    setText('');
    onResult(result);
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <ThemedText type="smallBold">{t('recite.pasteResult')}</ThemedText>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={t('recite.pasteResultPlaceholder')}
        placeholderTextColor={theme.textSecondary}
        accessibilityLabel={t('recite.pasteResult')}
        testID="recite-paste-input"
        style={[
          styles.input,
          { color: theme.text, backgroundColor: theme.background, borderColor: theme.border },
        ]}
      />
      {invalid ? <ThemedText type="small">{t('grade.invalid')}</ThemedText> : null}
      <CardButton
        icon="checkmark"
        label={t('recite.applyResult')}
        onPress={apply}
        testID="recite-apply-result"
        primary
      />
    </View>
  );
}

/** The evaluation someone sent back, ready to save to the plan. */
export function EvaluationCard({ result, onDone }: { result: GradingResult; onDone: () => void }) {
  const theme = useTheme();
  const t = useT();
  const language = useSettings((state) => state.language);
  const [status, setStatus] = useState<'open' | 'saving' | 'failed'>('open');
  const [earned, setEarned] = useState<number | null>(null); // XP, once saved here
  const { seed } = result;
  const savedBefore = useReciteStore(
    (state) => seed !== null && state.savedEvaluations.includes(seed)
  );
  const ayahs = Object.keys(result.ratings).map(Number);

  const save = async () => {
    if (status === 'saving') return;
    setStatus('saving');
    try {
      const { xp } = await applyGradingResult(result);
      if (seed) useReciteStore.getState().addSavedEvaluation(seed);
      setEarned(xp);
      onDone();
    } catch {
      setStatus('failed');
    }
  };

  return (
    <View
      testID="recite-evaluation"
      style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.gold }]}>
      <ThemedText type="smallBold">
        {t('recite.evaluationTitle')}:{' '}
        {spanLabel(
          { surah: result.surah, startAyah: result.fromAyah, endAyah: result.toAyah },
          language
        )}
      </ThemedText>
      <View style={styles.row}>
        {ayahs.map((ayah) => (
          <View key={ayah} style={[styles.chip, { borderColor: theme.border }]}>
            <ThemedText type="small">
              {t('grade.ayahLabel', { n: ayah })}:{' '}
              <ThemedText type="smallBold">{t(RATING_KEYS[result.ratings[ayah]])}</ThemedText>
            </ThemedText>
          </View>
        ))}
      </View>
      {earned !== null || savedBefore ? (
        <ThemedText type="small" testID="recite-evaluation-saved">
          {earned === null
            ? t('recite.resultApplied', { count: ayahs.length })
            : t('recite.saved', { xp: earned })}
        </ThemedText>
      ) : (
        <CardButton
          icon="bookmark-outline"
          label={t('recite.saveEvaluation')}
          onPress={() => void save()}
          testID="recite-save-evaluation"
          primary
        />
      )}
      {status === 'failed' ? <ThemedText type="small">{t('recite.errors.save')}</ThemedText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: Spacing.three, gap: Spacing.two },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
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
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: Spacing.two,
    minHeight: 44,
    paddingHorizontal: Spacing.three,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    fontSize: 15,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  pressed: { opacity: 0.7 },
});
