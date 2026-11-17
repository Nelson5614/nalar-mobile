import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, Linking } from 'react-native';

import MyShop from '@/app/shop/manage';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockDelete = jest.fn();
const mockPush = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');

  return {
    Stack: { Screen: () => null },
    router: { push: (...args: unknown[]) => mockPush(...args) },
    // The list reloads each time the screen comes back into view.
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});

const product = (extra: object = {}) => ({
  id: 1,
  title: 'Signed Poster',
  type: 'physical',
  price_credits: 120,
  inventory_count: 4,
  is_active: true,
  sales_count: 2,
  cover_image_url: null,
  ...extra,
});

const order = (extra: object = {}) => ({
  id: 31,
  public_id: 'ord31',
  quantity: 1,
  credits_spent: 120,
  status: 'paid',
  created_at: '2026-11-10T10:00:00+00:00',
  shipped_at: null,
  delivered_at: null,
  funds_released_at: null,
  disputed_at: null,
  refund_reason: null,
  refunded_at: null,
  product: { id: 1, title: 'Signed Poster', type: 'physical' },
  buyer: { id: 9, name: 'Jane Buyer', email: 'jane@example.test', phone: '+266 5000 1111' },
  shipping_address: {
    recipient_name: 'Jane Buyer',
    line1: '12 Kingsway Road',
    line2: null,
    city: 'Maseru',
    region: null,
    postal_code: '100',
    country: 'Lesotho',
    phone: '+266 5888 9999',
  },
  ...extra,
});

const shop = (products: object[], orders: object[]) => ({ data: { products, orders } });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

// The web's My Shop page: what the creator sells and the orders to fulfil.
describe('My Shop', () => {
  test('lists my products with their price, stock and sales', async () => {
    mockGet.mockResolvedValue(
      shop(
        [
          product(),
          product({ id: 2, title: 'Old Tee', is_active: false, inventory_count: 0, sales_count: 0 }),
          product({ id: 3, title: 'Workbook', type: 'digital', inventory_count: null, sales_count: 7 }),
        ],
        [],
      ),
    );

    await render(<MyShop />);

    expect(await screen.findByText('Signed Poster')).toBeTruthy();
    expect(screen.getByText('Physical · 120 credits · 4 in stock · 2 sales')).toBeTruthy();
    expect(screen.getByText('Unlisted')).toBeTruthy();
    expect(screen.getByText('Out of stock')).toBeTruthy();
    expect(screen.getByText('Digital · 120 credits · 7 sales')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/shop/manage');
  });

  test('a new seller starts a product, and an existing one can be edited', async () => {
    mockGet.mockResolvedValue(shop([], []));

    await render(<MyShop />);

    expect(await screen.findByText('You haven’t listed any products yet.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'New product' }));
    expect(mockPush).toHaveBeenCalledWith('/shop/edit');
  });

  test('each product opens in the editor', async () => {
    mockGet.mockResolvedValue(shop([product()], []));

    await render(<MyShop />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit Signed Poster' }));

    expect(mockPush).toHaveBeenCalledWith({ pathname: '/shop/edit', params: { id: '1' } });
  });

  test('shows where a physical order goes and how to reach the buyer', async () => {
    mockGet.mockResolvedValue(shop([product()], [order()]));

    await render(<MyShop />);

    expect(await screen.findByText('12 Kingsway Road')).toBeTruthy();
    expect(screen.getByText('Maseru 100')).toBeTruthy();
    expect(screen.getByText('Payment held')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Email jane@example.test' }));
    expect(Linking.openURL).toHaveBeenCalledWith('mailto:jane@example.test');

    // The phone on the address wins, as on the web.
    await fireEvent.press(screen.getByRole('button', { name: 'Call +266 5888 9999' }));
    expect(Linking.openURL).toHaveBeenCalledWith('tel:+266 5888 9999');
  });

  test('marks a paid order shipped, then delivered', async () => {
    mockGet
      .mockResolvedValueOnce(shop([product()], [order()]))
      .mockResolvedValueOnce(shop([product()], [order({ status: 'shipped' })]));
    mockPost.mockResolvedValue({ data: {} });

    await render(<MyShop />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mark shipped' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/shop/orders/31/ship');
    expect(await screen.findByRole('button', { name: 'Mark delivered' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark shipped' })).toBeNull();
  });

  test('a digital order shows no address and no fulfilment step', async () => {
    mockGet.mockResolvedValue(
      shop(
        [],
        [
          order({
            product: { id: 3, title: 'Workbook', type: 'digital' },
            buyer: { id: 9, name: 'Jane Buyer' },
            shipping_address: null,
          }),
        ],
      ),
    );

    await render(<MyShop />);

    expect(await screen.findByText('Workbook')).toBeTruthy();
    expect(screen.queryByText('Ship to')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark shipped' })).toBeNull();
  });

  test('answers a buyer who says the order has not arrived', async () => {
    mockGet.mockResolvedValue(shop([], [order({ status: 'shipped', disputed_at: '2026-11-14T10:00:00+00:00' })]));
    mockPost.mockResolvedValue({ message: 'Thanks, support can see your response.' });

    await render(<MyShop />);
    expect(await screen.findByText(/This buyer says the order hasn’t arrived./)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Add your response' }));
    await fireEvent.changeText(screen.getByLabelText('Your response'), 'Posted on 11 Nov, tracking LS123.');
    await fireEvent.press(screen.getByRole('button', { name: 'Send to support' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/shop/orders/31/dispute-response', {
      body: 'Posted on 11 Nov, tracking LS123.',
    });
    expect(await screen.findByText('Thanks, support can see your response.')).toBeTruthy();
  });

  test('says so when an order was refunded', async () => {
    mockGet.mockResolvedValue(
      shop(
        [],
        [order({ status: 'refunded', refunded_at: '2026-11-14T10:00:00+00:00', refund_reason: 'Lost in post' })],
      ),
    );

    await render(<MyShop />);

    expect(await screen.findByText('This order was refunded to the buyer.')).toBeTruthy();
    expect(screen.getByText('Reason: Lost in post')).toBeTruthy();
    expect(screen.queryByText('Payment held')).toBeNull();
  });

  test('removing a product that has sales warns it will be unlisted instead', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    mockGet
      .mockResolvedValueOnce(shop([product()], []))
      .mockResolvedValueOnce(shop([product({ is_active: false })], []));
    mockDelete.mockResolvedValue({
      message: 'This product has sales, so it has been unlisted instead of deleted. Buyers keep what they paid for.',
    });

    await render(<MyShop />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove Signed Poster' }));

    expect(alert).toHaveBeenCalledWith(
      'Remove Signed Poster?',
      'It has sales, so it will be unlisted rather than deleted. Buyers keep what they paid for.',
      expect.any(Array),
    );
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await buttons.find((button) => button.text === 'Remove')?.onPress?.();

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/shop/products/1');
    await waitFor(() => expect(screen.getByText('Unlisted')).toBeTruthy());
    expect(
      screen.getByText(
        'This product has sales, so it has been unlisted instead of deleted. Buyers keep what they paid for.',
      ),
    ).toBeTruthy();
  });

  test('says what went wrong when the shop cannot load', async () => {
    mockGet.mockRejectedValue(new ApiError(503, 'Something went wrong on our side. Please try again shortly.'));

    await render(<MyShop />);

    expect(await screen.findByText('Something went wrong on our side. Please try again shortly.')).toBeTruthy();
  });
});
