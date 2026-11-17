import { Image } from 'expo-image';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api, useSession } from '@/lib/session';
import type { HostedSeries } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const meta = (series: HostedSeries) => {
  const count = series.media_count ?? series.media?.length ?? 0;
  const videos = `${count} ${count === 1 ? 'video' : 'videos'}`;

  return series.is_premium ? `${videos} · ${series.bundle_price_credits ?? 0} credits` : `${videos} · Free`;
};

// The web Creator Studio's Series tab (SeriesManager.vue).
export default function ManageSeries() {
  const theme = useTheme();
  const { launch } = useSession();
  const meId = launch?.route === 'home' ? launch.me.id : null;
  const [list, setList] = useState<HostedSeries[] | null>(null);
  const [error, setError] = useState('');

  useFocusEffect(
    useCallback(() => {
      if (meId === null) return;
      let cancelled = false;
      api
        .get<{ data: HostedSeries[] }>(`/api/v1/series?user_id=${meId}`)
        .then((response) => {
          if (cancelled) return;
          setList(response.data ?? []);
          setError('');
        })
        .catch((e) => !cancelled && setError(messageOf(e)));

      return () => {
        cancelled = true;
      };
    }, [meId]),
  );

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Series', headerBackTitle: 'Studio' }} />

      <ThemedText themeColor="textSecondary">Group your videos into series viewers watch in order.</ThemedText>
      <Button label="New series" onPress={() => router.push('/series/edit')} />

      {error ? <ErrorText>{error}</ErrorText> : null}
      {list === null && !error ? <ActivityIndicator /> : null}
      {list?.length === 0 ? (
        <ThemedText themeColor="textSecondary" style={styles.centre}>
          No series yet. Make one from videos you have posted.
        </ThemedText>
      ) : null}

      {list?.map((series) => (
        <Pressable
          key={series.id}
          accessibilityRole="button"
          accessibilityLabel={`Manage ${series.title}`}
          onPress={() => router.push({ pathname: '/series/hosted', params: { id: String(series.id) } })}
          style={({ pressed }) => [styles.row, { borderColor: theme.backgroundElement }, pressed && { opacity: 0.8 }]}>
          <View style={[styles.thumb, { backgroundColor: theme.backgroundElement }]}>
            {series.cover_url ? (
              <Image source={{ uri: series.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : null}
          </View>
          <View style={styles.grow}>
            <ThemedText type="smallBold" numberOfLines={2}>
              {series.title}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {meta(series)}
            </ThemedText>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  centre: { textAlign: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: 12,
    padding: Spacing.two,
  },
  thumb: { width: 96, aspectRatio: 16 / 9, borderRadius: 8, overflow: 'hidden' },
  grow: { flex: 1, gap: 2 },
});
