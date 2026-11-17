import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { credits, isSoldOut, ProductImage } from '@/components/shop';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import type { ManagedProduct, SellerOrder, SellerShop } from '@/lib/types';

const fetchShop = () => api.get<{ data: SellerShop }>('/api/v1/shop/manage');
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  paid: 'Paid',
  shipped: 'Shipped',
  delivered: 'Delivered',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};

const isPhysical = (order: SellerOrder) => order.product?.type === 'physical';

// Physical earnings sit in escrow until the buyer confirms delivery, so the
// seller can see why their balance has not moved yet. The web's rule.
const fundsHeld = (order: SellerOrder) =>
  isPhysical(order) && !order.funds_released_at && ['paid', 'shipped', 'delivered'].includes(order.status);

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function productSummary(product: ManagedProduct) {
  const physical = product.type === 'physical';

  return [
    physical ? 'Physical' : 'Digital',
    credits(product.price_credits),
    physical ? (product.inventory_count === null ? 'Unlimited stock' : `${product.inventory_count} in stock`) : null,
    plural(product.sales_count ?? 0, 'sale'),
  ]
    .filter(Boolean)
    .join(' · ');
}

// The web's My Shop page: the products a creator sells, with the editor at
// /shop/edit, and the orders they fulfil.
export default function MyShop() {
  const theme = useTheme();
  const [shop, setShop] = useState<SellerShop | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Reloads each time the screen comes back into view, so a product saved in
  // the editor shows as soon as the seller is back here.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      fetchShop()
        .then((response) => !cancelled && setShop(response.data))
        .catch((e) => !cancelled && setError(messageOf(e)));

      return () => {
        cancelled = true;
      };
    }, []),
  );

  async function reload() {
    try {
      setShop((await fetchShop()).data);
      setError('');
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function refresh() {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }

  async function remove(product: ManagedProduct) {
    setError('');
    setNotice('');
    try {
      const response = await api.delete<{ message?: string }>(`/api/v1/shop/products/${product.id}`);
      setNotice(response.message ?? 'Product removed.');
      await reload();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function confirmRemove(product: ManagedProduct) {
    Alert.alert(
      `Remove ${product.title}?`,
      product.sales_count
        ? 'It has sales, so it will be unlisted rather than deleted. Buyers keep what they paid for.'
        : 'This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => remove(product) },
      ],
    );
  }

  const header = <Stack.Screen options={{ headerShown: true, title: 'My Shop', headerBackTitle: 'Back' }} />;

  if (!shop) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.background }]}>
        {header}
        {error ? (
          <View style={styles.content}>
            <ErrorText>{error}</ErrorText>
          </View>
        ) : (
          <ActivityIndicator style={styles.loading} />
        )}
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      {header}
      <ThemedText themeColor="textSecondary">Manage your products and fulfil orders.</ThemedText>

      {notice ? <ThemedText type="small">{notice}</ThemedText> : null}
      {error ? <ErrorText>{error}</ErrorText> : null}

      <View style={styles.headingRow}>
        <ThemedText type="subtitle">Products</ThemedText>
        <View>
          <Button label="New product" onPress={() => router.push('/shop/edit')} />
        </View>
      </View>
      {shop.products.length === 0 ? (
        <ThemedText themeColor="textSecondary">You haven’t listed any products yet.</ThemedText>
      ) : (
        shop.products.map((product) => (
          <View key={product.id} style={[styles.card, styles.row, { borderColor: theme.backgroundElement }]}>
            <ProductImage uri={product.cover_image_url} type={product.type} size={56} />
            <View style={styles.rowText}>
              <ThemedText type="smallBold" numberOfLines={2}>
                {product.title}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {productSummary(product)}
              </ThemedText>
              <View style={styles.tags}>
                {!product.is_active ? <Tag label="Unlisted" /> : null}
                {isSoldOut(product) ? <Tag label="Out of stock" warning /> : null}
              </View>
            </View>
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Edit ${product.title}`}
                hitSlop={8}
                onPress={() => router.push({ pathname: '/shop/edit', params: { id: String(product.id) } })}>
                <ThemedText type="smallBold" style={{ color: theme.primary }}>
                  Edit
                </ThemedText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${product.title}`}
                hitSlop={8}
                onPress={() => confirmRemove(product)}>
                <ThemedText type="smallBold" style={{ color: theme.danger }}>
                  Remove
                </ThemedText>
              </Pressable>
            </View>
          </View>
        ))
      )}

      {shop.orders.length > 0 ? (
        <>
          <ThemedText type="subtitle">Orders</ThemedText>
          {shop.orders.map((order) => (
            <OrderCard key={order.id} order={order} onChanged={reload} />
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

function Tag({ label, warning = false }: { label: string; warning?: boolean }) {
  const theme = useTheme();

  return (
    <View style={[styles.tag, { backgroundColor: warning ? '#FEF3C7' : theme.backgroundElement }]}>
      <ThemedText type="small" style={warning ? { color: '#92400E' } : { color: theme.textSecondary }}>
        {label}
      </ThemedText>
    </View>
  );
}

function OrderCard({ order, onChanged }: { order: SellerOrder; onChanged: () => Promise<void> }) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [responding, setResponding] = useState(false);
  const [response, setResponse] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const address = order.shipping_address;
  const phone = address?.phone || order.buyer.phone || '';

  async function fulfil(action: 'ship' | 'deliver') {
    setBusy(true);
    setError('');
    try {
      await api.post(`/api/v1/shop/orders/${order.id}/${action}`);
      await onChanged();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendResponse() {
    if (!response.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.post<{ message?: string }>(`/api/v1/shop/orders/${order.id}/dispute-response`, {
        body: response,
      });
      setNotice(result.message ?? 'Thanks, support can see your response.');
      setResponding(false);
      setResponse('');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
      <View style={styles.rowText}>
        <ThemedText type="smallBold" numberOfLines={2}>
          {order.product?.title ?? 'A product that is no longer listed'}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {[`Order #${order.id}`, `Qty ${order.quantity}`, order.buyer.name].filter(Boolean).join(' · ')}
        </ThemedText>
        <View style={styles.tags}>
          <ThemedText type="small">{STATUS_LABELS[order.status] ?? order.status}</ThemedText>
          {fundsHeld(order) ? <Tag label="Payment held" warning /> : null}
        </View>
      </View>

      {isPhysical(order) && order.status === 'paid' ? (
        <Button label="Mark shipped" busy={busy} onPress={() => fulfil('ship')} />
      ) : isPhysical(order) && order.status === 'shipped' ? (
        <Button label="Mark delivered" busy={busy} onPress={() => fulfil('deliver')} />
      ) : null}

      {isPhysical(order) ? (
        <View style={[styles.details, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="smallBold">Ship to</ThemedText>
          {address ? (
            <View>
              <ThemedText type="small" style={styles.bold}>
                {address.recipient_name}
              </ThemedText>
              <ThemedText type="small">{address.line1}</ThemedText>
              {address.line2 ? <ThemedText type="small">{address.line2}</ThemedText> : null}
              <ThemedText type="small">
                {`${address.city}${address.region ? `, ${address.region}` : ''}${address.postal_code ? ` ${address.postal_code}` : ''}`}
              </ThemedText>
              <ThemedText type="small">{address.country}</ThemedText>
            </View>
          ) : (
            <ThemedText type="small" style={{ color: theme.danger }}>
              Shipping address unavailable. Contact Nalar support before dispatching.
            </ThemedText>
          )}

          <ThemedText type="smallBold" style={styles.gapAbove}>
            Buyer contact
          </ThemedText>
          {order.buyer.name ? <ThemedText type="small">{order.buyer.name}</ThemedText> : null}
          {order.buyer.email ? (
            <ContactLink label={order.buyer.email} action="Email" url={`mailto:${order.buyer.email}`} />
          ) : null}
          {phone ? (
            <ContactLink label={phone} action="Call" url={`tel:${phone}`} />
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              No phone number was provided.
            </ThemedText>
          )}
        </View>
      ) : null}

      {order.refunded_at ? (
        <View style={styles.rowText}>
          <ThemedText type="smallBold">This order was refunded to the buyer.</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            The earnings for it have been removed from your balance.
          </ThemedText>
          {order.refund_reason ? (
            <ThemedText type="small" themeColor="textSecondary">{`Reason: ${order.refund_reason}`}</ThemedText>
          ) : null}
        </View>
      ) : order.disputed_at ? (
        <View style={[styles.details, { backgroundColor: '#FFFBEB' }]}>
          <ThemedText type="small" style={{ color: '#78350F' }}>
            This buyer says the order hasn’t arrived. Your payment is on hold while support looks into it. Add anything
            that helps, like the postage date, tracking number or how you sent it.
          </ThemedText>
          {responding ? (
            <>
              <Field label="Your response" value={response} onChangeText={setResponse} multiline maxLength={2000} />
              <Button label="Send to support" busy={busy} onPress={sendResponse} />
              <Button label="Cancel" variant="secondary" onPress={() => setResponding(false)} />
            </>
          ) : (
            <Button label="Add your response" variant="secondary" onPress={() => setResponding(true)} />
          )}
        </View>
      ) : null}

      {notice ? <ThemedText type="small">{notice}</ThemedText> : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

function ContactLink({ label, action, url }: { label: string; action: string; url: string }) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${action} ${label}`}
      hitSlop={6}
      onPress={() => Linking.openURL(url)}>
      <ThemedText type="small" style={[styles.bold, { color: theme.primary }]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  loading: { marginTop: Spacing.four },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.three },
  actions: { alignItems: 'flex-end', gap: Spacing.three },
  rowText: { flex: 1, gap: Spacing.half },
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.one },
  tag: { borderRadius: 999, paddingHorizontal: Spacing.two, paddingVertical: 2 },
  details: { borderRadius: 10, padding: Spacing.three, gap: Spacing.half },
  bold: { fontWeight: '600' },
  gapAbove: { marginTop: Spacing.two },
});
