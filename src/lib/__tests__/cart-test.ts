const mockFiles = new Map<string, string>();

jest.mock('expo-file-system', () => ({
  Paths: { document: 'doc:' },
  File: class {
    uri: string;
    constructor(dir: string, name: string) {
      this.uri = `${dir}${name}`;
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    textSync() {
      return mockFiles.get(this.uri) ?? '';
    }
    write(content: string) {
      mockFiles.set(this.uri, content);
    }
  },
}));

const product = (extra: object = {}) => ({
  id: 1,
  title: 'Lighting kit',
  price_credits: 40,
  type: 'physical',
  inventory_count: 5,
  cover_image_url: null,
  creator: { id: 7, name: 'Sarah Creator' },
  ...extra,
});

function freshCart() {
  let cart!: typeof import('@/lib/cart');
  jest.isolateModules(() => {
    // A fresh copy of the module is how a test sees what the next app start reads back.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cart = require('@/lib/cart');
  });
  return cart;
}

beforeEach(() => mockFiles.clear());

describe('cart', () => {
  test('adds up quantities and the total in credits', () => {
    const { cart } = freshCart();

    cart.add(product());
    cart.add(product(), 2);
    cart.add(product({ id: 2, title: 'Workbook', type: 'digital', price_credits: 15, inventory_count: null }));

    const state = cart.get();
    expect(state.items.map((item) => [item.id, item.quantity])).toEqual([
      [1, 3],
      [2, 1],
    ]);
    expect(state.count).toBe(4);
    expect(state.total).toBe(135);
    expect(state.hasPhysical).toBe(true);
  });

  test('a digital item is only ever one, and a physical one never more than is in stock', () => {
    const { cart } = freshCart();

    cart.add(product({ id: 2, type: 'digital', inventory_count: null }), 3);
    cart.add(product({ id: 2, type: 'digital', inventory_count: null }));
    cart.add(product(), 9);
    cart.setQuantity(1, 0);

    expect(cart.get().items.find((item) => item.id === 2)?.quantity).toBe(1);
    expect(cart.get().items.find((item) => item.id === 1)?.quantity).toBe(1);

    cart.setQuantity(1, 99);
    expect(cart.get().items.find((item) => item.id === 1)?.quantity).toBe(5);
  });

  test('keeps the cart across a restart and empties it on request', () => {
    freshCart().cart.add(product());

    const { cart } = freshCart();
    expect(cart.get().items.map((item) => item.title)).toEqual(['Lighting kit']);

    cart.remove(1);
    expect(cart.get().count).toBe(0);

    cart.add(product());
    cart.clear();
    expect(freshCart().cart.get().items).toEqual([]);
  });

  test('a damaged saved cart starts empty instead of failing', () => {
    mockFiles.set('doc:cart.json', '{not json');

    expect(freshCart().cart.get().items).toEqual([]);
  });
});
