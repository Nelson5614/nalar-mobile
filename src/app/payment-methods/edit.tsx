import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Checkbox, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import type { PaymentMethod } from '@/lib/types';

type Kind = 'mpesa' | 'cpay';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// The server's own checks (LesothoMpesaNumber, the CPay wallet rule), so a
// mistyped number is caught before anything is sent.
const MPESA_NUMBER = /^(5\d{7}|2665\d{7}|\+2665\d{7})$/;
const WALLET_NUMBER = /^(?:\+?266)?[56]\d{7}$/;

const CONSENT =
  'I authorize Nalar to create an M-Pesa Direct Debit mandate for this number. This default method may be used to automatically top up credits for channel subscriptions and renewals.';
const MANDATE_NOTICE =
  'M-Pesa Direct Debit lets Nalar automatically top up credits when you subscribe to channels or when channel subscriptions renew.';

// The web's Add and Edit Payment Method pages. Adding M-Pesa saves the method
// first and then signs its Direct Debit mandate, as the web does; if signing
// fails the method is still saved, and trying again only signs the mandate.
export default function PaymentMethodForm() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const editing = Boolean(params.id);
  const [loading, setLoading] = useState(editing);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [kind, setKind] = useState<Kind>('mpesa');
  const [name, setName] = useState('');
  const [holder, setHolder] = useState('');
  const [number, setNumber] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!params.id) return;
    let cancelled = false;
    api
      .get<{ payment_method: PaymentMethod }>(`/api/v1/payment-methods/${params.id}`)
      .then(({ payment_method: method }) => {
        if (cancelled) return;
        setKind(method.type === 'cpay' ? 'cpay' : 'mpesa');
        setName(method.name);
        setHolder(method.details.name ?? '');
        setNumber((method.type === 'cpay' ? method.details.wallet_number : method.details.mpesa_number) ?? '');
      })
      .catch((e) => !cancelled && setError(messageOf(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [params.id]);

  function details() {
    return kind === 'mpesa'
      ? { mpesa_number: number.trim(), name: holder.trim(), payout_rail: 'b2c' }
      : { name: holder.trim(), wallet_number: number.trim(), destination_operator: 'cpay' };
  }

  function check() {
    const found: Record<string, string> = {};
    if (!name.trim()) found.name = 'Give this payment method a name.';
    if (!holder.trim()) found['details.name'] = 'Enter the full name on the account.';
    if (kind === 'mpesa' && !MPESA_NUMBER.test(number.trim())) {
      found['details.mpesa_number'] = 'Enter a Lesotho M-Pesa number, like 57123456 or +26657123456.';
    }
    if (kind === 'cpay' && !WALLET_NUMBER.test(number.trim())) {
      found['details.wallet_number'] = 'Enter a Lesotho CPay wallet or mobile number, like 58123456.';
    }
    if (!editing && kind === 'mpesa' && !consent) {
      found.accepted_mandate_terms =
        'Please accept the M-Pesa Direct Debit mandate to use this method for channel subscriptions.';
    }

    return found;
  }

  async function save() {
    if (busy) return;
    const found = check();
    setErrors(found);
    setError('');
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      if (editing) {
        await api.put(`/api/v1/payment-methods/${params.id}`, { name: name.trim(), details: details() });
        router.back();
        return;
      }

      let id = savedId;
      if (id === null) {
        const created = await api.post<{ payment_method: PaymentMethod }>('/api/v1/payment-methods', {
          name: name.trim(),
          type: kind,
          details: details(),
        });
        id = created.payment_method.id;
        setSavedId(id);
      }
      if (kind === 'mpesa') {
        await api.post(`/api/v1/payment-methods/${id}/mandate`, { accepted_terms: true });
      }
      router.back();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <ActivityIndicator style={styles.loading} />;

  const numberError = kind === 'mpesa' ? errors['details.mpesa_number'] : errors['details.wallet_number'];

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: editing ? 'Edit Payment Method' : 'Add Payment Method',
          headerBackTitle: 'Back',
        }}
      />

      {!editing && savedId === null ? (
        <View style={styles.section}>
          <ThemedText type="small">Payout method</ThemedText>
          <View style={styles.choices}>
            {(['mpesa', 'cpay'] as const).map((option) => {
              const selected = kind === option;
              const label = option === 'mpesa' ? 'M-Pesa' : 'CPay Wallet';

              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setKind(option);
                    setNumber('');
                    setErrors({});
                  }}
                  style={[styles.choice, { borderColor: selected ? '#F59E0B' : theme.backgroundElement }]}>
                  <ThemedText type="smallBold">{label}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {option === 'mpesa'
                      ? 'Send payouts to a Vodacom M-Pesa number.'
                      : 'Send payouts to a CPay wallet or mobile number.'}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <Field
        label="Payment method name"
        value={name}
        onChangeText={setName}
        maxLength={255}
        placeholder="E.g. My M-Pesa"
        error={errors.name}
      />

      {kind === 'mpesa' ? (
        <View style={[styles.panel, { backgroundColor: theme.backgroundElement }]}>
          {!editing ? (
            <ThemedText type="small" style={{ color: theme.primary }}>
              {MANDATE_NOTICE}
            </ThemedText>
          ) : null}
          <Field
            label="M-Pesa number"
            value={number}
            onChangeText={setNumber}
            keyboardType="phone-pad"
            placeholder="57123456"
            error={numberError}
            style={{ backgroundColor: theme.background }}
          />
          <ThemedText type="small" themeColor="textSecondary">
            A Lesotho number: 5xxxxxxx, 2665xxxxxxx or +2665xxxxxxx.
          </ThemedText>
          <Field
            label="Full name (as registered with M-Pesa)"
            value={holder}
            onChangeText={setHolder}
            autoComplete="name"
            error={errors['details.name']}
            style={{ backgroundColor: theme.background }}
          />
          {!editing ? (
            <Checkbox label={CONSENT} checked={consent} onChange={setConsent} error={errors.accepted_mandate_terms} />
          ) : null}
        </View>
      ) : (
        <View style={[styles.panel, { backgroundColor: theme.backgroundElement }]}>
          <Field
            label="Full name (as registered with CPay)"
            value={holder}
            onChangeText={setHolder}
            autoComplete="name"
            error={errors['details.name']}
            style={{ backgroundColor: theme.background }}
          />
          <Field
            label="CPay wallet or mobile number"
            value={number}
            onChangeText={setNumber}
            keyboardType="phone-pad"
            placeholder="58123456"
            error={numberError}
            style={{ backgroundColor: theme.background }}
          />
        </View>
      )}

      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button label="Save payment method" busy={busy} onPress={save} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: Spacing.four },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  section: { gap: Spacing.one },
  choices: { gap: Spacing.two },
  choice: { borderWidth: 2, borderRadius: 12, padding: Spacing.three, gap: 2 },
  panel: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
});
