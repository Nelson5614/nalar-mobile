import { router, Stack } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { earningsFor, estimate } from '@/lib/earnings';
import { api } from '@/lib/session';
import type { CreatorEarnings } from '@/lib/types';

type Access = 'public' | 'premium' | 'subscribers_only';

const ACCESS: { value: Access; label: string; about: string }[] = [
  { value: 'public', label: 'Free', about: 'Anyone can watch.' },
  { value: 'premium', label: 'Paid', about: 'Viewers pay credits once to watch, live and on replay.' },
  { value: 'subscribers_only', label: 'Subscribers', about: 'Only your channel subscribers can watch.' },
];

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const digits = (value: string) => value.replace(/[^0-9]/g, '');

/**
 * Setting up a stream before the camera opens, like TikTok's Go live: a title
 * and who can watch. Broadcasting with OBS stays on the web.
 */
export default function NewStream() {
  const theme = useTheme();
  const [earnings, setEarnings] = useState<CreatorEarnings | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [access, setAccess] = useState<Access>('public');
  const [price, setPrice] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: CreatorEarnings }>('/api/v1/creator/earnings')
      .then((response) => !cancelled && setEarnings(response.data))
      // The form still works without the estimate.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function create() {
    if (busy) return;
    setBusy(true);
    setError('');
    setFieldErrors({});
    const paid = access === 'premium';
    try {
      const response = await api.post<{ data: { id: number; title: string } }>('/api/v1/creator/streams', {
        title: title.trim(),
        description: description.trim() || undefined,
        is_premium: paid,
        access_level: access,
        credit_cost: paid && price ? Number(price) : undefined,
        chat_enabled: true,
        // Every app stream comes from the phone, which reaches Mux through
        // LiveKit's servers, so it can ask for low latency (STREAM-62).
        stream_config: { low_latency: true },
      });
      router.replace({
        pathname: '/stream/broadcast',
        params: { id: String(response.data.id), title: response.data.title },
      });
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setFieldErrors(e.fieldErrors);
      else setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Go live', headerBackTitle: 'Back' }} />

      <Field
        label="Title"
        value={title}
        onChangeText={setTitle}
        maxLength={100}
        placeholder="What’s this stream about?"
        error={fieldErrors.title}
      />
      <Field
        label="Description (optional)"
        value={description}
        onChangeText={setDescription}
        maxLength={500}
        multiline
        style={styles.multiline}
        error={fieldErrors.description}
      />

      <View style={styles.section}>
        <ThemedText type="small">Who can watch</ThemedText>
        <View style={styles.choices}>
          {ACCESS.map((option) => {
            const selected = access === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityLabel={option.label}
                accessibilityState={{ selected }}
                onPress={() => setAccess(option.value)}
                style={[styles.choice, { borderColor: theme.primary }, selected && { backgroundColor: theme.primary }]}>
                <ThemedText type="smallBold" style={{ color: selected ? '#fff' : theme.primary }}>
                  {option.label}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {ACCESS.find((option) => option.value === access)?.about}
        </ThemedText>
        {fieldErrors.access_level ? <ErrorText>{fieldErrors.access_level}</ErrorText> : null}
      </View>

      {access === 'premium' ? (
        <View style={styles.section}>
          <Field
            label="Price (credits)"
            value={price}
            onChangeText={(value) => setPrice(digits(value))}
            keyboardType="number-pad"
            error={fieldErrors.credit_cost}
          />
          {earnings ? (
            <ThemedText type="small" style={{ color: '#047857' }}>
              {`Estimated earnings: ${estimate(price, earningsFor(earnings, 'premium_content'))} per viewer`}
            </ThemedText>
          ) : null}
        </View>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button label="Continue to camera" busy={busy} disabled={!title.trim()} onPress={create} />

      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Stream with OBS on the web"
        onPress={() => WebBrowser.openBrowserAsync(`${API_URL}/creator/studio?tab=streams`)}
        style={styles.obs}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
          Streaming with OBS or other software? Set that up in Creator Studio on the web.
        </ThemedText>
      </Pressable>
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
  section: { gap: Spacing.one },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
  choices: { flexDirection: 'row', gap: Spacing.two },
  choice: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  obs: { paddingVertical: Spacing.two },
  centerText: { textAlign: 'center' },
});
