import { fireEvent, render, screen } from '@testing-library/react-native';

import Studio from '@/app/studio';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPush = jest.fn();

jest.mock('@/lib/session', () => ({
  api: { get: (...args: unknown[]) => mockGet(...args) },
  useSession: () => ({ launch: { route: 'home', me: { id: 5, name: 'Sarah Creator', roles: ['creator'] } } }),
}));

jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { push: (...args: unknown[]) => mockPush(...args) },
  Stack: { Screen: () => null },
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));

const dashboard = (extra: object = {}) => ({
  stats: {
    earnings: 1250.5,
    earningsThisMonth: 140,
    followers: 320,
    payingSubscribers: 12,
    circleMembers: 8,
    totalViews: 15400,
    recentViews: 2100,
    uniqueViewers: 900,
    averageWatchPercentage: 61.5,
    watchTimeHours: 48.2,
    availableBalance: 350,
    heldBalance: 40,
    payoutThreshold: 100,
    recentWindowDays: 30,
  },
  earningsBySource: [
    { key: 'circle_membership', label: 'Circle memberships', amount: 900, share: 72 },
    { key: 'shop_order', label: 'Shop orders', amount: 350.5, share: 28 },
  ],
  monthlyEarningsChart: { labels: ['Oct 2026', 'Nov 2026'], data: [300, 140] },
  needsAttention: { ordersAwaitingFulfilment: 2, upcomingConsultations: 1, payoutsInFlight: 0 },
  upcomingBookings: [
    {
      id: 4,
      fan: 'John Fan',
      title: 'Portfolio review',
      scheduled_for: '2026-11-20T10:00:00+00:00',
      duration_minutes: 30,
    },
  ],
  topMedia: [{ id: 7, public_id: 'vid7', title: 'Studio tour', views: 5400, thumbnail_url: null, is_premium: true }],
  payouts: [{ id: 3, amount: 200, status: 'completed', processed_at: '2026-11-01T10:00:00+00:00' }],
  isVerified: true,
  ...extra,
});

beforeEach(() => jest.clearAllMocks());

describe('the Studio tab', () => {
  test('shows the creator’s balance and headline figures, in the web’s money format', async () => {
    mockGet.mockResolvedValue({ data: dashboard() });

    await render(<Studio />);

    expect(await screen.findByText('LSL350.00')).toBeTruthy();
    expect(screen.getByText('LSL40.00 still held until your shop orders are confirmed.')).toBeTruthy();
    expect(screen.getByText('Minimum payout LSL100.00')).toBeTruthy();
    expect(screen.getByText('LSL1250.50')).toBeTruthy();
    expect(screen.getByText('LSL140.00')).toBeTruthy();
    expect(screen.getByText('320')).toBeTruthy();
    expect(screen.getByText('15,400')).toBeTruthy();
    expect(screen.getByText('Views in the last 30 days')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/creator/dashboard');
  });

  test('puts what needs doing first, and only what needs doing', async () => {
    mockGet.mockResolvedValue({ data: dashboard() });

    await render(<Studio />);

    expect(await screen.findByText('2 shop orders to ship or confirm')).toBeTruthy();
    expect(screen.getByText('1 consultation coming up')).toBeTruthy();
    expect(screen.queryByText(/payouts on their way/)).toBeNull();
    expect(screen.getByText('Portfolio review with John Fan')).toBeTruthy();
  });

  test('breaks earnings down by source and lists the top videos', async () => {
    mockGet.mockResolvedValue({ data: dashboard() });

    await render(<Studio />);

    expect(await screen.findByText('Circle memberships')).toBeTruthy();
    expect(screen.getByText('LSL900.00 · 72%')).toBeTruthy();
    expect(screen.getByText('Studio tour')).toBeTruthy();
    expect(screen.getByText('5,400 views')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Open Studio tour' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/watch/[id]', params: { id: 'vid7' } });
  });

  test('a new creator sees a calm empty state instead of zeros everywhere', async () => {
    mockGet.mockResolvedValue({
      data: dashboard({
        earningsBySource: [],
        topMedia: [],
        payouts: [],
        upcomingBookings: [],
        needsAttention: { ordersAwaitingFulfilment: 0, upcomingConsultations: 0, payoutsInFlight: 0 },
      }),
    });

    await render(<Studio />);

    expect(await screen.findByText('Nothing needs you right now.')).toBeTruthy();
    expect(screen.getByText('Your earnings will show here once fans start paying for your work.')).toBeTruthy();
  });

  test('says what went wrong when the dashboard cannot load', async () => {
    mockGet.mockRejectedValue(new ApiError(503, 'Something went wrong on our side. Please try again shortly.'));

    await render(<Studio />);

    expect(await screen.findByText('Something went wrong on our side. Please try again shortly.')).toBeTruthy();
  });
});

// The web dashboard's Withdraw button and its verification notice.
describe('withdrawing from the Studio tab', () => {
  test('a verified creator over the minimum opens Withdraw', async () => {
    mockGet.mockResolvedValue({ data: dashboard() });
    await render(<Studio />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Withdraw' }));

    expect(mockPush).toHaveBeenCalledWith('/withdraw');
  });

  test('below the minimum payout the button waits', async () => {
    mockGet.mockResolvedValue({ data: dashboard({ stats: { ...dashboard().stats, availableBalance: 60 } }) });
    await render(<Studio />);

    const button = await screen.findByRole('button', { name: 'Withdraw' });
    expect(button.props.accessibilityState.disabled).toBe(true);
  });

  test('an unverified creator is told to verify first and can go straight there', async () => {
    mockGet.mockResolvedValue({ data: dashboard({ isVerified: false }) });
    await render(<Studio />);

    expect(await screen.findByText('Complete account verification before withdrawing your earnings.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verification required' }).props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(screen.getByRole('button', { name: 'Get verified' }));
    expect(mockPush).toHaveBeenCalledWith('/verification');
  });
});
