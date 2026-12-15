import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Alert, Platform, StyleSheet } from 'react-native';

import CircleLiveScreen from '@/app/circle/live';
import ConsultationRoomScreen from '@/app/consultations/room';
import { CallProvider } from '@/components/call';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockMic = jest.fn();
const mockCam = jest.fn();
let mockParams: Record<string, string> = {};
let mockState = 'connected';
let mockTracks: { participant: { identity: string; name: string; isLocal: boolean } }[] = [];
let mockMicOn = true;
const mockCamerasOff = new Set<string>();
const mockMicsOff = new Set<string>();
let mockScreens: { participant: { identity: string; name: string; isLocal: boolean }; source: string }[] = [];
const mockSend = jest.fn();
let mockOnData: ((message: { payload: Uint8Array; from?: { identity: string } }) => void) | undefined;
const mockSpeaking = new Set<string>();
const mockShare = jest.fn();
let mockSharing = false;
const mockStartCall = jest.fn();
const mockStopCall = jest.fn();
const mockPublish = jest.fn();
const mockScreenTrack = { kind: 'video', stop: jest.fn() };
const mockDisplayMedia = jest.fn();

jest.mock('@/lib/call-service', () => ({
  startCallService: (...args: unknown[]) => mockStartCall(...args),
  stopCallService: (...args: unknown[]) => mockStopCall(...args),
}));

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, []),
  router: {
    back: (...args: unknown[]) => mockBack(...args),
    push: jest.fn(),
    replace: (...args: unknown[]) => mockReplace(...args),
  },
  Stack: { Screen: () => null },
}));

const mockOutputs = jest.fn();
const mockSelectOutput = jest.fn();
const mockRoutePicker = jest.fn();

// LiveKit's native room, stood in for: the tests drive its state and tracks.
jest.mock('@livekit/react-native', () => ({
  registerGlobals: jest.fn(),
  AudioSession: {
    startAudioSession: jest.fn(),
    stopAudioSession: jest.fn(),
    getAudioOutputs: (...args: unknown[]) => mockOutputs(...args),
    selectAudioOutput: (...args: unknown[]) => mockSelectOutput(...args),
    showAudioRoutePicker: (...args: unknown[]) => mockRoutePicker(...args),
  },
  LiveKitRoom: ({ children }: { children: React.ReactNode }) => children,
  useConnectionState: () => mockState,
  useTracks: (sources: unknown[]) => (sources[0] === 'screen_share' ? mockScreens : mockTracks),
  // The web's raise-hand messages travel on LiveKit's data channel.
  useDataChannel: (onMessage: typeof mockOnData) => {
    mockOnData = onMessage;
    return { send: mockSend, isSending: false };
  },
  useLocalParticipant: () => ({
    localParticipant: {
      setMicrophoneEnabled: mockMic,
      setCameraEnabled: mockCam,
      setScreenShareEnabled: mockShare,
      publishTrack: mockPublish,
      getTrackPublication: () => undefined,
    },
    isMicrophoneEnabled: mockMicOn,
    isCameraEnabled: true,
    isScreenShareEnabled: mockSharing,
  }),
  isTrackReference: () => true,
  // LiveKit's own mute signal, per tile; a test switches a camera off by name.
  useIsMuted: (track: { participant: { identity: string }; source?: string; publication?: { isMuted?: boolean } }) =>
    track.source === 'microphone'
      ? mockMicsOff.has(track.participant.identity)
      : Boolean(track.publication?.isMuted) || mockCamerasOff.has(track.participant.identity),
  useIsSpeaking: (participant: { identity: string }) => mockSpeaking.has(participant.identity),
  VideoTrack: () => null,
}));
jest.mock('livekit-client', () => ({
  Track: { Source: { Camera: 'camera', Microphone: 'microphone', ScreenShare: 'screen_share' } },
  ConnectionState: { Connected: 'connected', Connecting: 'connecting', Reconnecting: 'reconnecting' },
  LocalVideoTrack: class {
    source = '';
    mediaStreamTrack: unknown;
    constructor(media: unknown) {
      this.mediaStreamTrack = media;
    }
  },
}));
// Android's own screen capture, which registerGlobals() puts on navigator
// in the app, asked for directly (see the sharing tests).
Object.defineProperty(globalThis.navigator, 'mediaDevices', {
  configurable: true,
  value: { getDisplayMedia: (...args: unknown[]) => mockDisplayMedia(...args) },
});

const roomData = { token: 'jwt', livekit_host: 'wss://live.test' };

beforeEach(() => {
  jest.clearAllMocks();
  mockCamerasOff.clear();
  mockMicsOff.clear();
  mockScreens = [];
  mockOnData = undefined;
  mockSpeaking.clear();
  mockState = 'connected';
  mockMicOn = true;
  mockSharing = false;
  mockTracks = [
    { participant: { identity: '6', name: 'Sarah Creator', isLocal: true } },
    { participant: { identity: '9', name: 'Thabo Fan', isLocal: false } },
  ];
});

// The web's circle LiveRoom.vue and consultation Room.vue, inside the app.
// Three or more people share the screen two by two. Sized with a percentage
// width the tiles came out at zero and the grid was blank, seen on a stream
// panel with three people; the size is now worked out from the screen.
describe('CameraGrid', () => {
  const { CameraGrid } = jest.requireActual('@/components/live-room');
  const { StyleSheet } = jest.requireActual('react-native');
  const people = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      participant: { identity: String(i), name: `P${i}`, isLocal: i === 0 },
    }));

  /** Renders the grid in a space of the given size, as the screen measures it. */
  async function inSpace(count: number, width: number, height: number) {
    await render(<CameraGrid tracks={people(count)} facing="user" />);
    await fireEvent(screen.getByTestId('camera-grid'), 'layout', { nativeEvent: { layout: { width, height } } });
    return screen.getAllByTestId('camera-tile').map((tile) => StyleSheet.flatten(tile.props.style));
  }

  // With a camera off, the owner asked for the person's profile picture.
  // The server puts it in each person's room pass as `metadata.avatar`.
  test('a camera that is off shows that person’s profile picture', async () => {
    const tracks = [
      { participant: { identity: '6', name: 'Sarah Creator', isLocal: true } },
      {
        participant: {
          identity: '9',
          name: 'Thabo Fan',
          isLocal: false,
          metadata: JSON.stringify({ avatar: 'https://cdn.nalar.africa/thabo.jpg' }),
        },
        publication: { isMuted: true },
      },
    ];
    await render(<CameraGrid tracks={tracks} facing="user" />);

    expect(screen.getByTestId('avatar-photo-Thabo Fan').props.source).toEqual([
      expect.objectContaining({ uri: 'https://cdn.nalar.africa/thabo.jpg' }),
    ]);
    expect(screen.queryByTestId('avatar-photo-Sarah Creator')).toBeNull();
  });

  // Switching a camera off froze its last frame: the tile read the track once
  // and never heard it go off. Each tile now asks LiveKit, which tells it.
  test('a camera switched off shows the picture, not its last frame', async () => {
    mockCamerasOff.add('9');
    await render(
      <CameraGrid
        tracks={[
          {
            participant: {
              identity: '9',
              name: 'Thabo Fan',
              isLocal: false,
              metadata: JSON.stringify({ avatar: 'https://cdn.nalar.africa/thabo.jpg' }),
            },
            publication: {},
          },
        ]}
        facing="user"
      />,
    );

    expect(screen.getByTestId('avatar-photo-Thabo Fan')).toBeTruthy();
  });

  // The owner: each tile shows whether that person is muted, and when they
  // are not, rings that pulse while they speak.
  test('a muted person’s tile shows the muted microphone, and no rings', async () => {
    mockMicsOff.add('9');
    mockSpeaking.add('9');
    await render(
      <CameraGrid
        tracks={people(2).map((t, i) =>
          i ? { ...t, participant: { ...t.participant, identity: '9', name: 'Thabo Fan' } } : t,
        )}
        facing="user"
      />,
    );

    expect(screen.getByLabelText('Thabo Fan is muted')).toBeTruthy();
    expect(screen.queryByTestId('speaking-9')).toBeNull();
  });

  test('a person speaking with the microphone on gets the rings, and no muted icon', async () => {
    mockSpeaking.add('9');
    await render(
      <CameraGrid tracks={[{ participant: { identity: '9', name: 'Thabo Fan', isLocal: false } }]} facing="user" />,
    );

    expect(screen.getByTestId('speaking-9')).toBeTruthy();
    expect(screen.getByLabelText('Thabo Fan is speaking')).toBeTruthy();
    expect(screen.queryByLabelText('Thabo Fan is muted')).toBeNull();
  });

  test('a quiet person with the microphone on shows neither', async () => {
    await render(
      <CameraGrid tracks={[{ participant: { identity: '9', name: 'Thabo Fan', isLocal: false } }]} facing="user" />,
    );

    expect(screen.queryByTestId('speaking-9')).toBeNull();
    expect(screen.queryByLabelText('Thabo Fan is muted')).toBeNull();
  });

  test('a camera that is off with no picture shows the person’s initials', async () => {
    await render(
      <CameraGrid
        tracks={[{ participant: { identity: '9', name: 'Thabo Fan', isLocal: false }, publication: { isMuted: true } }]}
        facing="user"
      />,
    );

    expect(screen.getByText('TF')).toBeTruthy();
  });

  test('with three people, two tiles to a row, each about half the width', async () => {
    const tiles = await inSpace(3, 402, 800);

    expect(tiles).toHaveLength(3);
    for (const style of tiles) {
      expect(style.width).toBeCloseTo((402 - 8 - 4) / 2);
      expect(style.height).toBeCloseTo((style.width * 4) / 3);
    }
  });

  // The admin can allow 8 guests: with the creator, 9 people. Two to a row ran
  // off the screen and over the controls; three by three fits.
  test('a full panel of nine fits in the space, three to a row, with nothing off screen', async () => {
    const tiles = await inSpace(9, 402, 600);

    expect(tiles).toHaveLength(9);
    const { width, height } = tiles[0];
    expect(width).toBeCloseTo((402 - 8 - 8) / 3);
    expect(height * 3 + 4 * 2).toBeLessThanOrEqual(600);
  });

  test('when the height is what runs out, tiles shrink to fit it', async () => {
    const tiles = await inSpace(6, 402, 300);

    for (const style of tiles) {
      expect(style.height * 2 + 4).toBeLessThanOrEqual(300);
    }
  });
});

// The stream panel puts the stream's chat in the room; everyone in it keeps
// their own microphone and camera buttons.
describe('LiveRoom', () => {
  const { LiveRoom } = jest.requireActual('@/components/live-room');
  const { Text } = jest.requireActual('react-native');

  test('shows what the screen adds between the cameras and the buttons, and the buttons work', async () => {
    await render(
      <LiveRoom
        serverUrl="wss://live.test"
        token="t"
        title="Panel"
        onLeave={jest.fn()}
        extra={<Text>the chat</Text>}
      />,
    );

    expect(screen.getByText('the chat')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Mute microphone' }));
    expect(mockMic).toHaveBeenCalledWith(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Turn camera off' }));
    expect(mockCam).toHaveBeenCalledWith(false);
  });

  // The owner: with chat, the screen splits in half, the panel above and the
  // chat below, rather than the chat crowding over the cameras.
  test('with chat, the cameras sit above the chat and take the room it leaves', async () => {
    await render(
      <LiveRoom
        serverUrl="wss://live.test"
        token="t"
        title="Panel"
        onLeave={jest.fn()}
        extra={<Text>the chat</Text>}
      />,
    );

    const cameras = StyleSheet.flatten(screen.getByTestId('room-cameras').props.style);
    const chat = StyleSheet.flatten(screen.getByTestId('room-chat').props.style);
    // The cameras take what the chat leaves: all of it until the first message
    // (the chat sizes itself, see stream-chat-test).
    expect(cameras.flex).toBe(1);
    expect(chat.flex).toBeUndefined();
    expect(within(screen.getByTestId('room-chat')).getByText('the chat')).toBeTruthy();
    expect(within(screen.getByTestId('room-cameras')).getAllByTestId('camera-tile')).toHaveLength(2);
  });

  test('without chat, the cameras have the whole room', async () => {
    await render(<LiveRoom serverUrl="wss://live.test" token="t" title="Circle" onLeave={jest.fn()} />);

    expect(screen.queryByTestId('room-chat')).toBeNull();
    expect(screen.getAllByTestId('camera-tile')).toHaveLength(2);
  });
});

// The web call's tools (Circles/LiveRoom.vue): a shared screen, raised hands
// and who is in the call. Phone and browser share one room, so each must
// understand the other.
describe('the call tools', () => {
  const { LiveRoom } = jest.requireActual('@/components/live-room');
  const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
  const text = (data: Uint8Array) => String.fromCharCode(...data);
  const renderRoom = () =>
    render(<LiveRoom serverUrl="wss://live.test" token="t" title="Portfolio review" onLeave={jest.fn()} />);

  test('a screen someone shares from the web shows large, with the cameras in a strip', async () => {
    mockScreens = [{ participant: { identity: '6', name: 'Sarah Creator', isLocal: false }, source: 'screen_share' }];
    await renderRoom();

    expect(screen.getByTestId('shared-screen')).toBeTruthy();
    expect(screen.getByText('Sarah Creator is sharing their screen')).toBeTruthy();
    expect(screen.getByTestId('camera-strip')).toBeTruthy();
    expect(screen.getAllByTestId('camera-tile')).toHaveLength(2);
  });

  test('with no screen shared, the cameras have the room', async () => {
    await renderRoom();

    expect(screen.queryByTestId('shared-screen')).toBeNull();
    expect(screen.getByTestId('camera-grid')).toBeTruthy();
  });

  test('raising a hand sends the web’s message and says so on screen', async () => {
    await renderRoom();

    await fireEvent.press(screen.getByRole('button', { name: 'Raise hand' }));

    expect(mockSend).toHaveBeenCalledWith(expect.any(Uint8Array), { reliable: true });
    expect(JSON.parse(text(mockSend.mock.calls[0][0]))).toEqual({ type: 'raise_hand', raised: true });
    expect(screen.getByText('Hand raised: Sarah Creator')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Lower hand' }));
    expect(JSON.parse(text(mockSend.mock.calls[1][0]))).toEqual({ type: 'raise_hand', raised: false });
    expect(screen.queryByText(/^Hand raised/)).toBeNull();
  });

  test('a hand raised by someone else, on the web or a phone, shows and goes', async () => {
    await renderRoom();

    await act(async () =>
      mockOnData?.({ payload: bytes('{"type":"raise_hand","raised":true}'), from: { identity: '9' } }),
    );
    expect(screen.getByText('Hand raised: Thabo Fan')).toBeTruthy();

    await act(async () =>
      mockOnData?.({ payload: bytes('{"type":"raise_hand","raised":false}'), from: { identity: '9' } }),
    );
    expect(screen.queryByText(/^Hand raised/)).toBeNull();
  });

  test('a message that is not a raised hand is ignored', async () => {
    await renderRoom();

    await act(async () => mockOnData?.({ payload: bytes('not json'), from: { identity: '9' } }));

    expect(screen.queryByText(/^Hand raised/)).toBeNull();
  });

  test('the count opens who is in the call, with their raised hands', async () => {
    await renderRoom();
    await act(async () =>
      mockOnData?.({ payload: bytes('{"type":"raise_hand","raised":true}'), from: { identity: '9' } }),
    );

    await fireEvent.press(screen.getByRole('button', { name: '2 in the room. Show who' }));

    expect(screen.getByText('In this session (2)')).toBeTruthy();
    expect(screen.getByLabelText('Sarah Creator (you)')).toBeTruthy();
    expect(screen.getByLabelText('Thabo Fan, hand raised')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('In this session (2)')).toBeNull();
  });
});

describe('a circle live session', () => {
  test('the host going live starts the session and opens the room', async () => {
    mockParams = { session: '12', title: 'Week one', host: '1', start: '1' };
    mockPost.mockResolvedValue({ ...roomData, session: { id: 12 } });

    await render(<CircleLive />);

    expect(mockPost).toHaveBeenCalledWith('/api/v1/circle-sessions/12/start');
    expect(await screen.findByText('Week one')).toBeTruthy();
    expect(screen.getByText('Thabo Fan')).toBeTruthy();
    expect(screen.getByText('2 in the room')).toBeTruthy();
  });

  test('a member records joining, then gets a token', async () => {
    mockParams = { session: '12', title: 'Week one' };
    mockPost.mockResolvedValue({});
    mockGet.mockResolvedValue(roomData);

    await render(<CircleLive />);

    await waitFor(() => expect(mockGet).toHaveBeenCalledWith('/api/v1/circle-sessions/12/token'));
    expect(mockPost).toHaveBeenCalledWith('/api/v1/circle-sessions/12/join');
  });

  test('leaving records it and goes back', async () => {
    mockParams = { session: '12', title: 'Week one' };
    mockPost.mockResolvedValue({});
    mockGet.mockResolvedValue(roomData);
    await render(<CircleLive />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Leave' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/circle-sessions/12/leave');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });

  test('the host can end the session for everyone', async () => {
    mockParams = { session: '12', title: 'Week one', host: '1' };
    mockGet.mockResolvedValue(roomData);
    mockPost.mockResolvedValue({});
    const alert = jest.spyOn(Alert, 'alert');
    await render(<CircleLive />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Leave' }));
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await buttons.find((button) => button.text === 'End for everyone')!.onPress!();

    expect(mockPost).toHaveBeenCalledWith('/api/v1/circle-sessions/12/end');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });

  // Picture-in-picture inside the app, as consultations have had.
  test('a session shrinks to the small window and carries on', async () => {
    mockParams = { session: '12', title: 'Week one' };
    mockPost.mockResolvedValue({});
    mockGet.mockResolvedValue(roomData);
    await render(<CircleLive />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Minimise call' }));

    expect(screen.getByTestId('call-window')).toBeTruthy();
    expect(screen.getByText('Your session is still running in the small window.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalledWith('/api/v1/circle-sessions/12/leave');

    await fireEvent.press(screen.getByRole('button', { name: 'Return to session' }));
    expect(screen.getByRole('button', { name: 'Minimise call' })).toBeTruthy();
  });

  test('ending from the small window records leaving', async () => {
    mockParams = { session: '12', title: 'Week one' };
    mockPost.mockResolvedValue({});
    mockGet.mockResolvedValue(roomData);
    await render(<CircleLive />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Minimise call' }));
    await fireEvent.press(screen.getByRole('button', { name: 'End call' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/circle-sessions/12/leave');
    await waitFor(() => expect(screen.queryByTestId('call-window')).toBeNull());
  });

  test('a refusal shows the server’s message and a way back', async () => {
    mockParams = { session: '12', title: 'Week one' };
    mockPost.mockResolvedValue({});
    mockGet.mockRejectedValue(new ApiError(403, 'You need an active membership to join this session.'));

    await render(<CircleLive />);

    expect(await screen.findByText('You need an active membership to join this session.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Go back' }));
    expect(mockBack).toHaveBeenCalled();
  });
});

describe('the room controls', () => {
  test('the microphone mutes and says so', async () => {
    mockParams = { session: '12', title: 'Week one' };
    mockPost.mockResolvedValue({});
    mockGet.mockResolvedValue(roomData);
    await render(<CircleLive />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Mute microphone' }));

    expect(mockMic).toHaveBeenCalledWith(false);
  });

  // Item 4 of the app's list: choose where the call's sound plays.
  describe('where the sound plays', () => {
    async function openCircleRoom() {
      mockParams = { session: '12', title: 'Week one' };
      mockPost.mockResolvedValue({});
      mockGet.mockResolvedValue(roomData);
      await render(<CircleLive />);
      return screen.findByRole('button', { name: 'Choose where the sound plays' });
    }

    test('on Android, the outputs the phone has are offered, and the one picked is used', async () => {
      jest.replaceProperty(Platform, 'OS', 'android');
      mockOutputs.mockResolvedValue(['speaker', 'earpiece', 'bluetooth']);
      mockSelectOutput.mockResolvedValue(undefined);

      await fireEvent.press(await openCircleRoom());
      const sheet = await screen.findByTestId('options-sheet');
      expect(within(sheet).getByRole('button', { name: 'Speaker' })).toBeTruthy();
      expect(within(sheet).getByRole('button', { name: 'Phone earpiece' })).toBeTruthy();
      expect(within(sheet).queryByRole('button', { name: 'Headphones' })).toBeNull();

      await fireEvent.press(within(sheet).getByRole('button', { name: 'Bluetooth' }));
      expect(mockSelectOutput).toHaveBeenCalledWith('bluetooth');

      // Opened again, the one in use is ticked.
      await fireEvent.press(screen.getByRole('button', { name: 'Choose where the sound plays' }));
      expect(await screen.findByRole('button', { name: '✓ Bluetooth' })).toBeTruthy();
    });

    test('on iPhone, Apple’s own picker opens, for AirPods, Bluetooth and the speaker', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      mockRoutePicker.mockResolvedValue(undefined);

      await fireEvent.press(await openCircleRoom());

      expect(mockRoutePicker).toHaveBeenCalled();
      expect(mockOutputs).not.toHaveBeenCalled();
    });

    test('when the outputs cannot be read, it says so', async () => {
      jest.replaceProperty(Platform, 'OS', 'android');
      mockOutputs.mockRejectedValue(new Error('no session'));

      await fireEvent.press(await openCircleRoom());

      expect(await screen.findByText('We couldn’t change where the sound plays. Please try again.')).toBeTruthy();
    });
  });

  test('while connecting it says so', async () => {
    mockState = 'connecting';
    mockParams = { session: '12', title: 'Week one' };
    mockPost.mockResolvedValue({});
    mockGet.mockResolvedValue(roomData);

    await render(<CircleLive />);

    expect(await screen.findByText('Connecting…')).toBeTruthy();
  });
});

// Circle sessions sit under the app's call holder too, so a session carries
// on in the small window while the person uses the rest of the app.
function CircleLive() {
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}>
      <CallProvider>
        <CircleLiveScreen />
      </CallProvider>
    </SafeAreaProvider>
  );
}

// The room screen sits under the app's call holder, as it does in _layout.
const ConsultationRoom = () => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}>
    <CallProvider>
      <ConsultationRoomScreen />
    </CallProvider>
  </SafeAreaProvider>
);

describe('a consultation room', () => {
  const room = (extra: object = {}) => ({
    data: {
      ...roomData,
      is_host: false,
      title: 'Portfolio review',
      scheduled_for: '2026-11-05T10:00:00+00:00',
      duration_minutes: 30,
      topic: 'My portfolio before applying',
      with: { name: 'Sarah Creator', profile_photo_url: null },
      ...extra,
    },
  });

  beforeEach(() => {
    mockParams = { booking: '50' };
  });

  // The web's Room.vue: a lobby first, with when, how long and the topic.
  test('opens on a lobby with who, when, how long and the topic', async () => {
    mockGet.mockResolvedValue(room());

    await render(<ConsultationRoom />);

    expect(mockGet).toHaveBeenCalledWith('/api/v1/consultations/bookings/50/room');
    expect(await screen.findByText('Portfolio review')).toBeTruthy();
    expect(screen.getByText('with Sarah Creator')).toBeTruthy();
    expect(screen.getByText('30-minute session')).toBeTruthy();
    expect(screen.getByText('Your topic')).toBeTruthy();
    expect(screen.getByText('My portfolio before applying')).toBeTruthy();
    expect(screen.getByText('You’ll be asked to allow camera and microphone access.')).toBeTruthy();
    // Not in the call until they say so.
    expect(screen.queryByRole('button', { name: 'Leave' })).toBeNull();
  });

  test('the host reads the topic as what their guest wants', async () => {
    mockGet.mockResolvedValue(room({ is_host: true, with: { name: 'Thabo' } }));

    await render(<ConsultationRoom />);

    expect(await screen.findByText('What your guest wants to consult about')).toBeTruthy();
    expect(screen.getByText('with Thabo')).toBeTruthy();
  });

  test('Join consultation opens the call', async () => {
    mockGet.mockResolvedValue(room());
    await render(<ConsultationRoom />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Join consultation' }));

    expect(screen.getByRole('button', { name: 'Leave' })).toBeTruthy();
    expect(screen.getAllByTestId('camera-tile')).toHaveLength(2);
  });

  test('a room that is not open yet says why', async () => {
    mockGet.mockRejectedValue(new ApiError(403, 'This room opens 10 minutes before your consultation starts.'));

    await render(<ConsultationRoom />);

    expect(await screen.findByText('This room opens 10 minutes before your consultation starts.')).toBeTruthy();
  });

  // As the web: leaving says so, and the call can be joined again while it runs.
  test('leaving shows a way back in, with a fresh pass', async () => {
    mockGet.mockResolvedValue(room());
    await render(<ConsultationRoom />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Join consultation' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));

    expect(await screen.findByText('You’ve left the consultation')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Rejoin' }));
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: 'Leave' })).toBeTruthy();
  });

  // As the web's floating call: the call keeps going while they look elsewhere.
  test('minimising the call leaves the lobby under a small window, with a way back', async () => {
    mockGet.mockResolvedValue(room());
    await render(<ConsultationRoom />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Join consultation' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Minimise call' }));

    expect(screen.getByTestId('call-mini')).toBeTruthy();
    expect(screen.getByText('Your call is still running in the small window.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Return to call' }));
    expect(screen.getByRole('button', { name: 'Minimise call' })).toBeTruthy();
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  test('hanging up in the small window shows the left screen', async () => {
    mockGet.mockResolvedValue(room());
    await render(<ConsultationRoom />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Join consultation' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Minimise call' }));

    await fireEvent.press(screen.getByRole('button', { name: 'End call' }));

    expect(await screen.findByText('You’ve left the consultation')).toBeTruthy();
    expect(screen.queryByTestId('call-mini')).toBeNull();
  });

  test('from the left screen, My consultations goes back to the list', async () => {
    mockGet.mockResolvedValue(room());
    await render(<ConsultationRoom />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Join consultation' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));

    await fireEvent.press(await screen.findByRole('button', { name: 'My consultations' }));

    expect(mockReplace).toHaveBeenCalledWith('/consultations/mine');
  });
});

// Sharing the phone's own screen. Android first: iPhone needs a broadcast
// extension, a separate piece of work.
describe('sharing your screen from the phone', () => {
  const { LiveRoom } = jest.requireActual('@/components/live-room');
  const renderRoom = () =>
    render(<LiveRoom serverUrl="wss://live.test" token="t" title="Portfolio review" onLeave={jest.fn()} />);

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
  });

  // Found on the owner's phone: LiveKit's own share asks in the browser's terms,
  // which Android ignores, so the whole 1260x2800 screen was encoded twice in
  // software and arrived at about a frame a second. Android takes only its own
  // scale, so the app asks for half size and sends a single 15 fps stream.
  test('on Android, Share screen sends the screen at half size, as one stream', async () => {
    mockDisplayMedia.mockResolvedValue({ getVideoTracks: () => [mockScreenTrack] });
    mockPublish.mockResolvedValue(undefined);
    await renderRoom();

    await fireEvent.press(screen.getByRole('button', { name: 'Share screen' }));

    // Entire screen only: sharing a single app sent no picture at all on the owner's
    // phone (the capture never receives that app's frames), so it is not offered.
    expect(mockDisplayMedia).toHaveBeenCalledWith({
      video: true,
      android: { resolutionScale: 0.5, createConfigForDefaultDisplay: true },
    });
    const [track, options] = mockPublish.mock.calls[0];
    expect(track.mediaStreamTrack).toBe(mockScreenTrack);
    expect(track.source).toBe('screen_share');
    expect(options).toEqual({
      source: 'screen_share',
      simulcast: false,
      screenShareEncoding: { maxBitrate: 1_500_000, maxFramerate: 15 },
    });
  });

  test('if the screen cannot be sent, Android stops capturing it', async () => {
    mockDisplayMedia.mockResolvedValue({ getVideoTracks: () => [mockScreenTrack] });
    mockPublish.mockRejectedValue(new Error('cannot send signal request before connected'));
    await renderRoom();

    await fireEvent.press(screen.getByRole('button', { name: 'Share screen' }));

    expect(await screen.findByText('Screen sharing didn’t start.')).toBeTruthy();
    expect(mockScreenTrack.stop).toHaveBeenCalled();
    expect(screen.queryByText(/signal request/)).toBeNull();
  });

  test('while sharing, it says so, keeps the cameras, and Stop sharing ends it', async () => {
    mockSharing = true;
    // Your own screen comes back as a track; showing it to yourself would mirror it forever.
    mockScreens = [{ participant: { identity: '6', name: 'Sarah Creator', isLocal: true }, source: 'screen_share' }];
    mockShare.mockResolvedValue(undefined);
    await renderRoom();

    expect(screen.getByText('You’re sharing your screen')).toBeTruthy();
    expect(screen.queryByTestId('shared-screen')).toBeNull();
    expect(screen.getByTestId('camera-grid')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Stop sharing' }));
    expect(mockShare).toHaveBeenCalledWith(false);
  });

  test('someone else’s screen still takes the stage while you are not sharing', async () => {
    mockScreens = [{ participant: { identity: '9', name: 'Thabo Fan', isLocal: false }, source: 'screen_share' }];
    await renderRoom();

    expect(screen.getByText('Thabo Fan is sharing their screen')).toBeTruthy();
  });

  test('saying no to Android’s prompt leaves the call as it was, with a short note', async () => {
    mockDisplayMedia.mockRejectedValue(new Error('Permission denied'));
    await renderRoom();

    await fireEvent.press(screen.getByRole('button', { name: 'Share screen' }));

    expect(await screen.findByText('Screen sharing didn’t start.')).toBeTruthy();
    expect(screen.queryByText(/Permission denied/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Share screen' })).toBeTruthy();
  });

  test('not on iPhone yet', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await renderRoom();

    expect(screen.queryByRole('button', { name: 'Share screen' })).toBeNull();
  });

  // Found on the owner's phone: sharing raced a connection that had just dropped,
  // and the reconnect left the screen out.
  test('waits while the call reconnects instead of starting a share that would be lost', async () => {
    mockState = 'reconnecting';
    await renderRoom();

    await fireEvent.press(screen.getByRole('button', { name: 'Share screen' }));

    expect(mockShare).not.toHaveBeenCalled();
    expect(screen.getByText('Wait until the call reconnects, then try again.')).toBeTruthy();
  });
});

// Android pauses an app in the background, and a paused call drops: LiveKit
// stops hearing from it within 15 seconds. Android's own screen share prompt
// sends Nalar to the background, and so does switching apps mid-call. A
// "call in progress" service keeps the call running, as calling apps do.
describe('keeping a call going in the background', () => {
  const { LiveRoom } = jest.requireActual('@/components/live-room');
  const renderRoom = () =>
    render(<LiveRoom serverUrl="wss://live.test" token="t" title="Portfolio review" onLeave={jest.fn()} />);

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
  });

  test('on Android the service starts once the call connects, named for the call', async () => {
    await renderRoom();

    expect(mockStartCall).toHaveBeenCalledTimes(1);
    expect(mockStartCall).toHaveBeenCalledWith('Portfolio review');
  });

  test('not before the call has connected', async () => {
    mockState = 'connecting';
    await renderRoom();

    expect(mockStartCall).not.toHaveBeenCalled();
  });

  test('it keeps running through a reconnect, and stops when the call ends', async () => {
    const view = await renderRoom();
    mockState = 'reconnecting';
    await view.rerender(
      <LiveRoom serverUrl="wss://live.test" token="t" title="Portfolio review" onLeave={jest.fn()} />,
    );

    expect(mockStopCall).not.toHaveBeenCalled();

    await view.unmount();
    expect(mockStopCall).toHaveBeenCalledTimes(1);
  });

  test('the shrunk call keeps it too', async () => {
    await render(
      <LiveRoom serverUrl="wss://live.test" token="t" title="Portfolio review" onLeave={jest.fn()} minimised />,
    );

    expect(mockStartCall).toHaveBeenCalledWith('Portfolio review');
  });
  // iPhone is left alone by call-service itself (lib/__tests__/call-service-test).
});
