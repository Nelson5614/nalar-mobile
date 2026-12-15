import {
  AudioSession,
  isTrackReference,
  LiveKitRoom,
  useConnectionState,
  useLocalParticipant,
  useTracks,
  VideoTrack,
} from '@livekit/react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from '@/components/icon';
import { ConnectionState, Track } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AudioOutputControl, avatarOf, CameraGrid, Control, RoomMessage, useCameraFlip } from '@/components/live-room';
import { PanelSheet, type PanelState } from '@/components/panel-sheet';
import { StreamChat } from '@/components/stream-chat';
import { ReactionCount, useFloatingReactions, useReactionCount } from '@/components/stream-reactions';
import { ThemedText } from '@/components/themed-text';
import { Avatar, KeyboardLift } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

type Room = { token: string; livekit_host: string };
type Phase = 'preview' | 'starting' | 'live';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// Opened straight from a link or a notification, there is no screen behind this one.
const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

// How often to ask whether Mux has picked the stream up, and is still showing it.
const POLL_MS = 3000;
// How often to check who is asking to join the panel; inside the server's limit.
const PANEL_POLL_MS = 5000;

/**
 * Broadcasting from the phone camera. The camera opens as a preview in the
 * stream's LiveKit room; "Go live" asks the server to forward it to Mux, and
 * the stream shows as LIVE once Mux is receiving it, as the web studio does.
 */
export default function StreamBroadcast() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  const [room, setRoom] = useState<Room | null>(null);
  const [problem, setProblem] = useState('');

  // A phone set down must not lock: iOS would suspend the camera and viewers
  // would watch a frozen frame (STREAM-47).
  useKeepAwake();

  useEffect(() => {
    let cancelled = false;
    api
      .post<{ data: Room }>(`/api/v1/creator/streams/${id}/phone/token`)
      .then((response) => !cancelled && setRoom(response.data))
      .catch((e) => !cancelled && setProblem(messageOf(e)));
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    AudioSession.startAudioSession();
    return () => {
      AudioSession.stopAudioSession();
    };
  }, []);

  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ headerShown: false }} />
      {problem ? (
        <RoomMessage message={problem} onBack={leave} />
      ) : room ? (
        <LiveKitRoom
          serverUrl={room.livekit_host}
          token={room.token}
          connect
          audio
          // The camera stays off until the creator turns it on (the owner's choice).
          video={false}
          options={BROADCAST_OPTIONS}
          onError={() => setProblem('We couldn’t open your camera stream. Check your connection and try again.')}>
          <Broadcast id={id} title={title ?? 'Live stream'} onEnded={setProblem} />
        </LiveKitRoom>
      ) : (
        <ActivityIndicator color="#fff" style={styles.fill} />
      )}
    </View>
  );
}

// LiveKit's defaults sent the camera as three layers encoded at once, in
// software, and it stuttered on the owner's phone as the screen share had
// (MOBILE-21). Only LiveKit's server watches this room, taking one feed for
// Mux at 720p and 30 fps, so one layer at that size, in H.264, which phones
// encode in hardware (STREAM-62).
const BROADCAST_OPTIONS = {
  videoCaptureDefaults: { resolution: { width: 1280, height: 720, frameRate: 30 } },
  publishDefaults: {
    simulcast: false,
    videoCodec: 'h264' as const,
    videoEncoding: { maxBitrate: 2_500_000, maxFramerate: 30 },
  },
};

function Broadcast({ id, title, onEnded }: { id: string; title: string; onEnded: (message: string) => void }) {
  const state = useConnectionState();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }]);
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const { facing, flip } = useCameraFlip();
  // Guests on the panel split the screen: cameras above, chat below.
  const split = tracks.length > 1;
  // The creator decides whether viewers may chat (the owner's request).
  const [chatOn, setChatOn] = useState(true);

  async function toggleChat() {
    const next = !chatOn;
    setChatOn(next);
    setError('');
    try {
      await api.patch(`/api/v1/creator/streams/${id}`, { chat_enabled: next });
    } catch (e) {
      setChatOn(!next);
      setError(e instanceof ApiError ? e.message : 'We couldn\u2019t change the chat. Please try again.');
    }
  }
  const [phase, setPhase] = useState<Phase>('preview');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [liveSince, setLiveSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const ending = useRef(false);
  // STREAM-60: the stream's reactions, from each status check and, with chat
  // on, live from the chat's channel.
  const reactions = useReactionCount(0);
  const floating = useFloatingReactions();
  const takeReactions = reactions.take;
  const onReaction = (event: { reaction: string; total?: number }) => {
    reactions.take(event.total);
    floating.add(event.reaction);
  };

  const camera = tracks.find((track) => track.participant.isLocal);
  const [panel, setPanel] = useState<PanelState | null>(null);
  const [panelShown, setPanelShown] = useState(false);
  const [panelTick, setPanelTick] = useState(0);

  // The panel (FEATURE_PLAN.md §14 decision 17): who is asking and who is on
  // camera, checked every few seconds while on air and after each change.
  useEffect(() => {
    if (phase === 'preview') return;
    let cancelled = false;
    const pull = () =>
      api
        .get<{ data: PanelState }>(`/api/v1/creator/streams/${id}/panel`)
        .then((result) => !cancelled && setPanel(result?.data?.requests ? result.data : null))
        // A missed check keeps what is shown; the next one tries again.
        .catch(() => {});
    pull();
    const timer = setInterval(pull, PANEL_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [phase, id, panelTick]);
  const asking = panel?.requests.length ?? 0;

  // Once on air, follow the stream's status: starting until Mux receives it,
  // then live, and a message if it ends some other way (the web, a dropout).
  useEffect(() => {
    if (phase === 'preview') return;
    let cancelled = false;

    async function check() {
      try {
        const { data } = await api.get<{ data: { status: string; chat_enabled?: boolean; reactions_count?: number } }>(
          `/api/v1/creator/streams/${id}`,
        );
        if (cancelled || ending.current) return;
        if (typeof data.chat_enabled === 'boolean') setChatOn(data.chat_enabled);
        takeReactions(data.reactions_count);
        if (data.status === 'live') {
          setPhase('live');
          setLiveSince((since) => since ?? Date.now());
        } else if (data.status === 'ended') {
          onEnded('Your stream has ended.');
        }
      } catch {
        // A missed check is retried on the next tick.
      }
    }

    check();
    const timer = setInterval(check, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [phase, id, onEnded, takeReactions]);

  useEffect(() => {
    if (!liveSince) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [liveSince]);

  async function goLive() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.post(`/api/v1/creator/streams/${id}/phone/broadcast`);
      setPhase('starting');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  function end() {
    Alert.alert('End your stream?', 'Viewers will see that the stream has ended.', [
      { text: 'Keep streaming', style: 'cancel' },
      {
        text: 'End stream',
        style: 'destructive',
        onPress: async () => {
          ending.current = true;
          setError('');
          try {
            await api.post(`/api/v1/creator/streams/${id}/end`);
          } catch (e) {
            // Leaving now would keep the stream LIVE with no way to end it
            // from the phone, so stay and let the creator try again (STREAM-58).
            ending.current = false;
            setError(messageOf(e));
            return;
          }
          leave();
        },
      },
    ]);
  }

  const close = () => (phase === 'preview' ? leave() : end());

  return (
    <View style={styles.fill}>
      {split ? null : camera && isTrackReference(camera) && isCameraEnabled ? (
        <VideoTrack trackRef={camera} style={StyleSheet.absoluteFill} objectFit="cover" mirror={facing === 'user'} />
      ) : (
        // Camera off: the creator's picture, not the camera's last frame (MOBILE-18).
        <View style={[StyleSheet.absoluteFill, styles.cameraOff]}>
          <Avatar uri={avatarOf(localParticipant)} name={localParticipant.name || 'You'} size={120} />
        </View>
      )}

      <KeyboardLift style={styles.overlay} pointerEvents="box-none">
        <SafeAreaView style={styles.overlayInner} pointerEvents="box-none">
          <View style={styles.top}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={phase === 'preview' ? 'Close' : 'End stream and close'}
              onPress={close}
              hitSlop={8}
              style={styles.close}>
              <SymbolView name="xmark" tintColor="#fff" size={18} />
            </Pressable>
            <ThemedText type="smallBold" style={[styles.light, styles.title]} numberOfLines={1}>
              {title}
            </ThemedText>
            {phase === 'preview' ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={chatOn ? 'Turn chat off' : 'Turn chat on'}
                accessibilityState={{ selected: chatOn }}
                onPress={toggleChat}
                hitSlop={8}
                style={[styles.close, !chatOn && styles.chatOff]}>
                <SymbolView
                  name="bubble.left.and.bubble.right.fill"
                  tintColor={chatOn ? '#fff' : '#9ca3af'}
                  size={16}
                />
              </Pressable>
            )}
            <View style={[styles.pill, phase === 'live' ? styles.livePill : styles.idlePill]}>
              <ThemedText type="smallBold" style={styles.light}>
                {phase === 'live' ? 'LIVE' : phase === 'starting' ? 'Starting…' : 'Preview'}
              </ThemedText>
            </View>
            {phase === 'live' ? <ReactionCount count={reactions.count} streamId={Number(id)} /> : null}
          </View>
          {liveSince ? (
            <ThemedText type="small" style={[styles.light, styles.elapsed]}>
              {elapsed(now - liveSince)}
            </ThemedText>
          ) : null}
          {phase === 'live' ? floating.layer : null}

          {split ? (
            // Guests on the panel: one column, as in a guest's own room, so
            // the chat cannot grow over the cameras. Cameras in the top half,
            // as the viewers see them; the chat in the bottom half.
            <>
              <View testID="split-cameras" style={styles.splitHalf}>
                <CameraGrid tracks={tracks} facing={facing} />
              </View>
              <View testID="split-chat" style={styles.splitChat}>
                {phase === 'preview' || !chatOn ? null : (
                  <StreamChat streamId={Number(id)} live={phase === 'live'} overlay fill onReaction={onReaction} />
                )}
              </View>
            </>
          ) : (
            <>
              <View style={styles.spacer} pointerEvents="none">
                {state !== ConnectionState.Connected ? (
                  <ThemedText style={styles.light}>
                    {state === ConnectionState.Reconnecting ? 'Reconnecting…' : 'Opening your camera…'}
                  </ThemedText>
                ) : null}
              </View>

              {/* Viewers' chat over the camera once on air; the creator can answer from here. */}
              {phase === 'preview' || !chatOn ? null : (
                <StreamChat streamId={Number(id)} live={phase === 'live'} overlay onReaction={onReaction} />
              )}
            </>
          )}
          {error ? <ThemedText style={[styles.light, styles.error]}>{error}</ThemedText> : null}
          <View style={styles.controls}>
            <Control
              label={isMicrophoneEnabled ? 'Mute microphone' : 'Turn microphone on'}
              symbol={isMicrophoneEnabled ? 'mic.fill' : 'mic.slash.fill'}
              onPress={() => localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)}
            />
            {phase === 'preview' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Go live"
                accessibilityState={{ busy, disabled: busy || state !== ConnectionState.Connected }}
                disabled={busy || state !== ConnectionState.Connected}
                onPress={goLive}
                style={({ pressed }) => [styles.main, styles.goLive, (pressed || busy) && styles.pressed]}>
                {busy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <ThemedText type="smallBold" style={styles.light}>
                    Go live
                  </ThemedText>
                )}
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="End stream"
                onPress={end}
                style={({ pressed }) => [styles.main, styles.endButton, pressed && styles.pressed]}>
                <ThemedText type="smallBold" style={styles.light}>
                  End
                </ThemedText>
              </Pressable>
            )}
            {phase !== 'preview' && panel?.available ? (
              <View>
                <Control
                  label={asking ? `Panel, ${asking} asking to join` : 'Panel'}
                  symbol="person.2.fill"
                  onPress={() => setPanelShown(true)}
                />
                {asking ? (
                  <View style={styles.badge} pointerEvents="none">
                    <ThemedText type="smallBold" style={styles.light}>
                      {asking}
                    </ThemedText>
                  </View>
                ) : null}
              </View>
            ) : null}
            <Control
              label={isCameraEnabled ? 'Turn camera off' : 'Turn camera on'}
              symbol={isCameraEnabled ? 'video.fill' : 'video.slash.fill'}
              onPress={() => localParticipant.setCameraEnabled(!isCameraEnabled)}
            />
            <Control label="Flip camera" symbol="arrow.triangle.2.circlepath.camera.fill" onPress={flip} />
            {/* Panel guests are heard through this room too. */}
            <AudioOutputControl onProblem={setError} />
          </View>
          {panel ? (
            <PanelSheet
              visible={panelShown}
              streamId={Number(id)}
              panel={panel}
              onChange={() => setPanelTick((tick) => tick + 1)}
              onClose={() => setPanelShown(false)}
            />
          ) : null}
        </SafeAreaView>
      </KeyboardLift>
    </View>
  );
}

function elapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const seconds = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'space-between' },
  overlayInner: { flex: 1, justifyContent: 'space-between' },
  light: { color: '#fff' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8 },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 },
  pill: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  livePill: { backgroundColor: '#dc2626' },
  idlePill: { backgroundColor: 'rgba(0,0,0,0.55)' },
  elapsed: { alignSelf: 'flex-end', paddingHorizontal: 16, paddingTop: 4 },
  spacer: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  error: { textAlign: 'center', paddingHorizontal: 24, paddingBottom: 8 },
  // Five buttons once live (microphone, End, Panel, camera, flip) ran off a
  // phone's width at 24-point gaps and a 120-point End: about 440 points on
  // phones of 360 to 412. Sized to fit 360, and wrapping rather than
  // overflowing on anything narrower.
  controls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    gap: 12,
    paddingVertical: 16,
    paddingHorizontal: 12,
  },
  main: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  goLive: { backgroundColor: '#dc2626', paddingHorizontal: 24 },
  endButton: { backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 2, borderColor: '#dc2626', paddingHorizontal: 20 },
  pressed: { opacity: 0.7 },
  cameraOff: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#111' },
  // With guests: cameras in the top half, the chat on a dark bottom half.
  splitHalf: { flex: 1 },
  splitChat: { backgroundColor: '#111', paddingTop: 8 },
  chatOff: { opacity: 0.6 },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
