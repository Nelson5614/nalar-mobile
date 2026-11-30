import { fireEvent, render, screen } from '@testing-library/react-native';

import Credits from '@/app/(tabs)/credits';

const mockGet = jest.fn();
const mockPush = jest.fn();
const mockOpenBrowser = jest.fn();
let mockLinkEnabled = true;

jest.mock('@/lib/session', () => ({
  api: { get: (...args: unknown[]) => mockGet(...args) },
  useSession: () => ({
    launch: {
      route: 'home',
      config: { top_up: { url: 'http://nalar.test/credits', link_enabled: { ios: mockLinkEnabled } } },
      me: { credit_balance: 860 },
    },
    reload: jest.fn(),
  }),
}));

jest.mock('@/lib/config', () => ({ PLATFORM: 'ios', API_URL: 'http://nalar.test' }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args) }));
jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { push: (...args: unknown[]) => mockPush(...args) },
}));

const packages = {
  packages: [
    { id: 1, amount: 1, credits: 1, price: 3, label: '1 Credit' },
    { id: 2, amount: 5, credits: 5, price: 15, label: '5 Credits' },
  ],
};

const transaction = (extra: object = {}) => ({
  id: 1,
  amount: 100,
  type: 'purchase',
  description: null,
  created_at: '2026-11-10T10:00:00+00:00',
  media: null,
  ...extra,
});

const history = (transactions: object[], current = 1, last = 1) => ({
  transactions,
  meta: { current_page: current, last_page: last, total: transactions.length },
});

const unlocked = (content: object[]) => ({ content, meta: { current_page: 1, last_page: 1, total: content.length } });

function respond(routes: Record<string, unknown>) {
  mockGet.mockImplementation((path: string) => {
    const match = Object.keys(routes).find((prefix) => path.startsWith(prefix));
    return match ? Promise.resolve(routes[match]) : Promise.reject(new Error(`unexpected ${path}`));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLinkEnabled = true;
});

describe('the Credits tab', () => {
  test('opens on buying, like the web, and sends the chosen package to the web checkout', async () => {
    respond({ '/api/v1/settings/credit-packages': packages });

    await render(<Credits />);

    expect(screen.getByText('Available Credits')).toBeTruthy();
    expect(screen.getByText('860')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Buy credits' }).props.accessibilityState.selected).toBe(true);

    expect(await screen.findByText('5 credits')).toBeTruthy();
    expect(screen.getByText('LSL 15.00')).toBeTruthy();
    expect(screen.getAllByText('LSL 3.00 each')).toHaveLength(2);

    await fireEvent.press(screen.getByRole('radio', { name: '5 credits for LSL 15.00' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Continue to checkout' }));

    expect(mockOpenBrowser).toHaveBeenCalledWith('http://nalar.test/credits/checkout?package=2');
  });

  test('without a package chosen, checkout asks for one', async () => {
    respond({ '/api/v1/settings/credit-packages': packages });

    await render(<Credits />);
    await screen.findByText('5 credits');
    await fireEvent.press(screen.getByRole('button', { name: 'Continue to checkout' }));

    expect(screen.getByText('Choose a credit package first.')).toBeTruthy();
    expect(mockOpenBrowser).not.toHaveBeenCalled();
  });

  test('where the store does not allow buying outside the app, there is no buy tab', async () => {
    mockLinkEnabled = false;
    respond({ '/api/v1/credits/transactions': history([transaction()]) });

    await render(<Credits />);

    expect(screen.queryByRole('tab', { name: 'Buy credits' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'History' }).props.accessibilityState.selected).toBe(true);
    expect(await screen.findByText('Bought credits')).toBeTruthy();
    expect(mockGet).not.toHaveBeenCalledWith('/api/v1/settings/credit-packages');
  });

  test('history shows what each movement was for, in or out, and loads more at the end', async () => {
    respond({
      '/api/v1/credits/transactions?page=1': history(
        [
          transaction({ id: 3, amount: -25, type: 'usage', description: 'Shop purchase: Lighting workbook' }),
          transaction({ id: 2, amount: -10, type: 'usage', media: { id: 4, title: 'Studio tour' } }),
          transaction({ id: 1, amount: 40, type: 'refund' }),
        ],
        1,
        2,
      ),
      '/api/v1/credits/transactions?page=2': history([transaction({ id: 0, amount: 5, type: 'welcome_bonus' })], 2, 2),
    });

    await render(<Credits />);
    await fireEvent.press(screen.getByRole('tab', { name: 'History' }));

    expect(await screen.findByText('Shop purchase: Lighting workbook')).toBeTruthy();
    expect(screen.getByText('25 credits')).toBeTruthy();
    expect(screen.getByText('Unlocked “Studio tour”')).toBeTruthy();
    expect(screen.getByText('Refund')).toBeTruthy();
    expect(screen.getAllByLabelText('Credits out')).toHaveLength(2);
    expect(screen.getAllByLabelText('Credits in')).toHaveLength(1);

    await fireEvent(screen.getByTestId('credits-list'), 'onEndReached');
    expect(await screen.findByText('Welcome bonus')).toBeTruthy();
  });

  test('unlocked videos open to watch', async () => {
    respond({
      '/api/v1/credits/unlocked': unlocked([
        {
          id: 9,
          created_at: '2026-11-02T10:00:00+00:00',
          media: {
            id: 4,
            public_id: 'abc123',
            title: 'Members-only masterclass',
            mux_playback_id: 'signed-pb',
            thumbnail_url: null,
            thumbnail_token: 'tok',
          },
        },
      ]),
    });

    await render(<Credits />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Unlocked' }));

    expect(await screen.findByText('Members-only masterclass')).toBeTruthy();
    expect(screen.getByText(/^Unlocked /)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Watch Members-only masterclass' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/watch/[id]', params: { id: 'abc123' } });
  });

  test('says so when nothing has been unlocked yet', async () => {
    respond({ '/api/v1/credits/unlocked': unlocked([]) });

    await render(<Credits />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Unlocked' }));

    expect(await screen.findByText('No unlocked content')).toBeTruthy();
  });
});

// Android draws under the status bar unless a screen keeps clear of it, and
// the iOS-only scroll inset did nothing there.
test('Credits starts below the status bar, as Home and Inbox do', async () => {
  respond({ '/api/v1/settings/credit-packages': packages });
  await render(<Credits />);

  expect(screen.getByTestId('tab-screen').props.edges).toMatchObject({ top: 'additive', bottom: 'off' });
});
