/**
 * Screen chrome for the Islamic design: a parchment / night-emerald
 * background with a faint geometric lattice, and an ornamental header.
 */

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { IslamicFonts, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/lib/i18n';
import { useSettings } from '@/store/settings';

import { IslamicPattern, OrnamentDivider } from './ornaments';

interface IslamicScreenProps {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** set false for reading screens where the lattice would distract */
  pattern?: boolean;
}

export function IslamicScreen({ children, style, pattern = true }: IslamicScreenProps) {
  const theme = useTheme();
  const isDark = useColorScheme() === 'dark';
  return (
    <View style={[styles.root, { backgroundColor: theme.background }, style]}>
      {pattern ? <IslamicPattern color={theme.gold} opacity={isDark ? 0.07 : 0.1} /> : null}
      {children}
    </View>
  );
}

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  /** defaults to router.back(), falling back to the home screen */
  onBack?: () => void;
  backTestID?: string;
  /** right-hand action (keep it ~40px wide); a spacer is used when absent */
  right?: ReactNode;
  /** hide the gold ornament rule under the header */
  plain?: boolean;
}

export function ScreenHeader({ title, subtitle, onBack, backTestID, right, plain }: ScreenHeaderProps) {
  const theme = useTheme();
  const router = useRouter();
  const t = useT();
  const isArabic = useSettings((state) => state.language) === 'ar';

  const goBack = () => {
    if (onBack) return onBack();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <View style={styles.headerWrap}>
      <View style={styles.headerRow}>
        <HeaderButton
          onPress={goBack}
          icon={isArabic ? 'arrow-forward' : 'arrow-back'}
          label={t('common.back')}
          testID={backTestID}
        />
        <View style={styles.headerText}>
          <Text
            style={[styles.headerTitle, { color: theme.text }]}
            numberOfLines={1}
            accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.headerSub, { color: theme.textSecondary }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right ?? <View style={styles.headerSpacer} />}
      </View>
      {plain ? null : <OrnamentDivider color={theme.gold} width={220} style={styles.headerRule} />}
    </View>
  );
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];

interface HeaderButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID?: string;
}

/** Round ivory button with a gold ring — use for header actions. */
export function HeaderButton({ icon, label, onPress, testID }: HeaderButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      hitSlop={6}
      style={({ pressed }) => [
        styles.headerBtn,
        { backgroundColor: theme.backgroundElement, borderColor: theme.gold },
        pressed && styles.pressed,
      ]}>
      <Ionicons name={icon} size={20} color={theme.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  headerWrap: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.one,
    width: '100%',
    maxWidth: 800,
    alignSelf: 'center',
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  headerText: { flex: 1, alignItems: 'center' },
  headerTitle: {
    fontFamily: IslamicFonts.display,
    fontSize: 22,
    lineHeight: 32,
    textAlign: 'center',
  },
  headerSub: { fontSize: 12, fontWeight: 500, textAlign: 'center', marginTop: -2 },
  headerSpacer: { width: 40 },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerRule: { marginTop: Spacing.one },
  pressed: { opacity: 0.75, transform: [{ scale: 0.96 }] },
});
