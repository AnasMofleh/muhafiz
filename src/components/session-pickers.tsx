/** Inputs for choosing what a practice session covers. */

import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Brand, IslamicFonts, Spacing } from '@/constants/theme';
import { getIndex } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/lib/i18n';
import { useSettings } from '@/store/settings';

const ROW_HEIGHT = 56;

/** Arabic keyboards type Arabic-Indic digits; keep digits only, as 0-9. */
function toDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[^0-9]/g, '');
}

interface NumberFieldProps {
  label: string;
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
  testID: string;
}

/** A number to type or step. Reports a valid value on every keystroke. */
export function NumberField({ label, value, min = 1, max, onChange, testID }: NumberFieldProps) {
  const theme = useTheme();
  // What is being typed; may be empty or out of range until the field blurs.
  const [draft, setDraft] = useState<string | null>(null);

  const commit = (next: number) => onChange(Math.min(max, Math.max(min, next)));

  const stepButton = (delta: 1 | -1) => {
    const disabled = delta < 0 ? value <= min : value >= max;
    return (
      <Pressable
        onPress={() => {
          setDraft(null);
          commit(value + delta);
        }}
        disabled={disabled}
        hitSlop={6}
        style={({ pressed }) => [
          styles.stepBtn,
          { borderColor: theme.border },
          (pressed || disabled) && styles.dimmed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`${label} ${delta > 0 ? '+1' : '−1'}`}
        aria-disabled={disabled}
        testID={`${testID}-${delta > 0 ? 'inc' : 'dec'}`}>
        <Ionicons name={delta > 0 ? 'add' : 'remove'} size={18} color={theme.text} />
      </Pressable>
    );
  };

  return (
    <View style={styles.field}>
      <ThemedText style={styles.fieldLabel} themeColor="textSecondary">
        {label}
      </ThemedText>
      <View style={styles.stepper}>
        {stepButton(-1)}
        <TextInput
          value={draft ?? String(value)}
          onChangeText={(text) => {
            const digits = toDigits(text);
            setDraft(digits);
            if (digits) commit(Number(digits));
          }}
          onBlur={() => setDraft(null)}
          keyboardType="number-pad"
          selectTextOnFocus
          maxLength={String(max).length}
          style={[
            styles.input,
            { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
          ]}
          accessibilityLabel={label}
          testID={testID}
        />
        {stepButton(1)}
      </View>
    </View>
  );
}

interface SurahFieldProps {
  label: string;
  value: number;
  onChange: (surah: number) => void;
  testID: string;
}

/** Shows the chosen surah; opens the list of all 114 to change it. */
export function SurahField({ label, value, onChange, testID }: SurahFieldProps) {
  const theme = useTheme();
  const t = useT();
  const isArabic = useSettings((state) => state.language) === 'ar';
  const [open, setOpen] = useState(false);
  const { surahs } = getIndex();
  const chosen = surahs[value - 1];

  return (
    <View style={[styles.field, styles.grow]}>
      <ThemedText style={styles.fieldLabel} themeColor="textSecondary">
        {label}
      </ThemedText>
      <Pressable
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.select,
          { borderColor: theme.border, backgroundColor: theme.background },
          pressed && styles.dimmed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${chosen?.englishName ?? value}`}
        testID={testID}>
        <ThemedText style={[styles.selectText, isArabic && styles.arabic]} numberOfLines={1}>
          {value}. {isArabic ? chosen?.name : chosen?.englishName}
        </ThemedText>
        <Ionicons name="chevron-down" size={16} color={theme.textSecondary} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(false)}
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
          />
          <View style={[styles.sheet, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText style={styles.sheetTitle}>{t('practice.chooseSurah')}</ThemedText>
            <FlatList
              data={surahs}
              keyExtractor={(surah) => String(surah.number)}
              getItemLayout={(_, index) => ({
                length: ROW_HEIGHT,
                offset: ROW_HEIGHT * index,
                index,
              })}
              initialScrollIndex={Math.max(0, value - 3)}
              renderItem={({ item }) => {
                const selected = item.number === value;
                return (
                  <Pressable
                    onPress={() => {
                      onChange(item.number);
                      setOpen(false);
                    }}
                    style={({ pressed }) => [
                      styles.row,
                      { borderColor: theme.border },
                      (pressed || selected) && { backgroundColor: theme.backgroundSelected },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.number}. ${item.englishName}`}
                    aria-selected={selected}
                    testID={`${testID}-option-${item.number}`}>
                    <ThemedText style={styles.rowNumber} themeColor="textSecondary">
                      {item.number}
                    </ThemedText>
                    {isArabic ? null : (
                      <ThemedText style={styles.rowName} numberOfLines={1}>
                        {item.englishName}
                      </ThemedText>
                    )}
                    <ThemedText
                      style={[styles.rowArabic, isArabic && styles.grow]}
                      numberOfLines={1}>
                      {item.name}
                    </ThemedText>
                    {selected ? (
                      <Ionicons name="checkmark" size={18} color={Brand.emerald} />
                    ) : null}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  dimmed: { opacity: 0.5 },
  field: { gap: Spacing.one },
  fieldLabel: { fontSize: 12, lineHeight: 16, fontWeight: 600 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    width: 52,
    height: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 2,
    paddingVertical: 0,
    fontSize: 16,
    fontWeight: 700,
    textAlign: 'center',
  },
  select: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  selectText: { flex: 1, fontSize: 15, fontWeight: 700 },
  arabic: { fontFamily: IslamicFonts.arabicBold, fontSize: 17, lineHeight: 30 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  sheet: {
    maxHeight: '80%',
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    borderRadius: 18,
    paddingVertical: Spacing.three,
    overflow: 'hidden',
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: 700,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  rowNumber: { width: 30, fontSize: 13, fontWeight: 700 },
  rowName: { flex: 1, fontSize: 15, fontWeight: 600 },
  rowArabic: { fontFamily: IslamicFonts.arabic, fontSize: 18, lineHeight: 32 },
});
