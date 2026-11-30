import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView, type IconName } from '@/components/icon';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiveNow } from '@/components/live-now';
import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { CONTENT_CATEGORIES } from '@/constants/categories';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import { compactCount, timeAgo } from '@/lib/time';
import type { FeedItem, FeedPage } from '@/lib/types';

// The web header's wordmark, and a copy with the word in white for dark mode.
const LOGO = require('@/../assets/images/nalar-logo.png');
const LOGO_DARK = require('@/../assets/images/nalar-logo-dark.png');

const ALL = 'All';
const CATEGORIES = [ALL, ...CONTENT_CATEGORIES];

const fetchPage = (page: number, category: string) =>
  api.get<FeedPage>(
    category === ALL
      ? `/api/v1/feed?page=${page}`
      : `/api/v1/feed?page=${page}&category=${encodeURIComponent(category)}`,
  );
const playable = (items: FeedItem[]) => items.filter((item) => item.type === 'media');
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

export default function Home() {
  const theme = useTheme();
  const scheme = useColorScheme();
  const [category, setCategory] = useState(ALL);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  // Bumped by pull to refresh, so the Live now row reloads with the feed.
  const [liveKey, setLiveKey] = useState(0);
  // Each first-page load takes a ticket; an answer for an older one (a
  // category tapped past) is dropped instead of replacing the newer feed.
  const ticket = useRef(0);

  const showFirstPage = useCallback((result: FeedPage) => {
    setItems(playable(result.data));
    setPage(result.current_page);
    setLastPage(result.last_page);
    setError('');
  }, []);

  useEffect(() => {
    let cancelled = false;
    const mine = ++ticket.current;
    const current = () => !cancelled && mine === ticket.current;
    fetchPage(1, ALL)
      .then((result) => current() && showFirstPage(result))
      .catch((e) => current() && setError(messageOf(e)))
      .finally(() => current() && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [showFirstPage]);

  async function reload(setBusy: (busy: boolean) => void, chosen = category) {
    const mine = ++ticket.current;
    setBusy(true);
    try {
      const result = await fetchPage(1, chosen);
      if (mine === ticket.current) showFirstPage(result);
    } catch (e) {
      if (mine === ticket.current) setError(messageOf(e));
    } finally {
      if (mine === ticket.current) setBusy(false);
    }
  }

  function choose(next: string) {
    if (next === category) return;
    setCategory(next);
    setItems([]);
    setError('');
    reload(setLoading, next);
  }

  async function loadMore() {
    if (loadingMore || loading || page >= lastPage) return;
    const mine = ticket.current;
    setLoadingMore(true);
    try {
      const result = await fetchPage(page + 1, category);
      if (mine !== ticket.current) return;
      setItems((current) => [...current, ...playable(result.data)]);
      setPage(result.current_page);
      setLastPage(result.last_page);
    } catch {
      // The rows already shown stay; scrolling again retries.
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: theme.background }]}>
      {/* The web header's layout: the wordmark on the left, the actions as plain icons on the right. */}
      <View style={styles.header}>
        <Image
          source={scheme === 'dark' ? LOGO_DARK : LOGO}
          style={styles.logo}
          contentFit="contain"
          accessible
          accessibilityRole="image"
          accessibilityLabel="Nalar"
        />
        <View style={styles.actions}>
          <HeaderIcon label="Upload" symbol="plus.square" onPress={() => router.push('/upload')} />
          <HeaderIcon label="Search" symbol="magnifyingglass" onPress={() => router.push('/search')} />
        </View>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipBar}
        contentContainerStyle={styles.chips}>
        {CATEGORIES.map((name) => {
          const selected = name === category;
          return (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={name}
              accessibilityState={{ selected }}
              onPress={() => choose(name)}
              hitSlop={{ top: 4, bottom: 4 }}
              style={({ pressed }) => [
                styles.chip,
                { backgroundColor: selected ? theme.primary : theme.backgroundElement },
                pressed && { opacity: 0.7 },
              ]}>
              <ThemedText type="smallBold" style={{ color: selected ? '#fff' : theme.text }}>
                {name}
              </ThemedText>
            </Pressable>
          );
        })}
      </ScrollView>
      <FlatList
        testID="feed"
        data={items}
        keyExtractor={(item) => `${item.type}-${item.id}`}
        renderItem={({ item }) => <FeedCard item={item} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setLiveKey((key) => key + 1);
              reload(setRefreshing);
            }}
          />
        }
        ListHeaderComponent={<LiveNow refreshKey={liveKey} />}
        contentContainerStyle={styles.content}
        ListFooterComponent={loadingMore ? <ActivityIndicator /> : undefined}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator />
          ) : error ? (
            <View style={styles.message}>
              <ErrorText>{error}</ErrorText>
              <Button label="Try again" busy={loading} onPress={() => reload(setLoading)} />
            </View>
          ) : (
            <ThemedText themeColor="textSecondary">
              {category === ALL
                ? 'Nothing here yet. Videos from creators on Nalar will show up here.'
                : `No ${category} videos yet. Try another category.`}
            </ThemedText>
          )
        }
      />
    </SafeAreaView>
  );
}

function HeaderIcon({ label, symbol, onPress }: { label: string; symbol: IconName; onPress: () => void }) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && { backgroundColor: theme.backgroundElement }]}>
      <SymbolView name={symbol} tintColor={theme.text} size={22} />
    </Pressable>
  );
}

function FeedCard({ item }: { item: FeedItem }) {
  const theme = useTheme();
  const title = item.title ?? 'Untitled video';
  const views = item.views ?? 0;
  // As YouTube lists a video: who made it, how many watched, how long ago.
  const meta = [
    item.creator?.name,
    `${compactCount(views)} ${views === 1 ? 'view' : 'views'}`,
    timeAgo(item.created_at),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={() => router.push({ pathname: '/watch/[id]', params: { id: String(item.id) } })}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}>
      <View style={[styles.thumb, { backgroundColor: theme.backgroundElement }]}>
        {item.thumbnail_url ? (
          <Image source={item.thumbnail_url} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : null}
        {item.requires_payment ? (
          <View style={[styles.badge, { backgroundColor: theme.primary }]}>
            <ThemedText type="smallBold" style={styles.badgeText}>
              Premium
            </ThemedText>
          </View>
        ) : null}
      </View>
      <ThemedText type="smallBold" numberOfLines={2}>
        {title}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {meta}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.four },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
  },
  // The wordmark is 817 by 174.
  logo: { height: 24, width: 24 * (817 / 174) },
  actions: { flexDirection: 'row', alignItems: 'center' },
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  // Stays put above the feed, like the web's pill bar.
  chipBar: { flexGrow: 0 },
  chips: { gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  chip: { minHeight: 36, borderRadius: 8, paddingHorizontal: Spacing.three, justifyContent: 'center' },
  message: { gap: Spacing.three },
  card: { gap: Spacing.one },
  thumb: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12, overflow: 'hidden' },
  badge: { position: 'absolute', top: Spacing.two, left: Spacing.two, borderRadius: 6, paddingHorizontal: Spacing.two },
  badgeText: { color: '#fff' },
});
