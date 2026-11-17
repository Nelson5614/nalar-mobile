import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

const MAX_OPTIONS = 5;

// The web Studio's Create New Poll modal. The server ends every poll 24 hours
// after it is posted, so there is no end date to pick.
export default function PollForm() {
  const theme = useTheme();
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const setOption = (index: number, value: string) =>
    setOptions((current) => current.map((option, i) => (i === index ? value : option)));

  async function save() {
    if (busy) return;
    const filled = options.map((option) => option.trim()).filter(Boolean);
    const found: Record<string, string> = {};
    if (!question.trim()) found.question = 'Poll question is required.';
    if (filled.length < 2) found.options = 'At least 2 options are required.';
    setErrors(found);
    setError('');
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      await api.post('/api/v1/polls', { question: question.trim(), options: filled });
      router.back();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setError(e instanceof ApiError ? e.message : 'We could not create the poll. Please try again.');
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
      <Stack.Screen options={{ headerShown: true, title: 'New poll', headerBackTitle: 'Back' }} />

      <Field
        label="Question"
        accessibilityLabel="Question"
        value={question}
        onChangeText={setQuestion}
        maxLength={255}
        placeholder="What should my next video be about?"
        error={errors.question}
      />

      <View style={styles.section}>
        <ThemedText type="small">Options</ThemedText>
        {options.map((option, index) => (
          <View key={index} style={styles.row}>
            <View style={styles.grow}>
              <Field
                label={`Option ${index + 1}`}
                accessibilityLabel={`Option ${index + 1}`}
                value={option}
                onChangeText={(value) => setOption(index, value)}
                maxLength={255}
                error={errors[`options.${index}`]}
              />
            </View>
            {options.length > 2 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove option ${index + 1}`}
                hitSlop={8}
                onPress={() => setOptions((current) => current.filter((_, i) => i !== index))}
                style={styles.remove}>
                <ThemedText type="smallBold" style={{ color: theme.danger }}>
                  Remove
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
        ))}
        {errors.options ? <ErrorText>{errors.options}</ErrorText> : null}
        {options.length < MAX_OPTIONS ? (
          <Button label="Add option" variant="secondary" onPress={() => setOptions((current) => [...current, ''])} />
        ) : null}
        <ThemedText type="small" themeColor="textSecondary">
          Up to five options. Polls end 24 hours after you post them.
        </ThemedText>
      </View>

      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button label="Create poll" busy={busy} onPress={save} />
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
  section: { gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two },
  grow: { flex: 1 },
  remove: { minHeight: 44, justifyContent: 'center' },
});
