import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import { serviceLength } from '@/lib/time';
import type { AvailabilityBlock, ConsultationMenu, ConsultationService, ConsultationVenue } from '@/lib/types';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const hhmm = (time: string) => time.slice(0, 5);
const blockLabel = (block: AvailabilityBlock) =>
  `${DAY_NAMES[block.day_of_week]} ${hhmm(block.start_time)} to ${hhmm(block.end_time)}`;

type Settings = { min_notice_minutes: number; notice_choices: number[]; instant_enabled: boolean };
type Instant = { id: number; public_id: string; title: string | null; price_credits: number; share_url: string };

// Without settings from the server these stand, as on the web: no notice, no Start now.
const DEFAULT_SETTINGS: Settings = {
  min_notice_minutes: 0,
  notice_choices: [0, 15, 30, 60, 120, 240, 720, 1440, 2880],
  instant_enabled: false,
};

/** The web manager's words for each notice choice. */
export function noticeLabel(minutes: number): string {
  if (minutes === 0) return 'No notice, up to the start time';
  if (minutes < 60) return `${minutes} minutes`;
  const hours = minutes / 60;
  if (hours < 24) return hours === 1 ? '1 hour' : `${hours} hours`;
  return hours === 24 ? '1 day' : `${hours / 24} days`;
}

// The web Creator Studio's Consultations tab (ConsultationsManager.vue): the
// services clients book, where in-person clients come, and the weekly hours
// any service can be booked in.
export default function ManageConsultations() {
  const theme = useTheme();
  const [menu, setMenu] = useState<ConsultationMenu | null>(null);
  const [venue, setVenue] = useState<ConsultationVenue | null>(null);
  const [hours, setHours] = useState<AvailabilityBlock[]>([]);
  const [error, setError] = useState('');
  const [address, setAddress] = useState({ area_label: '', address: '', directions: '' });
  const [venueNote, setVenueNote] = useState('');
  const [venueError, setVenueError] = useState('');
  const [savingVenue, setSavingVenue] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [noticeNote, setNoticeNote] = useState('');
  const [noticeError, setNoticeError] = useState('');
  const [instant, setInstant] = useState<Instant | null>(null);
  const [instantError, setInstantError] = useState('');
  const [instantNote, setInstantNote] = useState('');
  const [starting, setStarting] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [menuResponse, venueResponse, hoursResponse] = await Promise.all([
        api.get<{ data: ConsultationMenu }>('/api/v1/consultations/services'),
        api.get<{ data: ConsultationVenue | null }>('/api/v1/consultations/venue'),
        api.get<{ data: AvailabilityBlock[] }>('/api/v1/consultations/availability'),
      ]);
      setMenu(menuResponse.data);
      setVenue(venueResponse.data);
      setAddress({
        area_label: venueResponse.data?.area_label ?? '',
        address: venueResponse.data?.address ?? '',
        directions: venueResponse.data?.directions ?? '',
      });
      setHours(hoursResponse.data ?? []);
      setError('');
    } catch (e) {
      setError(messageOf(e));
    }
    try {
      const response = await api.get<{ data: Partial<Settings> }>('/api/v1/consultations/settings');
      setSettings((current) => ({ ...current, ...response.data }));
    } catch {
      // The defaults stand.
    }
    // CONSULT-19. A session started earlier is still running: show it again.
    try {
      const response = await api.get<{ data: Instant | null }>('/api/v1/consultations/instant');
      setInstant(response.data);
    } catch {
      // Not knowing leaves Start now, which hands back a running session anyway.
    }
  }, []);

  async function saveNotice(minutes: number) {
    const previous = settings.min_notice_minutes;
    setSettings((current) => ({ ...current, min_notice_minutes: minutes }));
    setNoticeNote('');
    setNoticeError('');
    try {
      const response = await api.put<{ data: Partial<Settings> }>('/api/v1/consultations/settings', {
        min_notice_minutes: minutes,
      });
      setSettings((current) => ({ ...current, ...response.data }));
      setNoticeNote('Booking notice saved.');
    } catch (e) {
      setSettings((current) => ({ ...current, min_notice_minutes: previous }));
      setNoticeError(messageOf(e));
    }
  }

  async function startNow(service: ConsultationService) {
    setStarting(service.public_id);
    setInstantError('');
    setInstantNote('');
    try {
      const response = await api.post<{ data: Omit<Instant, 'price_credits'> & { price_credits?: number } }>(
        '/api/v1/consultations/instant',
        { consultation_offering_id: service.public_id },
      );
      setInstant({ ...response.data, price_credits: response.data.price_credits ?? service.price_credits });
    } catch (e) {
      setInstant(null);
      setInstantError(messageOf(e));
    } finally {
      setStarting(null);
    }
  }

  function confirmEnd() {
    if (!instant) return;
    Alert.alert(
      `End ${instant.title ?? 'this session'}?`,
      'The call closes for everyone and the link stops working. Anyone who paid keeps their seat paid for.',
      [
        { text: 'Keep it going', style: 'cancel' },
        { text: 'End session', style: 'destructive', onPress: () => endInstant(instant) },
      ],
    );
  }

  async function endInstant(session: Instant) {
    setInstantError('');
    try {
      await api.post(`/api/v1/consultations/bookings/${session.public_id}/end`);
      setInstant(null);
      setInstantNote('Session ended. You can start a new one.');
    } catch (e) {
      setInstantError(messageOf(e));
    }
  }

  function shareInstant() {
    if (!instant) return;
    Share.share({ message: `Join my ${instant.title ?? 'session'} on Nalar: ${instant.share_url}` }).catch(() => {});
  }

  // Read again on return from adding a service or hours.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  function confirmRemove(service: ConsultationService) {
    Alert.alert(`Remove ${service.title}?`, 'Existing bookings still go ahead.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/api/v1/consultations/services/${service.public_id}`);
            setMenu((current) =>
              current
                ? { ...current, services: current.services.filter((item) => item.public_id !== service.public_id) }
                : current,
            );
          } catch (e) {
            setError(messageOf(e));
          }
        },
      },
    ]);
  }

  async function removeBlock(block: AvailabilityBlock) {
    try {
      await api.delete(`/api/v1/consultations/availability/${block.id}`);
      setHours((current) => current.filter((item) => item.id !== block.id));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function saveVenue() {
    setSavingVenue(true);
    setVenueNote('');
    setVenueError('');
    try {
      const response = await api.put<{ data: ConsultationVenue }>('/api/v1/consultations/venue', address);
      setVenue(response.data);
      setVenueNote('Address saved.');
    } catch (e) {
      setVenueError(e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : messageOf(e));
    } finally {
      setSavingVenue(false);
    }
  }

  // The address section is for editing an address that exists or that a
  // listed service needs; a first address is asked for in the service form.
  const showVenue =
    !!menu?.limits.in_person_enabled &&
    (venue !== null || menu.services.some((service) => service.mode === 'in_person'));

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Consultations', headerBackTitle: 'Studio' }} />

      <ThemedText themeColor="textSecondary">
        List the services clients can book and pay for in credits. A service can be an online video call or an in-person
        appointment at your place.
      </ThemedText>

      {error ? <ErrorText>{error}</ErrorText> : null}
      {!menu && !error ? <ActivityIndicator /> : null}

      {menu ? (
        <>
          <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold">Your services</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Each service has its own length and price. Clients only see the ones listed here.
            </ThemedText>
            {menu.services.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                No services yet. Add one so clients can book you.
              </ThemedText>
            ) : (
              menu.services.map((service) => (
                <View key={service.public_id} style={[styles.row, { borderColor: theme.backgroundElement }]}>
                  <View style={styles.grow}>
                    <ThemedText>{service.title}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {`${service.mode === 'in_person' ? 'In person' : 'Online'} · ${serviceLength(service.duration_minutes)} · ${service.price_credits} credits`}
                    </ThemedText>
                  </View>
                  {settings.instant_enabled && service.mode === 'online' ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Start ${service.title} now`}
                      accessibilityState={{ busy: starting === service.public_id }}
                      disabled={starting !== null}
                      hitSlop={8}
                      onPress={() => startNow(service)}>
                      <ThemedText type="smallBold" style={{ color: theme.primary }}>
                        {starting === service.public_id ? 'Starting…' : 'Start now'}
                      </ThemedText>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${service.title}`}
                    hitSlop={8}
                    onPress={() =>
                      router.push({ pathname: '/consultations/service', params: { id: service.public_id } })
                    }>
                    <ThemedText type="smallBold" style={{ color: theme.primary }}>
                      Edit
                    </ThemedText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${service.title}`}
                    hitSlop={8}
                    onPress={() => confirmRemove(service)}>
                    <ThemedText type="smallBold" style={{ color: theme.danger }}>
                      Remove
                    </ThemedText>
                  </Pressable>
                </View>
              ))
            )}
            <Button label="Add service" onPress={() => router.push('/consultations/service')} />
          </View>

          {instantError ? <ErrorText>{instantError}</ErrorText> : null}
          {instantNote ? <ThemedText type="small">{instantNote}</ThemedText> : null}
          {instant ? (
            <View style={[styles.card, styles.live, { borderColor: theme.primary }]}>
              <ThemedText type="smallBold">{`${instant.title ?? 'Your session'} is live`}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {`Send this link to anyone you want on the call. They pay ${instant.price_credits} credits to join.`}
              </ThemedText>
              <ThemedText type="small" selectable numberOfLines={2}>
                {instant.share_url}
              </ThemedText>
              <Button label="Share link" variant="secondary" onPress={shareInstant} />
              <Button
                label="Open the room"
                onPress={() =>
                  router.push({ pathname: '/consultations/room', params: { booking: String(instant.id) } })
                }
              />
              <Button label="End session" variant="secondary" onPress={confirmEnd} />
            </View>
          ) : null}

          {/* CONSULT-16: how close to the start a client can still book. */}
          <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold">Booking notice</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              How much warning you need before a booked session starts.
            </ThemedText>
            <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel="Booking notice">
              {settings.notice_choices.map((minutes) => {
                const on = settings.min_notice_minutes === minutes;
                return (
                  <Pressable
                    key={minutes}
                    accessibilityRole="radio"
                    accessibilityLabel={noticeLabel(minutes)}
                    accessibilityState={{ checked: on }}
                    onPress={() => !on && saveNotice(minutes)}
                    style={[styles.choice, { borderColor: theme.primary }, on && { backgroundColor: theme.primary }]}>
                    <ThemedText type="small" style={{ color: on ? '#fff' : theme.primary }}>
                      {noticeLabel(minutes)}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            {noticeError ? <ErrorText>{noticeError}</ErrorText> : null}
            {noticeNote ? (
              <ThemedText type="small" themeColor="textSecondary">
                {noticeNote}
              </ThemedText>
            ) : null}
          </View>

          {showVenue ? (
            <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
              <ThemedText type="smallBold">Where clients come to you</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Clients see the area before they book. The full address and directions are only shown to someone with a
                booking.
              </ThemedText>
              <Field
                label="Area or neighbourhood"
                value={address.area_label}
                onChangeText={(area_label) => setAddress((current) => ({ ...current, area_label }))}
                maxLength={120}
                placeholder="e.g. Maseru West"
              />
              <Field
                label="Street address"
                value={address.address}
                onChangeText={(text) => setAddress((current) => ({ ...current, address: text }))}
                maxLength={500}
              />
              <Field
                label="Directions (optional)"
                value={address.directions}
                onChangeText={(directions) => setAddress((current) => ({ ...current, directions }))}
                maxLength={1000}
                placeholder="e.g. Upstairs, next to the pharmacy"
              />
              {venueError ? <ErrorText>{venueError}</ErrorText> : null}
              {venueNote ? (
                <ThemedText type="small" style={{ color: '#047857' }}>
                  {venueNote}
                </ThemedText>
              ) : null}
              <Button label="Save address" variant="secondary" busy={savingVenue} onPress={saveVenue} />
            </View>
          ) : null}

          <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold">Weekly availability</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Clients can book any service that fits inside these weekly blocks.
            </ThemedText>
            {hours.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                No availability set.
              </ThemedText>
            ) : (
              hours.map((block) => (
                <View key={block.id} style={[styles.row, { borderColor: theme.backgroundElement }]}>
                  <View style={styles.grow}>
                    <ThemedText>{blockLabel(block)}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {block.timezone}
                    </ThemedText>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${blockLabel(block)}`}
                    hitSlop={8}
                    onPress={() => removeBlock(block)}>
                    <ThemedText type="smallBold" style={{ color: theme.danger }}>
                      Remove
                    </ThemedText>
                  </Pressable>
                </View>
              ))
            )}
            <Button label="Add availability" variant="secondary" onPress={() => router.push('/consultations/hours')} />
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  live: { borderWidth: 2 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  choice: { borderWidth: 1, borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    borderTopWidth: 1,
  },
  grow: { flex: 1, gap: 2 },
  empty: { paddingVertical: Spacing.three, textAlign: 'center' },
});
