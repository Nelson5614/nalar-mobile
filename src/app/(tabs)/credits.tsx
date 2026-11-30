import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SymbolView, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { PLATFORM } from '@/lib/config';
import { api, useSession } from '@/lib/session';
import type { CreditPackage, CreditTransaction, UnlockedItem } from '@/lib/types';

type Tab = 'buy' | 'history' | 'unlocked';
type Meta = { current_page: number; last_page: number };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const TYPE_LABELS: Record<string, string> = {
  purchase: 'Bought credits',
  welcome_bonus: 'Welcome bonus',
  refund: 'Refund',
  admin_adjustment: 'Adjusted by Nalar',
  account_closed: 'Account closed',
  usage: 'Spent',
};

/**
 * What the server wrote for the movement ("Shop purchase: Lighting workbook")
 * says the most, so it comes first. Older rows carry only a type, or the video
 * they unlocked.
 */
const describe = (transaction: CreditTransaction) =>
  transaction.description?.trim() ||
  (transaction.media ? `Unlocked “${transaction.media.title}”` : (TYPE_LABELS[transaction.type] ?? 'Credits'));

const credits = (amount: number) => `${amount} ${amount === 1 ? 'credit' : 'credits'}`;
const lsl = (amount: number) => `LSL ${amount.toFixed(2)}`;
const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';

/** A paid video's poster is signed like the video; a creator's own upload is not. */
const posterOf = (media: UnlockedItem['media']) =>
  media?.thumbnail_url ??
  (media?.mux_playback_id && media.thumbnail_token
    ? `https://image.mux.com/${media.mux_playback_id}/thumbnail.jpg?token=${media.thumbnail_token}`
    : null);

// The web's Credits page, as a tab: the balance card, then Purchase, History
// and Unlocked. Paying happens on the website (MOBILE_APP_PLAN.md), so the
// Purchase tab picks a package here and finishes on the web checkout.
export default function Credits() {
  const theme = useTheme();
  const { launch, reload } = useSession();
  const signedIn = launch?.route === 'home' ? launch : null;
  const topUpUrl = signedIn?.config.top_up?.link_enabled?.[PLATFORM] ? signedIn.config.top_up.url : undefined;
  const tabs: { key: Tab; label: string; icon: IconName }[] = [
    ...(topUpUrl ? [{ key: 'buy' as const, label: 'Buy credits', icon: 'creditcard' as const }] : []),
    { key: 'history', label: 'History', icon: 'clock' },
    { key: 'unlocked', label: 'Unlocked', icon: 'lock.open' },
  ];

  const [tab, setTab] = useState<Tab>(topUpUrl ? 'buy' : 'history');
  const [packages, setPackages] = useState<CreditPackage[] | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [transactions, setTransactions] = useState<CreditTransaction[] | null>(null);
  const [historyMeta, setHistoryMeta] = useState<Meta>({ current_page: 1, last_page: 1 });
  const [unlocked, setUnlocked] = useState<UnlockedItem[] | null>(null);
  const [more, setMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const fetchTab = useCallback((which: Tab, page = 1) => {
    if (which === 'buy') {
      return api
        .get<{ packages: CreditPackage[] }>('/api/v1/settings/credit-packages')
        .then((response) => setPackages(response.packages));
    }
    if (which === 'history') {
      return api
        .get<{ transactions: CreditTransaction[]; meta?: Meta }>(`/api/v1/credits/transactions?page=${page}`)
        .then((response) => {
          setTransactions((current) =>
            page === 1 ? response.transactions : [...(current ?? []), ...response.transactions],
          );
          setHistoryMeta(response.meta ?? { current_page: page, last_page: page });
        });
    }
    return api
      .get<{ content: UnlockedItem[] }>('/api/v1/credits/unlocked')
      .then((response) => setUnlocked(response.content));
  }, []);

  const loaded = tab === 'buy' ? packages : tab === 'history' ? transactions : unlocked;

  useEffect(() => {
    if (loaded !== null) return;
    let cancelled = false;
    fetchTab(tab).catch((e) => !cancelled && setError(messageOf(e)));

    return () => {
      cancelled = true;
    };
  }, [tab, loaded, fetchTab]);

  // Credits are bought in the browser, so coming back is when the balance and
  // history have moved.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      reload();
      setTransactions(null);
    });

    return () => subscription.remove();
  }, [reload]);

  if (!signedIn) return <Redirect href="/" />;

  function switchTo(next: Tab) {
    setError('');
    setTab(next);
  }

  async function refresh() {
    setRefreshing(true);
    setError('');
    await Promise.all([reload(), fetchTab(tab)]).catch((e) => setError(messageOf(e)));
    setRefreshing(false);
  }

  async function loadMore() {
    if (tab !== 'history' || more || historyMeta.current_page >= historyMeta.last_page) return;
    setMore(true);
    await fetchTab('history', historyMeta.current_page + 1).catch((e) => setError(messageOf(e)));
    setMore(false);
  }

  function checkout() {
    if (!chosen || !topUpUrl) {
      setError('Choose a credit package first.');
      return;
    }
    // The web's own checkout page, with the package already picked, the same
    // address its Purchase tab sends people to.
    WebBrowser.openBrowserAsync(`${topUpUrl.replace(/\/$/, '')}/checkout?package=${chosen}`);
  }

  const header = (
    <View style={styles.header}>
      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        <View style={[styles.cardIcon, { backgroundColor: theme.primary }]}>
          <SymbolView name="creditcard" tintColor="#fff" size={24} />
        </View>
        <View style={styles.cardText}>
          <ThemedText type="smallBold">Available Credits</ThemedText>
          <View style={styles.balance}>
            <ThemedText type="subtitle">{String(signedIn.me.credit_balance)}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              credits
            </ThemedText>
          </View>
        </View>
      </View>

      <View style={[styles.tabs, { borderColor: theme.backgroundElement }]} accessibilityRole="tablist">
        {tabs.map((item) => {
          const selected = item.key === tab;
          const color = selected ? theme.primary : theme.textSecondary;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityLabel={item.label}
              accessibilityState={{ selected }}
              onPress={() => switchTo(item.key)}
              style={[styles.tab, { borderColor: selected ? theme.primary : 'transparent' }]}>
              <SymbolView name={item.icon} tintColor={color} size={18} />
              <ThemedText type="small" style={{ color }}>
                {item.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {tab === 'buy' && packages ? (
        <View style={styles.packages}>
          {packages.map((option) => {
            const amount = Number(option.credits ?? option.amount ?? 0);
            const selected = chosen === option.id;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="radio"
                accessibilityLabel={`${credits(amount)} for ${lsl(option.price)}`}
                accessibilityState={{ checked: selected }}
                onPress={() => {
                  setChosen(option.id);
                  setError('');
                }}
                style={[
                  styles.package,
                  { borderColor: selected ? theme.primary : theme.backgroundElement },
                  selected && styles.packageSelected,
                ]}>
                <ThemedText type="smallBold">{credits(amount)}</ThemedText>
                <ThemedText>{lsl(option.price)}</ThemedText>
                {amount > 0 ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {`${lsl(option.price / amount)} each`}
                  </ThemedText>
                ) : null}
              </Pressable>
            );
          })}
          <Button label="Continue to checkout" onPress={checkout} />
          <ThemedText type="small" themeColor="textSecondary">
            You’ll pay on the Nalar website. Your balance here updates when you come back.
          </ThemedText>
        </View>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}
      {loaded === null && !error ? <ActivityIndicator /> : null}
    </View>
  );

  // A tab has no header, so the screen keeps itself clear of the status bar;
  // the iOS-only scroll inset did nothing on Android.
  return (
    <SafeAreaView testID="tab-screen" edges={['top']} style={[styles.fill, { backgroundColor: theme.background }]}>
      <FlatList<CreditTransaction | UnlockedItem>
        key={tab}
        testID="credits-list"
        data={tab === 'history' ? (transactions ?? []) : tab === 'unlocked' ? (unlocked ?? []) : []}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loaded === null || tab === 'buy' ? undefined : (
            <Empty
              icon={tab === 'history' ? 'clock' : 'lock.open'}
              title={tab === 'history' ? 'No transactions' : 'No unlocked content'}
              body={
                tab === 'history'
                  ? 'You haven’t made any credit transactions yet.'
                  : 'You haven’t unlocked any premium content yet.'
              }
            />
          )
        }
        ListFooterComponent={more ? <ActivityIndicator /> : undefined}
        renderItem={({ item }) =>
          tab === 'history' ? (
            <HistoryRow transaction={item as CreditTransaction} />
          ) : (
            <UnlockedCard item={item as UnlockedItem} />
          )
        }
      />
    </SafeAreaView>
  );
}

function HistoryRow({ transaction }: { transaction: CreditTransaction }) {
  const theme = useTheme();
  const incoming = transaction.amount > 0;
  const tint = incoming ? '#16A34A' : theme.danger;

  return (
    <View style={styles.row}>
      <View
        accessibilityLabel={incoming ? 'Credits in' : 'Credits out'}
        style={[styles.sign, { backgroundColor: incoming ? '#DCFCE7' : '#FEE2E2' }]}>
        <SymbolView name={incoming ? 'plus' : 'minus'} tintColor={tint} size={16} />
      </View>
      <View style={styles.rowText}>
        <ThemedText type="smallBold" numberOfLines={2}>
          {describe(transaction)}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {credits(Math.abs(transaction.amount))}
        </ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {shortDate(transaction.created_at)}
      </ThemedText>
    </View>
  );
}

function UnlockedCard({ item }: { item: UnlockedItem }) {
  const theme = useTheme();
  const media = item.media;
  if (!media) return null;
  const poster = posterOf(media);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Watch ${media.title}`}
      onPress={() => router.push({ pathname: '/watch/[id]', params: { id: media.public_id ?? String(media.id) } })}
      style={({ pressed }) => [styles.unlocked, pressed && { opacity: 0.7 }]}>
      <View style={[styles.poster, { backgroundColor: theme.backgroundElement }]}>
        {poster ? (
          <Image source={poster} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityIgnoresInvertColors />
        ) : null}
        <View style={styles.play}>
          <SymbolView name="play.fill" tintColor="#fff" size={36} />
        </View>
      </View>
      <ThemedText type="smallBold" numberOfLines={2}>
        {media.title}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">{`Unlocked ${shortDate(item.created_at)}`}</ThemedText>
    </Pressable>
  );
}

function Empty({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  const theme = useTheme();

  return (
    <View style={styles.empty}>
      <SymbolView name={icon} tintColor={theme.textSecondary} size={40} />
      <ThemedText type="smallBold">{title}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
        {body}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  header: { gap: Spacing.three },
  card: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, borderRadius: 12, padding: Spacing.three },
  cardIcon: { width: 48, height: 48, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  cardText: { flex: 1, gap: Spacing.half },
  balance: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.one },
  tabs: { flexDirection: 'row', borderBottomWidth: 1 },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    minHeight: 48,
    borderBottomWidth: 2,
    marginBottom: -1,
  },
  packages: { gap: Spacing.three },
  package: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.half },
  packageSelected: { borderWidth: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  sign: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: Spacing.half },
  unlocked: { gap: Spacing.one },
  poster: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12, overflow: 'hidden' },
  play: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  empty: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.four },
  centered: { textAlign: 'center' },
});
