import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const GROUPS: { key: string; label: string; days: number[] }[] = [
  { key: 'weekdays', label: 'Weekdays (Monday to Friday)', days: [1, 2, 3, 4, 5] },
  { key: 'everyday', label: 'Every day', days: [0, 1, 2, 3, 4, 5, 6] },
  ...DAY_NAMES.map((name, day) => ({ key: String(day), label: name, days: [day] })),
];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// Nalar's creators are mostly in Lesotho and South Africa, which share one
// clock; the phone's own zone is offered too when it is somewhere else.
const DEFAULT_TIMEZONE = 'Africa/Johannesburg';
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const TIMEZONES = [...new Set([DEFAULT_TIMEZONE, 'Africa/Maseru', deviceZone].filter(Boolean))];

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// The web manager's "Add availability" form: the same hours on each day chosen.
export default function Hours() {
  const theme = useTheme();
  const [group, setGroup] = useState('weekdays');
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('17:00');
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    if (!TIME.test(start.trim()) || !TIME.test(end.trim())) {
      return setError('Enter times as hours and minutes, like 09:00.');
    }
    if (end.trim() <= start.trim()) return setError('The end time must be after the start time.');

    setBusy(true);
    setError('');
    try {
      await api.post('/api/v1/consultations/availability', {
        days: GROUPS.find((option) => option.key === group)!.days,
        start_time: start.trim(),
        end_time: end.trim(),
        timezone,
      });
      router.back();
    } catch (e) {
      setError(e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const chip = (selected: boolean) => [
    styles.chip,
    { borderColor: theme.primary },
    selected && { backgroundColor: theme.primary },
  ];

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Add availability', headerBackTitle: 'Back' }} />

      <View style={styles.section}>
        <ThemedText type="small">Days</ThemedText>
        <View style={styles.chips}>
          {GROUPS.map((option) => (
            <Pressable
              key={option.key}
              accessibilityRole="button"
              accessibilityLabel={option.label}
              accessibilityState={{ selected: group === option.key }}
              onPress={() => setGroup(option.key)}
              style={chip(group === option.key)}>
              <ThemedText type="small" style={{ color: group === option.key ? '#fff' : theme.primary }}>
                {option.label}
              </ThemedText>
            </Pressable>
          ))}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          The same hours are added to each day you choose.
        </ThemedText>
      </View>

      <View style={styles.row}>
        <View style={styles.grow}>
          <Field
            label="Start"
            value={start}
            onChangeText={setStart}
            placeholder="09:00"
            keyboardType="numbers-and-punctuation"
            maxLength={5}
          />
        </View>
        <View style={styles.grow}>
          <Field
            label="End"
            value={end}
            onChangeText={setEnd}
            placeholder="17:00"
            keyboardType="numbers-and-punctuation"
            maxLength={5}
          />
        </View>
      </View>

      <View style={styles.section}>
        <ThemedText type="small">Timezone</ThemedText>
        <View style={styles.chips}>
          {TIMEZONES.map((zone) => (
            <Pressable
              key={zone}
              accessibilityRole="button"
              accessibilityLabel={zone}
              accessibilityState={{ selected: timezone === zone }}
              onPress={() => setTimezone(zone)}
              style={chip(timezone === zone)}>
              <ThemedText type="small" style={{ color: timezone === zone ? '#fff' : theme.primary }}>
                {zone}
              </ThemedText>
            </Pressable>
          ))}
        </View>
      </View>

      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button label="Save hours" busy={busy} onPress={save} />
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { minHeight: 36, paddingHorizontal: Spacing.three, borderWidth: 1, borderRadius: 18, justifyContent: 'center' },
  row: { flexDirection: 'row', gap: Spacing.two },
  grow: { flex: 1 },
});
