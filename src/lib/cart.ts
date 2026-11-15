import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

export type CartItem = {
  id: number;
  title: string;
  price_credits: number;
  type: 'physical' | 'digital';
  quantity: number;
  inventory_count: number | null;
  cover_image_url: string | null;
  creator_name: string | null;
};

type CartProduct = {
  id: number;
  title: string;
  price_credits: number | string;
  type: string;
  inventory_count?: number | null;
  cover_image_url?: string | null;
  creator?: { name: string } | null;
};

export type CartState = {
  items: CartItem[];
  count: number;
  total: number;
  hasPhysical: boolean;
};

// The web keeps its cart in the browser; this is the same idea on the phone,
// so a cart survives closing the app. Prices here are only for showing: the
// server charges what the product costs when the order is placed.
const file = new File(Paths.document, 'cart.json');

function load(): CartItem[] {
  try {
    if (!file.exists) return [];
    const parsed = JSON.parse(file.textSync());
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function summarise(items: CartItem[]): CartState {
  return {
    items,
    count: items.reduce((sum, item) => sum + item.quantity, 0),
    total: items.reduce((sum, item) => sum + item.price_credits * item.quantity, 0),
    hasPhysical: items.some((item) => item.type === 'physical'),
  };
}

let state = summarise(load());
const listeners = new Set<() => void>();

function commit(items: CartItem[]) {
  state = summarise(items);
  try {
    file.write(JSON.stringify(items));
  } catch {
    // A cart that cannot be saved still works until the app closes.
  }
  listeners.forEach((listener) => listener());
}

/** One of a download, and never more of a thing than the seller has. */
function allowed(item: Pick<CartItem, 'type' | 'inventory_count'>, quantity: number) {
  if (item.type === 'digital') return 1;
  const atLeastOne = Math.max(1, Math.floor(quantity) || 1);
  return item.inventory_count == null ? atLeastOne : Math.min(atLeastOne, Math.max(1, item.inventory_count));
}

export const cart = {
  get: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  add(product: CartProduct, quantity = 1) {
    const existing = state.items.find((item) => item.id === product.id);
    if (existing) {
      commit(
        state.items.map((item) =>
          item.id === product.id ? { ...item, quantity: allowed(item, item.quantity + quantity) } : item,
        ),
      );
      return;
    }

    const item: CartItem = {
      id: product.id,
      title: product.title,
      price_credits: Number(product.price_credits),
      type: product.type === 'digital' ? 'digital' : 'physical',
      quantity: 1,
      inventory_count: product.inventory_count ?? null,
      cover_image_url: product.cover_image_url ?? null,
      creator_name: product.creator?.name ?? null,
    };
    commit([...state.items, { ...item, quantity: allowed(item, quantity) }]);
  },

  setQuantity(id: number, quantity: number) {
    commit(state.items.map((item) => (item.id === id ? { ...item, quantity: allowed(item, quantity) } : item)));
  },

  remove(id: number) {
    commit(state.items.filter((item) => item.id !== id));
  },

  clear() {
    commit([]);
  },
};

export function useCart(): CartState {
  return useSyncExternalStore(cart.subscribe, cart.get);
}
