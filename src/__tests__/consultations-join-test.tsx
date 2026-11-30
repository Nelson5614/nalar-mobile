import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import JoinSession from '@/app/consultations/[booking]/join';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockReplace = jest.fn();
const mockReload = jest.fn();
const mockOpenBrowser = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  useSession: () => ({
    launch: {
      route: 'home',
      config: { top_up: { url: 'http://nalar.test/credits', link_enabled: { ios: true, android: true } } },
      me: { credit_balance: 100 },
    },
    reload: (...args: unknown[]) => mockReload(...args),
  }),
}));

jest.mock('@/lib/config', () => ({ PLATFORM: 'ios', API_URL: 'http://nalar.test' }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args) }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  router: { replace: (...args: unknown[]) => mockReplace(...args), back: jest.fn() },
  Stack: { Screen: () => null },
}));

const page = (state: string, extra: object = {}) => ({
  data: {
    state,
    balance: state === 'pay' ? 100 : null,
    session: {
      public_id: 'bk77',
      title: 'Brand strategy call',
      description: 'An hour on your positioning.',
      is_instant: true,
      scheduled_for: '2026-11-25T10:00:00+00:00',
      room_opens_at: '2026-11-25T09:50:00+00:00',
      duration_minutes: 60,
      price_credits: 40,
      creator: { public_id: 'c6', name: 'Sarah Creator', profile_photo_url: null },
    },
    ...extra,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { booking: 'bk77' };
});

// CONSULT-18: the web's Consultations/Join, where a shared session link lands.
describe('a shared session link', () => {
  test('shows the session, what it costs and the balance after', async () => {
    mockGet.mockResolvedValue(page('pay'));

    await render(<JoinSession />);

    expect(mockGet).toHaveBeenCalledWith('/api/v1/consultations/bookings/bk77/join');
    expect(await screen.findByText('Brand strategy call')).toBeTruthy();
    expect(screen.getByText('Video call with Sarah Creator')).toBeTruthy();
    expect(screen.getByText('An hour on your positioning.')).toBeTruthy();
    expect(screen.getByText('Happening now')).toBeTruthy();
    expect(screen.getByText('1 hr')).toBeTruthy();
    expect(screen.getByText('40 credits')).toBeTruthy();
    expect(screen.getByText('100 credits')).toBeTruthy();
    expect(screen.getByText('60 credits')).toBeTruthy();
    expect(screen.getByText('Calls are not recorded.')).toBeTruthy();
  });

  test('paying takes the seat and opens the room when it is open', async () => {
    mockGet.mockResolvedValue(page('pay'));
    mockPost.mockResolvedValue({ data: { can_join: true, room_opens_at: '2026-11-25T09:50:00+00:00' } });
    await render(<JoinSession />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Pay 40 credits and join' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/consultations/bookings/bk77/join');
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith({ pathname: '/consultations/room', params: { booking: 'bk77' } }),
    );
    expect(mockReload).toHaveBeenCalled();
  });

  test('paying before the room opens says when it does', async () => {
    mockGet.mockResolvedValue(page('pay'));
    mockPost.mockResolvedValue({ data: { can_join: false, room_opens_at: '2026-11-26T09:50:00+00:00' } });
    await render(<JoinSession />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Pay 40 credits and join' }));

    expect(await screen.findByText(/^You’re in. The room opens /)).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test('a refused payment shows the reason and charges nothing', async () => {
    mockGet.mockResolvedValue(page('pay'));
    mockPost.mockRejectedValue(new ApiError(422, 'This session is full.'));
    await render(<JoinSession />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Pay 40 credits and join' }));

    expect(await screen.findByText('This session is full.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test('too few credits offers a top-up instead of paying', async () => {
    mockGet.mockResolvedValue(page('pay', { balance: 10 }));
    await render(<JoinSession />);

    expect(await screen.findByText('You don’t have enough credits.')).toBeTruthy();
    expect(screen.getByText('You need 40 credits but have 10.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pay 40 credits and join' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Buy credits' }));
    expect(mockOpenBrowser).toHaveBeenCalledWith('http://nalar.test/credits');
  });

  test('someone who already has a seat walks into an open room', async () => {
    mockGet.mockResolvedValue(page('open'));
    await render(<JoinSession />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Join consultation' }));

    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/consultations/room', params: { booking: 'bk77' } });
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('a seat for later says when the room opens', async () => {
    mockGet.mockResolvedValue(page('waiting'));
    await render(<JoinSession />);

    expect(await screen.findByText(/^You’re in. The room opens /)).toBeTruthy();
    expect(screen.queryByText('40 credits')).toBeNull();
  });

  test('an ended session says so', async () => {
    mockGet.mockResolvedValue(page('ended'));
    await render(<JoinSession />);

    expect(await screen.findByText('This session has ended')).toBeTruthy();
    expect(screen.getByText('Ask Sarah Creator for another time.')).toBeTruthy();
  });

  test('a link that cannot be read says so', async () => {
    mockGet.mockRejectedValue(new ApiError(404, 'Not found.'));
    await render(<JoinSession />);

    expect(await screen.findByText('Not found.')).toBeTruthy();
  });
});
