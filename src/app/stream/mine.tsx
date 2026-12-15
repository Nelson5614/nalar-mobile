import { Image } from 'expo-image';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { SymbolView, type IconName } from '@/components/icon';
import { thumbnailFor } from '@/components/live-now';
import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

type OwnStream = {
  id: number;
  public_id?: string | null;
  title: string;
  status: 'created' | 'live' | 'ended';
  thumbnail_url?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  scheduled_start_time?: string | null;
  total_views?: number | null;
  recording_duration_seconds?: number | null;
  reactions_count?: number | null;
  is_premium?: boolean;
  credit_cost?: number | null;
  access_level?: string | null;
};

type Page = { data?: OwnStream[]; current_page?: number; last_page?: number };
type Groups = { live: OwnStream[]; upcoming: OwnStream[]; past: OwnStream[]; pastPage: number; pastLast: number };
type Tab = 'live' | 'upcoming' | 'past';

const BASE = '/api/v1/creator/streams';
const LIVE_RED = '#DC2626';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const date = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null;

const when = (value?: string | null) =>
  value
    ? new Date(value).toLocaleString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;

/** "Live for 2h 5m" while it is the same day, then the date it started. */
function liveFor(startedAt?: string | null): string {
  if (!startedAt) return 'Live now';
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 60000));
  if (minutes >= 24 * 60) return `Live since ${date(startedAt)}`;
  if (minutes < 60) return `Live for ${minutes}m`;
  return `Live for ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function duration(seconds?: number | null): string | null {
  if (!seconds) return null;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function access(stream: OwnStream): string {
  if (stream.access_level === 'subscribers_only') return 'Subscribers';
  if (stream.is_premium) return `${stream.credit_cost ?? 0} credits`;
  return 'Free';
}

const views = (count?: number | null) => `${count ?? 0} ${count === 1 ? 'view' : 'views'}`;
const reactionsOf = (count?: number | null) => `${count ?? 0} ${count === 1 ? 'reaction' : 'reactions'}`;

const pastPage = (page: number) => api.get<Page>(`${BASE}?status=ended&page=${page}`);

async function load(): Promise<Groups> {
  const [live, upcoming, past] = await Promise.all([
    api.get<Page>(`${BASE}?status=live`),
    api.get<Page>(`${BASE}?status=created`),
    pastPage(1),
  ]);
  return {
    live: live?.data ?? [],
    upcoming: upcoming?.data ?? [],
    past: past?.data ?? [],
    pastPage: past?.current_page ?? 1,
    pastLast: past?.last_page ?? 1,
  };
}

const firstWithStreams = (groups: Groups): Tab =>
  groups.live.length ? 'live' : groups.upcoming.length ? 'upcoming' : groups.past.length ? 'past' : 'live';

const TABS: { key: Tab; label: string; empty: string; icon: IconName }[] = [
  { key: 'live', label: 'Live', empty: 'Nothing is live right now.', icon: 'dot.radiowaves.left.and.right' },
  { key: 'upcoming', label: 'Upcoming', empty: 'No streams waiting to start.', icon: 'calendar' },
  { key: 'past', label: 'Past', empty: 'Streams you finish show up here.', icon: 'play.rectangle' },
];

function Thumb({ stream, style, children }: { stream: OwnStream; style: object; children?: ReactNode }) {
  const theme = useTheme();
  const source = thumbnailFor({ ...stream, creator: { id: 0, name: '' } });
  return (
    <View style={[styles.thumbBase, { backgroundColor: theme.backgroundElement }, style]}>
      {source ? (
        <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <SymbolView name="video.fill" size={28} tintColor={theme.textSecondary} />
      )}
      {children}
    </View>
  );
}

type CardProps = { stream: OwnStream; busy: boolean; onOpen: () => void };

function LiveCard({ stream, busy, onOpen, onEnd }: CardProps & { onEnd: () => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Details for ${stream.title}`}
        onPress={onOpen}
        style={({ pressed }) => pressed && { opacity: 0.85 }}>
        <Thumb stream={stream} style={styles.wideThumb}>
          <View style={styles.liveBadge}>
            <View style={styles.liveDot} />
            <ThemedText type="smallBold" style={styles.onDark}>
              LIVE
            </ThemedText>
          </View>
          <View style={styles.overlayBottom}>
            <ThemedText type="small" style={styles.onDark}>
              {liveFor(stream.started_at)}
            </ThemedText>
          </View>
        </Thumb>
      </Pressable>
      <View style={styles.cardBody}>
        <ThemedText type="smallBold" style={styles.cardTitle} numberOfLines={2}>
          {stream.title}
        </ThemedText>
        <Meta
          icon="eye"
          text={`${views(stream.total_views)} · ${reactionsOf(stream.reactions_count)} · ${access(stream)}`}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`End ${stream.title}`}
          accessibilityState={{ busy: busy }}
          disabled={busy}
          onPress={onEnd}
          style={({ pressed }) => [styles.danger, { backgroundColor: theme.danger }, pressed && { opacity: 0.8 }]}>
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <ThemedText type="smallBold" style={styles.onDark}>
              End stream
            </ThemedText>
          )}
        </Pressable>
      </View>
    </View>
  );
}

function UpcomingCard({ stream, busy, onOpen, onCancel }: CardProps & { onCancel: () => void }) {
  const theme = useTheme();
  const planned = stream.scheduled_start_time ? new Date(stream.scheduled_start_time) : null;
  return (
    <View style={[styles.card, styles.cardBody, { backgroundColor: theme.backgroundElement }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Details for ${stream.title}`}
        onPress={onOpen}
        style={({ pressed }) => [styles.upcomingTop, pressed && { opacity: 0.8 }]}>
        <View style={[styles.dateTile, { backgroundColor: theme.background }]}>
          {planned ? (
            <>
              <ThemedText type="small" themeColor="primary" style={styles.dateMonth}>
                {planned.toLocaleDateString(undefined, { month: 'short' }).toUpperCase()}
              </ThemedText>
              <ThemedText type="subtitle" style={styles.dateDay}>
                {planned.getDate()}
              </ThemedText>
            </>
          ) : (
            <SymbolView name="calendar" size={22} tintColor={theme.primary} />
          )}
        </View>
        <View style={styles.grow}>
          <ThemedText type="smallBold" style={styles.cardTitle} numberOfLines={2}>
            {stream.title}
          </ThemedText>
          <Meta icon="clock" text={planned ? when(stream.scheduled_start_time)! : 'Ready whenever you are'} />
          <Chip text={access(stream)} />
        </View>
      </Pressable>
      <View style={styles.buttonRow}>
        <View style={styles.grow}>
          <Button
            label="Go live"
            accessibilityLabel={`Go live with ${stream.title}`}
            onPress={() =>
              router.push({ pathname: '/stream/broadcast', params: { id: String(stream.id), title: stream.title } })
            }
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Cancel ${stream.title}`}
          accessibilityState={{ busy: busy }}
          disabled={busy}
          onPress={onCancel}
          style={({ pressed }) => [styles.outline, { borderColor: theme.danger }, pressed && { opacity: 0.7 }]}>
          {busy ? (
            <ActivityIndicator color={theme.danger} />
          ) : (
            <ThemedText type="smallBold" style={{ color: theme.danger }}>
              Cancel
            </ThemedText>
          )}
        </Pressable>
      </View>
    </View>
  );
}

function PastRow({ stream, busy, onOpen, onDelete }: CardProps & { onDelete: () => void }) {
  const theme = useTheme();
  const length = duration(stream.recording_duration_seconds);
  return (
    <View style={styles.pastRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Details for ${stream.title}`}
        onPress={onOpen}
        style={({ pressed }) => [styles.pastMain, pressed && { opacity: 0.8 }]}>
        <Thumb stream={stream} style={styles.smallThumb}>
          {length ? (
            <View style={styles.durationBadge}>
              <ThemedText type="small" style={[styles.onDark, styles.tiny]}>
                {length}
              </ThemedText>
            </View>
          ) : null}
        </Thumb>
        <View style={styles.grow}>
          <ThemedText type="smallBold" numberOfLines={2}>
            {stream.title}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {[
              date(stream.ended_at ?? stream.started_at),
              views(stream.total_views),
              reactionsOf(stream.reactions_count),
            ]
              .filter(Boolean)
              .join(' · ')}
          </ThemedText>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Delete ${stream.title}`}
        disabled={busy}
        hitSlop={8}
        onPress={onDelete}
        style={({ pressed }) => [
          styles.iconButton,
          { backgroundColor: theme.backgroundElement },
          pressed && { opacity: 0.6 },
        ]}>
        {busy ? (
          <ActivityIndicator color={theme.textSecondary} />
        ) : (
          <SymbolView name="trash" size={18} tintColor={theme.textSecondary} />
        )}
      </Pressable>
    </View>
  );
}

function Meta({ icon, text }: { icon: IconName; text: string }) {
  const theme = useTheme();
  return (
    <View style={styles.meta}>
      <SymbolView name={icon} size={14} tintColor={theme.textSecondary} />
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.grow}>
        {text}
      </ThemedText>
    </View>
  );
}

function Chip({ text }: { text: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: theme.background }]}>
      <ThemedText type="small" themeColor="primary" style={styles.tiny}>
        {text}
      </ThemedText>
    </View>
  );
}

/**
 * The web Creator Studio's Streams tab: what is live, what is set up and not
 * started, and past streams. A stream left LIVE after the app closed can be
 * ended here, not only from the camera screen that started it.
 */
export default function MyStreams() {
  const theme = useTheme();
  const [groups, setGroups] = useState<Groups | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const reload = useCallback(
    () =>
      load()
        .then((next) => {
          setGroups(next);
          // The first load opens on the tab that has something; later ones
          // keep the creator where they are.
          setTab((current) => current ?? firstWithStreams(next));
          setError('');
        })
        .catch((e) => setError(messageOf(e))),
    [],
  );

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  async function run(stream: OwnStream, request: () => Promise<unknown>, onRefusal?: (e: ApiError) => boolean) {
    setBusy(stream.id);
    setError('');
    try {
      await request();
      await reload();
    } catch (e) {
      if (!(e instanceof ApiError && onRefusal?.(e))) setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  }

  function end(stream: OwnStream) {
    Alert.alert('End this stream?', 'Viewers will see that the stream has ended.', [
      { text: 'Keep it live', style: 'cancel' },
      {
        text: 'End stream',
        style: 'destructive',
        onPress: () => run(stream, () => api.post(`${BASE}/${stream.id}/end`)),
      },
    ]);
  }

  function cancel(stream: OwnStream) {
    Alert.alert('Cancel this stream?', 'It will be removed, and you can set up a new one any time.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel stream',
        style: 'destructive',
        onPress: () => run(stream, () => api.delete(`${BASE}/${stream.id}`, undefined)),
      },
    ]);
  }

  function remove(stream: OwnStream, confirmPaid = false) {
    return run(
      stream,
      () => api.delete(`${BASE}/${stream.id}`, confirmPaid ? { confirm_paid_deletion: true } : undefined),
      // Fans paid for this replay: the server says how many, and that
      // deleting it takes their access without a refund (STREAM-35).
      (e) => {
        if (confirmPaid || !(e.body as { requires_confirmation?: boolean } | undefined)?.requires_confirmation) {
          return false;
        }
        Alert.alert('People paid for this replay', e.message, [
          { text: 'Keep it', style: 'cancel' },
          { text: 'Delete anyway', style: 'destructive', onPress: () => remove(stream, true) },
        ]);
        return true;
      },
    );
  }

  function askDelete(stream: OwnStream) {
    Alert.alert('Delete this stream?', 'Its replay is removed from your channel for good.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove(stream) },
    ]);
  }

  function more() {
    if (!groups || loadingMore || groups.pastPage >= groups.pastLast) return;
    setLoadingMore(true);
    pastPage(groups.pastPage + 1)
      .then((next) =>
        setGroups((current) => {
          if (!current) return current;
          const seen = new Set(current.past.map((s) => s.id));
          return {
            ...current,
            past: [...current.past, ...(next?.data ?? []).filter((s) => !seen.has(s.id))],
            pastPage: next?.current_page ?? current.pastPage + 1,
            pastLast: next?.last_page ?? current.pastLast,
          };
        }),
      )
      .catch((e) => setError(messageOf(e)))
      .finally(() => setLoadingMore(false));
  }

  // Each stream's details: how it went and its title to fix. Watching it is
  // one more tap from there.
  const open = (stream: OwnStream) =>
    router.push({ pathname: '/stream/manage/[id]', params: { id: String(stream.id) } });

  const counts = groups
    ? { live: groups.live.length, upcoming: groups.upcoming.length, past: groups.past.length }
    : null;
  const empty = counts && !counts.live && !counts.upcoming && !counts.past;
  const current = TABS.find((t) => t.key === tab) ?? TABS[0];
  const list = groups
    ? current.key === 'live'
      ? groups.live
      : current.key === 'upcoming'
        ? groups.upcoming
        : groups.past
    : [];

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Streams', headerBackTitle: 'Studio' }} />

      <View style={[styles.hero, { backgroundColor: theme.primary }]}>
        <View style={styles.heroIcon}>
          <SymbolView name="dot.radiowaves.left.and.right" size={22} tintColor="#fff" />
        </View>
        <View style={styles.grow}>
          <ThemedText type="smallBold" style={styles.onDark}>
            Go live from your phone
          </ThemedText>
          <ThemedText type="small" style={styles.heroText}>
            Your camera, your chat, your fans.
          </ThemedText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go live"
          onPress={() => router.push('/stream/new')}
          style={({ pressed }) => [styles.heroButton, pressed && { opacity: 0.85 }]}>
          <ThemedText type="smallBold" style={{ color: theme.primary }}>
            Go live
          </ThemedText>
        </Pressable>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Chat moderators and filters"
        onPress={() => router.push('/stream/moderation')}
        style={({ pressed }) => [
          styles.linkRow,
          { backgroundColor: theme.backgroundElement },
          pressed && { opacity: 0.7 },
        ]}>
        <SymbolView name="checkmark.shield.fill" size={18} tintColor={theme.primary} />
        <View style={styles.grow}>
          <ThemedText type="smallBold">Chat moderators and filters</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Who can moderate your chats, and words to hide or replace
          </ThemedText>
        </View>
        <SymbolView name="chevron.right" size={14} tintColor={theme.textSecondary} />
      </Pressable>

      {error ? (
        <View style={styles.message}>
          <ErrorText>{error}</ErrorText>
          {groups === null ? <Button label="Try again" variant="secondary" onPress={reload} /> : null}
        </View>
      ) : null}
      {groups === null && !error ? <ActivityIndicator style={styles.loading} /> : null}

      {empty ? (
        <View style={styles.emptyAll}>
          <View style={[styles.emptyIcon, { backgroundColor: theme.backgroundElement }]}>
            <SymbolView name="video.fill" size={30} tintColor={theme.primary} />
          </View>
          <ThemedText type="smallBold" style={styles.centre}>
            No streams yet
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.centre}>
            Go live to start your first one. Your live, planned and past streams will all be here.
          </ThemedText>
        </View>
      ) : null}

      {counts && !empty ? (
        <>
          <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: theme.backgroundElement }]}>
            {TABS.map((t) => {
              const selected = t.key === current.key;
              return (
                <Pressable
                  key={t.key}
                  accessibilityRole="tab"
                  accessibilityLabel={t.label}
                  accessibilityHint={`${counts[t.key]} ${counts[t.key] === 1 ? 'stream' : 'streams'}`}
                  accessibilityState={{ selected }}
                  onPress={() => setTab(t.key)}
                  style={[styles.tab, selected && { backgroundColor: theme.background }]}>
                  {t.key === 'live' && counts.live ? <View style={styles.liveDot} /> : null}
                  <ThemedText type="smallBold" themeColor={selected ? 'text' : 'textSecondary'}>
                    {t.label}
                  </ThemedText>
                  {counts[t.key] ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {counts[t.key]}
                      {t.key === 'past' && groups && groups.pastPage < groups.pastLast ? '+' : ''}
                    </ThemedText>
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          {list.length === 0 ? (
            <View style={styles.emptyTab}>
              <SymbolView name={current.icon} size={26} tintColor={theme.textSecondary} />
              <ThemedText type="small" themeColor="textSecondary" style={styles.centre}>
                {current.empty}
              </ThemedText>
            </View>
          ) : null}

          <View style={current.key === 'past' ? styles.pastList : styles.cards}>
            {current.key === 'live' &&
              list.map((stream) => (
                <LiveCard
                  key={stream.id}
                  stream={stream}
                  busy={busy === stream.id}
                  onOpen={() => open(stream)}
                  onEnd={() => end(stream)}
                />
              ))}
            {current.key === 'upcoming' &&
              list.map((stream) => (
                <UpcomingCard
                  key={stream.id}
                  stream={stream}
                  busy={busy === stream.id}
                  onOpen={() => open(stream)}
                  onCancel={() => cancel(stream)}
                />
              ))}
            {current.key === 'past' &&
              list.map((stream) => (
                <PastRow
                  key={stream.id}
                  stream={stream}
                  busy={busy === stream.id}
                  onOpen={() => open(stream)}
                  onDelete={() => askDelete(stream)}
                />
              ))}
          </View>

          {current.key === 'past' && groups && groups.pastPage < groups.pastLast ? (
            <Button
              label="Show more"
              variant="secondary"
              accessibilityLabel="Show more past streams"
              busy={loadingMore}
              onPress={more}
            />
          ) : null}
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
  grow: { flex: 1, gap: 4 },
  centre: { textAlign: 'center' },
  message: { gap: Spacing.two },
  loading: { marginTop: Spacing.five },
  onDark: { color: '#fff' },
  tiny: { fontSize: 12, lineHeight: 16 },

  hero: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, borderRadius: 18, padding: Spacing.three },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  heroText: { color: 'rgba(255,255,255,0.85)' },
  heroButton: { backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: 10 },

  linkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, borderRadius: 14, padding: Spacing.three },
  tabs: { flexDirection: 'row', borderRadius: 12, padding: 4, gap: 4 },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    borderRadius: 9,
  },

  cards: { gap: Spacing.three },
  card: { borderRadius: 16, overflow: 'hidden' },
  cardBody: { padding: Spacing.three, gap: Spacing.two },
  cardTitle: { fontSize: 16, lineHeight: 22 },
  thumbBase: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  wideThumb: { width: '100%', aspectRatio: 16 / 9 },
  liveBadge: {
    position: 'absolute',
    top: Spacing.two,
    left: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: LIVE_RED,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#fff' },
  overlayBottom: {
    position: 'absolute',
    left: Spacing.two,
    bottom: Spacing.two,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  danger: { minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.one },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },

  upcomingTop: { flexDirection: 'row', gap: Spacing.three },
  dateTile: { width: 56, height: 60, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  dateMonth: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.8 },
  dateDay: { fontSize: 22, lineHeight: 26 },
  chip: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  buttonRow: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
  outline: {
    minWidth: 96,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },

  pastList: { gap: Spacing.three },
  pastRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  pastMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  smallThumb: { width: 124, aspectRatio: 16 / 9, borderRadius: 10 },
  durationBadge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 4,
    paddingHorizontal: 4,
  },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },

  emptyAll: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.five, paddingHorizontal: Spacing.four },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  emptyTab: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.five },
});
