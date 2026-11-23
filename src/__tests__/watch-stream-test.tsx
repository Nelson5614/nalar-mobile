import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import WatchStream, { POLL_MS, TOKEN_REFRESH_MS } from '@/app/stream/[id]';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockReload = jest.fn();
const mockOpenBrowser = jest.fn();
const mockPush = jest.fn();
let mockBalance = 100;

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  useSession: () => ({
    launch: {
      route: 'home',
      config: { top_up: { url: 'http://nalar.test/credits', link_enabled: { ios: true, android: true } } },
      me: { id: 2, name: 'John Fan', watermark_tag: 'E7A8-9D0A', credit_balance: mockBalance },
    },
    reload: (...args: unknown[]) => mockReload(...args),
  }),
}));

jest.mock('@/lib/config', () => ({ PLATFORM: 'ios', API_URL: 'http://nalar.test' }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args) }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 's41' }),
  Stack: { Screen: () => null },
  router: { push: (...args: unknown[]) => mockPush(...args) },
}));

jest.mock('@/components/protected-video', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ url, protect, watermark }: { url: string; protect: boolean; watermark?: string }) => (
      <Text>{`playing ${url} protect=${protect} mark=${watermark ?? ''}`}</Text>
    ),
  };
});

const stream = (extra: object = {}) => ({
  id: 41,
  public_id: 's41',
  title: 'Morning Q&A',
  description: 'Ask me anything.',
  status: 'live',
  is_premium: false,
  access_level: 'public',
  credit_cost: null,
  creator: { id: 6, name: 'Sarah Creator', profile_photo_url: null },
  ...extra,
});

const payload = (extra: object = {}, streamExtra: object = {}) => ({
  stream: stream(streamExtra),
  playbackId: 'pb-live',
  playbackToken: null,
  hasAccess: true,
  needsCredit: false,
  needsSubscription: false,
  isLive: true,
  ...extra,
});

const paid = { is_premium: true, access_level: 'premium', credit_cost: 15 };
const lockedPaid = payload({ playbackId: null, hasAccess: false, needsCredit: true }, paid);
const ownedPaid = payload({ playbackId: 'pb-paid', playbackToken: 'tok-1' }, paid);

/** Each read of the stream answers the next of these, then keeps the last. */
function respond(...answers: object[]) {
  let call = 0;
  mockGet.mockImplementation(async (path: string) => {
    if (path === '/api/v1/streams/s41') return answers[Math.min(call++, answers.length - 1)];
    if (path === '/api/v1/streams/41/playback-token') return { playback_token: 'tok-2', expires_in: 300 };
    throw new Error(`unexpected ${path}`);
  });
}

async function pressUnlock() {
  const alert = jest.spyOn(Alert, 'alert');
  await fireEvent.press(await screen.findByRole('button', { name: 'Unlock for 15 credits' }));
  const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
  await act(async () => buttons.find((b) => b.text === 'Unlock')?.onPress?.());
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  mockBalance = 100;
  mockPost.mockResolvedValue({});
});

afterEach(() => {
  jest.useRealTimers();
});

describe('watching a stream', () => {
  test('a free live stream plays, says it is live and counts the viewer', async () => {
    respond(payload());
    await render(<WatchStream />);

    expect(
      await screen.findByText('playing https://stream.mux.com/pb-live.m3u8 protect=false mark=E7A8-9D0A'),
    ).toBeTruthy();
    expect(screen.getByText('Morning Q&A')).toBeTruthy();
    expect(screen.getByText('LIVE')).toBeTruthy();
    expect(screen.getByText('Sarah Creator')).toBeTruthy();
    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/41/track-view');
  });

  test('a paid stream the fan owns plays protected, with their watermark', async () => {
    respond(ownedPaid);
    await render(<WatchStream />);

    expect(
      await screen.findByText('playing https://stream.mux.com/pb-paid.m3u8?token=tok-1 protect=true mark=E7A8-9D0A'),
    ).toBeTruthy();
  });

  // The signed token lives five minutes and a live manifest is fetched again
  // and again, so it is renewed before it runs out, as the web player does.
  test('a paid live stream renews its playback token before it expires', async () => {
    jest.useFakeTimers();
    respond(ownedPaid);
    await render(<WatchStream />);
    expect(await screen.findByText(/token=tok-1/)).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(TOKEN_REFRESH_MS);
    });

    expect(mockGet).toHaveBeenCalledWith('/api/v1/streams/41/playback-token');
    expect(await screen.findByText(/token=tok-2/)).toBeTruthy();
  });

  test('a paid stream is unlocked with credits after the fan confirms', async () => {
    respond(lockedPaid, ownedPaid);
    await render(<WatchStream />);

    expect(await screen.findByText('Unlock this stream for 15 credits.')).toBeTruthy();
    await pressUnlock();

    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/41/unlock');
    expect(mockReload).toHaveBeenCalled();
    expect(await screen.findByText(/token=tok-1 protect=true/)).toBeTruthy();
  });

  test('without enough credits, the fan is told how many more and can buy some', async () => {
    mockBalance = 5;
    respond(lockedPaid);
    await render(<WatchStream />);

    expect(await screen.findByText('You need 10 more credits to unlock it.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Buy credits' }));
    expect(mockOpenBrowser).toHaveBeenCalledWith('http://nalar.test/credits');
  });

  test('a refused unlock shows the server’s message', async () => {
    respond(lockedPaid);
    mockPost.mockRejectedValue(
      new ApiError(422, 'This stream has finished and no replay was saved, so it can no longer be unlocked.'),
    );
    await render(<WatchStream />);

    await pressUnlock();

    expect(
      await screen.findByText('This stream has finished and no replay was saved, so it can no longer be unlocked.'),
    ).toBeTruthy();
    expect(mockReload).not.toHaveBeenCalled();
  });

  test('a subscribers stream says who can watch and opens the creator', async () => {
    respond(
      payload({ playbackId: null, hasAccess: false, needsSubscription: true }, { access_level: 'subscribers_only' }),
    );
    await render(<WatchStream />);

    expect(await screen.findByText('Only Sarah Creator’s channel subscribers can watch this stream.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'See Sarah Creator’s channel' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/creator/[id]', params: { id: '6' } });
  });

  test('a stream that has not started waits, then plays once the creator is live', async () => {
    jest.useFakeTimers();
    respond(payload({ isLive: false }, { status: 'created' }), payload());
    await render(<WatchStream />);

    expect(
      await screen.findByText('This stream hasn’t started yet. It will play here when Sarah Creator goes live.'),
    ).toBeTruthy();
    expect(screen.getByText('Upcoming')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(POLL_MS);
    });

    expect(
      await screen.findByText('playing https://stream.mux.com/pb-live.m3u8 protect=false mark=E7A8-9D0A'),
    ).toBeTruthy();
  });

  test('when a live stream ends while watching, the fan is told', async () => {
    jest.useFakeTimers();
    respond(payload(), payload({ isLive: false, playbackId: null }, { status: 'ended' }));
    await render(<WatchStream />);
    expect(await screen.findByText('LIVE')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(POLL_MS);
    });

    expect(await screen.findByText('This stream has ended, and no replay was saved.')).toBeTruthy();
  });

  test('an ended stream plays its replay', async () => {
    respond(payload({ isLive: false, playbackId: 'pb-rec' }, { status: 'ended' }));
    await render(<WatchStream />);

    expect(
      await screen.findByText('playing https://stream.mux.com/pb-rec.m3u8 protect=false mark=E7A8-9D0A'),
    ).toBeTruthy();
    expect(screen.getByText('Replay')).toBeTruthy();
  });

  test('a stream that cannot be found shows a plain message', async () => {
    mockGet.mockRejectedValue(new ApiError(404, 'We couldn’t find that. It may have been removed.'));
    await render(<WatchStream />);

    expect(await screen.findByText('We couldn’t find that. It may have been removed.')).toBeTruthy();
  });
});
