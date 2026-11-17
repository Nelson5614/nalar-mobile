import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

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
  }, []);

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
