import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import Cart from '@/app/shop/cart';
import Checkout from '@/app/shop/checkout';
import Shop from '@/app/shop/index';
import Orders from '@/app/shop/orders';
import Product from '@/app/shop/[id]';
import { ApiError } from '@/lib/api';
import { cart } from '@/lib/cart';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockReload = jest.fn();
const mockOpenBrowser = jest.fn();
let mockBalance = 500;
let mockParams: Record<string, string> = {};

jest.mock('expo-file-system', () => ({
  Paths: { document: 'doc:' },
  File: class {
    get exists() {
      return false;
    }
    textSync() {
      return '';
    }
    write() {}
  },
}));

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  useSession: () => ({
    launch: {
      route: 'home',
      config: { top_up: { url: 'http://nalar.test/credits', link_enabled: { ios: true, android: true } } },
      me: { credit_balance: mockBalance },
    },
    reload: (...args: unknown[]) => mockReload(...args),
  }),
}));

jest.mock('@/lib/config', () => ({ PLATFORM: 'ios', API_URL: 'http://nalar.test' }));

jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args) }));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
  },
  Stack: { Screen: () => null },
}));

const confirmEveryAlert = () =>
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
    buttons?.find((b) => b.style !== 'cancel')?.onPress?.();
  });

const product = (extra: object = {}) => ({
  id: 1,
  title: 'Lighting kit',
  description: 'Two lamps and a stand.',
  type: 'physical',
  price_credits: 40,
  inventory_count: 5,
  cover_image_url: null,
  images: [],
  reviews_count: 2,
  reviews_avg_rating: 4.5,
  creator: { id: 7, name: 'Sarah Creator', profile_photo_url: null },
  ...extra,
});

const workbook = product({ id: 2, title: 'Workbook', type: 'digital', price_credits: 15, inventory_count: null });

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  cart.clear();
  mockBalance = 500;
  mockParams = {};
});

describe('shop', () => {
  test('lists products with their price and seller, and filters to downloads', async () => {
    mockGet.mockResolvedValue({ data: [product(), workbook], meta: { current_page: 1, last_page: 1 } });

    await render(<Shop />);

    expect(await screen.findByText('Lighting kit')).toBeTruthy();
    expect(screen.getByText('40 credits')).toBeTruthy();
    expect(screen.getAllByText('Sarah Creator').length).toBeGreaterThan(0);
    expect(mockGet).toHaveBeenCalledWith('/api/v1/shop/products?page=1');

    await fireEvent.press(screen.getByRole('tab', { name: 'Downloads' }));
    expect(mockGet).toHaveBeenLastCalledWith('/api/v1/shop/products?page=1&type=digital');

    await fireEvent.press(screen.getByRole('button', { name: 'Workbook, 15 credits' }));
    expect(mockPush).toHaveBeenCalledWith('/shop/2');
  });
});

describe('product', () => {
  test('adds a product to the cart and offers to open it', async () => {
    mockParams = { id: '1' };
    mockGet.mockResolvedValue({ data: product(), related: [] });

    await render(<Product />);

    expect(await screen.findByText('Two lamps and a stand.')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/shop/products/1');

    await fireEvent.press(screen.getByRole('button', { name: 'Add to cart' }));

    expect(cart.get().items.map((item) => [item.id, item.quantity])).toEqual([[1, 1]]);
    await fireEvent.press(screen.getByRole('button', { name: 'View cart (1)' }));
    expect(mockPush).toHaveBeenCalledWith('/shop/cart');
  });

  test('a download I already own points to my library instead of the cart', async () => {
    mockParams = { id: '2' };
    mockGet.mockResolvedValue({ data: workbook, related: [], viewer_owns: true });

    await render(<Product />);

    expect(await screen.findByText('You own this.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add to cart' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Open in My library' }));
    expect(mockPush).toHaveBeenCalledWith('/library');
  });

  test('a physical product I bought before can be bought again', async () => {
    mockParams = { id: '1' };
    mockGet.mockResolvedValue({ data: product(), related: [], viewer_owns: true });

    await render(<Product />);

    expect(await screen.findByRole('button', { name: 'Add to cart' })).toBeTruthy();
  });

  test('a sold-out product cannot be added', async () => {
    mockParams = { id: '1' };
    mockGet.mockResolvedValue({ data: product({ inventory_count: 0 }), related: [] });

    await render(<Product />);

    expect(await screen.findByText('Sold out')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add to cart' })).toBeNull();
  });
});

describe('cart', () => {
  test('changes quantities, totals the credits and goes to checkout', async () => {
    cart.add(product());
    cart.add(workbook);

    await render(<Cart />);

    expect(screen.getByText('55 credits')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'One more Lighting kit' }));
    expect(screen.getByText('95 credits')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'One more Workbook' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Remove Workbook' }));
    expect(screen.queryByText('Workbook')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Check out' }));
    expect(mockPush).toHaveBeenCalledWith('/shop/checkout');
  });

  test('an empty cart sends people to the shop', async () => {
    await render(<Cart />);

    await fireEvent.press(screen.getByRole('button', { name: 'Browse the shop' }));
    expect(mockReplace).toHaveBeenCalledWith('/shop');
  });
});

describe('checkout', () => {
  const saved = {
    id: 9,
    recipient_name: 'Lerato Mokoena',
    line1: '1 Main Rd',
    line2: null,
    city: 'Maseru',
    region: null,
    postal_code: null,
    country: 'LS',
    phone: '+26650000000',
    is_default: true,
  };

  test('ships to the saved address, pays in credits and opens my orders', async () => {
    cart.add(product(), 2);
    mockGet.mockResolvedValue({ data: [saved] });
    mockPost.mockResolvedValue({ data: [] });
    confirmEveryAlert();

    await render(<Checkout />);

    expect(await screen.findByText('Lerato Mokoena')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/shop/addresses');

    await fireEvent.press(screen.getByRole('button', { name: 'Pay 80 credits' }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/shop/orders'));
    const [path, body] = mockPost.mock.calls[0];
    expect(path).toBe('/api/v1/shop/checkout');
    expect(body.items).toEqual([
      {
        shop_product_id: 1,
        quantity: 2,
        shipping_address: {
          recipient_name: 'Lerato Mokoena',
          line1: '1 Main Rd',
          line2: null,
          city: 'Maseru',
          region: null,
          postal_code: null,
          country: 'LS',
          phone: '+26650000000',
        },
      },
    ]);
    expect(body.idempotency_key).toEqual(expect.any(String));
    expect(body.save_address).toBe(false);
    expect(cart.get().items).toEqual([]);
    expect(mockReload).toHaveBeenCalled();
  });

  test('asks for an address when none is saved, and offers to save it', async () => {
    cart.add(product());
    mockGet.mockResolvedValue({ data: [] });
    mockPost.mockResolvedValue({ data: [] });
    confirmEveryAlert();

    await render(<Checkout />);

    const pay = await screen.findByRole('button', { name: 'Pay 40 credits' });
    expect(pay.props.accessibilityState.disabled).toBe(true);

    await fireEvent.changeText(screen.getByLabelText('Full name'), 'Thabo');
    await fireEvent.changeText(screen.getByLabelText('Street address'), '2 Hill St');
    await fireEvent.changeText(screen.getByLabelText('City'), 'Maseru');
    await fireEvent.changeText(screen.getByLabelText('Country'), 'Lesotho');
    await fireEvent.press(screen.getByRole('button', { name: 'Pay 40 credits' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    const body = mockPost.mock.calls[0][1];
    expect(body.items[0].shipping_address).toMatchObject({
      recipient_name: 'Thabo',
      city: 'Maseru',
      country: 'Lesotho',
    });
    expect(body.save_address).toBe(true);
  });

  test('downloads need no address', async () => {
    cart.add(workbook);
    mockPost.mockResolvedValue({ data: [] });
    confirmEveryAlert();

    await render(<Checkout />);
    await fireEvent.press(screen.getByRole('button', { name: 'Pay 15 credits' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockPost.mock.calls[0][1].items).toEqual([{ shop_product_id: 2, quantity: 1 }]);
  });

  test('without enough credits it offers a top-up instead of paying', async () => {
    mockBalance = 10;
    cart.add(workbook);

    await render(<Checkout />);

    expect(screen.getByText('You need 5 more credits to pay for this.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pay 15 credits' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Buy credits' }));
    expect(mockOpenBrowser).toHaveBeenCalledWith('http://nalar.test/credits');
  });

  test('shows the server’s reason and keeps the cart when checkout fails', async () => {
    cart.add(workbook);
    mockPost.mockRejectedValue(new ApiError(422, 'Workbook is no longer available.'));
    confirmEveryAlert();

    await render(<Checkout />);
    await fireEvent.press(screen.getByRole('button', { name: 'Pay 15 credits' }));

    expect(await screen.findByText('Workbook is no longer available.')).toBeTruthy();
    expect(cart.get().items).toHaveLength(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('orders', () => {
  const order = (extra: object = {}) => ({
    id: 31,
    status: 'shipped',
    quantity: 1,
    credits_spent: 40,
    created_at: '2026-11-10T10:00:00+00:00',
    shipped_at: '2026-11-11T10:00:00+00:00',
    delivered_at: null,
    funds_released_at: null,
    disputed_at: null,
    refunded_at: null,
    product: { id: 1, title: 'Lighting kit', type: 'physical', cover_image_url: null },
    ...extra,
  });

  test('a shipped order can be confirmed as received', async () => {
    mockGet.mockResolvedValue({ data: [order()] });
    mockPost.mockResolvedValue({
      message: 'Thanks, the seller has been paid.',
      data: order({ funds_released_at: 'now' }),
    });

    await render(<Orders />);

    expect(await screen.findByText('Lighting kit')).toBeTruthy();
    expect(screen.getByText('Shipped')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/shop/orders');

    await fireEvent.press(screen.getByRole('button', { name: 'I’ve received this' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/shop/orders/31/confirm-receipt');
    expect(await screen.findByText('Thanks, the seller has been paid.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I’ve received this' })).toBeNull();
  });

  test('an order that has not arrived can be reported with a reason', async () => {
    mockGet.mockResolvedValue({ data: [order()] });
    mockPost.mockResolvedValue({
      message: 'Thanks, we’ve told the seller and our support team is on it. Your payment stays on hold.',
      data: order({ disputed_at: 'now' }),
    });

    await render(<Orders />);
    await fireEvent.press(await screen.findByRole('button', { name: 'It hasn’t arrived' }));
    await fireEvent.changeText(screen.getByLabelText('Tell us what happened (optional)'), 'Nothing came.');
    await fireEvent.press(screen.getByRole('button', { name: 'Send report' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/shop/orders/31/report-issue', { reason: 'Nothing came.' });
    expect(await screen.findByText(/our support team is looking into it/)).toBeTruthy();
  });

  test('a download points to My library', async () => {
    mockGet.mockResolvedValue({
      data: [
        order({
          status: 'paid',
          shipped_at: null,
          product: { id: 2, title: 'Workbook', type: 'digital', cover_image_url: null },
        }),
      ],
    });

    await render(<Orders />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Open in My library' }));

    expect(mockPush).toHaveBeenCalledWith('/library');
    expect(screen.queryByRole('button', { name: 'I’ve received this' })).toBeNull();
  });
});
