import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

// The server's own floor for a feedback message.
const MIN_LENGTH = 5;

const KINDS = [
  { key: 'problem', label: 'A problem' },
  { key: 'idea', label: 'An idea' },
] as const;

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

export default function Feedback() {
  const theme = useTheme();
  const [kind, setKind] = useState<'problem' | 'idea'>('problem');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [thanks, setThanks] = useState('');

  async function send() {
    setBusy(true);
    setError('');
    try {
      const response = await api.post<{ message: string }>('/api/v1/feedback', { kind, message: message.trim() });
      setThanks(response.message);
    } catch (e) {
      setError(e instanceof ApiError && e.fieldErrors.message ? e.fieldErrors.message : messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Send feedback', headerBackTitle: 'Back' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}>
        {thanks ? (
          <>
            <ThemedText>{thanks}</ThemedText>
            <Button label="Done" onPress={() => router.back()} />
          </>
        ) : (
          <>
            <ThemedText type="smallBold">Is this</ThemedText>
            <View style={styles.kinds}>
              {KINDS.map((option) => {
                const selected = option.key === kind;
                return (
                  <Pressable
                    key={option.key}
                    accessibilityRole="radio"
                    accessibilityLabel={option.label}
                    accessibilityState={{ checked: selected }}
                    onPress={() => setKind(option.key)}
                    style={[
                      styles.chip,
                      { borderColor: theme.primary },
                      selected && { backgroundColor: theme.primary },
                    ]}>
                    <ThemedText type="small" style={selected ? styles.selectedText : undefined}>
                      {option.label}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            <Field
              label="Your feedback"
              value={message}
              onChangeText={setMessage}
              multiline
              maxLength={5000}
              placeholder={kind === 'problem' ? 'What went wrong, and where?' : 'What would make Nalar better?'}
            />
            <Button label="Send" busy={busy} disabled={message.trim().length < MIN_LENGTH} onPress={send} />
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
  kinds: { flexDirection: 'row', gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: Spacing.three, minHeight: 40, justifyContent: 'center' },
  selectedText: { color: '#fff' },
});
