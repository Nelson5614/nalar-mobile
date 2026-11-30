import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

type SavedItem = {
  type: 'spark' | 'video';
  public_id: string;
  title: string | null;
  thumbnail_url: string | null;
  thumbnail_token: string | null;
  requires_payment: boolean;
  creator: { public_id: string | null; name: string; profile_photo_url: string | null };
  saved_at: string;
};

type Page = { data: SavedItem[]; meta: { current_page: number; last_page: number } };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/** A paid video's frame needs its signed token, as image.mux.com requires. */
function thumbnailOf(item: SavedItem): string | null {
  if (!item.thumbnail_url) return null;
  if (!item.thumbnail_token) return item.thumbnail_url;
  return `${item.thumbnail_url}${item.thumbnail_url.includes('?') ? '&' : '?'}token=${item.thumbnail_token}`;
}

/**
 * Saved Sparks and videos in one list, newest first (SAVE-01). A video opens
 * on its Watch screen, a Spark on its own; both by public id.
 */
export default function Saved() {
  const theme = useTheme();
  const [items, setItems] = useState<SavedItem[]>([]);
  const [page, setPage] = useState(1);
  const [last, setLast] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(
    () =>
      api
        .get<Page>('/api/v1/saved?page=1')
        .then((result) => {
          setError('');
          setItems(result.data ?? []);
          setPage(result.meta?.current_page ?? 1);
          setLast(result.meta?.last_page ?? 1);
        })
        .catch((e) => setError(messageOf(e)))
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    reload();
  }, [reload]);

  function loadMore() {
    if (loading || loadingMore || page >= last) return;
    setLoadingMore(true);
    return (
      api
        .get<Page>(`/api/v1/saved?page=${page + 1}`)
        .then((result) => {
          setItems((current) => {
            const seen = new Set(current.map((i) => `${i.type}:${i.public_id}`));
            return [...current, ...(result.data ?? []).filter((i) => !seen.has(`${i.type}:${i.public_id}`))];
          });
          setPage(result.meta?.current_page ?? page + 1);
          setLast(result.meta?.last_page ?? last);
        })
        // A missed page is tried again on the next scroll to the end.
        .catch(() => {})
        .finally(() => setLoadingMore(false))
    );
  }

  function open(item: SavedItem) {
    router.push(
      item.type === 'video'
        ? { pathname: '/watch/[id]', params: { id: item.public_id } }
        : { pathname: '/spark/[id]', params: { id: item.public_id } },
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Saved', headerBackTitle: 'Me' }} />
      <FlatList
        testID="saved-list"
        contentInsetAdjustmentBehavior="automatic"
        data={items}
        keyExtractor={(item) => `${item.type}:${item.public_id}`}
        contentContainerStyle={styles.content}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        ListFooterComponent={loadingMore ? <ActivityIndicator /> : undefined}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator />
          ) : error ? (
            <View style={styles.message}>
              <ErrorText>{error}</ErrorText>
              <Button
                label="Try again"
                onPress={() => {
                  setLoading(true);
                  reload();
                }}
              />
            </View>
          ) : (
            <ThemedText themeColor="textSecondary">
              Nothing saved yet. Tap Save on a Spark or a video to keep it here.
            </ThemedText>
          )
        }
        renderItem={({ item }) => {
          const thumbnail = thumbnailOf(item);
          const kind = item.type === 'video' ? 'Video' : 'Spark';
          const title = item.title || kind;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${title}, ${item.type === 'video' ? 'video' : 'Spark'} by ${item.creator.name}`}
              onPress={() => open(item)}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
              <View style={[styles.thumb, { backgroundColor: theme.backgroundElement }]}>
                {thumbnail ? <Image source={thumbnail} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
              </View>
              <View style={styles.text}>
                <ThemedText type="smallBold" numberOfLines={2}>
                  {title}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                  {`${kind} · ${item.creator.name}`}
                </ThemedText>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.three },
  message: { gap: Spacing.two },
  row: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center' },
  thumb: { width: 128, aspectRatio: 16 / 9, borderRadius: 8, overflow: 'hidden' },
  text: { flex: 1, gap: Spacing.half },
});
