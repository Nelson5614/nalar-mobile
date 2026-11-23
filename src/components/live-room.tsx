import {
  AudioSession,
  isTrackReference,
  LiveKitRoom,
  registerGlobals,
  useConnectionState,
  useLocalParticipant,
  useTracks,
  VideoTrack,
} from '@livekit/react-native';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { ConnectionState, Track } from 'livekit-client';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';

// WebRTC's globals, once, before any room is made.
registerGlobals();

type Props = {
  serverUrl: string;
  token: string;
  title: string;
  subtitle?: string;
  onLeave: () => void;
  // Drawn between the cameras and the buttons, such as a stream's chat on its
  // panel. The cameras fit the space that is left.
  extra?: React.ReactNode;
};

/**
 * A live room for circle sessions and consultations, like the web's
 * LiveRoom.vue: everyone's camera in a grid, with microphone, camera, flip and
 * leave. The phone's audio session is held for as long as the room is open.
 */
export function LiveRoom({ serverUrl, token, title, subtitle, onLeave, extra }: Props) {
  const [problem, setProblem] = useState('');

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
      video
      onError={() => setProblem('We couldn’t connect to the room. Check your connection and try again.')}
      onDisconnected={() => setProblem('The room has closed.')}>
      <Room title={title} subtitle={subtitle} onLeave={onLeave} extra={extra} />
    </LiveKitRoom>
  );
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
}: {
  title: string;
  subtitle?: string;
  onLeave: () => void;
  extra?: React.ReactNode;
}) {
  const state = useConnectionState();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }]);
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const { facing, flip } = useCameraFlip();

  return (
    <SafeAreaView style={styles.fill}>
      {/* Typing in a chat lifts the room above the keyboard. */}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
        <View style={styles.header}>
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
        <ThemedText type="small" style={[styles.dim, styles.count]}>
          {`${tracks.length} in the room`}
        </ThemedText>

        <CameraGrid tracks={tracks} facing={facing} />
        {extra}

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
          <Control label="Flip camera" symbol="arrow.triangle.2.circlepath.camera.fill" onPress={flip} />
          <Control label="Leave" symbol="phone.down.fill" onPress={onLeave} danger />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/**
 * Everyone's camera, one under another for two, two by two for more, with a
 * name on each and an initial for a camera that is off. Shared by the call
 * rooms and the creator's stream panel.
 */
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
      {tracks.map((track) => {
        const name = track.participant.name || 'Guest';
        const local = track.participant.isLocal;
        return (
          <View
            key={`${track.participant.identity}-camera`}
            testID="camera-tile"
            style={[styles.tile, tile ?? styles.full]}>
            {isTrackReference(track) ? (
              <VideoTrack
                trackRef={track}
                style={StyleSheet.absoluteFill}
                objectFit="cover"
                mirror={local && facing === 'user'}
              />
            ) : (
              <View style={[StyleSheet.absoluteFill, styles.centered]}>
                <ThemedText style={styles.initials}>{name.charAt(0).toUpperCase()}</ThemedText>
              </View>
            )}
            <View style={styles.nameTag}>
              <ThemedText type="small" style={styles.light} numberOfLines={1}>
                {local ? `${name} (you)` : name}
              </ThemedText>
            </View>
          </View>
        );
      })}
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

export function Control({
  label,
  symbol,
  onPress,
  danger = false,
}: {
  label: string;
  symbol: SFSymbol;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.control, danger && styles.danger, pressed && { opacity: 0.7 }]}>
      <SymbolView name={symbol} tintColor="#fff" size={22} />
    </Pressable>
  );
}

// The grid's side padding and the gap between tiles, in points.
const GRID_PADDING = 4;
const GRID_GAP = 4;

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
  veil: { backgroundColor: 'rgba(0,0,0,0.6)' },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 20, paddingVertical: 16 },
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
