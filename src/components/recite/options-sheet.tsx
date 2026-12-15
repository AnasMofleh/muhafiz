/** Reading options for Recite: where to read, how the page looks, how it is checked. */

import { Ionicons } from '@expo/vector-icons';
import { type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { NumberField, SurahField } from '@/components/session-pickers';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { pageOfGlobal, pageRange, surahRange } from '@/data/juz';
import { ayahRefOfGlobal } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/lib/i18n';
import { LIVE_SUPPORTED } from '@/lib/live-engine';
import { DAILY_ASR_QUOTA, localDateKey, useAsrStore } from '@/store/asr';
import { useReciteStore, type ReciteEngine } from '@/store/recite';
import { useSettings, type MushafTextColor } from '@/store/settings';

const LAST_PAGE = 604;

const FONT_SCALES: { value: number; label: string }[] = [
  { value: 0.85, label: 'A−' },
  { value: 1, label: 'A' },
  { value: 1.15, label: 'A+' },
  { value: 1.3, label: 'A++' },
];

const COLORS: { value: MushafTextColor; labelKey: string }[] = [
  { value: 'classic', labelKey: 'mushaf.colorClassic' },
  { value: 'green', labelKey: 'mushaf.colorGreen' },
  { value: 'gold', labelKey: 'mushaf.colorGold' },
  { value: 'teal', labelKey: 'mushaf.colorTeal' },
];

const ENGINES: { value: ReciteEngine; labelKey: string; hintKey: string }[] = [
  { value: 'live', labelKey: 'recite.engineLive', hintKey: 'recite.engineLiveHint' },
  { value: 'groq', labelKey: 'recite.engineGroq', hintKey: 'recite.engineGroqHint' },
];

function Choice<T extends string | number>({
  options,
  value,
  onChange,
  testID,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.choices} accessibilityRole="radiogroup">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="radio"
            aria-checked={selected}
            testID={`${testID}-${option.value}`}
            style={[
              styles.choice,
              { borderColor: selected ? theme.accent : theme.border },
              selected && { backgroundColor: theme.backgroundSelected },
            ]}>
            <Text style={[styles.choiceText, { color: theme.text }, selected && styles.bold]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText type="smallBold">{title}</ThemedText>
      {children}
    </View>
  );
}

interface OptionsSheetProps {
  visible: boolean;
  onClose: () => void;
  page: number;
  onPage: (page: number) => void;
  /** The engine in use (the phone app always checks afterwards). */
  engine: ReciteEngine;
  /** While reading, only the look of the page can change. */
  locked: boolean;
}

export function OptionsSheet({
  visible,
  onClose,
  page,
  onPage,
  engine,
  locked,
}: OptionsSheetProps) {
  const theme = useTheme();
  const t = useT();
  const settings = useSettings();
  const { hideText, setHideText, setEngine } = useReciteStore();
  const engineHint = ENGINES.find((option) => option.value === engine)?.hintKey;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('common.done')}
        />
        <View style={[styles.sheet, { backgroundColor: theme.backgroundElement }]}>
          <View style={styles.header}>
            <ThemedText style={styles.title}>{t('mushaf.readingOptions')}</ThemedText>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('common.done')}
              testID="recite-options-close">
              <Ionicons name="close" size={24} color={theme.text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {locked ? null : (
              <Section title={t('recite.goTo')}>
                <View style={styles.goTo}>
                  <SurahField
                    label={t('recite.surah')}
                    value={ayahRefOfGlobal(pageRange(page)[0]).surah}
                    onChange={(surah) => onPage(pageOfGlobal(surahRange(surah)[0]))}
                    testID="recite-surah"
                  />
                  <NumberField
                    label={t('recite.page')}
                    value={page}
                    max={LAST_PAGE}
                    onChange={onPage}
                    testID="recite-page-field"
                  />
                </View>
              </Section>
            )}

            <View style={styles.switchRow}>
              <View style={styles.grow}>
                <ThemedText type="smallBold">{t('recite.hideText')}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('recite.hideTextHint')}
                </ThemedText>
              </View>
              <Switch
                value={hideText}
                onValueChange={setHideText}
                trackColor={{ true: theme.accent, false: theme.border }}
                accessibilityLabel={t('recite.hideText')}
                testID="recite-hide-text"
              />
            </View>

            <Section title={t('mushaf.textSize')}>
              <Choice
                options={FONT_SCALES}
                value={settings.fontScale}
                onChange={settings.setFontScale}
                testID="recite-font"
              />
            </Section>

            <Section title={t('mushaf.textColor')}>
              <Choice
                options={COLORS.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
                value={settings.mushafTextColor}
                onChange={settings.setMushafTextColor}
                testID="recite-color"
              />
            </Section>

            <View style={styles.switchRow}>
              <ThemedText type="smallBold" style={styles.grow}>
                {t('mushaf.parchment')}
              </ThemedText>
              <Switch
                value={settings.mushafParchment}
                onValueChange={settings.setMushafParchment}
                trackColor={{ true: theme.accent, false: theme.border }}
                accessibilityLabel={t('mushaf.parchment')}
                testID="recite-parchment"
              />
            </View>

            {locked ? null : (
              <Section title={t('recite.engine')}>
                {LIVE_SUPPORTED ? (
                  <Choice
                    options={ENGINES.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
                    value={engine}
                    onChange={setEngine}
                    testID="recite-engine"
                  />
                ) : null}
                {engineHint ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {t(engineHint)}
                  </ThemedText>
                ) : null}
                {engine === 'groq' ? <GroqKey /> : null}
              </Section>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function GroqKey() {
  const theme = useTheme();
  const t = useT();
  const groqKey = useAsrStore((state) => state.groqKey);
  const setGroqKey = useAsrStore((state) => state.setGroqKey);
  const used = useAsrStore((state) =>
    state.quotaDate === localDateKey() ? state.quotaUsedToday : 0
  );
  return (
    <View style={styles.section}>
      <ThemedText type="smallBold">{t('recite.groqKeyTitle')}</ThemedText>
      <TextInput
        value={groqKey}
        onChangeText={setGroqKey}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="gsk_…"
        placeholderTextColor={theme.textSecondary}
        accessibilityLabel={t('recite.groqKeyTitle')}
        testID="recite-groq-input"
        style={[
          styles.input,
          { color: theme.text, backgroundColor: theme.background, borderColor: theme.border },
        ]}
      />
      <ThemedText type="small" themeColor="textSecondary">
        {t('recite.groqKeyBody')} {t('recite.quota', { used, limit: DAILY_ASR_QUOTA })}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.three,
  },
  sheet: { width: '100%', maxWidth: 480, maxHeight: '90%', borderRadius: 20, overflow: 'hidden' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
  },
  title: { fontSize: 20, lineHeight: 28, fontWeight: 700 },
  body: { padding: Spacing.four, gap: Spacing.four },
  section: { gap: Spacing.two },
  goTo: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.three },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  grow: { flex: 1 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  choice: {
    flexGrow: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
  },
  choiceText: { fontSize: 14 },
  bold: { fontWeight: 700 },
  input: { borderWidth: 1, borderRadius: 10, padding: Spacing.three, fontSize: 15 },
});
