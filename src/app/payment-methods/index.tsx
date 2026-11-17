import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import type { PaymentMethod } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const TYPE_LABELS: Record<string, string> = { mpesa: 'M-Pesa', cpay: 'CPay Wallet', card: 'Card' };

function summary(method: PaymentMethod) {
  const { details } = method;
  const holder = details.name ? `${details.name} · ` : '';
  if (method.type === 'mpesa') return `${holder}M-Pesa ${details.mpesa_number ?? ''}`.trim();
  if (method.type === 'cpay') return `${holder}CPay ${details.wallet_number ?? ''}`.trim();
  if (method.type === 'card') return `${holder}${details.brand ?? 'Card'} ending ${details.last4 ?? ''}`.trim();

  return details.name ?? '';
}

// The web's Payment Methods page (Pages/PaymentMethods/Index.vue): where
// payouts are sent, and the M-Pesa number channel renewals top up from.
export default function PaymentMethods() {
  const theme = useTheme();
  const [methods, setMethods] = useState<PaymentMethod[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await api.get<{ payment_methods: PaymentMethod[] }>('/api/v1/payment-methods');
      setMethods(response.payment_methods);
      setError('');
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  // Read again on return, so a method just added or edited shows.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function makeDefault(method: PaymentMethod) {
    setBusyId(method.id);
    try {
      await api.post(`/api/v1/payment-methods/${method.id}/default`);
      await load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusyId(null);
    }
  }

  function confirmDelete(method: PaymentMethod) {
    Alert.alert('Delete payment method', `Delete ${method.name}? This can’t be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusyId(method.id);
          try {
            await api.delete(`/api/v1/payment-methods/${method.id}`);
            await load();
          } catch (e) {
            setError(messageOf(e));
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Payment Methods', headerBackTitle: 'Back' }} />

      <ThemedText themeColor="textSecondary">
        Where your payouts are sent. A default M-Pesa number with Direct Debit also tops up your credits when channel
        subscriptions renew.
      </ThemedText>

      {error ? <ErrorText>{error}</ErrorText> : null}
      {methods === null && !error ? <ActivityIndicator /> : null}

      {methods?.length === 0 ? (
        <ThemedText themeColor="textSecondary">You have not added any payment methods yet.</ThemedText>
      ) : null}

      {methods?.map((method) => (
        <View
          key={method.id}
          style={[
            styles.card,
            { borderColor: method.is_default ? '#FCD34D' : theme.backgroundElement },
            method.is_default && { backgroundColor: '#FFFBEB66' },
          ]}>
          <View style={styles.titleRow}>
            <ThemedText type="smallBold" style={styles.grow}>
              {method.name}
            </ThemedText>
            {method.is_default ? <Tag label="Default" color={theme.primary} /> : null}
            {method.has_mandate ? <Tag label="Direct Debit on" color="#047857" /> : null}
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {TYPE_LABELS[method.type] ?? method.type}
          </ThemedText>
          <ThemedText type="small">{summary(method)}</ThemedText>
          {!method.can_receive_payouts ? (
            <ThemedText type="small" style={{ color: '#B45309' }}>
              This method can’t receive payouts yet. Edit it to add a payout number.
            </ThemedText>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Edit ${method.name}`}
              hitSlop={8}
              onPress={() => router.push({ pathname: '/payment-methods/edit', params: { id: String(method.id) } })}>
              <ThemedText type="smallBold" style={{ color: theme.primary }}>
                Edit
              </ThemedText>
            </Pressable>
            {!method.is_default ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Set ${method.name} as default`}
                  accessibilityState={{ busy: busyId === method.id }}
                  disabled={busyId !== null}
                  hitSlop={8}
                  onPress={() => makeDefault(method)}>
                  <ThemedText type="smallBold" style={{ color: theme.primary }}>
                    Set as default
                  </ThemedText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${method.name}`}
                  disabled={busyId !== null}
                  hitSlop={8}
                  onPress={() => confirmDelete(method)}>
                  <ThemedText type="smallBold" style={{ color: theme.danger }}>
                    Delete
                  </ThemedText>
                </Pressable>
              </>
            ) : null}
          </View>
        </View>
      ))}

      <Button label="Add payment method" onPress={() => router.push('/payment-methods/edit')} />
    </ScrollView>
  );
}

function Tag({ label, color }: { label: string; color: string }) {
  return (
    <View style={[styles.tag, { backgroundColor: `${color}1A` }]}>
      <ThemedText type="small" style={{ color }}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.one },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' },
  grow: { flexGrow: 1 },
  tag: { borderRadius: 999, paddingHorizontal: Spacing.two, paddingVertical: 2 },
  actions: { flexDirection: 'row', gap: Spacing.four, marginTop: Spacing.two },
});
