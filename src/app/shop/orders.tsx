import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { credits, ProductImage } from '@/components/shop';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import type { ShopOrder } from '@/lib/types';

const fetchOrders = () => api.get<{ data: ShopOrder[] }>('/api/v1/shop/orders');
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const STATUS_LABELS: Record<string, string> = {
  paid: 'Paid',
  shipped: 'Shipped',
  delivered: 'Delivered',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};

const isDigital = (order: ShopOrder) => order.product?.type === 'digital';

// The same rule as the web: the seller is paid once the buyer says the goods
// arrived, so the prompt shows from payment until the money is released.
const awaitingConfirmation = (order: ShopOrder) =>
  !isDigital(order) &&
  !order.funds_released_at &&
  !order.disputed_at &&
  !order.refunded_at &&
  ['paid', 'shipped', 'delivered'].includes(order.status);

export default function Orders() {
  const theme = useTheme();
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchOrders()
      .then((response) => !cancelled && setOrders(response.data))
      .catch((e) => !cancelled && setError(messageOf(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, []);

  async function refresh() {
    setRefreshing(true);
    try {
      setOrders((await fetchOrders()).data);
      setError('');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setRefreshing(false);
    }
  }

  const replace = (updated: ShopOrder) =>
    setOrders((current) => current.map((order) => (order.id === updated.id ? { ...order, ...updated } : order)));

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'My orders', headerBackTitle: 'Back' }} />
      {loading ? (
        <ActivityIndicator style={styles.loading} />
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(order) => String(order.id)}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          ListHeaderComponent={error ? <ErrorText>{error}</ErrorText> : undefined}
          ListEmptyComponent={
            error ? undefined : (
              <View style={styles.empty}>
                <ThemedText themeColor="textSecondary">You haven’t bought anything yet.</ThemedText>
                <Button label="Browse the shop" onPress={() => router.push('/shop')} />
              </View>
            )
          }
          renderItem={({ item }) => <OrderRow order={item} onUpdated={replace} />}
        />
      )}
    </View>
  );
}

function OrderRow({ order, onUpdated }: { order: ShopOrder; onUpdated: (order: ShopOrder) => void }) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const title = order.product?.title ?? 'A product that is no longer listed';

  async function act(path: string, body?: object) {
    setBusy(true);
    setError('');
    try {
      const response = body
        ? await api.post<{ message?: string; data: ShopOrder }>(path, body)
        : await api.post<{ message?: string; data: ShopOrder }>(path);
      onUpdated(response.data);
      setReporting(false);
      setNotice(response.message ?? '');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
      <View style={styles.header}>
        <ProductImage uri={order.product?.cover_image_url ?? null} type={order.product?.type ?? 'physical'} size={56} />
        <View style={styles.headerText}>
          <ThemedText type="smallBold" numberOfLines={2}>
            {title}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {[
              order.quantity > 1 ? `${order.quantity} ×` : null,
              credits(order.credits_spent),
              order.created_at ? new Date(order.created_at).toLocaleDateString() : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </ThemedText>
          <ThemedText type="small">{STATUS_LABELS[order.status] ?? order.status}</ThemedText>
        </View>
      </View>

      {notice ? <ThemedText type="small">{notice}</ThemedText> : null}

      {isDigital(order) ? (
        <Button label="Open in My library" variant="secondary" onPress={() => router.push('/library')} />
      ) : order.refunded_at ? (
        <ThemedText type="small" themeColor="textSecondary">
          {`This order was refunded. ${credits(order.credits_spent)} are back in your balance.`}
        </ThemedText>
      ) : order.disputed_at ? (
        <ThemedText type="small" themeColor="textSecondary">
          You told us this hasn’t arrived. We’ve let the seller know and our support team is looking into it. Your
          payment stays on hold in the meantime.
        </ThemedText>
      ) : awaitingConfirmation(order) ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            We’re holding your payment until you tell us this arrived.
          </ThemedText>
          {reporting ? (
            <>
              <Field
                label="Tell us what happened (optional)"
                value={reason}
                onChangeText={setReason}
                multiline
                maxLength={2000}
              />
              <Button
                label="Send report"
                busy={busy}
                onPress={() => act(`/api/v1/shop/orders/${order.id}/report-issue`, { reason: reason.trim() || null })}
              />
              <Button label="Cancel" variant="secondary" onPress={() => setReporting(false)} />
            </>
          ) : (
            <>
              <Button
                label="I’ve received this"
                busy={busy}
                onPress={() => act(`/api/v1/shop/orders/${order.id}/confirm-receipt`)}
              />
              <Button label="It hasn’t arrived" variant="secondary" onPress={() => setReporting(true)} />
            </>
          )}
        </>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  loading: { marginTop: Spacing.four },
  list: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  empty: { gap: Spacing.three },
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  header: { flexDirection: 'row', gap: Spacing.three },
  headerText: { flex: 1, gap: Spacing.half },
});
