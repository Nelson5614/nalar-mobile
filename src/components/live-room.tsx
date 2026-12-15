import {
  AudioSession,
  isTrackReference,
  LiveKitRoom,
  registerGlobals,
  useConnectionState,
  useDataChannel,
  useIsMuted,
  useIsSpeaking,
  useLocalParticipant,
  useTracks,
  VideoTrack,
} from '@livekit/react-native';
import { SymbolView, type IconName } from '@/components/icon';
import { ConnectionState, LocalVideoTrack, Track } from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OptionsSheet } from '@/components/options-sheet';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, KeyboardLift } from '@/components/ui';
import { startCallService, stopCallService } from '@/lib/call-service';

// WebRTC's globals, once, before any room is made.
registerGlobals();

// The web call's raise-hand message (Circles/LiveRoom.vue), sent on LiveKit's
// data channel, so a phone and a browser in one call see each other's hands.
// The message is plain ASCII JSON, so it is turned into bytes by hand.
const toBytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const fromBytes = (data: Uint8Array) => String.fromCharCode(...Array.from(data));

/** Who has a hand up, kept in step with the room's raise-hand messages. */
function useRaisedHands() {
  const [mine, setMine] = useState(false);
  const [others, setOthers] = useState<Record<string, boolean>>({});

  const onMessage = useCallback((message: { payload: Uint8Array; from?: { identity: string } }) => {
    try {
      const data = JSON.parse(fromBytes(message.payload));
      const who = message.from?.identity;
      if (data?.type === 'raise_hand' && who) setOthers((current) => ({ ...current, [who]: Boolean(data.raised) }));
    } catch {
      // Not a message this room understands.
    }
  }, []);
  const { send } = useDataChannel(onMessage);

  function toggle() {
    const raised = !mine;
    setMine(raised);
    Promise.resolve(send(toBytes(JSON.stringify({ type: 'raise_hand', raised })), { reliable: true })).catch(() => {});
  }

  return { mine, others, toggle };
}

type Props = {
  serverUrl: string;
  token: string;
  title: string;
  subtitle?: string;
  onLeave: () => void;
  // Drawn between the cameras and the buttons, such as a stream's chat on its
  // panel. The cameras fit the space that is left.
  extra?: React.ReactNode;
  // A stream's panel starts with the camera off (the owner's choice); circle
  // sessions and consultations start with it on.
  startWithCamera?: boolean;
  // A call held at the app's root (components/call) shrinks to a floating
  // window and back. The room stays connected through both.
  minimised?: boolean;
  onMinimise?: () => void;
  onExpand?: () => void;
};

/**
 * A live room for circle sessions and consultations, like the web's
 * LiveRoom.vue: everyone's camera in a grid, with microphone, camera, flip and
 * leave. The phone's audio session is held for as long as the room is open.
 */
export function LiveRoom({
  serverUrl,
  token,
  title,
  subtitle,
  onLeave,
  extra,
  startWithCamera = true,
  minimised = false,
  onMinimise,
  onExpand,
}: Props) {
  const [problem, setProblem] = useState('');

  // A dropped call shows its message full size, not in the small window.
  useEffect(() => {
    if (problem && minimised) onExpand?.();
  }, [problem, minimised, onExpand]);

  useEffect(() => {
    AudioSession.startAudioSession();
    return () => {
      AudioSession.stopAudioSession();
    };
  }, []);

  if (problem) return <RoomMessage message={problem} onBack={onLeave} />;

  return (
    <LiveKitRoom
      serverUrl={serverUrl}
      token={token}
      connect
      audio
      video={startWithCamera}
      onError={() => setProblem('We couldn’t connect to the room. Check your connection and try again.')}
      onDisconnected={() => setProblem('The room has closed.')}>
      <KeepCallAlive title={title} />
      {minimised ? (
        <MiniRoom onExpand={onExpand} onLeave={onLeave} />
      ) : (
        <Room title={title} subtitle={subtitle} onLeave={onLeave} extra={extra} onMinimise={onMinimise} />
      )}
    </LiveKitRoom>
  );
}

/**
 * Keeps the call running while Nalar is in the background on Android, from
 * the first connect until the call ends; a reconnect does not stop it. Without
 * it Android pauses Nalar behind its own screen share prompt and the call drops.
 */
function KeepCallAlive({ title }: { title: string }) {
  const state = useConnectionState();
  const started = useRef(false);

  useEffect(() => {
    if (state === ConnectionState.Connected && !started.current) {
      started.current = true;
      startCallService(title);
    }
  }, [state, title]);

  useEffect(
    () => () => {
      if (started.current) stopCallService();
    },
    [],
  );

  return null;
}

/** A message on the room's black background, with a way out. */
export function RoomMessage({ message, onBack }: { message: string; onBack: () => void }) {
  return (
    <SafeAreaView style={[styles.fill, styles.centered]}>
      <ThemedText style={[styles.light, styles.message]}>{message}</ThemedText>
      <Button label="Go back" onPress={onBack} />
    </SafeAreaView>
  );
}

/** Which camera the phone is using, and a way to switch to the other. Used inside a LiveKitRoom. */
export function useCameraFlip() {
  const { localParticipant } = useLocalParticipant();
  const [facing, setFacing] = useState<'user' | 'environment'>('user');

  async function flip() {
    const next = facing === 'user' ? 'environment' : 'user';
    const camera = localParticipant.getTrackPublication(Track.Source.Camera)?.track as
      { restartTrack?: (options: { facingMode: string }) => Promise<void> } | undefined;
    try {
      await camera?.restartTrack?.({ facingMode: next });
      setFacing(next);
    } catch {
      // The other camera is not there (a simulator, an old phone); keep this one.
    }
  }

  return { facing, flip };
}

function Room({
  title,
  subtitle,
  onLeave,
  extra,
  onMinimise,
}: {
  title: string;
  subtitle?: string;
  onLeave: () => void;
  extra?: React.ReactNode;
  onMinimise?: () => void;
}) {
  const state = useConnectionState();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }]);
  const screens = useTracks([Track.Source.ScreenShare], { onlySubscribed: true });
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const { facing, flip } = useCameraFlip();
  const hands = useRaisedHands();
  const [showPeople, setShowPeople] = useState(false);
  const [shareNote, setShareNote] = useState('');
  // Your own shared screen comes back as a track too; shown to you it would mirror itself.
  const othersScreens = screens.filter((screen) => !screen.participant.isLocal);

  // Android shows its own "start recording or casting" prompt; saying no rejects.
  // iPhone needs a broadcast extension first, so the button is Android only.
  async function toggleShare() {
    setShareNote('');
    // A share started on a dropped connection is lost when the call comes back.
    if (!isScreenShareEnabled && state !== ConnectionState.Connected) {
      setShareNote('Wait until the call reconnects, then try again.');
      return;
    }
    if (isScreenShareEnabled) {
      await localParticipant.setScreenShareEnabled(false).catch(() => {});
      return;
    }
    let captured: { stop: () => void } | undefined;
    try {
      // LiveKit's own share asks in the browser's terms, which Android ignores,
      // so the whole screen (1260x2800 on the owner's phone) was encoded twice
      // in software and arrived at a frame a second. Android takes its own scale.
      // registerGlobals() above put WebRTC's capture on navigator.mediaDevices.
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        // Entire screen only (Android 14 and later offer one app too, which sent
        // no picture: the capture never receives that app's frames).
        android: { resolutionScale: SHARE_SCALE, createConfigForDefaultDisplay: true },
      } as never);
      [captured] = stream.getVideoTracks();
      const track = new LocalVideoTrack(captured as unknown as MediaStreamTrack, undefined, false);
      track.source = Track.Source.ScreenShare;
      await localParticipant.publishTrack(track, {
        source: Track.Source.ScreenShare,
        simulcast: false,
        screenShareEncoding: SHARE_ENCODING,
      });
    } catch {
      captured?.stop();
      setShareNote('Screen sharing didn’t start.');
    }
  }

  const people = tracks.map((track) => {
    const p = track.participant;
    return {
      identity: p.identity,
      name: p.name || 'Guest',
      local: p.isLocal,
      hand: p.isLocal ? hands.mine : Boolean(hands.others[p.identity]),
    };
  });
  const raised = people.filter((person) => person.hand);
  const stage = othersScreens.length ? (
    <ScreenStage screen={othersScreens[0]} tracks={tracks} facing={facing} />
  ) : (
    <CameraGrid tracks={tracks} facing={facing} />
  );

  return (
    <SafeAreaView style={styles.fill}>
      {/* Typing in a chat lifts the room above the keyboard. */}
      <KeyboardLift style={styles.fill}>
        <View style={styles.header}>
          {onMinimise ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Minimise call"
              hitSlop={8}
              onPress={onMinimise}
              style={({ pressed }) => [styles.minimise, pressed && { opacity: 0.7 }]}>
              <SymbolView name="chevron.down" tintColor="#fff" size={20} />
            </Pressable>
          ) : null}
          <View style={styles.headerText}>
            <ThemedText type="smallBold" style={styles.light} numberOfLines={1}>
              {title}
            </ThemedText>
            {subtitle ? (
              <ThemedText type="small" style={styles.dim} numberOfLines={1}>
                {subtitle}
              </ThemedText>
            ) : null}
          </View>
          <View style={styles.livePill}>
            <ThemedText type="smallBold" style={styles.light}>
              Live
            </ThemedText>
          </View>
        </View>
        {/* As the web's participants button: the count opens who is here. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${tracks.length} in the room. Show who`}
          hitSlop={8}
          onPress={() => setShowPeople(true)}
          style={({ pressed }) => [styles.count, pressed && { opacity: 0.6 }]}>
          <ThemedText type="small" style={styles.dim}>
            {`${tracks.length} in the room`}
          </ThemedText>
        </Pressable>

        {extra ? (
          <>
            {/* With chat the screen splits: the panel above, the chat below. */}
            <View testID="room-cameras" style={styles.half}>
              {stage}
            </View>
            <View testID="room-chat" style={styles.chatHalf}>
              {extra}
            </View>
          </>
        ) : (
          stage
        )}

        {raised.length ? (
          <View style={styles.hands}>
            <SymbolView name="hand.raised.fill" tintColor="#854d0e" size={16} />
            <ThemedText type="small" style={styles.handsText} numberOfLines={1}>
              {`Hand raised: ${raised.map((person) => person.name).join(', ')}`}
            </ThemedText>
          </View>
        ) : null}

        {isScreenShareEnabled ? (
          <View style={styles.sharingBar}>
            <SymbolView name="rectangle.on.rectangle" tintColor="#fff" size={16} />
            <ThemedText type="small" style={styles.light}>
              You’re sharing your screen
            </ThemedText>
          </View>
        ) : null}
        {shareNote ? (
          <ThemedText type="small" style={[styles.dim, styles.shareNote]}>
            {shareNote}
          </ThemedText>
        ) : null}

        {state !== ConnectionState.Connected ? (
          <View style={[StyleSheet.absoluteFill, styles.centered, styles.veil]} pointerEvents="none">
            <ThemedText style={styles.light}>
              {state === ConnectionState.Reconnecting ? 'Reconnecting…' : 'Connecting…'}
            </ThemedText>
          </View>
        ) : null}

        <View style={styles.controls}>
          <Control
            label={isMicrophoneEnabled ? 'Mute microphone' : 'Turn microphone on'}
            symbol={isMicrophoneEnabled ? 'mic.fill' : 'mic.slash.fill'}
            onPress={() => localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)}
          />
          <Control
            label={isCameraEnabled ? 'Turn camera off' : 'Turn camera on'}
            symbol={isCameraEnabled ? 'video.fill' : 'video.slash.fill'}
            onPress={() => localParticipant.setCameraEnabled(!isCameraEnabled)}
          />
          <AudioOutputControl onProblem={setShareNote} />
          <Control label="Flip camera" symbol="arrow.triangle.2.circlepath.camera.fill" onPress={flip} />
          {Platform.OS === 'android' ? (
            <Control
              label={isScreenShareEnabled ? 'Stop sharing' : 'Share screen'}
              symbol={isScreenShareEnabled ? 'rectangle.on.rectangle.slash' : 'rectangle.on.rectangle'}
              onPress={toggleShare}
              active={isScreenShareEnabled}
            />
          ) : null}
          <Control
            label={hands.mine ? 'Lower hand' : 'Raise hand'}
            symbol="hand.raised.fill"
            onPress={hands.toggle}
            active={hands.mine}
          />
          <Control label="Leave" symbol="phone.down.fill" onPress={onLeave} danger />
        </View>
      </KeyboardLift>

      <Modal visible={showPeople} transparent animationType="fade" onRequestClose={() => setShowPeople(false)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.backdrop}
          onPress={() => setShowPeople(false)}
        />
        <View style={styles.people}>
          <ThemedText type="smallBold" style={styles.light}>
            {`In this session (${people.length})`}
          </ThemedText>
          {people.map((person) => {
            const label = `${person.name}${person.local ? ' (you)' : ''}${person.hand ? ', hand raised' : ''}`;
            return (
              <View key={person.identity} accessibilityLabel={label} style={styles.person}>
                {person.hand ? <SymbolView name="hand.raised.fill" tintColor="#facc15" size={14} /> : null}
                <ThemedText type="small" style={styles.light} numberOfLines={1}>
                  {person.local ? `${person.name} (you)` : person.name}
                </ThemedText>
              </View>
            );
          })}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

/**
 * A screen someone shares, from the web or elsewhere: large, whole (not
 * cropped, so text stays readable), with everyone's camera in a strip below.
 * Before this the app drew cameras only, so a shared screen never showed.
 */
function ScreenStage({
  screen,
  tracks,
  facing,
}: {
  screen: ReturnType<typeof useTracks>[number];
  tracks: ReturnType<typeof useTracks>;
  facing: 'user' | 'environment';
}) {
  const name = screen.participant.isLocal ? 'You are' : `${screen.participant.name || 'Someone'} is`;

  return (
    <View style={styles.fill}>
      <View testID="shared-screen" style={styles.screen}>
        {isTrackReference(screen) ? (
          <VideoTrack trackRef={screen} style={StyleSheet.absoluteFill} objectFit="contain" />
        ) : null}
      </View>
      <ThemedText type="small" style={[styles.dim, styles.sharing]}>
        {`${name} sharing their screen`}
      </ThemedText>
      <ScrollView
        testID="camera-strip"
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.stripScroll}
        contentContainerStyle={styles.strip}>
        {tracks.map((track) => (
          <CameraTile
            key={`${track.participant.identity}-camera`}
            track={track}
            facing={facing}
            style={styles.stripTile}
            compact
          />
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * The call shrunk to a small window: the other person (or you, alone), a tap
 * to bring it back, and a way to hang up. Same room, so nothing reconnects.
 */
function MiniRoom({ onExpand, onLeave }: { onExpand?: () => void; onLeave: () => void }) {
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }]);
  const { facing } = useCameraFlip();
  const shown = tracks.find((track) => !track.participant.isLocal) ?? tracks[0];
  const name = shown?.participant.name || 'Guest';

  return (
    <View testID="call-mini" style={styles.mini}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Return to call with ${name}`}
        onPress={onExpand}
        style={styles.mini}>
        {shown ? <CameraTile track={shown} facing={facing} style={styles.mini} compact /> : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="End call"
        hitSlop={6}
        onPress={onLeave}
        style={({ pressed }) => [styles.miniEnd, pressed && { opacity: 0.7 }]}>
        <SymbolView name="phone.down.fill" tintColor="#fff" size={14} />
      </Pressable>
    </View>
  );
}

/**
 * Everyone's camera, one under another for two, two by two for more, with a
 * name on each and an initial for a camera that is off. Shared by the call
 * rooms and the creator's stream panel.
 */
/** The profile picture the server puts in a person's room pass, if any. */
export function avatarOf(participant: { metadata?: string }): string | null {
  try {
    const avatar = JSON.parse(participant.metadata || '{}').avatar;
    return typeof avatar === 'string' && avatar ? avatar : null;
  } catch {
    return null;
  }
}

export function CameraGrid({
  tracks,
  facing,
}: {
  tracks: ReturnType<typeof useTracks>;
  facing: 'user' | 'environment';
}) {
  // From three people the tiles are sized in points to fit the space the grid
  // actually has (STREAM-52: a percentage width came out at zero). The admin
  // can allow up to 8 guests, so 9 people: two to a row ran off the screen
  // and over the controls, so the layout picks two or three to a row,
  // whichever gives the bigger tiles that still all fit.
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [space, setSpace] = useState({ width: screenWidth, height: screenHeight });
  const many = tracks.length > 2;
  const tile = many ? fitTiles(tracks.length, space.width, space.height) : null;

  return (
    <View
      testID="camera-grid"
      onLayout={(e) => setSpace({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      style={[styles.grid, many && styles.gridWrap]}>
      {tracks.map((track) => (
        <CameraTile
          key={`${track.participant.identity}-camera`}
          track={track}
          facing={facing}
          style={tile ?? styles.full}
        />
      ))}
    </View>
  );
}

/**
 * One person in the grid. `useIsMuted` hears a camera go off or on, so the tile
 * shows the picture at once; reading the track while drawing froze the last
 * frame, because nothing redrew it (MOBILE-17).
 */
function CameraTile({
  track,
  facing,
  style,
  compact = false,
}: {
  track: ReturnType<typeof useTracks>[number];
  facing: 'user' | 'environment';
  style: object;
  // The floating window: a smaller picture and no name tag.
  compact?: boolean;
}) {
  const muted = useIsMuted(track);
  const micMuted = useIsMuted({ participant: track.participant, source: Track.Source.Microphone });
  const speaking = useIsSpeaking(track.participant) && !micMuted;
  const name = track.participant.name || 'Guest';
  const local = track.participant.isLocal;

  return (
    <View testID="camera-tile" style={[styles.tile, style, speaking && styles.tileSpeaking]}>
      {isTrackReference(track) && !muted ? (
        <VideoTrack
          trackRef={track}
          style={StyleSheet.absoluteFill}
          objectFit="cover"
          mirror={local && facing === 'user'}
        />
      ) : (
        // Camera off: the person's profile picture, or their initials.
        <View style={[StyleSheet.absoluteFill, styles.centered]}>
          <Avatar uri={avatarOf(track.participant)} name={name} size={compact ? 48 : 72} />
        </View>
      )}
      {compact ? null : (
        <View style={styles.nameTag}>
          <ThemedText type="small" style={styles.light} numberOfLines={1}>
            {local ? `${name} (you)` : name}
          </ThemedText>
        </View>
      )}
      {micMuted ? (
        <View accessibilityLabel={`${name} is muted`} style={[styles.micBadge, styles.micMuted]}>
          <SymbolView name="mic.slash.fill" tintColor="#fff" size={14} />
        </View>
      ) : speaking ? (
        <SpeakingRings testID={`speaking-${track.participant.identity}`} label={`${name} is speaking`} />
      ) : null}
    </View>
  );
}

/** Rings that pulse out from a microphone while that person is speaking. */
function SpeakingRings({ testID, label }: { testID: string; label: string }) {
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const ring = (delay: number) => {
    const t = Animated.modulo(Animated.add(pulse, delay), 1);
    return {
      opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
      transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }) }],
    };
  };

  return (
    <View testID={testID} accessibilityLabel={label} style={styles.micBadgeSpot}>
      <Animated.View style={[styles.ring, ring(0)]} />
      <Animated.View style={[styles.ring, ring(0.5)]} />
      <View style={[styles.micBadge, styles.micSpeaking]}>
        <SymbolView name="mic.fill" tintColor="#fff" size={14} />
      </View>
    </View>
  );
}

/**
 * The biggest 3:4 tile for `count` people in a `width` by `height` space,
 * trying two and three to a row. The space's measured size already excludes
 * the grid's own padding only on the sides, so that is taken off here.
 */
export function fitTiles(count: number, width: number, height: number): { width: number; height: number } {
  let best = { width: 0, height: 0 };
  for (const columns of [2, 3]) {
    const rows = Math.ceil(count / columns);
    const byWidth = (width - GRID_PADDING * 2 - GRID_GAP * (columns - 1)) / columns;
    const byHeight = ((height - GRID_GAP * (rows - 1)) / rows) * (3 / 4);
    const tileWidth = Math.max(0, Math.min(byWidth, byHeight));
    if (tileWidth > best.width) best = { width: tileWidth, height: (tileWidth * 4) / 3 };
  }
  return best;
}

const OUTPUT_NAMES: Record<string, string> = {
  speaker: 'Speaker',
  earpiece: 'Phone earpiece',
  headset: 'Headphones',
  bluetooth: 'Bluetooth',
};

/**
 * Where the call's sound plays. Android lists what the phone has (speaker,
 * earpiece, wired headphones, Bluetooth) and switches to the one picked; iOS
 * only lets an app force the speaker, so there Apple's own picker opens, which
 * covers AirPods, Bluetooth and the speaker.
 */
export function AudioOutputControl({ onProblem }: { onProblem: (message: string) => void }) {
  const [outputs, setOutputs] = useState<string[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const failed = () => onProblem('We couldn’t change where the sound plays. Please try again.');

  async function open() {
    if (Platform.OS === 'ios') {
      AudioSession.showAudioRoutePicker().catch(failed);
      return;
    }
    try {
      const found = (await AudioSession.getAudioOutputs()).filter((id) => OUTPUT_NAMES[id]);
      if (!found.length) return failed();
      setOutputs(found);
    } catch {
      failed();
    }
  }

  async function choose(id: string) {
    setOutputs(null);
    try {
      await AudioSession.selectAudioOutput(id);
      setCurrent(id);
    } catch {
      failed();
    }
  }

  return (
    <>
      <Control label="Choose where the sound plays" symbol="speaker.wave.2.fill" onPress={open} />
      <OptionsSheet
        visible={outputs !== null}
        title="Play sound through"
        options={(outputs ?? []).map((id) => ({
          text: `${id === current ? '✓ ' : ''}${OUTPUT_NAMES[id]}`,
          onPress: () => choose(id),
        }))}
        onClose={() => setOutputs(null)}
      />
    </>
  );
}

export function Control({
  label,
  symbol,
  onPress,
  danger = false,
  active = false,
}: {
  label: string;
  symbol: IconName;
  onPress: () => void;
  danger?: boolean;
  // Switched on, such as a raised hand.
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      accessibilityState={active ? { selected: true } : undefined}
      style={({ pressed }) => [
        styles.control,
        danger && styles.danger,
        active && styles.controlActive,
        pressed && { opacity: 0.7 },
      ]}>
      <SymbolView name={symbol} tintColor="#fff" size={22} />
    </Pressable>
  );
}

// A shared phone screen at half size is still sharper than the viewer's tile,
// and one 15 fps stream is what a phone can encode alongside its camera.
const SHARE_SCALE = 0.5;
const SHARE_ENCODING = { maxBitrate: 1_500_000, maxFramerate: 15 };

// The grid's side padding and the gap between tiles, in points.
const GRID_PADDING = 4;
const GRID_GAP = 4;
// The app's accent, as on the Sparks rail.
const SPEAKING = '#2DD4BF';

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  centered: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  light: { color: '#fff' },
  dim: { color: 'rgba(255,255,255,0.7)' },
  message: { textAlign: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8 },
  headerText: { flex: 1 },
  livePill: { backgroundColor: '#dc2626', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  count: { paddingHorizontal: 16, paddingBottom: 8 },
  grid: { flex: 1, gap: GRID_GAP, paddingHorizontal: GRID_PADDING },
  half: { flex: 1 },
  chatHalf: { backgroundColor: '#111', paddingTop: 8 },
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignContent: 'center' },
  tile: { backgroundColor: '#1f1f1f', borderRadius: 12, overflow: 'hidden' },
  full: { flex: 1 },
  initials: { color: '#fff', fontSize: 36, lineHeight: 42, fontWeight: 700 },
  nameTag: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    maxWidth: '90%',
  },
  tileSpeaking: { borderWidth: 2, borderColor: SPEAKING },
  micBadgeSpot: { position: 'absolute', top: 8, right: 8, width: 28, height: 28 },
  micBadge: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micMuted: { top: 8, right: 8, backgroundColor: 'rgba(220,38,38,0.9)' },
  micSpeaking: { backgroundColor: SPEAKING },
  ring: { position: 'absolute', width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: SPEAKING },
  veil: { backgroundColor: 'rgba(0,0,0,0.6)' },
  minimise: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mini: { flex: 1, borderRadius: 0 },
  miniEnd: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 16,
    paddingHorizontal: 8,
  },
  controlActive: { backgroundColor: '#ca8a04' },
  hands: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef9c3',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  handsText: { color: '#854d0e', flex: 1 },
  sharingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0D9488',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  shareNote: { textAlign: 'center', paddingVertical: 6 },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.5)' },
  people: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: '30%',
    maxHeight: '50%',
    backgroundColor: '#1f2937',
    borderRadius: 14,
    padding: 16,
    gap: 8,
  },
  person: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  screen: { flex: 1, backgroundColor: '#111', marginHorizontal: GRID_PADDING, borderRadius: 12, overflow: 'hidden' },
  sharing: { paddingHorizontal: 16, paddingVertical: 6 },
  stripScroll: { flexGrow: 0 },
  strip: { gap: GRID_GAP, paddingHorizontal: GRID_PADDING, paddingBottom: 4 },
  stripTile: { width: 84, height: 112 },
  control: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  danger: { backgroundColor: '#dc2626' },
});
