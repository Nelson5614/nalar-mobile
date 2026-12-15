import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Alert } from 'react-native';

import WatchStream, { PANEL_POLL_MS, POLL_MS, TOKEN_REFRESH_MS, WATCH_REPORT_MS } from '@/app/stream/[id]';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockReload = jest.fn();
const mockOpenBrowser = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
let mockBalance = 100;
let mockMeId = 2;
const mockDelete = jest.fn();
// Where this viewer stands on the stream's panel; no panel unless a test opens one.
let mockPanel: object = { available: false, status: null, muted: false, seats_left: 3 };

// The panel room is the shared call screen (live-room has its own tests).
jest.mock('@/components/live-room', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    LiveRoom: ({
      token,
      subtitle,
      onLeave,
      extra,
      startWithCamera,
    }: {
      token: string;
      subtitle?: string;
      onLeave: () => void;
      extra?: React.ReactNode;
      startWithCamera?: boolean;
    }) => (
      <>
        <Text>{`on the panel with ${token}`}</Text>
        {startWithCamera === false ? <Text>camera off at start</Text> : null}
        {subtitle ? <Text>{subtitle}</Text> : null}
        {extra}
        <Pressable accessibilityRole="button" accessibilityLabel="Leave" onPress={onLeave}>
          <Text>leave</Text>
        </Pressable>
      </>
    ),
  };
});

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
  useSession: () => ({
    launch: {
      route: 'home',
      config: { top_up: { url: 'http://nalar.test/credits', link_enabled: { ios: true, android: true } } },
      me: { id: mockMeId, name: 'John Fan', watermark_tag: 'E7A8-9D0A', credit_balance: mockBalance },
    },
    reload: (...args: unknown[]) => mockReload(...args),
  }),
}));

jest.mock('@/lib/config', () => ({ PLATFORM: 'ios', API_URL: 'http://nalar.test' }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args) }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 's41' }),
  Stack: { Screen: () => null },
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    back: (...args: unknown[]) => mockBack(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
    canGoBack: () => mockCanGoBack,
  },
}));

jest.mock('@/components/protected-video', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({
      url,
      protect,
      watermark,
      fill,
    }: {
      url: string;
      protect: boolean;
      watermark?: string;
      fill?: boolean;
    }) => (
      <>
        <Text>{`playing ${url} protect=${protect} mark=${watermark ?? ''}`}</Text>
        {fill ? <Text>full screen</Text> : null}
      </>
    ),
  };
});

// The subscribe control has its own tests (channel-subscribe-test); here a press stands for a
// completed subscription, which calls onChange.
jest.mock('@/components/channel-subscribe', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    ChannelSubscribe: ({ onChange }: { onChange?: () => void }) => (
      <Pressable accessibilityRole="button" accessibilityLabel="Subscribe (mock)" onPress={onChange}>
        <Text>subscribe</Text>
      </Pressable>
    ),
  };
});

// The chat has its own tests (stream-chat-test); here it only shows where it
// appears, and hands over the reactions its live channel hears.
let mockOnReaction: ((reaction: { reaction: string; total: number }) => void) | undefined;
jest.mock('@/components/stream-chat', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    StreamChat: ({
      streamId,
      live,
      overlay,
      onReaction,
    }: {
      streamId: number;
      live: boolean;
      overlay?: boolean;
      onReaction?: (reaction: { reaction: string; total: number }) => void;
    }) => {
      mockOnReaction = onReaction;
      return <Text>{`chat for ${streamId} live=${live} overlay=${Boolean(overlay)}`}</Text>;
    },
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
  chat_enabled: true,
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
    if (path === '/api/v1/streams/41/panel') return { data: mockPanel };
    if (path === '/api/v1/streams/41/reactions') {
      return { total: 5, by_type: { heart: 3, clap: 0, like: 0, smile: 0, fire: 2 } };
    }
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
  mockMeId = 2;
  mockCanGoBack = true;
  mockPanel = { available: false, status: null, muted: false, seats_left: 3 };
  mockDelete.mockResolvedValue({});
  mockPost.mockResolvedValue({});
});

afterEach(() => {
  jest.useRealTimers();
});

// FEATURE_PLAN.md §14 decision 17: stay in the chat, or ask to join the creator on camera.
// Watch time feeds the creator's stream analytics, as the web sends it.
describe('watch time', () => {
  const reports = () => mockPost.mock.calls.filter(([path]) => path === '/api/v1/streams/41/watch-time');

  test('while a stream plays, every 30 seconds the app reports 30 seconds watched', async () => {
    jest.useFakeTimers();
    respond(payload());
    await render(<WatchStream />);
    expect(await screen.findByText('LIVE')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(WATCH_REPORT_MS);
    });

    expect(reports()).toEqual([['/api/v1/streams/41/watch-time', { watch_time: 30 }]]);
  });

  test('a report that fails is added to the next one', async () => {
    jest.useFakeTimers();
    respond(payload());
    mockPost.mockImplementation(async (path: string) => {
      if (path === '/api/v1/streams/41/watch-time' && reports().length === 1) throw new Error('offline');
      return {};
    });
    await render(<WatchStream />);
    expect(await screen.findByText('LIVE')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(WATCH_REPORT_MS);
    });
    await act(async () => {
      jest.advanceTimersByTime(WATCH_REPORT_MS);
    });

    expect(reports()[1]).toEqual(['/api/v1/streams/41/watch-time', { watch_time: 60 }]);
  });

  test('leaving reports the seconds since the last report', async () => {
    jest.useFakeTimers();
    respond(payload());
    const view = await render(<WatchStream />);
    expect(await screen.findByText('LIVE')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(12_000);
    });
    await view.unmount();

    expect(reports()).toEqual([['/api/v1/streams/41/watch-time', { watch_time: 12 }]]);
  });

  test('nothing is reported for a stream that has not started', async () => {
    jest.useFakeTimers();
    respond(payload({ isLive: false }, { status: 'created' }));
    await render(<WatchStream />);
    expect(await screen.findByText('Upcoming')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(WATCH_REPORT_MS);
    });

    expect(reports()).toEqual([]);
  });
});

describe('the stream panel', () => {
  const open = (extra: object = {}) => ({ available: true, status: null, muted: false, seats_left: 3, ...extra });

  // Signed in as the creator, the app offered Join panel on their own stream and
  // the server answered "You’re already on your own panel".
  test('the creator watching their own stream is not offered the panel', async () => {
    mockMeId = 6;
    mockPanel = open();
    respond(payload());
    await render(<WatchStream />);

    expect(await screen.findByText('full screen')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask to join the panel' })).toBeNull();
  });

  test('a viewer asks to join, and can take the request back', async () => {
    mockPanel = open();
    respond(payload());
    mockPost.mockImplementation(async (path: string) => {
      if (path === '/api/v1/streams/41/panel') {
        mockPanel = open({ status: 'requested' });
        return { data: { status: 'requested' } };
      }
      return {};
    });
    await render(<WatchStream />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Ask to join the panel' }));
    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/41/panel');

    await fireEvent.press(await screen.findByRole('button', { name: 'Requested. Tap to cancel your request' }));
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/streams/41/panel');
  });

  test('once accepted, the viewer goes on camera in the stream’s room, and can leave', async () => {
    jest.useFakeTimers();
    mockPanel = open({ status: 'requested' });
    respond(payload());
    mockPost.mockImplementation(async (path: string) =>
      path === '/api/v1/streams/41/panel/token'
        ? { data: { token: 'panel-jwt', livekit_host: 'wss://live.test' } }
        : {},
    );
    await render(<WatchStream />);
    expect(await screen.findByRole('button', { name: 'Requested. Tap to cancel your request' })).toBeTruthy();

    mockPanel = open({ status: 'accepted' });
    await act(async () => {
      jest.advanceTimersByTime(PANEL_POLL_MS);
    });

    expect(await screen.findByText('on the panel with panel-jwt')).toBeTruthy();
    // The owner: cameras start off; a guest turns theirs on when ready.
    expect(screen.getByText('camera off at start')).toBeTruthy();
    // On the panel, guests still read and write the stream's chat.
    expect(screen.getByText('chat for 41 live=true overlay=true')).toBeTruthy();
    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/41/panel/token');

    mockPanel = open({ status: 'left' });
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/streams/41/panel');
    expect(await screen.findByText('full screen')).toBeTruthy();
  });

  test('a guest the creator muted is told so', async () => {
    mockPanel = open({ status: 'accepted', muted: true });
    respond(payload());
    mockPost.mockResolvedValue({ data: { token: 'panel-jwt', livekit_host: 'wss://live.test' } });
    await render(<WatchStream />);

    expect(await screen.findByText('The creator muted your microphone')).toBeTruthy();
  });

  test('someone the creator removed is told, and cannot ask again', async () => {
    mockPanel = open({ status: 'removed' });
    respond(payload());
    await render(<WatchStream />);

    expect(await screen.findByText('The creator removed you from this panel.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask to join the panel' })).toBeNull();
  });

  test('with the panel closed, or on a replay, there is nothing to join', async () => {
    mockPanel = open({ available: false });
    respond(payload());
    await render(<WatchStream />);

    expect(await screen.findByText('full screen')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask to join the panel' })).toBeNull();
  });
});

describe('watching a stream', () => {
  // Like a TikTok live: the stream fills the phone, with the chat floating over it.
  test('a live stream fills the screen with the chat over it', async () => {
    respond(payload());
    await render(<WatchStream />);

    expect(await screen.findByText('full screen')).toBeTruthy();
    expect(screen.getByText('chat for 41 live=true overlay=true')).toBeTruthy();
  });

  // On Android the keyboard covered the chat box: the window does not shrink
  // for it, so the chat must sit inside what lifts it.
  test('the chat rises above the keyboard', async () => {
    respond(payload());
    await render(<WatchStream />);

    const lift = await screen.findByTestId('keyboard-lift');
    expect(within(lift).getByText('chat for 41 live=true overlay=true')).toBeTruthy();
  });

  test('a replay has no chat', async () => {
    respond(payload({ isLive: false, playbackId: 'pb-rec' }, { status: 'ended' }));
    await render(<WatchStream />);

    expect(await screen.findByText('Replay')).toBeTruthy();
    expect(screen.queryByText(/chat for/)).toBeNull();
  });

  test('the close button leaves, and goes home when opened from a notification', async () => {
    respond(payload());
    await render(<WatchStream />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Close' }));
    expect(mockBack).toHaveBeenCalled();

    mockCanGoBack = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockReplace).toHaveBeenCalledWith('/');
  });

  test('tapping the creator opens their profile', async () => {
    respond(payload());
    await render(<WatchStream />);

    await fireEvent.press(await screen.findByRole('link', { name: 'Sarah Creator' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/creator/[id]', params: { id: '6' } });
  });

  test('a fan who has not unlocked the stream sees no chat, as the server refuses it', async () => {
    respond(lockedPaid);
    await render(<WatchStream />);

    expect(await screen.findByText('Unlock this stream for 15 credits.')).toBeTruthy();
    expect(screen.queryByText(/chat for/)).toBeNull();
  });

  test('a stream with chat turned off shows none', async () => {
    respond(payload({}, { chat_enabled: false }));
    await render(<WatchStream />);

    expect(await screen.findByText('Morning Q&A')).toBeTruthy();
    expect(screen.queryByText(/chat for/)).toBeNull();
  });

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

  test('a subscribers stream offers the subscription right there, and plays once subscribed', async () => {
    const gated = payload(
      { playbackId: null, hasAccess: false, needsSubscription: true },
      { access_level: 'subscribers_only' },
    );
    respond(gated, payload({}, { access_level: 'subscribers_only' }));
    await render(<WatchStream />);

    expect(await screen.findByText('Only Sarah Creator’s channel subscribers can watch this stream.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Subscribe (mock)' }));

    expect(await screen.findByText('full screen')).toBeTruthy();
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

  // A stream deleted while fans watch used to stay on screen as LIVE with an
  // open chat box, and every message failed with "We couldn't find that".
  test('a stream removed while watching says so, with no chat left to fail', async () => {
    jest.useFakeTimers();
    let removed = false;
    mockGet.mockImplementation(async (path: string) => {
      if (path !== '/api/v1/streams/s41') throw new Error(`unexpected ${path}`);
      if (removed) throw new ApiError(404, 'We couldn’t find that. It may have been removed.');
      return payload();
    });
    await render(<WatchStream />);
    expect(await screen.findByText('chat for 41 live=true overlay=true')).toBeTruthy();

    removed = true;
    await act(async () => {
      jest.advanceTimersByTime(POLL_MS);
    });

    expect(await screen.findByText('We couldn’t find that. It may have been removed.')).toBeTruthy();
    expect(screen.queryByText(/chat for/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Go back' })).toBeTruthy();
  });

  test('a missed check while live keeps the stream playing', async () => {
    jest.useFakeTimers();
    let offline = false;
    mockGet.mockImplementation(async (path: string) => {
      if (offline) throw new Error('offline');
      if (path === '/api/v1/streams/s41') return payload();
      throw new Error(`unexpected ${path}`);
    });
    await render(<WatchStream />);
    expect(await screen.findByText('LIVE')).toBeTruthy();

    offline = true;
    await act(async () => {
      jest.advanceTimersByTime(POLL_MS);
    });

    expect(screen.getByText('LIVE')).toBeTruthy();
    expect(screen.getByText('chat for 41 live=true overlay=true')).toBeTruthy();
  });

  // The creator turned chat off and the fans kept the box to type in: a check
  // only took over when the status changed (a new token restarts the player),
  // so a chat switch on a stream still live was dropped.
  test('when the creator turns chat off, the fan loses the chat at the next check, and gets it back', async () => {
    jest.useFakeTimers();
    respond(
      payload({ playbackToken: 'tok-1' }),
      payload({ playbackToken: 'tok-2' }, { chat_enabled: false }),
      payload({ playbackToken: 'tok-3' }, { chat_enabled: true }),
    );
    await render(<WatchStream />);
    expect(await screen.findByText('chat for 41 live=true overlay=true')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(POLL_MS);
    });
    expect(screen.queryByText(/chat for 41/)).toBeNull();
    // The video carries on: the stream was not reloaded for a chat switch.
    expect(screen.getByText('LIVE')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(POLL_MS);
    });
    expect(await screen.findByText('chat for 41 live=true overlay=true')).toBeTruthy();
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

// STREAM-60: viewers react during the stream, and everyone sees the count.
describe('reactions', () => {
  const sent = () => mockPost.mock.calls.filter(([path]) => path === '/api/v1/streams/41/reactions');

  test('a live stream shows how many reactions it has had', async () => {
    respond(payload({}, { reactions_count: 12 }));
    await render(<WatchStream />);

    expect(await screen.findByLabelText('12 reactions')).toBeTruthy();
  });

  test('a viewer reacts, and it counts at once', async () => {
    respond(payload({}, { reactions_count: 12 }));
    mockPost.mockImplementation(async (path: string) =>
      path === '/api/v1/streams/41/reactions' ? { reaction: { id: 1, reaction: 'fire' }, total: 20 } : {},
    );
    await render(<WatchStream />);

    for (const label of ['React with a heart', 'React with applause', 'React with a thumbs up', 'React with a smile']) {
      expect(await screen.findByRole('button', { name: label })).toBeTruthy();
    }
    await fireEvent.press(screen.getByRole('button', { name: 'React with fire' }));

    expect(sent()).toEqual([['/api/v1/streams/41/reactions', { reaction: 'fire' }]]);
    // The server's own total then replaces the guess.
    expect(await screen.findByLabelText('20 reactions')).toBeTruthy();
  });

  test('a reaction the server refuses is taken back off the count', async () => {
    respond(payload({}, { reactions_count: 12 }));
    mockPost.mockImplementation(async (path: string) => {
      if (path === '/api/v1/streams/41/reactions')
        throw new ApiError(422, 'Reactions are only available while the stream is live.');
      return {};
    });
    await render(<WatchStream />);

    await fireEvent.press(await screen.findByRole('button', { name: 'React with a heart' }));

    expect(await screen.findByLabelText('12 reactions')).toBeTruthy();
  });

  test('reactions from everyone else arrive through the live chat', async () => {
    respond(payload({}, { reactions_count: 12 }));
    await render(<WatchStream />);
    await screen.findByLabelText('12 reactions');

    await act(async () => mockOnReaction?.({ reaction: 'clap', total: 31 }));

    expect(screen.getByLabelText('31 reactions')).toBeTruthy();
  });

  test('without the live channel, the next check brings the count up to date', async () => {
    jest.useFakeTimers();
    respond(
      payload({ playbackToken: 'tok-1' }, { reactions_count: 12 }),
      payload({ playbackToken: 'tok-2' }, { reactions_count: 15 }),
    );
    await render(<WatchStream />);
    expect(await screen.findByLabelText('12 reactions')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(POLL_MS);
    });

    expect(screen.getByLabelText('15 reactions')).toBeTruthy();
    // Taking the count does not restart the video.
    expect(screen.getByText(/protect=true/)).toBeTruthy();
  });

  test('the creator watching their own stream sees the count but has nothing to press', async () => {
    mockMeId = 6;
    respond(payload({}, { reactions_count: 4 }));
    await render(<WatchStream />);

    expect(await screen.findByLabelText('4 reactions')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'React with a heart' })).toBeNull();
  });

  test('a replay shows the count the stream ended with, and takes no new reactions', async () => {
    respond(payload({ playbackId: 'pb-replay', isLive: false }, { status: 'ended', reactions_count: 88 }));
    await render(<WatchStream />);

    expect(await screen.findByLabelText('88 reactions')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'React with a heart' })).toBeNull();
  });

  test('a fan who has not unlocked a paid stream cannot react', async () => {
    respond(lockedPaid);
    await render(<WatchStream />);

    await screen.findByRole('button', { name: 'Unlock for 15 credits' });
    expect(screen.queryByRole('button', { name: 'React with a heart' })).toBeNull();
  });

  // The owner's ask: double tap the picture to send a heart, as on other apps.
  test('a double tap on the picture sends a heart and counts it', async () => {
    respond(payload({}, { reactions_count: 12 }));
    mockPost.mockImplementation(async (path: string) =>
      path === '/api/v1/streams/41/reactions' ? { reaction: { id: 1, reaction: 'heart' }, total: 13 } : {},
    );
    await render(<WatchStream />);

    const picture = await screen.findByTestId('tap-to-react');
    await fireEvent.press(picture, { nativeEvent: { locationX: 120, locationY: 300 } });
    await fireEvent.press(picture, { nativeEvent: { locationX: 120, locationY: 300 } });

    expect(sent()).toEqual([['/api/v1/streams/41/reactions', { reaction: 'heart' }]]);
    expect(await screen.findByLabelText('13 reactions')).toBeTruthy();
  });

  test('a single tap on the picture sends nothing', async () => {
    respond(payload({}, { reactions_count: 12 }));
    await render(<WatchStream />);

    await fireEvent.press(await screen.findByTestId('tap-to-react'));

    expect(sent()).toEqual([]);
    expect(screen.getByLabelText('12 reactions')).toBeTruthy();
  });

  test('two taps far apart in time are not a double tap', async () => {
    jest.useFakeTimers();
    respond(payload({}, { reactions_count: 12 }));
    await render(<WatchStream />);

    const picture = await screen.findByTestId('tap-to-react');
    await fireEvent.press(picture);
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await fireEvent.press(picture);

    expect(sent()).toEqual([]);
  });

  test('the creator watching their own stream has no double tap', async () => {
    mockMeId = 6;
    respond(payload({}, { reactions_count: 4 }));
    await render(<WatchStream />);

    await screen.findByLabelText('4 reactions');
    expect(screen.queryByTestId('tap-to-react')).toBeNull();
  });

  test('a replay has no double tap', async () => {
    respond(payload({ playbackId: 'pb-replay', isLive: false }, { status: 'ended', reactions_count: 88 }));
    await render(<WatchStream />);

    await screen.findByLabelText('88 reactions');
    expect(screen.queryByTestId('tap-to-react')).toBeNull();
  });

  // The owner's ask: tapping the count shows how many of each reaction there were.
  test('tapping the count shows how many of each reaction the stream has had', async () => {
    respond(payload({}, { reactions_count: 5 }));
    await render(<WatchStream />);

    await fireEvent.press(await screen.findByRole('button', { name: '5 reactions' }));

    expect(await screen.findByLabelText('❤️ Heart: 3')).toBeTruthy();
    expect(screen.getByLabelText('🔥 Fire: 2')).toBeTruthy();
    expect(screen.queryByLabelText(/Smile/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByLabelText('❤️ Heart: 3')).toBeNull();
  });
});
