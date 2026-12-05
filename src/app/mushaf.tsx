import { useRouter } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HeaderButton, IslamicScreen, ScreenHeader } from '@/components/islamic/screen';
import { ThemedText } from '@/components/themed-text';
import { Brand, Spacing } from '@/constants/theme';
import { getIndex } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/lib/i18n';

export default function MushafScreen() {
  const theme = useTheme();
  const router = useRouter();
  const t = useT();
  const index = getIndex();

  return (
    <IslamicScreen>
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        <ScreenHeader
          title={t('mushaf.title')}
          subtitle={t('mushaf.listSubtitle', { ayahs: index.ayahCount })}
          backTestID="mushaf-back"
          right={
            <HeaderButton icon="settings-outline" label={t('common.settings')} onPress={() => router.push('/settings')} />
          }
        />

        <FlatList
          data={index.surahs}
          keyExtractor={(s) => String(s.number)}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <Pressable
              testID={`surah-${item.number}`}
              onPress={() => router.push({ pathname: '/surah/[id]', params: { id: String(item.number) } })}
              accessibilityRole="button"
              accessibilityLabel={`Surah ${item.englishName}, ${item.ayahCount} ayahs`}
              style={({ pressed }) => [
                styles.row,
                { backgroundColor: theme.backgroundElement },
                pressed && { backgroundColor: theme.backgroundSelected },
              ]}>
              <View style={styles.medallion}>
                <ThemedText style={styles.medallionText}>{item.number}</ThemedText>
              </View>
              <View style={styles.rowText}>
                <ThemedText style={styles.arabicName}>{item.name}</ThemedText>
                <ThemedText style={styles.englishName} themeColor="textSecondary">
                  {item.englishName} · {item.englishNameTranslation}
                </ThemedText>
              </View>
              <View style={styles.rowMeta}>
                <ThemedText style={styles.ayahCount} themeColor="textSecondary">
                  {item.ayahCount}
                </ThemedText>
                <ThemedText style={styles.ayahLabel} themeColor="textSecondary">
                  {item.revelationType === 'Meccan' ? 'Meccan' : 'Medinan'}
                </ThemedText>
              </View>
            </Pressable>
          )}
        />
      </SafeAreaView>
    </IslamicScreen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1 },
  list: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.six, gap: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  medallion: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.emerald,
  },
  medallionText: { color: '#fff', fontSize: 15, fontWeight: 700 },
  rowText: { flex: 1 },
  arabicName: { fontSize: 20, fontFamily: 'Amiri', textAlign: 'right', lineHeight: 28 },
  englishName: { fontSize: 13, marginTop: 1 },
  rowMeta: { alignItems: 'flex-end', gap: 2 },
  ayahCount: { fontSize: 14, fontWeight: 700 },
  ayahLabel: { fontSize: 11 },
});
