import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import Withdraw from '@/app/withdraw';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockBack = jest.fn();
const mockPush = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

jest.mock('expo-router', () => ({
  router: { back: (...args: unknown[]) => mockBack(...args), push: (...args: unknown[]) => mockPush(...args) },
  Stack: { Screen: () => null },
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));

const dashboard = (extra: object = {}) => ({
  data: {
    stats: { availableBalance: 350.75, heldBalance: 0, payoutThreshold: 100 },
    paymentMethods: [
      { id: 2, name: 'Sarah', type: 'mpesa', default: true },
      { id: 3, name: 'Wallet', type: 'cpay', default: false },
    ],
    isVerified: true,
    ...extra,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(dashboard());
});

// The web dashboard's Withdraw Funds form, on its own screen.
describe('Withdraw', () => {
  test('starts from the whole maloti available and the default payout method', async () => {
    await render(<Withdraw />);

    expect(await screen.findByText('LSL350.75')).toBeTruthy();
    expect(screen.getByLabelText('Withdrawal amount (LSL)').props.value).toBe('350');
    expect(screen.getByRole('button', { name: 'Sarah - M-Pesa' }).props.accessibilityState.selected).toBe(true);
  });

  test('sends the withdrawal with a key that makes a retry safe', async () => {
    mockPost.mockResolvedValue({ message: 'Withdrawal request submitted.' });
    await render(<Withdraw />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Wallet - CPay' }));
    await fireEvent.changeText(screen.getByLabelText('Withdrawal amount (LSL)'), '200');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm withdrawal' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(
        '/api/v1/creator/withdraw',
        { amount: 200, payment_method_id: 3, notes: '' },
        { 'Idempotency-Key': expect.any(String) },
      ),
    );
    expect(await screen.findByText('Withdrawal request submitted.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(mockBack).toHaveBeenCalled();
  });

  // A request that timed out may still have reached the server, so trying again
  // must reuse the key and let the server return the first outcome.
  test('trying again after a dropped connection reuses the same key', async () => {
    mockPost
      .mockRejectedValueOnce(new ApiError(0, 'We can’t reach Nalar right now. Check your connection and try again.'))
      .mockResolvedValueOnce({ message: 'Withdrawal request submitted.' });
    await render(<Withdraw />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Confirm withdrawal' }));
    expect(
      await screen.findByText('We can’t reach Nalar right now. Check your connection and try again.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm withdrawal' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(2));
    expect(mockPost.mock.calls[0][2]['Idempotency-Key']).toBe(mockPost.mock.calls[1][2]['Idempotency-Key']);
  });

  test('shows why the server turned the withdrawal down', async () => {
    mockPost.mockRejectedValue(
      new ApiError(422, 'You need at least M100.00 in available earnings before you can withdraw.'),
    );
    await render(<Withdraw />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Confirm withdrawal' }));

    expect(
      await screen.findByText('You need at least M100.00 in available earnings before you can withdraw.'),
    ).toBeTruthy();
  });

  test('with no payout method it says so and opens the form to add one', async () => {
    mockGet.mockResolvedValue(dashboard({ paymentMethods: [] }));
    await render(<Withdraw />);

    expect(await screen.findByText('Please add a payment method before requesting a withdrawal.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm withdrawal' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Add a payout method' }));
    expect(mockPush).toHaveBeenCalledWith('/payment-methods/edit');
  });
});
