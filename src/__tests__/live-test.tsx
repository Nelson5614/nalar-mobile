import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import CircleLive from '@/app/circle/live';
import ConsultationRoom from '@/app/consultations/room';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockBack = jest.fn();
const mockMic = jest.fn();
const mockCam = jest.fn();
let mockParams: Record<string, string> = {};
let mockState = 'connected';
let mockTracks: { participant: { identity: string; name: string; isLocal: boolean } }[] = [];
let mockMicOn = true;

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  router: { back: (...args: unknown[]) => mockBack(...args), push: jest.fn() },
  Stack: { Screen: () => null },
}));

// LiveKit's native room, stood in for: the tests drive its state and tracks.
jest.mock('@livekit/react-native', () => ({
  registerGlobals: jest.fn(),
  AudioSession: { startAudioSession: jest.fn(), stopAudioSession: jest.fn() },
  LiveKitRoom: ({ children }: { children: React.ReactNode }) => children,
  useConnectionState: () => mockState,
  useTracks: () => mockTracks,
  useLocalParticipant: () => ({
    localParticipant: {
      setMicrophoneEnabled: mockMic,
      setCameraEnabled: mockCam,
      getTrackPublication: () => undefined,
    },
    isMicrophoneEnabled: mockMicOn,
    isCameraEnabled: true,
  }),
  isTrackReference: () => true,
  VideoTrack: () => null,
}));
jest.mock('livekit-client', () => ({
  Track: { Source: { Camera: 'camera' } },
  ConnectionState: { Connected: 'connected', Connecting: 'connecting', Reconnecting: 'reconnecting' },
}));

const roomData = { token: 'jwt', livekit_host: 'wss://live.test' };

beforeEach(() => {
  jest.clearAllMocks();
  mockState = 'connected';
  mockMicOn = true;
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

  test('while connecting it says so', async () => {
    mockState = 'connecting';
    mockParams = { session: '12', title: 'Week one' };
    mockPost.mockResolvedValue({});
    mockGet.mockResolvedValue(roomData);

    await render(<CircleLive />);

    expect(await screen.findByText('Connecting…')).toBeTruthy();
  });
});

describe('a consultation room', () => {
  test('opens with who the consultation is with', async () => {
    mockParams = { booking: '50' };
    mockGet.mockResolvedValue({
      data: { ...roomData, is_host: false, title: 'Portfolio review', with: { name: 'Sarah Creator' } },
    });

    await render(<ConsultationRoom />);

    expect(mockGet).toHaveBeenCalledWith('/api/v1/consultations/bookings/50/room');
    expect(await screen.findByText('Portfolio review')).toBeTruthy();
    expect(screen.getByText('with Sarah Creator')).toBeTruthy();
  });

  test('a room that is not open yet says why', async () => {
    mockParams = { booking: '50' };
    mockGet.mockRejectedValue(new ApiError(403, 'This room opens 10 minutes before your consultation starts.'));

    await render(<ConsultationRoom />);

    expect(await screen.findByText('This room opens 10 minutes before your consultation starts.')).toBeTruthy();
  });

  test('leaving goes straight back', async () => {
    mockParams = { booking: '50' };
    mockGet.mockResolvedValue({
      data: { ...roomData, is_host: true, title: 'Portfolio review', with: { name: 'Thabo' } },
    });
    await render(<ConsultationRoom />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Leave' }));

    expect(mockBack).toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  });
});
