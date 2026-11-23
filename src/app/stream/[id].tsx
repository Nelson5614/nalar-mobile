import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChannelSubscribe } from '@/components/channel-subscribe';
import ProtectedVideo from '@/components/protected-video';
import { StreamChat } from '@/components/stream-chat';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, ErrorText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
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
    chat_enabled?: boolean;
    creator: { id: number; name: string; profile_photo_url?: string | null };
  };
  playbackId: string | null;
  playbackToken: string | null;
  hasAccess: boolean;
  needsCredit: boolean;
  needsSubscription: boolean;
  isLive: boolean;
};

// `gone` is the server saying the stream no longer exists (deleted), as
// opposed to a read that merely failed and can be tried again.
type Loaded = { data: StreamWatch } | { error: string; gone?: boolean };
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
    return { error: messageOf(e), gone: e instanceof ApiError && e.status === 404 };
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
      if (cancelled) return;
      // A stream deleted mid-watch must not stay up as LIVE with a chat box
      // whose every message fails; any other missed read is retried.
      if (!('data' in result)) {
        if (result.gone) show(result);
        return;
      }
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

  // Chat floats over a live stream only. The server refuses it to anyone who
  // cannot watch (STREAM-11), and a replay has no audience to talk to.
  const chatting =
    data && data.hasAccess && data.stream.status === 'live' && data.stream.chat_enabled !== false ? data : null;

  // Like a TikTok live: the stream fills the phone, with the creator on top and
  // the chat over the bottom of the picture.
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      {!loaded ? (
        <ActivityIndicator color="#fff" style={styles.screen} />
      ) : 'error' in loaded ? (
        <SafeAreaView style={styles.centred}>
          <ErrorText>{loaded.error}</ErrorText>
          <Button label="Go back" onPress={leave} />
        </SafeAreaView>
      ) : (
        <>
          <Player data={loaded.data} token={token} watermark={watermark} wallet={wallet} onUnlocked={afterUnlock} />
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.overlay}
            pointerEvents="box-none">
            <SafeAreaView style={styles.overlayInner} pointerEvents="box-none">
              <TopBar data={loaded.data} />
              <View style={styles.spacer} pointerEvents="none" />
              {chatting ? <StreamChat streamId={chatting.stream.id} live overlay /> : null}
            </SafeAreaView>
          </KeyboardAvoidingView>
        </>
      )}
    </View>
  );
}

// Opened straight from a link or a notification, there is no screen behind this one.
const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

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
        {/* Subscribing here reloads the stream, which then plays. */}
        <ChannelSubscribe creatorId={stream.creator.id} creatorName={stream.creator.name} onChange={onUnlocked} />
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
      fill
    />
  );
}

/** A notice in the middle of the dark screen, where the stream would be. */
function Panel({ message, children }: { message: string; children?: React.ReactNode }) {
  return (
    <View style={styles.panel}>
      <ThemedText type="smallBold" style={styles.light}>
        {message}
      </ThemedText>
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
          <ThemedText type="small" style={styles.dim}>
            You need {shortBy} more credits to unlock it.
          </ThemedText>
          {wallet.topUpUrl ? (
            <Button label="Buy credits" onPress={() => WebBrowser.openBrowserAsync(wallet.topUpUrl!)} />
          ) : null}
        </>
      ) : (
        <>
          <ThemedText type="small" style={styles.dim}>
            You have {wallet.balance} credits.
          </ThemedText>
          <Button label={`Unlock for ${price} credits`} busy={busy} onPress={confirm} />
        </>
      )}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Panel>
  );
}

/** The creator and the stream's state across the top, as on a TikTok live, with a way out. */
function TopBar({ data }: { data: StreamWatch }) {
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
    <View style={styles.top}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={stream.creator.name}
        onPress={() => router.push({ pathname: '/creator/[id]', params: { id: String(stream.creator.id) } })}
        style={styles.creator}>
        <Avatar uri={stream.creator.profile_photo_url} name={stream.creator.name} size={36} />
        <View style={styles.creatorText}>
          <ThemedText type="smallBold" style={styles.light} numberOfLines={1}>
            {stream.creator.name}
          </ThemedText>
          <ThemedText type="small" style={styles.light} numberOfLines={1}>
            {stream.title}
          </ThemedText>
        </View>
      </Pressable>
      <View style={[styles.pill, stream.status === 'live' ? styles.livePill : styles.idlePill]}>
        <ThemedText type="smallBold" style={styles.pillText}>
          {label}
        </ThemedText>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={leave} hitSlop={8} style={styles.close}>
        <SymbolView name="xmark" tintColor="#fff" size={18} />
      </Pressable>
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 };

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  centred: { flex: 1, justifyContent: 'center', gap: Spacing.three, padding: Spacing.four },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  overlayInner: { flex: 1, paddingBottom: Spacing.two },
  spacer: { flex: 1 },
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  light: { color: '#fff', ...shadow },
  dim: { color: 'rgba(255,255,255,0.75)' },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: 8,
  },
  creator: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  creatorText: { flexShrink: 1 },
  pill: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  livePill: { backgroundColor: '#dc2626' },
  idlePill: { backgroundColor: 'rgba(0,0,0,0.55)' },
  pillText: { color: '#fff' },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
