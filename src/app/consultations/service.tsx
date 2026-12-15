import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field, Toggle } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { estimate } from '@/lib/earnings';
import {
  addDays,
  dateLabel,
  patternOf,
  repeatLabel,
  stillOffered,
  todayIn,
  weeklyBlocks,
  type Shortcut,
} from '@/lib/consultation-hours';
import { api } from '@/lib/session';
import { serviceLength } from '@/lib/time';
import type { ConsultationMenu, ConsultationVenue } from '@/lib/types';

type Mode = 'online' | 'in_person';
type Hours = { key: number; date: string; start_time: string; end_time: string; repeats_weekly: boolean };
type Often = Shortcut | 'dates';

// The old hours screen's shortcuts, brought back on top of per-service hours:
// each is saved as one weekly block per day.
const OFTEN: { key: Often; label: string; about: string }[] = [
  { key: 'weekdays', label: 'Weekdays', about: 'Monday to Friday, every week.' },
  { key: 'everyday', label: 'Every day', about: 'All seven days, every week.' },
  { key: 'dates', label: 'Specific dates', about: 'Pick each date, and repeat any of them weekly.' },
];

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// Nalar's creators are mostly in Lesotho and South Africa, which share one
// clock; the phone's own zone is offered too when it is somewhere else.
const DEFAULT_TIMEZONE = 'Africa/Johannesburg';
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const TIMEZONES = [...new Set([DEFAULT_TIMEZONE, 'Africa/Maseru', deviceZone].filter(Boolean))];

let nextKey = 1;
const makeHours = (date: string, start_time = '09:00', end_time = '17:00', repeats_weekly = false): Hours => ({
  key: nextKey++,
  date,
  start_time,
  end_time,
  repeats_weekly,
});

/** The server's first complaint about any block, for hours set by a shortcut. */
const firstHoursError = (errors: Record<string, string>) =>
  Object.entries(errors).find(([field]) => field.startsWith('availability.'))?.[1];

/** The first thing wrong with a block's times, said as the server would. */
function timesProblem(block: Hours): string | null {
  if (!TIME.test(block.start_time.trim()) || !TIME.test(block.end_time.trim())) {
    return 'Enter times as hours and minutes, like 09:00.';
  }
  if (block.end_time.trim() <= block.start_time.trim()) return 'The end time must be after the start time.';
  return null;
}

// The web manager's "Add a service" form, hours included: since FEATURE_PLAN §6
// was revised on 2026-12-04 each service carries its own dates and times, saved
// with it in one go (CONSULT-20). Bookings copy the length, mode and price they
// were made at, so an edit only changes what future clients book.
export default function ServiceForm() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const [menu, setMenu] = useState<ConsultationMenu | null>(null);
  const [venueSaved, setVenueSaved] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<Mode>('online');
  const [duration, setDuration] = useState(30);
  const [price, setPrice] = useState('50');
  const [venue, setVenue] = useState({ area_label: '', address: '', directions: '' });
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [hours, setHours] = useState<Hours[]>(() => [makeHours(todayIn(DEFAULT_TIMEZONE))]);
  const [hoursErrors, setHoursErrors] = useState<Record<number, string>>({});
  const [often, setOften] = useState<Often>('weekdays');
  const [shortcutTimes, setShortcutTimes] = useState({ start_time: '09:00', end_time: '17:00' });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.get<{ data: ConsultationMenu }>('/api/v1/consultations/services'),
      api.get<{ data: ConsultationVenue | null }>('/api/v1/consultations/venue'),
    ])
      .then(([menuResponse, venueResponse]) => {
        if (cancelled) return;
        const loaded = menuResponse.data;
        setMenu(loaded);
        setVenueSaved(venueResponse.data !== null);
        const service = params.id ? loaded.services.find((item) => item.public_id === params.id) : undefined;
        if (service) {
          setTitle(service.title);
          setDescription(service.description ?? '');
          setMode(service.mode);
          setDuration(service.duration_minutes);
          setPrice(String(service.price_credits));
          const zone = service.availability?.[0]?.timezone ?? DEFAULT_TIMEZONE;
          const kept = (service.availability ?? []).filter((block) => stillOffered(block, todayIn(zone)));
          setTimezone(zone);
          const pattern = patternOf(kept);
          if (pattern) {
            setOften(pattern.pattern);
            setShortcutTimes({ start_time: pattern.start_time, end_time: pattern.end_time });
          } else if (kept.length) {
            setOften('dates');
          }
          setHours(
            kept.length
              ? kept.map((block) =>
                  makeHours(block.date, block.start_time.slice(0, 5), block.end_time.slice(0, 5), block.repeats_weekly),
                )
              : [makeHours(todayIn(zone))],
          );
        } else {
          setPrice(String(Math.max(50, loaded.limits.price_min)));
        }
      })
      .catch((e) => !cancelled && setError(messageOf(e)));

    return () => {
      cancelled = true;
    };
  }, [params.id]);

  // The web offers every step from the shortest to the longest in a select; on
  // a phone that is a wall of choices, so the length steps up and down instead.
  const bounds = useMemo(() => {
    if (!menu) return { min: 15, max: 480, step: 15 };
    const { duration_min: min, duration_max: max, duration_step: step } = menu.limits;

    return { min: Math.ceil(min / step) * step, max, step };
  }, [menu]);
  const changeLength = (by: number) =>
    setDuration((current) => Math.min(bounds.max, Math.max(bounds.min, current + by * bounds.step)));

  const needsVenue = mode === 'in_person' && !venueSaved;

  const today = todayIn(timezone);
  const latest = addDays(today, menu?.limits.max_advance_days ?? 90);
  const changeHours = (key: number, change: Partial<Hours>) =>
    setHours((current) => current.map((block) => (block.key === key ? { ...block, ...change } : block)));
  const addHours = () =>
    setHours((current) => {
      const last = current[current.length - 1];
      const date = last ? addDays(last.date < today ? today : last.date, 1) : today;
      return [...current, makeHours(date > latest ? latest : date)];
    });

  async function save() {
    if (busy) return;
    const problems: Record<number, string> = {};
    if (often === 'dates') {
      hours.forEach((block, i) => {
        const problem = timesProblem(block);
        if (problem) problems[i] = problem;
      });
    } else {
      const problem = timesProblem({ key: 0, date: today, repeats_weekly: true, ...shortcutTimes });
      if (problem) problems[0] = problem;
    }
    setHoursErrors(problems);
    if (Object.keys(problems).length) return;

    setBusy(true);
    setError('');
    setFieldErrors({});
    const payload = {
      title: title.trim(),
      description,
      mode,
      duration_minutes: duration,
      price_credits: Number(price) || 0,
      availability:
        often === 'dates'
          ? hours.map(({ date, start_time, end_time, repeats_weekly }) => ({
              date,
              start_time: start_time.trim(),
              end_time: end_time.trim(),
              repeats_weekly,
            }))
          : weeklyBlocks(often, today, shortcutTimes.start_time.trim(), shortcutTimes.end_time.trim()),
      timezone,
    };
    try {
      // The server refuses an in-person service until the address exists, so
      // the address has to land first.
      if (needsVenue) {
        await api.put('/api/v1/consultations/venue', venue);
        setVenueSaved(true);
      }
      if (params.id) {
        await api.put(`/api/v1/consultations/services/${params.id}`, payload);
      } else {
        await api.post('/api/v1/consultations/services', payload);
      }
      router.back();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setFieldErrors(e.fieldErrors);
      else setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  if (!menu && !error) return <ActivityIndicator style={styles.loading} />;

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen
        options={{ headerShown: true, title: params.id ? 'Edit service' : 'Add a service', headerBackTitle: 'Back' }}
      />

      {menu ? (
        <>
          <Field
            label="Name"
            value={title}
            onChangeText={setTitle}
            maxLength={120}
            placeholder="e.g. Skin fade, Gel nails, Brand strategy call"
            error={fieldErrors.title}
          />
          <Field
            label="Description (optional)"
            value={description}
            onChangeText={setDescription}
            maxLength={1000}
            multiline
            style={styles.multiline}
            error={fieldErrors.description}
          />

          <View style={styles.section}>
            <ThemedText type="small">How is it delivered?</ThemedText>
            <View style={styles.choices}>
              {(['online', 'in_person'] as const)
                .filter((option) => option === 'online' || menu.limits.in_person_enabled)
                .map((option) => {
                  const selected = mode === option;
                  const label = option === 'online' ? 'Online' : 'In person';

                  return (
                    <Pressable
                      key={option}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                      accessibilityState={{ selected }}
                      onPress={() => setMode(option)}
                      style={[styles.choice, { borderColor: selected ? theme.primary : theme.backgroundElement }]}>
                      <ThemedText type="smallBold">{label}</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {option === 'online' ? 'A video call on Nalar.' : 'The client comes to your place.'}
                      </ThemedText>
                    </Pressable>
                  );
                })}
            </View>
            {fieldErrors.mode ? <ErrorText>{fieldErrors.mode}</ErrorText> : null}
          </View>

          {needsVenue ? (
            <View style={styles.venue}>
              <ThemedText type="smallBold">Where do clients come to you?</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Clients see the area before they book. The full address is only shown to someone with a booking.
              </ThemedText>
              <Field
                label="Area or neighbourhood"
                value={venue.area_label}
                onChangeText={(area_label) => setVenue((current) => ({ ...current, area_label }))}
                maxLength={120}
                placeholder="e.g. Maseru West"
                error={fieldErrors.area_label}
                style={{ backgroundColor: theme.background }}
              />
              <Field
                label="Street address"
                value={venue.address}
                onChangeText={(text) => setVenue((current) => ({ ...current, address: text }))}
                maxLength={500}
                error={fieldErrors.address}
                style={{ backgroundColor: theme.background }}
              />
              <Field
                label="Directions (optional)"
                value={venue.directions}
                onChangeText={(directions) => setVenue((current) => ({ ...current, directions }))}
                maxLength={1000}
                placeholder="e.g. Upstairs, next to the pharmacy"
                style={{ backgroundColor: theme.background }}
              />
            </View>
          ) : null}

          <View style={styles.section}>
            <ThemedText type="small">Length</ThemedText>
            <View style={styles.stepper}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Shorter"
                accessibilityState={{ disabled: duration <= bounds.min }}
                disabled={duration <= bounds.min}
                onPress={() => changeLength(-1)}
                style={[styles.step, { borderColor: theme.primary }, duration <= bounds.min && styles.off]}>
                <ThemedText type="subtitle" style={{ color: theme.primary }}>
                  −
                </ThemedText>
              </Pressable>
              <ThemedText
                type="smallBold"
                accessibilityRole="text"
                accessibilityLiveRegion="polite"
                style={styles.length}>
                {serviceLength(duration)}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Longer"
                accessibilityState={{ disabled: duration >= bounds.max }}
                disabled={duration >= bounds.max}
                onPress={() => changeLength(1)}
                style={[styles.step, { borderColor: theme.primary }, duration >= bounds.max && styles.off]}>
                <ThemedText type="subtitle" style={{ color: theme.primary }}>
                  +
                </ThemedText>
              </Pressable>
            </View>
            {fieldErrors.duration_minutes ? <ErrorText>{fieldErrors.duration_minutes}</ErrorText> : null}
          </View>

          <View style={styles.section}>
            <Field
              label="Price (credits)"
              value={price}
              onChangeText={(value) => setPrice(value.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              error={fieldErrors.price_credits}
            />
            <ThemedText type="small" style={{ color: '#047857' }}>
              {`Estimated earnings: ${estimate(price, menu.earnings)} per booking`}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {`Price between ${menu.limits.price_min} and ${menu.limits.price_max} credits.`}
            </ThemedText>
          </View>
        </>
      ) : null}

      {menu ? (
        <View style={styles.section}>
          <ThemedText type="smallBold">When can clients book?</ThemedText>
          <View style={styles.often}>
            {OFTEN.map((option) => {
              const selected = often === option.key;
              return (
                <Pressable
                  key={option.key}
                  accessibilityRole="button"
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setOften(option.key);
                    setHoursErrors({});
                  }}
                  style={[
                    styles.oftenChoice,
                    { borderColor: selected ? theme.primary : theme.backgroundElement },
                    selected && { backgroundColor: theme.primary },
                  ]}>
                  <ThemedText type="smallBold" style={{ color: selected ? '#fff' : theme.text }}>
                    {option.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {OFTEN.find((option) => option.key === often)!.about}
          </ThemedText>
          {fieldErrors.availability ? <ErrorText>{fieldErrors.availability}</ErrorText> : null}

          {often !== 'dates' ? (
            <View style={[styles.hours, { backgroundColor: theme.backgroundElement }]}>
              <View style={styles.timeRow}>
                <View style={styles.grow}>
                  <Field
                    label="From"
                    value={shortcutTimes.start_time}
                    onChangeText={(start_time) => setShortcutTimes((current) => ({ ...current, start_time }))}
                    placeholder="09:00"
                    keyboardType="numbers-and-punctuation"
                    maxLength={5}
                    style={{ backgroundColor: theme.background }}
                  />
                </View>
                <View style={styles.grow}>
                  <Field
                    label="To"
                    value={shortcutTimes.end_time}
                    onChangeText={(end_time) => setShortcutTimes((current) => ({ ...current, end_time }))}
                    placeholder="17:00"
                    keyboardType="numbers-and-punctuation"
                    maxLength={5}
                    style={{ backgroundColor: theme.background }}
                  />
                </View>
              </View>
              {(hoursErrors[0] ?? firstHoursError(fieldErrors)) ? (
                <ErrorText>{hoursErrors[0] ?? firstHoursError(fieldErrors)}</ErrorText>
              ) : null}
            </View>
          ) : null}

          {often === 'dates' &&
            hours.map((block, i) => {
              const n = i + 1;
              const atStart = block.date <= today;
              const atEnd = block.date >= latest;
              const problem =
                hoursErrors[i] ??
                fieldErrors[`availability.${i}.date`] ??
                fieldErrors[`availability.${i}.start_time`] ??
                fieldErrors[`availability.${i}.end_time`];

              return (
                <View key={block.key} style={[styles.hours, { backgroundColor: theme.backgroundElement }]}>
                  <View style={styles.dateRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Earlier date for hours ${n}`}
                      accessibilityState={{ disabled: atStart }}
                      disabled={atStart}
                      hitSlop={6}
                      onPress={() => changeHours(block.key, { date: addDays(block.date, -1) })}
                      style={[styles.dateStep, { backgroundColor: theme.background }, atStart && styles.off]}>
                      <ThemedText type="smallBold" style={{ color: theme.primary }}>
                        ‹
                      </ThemedText>
                    </Pressable>
                    <ThemedText type="smallBold" accessibilityLiveRegion="polite" style={styles.dateText}>
                      {dateLabel(block.date)}
                    </ThemedText>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Later date for hours ${n}`}
                      accessibilityState={{ disabled: atEnd }}
                      disabled={atEnd}
                      hitSlop={6}
                      onPress={() => changeHours(block.key, { date: addDays(block.date, 1) })}
                      style={[styles.dateStep, { backgroundColor: theme.background }, atEnd && styles.off]}>
                      <ThemedText type="smallBold" style={{ color: theme.primary }}>
                        ›
                      </ThemedText>
                    </Pressable>
                  </View>

                  <View style={styles.timeRow}>
                    <View style={styles.grow}>
                      <Field
                        label="From"
                        value={block.start_time}
                        onChangeText={(start_time) => changeHours(block.key, { start_time })}
                        placeholder="09:00"
                        keyboardType="numbers-and-punctuation"
                        maxLength={5}
                        style={{ backgroundColor: theme.background }}
                      />
                    </View>
                    <View style={styles.grow}>
                      <Field
                        label="To"
                        value={block.end_time}
                        onChangeText={(end_time) => changeHours(block.key, { end_time })}
                        placeholder="17:00"
                        keyboardType="numbers-and-punctuation"
                        maxLength={5}
                        style={{ backgroundColor: theme.background }}
                      />
                    </View>
                  </View>

                  <View style={styles.repeatRow}>
                    <ThemedText type="small" style={styles.grow}>
                      {repeatLabel(block.date)}
                    </ThemedText>
                    <Toggle
                      label={repeatLabel(block.date)}
                      value={block.repeats_weekly}
                      onChange={(repeats_weekly) => changeHours(block.key, { repeats_weekly })}
                    />
                  </View>

                  {problem ? <ErrorText>{problem}</ErrorText> : null}
                  {hours.length > 1 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove hours ${n}`}
                      hitSlop={6}
                      onPress={() => setHours((current) => current.filter((item) => item.key !== block.key))}
                      style={styles.remove}>
                      <ThemedText type="small" style={{ color: theme.danger }}>
                        Remove these hours
                      </ThemedText>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}

          {often === 'dates' ? <Button label="Add another date" variant="secondary" onPress={addHours} /> : null}

          <ThemedText type="small">Timezone</ThemedText>
          <View style={styles.zones}>
            {TIMEZONES.map((zone) => {
              const selected = timezone === zone;
              return (
                <Pressable
                  key={zone}
                  accessibilityRole="button"
                  accessibilityLabel={zone}
                  accessibilityState={{ selected }}
                  onPress={() => setTimezone(zone)}
                  style={[styles.zone, { borderColor: theme.primary }, selected && { backgroundColor: theme.primary }]}>
                  <ThemedText type="small" style={{ color: selected ? '#fff' : theme.primary }}>
                    {zone}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}
      {menu ? <Button label="Save service" busy={busy} onPress={save} /> : null}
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
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  choices: { gap: Spacing.two },
  choice: { borderWidth: 2, borderRadius: 12, padding: Spacing.three, gap: 2 },
  venue: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    padding: Spacing.three,
    gap: Spacing.two,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  step: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.4 },
  length: { minWidth: 96, textAlign: 'center' },
  hours: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  dateStep: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  dateText: { flex: 1, textAlign: 'center', fontSize: 16 },
  timeRow: { flexDirection: 'row', gap: Spacing.two },
  grow: { flex: 1 },
  repeatRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  remove: { alignSelf: 'flex-start', paddingVertical: Spacing.one },
  zones: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  often: { flexDirection: 'row', gap: Spacing.two },
  oftenChoice: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.one,
  },
  zone: { minHeight: 36, paddingHorizontal: Spacing.three, borderWidth: 1, borderRadius: 18, justifyContent: 'center' },
});
