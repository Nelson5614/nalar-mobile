import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import PaymentMethodForm from '@/app/payment-methods/edit';
import PaymentMethods from '@/app/payment-methods/index';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPut = jest.fn();
const mockDelete = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    put: (...args: unknown[]) => mockPut(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args), back: (...args: unknown[]) => mockBack(...args) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));

const mpesa = (extra: object = {}) => ({
  id: 2,
  name: 'My M-Pesa',
  type: 'mpesa',
  is_default: true,
  has_mandate: true,
  can_receive_payouts: true,
  details: { name: 'Sarah Mokoena', mpesa_number: '26657123456', payout_rail: 'b2c' },
  ...extra,
});

const cpay = (extra: object = {}) => ({
  id: 3,
  name: 'Wallet',
  type: 'cpay',
  is_default: false,
  has_mandate: false,
  can_receive_payouts: true,
  details: { name: 'Sarah Mokoena', wallet_number: '58111222', destination_operator: 'cpay' },
  ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});

// The web's Payment Methods page (Pages/PaymentMethods/Index.vue).
describe('the payment methods list', () => {
  test('shows each method with its number and what it is set up for', async () => {
    mockGet.mockResolvedValue({ payment_methods: [mpesa(), cpay()] });
    await render(<PaymentMethods />);

    expect(await screen.findByText('My M-Pesa')).toBeTruthy();
    expect(screen.getByText('Default')).toBeTruthy();
    expect(screen.getByText('Direct Debit on')).toBeTruthy();
    expect(screen.getByText('Sarah Mokoena · M-Pesa 26657123456')).toBeTruthy();
    expect(screen.getByText('Sarah Mokoena · CPay 58111222')).toBeTruthy();
    // Only another method can be made default or removed, as on the web.
    expect(screen.getAllByRole('button', { name: /Set .* as default/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Delete/ })).toHaveLength(1);
  });

  test('says when a method cannot receive payouts', async () => {
    mockGet.mockResolvedValue({ payment_methods: [mpesa({ can_receive_payouts: false })] });
    await render(<PaymentMethods />);

    expect(
      await screen.findByText('This method can’t receive payouts yet. Edit it to add a payout number.'),
    ).toBeTruthy();
  });

  test('makes another method the default', async () => {
    mockGet.mockResolvedValue({ payment_methods: [mpesa(), cpay()] });
    mockPost.mockResolvedValue({});
    await render(<PaymentMethods />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Set Wallet as default' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/payment-methods/3/default');
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
  });

  test('asks before deleting a method', async () => {
    mockGet.mockResolvedValue({ payment_methods: [mpesa(), cpay()] });
    mockDelete.mockResolvedValue({});
    const alert = jest.spyOn(Alert, 'alert');
    await render(<PaymentMethods />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Delete Wallet' }));
    expect(mockDelete).not.toHaveBeenCalled();

    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await buttons.find((button) => button.text === 'Delete')!.onPress!();

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/payment-methods/3');
  });

  test('with none yet it offers to add one', async () => {
    mockGet.mockResolvedValue({ payment_methods: [] });
    await render(<PaymentMethods />);

    expect(await screen.findByText('You have not added any payment methods yet.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Add payment method' }));
    expect(mockPush).toHaveBeenCalledWith('/payment-methods/edit');
  });

  test('Edit opens the method', async () => {
    mockGet.mockResolvedValue({ payment_methods: [mpesa()] });
    await render(<PaymentMethods />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Edit My M-Pesa' }));

    expect(mockPush).toHaveBeenCalledWith({ pathname: '/payment-methods/edit', params: { id: '2' } });
  });
});

// The web's Add and Edit Payment Method pages.
describe('the payment method form', () => {
  async function fillMpesa() {
    await fireEvent.changeText(await screen.findByLabelText('Payment method name'), 'My M-Pesa');
    await fireEvent.changeText(screen.getByLabelText('M-Pesa number'), '57123456');
    await fireEvent.changeText(screen.getByLabelText('Full name (as registered with M-Pesa)'), 'Sarah Mokoena');
  }

  test('adds an M-Pesa method, then signs its Direct Debit mandate', async () => {
    mockPost.mockResolvedValueOnce({ payment_method: mpesa({ has_mandate: false }) }).mockResolvedValueOnce({});
    await render(<PaymentMethodForm />);

    await fillMpesa();
    await fireEvent.press(screen.getByRole('checkbox', { name: /I authorize Nalar/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save payment method' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPost).toHaveBeenNthCalledWith(1, '/api/v1/payment-methods', {
      name: 'My M-Pesa',
      type: 'mpesa',
      details: { mpesa_number: '57123456', name: 'Sarah Mokoena', payout_rail: 'b2c' },
    });
    expect(mockPost).toHaveBeenNthCalledWith(2, '/api/v1/payment-methods/2/mandate', { accepted_terms: true });
  });

  test('asks for the Direct Debit consent before sending anything', async () => {
    await render(<PaymentMethodForm />);

    await fillMpesa();
    await fireEvent.press(screen.getByRole('button', { name: 'Save payment method' }));

    expect(
      screen.getByText('Please accept the M-Pesa Direct Debit mandate to use this method for channel subscriptions.'),
    ).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('checks the number is a Lesotho M-Pesa number first', async () => {
    await render(<PaymentMethodForm />);

    await fillMpesa();
    await fireEvent.changeText(screen.getByLabelText('M-Pesa number'), '0712345678');
    await fireEvent.press(screen.getByRole('checkbox', { name: /I authorize Nalar/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save payment method' }));

    expect(screen.getByText('Enter a Lesotho M-Pesa number, like 57123456 or +26657123456.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  // The method is saved before the mandate is asked for, as on the web, so a
  // second try only signs the mandate instead of adding the method twice.
  test('when the mandate fails the method stays saved and trying again only signs it', async () => {
    const message =
      'We couldn’t set up M-Pesa Direct Debit right now. Your payment method is saved, so please try again in a moment.';
    mockPost
      .mockResolvedValueOnce({ payment_method: mpesa({ has_mandate: false }) })
      .mockRejectedValueOnce(new ApiError(502, message))
      .mockResolvedValueOnce({});
    await render(<PaymentMethodForm />);

    await fillMpesa();
    await fireEvent.press(screen.getByRole('checkbox', { name: /I authorize Nalar/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save payment method' }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Save payment method' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPost).toHaveBeenCalledTimes(3);
    expect(mockPost).toHaveBeenNthCalledWith(3, '/api/v1/payment-methods/2/mandate', { accepted_terms: true });
  });

  test('adds a CPay wallet without a mandate', async () => {
    mockPost.mockResolvedValue({ payment_method: cpay() });
    await render(<PaymentMethodForm />);

    await fireEvent.press(await screen.findByRole('button', { name: 'CPay Wallet' }));
    await fireEvent.changeText(screen.getByLabelText('Payment method name'), 'Wallet');
    await fireEvent.changeText(screen.getByLabelText('Full name (as registered with CPay)'), 'Sarah Mokoena');
    await fireEvent.changeText(screen.getByLabelText('CPay wallet or mobile number'), '58111222');
    await fireEvent.press(screen.getByRole('button', { name: 'Save payment method' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith('/api/v1/payment-methods', {
      name: 'Wallet',
      type: 'cpay',
      details: { name: 'Sarah Mokoena', wallet_number: '58111222', destination_operator: 'cpay' },
    });
  });

  test('editing keeps the type and sends the new details', async () => {
    mockParams = { id: '2' };
    mockGet.mockResolvedValue({ payment_method: mpesa() });
    mockPut.mockResolvedValue({ payment_method: mpesa({ name: 'Main M-Pesa' }) });
    await render(<PaymentMethodForm />);

    expect(await screen.findByDisplayValue('26657123456')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'CPay Wallet' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /I authorize Nalar/ })).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('Payment method name'), 'Main M-Pesa');
    await fireEvent.press(screen.getByRole('button', { name: 'Save payment method' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPut).toHaveBeenCalledWith('/api/v1/payment-methods/2', {
      name: 'Main M-Pesa',
      details: { mpesa_number: '26657123456', name: 'Sarah Mokoena', payout_rail: 'b2c' },
    });
  });

  test('a problem the server finds is shown on its field', async () => {
    mockPost.mockRejectedValue(
      new ApiError(422, 'The given data was invalid.', { 'details.mpesa_number': 'That number is not on M-Pesa.' }),
    );
    await render(<PaymentMethodForm />);

    await fillMpesa();
    await fireEvent.press(screen.getByRole('checkbox', { name: /I authorize Nalar/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save payment method' }));

    expect(await screen.findByText('That number is not on M-Pesa.')).toBeTruthy();
  });
});
