import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import StreamBroadcast from '@/app/stream/broadcast';
import NewStream from '@/app/stream/new';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
let mockState = 'connected';
let mockCanGoBack = true;
const creatorTrack = { participant: { identity: '6', name: 'Sarah Creator', isLocal: true } };
let mockTracks: object[] = [creatorTrack];

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  router: {
    canGoBack: () => mockCanGoBack,
    back: (...args: unknown[]) => mockBack(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
    push: jest.fn(),
  },
  Stack: { Screen: () => null },
}));

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const mockKeepAwake = jest.fn();
jest.mock('expo-keep-awake', () => ({ useKeepAwake: (...args: unknown[]) => mockKeepAwake(...args) }));

jest.mock('@livekit/react-native', () => ({
  registerGlobals: jest.fn(),
  AudioSession: { startAudioSession: jest.fn(), stopAudioSession: jest.fn() },
  LiveKitRoom: ({ children }: { children: React.ReactNode }) => children,
  useConnectionState: () => mockState,
  useTracks: () => mockTracks,
  useLocalParticipant: () => ({
    localParticipant: {
      setMicrophoneEnabled: jest.fn(),
      setCameraEnabled: jest.fn(),
      getTrackPublication: () => undefined,
    },
    isMicrophoneEnabled: true,
    isCameraEnabled: true,
  }),
  isTrackReference: () => true,
  VideoTrack: () => null,
}));
jest.mock('livekit-client', () => ({
  Track: { Source: { Camera: 'camera' } },
  ConnectionState: { Connected: 'connected', Connecting: 'connecting', Reconnecting: 'reconnecting' },
}));

// The chat has its own tests (stream-chat-test); here it only shows where it appears.
// The panel sheet has its own tests (panel-sheet-test); here it only shows when it opens.
jest.mock('@/components/panel-sheet', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    PanelSheet: ({ visible, streamId }: { visible: boolean; streamId: number }) =>
      visible ? <Text>{`panel sheet for ${streamId}`}</Text> : null,
  };
});

jest.mock('@/components/stream-chat', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    StreamChat: ({ streamId, live, overlay }: { streamId: number; live: boolean; overlay?: boolean }) => (
      <Text>{`chat for ${streamId} live=${live} overlay=${Boolean(overlay)}`}</Text>
    ),
  };
});

const earnings = { credit_value_lsl: 1, platform_fee_percentage: 25, sale_fees: {} };

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockState = 'connected';
  mockCanGoBack = true;
  mockTracks = [creatorTrack];
  mockGet.mockResolvedValue({ data: earnings });
});

// Going live from the phone camera, like TikTok. OBS stays on the web.
describe('setting up a stream', () => {
  test('a free stream is created and opens the camera', async () => {
    mockPost.mockResolvedValue({ data: { id: 41, title: 'Morning Q&A' } });
    await render(<NewStream />);

    await fireEvent.changeText(screen.getByLabelText('Title'), 'Morning Q&A');
    await fireEvent.press(screen.getByRole('button', { name: 'Continue to camera' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith('/api/v1/creator/streams', {
        title: 'Morning Q&A',
        description: undefined,
        is_premium: false,
        access_level: 'public',
        credit_cost: undefined,
        chat_enabled: true,
      }),
    );
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/stream/broadcast',
      params: { id: '41', title: 'Morning Q&A' },
    });
  });

  test('a paid stream sends its price, and field problems show by the field', async () => {
    mockPost.mockRejectedValue(
      new ApiError(422, 'Invalid', { credit_cost: 'Set how many credits viewers need to watch this stream.' }),
    );
    await render(<NewStream />);

    await fireEvent.changeText(screen.getByLabelText('Title'), 'Masterclass');
    await fireEvent.press(screen.getByRole('button', { name: 'Paid' }));
    await fireEvent.changeText(screen.getByLabelText('Price (credits)'), '15');
    await fireEvent.press(screen.getByRole('button', { name: 'Continue to camera' }));

    expect(mockPost).toHaveBeenCalledWith(
      '/api/v1/creator/streams',
      expect.objectContaining({ is_premium: true, access_level: 'premium', credit_cost: 15 }),
    );
    expect(await screen.findByText('Set how many credits viewers need to watch this stream.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test('a subscribers stream is gated by subscription, with no price', async () => {
    mockPost.mockResolvedValue({ data: { id: 42, title: 'Members only' } });
    await render(<NewStream />);

    await fireEvent.changeText(screen.getByLabelText('Title'), 'Members only');
    await fireEvent.press(screen.getByRole('button', { name: 'Subscribers' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Continue to camera' }));

    expect(mockPost).toHaveBeenCalledWith(
      '/api/v1/creator/streams',
      expect.objectContaining({ is_premium: false, access_level: 'subscribers_only', credit_cost: undefined }),
    );
  });
});

describe('broadcasting', () => {
  beforeEach(() => {
    mockParams = { id: '41', title: 'Morning Q&A' };
  });

  test('the camera opens as a preview until the creator goes live', async () => {
    mockPost.mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } });
    await render(<StreamBroadcast />);

    expect(mockPost).toHaveBeenCalledWith('/api/v1/creator/streams/41/phone/token');
    expect(await screen.findByText('Morning Q&A')).toBeTruthy();
    expect(screen.getByText('Preview')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Go live' })).toBeTruthy();
  });

  // STREAM-47: a phone set down must not lock and freeze the stream for viewers.
  test('the screen stays awake while broadcasting', async () => {
    mockPost.mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } });
    await render(<StreamBroadcast />);

    expect(await screen.findByText('Preview')).toBeTruthy();
    expect(mockKeepAwake).toHaveBeenCalled();
  });

  test('the preview has no chat; once live, the chat shows over the camera', async () => {
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ data: { status: 'created' } });
    mockGet.mockResolvedValue({ data: { id: 41, status: 'live' } });
    await render(<StreamBroadcast />);

    const goLive = await screen.findByRole('button', { name: 'Go live' });
    expect(screen.queryByText(/chat for/)).toBeNull();

    await fireEvent.press(goLive);
    expect(await screen.findByText('chat for 41 live=true overlay=true', {}, { timeout: 5000 })).toBeTruthy();
  }, 10000);

  // FEATURE_PLAN.md §14 decision 17: viewers ask to join, the creator decides.
  test('once live, the Panel button shows who is asking and opens the panel', async () => {
    const asking = (id: number) => ({ id, status: 'requested', muted: false, user: { id, name: `Fan ${id}` } });
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ data: { status: 'created' } });
    mockGet.mockImplementation(async (path: string) =>
      path === '/api/v1/creator/streams/41/panel'
        ? { data: { open: true, available: true, max_guests: 3, requests: [asking(1), asking(2)], members: [] } }
        : { data: { id: 41, status: 'live' } },
    );
    await render(<StreamBroadcast />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));

    const panel = await screen.findByRole('button', { name: 'Panel, 2 asking to join' }, { timeout: 5000 });
    await fireEvent.press(panel);

    expect(screen.getByText('panel sheet for 41')).toBeTruthy();
  }, 10000);

  test('guests on the panel appear on the creator’s screen beside them', async () => {
    mockTracks = [creatorTrack, { participant: { identity: '9', name: 'Thabo Guest', isLocal: false } }];
    mockPost.mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } });
    await render(<StreamBroadcast />);

    expect(await screen.findByText('Thabo Guest')).toBeTruthy();
    expect(screen.getByText('Sarah Creator (you)')).toBeTruthy();
  });

  test('going live puts the camera on air and shows LIVE once Mux sees it', async () => {
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ message: 'You’re going live.', data: { status: 'created' } });
    mockGet.mockResolvedValue({ data: { id: 41, status: 'live' } });
    await render(<StreamBroadcast />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/creator/streams/41/phone/broadcast');
    expect(await screen.findByText('LIVE', {}, { timeout: 5000 })).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/creator/streams/41');
    expect(screen.getByRole('button', { name: 'End stream' })).toBeTruthy();
  }, 10000);

  test('while Mux has not picked it up yet, the creator sees it starting', async () => {
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ data: { status: 'created' } });
    mockGet.mockResolvedValue({ data: { id: 41, status: 'created' } });
    await render(<StreamBroadcast />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));

    expect(await screen.findByText('Starting…')).toBeTruthy();
    expect(screen.queryByText('LIVE')).toBeNull();
  });

  test('a problem going on air is shown, and the creator can try again', async () => {
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockRejectedValueOnce(new ApiError(502, 'We couldn’t put your stream on air. Please try again in a moment.'));
    await render(<StreamBroadcast />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));

    expect(await screen.findByText('We couldn’t put your stream on air. Please try again in a moment.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Go live' })).toBeTruthy();
  });

  test('no room means a plain message and a way back', async () => {
    mockPost.mockRejectedValueOnce(
      new ApiError(503, 'Going live from your phone isn’t available right now. Please try again in a few minutes.'),
    );
    await render(<StreamBroadcast />);

    expect(
      await screen.findByText(
        'Going live from your phone isn’t available right now. Please try again in a few minutes.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Go back' }));
    expect(mockBack).toHaveBeenCalled();
  });

  // Opened straight from a link or a notification, there is no screen behind.
  test('with nothing to go back to, leaving goes home', async () => {
    mockCanGoBack = false;
    mockPost.mockRejectedValueOnce(new ApiError(404, 'We couldn’t find that. It may have been removed.'));
    await render(<StreamBroadcast />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Go back' }));
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/');
  });

  test('ending asks first, then ends the stream for everyone', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ data: { status: 'created' } })
      .mockResolvedValueOnce({ message: 'Stream ended.' });
    mockGet.mockResolvedValue({ data: { id: 41, status: 'live' } });
    await render(<StreamBroadcast />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'End stream' }, { timeout: 5000 }));

    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await act(async () => buttons.find((b) => b.text === 'End stream')?.onPress?.());

    expect(mockPost).toHaveBeenLastCalledWith('/api/v1/creator/streams/41/end');
    expect(mockBack).toHaveBeenCalled();
  }, 10000);
});
