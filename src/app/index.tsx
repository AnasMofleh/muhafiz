import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState, type ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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

const CARD_HEIGHT = 200;

export default function HomeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const t = useT();
  const isArabic = useSettings((state) => state.language) === 'ar';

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
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <View style={styles.brand}>
              <Medallion size={44} fill={Jewel.emerald} stroke={theme.gold} ring="#FFFFFF">
                <Ionicons name="moon" size={17} color="#FFFFFF" style={styles.brandGlyph} />
              </Medallion>
              <View style={styles.brandText}>
                <Text style={[styles.appName, { color: theme.text }]}>Muhafiz</Text>
                <Text style={[styles.appSub, { color: theme.goldText }]} numberOfLines={1}>
                  مُحافِظ · {t('today.appTagline')}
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
              <Medallion size={50} fill={theme.backgroundElement} stroke={theme.gold}>
                <Ionicons name="person" size={20} color={theme.text} />
              </Medallion>
            </Pressable>
          </View>

          <View style={styles.bismillahWrap}>
            <OrnamentDivider color={theme.gold} width={200} />
            <Text
              style={[styles.bismillah, { color: theme.goldText }]}
              accessibilityLanguage="ar">
              بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
            </Text>
          </View>

          <View style={styles.grid}>
            {CARDS.map((card) => {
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
  const [width, setWidth] = useState(0);

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      accessibilityRole="button"
      accessibilityLabel={`${label} — ${caption}${badge ? `, ${badge}` : ''}`}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      {width > 0 ? (
        <Svg width={width} height={CARD_HEIGHT} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={card.jewel} stopOpacity={0.16} />
              <Stop offset="0.55" stopColor={card.jewel} stopOpacity={0.03} />
              <Stop offset="1" stopColor={card.jewel} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path
            d={archPath(width, CARD_HEIGHT, 1)}
            fill={theme.backgroundElement}
            stroke={highlight ? theme.accent : theme.gold}
            strokeWidth={highlight ? 2.2 : 1.4}
          />
          <Path
            d={archPath(width, CARD_HEIGHT, 7)}
            fill={`url(#${gradId})`}
            stroke={theme.gold}
            strokeOpacity={0.45}
            strokeWidth={0.8}
          />
        </Svg>
      ) : null}

      <View style={styles.cardContent}>
        <Medallion size={58} fill={card.jewel} stroke={theme.gold} ring="#FFFFFF">
          <Ionicons name={card.icon} size={22} color="#FFFFFF" />
        </Medallion>
        <Text style={[styles.cardLabel, { color: theme.text }]} numberOfLines={1}>
          {label}
        </Text>
        {arabic ? (
          <Text style={[styles.cardArabic, { color: theme.goldText }]} numberOfLines={1}>
            {arabic}
          </Text>
        ) : null}
        <Text style={[styles.cardCaption, { color: theme.textSecondary }]} numberOfLines={2}>
          {caption}
        </Text>
      </View>

      {badge ? (
        <View style={[styles.badge, { backgroundColor: Jewel.emerald, borderColor: theme.gold }]}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  body: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.five,
    gap: Spacing.three,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.two,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flex: 1 },
  brandGlyph: { transform: [{ rotate: '-30deg' }] },
  brandText: { flex: 1 },
  appName: { fontFamily: IslamicFonts.display, fontSize: 30, lineHeight: 38 },
  appSub: { fontFamily: IslamicFonts.arabic, fontSize: 14, lineHeight: 20, marginTop: -4 },
  bismillahWrap: { alignItems: 'center', gap: 2 },
  bismillah: {
    fontFamily: IslamicFonts.arabic,
    fontSize: 26,
    lineHeight: 48,
    textAlign: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, justifyContent: 'space-between' },
  card: { flexBasis: '46%', flexGrow: 1, height: CARD_HEIGHT },
  cardPressed: { transform: [{ scale: 0.97 }], opacity: 0.92 },
  cardContent: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 34,
    paddingHorizontal: Spacing.three,
  },
  cardLabel: {
    fontFamily: IslamicFonts.display,
    fontSize: 19,
    lineHeight: 26,
    marginTop: Spacing.two,
    textAlign: 'center',
  },
  cardArabic: { fontFamily: IslamicFonts.arabic, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  cardCaption: { fontSize: 12, lineHeight: 16, textAlign: 'center', marginTop: 2 },
  badge: {
    position: 'absolute',
    top: 80,
    right: 10,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: 700 },
  pressed: { opacity: 0.75 },
});
