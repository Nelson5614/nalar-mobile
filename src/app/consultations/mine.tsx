import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { slotLabel } from '@/app/consultations/book';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, ErrorText, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api, useSession } from '@/lib/session';

type Person = { name: string; profile_photo_url?: string | null } | null;
type Venue = { area_label: string | null; address: string; directions: string | null; maps_url: string };

type Booking = {
  id: number;
  status: string;
  mode?: 'online' | 'in_person';
  scheduled_for: string;
  room_opens_at?: string;
  offering?: { title: string } | null;
  creator?: Person;
  fan?: Person;
  // Only the two who booked see it; a guest who paid through a link does not.
  topic?: string | null;
  venue?: Venue | null;
  is_instant?: boolean;
  guest_count?: number;
  // The host's link for anyone else to pay and join (CONSULT-18).
  share_url?: string | null;
  can_cancel: boolean;
  // The server decides (ConsultationBookingPolicy::joinRoom): a video booking, from shortly before it starts.
  can_join?: boolean;
  can_rate?: boolean;
};
type Bookings = { as_guest: Booking[]; as_host: Booking[] };
type Loaded = { bookings: Bookings } | { error: string };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// The web's labels and colours for a booking's status.
const STATUS: Record<string, { label: string; color: string; background: string }> = {
  scheduled: { label: 'Upcoming', color: '#1d4ed8', background: 'rgba(59,130,246,0.14)' },
  completed: { label: 'Completed', color: '#15803d', background: 'rgba(34,197,94,0.14)' },
  cancelled: { label: 'Cancelled', color: '#6b7280', background: 'rgba(107,114,128,0.14)' },
  no_show: { label: 'Missed', color: '#b45309', background: 'rgba(245,158,11,0.16)' },
};

async function load(): Promise<Loaded> {
  try {
    return { bookings: (await api.get<{ data: Bookings }>('/api/v1/consultations/bookings/mine')).data };
  } catch (e) {
    return { error: messageOf(e) };
  }
}

/** The web's My consultations: what you booked, and the sessions you host. */
export default function MyConsultations() {
  const theme = useTheme();
  const { reload } = useSession();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    load().then((result) => !cancelled && setLoaded(result));

    return () => {
      cancelled = true;
    };
  }, []);

  async function cancel(booking: Booking) {
    setError('');
    try {
      const result = await api.post<{ data: { refunded_credits: number } }>(
        `/api/v1/consultations/bookings/${booking.id}/cancel`,
      );
      const refunded = result.data.refunded_credits;
      setNotice(refunded > 0 ? `Cancelled. ${refunded} credits are back in your balance.` : 'Cancelled.');
      await reload();
      setLoaded(await load());
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function confirmCancel(booking: Booking) {
    Alert.alert('Cancel this booking?', 'Any refund follows the cancellation rules for this session.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Cancel booking', style: 'destructive', onPress: () => cancel(booking) },
    ]);
  }

  function rated(booking: Booking) {
    setNotice('Thanks for the feedback.');
    const done = (b: Booking) => (b === booking ? { ...b, can_rate: false } : b);
    setLoaded((current) =>
      current && 'bookings' in current
        ? { bookings: { as_guest: current.bookings.as_guest.map(done), as_host: current.bookings.as_host.map(done) } }
        : current,
    );
  }

  const bookings = loaded && 'bookings' in loaded ? loaded.bookings : null;

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'My consultations', headerBackTitle: 'Back' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}>
        {notice ? <ThemedText>{notice}</ThemedText> : null}
        {error ? <ErrorText>{error}</ErrorText> : null}
        {!loaded ? (
          <ActivityIndicator />
        ) : 'error' in loaded ? (
          <ErrorText>{loaded.error}</ErrorText>
        ) : bookings && bookings.as_guest.length + bookings.as_host.length === 0 ? (
          <ThemedText themeColor="textSecondary">
            No consultations yet. Open a creator’s profile and tap Book a consultation.
          </ThemedText>
        ) : bookings ? (
          <>
            <ThemedText type="smallBold" themeColor="textSecondary" accessibilityRole="header">
              Booked by you
            </ThemedText>
            {bookings.as_guest.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                You haven’t booked any consultations yet.
              </ThemedText>
            ) : (
              bookings.as_guest.map((booking) => (
                <BookingCard key={`g${booking.id}`} booking={booking} onCancel={confirmCancel} onRated={rated} />
              ))
            )}
            {bookings.as_host.length > 0 ? (
              <>
                <ThemedText type="smallBold" themeColor="textSecondary" accessibilityRole="header">
                  Sessions you host
                </ThemedText>
                {bookings.as_host.map((booking) => (
                  <BookingCard key={`h${booking.id}`} booking={booking} host onCancel={confirmCancel} onRated={rated} />
                ))}
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function BookingCard({
  booking,
  host = false,
  onCancel,
  onRated,
}: {
  booking: Booking;
  host?: boolean;
  onCancel: (booking: Booking) => void;
  onRated: (booking: Booking) => void;
}) {
  const theme = useTheme();
  const other = host ? booking.fan : booking.creator;
  const inPerson = booking.mode === 'in_person';
  const scheduled = booking.status === 'scheduled';
  const status = STATUS[booking.status] ?? { label: booking.status, color: '#6b7280', background: 'transparent' };
  const who =
    host && booking.is_instant ? 'Instant session' : `with ${other?.name ?? (host ? 'a client' : 'a creator')}`;
  // Read once, when the card first shows; the list is read again on each visit.
  const [now] = useState(() => Date.now());
  const opensLater =
    scheduled && !inPerson && !booking.can_join && booking.room_opens_at
      ? new Date(booking.room_opens_at).getTime() > now
      : false;
  const topicHeading = host
    ? inPerson
      ? 'What they would like done'
      : 'What they want to consult about'
    : inPerson
      ? 'What you asked for'
      : 'Topic';
  const venue = !host && inPerson ? booking.venue : null;

  function shareLink() {
    if (!booking.share_url) return;
    Share.share({
      message: `Join my ${booking.offering?.title ?? 'consultation'} on Nalar: ${booking.share_url}`,
    }).catch(() => {});
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.cardHead}>
        {other ? <Avatar uri={other.profile_photo_url} name={other.name} size={40} /> : null}
        <View style={styles.cardTitle}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {booking.offering?.title ?? 'Consultation'}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {`${who} · ${slotLabel(booking.scheduled_for)}`}
          </ThemedText>
          {host && booking.guest_count ? (
            <ThemedText type="small" themeColor="textSecondary">
              {booking.guest_count === 1
                ? '1 person joined through your link'
                : `${booking.guest_count} people joined through your link`}
            </ThemedText>
          ) : null}
        </View>
        <View style={[styles.badge, { backgroundColor: status.background }]}>
          <ThemedText type="small" style={{ color: status.color }}>
            {status.label}
          </ThemedText>
        </View>
      </View>

      {booking.topic ? (
        <View style={[styles.box, { backgroundColor: theme.background }]}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            {topicHeading}
          </ThemedText>
          <ThemedText type="small">{booking.topic}</ThemedText>
        </View>
      ) : null}

      {venue ? (
        <View style={[styles.box, styles.venue]}>
          <ThemedText type="smallBold" style={styles.venueLabel}>
            Where to go
          </ThemedText>
          <ThemedText type="smallBold">{venue.address}</ThemedText>
          {venue.directions ? <ThemedText type="small">{venue.directions}</ThemedText> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Get directions"
            hitSlop={8}
            onPress={() => Linking.openURL(venue.maps_url).catch(() => {})}
            style={({ pressed }) => pressed && { opacity: 0.6 }}>
            <ThemedText type="smallBold" style={{ color: theme.primary }}>
              Get directions
            </ThemedText>
          </Pressable>
        </View>
      ) : null}

      {scheduled && inPerson ? (
        <ThemedText type="small" themeColor="textSecondary">
          {host ? 'In person at your place' : 'In person. Please arrive a few minutes early.'}
        </ThemedText>
      ) : opensLater && booking.room_opens_at ? (
        <ThemedText type="small" themeColor="textSecondary">
          {`Opens ${slotLabel(booking.room_opens_at)}`}
        </ThemedText>
      ) : null}

      {booking.can_join ? (
        <Button
          label={host ? 'Start' : 'Join'}
          onPress={() => router.push({ pathname: '/consultations/room', params: { booking: String(booking.id) } })}
        />
      ) : null}
      {host && booking.share_url ? <Button label="Share link" variant="secondary" onPress={shareLink} /> : null}
      {booking.can_cancel ? (
        <Button label="Cancel booking" variant="secondary" onPress={() => onCancel(booking)} />
      ) : null}

      {booking.can_rate ? <Rating booking={booking} onRated={() => onRated(booking)} /> : null}
    </View>
  );
}

/** CONSULT-13: one to five, and a few words if they like. */
function Rating({ booking, onRated }: { booking: Booking; onRated: () => void }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (!value || saving) return;
    setSaving(true);
    setError('');
    try {
      await api.post(`/api/v1/consultations/bookings/${booking.id}/rating`, {
        rating: value,
        comment: comment.trim() || null,
      });
      onRated();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={[styles.box, { backgroundColor: theme.background }]}>
      <ThemedText type="smallBold">How was this session?</ThemedText>
      {!open ? (
        <Button label="Leave a rating" variant="secondary" onPress={() => setOpen(true)} />
      ) : (
        <>
          <View style={styles.stars} accessibilityRole="radiogroup" accessibilityLabel="Rating out of five">
            {[1, 2, 3, 4, 5].map((n) => {
              const on = value >= n;
              return (
                <Pressable
                  key={n}
                  accessibilityRole="radio"
                  accessibilityLabel={`${n} out of 5`}
                  accessibilityState={{ checked: value === n }}
                  onPress={() => setValue(n)}
                  style={[styles.star, { borderColor: theme.primary }, on && { backgroundColor: theme.primary }]}>
                  <ThemedText type="smallBold" style={on ? styles.onPrimary : { color: theme.primary }}>
                    {String(n)}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
          <Field
            label="Anything you’d like to add? (optional)"
            value={comment}
            onChangeText={setComment}
            multiline
            maxLength={1000}
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button label="Submit rating" busy={saving} disabled={!value || saving} onPress={submit} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.three },
  card: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  cardTitle: { flex: 1, gap: 2 },
  badge: { borderRadius: 999, paddingHorizontal: Spacing.two, paddingVertical: 2 },
  box: { borderRadius: 10, padding: Spacing.two, gap: Spacing.one },
  venue: { backgroundColor: 'rgba(245,158,11,0.12)' },
  venueLabel: { color: '#b45309' },
  stars: { flexDirection: 'row', gap: Spacing.two },
  star: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onPrimary: { color: '#fff' },
});
