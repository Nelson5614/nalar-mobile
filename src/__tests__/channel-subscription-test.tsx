import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import ChannelSubscription from '@/app/channel-subscription';
import CreatorStudio from '@/app/creator-studio';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPut = jest.fn();
const mockPush = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    put: (...args: unknown[]) => mockPut(...args),
  },
}));

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args), back: jest.fn() },
  Stack: { Screen: () => null },
}));

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const earnings = {
  data: { credit_value_lsl: 3, platform_fee_percentage: 25, sale_fees: { channel_subscription: 20 } },
};
const settings = (extra: object = {}) => ({
  enabled: false,
  monthly_price_credits: null,
  min_price_credits: 5,
  max_price_credits: 500,
  ...extra,
});

function serve(current: object) {
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(path === '/api/v1/creator/earnings' ? earnings : current),
  );
}

beforeEach(() => jest.clearAllMocks());

// The web Creator Studio's Subscription tab (ChannelSubscriptionManager.vue).
describe('channel subscription', () => {
  test('Creator Studio opens it in the app', async () => {
    await render(<CreatorStudio />);

    await fireEvent.press(screen.getByLabelText('Subscription'));

    expect(mockPush).toHaveBeenCalledWith('/channel-subscription');
  });

  test('off by default, with the price hidden until it is turned on', async () => {
    serve(settings());
    await render(<ChannelSubscription />);

    const toggle = await screen.findByLabelText('Enable channel subscription');
    expect(toggle.props.accessibilityState).toEqual({ checked: false });
    expect(screen.queryByLabelText('Monthly price (credits)')).toBeNull();

    await fireEvent.press(toggle);
    expect(screen.getByLabelText('Enable channel subscription').props.accessibilityState).toEqual({ checked: true });

    expect(screen.getByLabelText('Monthly price (credits)')).toBeTruthy();
    expect(screen.getByText('Minimum 5 credits · maximum 500.')).toBeTruthy();
  });

  test('shows the saved price with the subscription fee estimate per subscriber', async () => {
    serve(settings({ enabled: true, monthly_price_credits: 40 }));
    await render(<ChannelSubscription />);

    expect(await screen.findByDisplayValue('40')).toBeTruthy();
    // 40 credits at M3, less the 20% subscription fee.
    expect(screen.getByText('Estimated earnings: M96.00 per subscriber/month')).toBeTruthy();
  });

  test('saves the setting and says so', async () => {
    serve(settings());
    mockPut.mockResolvedValue({ enabled: true, monthly_price_credits: 40 });
    await render(<ChannelSubscription />);

    await fireEvent.press(await screen.findByLabelText('Enable channel subscription'));
    await fireEvent.changeText(screen.getByLabelText('Monthly price (credits)'), '4a0');
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith('/api/v1/channel-subscription/settings', {
        enabled: true,
        monthly_price_credits: 40,
      }),
    );
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  test('turning it off sends no price', async () => {
    serve(settings({ enabled: true, monthly_price_credits: 40 }));
    mockPut.mockResolvedValue({ enabled: false, monthly_price_credits: 40 });
    await render(<ChannelSubscription />);

    await fireEvent.press(await screen.findByLabelText('Enable channel subscription'));
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith('/api/v1/channel-subscription/settings', {
        enabled: false,
        monthly_price_credits: null,
      }),
    );
  });

  test('a price the server refuses shows under the price', async () => {
    serve(settings({ enabled: true, monthly_price_credits: 40 }));
    mockPut.mockRejectedValue(
      new ApiError(422, 'The monthly price credits field must be at least 5.', {
        monthly_price_credits: 'The monthly price must be at least 5.',
      }),
    );
    await render(<ChannelSubscription />);

    await fireEvent.press(await screen.findByText('Save'));

    expect(await screen.findByText('The monthly price must be at least 5.')).toBeTruthy();
    expect(screen.queryByText('Saved.')).toBeNull();
  });

  test('a failed load says so plainly', async () => {
    mockGet.mockRejectedValue(new Error('Network request failed'));
    await render(<ChannelSubscription />);

    expect(await screen.findByText('We could not load your subscription settings. Please try again.')).toBeTruthy();
  });
});
