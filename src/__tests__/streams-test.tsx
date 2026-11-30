import { act, fireEvent, render, screen } from '@testing-library/react-native';

import LiveStreams from '@/app/streams';
import { LIVE_POLL_MS } from '@/components/live-now';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPush = jest.fn();
let mockOnChange: (() => void) | null = null;
let mockNoRealtime = false;

jest.mock('@/lib/session', () => ({
  api: { get: (...args: unknown[]) => mockGet(...args) },
  useSession: () => ({ launch: { route: 'home', config: { realtime: { key: 'k', host: 'nalar.test' } } } }),
}));

jest.mock('@/lib/realtime', () => ({
  watchLiveStreams: (_config: unknown, onChange: () => void) => {
    if (mockNoRealtime) return null;
    mockOnChange = onChange;
    return jest.fn();
  },
}));

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  Stack: { Screen: () => null },
}));

const live = (id: number, extra: object = {}) => ({
  id,
  public_id: `s${id}`,
  title: `Stream ${id}`,
  thumbnail_url: null,
  thumbnail_token: null,
  creator: { id: 6, name: `Creator ${id}` },
  ...extra,
});

const page = (streams: object[], current = 1, last = 1) => ({
  streams: { data: streams, current_page: current, last_page: last },
});

const url = (n: number) => `/api/v1/streams/discover?status=live&per_page=20&page=${n}`;

beforeEach(() => {
  jest.clearAllMocks();
  mockOnChange = null;
  mockNoRealtime = false;
});

// The web's Discover page: everyone live now, a page at a time.
describe('<LiveStreams />', () => {
  test('lists who is live, and a tap opens the stream', async () => {
    mockGet.mockResolvedValue(page([live(41), live(42)]));
    await render(<LiveStreams />);

    expect(await screen.findByText('Stream 41')).toBeTruthy();
    expect(screen.getByText('Creator 42')).toBeTruthy();
    expect(screen.getAllByText('LIVE')).toHaveLength(2);
    expect(mockGet).toHaveBeenCalledWith(url(1));

    await fireEvent.press(screen.getByRole('button', { name: 'Stream 41, live now with Creator 41' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/stream/[id]', params: { id: 's41' } });
  });

  test('scrolling to the end loads the next page', async () => {
    mockGet.mockImplementation(async (path: string) =>
      path === url(1) ? page([live(41)], 1, 2) : page([live(43)], 2, 2),
    );
    await render(<LiveStreams />);
    expect(await screen.findByText('Stream 41')).toBeTruthy();

    await act(async () => screen.getByTestId('live-streams').props.onEndReached());

    expect(await screen.findByText('Stream 43')).toBeTruthy();
    expect(screen.getByText('Stream 41')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith(url(2));
  });

  test('a stream starting or ending elsewhere refreshes the list', async () => {
    mockGet.mockResolvedValueOnce(page([live(41)])).mockResolvedValueOnce(page([live(44)]));
    await render(<LiveStreams />);
    expect(await screen.findByText('Stream 41')).toBeTruthy();

    await act(async () => mockOnChange?.());

    expect(await screen.findByText('Stream 44')).toBeTruthy();
    expect(screen.queryByText('Stream 41')).toBeNull();
  });

  // With no realtime, the list checked once and never again.
  test('without realtime, the list checks again every 30 seconds', async () => {
    jest.useFakeTimers();
    mockNoRealtime = true;
    mockGet.mockResolvedValueOnce(page([live(41)])).mockResolvedValue(page([live(41), live(44)]));
    await render(<LiveStreams />);
    expect(await screen.findByText('Stream 41')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(LIVE_POLL_MS);
    });

    expect(await screen.findByText('Stream 44')).toBeTruthy();
    jest.useRealTimers();
  });

  test('with nobody live, it says so', async () => {
    mockGet.mockResolvedValue(page([]));
    await render(<LiveStreams />);

    expect(await screen.findByText('Nobody is live right now. Check back soon.')).toBeTruthy();
  });

  test('a failed load says so and can be tried again', async () => {
    mockGet
      .mockRejectedValueOnce(new ApiError(0, 'You’re offline. Check your connection.'))
      .mockResolvedValue(page([live(41)]));
    await render(<LiveStreams />);

    expect(await screen.findByText('You’re offline. Check your connection.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Stream 41')).toBeTruthy();
  });
});
