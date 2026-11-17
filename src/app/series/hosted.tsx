import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { VideoPicker } from '@/components/video-picker';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import type { HostedSeries } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// The web manage modal for one series: its videos in order, adding more,
// and deleting it. Drag to sort becomes up and down, which works with one
// thumb and with VoiceOver.
export default function HostedSeriesScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [series, setSeries] = useState<HostedSeries | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await api.get<{ data: HostedSeries }>(`/api/v1/series/${id}`);
      setSeries(response.data);
      setError('');
    } catch (e) {
      setError(messageOf(e));
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const media = series?.media ?? [];

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      await load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  function move(index: number, by: -1 | 1) {
    const order = media.map((item) => item.id);
    [order[index], order[index + by]] = [order[index + by], order[index]];
    setSeries((current) =>
      current ? { ...current, media: order.map((mid) => media.find((m) => m.id === mid)!) } : current,
    );
    run(() => api.patch(`/api/v1/series/${id}/media/order`, { media_ids: order }));
  }

  function confirmDelete() {
    Alert.alert(
      'Delete this series?',
      'Fans who already unlocked it keep their access; this only removes the bundle listing.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.delete(`/api/v1/series/${id}`);
              router.back();
            } catch (e) {
              setError(messageOf(e));
            }
          },
        },
      ],
    );
  }

  const action = (
    label: string,
    text: string,
    onPress: () => void,
    color: string = theme.primary,
    disabled = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      disabled={busy || disabled}
      onPress={onPress}>
      <ThemedText type="smallBold" style={{ color, opacity: disabled ? 0.3 : 1 }}>
        {text}
      </ThemedText>
    </Pressable>
  );

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: series?.title ?? 'Series', headerBackTitle: 'Series' }} />

      {error ? <ErrorText>{error}</ErrorText> : null}
      {!series && !error ? <ActivityIndicator /> : null}

      {series ? (
        <>
          <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold">Videos in this series</ThemedText>
            {media.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                No videos yet.
              </ThemedText>
            ) : null}
            {media.map((item, index) => {
              const title = item.title || 'Untitled video';

              return (
                <View key={item.id} style={[styles.row, { borderColor: theme.backgroundElement }]}>
                  <ThemedText type="small" themeColor="textSecondary">{`${index + 1}.`}</ThemedText>
                  <ThemedText style={styles.grow} numberOfLines={2}>
                    {title}
                  </ThemedText>
                  {action(`Move ${title} up`, '↑', () => move(index, -1), theme.primary, index === 0)}
                  {action(`Move ${title} down`, '↓', () => move(index, 1), theme.primary, index === media.length - 1)}
                  {action(
                    `Remove ${title}`,
                    'Remove',
                    () => run(() => api.delete(`/api/v1/series/${id}/media/${item.id}`)),
                    theme.danger,
                  )}
                </View>
              );
            })}
          </View>

          <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold">Add more videos</ThemedText>
            <VideoPicker
              mode="add"
              exclude={media.map((item) => item.id)}
              onAdd={(mediaId) => run(() => api.post(`/api/v1/series/${id}/media`, { media_id: mediaId }))}
            />
            <Button label="Upload a new video" variant="secondary" onPress={() => router.push('/upload')} />
          </View>

          <Button
            label="Edit details"
            variant="secondary"
            onPress={() => router.push({ pathname: '/series/edit', params: { id: String(series.id) } })}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete series"
            onPress={confirmDelete}
            style={styles.delete}>
            <ThemedText type="smallBold" style={{ color: theme.danger }}>
              Delete series
            </ThemedText>
          </Pressable>
        </>
      ) : null}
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
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    borderTopWidth: 1,
  },
  grow: { flex: 1 },
  delete: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
