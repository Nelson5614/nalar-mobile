import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import type { CreatorDashboard, PayoutMethod } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const lsl = (amount: number) => `LSL${Number(amount || 0).toFixed(2)}`;
const newKey = () => `withdraw-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

// The web dashboard's labels for a payout method.
const methodLabel = (method: PayoutMethod) =>
  method.type === 'mpesa' ? `${method.name} - M-Pesa` : method.type === 'cpay' ? `${method.name} - CPay` : method.name;

// The web dashboard's Withdraw Funds form. The server decides everything that
// matters (verification, the minimum, the balance); this only asks for the
// amount and where to send it.
export default function Withdraw() {
  const theme = useTheme();
  const [dashboard, setDashboard] = useState<CreatorDashboard | null>(null);
  const [loadError, setLoadError] = useState('');
  const [amount, setAmount] = useState('');
  const [methodId, setMethodId] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  // One key per request: a retry of the same form after a dropped connection
  // reuses it, so the server answers with the first outcome instead of paying
  // twice. Changing the amount or method is a new request and a new key.
  const [key, setKey] = useState(newKey);

  // Also on return, so a payout method just added is there to choose. What
  // was already typed or chosen is kept.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      api
        .get<{ data: CreatorDashboard }>('/api/v1/creator/dashboard')
        .then(({ data }) => {
          if (cancelled) return;
          const methods = data.paymentMethods ?? [];
          setDashboard(data);
          // Whole maloti, because that is what the payout rails send.
          setAmount((typed) => typed || String(Math.floor(data.stats.availableBalance)));
          setMethodId(
            (chosen) =>
              (methods.some((method) => method.id === chosen) ? chosen : null) ??
              (methods.find((method) => method.default) ?? methods[0])?.id ??
              null,
          );
        })
        .catch((e) => !cancelled && setLoadError(messageOf(e)));

      return () => {
        cancelled = true;
      };
    }, []),
  );

  async function confirm() {
    if (busy || methodId === null) return;
    setBusy(true);
    setError('');
    try {
      const response = await api.post<{ message: string }>(
        '/api/v1/creator/withdraw',
        { amount: Number(amount), payment_method_id: methodId, notes: notes.trim() },
        { 'Idempotency-Key': key },
      );
      setDone(response.message || 'Withdrawal request submitted.');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const methods = dashboard?.paymentMethods ?? [];

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Withdraw', headerBackTitle: 'Back' }} />

      {loadError ? <ErrorText>{loadError}</ErrorText> : null}
      {!dashboard && !loadError ? <ActivityIndicator /> : null}

      {dashboard ? (
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="small" themeColor="textSecondary">
            Available to withdraw
          </ThemedText>
          <ThemedText type="title" style={{ color: theme.primary }}>
            {lsl(dashboard.stats.availableBalance)}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {`Minimum: ${lsl(dashboard.stats.payoutThreshold)}`}
          </ThemedText>
        </View>
      ) : null}

      {done ? (
        <>
          <ThemedText style={styles.success}>{done}</ThemedText>
          <Button label="Done" onPress={() => router.back()} />
        </>
      ) : dashboard && methods.length === 0 ? (
        <>
          <ThemedText>Please add a payment method before requesting a withdrawal.</ThemedText>
          <Button
            label="Add a payout method"
            variant="secondary"
            onPress={() => router.push('/payment-methods/edit')}
          />
        </>
      ) : dashboard ? (
        <>
          <View style={styles.section}>
            <Field
              label="Withdrawal amount (LSL)"
              value={amount}
              onChangeText={(value) => {
                setAmount(value.replace(/[^0-9]/g, ''));
                setKey(newKey());
              }}
              keyboardType="number-pad"
              placeholder="0"
            />
            <ThemedText type="small" themeColor="textSecondary">
              Payouts are sent in whole maloti. Any lisente left over stay in your balance for next time.
            </ThemedText>
          </View>

          <View style={styles.section}>
            <ThemedText type="small">Payment method</ThemedText>
            {methods.map((method) => {
              const selected = methodId === method.id;

              return (
                <Pressable
                  key={method.id}
                  accessibilityRole="button"
                  accessibilityLabel={methodLabel(method)}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setMethodId(method.id);
                    setKey(newKey());
                  }}
                  style={[
                    styles.method,
                    { borderColor: selected ? theme.primary : theme.backgroundElement },
                    selected && { backgroundColor: `${theme.primary}14` },
                  ]}>
                  <View style={[styles.radio, { borderColor: theme.primary }]}>
                    {selected ? <View style={[styles.radioDot, { backgroundColor: theme.primary }]} /> : null}
                  </View>
                  <ThemedText>{methodLabel(method)}</ThemedText>
                </Pressable>
              );
            })}
          </View>

          <Field
            label="Notes (optional)"
            value={notes}
            onChangeText={setNotes}
            maxLength={255}
            multiline
            style={styles.multiline}
            placeholder="Any additional information for the finance team"
          />

          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button label="Confirm withdrawal" busy={busy} disabled={!amount} onPress={confirm} />
        </>
      ) : null}
    </ScrollView>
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
  card: { borderRadius: 16, padding: Spacing.three, gap: Spacing.one },
  success: { color: '#047857' },
  section: { gap: Spacing.one },
  method: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
});
