import { router, Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import ProtectedVideo from '@/components/protected-video';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, ErrorText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { PLATFORM } from '@/lib/config';
import { streamUrl } from '@/lib/playback';
import { api, useSession } from '@/lib/session';

type StreamWatch = {
  stream: {
    id: number;
    public_id?: string;
    title: string;
    description?: string | null;
    status: string;
    credit_cost?: number | null;
    creator: { id: number; name: string; profile_photo_url?: string | null };
  };
  playbackId: string | null;
  playbackToken: string | null;
  hasAccess: boolean;
  needsCredit: boolean;
  needsSubscription: boolean;
  isLive: boolean;
};

type Loaded = { data: StreamWatch } | { error: string };
type Wallet = { balance: number; topUpUrl?: string };

// How often an upcoming or live stream is checked for starting or ending.
export const POLL_MS = 10_000;
// The signed playback token lives five minutes; it is renewed a minute early,
// as the web player does, because a live manifest is fetched again and again.
export const TOKEN_REFRESH_MS = 4 * 60 * 1000;

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

async function load(id: string): Promise<Loaded> {
  try {
    return { data: await api.get<StreamWatch>(`/api/v1/streams/${encodeURIComponent(id)}`) };
  } catch (e) {
    return { error: messageOf(e) };
  }
}

/**
 * A fan watching a live stream, or its replay once it ends, as on the web's
 * stream page. The server decides access and mints the signed token; paid and
 * subscriber streams play protected (watermark, capture blocked, PIRACY-06).
 */
export default function WatchStream() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { launch, reload } = useSession();
  const theme = useTheme();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const signedIn = launch?.route === 'home' ? launch : null;
  const tag = signedIn?.me.watermark_tag;
  const watermark = typeof tag === 'string' && tag ? tag : undefined;
  const wallet: Wallet = {
    balance: signedIn?.me.credit_balance ?? 0,
    topUpUrl: signedIn?.config.top_up?.link_enabled?.[PLATFORM] ? signedIn.config.top_up.url : undefined,
  };

  function show(result: Loaded) {
    setLoaded(result);
    if ('data' in result) setToken(result.data.playbackToken);
  }

  useEffect(() => {
    let cancelled = false;
    load(id).then((result) => !cancelled && show(result));
    return () => {
      cancelled = true;
    };
  }, [id]);

  const data = loaded && 'data' in loaded ? loaded.data : null;
  const status = data?.stream.status;
  const streamId = data?.stream.id;

  // Each read mints a fresh token, so a poll only takes over when the stream
  // has started or ended; otherwise the player would restart every time.
  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    if (status !== 'created' && status !== 'live') return;
    let cancelled = false;
    const timer = setInterval(async () => {
      const result = await load(id);
      if (cancelled || !('data' in result)) return;
      if (result.data.stream.status !== statusRef.current) show(result);
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [id, status]);

  const renewing = status === 'live' && Boolean(data?.hasAccess && data.playbackToken);
  useEffect(() => {
    if (!renewing || streamId === undefined) return;
    const timer = setInterval(() => {
      api
        .get<{ playback_token: string }>(`/api/v1/streams/${streamId}/playback-token`)
        .then((result) => result.playback_token && setToken(result.playback_token))
        // The current token still has a minute left; the next tick tries again.
        .catch(() => {});
    }, TOKEN_REFRESH_MS);
    return () => clearInterval(timer);
  }, [renewing, streamId]);

  // Counted once the stream actually plays, as the web page does.
  const playing = data && data.hasAccess && data.playbackId && status !== 'created' ? data.stream.id : null;
  useEffect(() => {
    if (playing === null) return;
    api.post(`/api/v1/streams/${playing}/track-view`)?.catch?.(() => {});
  }, [playing]);

  async function afterUnlock() {
    await reload();
    show(await load(id));
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: '', headerBackTitle: 'Back' }} />
      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}>
        {!loaded ? (
          <ActivityIndicator />
        ) : 'error' in loaded ? (
          <View style={styles.padded}>
            <ErrorText>{loaded.error}</ErrorText>
          </View>
        ) : (
          <>
            <Player data={loaded.data} token={token} watermark={watermark} wallet={wallet} onUnlocked={afterUnlock} />
            <Details data={loaded.data} />
          </>
        )}
      </ScrollView>
    </>
  );
}

function Player({
  data,
  token,
  watermark,
  wallet,
  onUnlocked,
}: {
  data: StreamWatch;
  token: string | null;
  watermark?: string;
  wallet: Wallet;
  onUnlocked: () => Promise<void>;
}) {
  const { stream } = data;

  if (!data.hasAccess && data.needsSubscription) {
    return (
      <Panel message={`Only ${stream.creator.name}’s channel subscribers can watch this stream.`}>
        <Button
          label={`See ${stream.creator.name}’s channel`}
          onPress={() => router.push({ pathname: '/creator/[id]', params: { id: String(stream.creator.id) } })}
        />
      </Panel>
    );
  }

  if (!data.hasAccess && data.needsCredit) {
    return <LockedPanel streamId={stream.id} price={stream.credit_cost ?? 0} wallet={wallet} onUnlocked={onUnlocked} />;
  }

  if (!data.hasAccess) return <Panel message="This stream can’t be watched right now." />;

  if (stream.status === 'created') {
    return (
      <Panel message={`This stream hasn’t started yet. It will play here when ${stream.creator.name} goes live.`} />
    );
  }

  if (!data.playbackId) {
    return (
      <Panel
        message={
          stream.status === 'ended'
            ? 'This stream has ended, and no replay was saved.'
            : 'This stream can’t be played right now.'
        }
      />
    );
  }

  return (
    <ProtectedVideo
      url={streamUrl(data.playbackId, token ?? undefined)}
      protect={Boolean(token)}
      watermark={watermark}
    />
  );
}

function Panel({ message, children }: { message: string; children?: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.panel, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="smallBold">{message}</ThemedText>
      {children}
    </View>
  );
}

/**
 * Spends credits through the web's own unlock endpoint. The server is the
 * authority on price and balance; the balance here only decides whether to
 * offer Unlock or a top-up, and a refusal is shown as the server words it.
 */
function LockedPanel({
  streamId,
  price,
  wallet,
  onUnlocked,
}: {
  streamId: number;
  price: number;
  wallet: Wallet;
  onUnlocked: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shortBy = price - wallet.balance;

  async function unlock() {
    setBusy(true);
    setError('');
    try {
      await api.post(`/api/v1/streams/${streamId}/unlock`);
      await onUnlocked();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  function confirm() {
    Alert.alert('Unlock this stream?', `This uses ${price} of your ${wallet.balance} credits.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unlock', onPress: unlock },
    ]);
  }

  return (
    <Panel message={`Unlock this stream for ${price} credits.`}>
      {shortBy > 0 ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            You need {shortBy} more credits to unlock it.
          </ThemedText>
          {wallet.topUpUrl ? (
            <Button label="Buy credits" onPress={() => WebBrowser.openBrowserAsync(wallet.topUpUrl!)} />
          ) : null}
        </>
      ) : (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            You have {wallet.balance} credits.
          </ThemedText>
          <Button label={`Unlock for ${price} credits`} busy={busy} onPress={confirm} />
        </>
      )}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Panel>
  );
}

function Details({ data }: { data: StreamWatch }) {
  const { stream } = data;
  const label =
    stream.status === 'live'
      ? 'LIVE'
      : stream.status === 'created'
        ? 'Upcoming'
        : stream.status === 'ended' && data.playbackId
          ? 'Replay'
          : 'Ended';

  return (
    <View style={styles.padded}>
      <View style={styles.titleRow}>
        <View style={[styles.pill, stream.status === 'live' ? styles.livePill : styles.idlePill]}>
          <ThemedText type="smallBold" style={styles.pillText}>
            {label}
          </ThemedText>
        </View>
        <ThemedText style={styles.title}>{stream.title}</ThemedText>
      </View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={stream.creator.name}
        onPress={() => router.push({ pathname: '/creator/[id]', params: { id: String(stream.creator.id) } })}
        style={styles.creator}>
        <Avatar uri={stream.creator.profile_photo_url} name={stream.creator.name} size={40} />
        <ThemedText type="smallBold">{stream.creator.name}</ThemedText>
      </Pressable>
      {stream.description ? <ThemedText type="small">{stream.description}</ThemedText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: Spacing.five },
  padded: { padding: Spacing.three, gap: Spacing.three },
  panel: {
    width: '100%',
    aspectRatio: 16 / 9,
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  title: { flex: 1, fontSize: 19, lineHeight: 25, fontWeight: '700' },
  pill: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, marginTop: 2 },
  livePill: { backgroundColor: '#dc2626' },
  idlePill: { backgroundColor: '#4b5563' },
  pillText: { color: '#fff' },
  creator: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
