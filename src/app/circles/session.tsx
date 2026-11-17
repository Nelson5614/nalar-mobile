import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import { serviceLength } from '@/lib/time';
import type { CircleSession } from '@/lib/types';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const STEP = 15;
const MIN_LENGTH = 15;
const MAX_LENGTH = 480;
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const pad = (n: number) => String(n).padStart(2, '0');

// The web manage modal's session form. Like the web it sends the local date
// and time as typed, which the server reads in the app's timezone.
export default function SessionForm() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ circle: string; id?: string }>();
  const editing = Boolean(params.id);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [length, setLength] = useState(60);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!params.id) return;
    let cancelled = false;
    api
      .get<{ data: CircleSession[] }>(`/api/v1/circles/${params.circle}/sessions`)
      .then((response) => {
        const session = (response.data ?? []).find((item) => String(item.id) === params.id);
        if (cancelled || !session) return;
        const at = new Date(session.scheduled_for);
        setTitle(session.title);
        setDate(`${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`);
        setTime(`${pad(at.getHours())}:${pad(at.getMinutes())}`);
        setLength(session.duration_minutes ?? 60);
      })
      .catch((e) => !cancelled && setError(messageOf(e)));

    return () => {
      cancelled = true;
    };
  }, [params.circle, params.id]);

  async function save() {
    if (busy) return;
    if (!title.trim() || !date.trim() || !time.trim()) return setError('Title and date/time are required.');
    if (!DATE.test(date.trim()) || !TIME.test(time.trim())) {
      return setError('Enter the date as year-month-day, like 2026-11-20, and the time like 18:00.');
    }
    const scheduledFor = `${date.trim()}T${time.trim()}`;
    if (new Date(scheduledFor) <= new Date()) return setError('Scheduled time must be in the future.');

    setBusy(true);
    setError('');
    const payload = { title: title.trim(), scheduled_for: scheduledFor, duration_minutes: length };
    try {
      if (editing) {
        await api.patch(`/api/v1/circle-sessions/${params.id}`, payload);
      } else {
        await api.post(`/api/v1/circles/${params.circle}/sessions`, payload);
      }
      router.back();
    } catch (e) {
      setError(e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const change = (by: number) =>
    setLength((current) => Math.min(MAX_LENGTH, Math.max(MIN_LENGTH, current + by * STEP)));

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen
        options={{ headerShown: true, title: editing ? 'Edit session' : 'Schedule a session', headerBackTitle: 'Back' }}
      />

      <Field label="Session title" value={title} onChangeText={setTitle} maxLength={120} />
      <View style={styles.row}>
        <View style={styles.grow}>
          <Field
            label="Date"
            value={date}
            onChangeText={setDate}
            placeholder="2026-11-20"
            keyboardType="numbers-and-punctuation"
            maxLength={10}
          />
        </View>
        <View style={styles.grow}>
          <Field
            label="Time"
            value={time}
            onChangeText={setTime}
            placeholder="18:00"
            keyboardType="numbers-and-punctuation"
            maxLength={5}
          />
        </View>
      </View>

      <View style={styles.section}>
        <ThemedText type="small">Duration</ThemedText>
        <View style={styles.stepper}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Shorter"
            disabled={length <= MIN_LENGTH}
            onPress={() => change(-1)}
            style={[styles.step, { borderColor: theme.primary }, length <= MIN_LENGTH && styles.off]}>
            <ThemedText type="subtitle" style={{ color: theme.primary }}>
              −
            </ThemedText>
          </Pressable>
          <ThemedText type="smallBold" style={styles.length}>
            {serviceLength(length)}
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Longer"
            disabled={length >= MAX_LENGTH}
            onPress={() => change(1)}
            style={[styles.step, { borderColor: theme.primary }, length >= MAX_LENGTH && styles.off]}>
            <ThemedText type="subtitle" style={{ color: theme.primary }}>
              +
            </ThemedText>
          </Pressable>
        </View>
      </View>

      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button label={editing ? 'Save session' : 'Schedule session'} busy={busy} onPress={save} />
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
  row: { flexDirection: 'row', gap: Spacing.two },
  grow: { flex: 1 },
  section: { gap: Spacing.one },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  step: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.4 },
  length: { minWidth: 96, textAlign: 'center' },
});
