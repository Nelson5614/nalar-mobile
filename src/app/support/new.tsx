import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

export default function NewTicket() {
  const theme = useTheme();
  const [types, setTypes] = useState<Record<string, string> | null>(null);
  const [type, setType] = useState('');
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');

  // The ticket types come from the server, so a type added in the admin panel
  // shows up without an app release.
  useEffect(() => {
    let cancelled = false;
    api
      .get<{ types: Record<string, string> }>('/api/v1/support')
      .then((response) => !cancelled && setTypes(response.types))
      .catch((e) => !cancelled && setError(messageOf(e)));

    return () => {
      cancelled = true;
    };
  }, []);

  async function send() {
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      const response = await api.post<{ message: string }>('/api/v1/support', {
        type,
        reason: reason.trim(),
        description: description.trim(),
      });
      setSent(response.message);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setFieldErrors(e.fieldErrors);
      else setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Open a ticket', headerBackTitle: 'Back' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}>
        {sent ? (
          <>
            <ThemedText>{sent}</ThemedText>
            <Button label="Back to support" onPress={() => router.back()} />
          </>
        ) : (
          <>
            <ThemedText type="smallBold">What is it about?</ThemedText>
            {types === null && !error ? <ActivityIndicator /> : null}
            <View style={styles.types}>
              {Object.entries(types ?? {}).map(([key, label]) => {
                const selected = key === type;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="radio"
                    accessibilityLabel={label}
                    accessibilityState={{ checked: selected }}
                    onPress={() => setType(key)}
                    style={[
                      styles.chip,
                      { borderColor: theme.primary },
                      selected && { backgroundColor: theme.primary },
                    ]}>
                    <ThemedText type="small" style={selected ? styles.selectedText : undefined}>
                      {label}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            {fieldErrors.type ? <ErrorText>{fieldErrors.type}</ErrorText> : null}

            <Field
              label="In a few words"
              value={reason}
              onChangeText={setReason}
              maxLength={255}
              placeholder="My top-up did not arrive"
              error={fieldErrors.reason}
            />
            <Field
              label="What happened?"
              value={description}
              onChangeText={setDescription}
              multiline
              maxLength={5000}
              placeholder="Dates, amounts and order numbers help us find it quickly."
              error={fieldErrors.description}
            />

            <Button
              label="Send ticket"
              busy={busy}
              disabled={!type || !reason.trim() || !description.trim()}
              onPress={send}
            />
            {error ? <ErrorText>{error}</ErrorText> : null}
          </>
        )}
      </ScrollView>
    </View>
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
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: Spacing.three, minHeight: 40, justifyContent: 'center' },
  selectedText: { color: '#fff' },
});
