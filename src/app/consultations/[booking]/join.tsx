import { router, Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { slotLabel } from '@/app/consultations/book';
import { formatDuration } from '@/app/consultations/[creator]';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { PLATFORM } from '@/lib/config';
import { api, useSession } from '@/lib/session';

type State = 'pay' | 'open' | 'waiting' | 'ended';
type Page = {
  state: State;
  balance: number | null;
  session: {
    public_id: string;
    title: string | null;
    description: string | null;
    is_instant: boolean;
    scheduled_for: string;
    room_opens_at: string;
    duration_minutes: number;
    price_credits: number;
    creator: { name: string; profile_photo_url: string | null } | null;
  };
};

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/**
 * CONSULT-18. Where a creator's shared session link lands (the web's
 * Consultations/Join, at the same path): what the session is, what it costs,
 * and one button to pay and join. Paying is the web's own endpoint, so the
 * server keeps the charge, the split and the seat cap.
 */
export default function JoinSession() {
  const { booking } = useLocalSearchParams<{ booking: string }>();
  const theme = useTheme();
  const { launch, reload } = useSession();
  const signedIn = launch?.route === 'home' ? launch : null;
  const topUpUrl = signedIn?.config.top_up?.link_enabled?.[PLATFORM] ? signedIn.config.top_up.url : undefined;

  const [page, setPage] = useState<Page | null>(null);
  const [problem, setProblem] = useState('');
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: Page }>(`/api/v1/consultations/bookings/${booking}/join`)
      .then((response) => !cancelled && setPage(response.data))
      .catch((e) => !cancelled && setProblem(messageOf(e)));

    return () => {
      cancelled = true;
    };
  }, [booking]);

  const toRoom = () => router.replace({ pathname: '/consultations/room', params: { booking: String(booking) } });

  async function pay() {
    if (!page || paying) return;
    setPaying(true);
    setError('');
    try {
      const response = await api.post<{ data: { can_join: boolean; room_opens_at?: string } }>(
        `/api/v1/consultations/bookings/${booking}/join`,
      );
      await reload();
      if (response.data.can_join) {
        toRoom();
        return;
      }
      setPage({
        ...page,
        state: 'waiting',
        session: { ...page.session, room_opens_at: response.data.room_opens_at ?? page.session.room_opens_at },
      });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setPaying(false);
    }
  }

  const title = page?.session.title ?? 'Consultation';

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title, headerBackTitle: 'Back' }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        {problem ? (
          <ErrorText>{problem}</ErrorText>
        ) : !page ? (
          <ActivityIndicator />
        ) : (
          <Details page={page} title={title} />
        )}

        {page?.state === 'pay' ? (
          <>
            {error ? <ErrorText>{error}</ErrorText> : null}
            {(page.balance ?? 0) >= page.session.price_credits ? (
              <Button label={`Pay ${page.session.price_credits} credits and join`} busy={paying} onPress={pay} />
            ) : (
              <View style={[styles.box, styles.warn]}>
                <ThemedText type="smallBold">You don’t have enough credits.</ThemedText>
                <ThemedText type="small">
                  {`You need ${page.session.price_credits} credits but have ${page.balance ?? 0}.`}
                </ThemedText>
                {topUpUrl ? <Button label="Buy credits" onPress={() => WebBrowser.openBrowserAsync(topUpUrl)} /> : null}
                <ThemedText type="small" themeColor="textSecondary">
                  Then open this link again to join.
                </ThemedText>
              </View>
            )}
            <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
              Calls are not recorded.
            </ThemedText>
          </>
        ) : page?.state === 'open' ? (
          <Button label="Join consultation" onPress={toRoom} />
        ) : page?.state === 'waiting' ? (
          <View style={[styles.box, styles.good]}>
            <ThemedText type="smallBold">{`You’re in. The room opens ${slotLabel(page.session.room_opens_at)}.`}</ThemedText>
            <ThemedText type="small">Open this link again then, or find it under My consultations.</ThemedText>
          </View>
        ) : page?.state === 'ended' ? (
          <View style={[styles.box, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold">This session has ended</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {`Ask ${page.session.creator?.name ?? 'the creator'} for another time.`}
            </ThemedText>
          </View>
        ) : null}

        {page ? (
          <Button label="My consultations" variant="secondary" onPress={() => router.replace('/consultations/mine')} />
        ) : null}
      </ScrollView>
    </View>
  );
}

function Details({ page, title }: { page: Page; title: string }) {
  const theme = useTheme();
  const { session } = page;
  const creator = session.creator?.name ?? 'the creator';
  const pay = page.state === 'pay';
  const balance = page.balance ?? 0;

  return (
    <>
      <View style={styles.head}>
        <Avatar uri={session.creator?.profile_photo_url} name={creator} size={64} />
        <ThemedText type="subtitle" style={styles.center}>
          {title}
        </ThemedText>
        <ThemedText themeColor="textSecondary">{`Video call with ${creator}`}</ThemedText>
        {session.description ? (
          <ThemedText type="small" style={styles.center}>
            {session.description}
          </ThemedText>
        ) : null}
      </View>

      <View style={[styles.box, { backgroundColor: theme.backgroundElement }]}>
        <Row label="When" value={session.is_instant ? 'Happening now' : slotLabel(session.scheduled_for)} />
        <Row label="Length" value={formatDuration(session.duration_minutes)} />
        {pay ? (
          <>
            <Row label="Cost" value={`${session.price_credits} credits`} />
            <Row label="Your balance" value={`${balance} credits`} />
            {balance >= session.price_credits ? (
              <Row label="Balance after" value={`${balance - session.price_credits} credits`} />
            ) : null}
          </>
        ) : null}
      </View>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="smallBold">{value}</ThemedText>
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
  head: { alignItems: 'center', gap: Spacing.two },
  center: { textAlign: 'center' },
  box: { borderRadius: 12, padding: Spacing.three, gap: Spacing.one },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.three },
  warn: { backgroundColor: 'rgba(245,158,11,0.14)' },
  good: { backgroundColor: 'rgba(34,197,94,0.14)' },
});
