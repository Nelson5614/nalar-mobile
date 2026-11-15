import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import type { SupportTicket } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const fetchTickets = () => api.get<{ data: SupportTicket[] }>('/api/v1/support');

export default function Support() {
  const theme = useTheme();
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const apply = useCallback((response: { data: SupportTicket[] }) => {
    setTickets(response.data);
    setError('');
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchTickets()
      .then((response) => !cancelled && apply(response))
      .catch((e) => !cancelled && setError(messageOf(e)));

    return () => {
      cancelled = true;
    };
  }, [apply]);

  async function refresh() {
    setRefreshing(true);
    await fetchTickets()
      .then(apply)
      .catch((e) => setError(messageOf(e)));
    setRefreshing(false);
  }

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Help & support', headerBackTitle: 'Back' }} />
      <FlatList
        data={tickets ?? []}
        keyExtractor={(ticket) => ticket.public_id}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <ThemedText themeColor="textSecondary">
              Tell us what went wrong and our team will reply here and by email.
            </ThemedText>
            <Button label="Open a ticket" onPress={() => router.push('/support/new')} />
            <Button label="Send quick feedback" variant="secondary" onPress={() => router.push('/support/feedback')} />
            <ThemedText type="smallBold">Your tickets</ThemedText>
            {error ? <ErrorText>{error}</ErrorText> : null}
            {tickets === null && !error ? <ActivityIndicator /> : null}
          </View>
        }
        ListEmptyComponent={
          tickets === null ? undefined : (
            <ThemedText themeColor="textSecondary">You haven’t opened any tickets.</ThemedText>
          )
        }
        renderItem={({ item }) => <Ticket ticket={item} />}
      />
    </View>
  );
}

function Ticket({ ticket }: { ticket: SupportTicket }) {
  const theme = useTheme();

  return (
    <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
      <View style={styles.titleRow}>
        <ThemedText type="smallBold" style={styles.title}>
          {ticket.reason}
        </ThemedText>
        <View style={[styles.status, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="small">{ticket.status}</ThemedText>
        </View>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {[ticket.public_id, ticket.type, ticket.created_at].filter(Boolean).join(' · ')}
      </ThemedText>
      {ticket.messages.map((message) => (
        <View key={message.id} style={[styles.message, { borderColor: theme.primary }]}>
          <ThemedText type="small" themeColor="textSecondary">
            {[message.author, message.created_at].filter(Boolean).join(' · ')}
          </ThemedText>
          <ThemedText type="small">{message.body}</ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  header: { gap: Spacing.three },
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  title: { flex: 1 },
  status: { borderRadius: 10, paddingHorizontal: Spacing.two, paddingVertical: Spacing.half },
  message: { borderLeftWidth: 3, paddingLeft: Spacing.two, gap: Spacing.half },
});
