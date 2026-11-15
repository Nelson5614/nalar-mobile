import { router, Stack } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { credits } from '@/components/shop';
import { Button, Checkbox, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { cart, useCart } from '@/lib/cart';
import { PLATFORM } from '@/lib/config';
import { api, useSession } from '@/lib/session';
import type { SavedAddress, ShippingAddress } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const EMPTY: ShippingAddress = {
  recipient_name: '',
  line1: '',
  line2: null,
  city: '',
  region: null,
  postal_code: null,
  country: '',
  phone: null,
};

const shippingOf = ({ id: _id, is_default: _default, ...address }: SavedAddress): ShippingAddress => address;
const filled = (address: ShippingAddress) =>
  [address.recipient_name, address.line1, address.city, address.country].every((part) => part.trim() !== '');
const blankToNull = (value: string) => (value.trim() === '' ? null : value.trim());

// One key per visit to this screen. A second tap, or a retry after the
// connection dropped mid-request, sends the same key and the server returns
// the first result instead of charging again.
const newKey = () => `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export default function Checkout() {
  const theme = useTheme();
  const { items, total, hasPhysical } = useCart();
  const { launch, reload } = useSession();
  const signedIn = launch?.route === 'home' ? launch : null;
  const balance = signedIn?.me.credit_balance ?? 0;
  const topUpUrl = signedIn?.config.top_up?.link_enabled?.[PLATFORM] ? signedIn.config.top_up.url : undefined;
  const shortBy = total - balance;

  const [key] = useState(newKey);
  const [saved, setSaved] = useState<SavedAddress[] | null>(hasPhysical ? null : []);
  const [choice, setChoice] = useState<number | 'new'>('new');
  const [address, setAddress] = useState<ShippingAddress>(EMPTY);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!hasPhysical) return;
    let cancelled = false;
    api
      .get<{ data: SavedAddress[] }>('/api/v1/shop/addresses')
      .then((response) => {
        if (cancelled) return;
        setSaved(response.data);
        const preferred = response.data.find((a) => a.is_default) ?? response.data[0];
        if (preferred) setChoice(preferred.id);
      })
      // Without the saved list the person can still type an address.
      .catch(() => !cancelled && setSaved([]));

    return () => {
      cancelled = true;
    };
  }, [hasPhysical]);

  const shipping: ShippingAddress | null = !hasPhysical
    ? null
    : choice === 'new'
      ? {
          ...address,
          line2: blankToNull(address.line2 ?? ''),
          region: blankToNull(address.region ?? ''),
          postal_code: blankToNull(address.postal_code ?? ''),
          phone: blankToNull(address.phone ?? ''),
        }
      : shippingOf(saved!.find((a) => a.id === choice)!);

  const ready = !hasPhysical || (saved !== null && shipping !== null && filled(shipping));

  async function pay() {
    setBusy(true);
    setError('');
    try {
      await api.post('/api/v1/shop/checkout', {
        items: items.map((item) => ({
          shop_product_id: item.id,
          quantity: item.quantity,
          ...(item.type === 'physical' ? { shipping_address: shipping } : {}),
        })),
        idempotency_key: key,
        save_address: hasPhysical && choice === 'new' && remember,
      });
      cart.clear();
      await reload();
      router.replace('/shop/orders');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  function confirm() {
    Alert.alert('Place this order?', `This uses ${total} of your ${balance} credits.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Pay', onPress: pay },
    ]);
  }

  const set = (field: keyof ShippingAddress) => (value: string) =>
    setAddress((current) => ({ ...current, [field]: value }));

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Checkout', headerBackTitle: 'Back' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}>
        <ThemedText type="smallBold">{`${items.length} ${items.length === 1 ? 'item' : 'items'} · ${credits(total)}`}</ThemedText>
        {items.map((item) => (
          <ThemedText key={item.id} type="small" themeColor="textSecondary">
            {`${item.quantity} × ${item.title}`}
          </ThemedText>
        ))}

        {hasPhysical ? (
          <>
            <ThemedText type="smallBold">Deliver to</ThemedText>
            {saved === null ? (
              <ActivityIndicator />
            ) : (
              <>
                {saved.map((option) => (
                  <Choice
                    key={option.id}
                    selected={choice === option.id}
                    label={`${option.recipient_name}, ${option.line1}, ${option.city}`}
                    onPress={() => setChoice(option.id)}>
                    <ThemedText type="smallBold">{option.recipient_name}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {[option.line1, option.line2, option.city, option.country].filter(Boolean).join(', ')}
                    </ThemedText>
                  </Choice>
                ))}
                {saved.length ? (
                  <Choice selected={choice === 'new'} label="A different address" onPress={() => setChoice('new')}>
                    <ThemedText type="smallBold">A different address</ThemedText>
                  </Choice>
                ) : null}
                {choice === 'new' ? (
                  <>
                    <Field
                      label="Full name"
                      value={address.recipient_name}
                      onChangeText={set('recipient_name')}
                      autoComplete="name"
                    />
                    <Field
                      label="Street address"
                      value={address.line1}
                      onChangeText={set('line1')}
                      autoComplete="street-address"
                    />
                    <Field
                      label="Apartment, suite (optional)"
                      value={address.line2 ?? ''}
                      onChangeText={set('line2')}
                    />
                    <Field label="City" value={address.city} onChangeText={set('city')} />
                    <Field label="Region (optional)" value={address.region ?? ''} onChangeText={set('region')} />
                    <Field
                      label="Postal code (optional)"
                      value={address.postal_code ?? ''}
                      onChangeText={set('postal_code')}
                    />
                    <Field
                      label="Country"
                      value={address.country}
                      onChangeText={set('country')}
                      autoComplete="country"
                    />
                    <Field
                      label="Phone for the courier (optional)"
                      value={address.phone ?? ''}
                      onChangeText={set('phone')}
                      keyboardType="phone-pad"
                      autoComplete="tel"
                    />
                    <Checkbox label="Save this address for next time" checked={remember} onChange={setRemember} />
                  </>
                ) : null}
              </>
            )}
          </>
        ) : null}

        {shortBy > 0 ? (
          <>
            <ThemedText themeColor="textSecondary">{`You need ${shortBy} more credits to pay for this.`}</ThemedText>
            {topUpUrl ? <Button label="Buy credits" onPress={() => WebBrowser.openBrowserAsync(topUpUrl)} /> : null}
          </>
        ) : (
          <Button
            label={`Pay ${credits(total)}`}
            busy={busy}
            disabled={!ready || items.length === 0}
            onPress={confirm}
          />
        )}
        {error ? <ErrorText>{error}</ErrorText> : null}
      </ScrollView>
    </View>
  );
}

function Choice({
  selected,
  label,
  onPress,
  children,
}: {
  selected: boolean;
  label: string;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[styles.choice, { borderColor: selected ? theme.primary : theme.backgroundElement }]}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  choice: { borderWidth: 2, borderRadius: 12, padding: Spacing.three, gap: Spacing.one, minHeight: 44 },
});
