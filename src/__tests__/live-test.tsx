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
