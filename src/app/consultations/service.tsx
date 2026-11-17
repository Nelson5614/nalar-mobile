import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { estimate } from '@/lib/earnings';
import { api } from '@/lib/session';
import { serviceLength } from '@/lib/time';
import type { ConsultationMenu, ConsultationVenue } from '@/lib/types';

type Mode = 'online' | 'in_person';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// The web manager's "Add a service" form. Bookings copy the length, mode and
// price they were made at, so an edit only changes what future clients book.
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

  async function save() {
    if (busy) return;
    setBusy(true);
    setError('');
    setFieldErrors({});
    const payload = {
      title: title.trim(),
      description,
      mode,
      duration_minutes: duration,
      price_credits: Number(price) || 0,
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
});
