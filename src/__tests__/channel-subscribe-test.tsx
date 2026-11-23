import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { ChannelSubscribe } from '@/components/channel-subscribe';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockReload = jest.fn();
const mockPush = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  useSession: () => ({ reload: (...args: unknown[]) => mockReload(...args) }),
}));

jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args) } }));

const RENEWS = '2026-12-23T10:00:00Z';
const renewsOn = new Date(RENEWS).toLocaleDateString();

const status = (extra: object = {}) => ({
  available: true,
  monthly_price_credits: 50,
  is_subscribed: false,
  status: null,
  renews_at: null,
  subscription: null,
  ...extra,
});
const active = status({ is_subscribed: true, status: 'active', renews_at: RENEWS, subscription: { id: 12 } });

/** Each status read answers the next of these, then keeps the last. */
function respond(...answers: object[]) {
  let call = 0;
  mockGet.mockImplementation(async (path: string) => {
    if (path === '/api/v1/channels/6/subscription-status') return answers[Math.min(call++, answers.length - 1)];
    throw new Error(`unexpected ${path}`);
  });
}

async function confirmWith(button: string) {
  const calls = (Alert.alert as jest.Mock).mock.calls;
  const buttons = calls[calls.length - 1][2] as { text: string; onPress?: () => void }[];
  await act(async () => buttons.find((b) => b.text === button)?.onPress?.());
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('<ChannelSubscribe />', () => {
  test('a creator who offers no subscription shows nothing', async () => {
    respond(status({ available: false }));
    await render(<ChannelSubscribe creatorId={6} creatorName="Sarah Creator" />);

    await act(async () => {});
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('a fan subscribes after confirming the monthly price', async () => {
    const onChange = jest.fn();
    respond(status(), active);
    mockPost.mockResolvedValue({ message: 'Subscribed to the channel.' });
    await render(<ChannelSubscribe creatorId={6} creatorName="Sarah Creator" onChange={onChange} />);

    expect(await screen.findByText('Subscriptions renew each month with M-Pesa.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Subscribe · 50 credits/mo' }));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Subscribe to Sarah Creator?',
      'This uses 50 credits now and renews each month with M-Pesa. You can cancel any time.',
      expect.any(Array),
    );
    await confirmWith('Subscribe');

    expect(mockPost).toHaveBeenCalledWith('/api/v1/channels/6/subscribe');
    expect(mockReload).toHaveBeenCalled();
    expect(onChange).toHaveBeenCalled();
    expect(await screen.findByText('Subscribed')).toBeTruthy();
    expect(screen.getByText(`Renews ${renewsOn}`)).toBeTruthy();
  });

  test('without an M-Pesa payment method the fan is sent to add one', async () => {
    respond(status());
    mockPost.mockRejectedValue(
      new ApiError(422, 'Add an M-Pesa payment method with a Direct Debit mandate before subscribing.'),
    );
    await render(<ChannelSubscribe creatorId={6} creatorName="Sarah Creator" />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Subscribe · 50 credits/mo' }));
    await confirmWith('Subscribe');

    expect(
      await screen.findByText('Add an M-Pesa payment method with a Direct Debit mandate before subscribing.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Add M-Pesa payment method' }));
    expect(mockPush).toHaveBeenCalledWith('/payment-methods');
  });

  test('any other refusal shows the server’s reason', async () => {
    respond(status());
    mockPost.mockRejectedValue(new ApiError(402, 'You need more credits to subscribe. Top up to continue.'));
    await render(<ChannelSubscribe creatorId={6} creatorName="Sarah Creator" />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Subscribe · 50 credits/mo' }));
    await confirmWith('Subscribe');

    expect(await screen.findByText('You need more credits to subscribe. Top up to continue.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add M-Pesa payment method' })).toBeNull();
  });

  test('a subscriber can cancel and keeps access until it expires', async () => {
    respond(active, status({ is_subscribed: true, status: 'cancelled', renews_at: RENEWS, subscription: { id: 12 } }));
    mockPost.mockResolvedValue({ message: 'Subscription cancelled.' });
    await render(<ChannelSubscribe creatorId={6} creatorName="Sarah Creator" />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel subscription' }));
    await confirmWith('Cancel subscription');

    expect(mockPost).toHaveBeenCalledWith('/api/v1/channel-subscriptions/12/cancel');
    expect(await screen.findByText(`Cancelled. You keep access until ${renewsOn}.`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel subscription' })).toBeNull();
  });

  test('a paused subscription can be reactivated', async () => {
    respond(status({ is_subscribed: false, status: 'paused', subscription: { id: 12 } }), active);
    mockPost.mockResolvedValue({ message: 'Subscription reactivated.' });
    await render(<ChannelSubscribe creatorId={6} creatorName="Sarah Creator" />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Reactivate · 50 credits/mo' }));
    await confirmWith('Reactivate');

    expect(mockPost).toHaveBeenCalledWith('/api/v1/channel-subscriptions/12/reactivate');
    expect(await screen.findByText('Subscribed')).toBeTruthy();
  });

  test('a failed status read hides the control instead of breaking the page', async () => {
    mockGet.mockRejectedValue(new Error('offline'));
    await render(<ChannelSubscribe creatorId={6} creatorName="Sarah Creator" />);

    await act(async () => {});
    expect(screen.queryByRole('button')).toBeNull();
  });
});
