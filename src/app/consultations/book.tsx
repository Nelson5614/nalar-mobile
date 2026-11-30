import { router, Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatDuration } from '@/app/consultations/[creator]';
import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { PLATFORM } from '@/lib/config';
import { api, useSession } from '@/lib/session';

// The server's own floor for the topic, so the button never offers a booking
// it will refuse.
const MIN_TOPIC = 10;
// The server's words for a time someone else took first (ConsultationBookingService).
const TAKEN = /no longer available/i;

type Slots = { slots: string[] } | { error: string };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

export const slotLabel = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

// Slots come every few minutes for weeks ahead, so the screen shows one day's
// times at a time instead of hundreds of buttons.
const dayKey = (iso: string) => new Date(iso).toDateString();
const daysOf = (slots: string[]) => [...new Set(slots.map(dayKey))];
const dayLabel = (key: string) =>
  new Date(key).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

// Times sit in equal columns so the grid lines up on any screen: three on a
// phone, more on a tablet, each wide enough for "12:45 PM".
const MIN_TIME_WIDTH = 96;
const timeColumns = (screenWidth: number) => {
  const inner = Math.min(screenWidth, MaxContentWidth) - Spacing.three * 2;
  const columns = Math.max(3, Math.floor((inner + Spacing.two) / (MIN_TIME_WIDTH + Spacing.two)));
  return { columns, width: (inner - Spacing.two * (columns - 1)) / columns };
};

export default function BookConsultation() {
  const { offering, title, price, creator, mode, duration, area } = useLocalSearchParams<{
    offering: string;
    title: string;
    price: string;
    creator: string;
    mode?: string;
    duration?: string;
    area?: string;
  }>();
  const inPerson = mode === 'in_person';
  const modeSummary = inPerson ? (area ? `In person, ${area}` : 'In person') : 'Online video call';
  const theme = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const timeWidth = timeColumns(screenWidth).width;
  const { launch, reload } = useSession();
  const signedIn = launch?.route === 'home' ? launch : null;
  const balance = signedIn?.me.credit_balance ?? 0;
  const topUpUrl = signedIn?.config.top_up?.link_enabled?.[PLATFORM] ? signedIn.config.top_up.url : undefined;
  const credits = Number(price);
  const shortBy = credits - balance;

  const [slots, setSlots] = useState<Slots | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  // Times refused as taken stay off the list even if a read still has them.
  const [taken, setTaken] = useState<string[]>([]);
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: string[] }>(`/api/v1/consultations/offerings/${offering}/slots`)
      .then((response) => !cancelled && setSlots({ slots: response.data }))
      .catch((e) => !cancelled && setSlots({ error: messageOf(e) }));

    return () => {
      cancelled = true;
    };
  }, [offering, reads]);

  const open = slots && 'slots' in slots ? { slots: slots.slots.filter((slot) => !taken.includes(slot)) } : slots;

  // The server is the authority on price, balance and whether the time is still
  // free; a refusal from it is shown as is.
  async function book() {
    if (!picked) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/api/v1/consultations/bookings', {
        consultation_offering_id: Number(offering),
        scheduled_for: picked,
        topic: topic.trim(),
      });
      await reload();
      router.replace('/consultations/mine');
    } catch (e) {
      setConfirming(false);
      const message = messageOf(e);
      if (TAKEN.test(message)) {
        setTaken((current) => [...current, picked]);
        setPicked(null);
        setError('Someone just took that time. Please pick another.');
        setReads((n) => n + 1);
      } else {
        setError(message);
        // A refusal over credits means the balance shown was out of date.
        await reload();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Book', headerBackTitle: 'Back' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}>
        <ThemedText type="subtitle">{title}</ThemedText>
        <ThemedText themeColor="textSecondary">{`With ${creator} · ${credits} credits`}</ThemedText>

        <ThemedText type="smallBold">Pick a time</ThemedText>
        {!open ? (
          <ActivityIndicator />
        ) : 'error' in open ? (
          <ErrorText>{open.error}</ErrorText>
        ) : open.slots.length === 0 ? (
          <ThemedText themeColor="textSecondary">No open times in the next few weeks.</ThemedText>
        ) : (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.dayStrip}
              contentContainerStyle={styles.days}>
              {daysOf(open.slots).map((key) => {
                const selected = key === (day ?? daysOf(open.slots)[0]);
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityLabel={dayLabel(key)}
                    accessibilityState={{ selected }}
                    onPress={() => setDay(key)}
                    style={[
                      styles.slot,
                      { borderColor: theme.primary },
                      selected && { backgroundColor: theme.primary },
                    ]}>
                    <ThemedText type="small" style={selected ? styles.selectedText : undefined}>
                      {dayLabel(key)}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={styles.slots}>
              {open.slots
                .filter((slot) => dayKey(slot) === (day ?? daysOf(open.slots)[0]))
                .map((slot) => {
                  const selected = picked === slot;
                  return (
                    <Pressable
                      key={slot}
                      accessibilityRole="radio"
                      accessibilityLabel={slotLabel(slot)}
                      accessibilityState={{ checked: selected }}
                      onPress={() => setPicked(slot)}
                      style={[
                        styles.slot,
                        styles.time,
                        { width: timeWidth, borderColor: theme.primary },
                        selected && { backgroundColor: theme.primary },
                      ]}>
                      <ThemedText type="small" numberOfLines={1} style={selected ? styles.selectedText : undefined}>
                        {timeLabel(slot)}
                      </ThemedText>
                    </Pressable>
                  );
                })}
            </View>
          </>
        )}

        <Field
          label={inPerson ? 'What would you like done?' : 'What would you like to consult about?'}
          value={topic}
          onChangeText={setTopic}
          multiline
          maxLength={2000}
          placeholder={`Share details so ${creator} can be ready for you.`}
        />

        {shortBy > 0 ? (
          <>
            <ThemedText themeColor="textSecondary">{`You need ${shortBy} more credits to book this.`}</ThemedText>
            {topUpUrl ? <Button label="Buy credits" onPress={() => WebBrowser.openBrowserAsync(topUpUrl)} /> : null}
          </>
        ) : (
          <Button
            label={`Book for ${credits} credits`}
            busy={busy}
            disabled={!picked || topic.trim().length < MIN_TOPIC}
            onPress={() => {
              setError('');
              setConfirming(true);
            }}
          />
        )}
        {error ? <ErrorText>{error}</ErrorText> : null}
      </ScrollView>

      {/* The web's confirm step: what it costs, what you have, and what is left. */}
      <Modal visible={confirming} transparent animationType="slide" onRequestClose={() => setConfirming(false)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.backdrop}
          onPress={() => setConfirming(false)}
        />
        <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: theme.background }]}>
          <ThemedText type="subtitle">Confirm your booking</ThemedText>
          <ThemedText themeColor="textSecondary">{`${title} with ${creator}`}</ThemedText>
          {picked ? <ThemedText type="smallBold">{slotLabel(picked)}</ThemedText> : null}
          <ThemedText type="small" themeColor="textSecondary">
            {duration ? `${modeSummary}, ${formatDuration(Number(duration))}` : modeSummary}
          </ThemedText>
          {inPerson ? (
            <ThemedText type="small" themeColor="textSecondary">
              You will see the full address in your bookings as soon as you pay.
            </ThemedText>
          ) : null}
          <View style={[styles.sums, { backgroundColor: theme.backgroundElement }]}>
            <Sum label="Cost" value={`${credits} credits`} />
            <Sum label="Your balance" value={`${balance} credits`} />
            <Sum label="Balance after" value={`${balance - credits} credits`} strong />
          </View>
          <Button label={`Confirm and pay ${credits} credits`} busy={busy} onPress={book} />
          <Button label="Go back" variant="secondary" onPress={() => setConfirming(false)} />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

function Sum({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.sum}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type={strong ? 'smallBold' : 'small'}>{value}</ThemedText>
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
  // The strip runs to the screen edges so a cut-off chip reads as "scroll for more".
  dayStrip: { marginHorizontal: -Spacing.three },
  days: { gap: Spacing.two, paddingHorizontal: Spacing.three },
  time: { paddingHorizontal: 0, alignItems: 'center' },
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  slot: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    minHeight: 44,
    justifyContent: 'center',
  },
  selectedText: { color: '#fff' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  sums: { borderRadius: 10, padding: Spacing.three, gap: Spacing.one, marginVertical: Spacing.two },
  sum: { flexDirection: 'row', justifyContent: 'space-between' },
});
