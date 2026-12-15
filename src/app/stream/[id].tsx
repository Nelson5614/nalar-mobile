import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from '@/components/icon';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChannelSubscribe } from '@/components/channel-subscribe';
import { LiveRoom } from '@/components/live-room';
import ProtectedVideo from '@/components/protected-video';
import { StreamChat } from '@/components/stream-chat';
import {
  postReaction,
  ReactionBar,
  ReactionCount,
  useDoubleTap,
  useFloatingReactions,
  useReactionCount,
  type Point,
} from '@/components/stream-reactions';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, ErrorText, KeyboardLift } from '@/components/ui';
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
    // How many reactions the stream has had (STREAM-60).
    reactions_count?: number;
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
// How often a viewer's place on the panel is checked; inside the server's limit.
export const PANEL_POLL_MS = 5000;
// How often watch time is reported, as the web does, and the server's cap per report.
export const WATCH_REPORT_MS = 30_000;
const MAX_REPORT_SECONDS = 240;

type FanPanel = { available: boolean; status: string | null; muted: boolean; seats_left: number };
type PanelRoom = { token: string; livekit_host: string };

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
  const reactions = useReactionCount(data?.stream.reactions_count);
  const floating = useFloatingReactions();
  const takeReactions = reactions.take;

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
      if (result.data.stream.status !== statusRef.current) {
        show(result);
        return;
      }
      // Without the live channel this is how the count keeps up.
      takeReactions(result.data.stream.reactions_count);
      // The creator may turn chat off or on while live. Take just that, so
      // the player keeps its token and does not restart.
      const chatEnabled = result.data.stream.chat_enabled;
      setLoaded((current) =>
        current && 'data' in current && current.data.stream.chat_enabled !== chatEnabled
          ? { ...current, data: { ...current.data, stream: { ...current.data.stream, chat_enabled: chatEnabled } } }
          : current,
      );
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [id, status, takeReactions]);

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

  // Watch time for the creator's analytics, as the web sends it: what was
  // watched since the last report, every 30 seconds and on leaving. A report
  // that fails is added to the next; time in the background is not counted.
  useEffect(() => {
    if (playing === null) return;
    let owed = 0;
    let since = Date.now();
    const count = () => {
      if (AppState.currentState !== 'background') owed += Math.round((Date.now() - since) / 1000);
      since = Date.now();
    };
    const report = () => {
      count();
      const seconds = Math.min(owed, MAX_REPORT_SECONDS);
      if (seconds < 1) return;
      api
        .post(`/api/v1/streams/${playing}/watch-time`, { watch_time: seconds })
        ?.then?.(() => {
          owed -= seconds;
        })
        ?.catch?.(() => {});
    };
    const timer = setInterval(report, WATCH_REPORT_MS);
    return () => {
      clearInterval(timer);
      report();
    };
  }, [playing]);

  async function afterUnlock() {
    await reload();
    show(await load(id));
  }

  // Chat floats over a live stream only. The server refuses it to anyone who
  // cannot watch (STREAM-11), and a replay has no audience to talk to.
  const chatting =
    data && data.hasAccess && data.stream.status === 'live' && data.stream.chat_enabled !== false ? data : null;

  // The panel (FEATURE_PLAN.md §14 decision 17): while a stream is live a
  // viewer who can watch may ask to join the creator on camera.
  const [fanPanel, setFanPanel] = useState<FanPanel | null>(null);
  const [panelRoom, setPanelRoom] = useState<PanelRoom | null>(null);
  const [panelError, setPanelError] = useState('');
  const [panelTick, setPanelTick] = useState(0);
  const watchingLive = Boolean(data?.hasAccess && status === 'live');
  // The creator watching their own stream is already on it, as the server says.
  const ownStream = Boolean(signedIn && data && signedIn.me.id === data.stream.creator.id);

  // A double tap on the picture sends a heart, from where it was tapped
  // (owner's request). Counted at once; a refusal takes it back off.
  const { bump, take } = reactions;
  const addFloat = floating.add;
  const heart = useCallback(
    (at: Point | undefined) => {
      if (streamId === undefined) return;
      bump(1);
      addFloat('heart', at);
      postReaction(streamId, 'heart')
        .then(take)
        .catch(() => bump(-1));
    },
    [streamId, bump, take, addFloat],
  );
  const onPictureTap = useDoubleTap(heart);
  useEffect(() => {
    if (!watchingLive || streamId === undefined) return;
    let cancelled = false;
    const pull = () =>
      api
        .get<{ data: FanPanel }>(`/api/v1/streams/${streamId}/panel`)
        .then((result) => !cancelled && setFanPanel(result?.data ?? null))
        // A missed check keeps what is shown; the next one tries again.
        .catch(() => {});
    pull();
    const timer = setInterval(pull, PANEL_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [watchingLive, streamId, panelTick]);

  // Accepted: fetch the token to go on camera in the stream's room.
  const accepted = fanPanel?.status === 'accepted';
  useEffect(() => {
    if (!accepted || panelRoom || streamId === undefined) return;
    let cancelled = false;
    api
      .post<{ data: PanelRoom }>(`/api/v1/streams/${streamId}/panel/token`)
      .then((result) => !cancelled && setPanelRoom(result.data))
      .catch((e) => !cancelled && setPanelError(messageOf(e)));
    return () => {
      cancelled = true;
    };
  }, [accepted, panelRoom, streamId]);

  async function askToJoin() {
    setPanelError('');
    try {
      await api.post(`/api/v1/streams/${streamId}/panel`);
    } catch (e) {
      setPanelError(messageOf(e));
    }
    setPanelTick((tick) => tick + 1);
  }

  async function stepOff() {
    setPanelError('');
    setPanelRoom(null);
    setFanPanel((current) => (current ? { ...current, status: 'left' } : current));
    try {
      await api.delete(`/api/v1/streams/${streamId}/panel`);
    } catch (e) {
      setPanelError(messageOf(e));
    }
    setPanelTick((tick) => tick + 1);
  }

  // On the panel: the stream's own room, with everyone on camera, in place of
  // the delayed Mux picture.
  if (data && accepted && panelRoom) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <LiveRoom
          serverUrl={panelRoom.livekit_host}
          token={panelRoom.token}
          title={data.stream.title}
          subtitle={fanPanel?.muted ? 'The creator muted your microphone' : 'You’re on the panel'}
          onLeave={stepOff}
          // Cameras start off; a guest turns theirs on when ready.
          startWithCamera={false}
          // Guests keep reading and writing the stream's chat while on camera.
          extra={
            data.stream.chat_enabled !== false ? <StreamChat streamId={data.stream.id} live overlay fill /> : undefined
          }
        />
      </>
    );
  }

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
          {watchingLive && !ownStream ? (
            // Screen readers use the reaction buttons; this layer is for the double tap.
            <Pressable
              testID="tap-to-react"
              accessible={false}
              onPress={onPictureTap}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          {watchingLive ? floating.layer : null}
          <KeyboardLift style={styles.overlay} pointerEvents="box-none">
            <SafeAreaView style={styles.overlayInner} pointerEvents="box-none">
              <TopBar data={loaded.data} reactions={loaded.data.stream.status === 'created' ? null : reactions.count} />
              <View style={styles.spacer} pointerEvents="none" />
              {watchingLive && !ownStream ? (
                <View style={styles.reactionSide} pointerEvents="box-none">
                  <ReactionBar
                    streamId={loaded.data.stream.id}
                    onSent={(key) => {
                      reactions.bump(1);
                      floating.add(key);
                    }}
                    onTotal={reactions.take}
                    onFailed={() => reactions.bump(-1)}
                  />
                </View>
              ) : null}
              {watchingLive && fanPanel && !ownStream ? (
                <PanelAsk panel={fanPanel} error={panelError} onAsk={askToJoin} onCancel={stepOff} />
              ) : null}
              {chatting ? (
                <StreamChat
                  streamId={chatting.stream.id}
                  live
                  overlay
                  onReaction={(event) => {
                    reactions.take(event.total);
                    floating.add(event.reaction);
                  }}
                />
              ) : null}
            </SafeAreaView>
          </KeyboardLift>
        </>
      )}
    </View>
  );
}

// Opened straight from a link or a notification, there is no screen behind this one.
const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** Ask to join the creator on camera, take the request back, or see why not. */
function PanelAsk({
  panel,
  error,
  onAsk,
  onCancel,
}: {
  panel: FanPanel;
  error: string;
  onAsk: () => void;
  onCancel: () => void;
}) {
  if (panel.status === 'removed') {
    return (
      <ThemedText type="small" style={[styles.light, styles.panelNote]}>
        The creator removed you from this panel.
      </ThemedText>
    );
  }

  const requested = panel.status === 'requested';
  if (!requested && !panel.available) return null;

  return (
    <View style={styles.panelRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={requested ? 'Requested. Tap to cancel your request' : 'Ask to join the panel'}
        onPress={requested ? onCancel : onAsk}
        style={({ pressed }) => [styles.panelButton, pressed && { opacity: 0.7 }]}>
        <SymbolView name={requested ? 'hourglass' : 'person.badge.plus'} tintColor="#fff" size={16} />
        <ThemedText type="smallBold" style={styles.light}>
          {requested ? 'Requested · Cancel' : 'Join panel'}
        </ThemedText>
      </Pressable>
      {error ? (
        <ThemedText type="small" style={[styles.light, styles.panelNote]}>
          {error}
        </ThemedText>
      ) : null}
    </View>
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
function TopBar({ data, reactions }: { data: StreamWatch; reactions: number | null }) {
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
      {reactions !== null ? <ReactionCount count={reactions} streamId={stream.id} /> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={leave} hitSlop={8} style={styles.close}>
        <SymbolView name="xmark" tintColor="#fff" size={18} />
      </Pressable>
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 };

const styles = StyleSheet.create({
  panelRow: { paddingHorizontal: Spacing.three, gap: Spacing.one, alignItems: 'flex-start' },
  panelButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    minHeight: 36,
    borderRadius: 18,
    paddingHorizontal: Spacing.three,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  panelNote: { paddingHorizontal: Spacing.three },
  screen: { flex: 1, backgroundColor: '#000' },
  centred: { flex: 1, justifyContent: 'center', gap: Spacing.three, padding: Spacing.four },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  overlayInner: { flex: 1, paddingBottom: Spacing.two },
  spacer: { flex: 1 },
  // Down the right of the picture, clear of the chat at the bottom.
  reactionSide: { position: 'absolute', right: Spacing.two, bottom: '38%' },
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
