import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { LIVE_POLL_MS, thumbnailFor, type LiveStream } from '@/components/live-now';
import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { watchLiveStreams, type RealtimeConfig } from '@/lib/realtime';
import { api, useSession } from '@/lib/session';

const PER_PAGE = 20;

type Page = { streams: { data: LiveStream[]; current_page: number; last_page: number } };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const fetchPage = (page: number) =>
  api.get<Page>(`/api/v1/streams/discover?status=live&per_page=${PER_PAGE}&page=${page}`).then((r) => ({
    streams: r?.streams?.data ?? [],
    page: r?.streams?.current_page ?? page,
    last: r?.streams?.last_page ?? page,
  }));

/**
 * Everyone live right now, as on the web's Discover page: the Live now row on
 * Home shows the first few, and this is the rest, a page at a time. A stream
 * starting or ending anywhere reloads the first page.
 */
export default function LiveStreams() {
  const theme = useTheme();
  const { launch } = useSession();
  const realtime = launch?.route === 'home' ? (launch.config.realtime as RealtimeConfig | undefined) : undefined;
  const [streams, setStreams] = useState<LiveStream[]>([]);
  const [page, setPage] = useState(1);
  const [last, setLast] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    return fetchPage(1)
      .then((result) => {
        setError('');
        setStreams(result.streams);
        setPage(result.page);
        setLast(result.last);
      })
      .catch((e) => setError(messageOf(e)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    const stop = watchLiveStreams(realtime, () => {
      reload();
    });
    // Without realtime, nothing says a stream started: look again now and then.
    const timer = stop ? null : setInterval(reload, LIVE_POLL_MS);
    return () => {
      stop?.();
      if (timer) clearInterval(timer);
    };
  }, [realtime, reload]);

  function loadMore() {
    if (loadingMore || loading || page >= last) return;
    setLoadingMore(true);
    return (
      fetchPage(page + 1)
        .then((result) => {
          setStreams((current) => {
            const seen = new Set(current.map((s) => s.id));
            return [...current, ...result.streams.filter((s) => !seen.has(s.id))];
          });
          setPage(result.page);
          setLast(result.last);
        })
        // A missed page is tried again on the next scroll to the end.
        .catch(() => {})
        .finally(() => setLoadingMore(false))
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Live now', headerBackTitle: 'Home' }} />
      <FlatList
        testID="live-streams"
        contentInsetAdjustmentBehavior="automatic"
        data={streams}
        keyExtractor={(s) => String(s.id)}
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
            <ThemedText themeColor="textSecondary">Nobody is live right now. Check back soon.</ThemedText>
          )
        }
        renderItem={({ item: stream }) => {
          const thumbnail = thumbnailFor(stream);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${stream.title}, live now with ${stream.creator.name}`}
              onPress={() =>
                router.push({ pathname: '/stream/[id]', params: { id: stream.public_id ?? String(stream.id) } })
              }
              style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}>
              <View style={[styles.thumb, { backgroundColor: theme.backgroundElement }]}>
                {thumbnail ? <Image source={thumbnail} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                <View style={styles.badge}>
                  <ThemedText type="smallBold" style={styles.badgeText}>
                    LIVE
                  </ThemedText>
                </View>
              </View>
              <ThemedText type="smallBold" numberOfLines={1}>
                {stream.title}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {stream.creator.name}
              </ThemedText>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.four },
  message: { gap: Spacing.two },
  card: { gap: Spacing.half },
  thumb: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12, overflow: 'hidden' },
  badge: {
    position: 'absolute',
    top: Spacing.two,
    left: Spacing.two,
    borderRadius: 6,
    paddingHorizontal: Spacing.two,
    backgroundColor: '#dc2626',
  },
  badgeText: { color: '#fff' },
});
