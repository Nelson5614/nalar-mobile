import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { earningsFor, estimate } from '@/lib/earnings';
import { api } from '@/lib/session';
import type { CreatorEarnings } from '@/lib/types';

type Settings = {
  enabled: boolean;
  monthly_price_credits: number | null;
  min_price_credits: number;
  max_price_credits: number | null;
};

// The web Creator Studio's Subscription tab (ChannelSubscriptionManager.vue).
export default function ChannelSubscription() {
  const theme = useTheme();
  const [loaded, setLoaded] = useState<Settings | null>(null);
  const [earnings, setEarnings] = useState<CreatorEarnings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [price, setPrice] = useState('');
  const [priceError, setPriceError] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Settings>('/api/v1/channel-subscription/settings')
      .then((data) => {
        if (cancelled) return;
        setLoaded(data);
        setEnabled(Boolean(data.enabled));
        setPrice(data.monthly_price_credits ? String(data.monthly_price_credits) : '');
      })
      .catch(() => !cancelled && setError('We could not load your subscription settings. Please try again.'));
    api
      .get<{ data: CreatorEarnings }>('/api/v1/creator/earnings')
      .then((response) => !cancelled && setEarnings(response.data))
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    if (busy) return;
    setBusy(true);
    setError('');
    setPriceError('');
    setSaved(false);
    try {
      await api.put('/api/v1/channel-subscription/settings', {
        enabled,
        monthly_price_credits: enabled ? Number(price) || null : null,
      });
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.monthly_price_credits)
        setPriceError(e.fieldErrors.monthly_price_credits);
      else setError(e instanceof ApiError ? e.message : 'We could not save. Please check the price and try again.');
    } finally {
      setBusy(false);
    }
  }

  const limits = loaded
    ? `Minimum ${loaded.min_price_credits} credits${loaded.max_price_credits ? ` · maximum ${loaded.max_price_credits}` : ''}.`
    : '';

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Subscription', headerBackTitle: 'Studio' }} />

      <ThemedText themeColor="textSecondary">
        Let fans pay a monthly price in credits to unlock all of your premium videos and series at once. Your free
        content stays free, and fans can still buy single items if they prefer.
      </ThemedText>

      {!loaded && !error ? <ActivityIndicator /> : null}

      {loaded ? (
        <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
          <View style={styles.toggleRow}>
            <View style={styles.grow}>
              <ThemedText type="smallBold">Enable channel subscription</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                When on, fans see a Subscribe button on your profile.
              </ThemedText>
            </View>
            <Switch
              accessibilityLabel="Enable channel subscription"
              value={enabled}
              onValueChange={(on) => {
                setEnabled(on);
                setSaved(false);
              }}
              trackColor={{ true: theme.primary }}
            />
          </View>

          {enabled ? (
            <View style={styles.section}>
              <Field
                label="Monthly price (credits)"
                accessibilityLabel="Monthly price (credits)"
                value={price}
                onChangeText={(value) => {
                  setPrice(value.replace(/[^0-9]/g, ''));
                  setSaved(false);
                }}
                keyboardType="number-pad"
                error={priceError}
              />
              {earnings ? (
                <ThemedText type="small" style={{ color: '#047857' }}>
                  {`Estimated earnings: ${estimate(price, earningsFor(earnings, 'channel_subscription'))} per subscriber/month`}
                </ThemedText>
              ) : null}
              <ThemedText type="small" themeColor="textSecondary">
                {limits}
              </ThemedText>
            </View>
          ) : null}

          {saved ? (
            <ThemedText type="small" style={{ color: '#047857' }}>
              Saved.
            </ThemedText>
          ) : null}
          <Button label="Save" busy={busy} onPress={save} />
        </View>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}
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
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.three },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  section: { gap: Spacing.one },
  grow: { flex: 1, gap: 2 },
});
