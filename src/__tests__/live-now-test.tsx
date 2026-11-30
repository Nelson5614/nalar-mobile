import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { LIVE_POLL_MS, LiveNow, thumbnailFor } from '@/components/live-now';

const mockGet = jest.fn();
const mockPush = jest.fn();
const mockLeave = jest.fn();
let mockOnChange: (() => void) | null = null;
let mockRealtime: object | undefined = { key: 'k', host: 'nalar.test', port: 8080, scheme: 'http' };

jest.mock('@/lib/session', () => ({
  api: { get: (...args: unknown[]) => mockGet(...args) },
  useSession: () => ({ launch: { route: 'home', config: { realtime: mockRealtime } } }),
}));

jest.mock('@/lib/realtime', () => ({
  watchLiveStreams: (config: unknown, onChange: () => void) => {
    if (!config) return null;
    mockOnChange = onChange;
    return mockLeave;
  },
}));

jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args) } }));

const live = (id: number, extra: object = {}) => ({
  id,
  public_id: `s${id}`,
  title: `Stream ${id}`,
  status: 'live',
  is_premium: false,
  thumbnail_url: `https://image.mux.com/pb-${id}/thumbnail.jpg`,
  thumbnail_token: null,
  creator: { id: 6, name: 'Sarah Creator' },
  ...extra,
});

const list = (...streams: object[]) => ({ streams: { data: streams } });

beforeEach(() => {
  jest.clearAllMocks();
  mockOnChange = null;
  mockRealtime = { key: 'k', host: 'nalar.test', port: 8080, scheme: 'http' };
});

describe('<LiveNow />', () => {
  test('shows who is live, as the web feed’s Live Now row does', async () => {
    mockGet.mockResolvedValue(list(live(41), live(42, { creator: { id: 7, name: 'Thabo Host' } })));
    await render(<LiveNow />);

    expect(await screen.findByText('Live now')).toBeTruthy();
    expect(screen.getByText('Stream 41')).toBeTruthy();
    expect(screen.getByText('Thabo Host')).toBeTruthy();
    expect(screen.getAllByText('LIVE')).toHaveLength(2);
    expect(mockGet).toHaveBeenCalledWith('/api/v1/streams/discover?status=live&per_page=10');
  });

  test('See all opens every live stream', async () => {
    mockGet.mockResolvedValue(list(live(41)));
    await render(<LiveNow />);

    await fireEvent.press(await screen.findByRole('link', { name: 'See all live streams' }));
    expect(mockPush).toHaveBeenCalledWith('/streams');
  });

  test('tapping a stream opens it', async () => {
    mockGet.mockResolvedValue(list(live(41)));
    await render(<LiveNow />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Stream 41, live now with Sarah Creator' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/stream/[id]', params: { id: 's41' } });
  });

  test('with nobody live, the row is not there at all', async () => {
    mockGet.mockResolvedValue(list());
    await render(<LiveNow />);

    await act(async () => {});
    expect(mockGet).toHaveBeenCalled();
    expect(screen.queryByText('Live now')).toBeNull();
  });

  test('a failed load leaves the feed alone instead of showing an error', async () => {
    mockGet.mockRejectedValue(new Error('offline'));
    await render(<LiveNow />);

    await act(async () => {});
    expect(screen.queryByText('Live now')).toBeNull();
  });

  test('a creator going live appears without a refresh', async () => {
    mockGet.mockResolvedValueOnce(list()).mockResolvedValueOnce(list(live(43)));
    await render(<LiveNow />);
    await act(async () => {});

    await act(async () => mockOnChange?.());

    expect(await screen.findByText('Stream 43')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  test('a stream that ends drops out without a refresh', async () => {
    mockGet.mockResolvedValueOnce(list(live(41), live(42))).mockResolvedValueOnce(list(live(42)));
    await render(<LiveNow />);
    expect(await screen.findByText('Stream 41')).toBeTruthy();

    await act(async () => mockOnChange?.());

    expect(screen.queryByText('Stream 41')).toBeNull();
    expect(screen.getByText('Stream 42')).toBeTruthy();
  });

  test('pulling the feed to refresh reloads the row too', async () => {
    mockGet.mockResolvedValue(list(live(41)));
    const view = await render(<LiveNow refreshKey={0} />);
    expect(await screen.findByText('Stream 41')).toBeTruthy();

    await view.rerender(<LiveNow refreshKey={1} />);
    await act(async () => {});

    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  test('leaving Home stops listening', async () => {
    mockGet.mockResolvedValue(list());
    const view = await render(<LiveNow />);
    await act(async () => {});

    await view.unmount();
    expect(mockLeave).toHaveBeenCalled();
  });

  // The owner went live from a phone and Home never showed it: with no realtime
  // the row loaded once and never looked again.
  test('without realtime, a creator going live appears within the next check', async () => {
    jest.useFakeTimers();
    mockRealtime = undefined;
    mockGet.mockResolvedValueOnce(list()).mockResolvedValue(list(live(43)));
    await render(<LiveNow />);
    await act(async () => {});
    expect(screen.queryByText('Stream 43')).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(LIVE_POLL_MS);
    });

    expect(await screen.findByText('Stream 43')).toBeTruthy();
    jest.useRealTimers();
  });

  test('without realtime on the server, the row still loads', async () => {
    mockRealtime = undefined;
    mockGet.mockResolvedValue(list(live(41)));
    await render(<LiveNow />);

    expect(await screen.findByText('Stream 41')).toBeTruthy();
  });
});

describe('thumbnailFor', () => {
  test('a paid stream’s frame needs its signed token, as image.mux.com requires', () => {
    expect(thumbnailFor(live(41, { thumbnail_token: 'tt' }))).toBe(
      'https://image.mux.com/pb-41/thumbnail.jpg?token=tt',
    );
  });

  test('a free stream’s frame is used as it is, and none means none', () => {
    expect(thumbnailFor(live(41))).toBe('https://image.mux.com/pb-41/thumbnail.jpg');
    expect(thumbnailFor(live(41, { thumbnail_url: null }))).toBeNull();
  });
});
