import { Image } from 'expo-image';
import { Redirect, router, Stack, useFocusEffect } from 'expo-router';
import { SymbolView } from '@/components/icon';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api, useSession } from '@/lib/session';
import type { CreatorDashboard } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// The web dashboard writes money as "LSL1250.50", so the app does too.
const lsl = (amount: number) => `LSL${Number(amount || 0).toFixed(2)}`;
const count = (value: number) => Number(value || 0).toLocaleString('en-US');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

const fetchDashboard = () => api.get<{ data: CreatorDashboard }>('/api/v1/creator/dashboard');

// The web's Creator Dashboard, opened from the Me menu as on the web, laid out
// for a phone: money first, then whatever needs doing, then how the work is
// landing.
export default function Studio() {
  const theme = useTheme();
  const { launch } = useSession();
  const [dashboard, setDashboard] = useState<CreatorDashboard | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const apply = useCallback((response: { data: CreatorDashboard }) => {
    setDashboard(response.data);
    setError('');
  }, []);

  // On every return, so a withdrawal just made shows in the balance and list.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      fetchDashboard()
        .then((response) => !cancelled && apply(response))
        .catch((e) => !cancelled && setError(messageOf(e)));

      return () => {
        cancelled = true;
      };
    }, [apply]),
  );

  if (launch?.route !== 'home') return <Redirect href="/" />;

  async function refresh() {
    setRefreshing(true);
    await fetchDashboard()
      .then(apply)
      .catch((e) => setError(messageOf(e)));
    setRefreshing(false);
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <Stack.Screen options={{ headerShown: true, title: 'Creator Dashboard', headerBackTitle: 'Back' }} />
      {error ? <ErrorText>{error}</ErrorText> : null}
      {!dashboard && !error ? <ActivityIndicator /> : null}
      {dashboard ? <Dashboard data={dashboard} /> : null}
    </ScrollView>
  );
}

function Dashboard({ data }: { data: CreatorDashboard }) {
  const theme = useTheme();
  const { stats, needsAttention } = data;
  const tasks = [
    needsAttention.ordersAwaitingFulfilment
      ? `${plural(needsAttention.ordersAwaitingFulfilment, 'shop order', 'shop orders')} to ship or confirm`
      : null,
    needsAttention.upcomingConsultations
      ? `${plural(needsAttention.upcomingConsultations, 'consultation', 'consultations')} coming up`
      : null,
    needsAttention.payoutsInFlight
      ? `${plural(needsAttention.payoutsInFlight, 'payout', 'payouts')} on their way`
      : null,
  ].filter((task): task is string => task !== null);

  return (
    <>
      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText type="small" themeColor="textSecondary">
          Available to withdraw
        </ThemedText>
        <ThemedText style={[styles.balance, { color: theme.primary }]}>{lsl(stats.availableBalance)}</ThemedText>
        <ThemedText
          type="small"
          themeColor="textSecondary">{`Minimum payout ${lsl(stats.payoutThreshold)}`}</ThemedText>
        {stats.heldBalance > 0 ? (
          <ThemedText type="small">{`${lsl(stats.heldBalance)} still held until your shop orders are confirmed.`}</ThemedText>
        ) : null}
        {data.isVerified === false ? (
          <View style={styles.notice}>
            <ThemedText type="small" style={styles.noticeText}>
              Complete account verification before withdrawing your earnings.
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Get verified"
              hitSlop={8}
              onPress={() => router.push('/verification')}>
              <ThemedText type="smallBold" style={{ color: theme.primary }}>
                Get verified
              </ThemedText>
            </Pressable>
          </View>
        ) : null}
        <Button
          label={data.isVerified === false ? 'Verification required' : 'Withdraw'}
          disabled={data.isVerified === false || stats.availableBalance < stats.payoutThreshold}
          onPress={() => router.push('/withdraw')}
        />
      </View>

      <Section title="Needs your attention">
        {tasks.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            Nothing needs you right now.
          </ThemedText>
        ) : (
          tasks.map((task) => (
            <View key={task} style={styles.task}>
              <SymbolView name="exclamationmark.circle.fill" tintColor="#D97706" size={18} />
              <ThemedText type="small" style={styles.flex}>
                {task}
              </ThemedText>
            </View>
          ))
        )}
        {data.upcomingBookings.map((booking) => (
          <View key={booking.id} style={[styles.row, { borderColor: theme.backgroundElement }]}>
            <View style={styles.flex}>
              <ThemedText type="smallBold">{`${booking.title ?? 'Consultation'} with ${booking.fan ?? 'a fan'}`}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {[when(booking.scheduled_for), booking.duration_minutes ? `${booking.duration_minutes} min` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </ThemedText>
            </View>
          </View>
        ))}
      </Section>

      <View style={styles.grid}>
        <Stat label="Lifetime earnings" value={lsl(stats.earnings)} />
        <Stat label="This month" value={lsl(stats.earningsThisMonth)} />
        <Stat label="Followers" value={count(stats.followers)} />
        <Stat label="Paying subscribers" value={count(stats.payingSubscribers)} />
        <Stat label="Circle members" value={count(stats.circleMembers)} />
        <Stat label="Total views" value={count(stats.totalViews)} />
        <Stat label={`Views, last ${stats.recentWindowDays} days`} value={count(stats.recentViews)} />
        <Stat label="Watch time" value={`${stats.watchTimeHours} hours`} />
      </View>

      <Section title="Where your earnings come from">
        {data.earningsBySource.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            Your earnings will show here once fans start paying for your work.
          </ThemedText>
        ) : (
          data.earningsBySource.map((source) => (
            <View key={source.key} style={styles.source}>
              <View style={styles.sourceText}>
                <ThemedText type="small">{source.label}</ThemedText>
                <ThemedText
                  type="small"
                  themeColor="textSecondary">{`${lsl(source.amount)} · ${source.share}%`}</ThemedText>
              </View>
              <View style={[styles.track, { backgroundColor: theme.backgroundElement }]}>
                <View
                  style={[styles.fillBar, { width: `${Math.min(100, source.share)}%`, backgroundColor: theme.primary }]}
                />
              </View>
            </View>
          ))
        )}
      </Section>

      {data.monthlyEarningsChart.data.some((value) => value > 0) ? (
        <Section title="Earnings by month">
          <MonthlyChart labels={data.monthlyEarningsChart.labels} values={data.monthlyEarningsChart.data} />
        </Section>
      ) : null}

      {data.topMedia.length ? (
        <Section title="Your top videos">
          {data.topMedia.map((video) => (
            <Pressable
              key={video.id}
              accessibilityRole="button"
              accessibilityLabel={`Open ${video.title}`}
              onPress={() =>
                router.push({ pathname: '/watch/[id]', params: { id: video.public_id ?? String(video.id) } })
              }
              style={({ pressed }) => [styles.video, pressed && { opacity: 0.7 }]}>
              <View style={[styles.thumb, { backgroundColor: theme.backgroundElement }]}>
                {video.thumbnail_url ? (
                  <Image source={video.thumbnail_url} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <SymbolView name="play.rectangle" tintColor={theme.textSecondary} size={22} />
                )}
              </View>
              <View style={styles.flex}>
                <ThemedText type="smallBold" numberOfLines={2}>
                  {video.title}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {`${count(video.views)} views`}
                </ThemedText>
              </View>
            </Pressable>
          ))}
        </Section>
      ) : null}

      {data.payouts.length ? (
        <Section title="Recent payouts">
          {data.payouts.map((payout) => (
            <View key={payout.id} style={[styles.row, { borderColor: theme.backgroundElement }]}>
              <View style={styles.flex}>
                <ThemedText type="smallBold">{lsl(payout.amount)}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {payout.processed_at ? new Date(payout.processed_at).toLocaleDateString() : 'Not paid yet'}
                </ThemedText>
              </View>
              <ThemedText type="small">{payout.status.charAt(0).toUpperCase() + payout.status.slice(1)}</ThemedText>
            </View>
          ))}
        </Section>
      ) : null}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText style={styles.sectionTitle}>{title}</ThemedText>
      {children}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const theme = useTheme();

  return (
    <View style={[styles.stat, { borderColor: theme.backgroundElement }]}>
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {label}
      </ThemedText>
      <ThemedText style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </ThemedText>
    </View>
  );
}

const CHART_HEIGHT = 96;

/** Twelve months as bars, the latest on the right, like the web chart. */
function MonthlyChart({ labels, values }: { labels: string[]; values: number[] }) {
  const theme = useTheme();
  const highest = Math.max(...values, 1);

  return (
    <View style={styles.chart} accessible accessibilityLabel={`Earnings by month, highest ${lsl(highest)}`}>
      {values.map((value, index) => (
        <View key={labels[index] ?? index} style={styles.barColumn}>
          <View style={[styles.barTrack, { height: CHART_HEIGHT }]}>
            <View
              style={[
                styles.bar,
                { height: Math.max(2, (value / highest) * CHART_HEIGHT), backgroundColor: theme.primary },
                value === 0 && { backgroundColor: theme.backgroundElement },
              ]}
            />
          </View>
          <ThemedText type="small" themeColor="textSecondary" style={styles.barLabel}>
            {(labels[index] ?? '').slice(0, 1)}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.four,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  flex: { flex: 1 },
  card: { borderRadius: 14, padding: Spacing.three, gap: Spacing.one },
  balance: { fontSize: 28, lineHeight: 34, fontWeight: 700 },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: 700 },
  statValue: { fontSize: 20, lineHeight: 26, fontWeight: 700 },
  notice: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    padding: Spacing.two,
    gap: Spacing.one,
    marginVertical: Spacing.one,
  },
  noticeText: { color: '#78350F' },
  section: { gap: Spacing.two },
  task: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderTopWidth: 1, paddingTop: Spacing.two },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  stat: { width: '48.5%', borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, gap: 2 },
  source: { gap: Spacing.one },
  sourceText: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fillBar: { height: '100%', borderRadius: 4 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.one },
  barColumn: { flex: 1, alignItems: 'center', gap: Spacing.half },
  barTrack: { width: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 3 },
  barLabel: { fontSize: 11 },
  video: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  thumb: {
    width: 96,
    aspectRatio: 16 / 9,
    borderRadius: 8,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
