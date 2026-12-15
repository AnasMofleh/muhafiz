import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState, type ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { Medallion, OrnamentDivider, archPath, useSvgId } from '@/components/islamic/ornaments';
import { IslamicScreen } from '@/components/islamic/screen';
import { IslamicFonts, Jewel, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ensureDb, getActivePlan, getDueCount } from '@/lib/db';
import { useT } from '@/lib/i18n';
import { useSettings } from '@/store/settings';

type IconName = ComponentProps<typeof Ionicons>['name'];

interface HomeCard {
  key: string;
  labelKey: string;
  captionKey: string;
  /** Arabic name shown under the label when the UI is not in Arabic */
  arabic: string;
  icon: IconName;
  route: Href;
  jewel: string;
  testID: string;
}

const CARDS: HomeCard[] = [
  { key: 'mushaf', labelKey: 'today.nav.mushaf', captionKey: 'today.nav.mushafCaption', arabic: 'المصحف', icon: 'book', route: '/mushaf', jewel: Jewel.emerald, testID: 'nav-mushaf' },
  { key: 'path', labelKey: 'today.nav.path', captionKey: 'today.nav.pathCaption', arabic: 'المسار', icon: 'map', route: '/path', jewel: Jewel.lapis, testID: 'nav-path' },
  { key: 'practice', labelKey: 'today.nav.practice', captionKey: 'today.nav.practiceCaption', arabic: 'التدرّب', icon: 'albums', route: '/practice', jewel: Jewel.gold, testID: 'nav-practice' },
  { key: 'recite', labelKey: 'today.nav.recite', captionKey: 'today.nav.reciteCaption', arabic: 'التلاوة', icon: 'mic', route: '/recite', jewel: Jewel.turquoise, testID: 'nav-recite' },
  { key: 'social', labelKey: 'today.nav.challenges', captionKey: 'today.nav.challengesCaption', arabic: 'التحديات', icon: 'people', route: '/social', jewel: Jewel.garnet, testID: 'nav-social' },
  { key: 'settings', labelKey: 'today.nav.settings', captionKey: 'today.nav.settingsCaption', arabic: 'الإعدادات', icon: 'settings', route: '/settings', jewel: Jewel.indigo, testID: 'nav-settings' },
];

/** Two cards per row, three rows: the grid always fills the first screen. */
const ROWS: HomeCard[][] = [CARDS.slice(0, 2), CARDS.slice(2, 4), CARDS.slice(4, 6)];

/** Cards share the height left under the header, between these bounds. Below
 *  the minimum (e.g. a phone in landscape) the screen scrolls instead. */
const CARD_MAX_HEIGHT = 200;
const CARD_MIN_HEIGHT = 104;

/** Below this window height the header tightens so the cards get more room. */
const SHORT_SCREEN = 720;

type CardSize = 'full' | 'medium' | 'compact';

/** Card content steps down as the card gets shorter, so it always fits. */
function cardSizeFor(height: number): CardSize {
  if (height >= 185) return 'full';
  if (height >= 140) return 'medium';
  return 'compact';
}

const CARD_METRICS: Record<
  CardSize,
  { medallion: number; icon: number; label: number; labelLine: number; captionLines: number; showArabic: boolean }
> = {
  full: { medallion: 58, icon: 22, label: 19, labelLine: 26, captionLines: 2, showArabic: true },
  medium: { medallion: 46, icon: 19, label: 17, labelLine: 22, captionLines: 1, showArabic: true },
  compact: { medallion: 38, icon: 16, label: 16, labelLine: 20, captionLines: 1, showArabic: false },
};

export default function HomeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const t = useT();
  const isArabic = useSettings((state) => state.language) === 'ar';
  const short = useWindowDimensions().height < SHORT_SCREEN;
  const gap = short ? 10 : Spacing.three;

  // null = still loading; drives the Practice card (first-run → onboarding).
  const [hasPlan, setHasPlan] = useState<boolean | null>(null);
  const [due, setDue] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        try {
          await ensureDb();
          const [plan, dueCount] = await Promise.all([getActivePlan(), getDueCount()]);
          if (!alive) return;
          setHasPlan(Boolean(plan));
          setDue(plan ? dueCount : 0);
        } catch {
          if (alive) setHasPlan(true); // never block navigation on a DB hiccup
        }
      })();
      return () => {
        alive = false;
      };
    }, [])
  );

  const needsPlan = hasPlan === false;

  return (
    <IslamicScreen>
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        <ScrollView
          contentContainerStyle={[styles.body, short && styles.bodyShort, { gap }]}
          showsVerticalScrollIndicator={false}>
          <View style={[styles.header, short && styles.headerShort]}>
            <View style={styles.brand}>
              <Medallion size={short ? 38 : 44} fill={Jewel.emerald} stroke={theme.gold} ring="#FFFFFF">
                <Ionicons name="moon" size={17} color="#FFFFFF" style={styles.brandGlyph} />
              </Medallion>
              <View style={styles.brandText}>
                <Text style={[styles.appName, short && styles.appNameShort, { color: theme.text }]}>
                  Muhafiz
                </Text>
                <Text
                  style={[styles.appSub, short && styles.appSubShort, { color: theme.goldText }]}
                  numberOfLines={1}>
                  {/* The line's first letter sets its direction on web, so lead with the UI language. */}
                  {isArabic ? `مُحافِظ · ${t('today.appTagline')}` : `${t('today.appTagline')} · مُحافِظ`}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={() => router.push('/profile')}
              accessibilityRole="button"
              accessibilityLabel={t('profile.title')}
              testID="today-profile"
              hitSlop={6}
              style={({ pressed }) => pressed && styles.pressed}>
              <Medallion size={short ? 42 : 50} fill={theme.backgroundElement} stroke={theme.gold}>
                <Ionicons name="person" size={20} color={theme.text} />
              </Medallion>
            </Pressable>
          </View>

          <View style={styles.bismillahWrap}>
            <OrnamentDivider color={theme.gold} width={short ? 160 : 200} />
            <Text
              style={[styles.bismillah, short && styles.bismillahShort, { color: theme.goldText }]}
              accessibilityLanguage="ar">
              بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
            </Text>
          </View>

          <View style={[styles.grid, { gap }]}>
            {ROWS.map((row) => (
              <View key={row[0].key} style={[styles.row, { gap }]}>
                {row.map((card) => {
                  const isPractice = card.key === 'practice';
                  const route: Href = isPractice && needsPlan ? '/onboarding' : card.route;
                  const caption = isPractice && needsPlan ? t('today.noPlan') : t(card.captionKey);
                  const badge = isPractice && due > 0 ? `${due} ${t('today.due')}` : null;
                  return (
                    <ArchCard
                      key={card.key}
                      card={card}
                      label={t(card.labelKey)}
                      caption={caption}
                      arabic={isArabic ? null : card.arabic}
                      badge={badge}
                      highlight={isPractice && needsPlan}
                      testID={isPractice && needsPlan ? 'today-create-plan' : card.testID}
                      onPress={() => router.push(route)}
                    />
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </IslamicScreen>
  );
}

interface ArchCardProps {
  card: HomeCard;
  label: string;
  caption: string;
  arabic: string | null;
  badge: string | null;
  highlight: boolean;
  testID: string;
  onPress: () => void;
}

function ArchCard({ card, label, caption, arabic, badge, highlight, testID, onPress }: ArchCardProps) {
  const theme = useTheme();
  const gradId = useSvgId(`arch-${card.key}`);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width, height } = size;
  const m = CARD_METRICS[cardSizeFor(height)];
  // The arch's rise grows with the card height, so the content starts lower in taller cards.
  const contentTop = Math.max(14, Math.round(height * 0.17));

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLayout={(e) => {
        const next = {
          width: Math.round(e.nativeEvent.layout.width),
          height: Math.round(e.nativeEvent.layout.height),
        };
        setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label} — ${caption}${badge ? `, ${badge}` : ''}`}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      {width > 0 && height > 0 ? (
        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={card.jewel} stopOpacity={0.16} />
              <Stop offset="0.55" stopColor={card.jewel} stopOpacity={0.03} />
              <Stop offset="1" stopColor={card.jewel} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path
            d={archPath(width, height, 1)}
            fill={theme.backgroundElement}
            stroke={highlight ? theme.accent : theme.gold}
            strokeWidth={highlight ? 2.2 : 1.4}
          />
          <Path
            d={archPath(width, height, 7)}
            fill={`url(#${gradId})`}
            stroke={theme.gold}
            strokeOpacity={0.45}
            strokeWidth={0.8}
          />
        </Svg>
      ) : null}

      {height > 0 ? (
        <View style={[styles.cardContent, { paddingTop: contentTop }]}>
          <Medallion size={m.medallion} fill={card.jewel} stroke={theme.gold} ring="#FFFFFF">
            <Ionicons name={card.icon} size={m.icon} color="#FFFFFF" />
          </Medallion>
          <Text
            style={[styles.cardLabel, { color: theme.text, fontSize: m.label, lineHeight: m.labelLine }]}
            numberOfLines={1}>
            {label}
          </Text>
          {arabic && m.showArabic ? (
            <Text style={[styles.cardArabic, { color: theme.goldText }]} numberOfLines={1}>
              {arabic}
            </Text>
          ) : null}
          <Text
            style={[styles.cardCaption, { color: theme.textSecondary }]}
            numberOfLines={m.captionLines}>
            {caption}
          </Text>
        </View>
      ) : null}

      {badge ? (
        <View
          style={[
            styles.badge,
            { top: contentTop + Math.round(m.medallion * 0.55), backgroundColor: Jewel.emerald, borderColor: theme.gold },
          ]}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  body: {
    // Fill the screen so the card rows can share the height left under the header.
    flexGrow: 1,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  bodyShort: { paddingTop: Spacing.one, paddingBottom: Spacing.three },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.two,
  },
  headerShort: { paddingTop: Spacing.one },
  brand: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flex: 1 },
  brandGlyph: { transform: [{ rotate: '-30deg' }] },
  brandText: { flex: 1 },
  appName: { fontFamily: IslamicFonts.display, fontSize: 30, lineHeight: 38 },
  appNameShort: { fontSize: 25, lineHeight: 32 },
  appSub: { fontFamily: IslamicFonts.arabic, fontSize: 14, lineHeight: 20, marginTop: -4 },
  appSubShort: { fontSize: 13, lineHeight: 18 },
  bismillahWrap: { alignItems: 'center', gap: 2 },
  bismillah: {
    fontFamily: IslamicFonts.arabic,
    fontSize: 26,
    lineHeight: 48,
    textAlign: 'center',
  },
  bismillahShort: { fontSize: 22, lineHeight: 36 },
  grid: { flex: 1 },
  row: { flex: 1, flexDirection: 'row', minHeight: CARD_MIN_HEIGHT, maxHeight: CARD_MAX_HEIGHT },
  card: { flex: 1 },
  cardPressed: { transform: [{ scale: 0.97 }], opacity: 0.92 },
  cardContent: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
  },
  cardLabel: {
    fontFamily: IslamicFonts.display,
    marginTop: Spacing.one,
    textAlign: 'center',
  },
  cardArabic: { fontFamily: IslamicFonts.arabic, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  cardCaption: { fontSize: 12, lineHeight: 16, textAlign: 'center', marginTop: 2 },
  badge: {
    position: 'absolute',
    right: 10,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: 700 },
  pressed: { opacity: 0.75 },
});
