import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { ApiError } from '@/lib/api';
import { api, useSession } from '@/lib/session';

type Status = {
  available: boolean;
  monthly_price_credits: number | null;
  is_subscribed: boolean;
  status: string | null;
  renews_at: string | null;
  subscription: { id: number } | null;
};

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
// The web button's own test: renewals and the top-up behind a short balance
// both need an M-Pesa payment method with a Direct Debit mandate.
const needsPaymentMethod = (message: string) => /payment method|direct debit mandate/i.test(message);
const dateOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '');

/**
 * A creator's paid channel subscription, as the web's ChannelSubscribeButton
 * offers it: subscribe for the monthly price in credits, cancel (access runs
 * to the end of the period), or reactivate one paused for a failed renewal.
 * The server charges, renews and refuses; nothing shows when the creator
 * offers no subscription or the status cannot be read.
 */
export function ChannelSubscribe({
  creatorId,
  creatorName,
  onChange,
}: {
  creatorId: number;
  creatorName: string;
  onChange?: () => void;
}) {
  const { reload } = useSession();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const fetchStatus = useCallback(
    () =>
      api
        .get<Status>(`/api/v1/channels/${creatorId}/subscription-status`)
        .then(setStatus)
        .catch(() => setStatus(null)),
    [creatorId],
  );

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  if (!status?.available) return null;

  const price = status.monthly_price_credits ?? 0;
  const subscriptionId = status.subscription?.id;
  const paused = status.status === 'paused';
  const cancelled = status.is_subscribed && status.status === 'cancelled';

  async function act(path: string) {
    setBusy(true);
    setError('');
    try {
      await api.post(path);
      await fetchStatus();
      // Subscribing and reactivating spend credits; the balance in Me follows.
      await reload();
      onChange?.();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  function subscribe() {
    Alert.alert(
      `Subscribe to ${creatorName}?`,
      `This uses ${price} credits now and renews each month with M-Pesa. You can cancel any time.`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Subscribe', onPress: () => act(`/api/v1/channels/${creatorId}/subscribe`) },
      ],
    );
  }

  function reactivate() {
    Alert.alert('Reactivate your subscription?', `This uses ${price} credits now.`, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Reactivate', onPress: () => act(`/api/v1/channel-subscriptions/${subscriptionId}/reactivate`) },
    ]);
  }

  function cancel() {
    Alert.alert('Cancel your subscription?', 'You keep access until it expires.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel subscription',
        style: 'destructive',
        onPress: () => act(`/api/v1/channel-subscriptions/${subscriptionId}/cancel`),
      },
    ]);
  }

  return (
    <View style={styles.box}>
      {paused ? (
        <Button label={`Reactivate · ${price} credits/mo`} busy={busy} onPress={reactivate} />
      ) : cancelled ? (
        <ThemedText type="small" themeColor="textSecondary">
          {`Cancelled. You keep access until ${dateOf(status.renews_at)}.`}
        </ThemedText>
      ) : status.is_subscribed ? (
        <>
          <ThemedText type="smallBold">Subscribed</ThemedText>
          {status.renews_at ? (
            <ThemedText type="small" themeColor="textSecondary">{`Renews ${dateOf(status.renews_at)}`}</ThemedText>
          ) : null}
          {subscriptionId ? (
            <Button label="Cancel subscription" variant="secondary" busy={busy} onPress={cancel} />
          ) : null}
        </>
      ) : (
        <Button label={`Subscribe · ${price} credits/mo`} busy={busy} onPress={subscribe} />
      )}

      {!status.is_subscribed || paused ? (
        <ThemedText type="small" themeColor="textSecondary">
          Subscriptions renew each month with M-Pesa.
        </ThemedText>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}
      {error && needsPaymentMethod(error) ? (
        <Button label="Add M-Pesa payment method" variant="secondary" onPress={() => router.push('/payment-methods')} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: Spacing.two },
});
