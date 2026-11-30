import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { watchLiveStreams, type RealtimeConfig } from '@/lib/realtime';
import { api, useSession } from '@/lib/session';

export type LiveStream = {
  id: number;
  public_id?: string | null;
  title: string;
  thumbnail_url?: string | null;
  thumbnail_token?: string | null;
  creator: { id: number; name: string };
};

/** image.mux.com refuses a signed playback id's frame without its own token (STREAM-36). */
export function thumbnailFor(stream: LiveStream): string | null {
  if (!stream.thumbnail_url) return null;
  if (!stream.thumbnail_token) return stream.thumbnail_url;
  const joiner = stream.thumbnail_url.includes('?') ? '&' : '?';
  return `${stream.thumbnail_url}${joiner}token=${stream.thumbnail_token}`;
}

// With no realtime on the server, how often Home and the list look for new streams.
export const LIVE_POLL_MS = 30_000;

const fetchLive = () =>
  api
    .get<{ streams: { data: LiveStream[] } }>('/api/v1/streams/discover?status=live&per_page=10')
    .then((result) => result?.streams?.data ?? []);

/**
 * The web feed's Live Now row (LiveStreamsSlider.vue) for the top of Home:
 * who is live right now, kept current as streams start and end. It is absent
 * when nobody is live, and a failed load leaves the feed as it was.
 */
export function LiveNow({ refreshKey = 0 }: { refreshKey?: number }) {
  const theme = useTheme();
  const { launch } = useSession();
  const realtime = launch?.route === 'home' ? (launch.config.realtime as RealtimeConfig | undefined) : undefined;
  const [streams, setStreams] = useState<LiveStream[]>([]);

  // The row is a bonus on top of the feed, so a failed load is dropped; the
  // next nudge or refresh tries again.
  useEffect(() => {
    let cancelled = false;
    fetchLive()
      .then((live) => !cancelled && setStreams(live))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  useEffect(() => {
    const refresh = () => {
      fetchLive()
        .then(setStreams)
        .catch(() => {});
    };
    const stop = watchLiveStreams(realtime, refresh);
    // Without realtime, nothing says a stream started: look again now and then.
    const timer = stop ? null : setInterval(refresh, LIVE_POLL_MS);
    return () => {
      stop?.();
      if (timer) clearInterval(timer);
    };
  }, [realtime]);

  if (!streams.length) return null;

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <ThemedText type="smallBold" accessibilityRole="header">
          Live now
        </ThemedText>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="See all live streams"
          hitSlop={8}
          onPress={() => router.push('/streams')}
          style={({ pressed }) => pressed && { opacity: 0.6 }}>
          <ThemedText type="small" style={{ color: theme.primary }}>
            See all
          </ThemedText>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {streams.map((stream) => {
          const thumbnail = thumbnailFor(stream);
          return (
            <Pressable
              key={stream.id}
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
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  row: { gap: Spacing.three },
  card: { width: 220, gap: Spacing.half },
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
