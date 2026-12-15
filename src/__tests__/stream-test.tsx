import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Alert, StyleSheet } from 'react-native';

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
    patch: (...args: unknown[]) => mockPatch(...args),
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
const mockCamera = jest.fn();
const mockPatch = jest.fn();
let mockRoomProps: { video?: boolean; audio?: boolean; options?: Record<string, any> } = {};
let mockCameraOn = true;
jest.mock('expo-keep-awake', () => ({ useKeepAwake: (...args: unknown[]) => mockKeepAwake(...args) }));

jest.mock('@livekit/react-native', () => ({
  registerGlobals: jest.fn(),
  AudioSession: {
    startAudioSession: jest.fn(),
    stopAudioSession: jest.fn(),
    showAudioRoutePicker: jest.fn(() => Promise.resolve()),
    getAudioOutputs: jest.fn(() => Promise.resolve(['speaker'])),
    selectAudioOutput: jest.fn(() => Promise.resolve()),
  },
  LiveKitRoom: ({ children, ...props }: { children: React.ReactNode; video?: boolean; audio?: boolean }) => {
    mockRoomProps = props;
    return children;
  },
  useConnectionState: () => mockState,
  useTracks: () => mockTracks,
  useLocalParticipant: () => ({
    localParticipant: {
      setMicrophoneEnabled: jest.fn(),
      setCameraEnabled: (...args: unknown[]) => mockCamera(...args),
      getTrackPublication: () => undefined,
      name: 'Sarah Creator',
      metadata: JSON.stringify({ avatar: 'https://cdn.nalar.africa/sarah.jpg' }),
    },
    isMicrophoneEnabled: true,
    isCameraEnabled: mockCameraOn,
  }),
  isTrackReference: () => true,
  useIsMuted: () => false,
  useIsSpeaking: () => false,
  VideoTrack: () => null,
}));
jest.mock('livekit-client', () => ({
  Track: { Source: { Camera: 'camera', Microphone: 'microphone' } },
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
  mockCameraOn = true;
  mockRoomProps = {};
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
        // STREAM-62: a phone stream asks Mux for low latency.
        stream_config: { low_latency: true },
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

  // The owner: the camera is off until the creator turns it on.
  test('a broadcast opens with the camera off and the microphone on', async () => {
    mockPost.mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } });
    await render(<StreamBroadcast />);

    await screen.findByRole('button', { name: 'Go live' });
    expect(mockRoomProps.video).toBe(false);
    expect(mockRoomProps.audio).toBe(true);
  });

  // The camera went out as three layers encoded at once, so it stuttered on
  // the owner's phone, as the screen share did (MOBILE-21). LiveKit's server
  // takes one feed for Mux, so one 720p layer at 30 fps, in H.264, which
  // phones encode in hardware.
  test('the camera is published as one 720p layer at 30 frames a second, in H.264', async () => {
    mockPost.mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } });
    await render(<StreamBroadcast />);
    await screen.findByRole('button', { name: 'Go live' });

    const { videoCaptureDefaults, publishDefaults } = mockRoomProps.options ?? {};
    expect(videoCaptureDefaults.resolution).toMatchObject({ width: 1280, height: 720, frameRate: 30 });
    expect(publishDefaults.simulcast).toBe(false);
    expect(publishDefaults.videoCodec).toBe('h264');
    expect(publishDefaults.videoEncoding).toMatchObject({ maxFramerate: 30 });
  });

  // Alone on camera the screen drew the camera directly, so turning it off
  // left its last frame. It shows the creator's picture instead (MOBILE-18).
  test('alone with the camera off, the creator sees their picture, not a frozen frame', async () => {
    mockCameraOn = false;
    mockPost.mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } });
    await render(<StreamBroadcast />);

    expect(await screen.findByTestId('avatar-photo-Sarah Creator')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Turn camera on' })).toBeTruthy();
  });

  // The panel room had a camera button; the creator's own screen did not.
  test('the creator turns their camera off and on', async () => {
    mockPost.mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } });
    await render(<StreamBroadcast />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Turn camera off' }));

    expect(mockCamera).toHaveBeenCalledWith(false);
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
    // The keyboard covered the creator's reply box: the chat sits inside what lifts it.
    expect(within(screen.getByTestId('keyboard-lift')).getByText('chat for 41 live=true overlay=true')).toBeTruthy();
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

  // The owner: with guests, the screen splits, the panel above and the chat
  // below, instead of chat messages crowding over the cameras.
  test('with guests on, the cameras take the top half and the chat the bottom half', async () => {
    mockTracks = [creatorTrack, { participant: { identity: '9', name: 'Thabo Guest', isLocal: false } }];
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ data: { status: 'created' } });
    mockGet.mockResolvedValue({ data: { id: 41, status: 'live' } });
    await render(<StreamBroadcast />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));
    const chat = await screen.findByTestId('split-chat', {}, { timeout: 5000 });

    expect(within(chat).getByText('chat for 41 live=true overlay=true')).toBeTruthy();
    // One column, as in a guest's room: the cameras take what the chat leaves,
    // and the chat sizes itself (all of it until the first message).
    expect(StyleSheet.flatten(chat.props.style).flex).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByTestId('split-cameras').props.style).flex).toBe(1);
  }, 10000);

  // The owner: the creator decides whether viewers may chat, while live.
  test('the creator turns the chat off and on again', async () => {
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ data: { status: 'created' } });
    mockGet.mockResolvedValue({ data: { id: 41, status: 'live', chat_enabled: true } });
    mockPatch.mockImplementation(async (_path: string, body: { chat_enabled: boolean }) => ({
      data: { id: 41, status: 'live', chat_enabled: body.chat_enabled },
    }));
    await render(<StreamBroadcast />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));
    expect(await screen.findByText('chat for 41 live=true overlay=true', {}, { timeout: 5000 })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Turn chat off' }));
    expect(mockPatch).toHaveBeenCalledWith('/api/v1/creator/streams/41', { chat_enabled: false });
    expect(screen.queryByText(/chat for 41/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Turn chat on' }));
    expect(mockPatch).toHaveBeenCalledWith('/api/v1/creator/streams/41', { chat_enabled: true });
    expect(await screen.findByText('chat for 41 live=true overlay=true')).toBeTruthy();
  }, 10000);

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

  // STREAM-60: the creator sees the stream's reactions while live.
  test('once live, the creator sees how many reactions the stream has had, kept up as it goes', async () => {
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ data: { status: 'created' } });
    mockGet.mockImplementation(async (path: string) =>
      path === '/api/v1/creator/streams/41' ? { data: { id: 41, status: 'live', reactions_count: 5 } } : { data: null },
    );
    await render(<StreamBroadcast />);
    expect(screen.queryByLabelText(/reactions?$/)).toBeNull();

    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));
    expect(await screen.findByLabelText('5 reactions', {}, { timeout: 5000 })).toBeTruthy();

    mockGet.mockImplementation(async (path: string) =>
      path === '/api/v1/creator/streams/41' ? { data: { id: 41, status: 'live', reactions_count: 9 } } : { data: null },
    );
    expect(await screen.findByLabelText('9 reactions', {}, { timeout: 5000 })).toBeTruthy();
  }, 15000);

  test('the creator taps the count to see each kind of reaction', async () => {
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ data: { status: 'created' } });
    mockGet.mockImplementation(async (path: string) => {
      if (path === '/api/v1/creator/streams/41') return { data: { id: 41, status: 'live', reactions_count: 4 } };
      if (path === '/api/v1/streams/41/reactions') {
        return { total: 4, by_type: { heart: 1, clap: 3, like: 0, smile: 0, fire: 0 } };
      }
      return { data: null };
    });
    await render(<StreamBroadcast />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));

    await fireEvent.press(await screen.findByRole('button', { name: '4 reactions' }, { timeout: 5000 }));

    expect(await screen.findByLabelText('👏 Clap: 3')).toBeTruthy();
    expect(screen.getByLabelText('❤️ Heart: 1')).toBeTruthy();
  }, 15000);

  test('while live, the creator can choose where the sound plays', async () => {
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ data: { status: 'created' } });
    mockGet.mockResolvedValue({ data: { id: 41, status: 'live' } });
    await render(<StreamBroadcast />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));

    expect(await screen.findByRole('button', { name: 'Choose where the sound plays' }, { timeout: 5000 })).toBeTruthy();
  }, 10000);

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

  // STREAM-58: a failed end used to close the screen anyway, leaving the
  // stream LIVE on the feed with nothing on the phone to end it from.
  test('a stream that will not end keeps the creator on screen and says why', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    mockPost
      .mockResolvedValueOnce({ data: { token: 'jwt', livekit_host: 'wss://live.test', room: 'stream-41' } })
      .mockResolvedValueOnce({ data: { status: 'created' } })
      .mockRejectedValueOnce(new ApiError(502, 'We could not end the stream right now. Please try again in a moment.'));
    mockGet.mockResolvedValue({ data: { id: 41, status: 'live' } });
    await render(<StreamBroadcast />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Go live' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'End stream' }, { timeout: 5000 }));

    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await act(async () => buttons.find((b) => b.text === 'End stream')?.onPress?.());

    expect(
      await screen.findByText('We could not end the stream right now. Please try again in a moment.'),
    ).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'End stream' })).toBeTruthy();
  }, 10000);
});
