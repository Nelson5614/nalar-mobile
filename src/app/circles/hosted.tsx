import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { circleMeta } from '@/lib/circles';
import { api } from '@/lib/session';
import type { CircleSession, HostedCircle } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const STATUS: Record<string, { label: string; color: string; background: string }> = {
  scheduled: { label: 'Scheduled', color: '#A16207', background: '#FEF9C3' },
  live: { label: 'Live', color: '#B91C1C', background: '#FEE2E2' },
  ended: { label: 'Ended', color: '#6B7280', background: '#F3F4F6' },
  cancelled: { label: 'Cancelled', color: '#6B7280', background: '#F3F4F6' },
};
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

// The web Studio's manage modal for one circle: its sessions, its details,
// and deleting it. Go live opens the session's room in the app.
export default function HostedCircleScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [circle, setCircle] = useState<HostedCircle | null>(null);
  const [sessions, setSessions] = useState<CircleSession[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      Promise.all([
        api.get<{ circle: HostedCircle }>(`/api/v1/circles/${id}`),
        api.get<{ data: CircleSession[] }>(`/api/v1/circles/${id}/sessions`),
      ])
        .then(([circleResponse, sessionsResponse]) => {
          if (cancelled) return;
          setCircle(circleResponse.circle);
          setSessions(sessionsResponse.data ?? []);
          setError('');
        })
        .catch((e) => !cancelled && setError(messageOf(e)));

      return () => {
        cancelled = true;
      };
    }, [id]),
  );

  function confirmCancel(session: CircleSession) {
    Alert.alert(`Cancel ${session.title}?`, 'Members will see it was cancelled. This cannot be undone.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel session',
        style: 'destructive',
        onPress: async () => {
          setBusyId(session.id);
          try {
            await api.delete(`/api/v1/circle-sessions/${session.id}`);
            setSessions((current) =>
              (current ?? []).map((item) => (item.id === session.id ? { ...item, status: 'cancelled' } : item)),
            );
          } catch (e) {
            setError(messageOf(e));
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  }

  async function end(session: CircleSession) {
    setBusyId(session.id);
    try {
      const response = await api.post<{ session: CircleSession }>(`/api/v1/circle-sessions/${session.id}/end`);
      setSessions((current) => (current ?? []).map((item) => (item.id === session.id ? response.session : item)));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusyId(null);
    }
  }

  function confirmDelete() {
    Alert.alert(
      'Delete this circle',
      'This will permanently delete the circle and cancel all memberships. This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete permanently',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.delete(`/api/v1/circles/${id}`);
              router.back();
            } catch (e) {
              setError(messageOf(e));
            }
          },
        },
      ],
    );
  }

  const link = (label: string, onPress: () => void, color: string = theme.primary) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      disabled={busyId !== null}>
      <ThemedText type="smallBold" style={{ color }}>
        {label.split(' ')[0]}
      </ThemedText>
    </Pressable>
  );

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: circle?.title ?? 'Circle', headerBackTitle: 'Circles' }} />

      {error ? <ErrorText>{error}</ErrorText> : null}
      {!circle && !error ? <ActivityIndicator /> : null}

      {circle ? (
        <>
          <ThemedText themeColor="textSecondary">{circleMeta(circle)}</ThemedText>

          <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold">Sessions</ThemedText>
            {sessions?.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                No sessions scheduled yet.
              </ThemedText>
            ) : null}
            {sessions?.map((session) => {
              const status = STATUS[session.status] ?? STATUS.ended;

              return (
                <View key={session.id} style={[styles.session, { borderColor: theme.backgroundElement }]}>
                  <View style={styles.sessionTop}>
                    <View style={styles.grow}>
                      <ThemedText>{session.title}</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {`${when(session.scheduled_for)} · ${session.duration_minutes} min`}
                      </ThemedText>
                    </View>
                    <View style={[styles.tag, { backgroundColor: status.background }]}>
                      <ThemedText type="small" style={{ color: status.color }}>
                        {status.label}
                      </ThemedText>
                    </View>
                  </View>
                  {session.status === 'scheduled' ? (
                    <View style={styles.actions}>
                      {link(`Edit ${session.title}`, () =>
                        router.push({
                          pathname: '/circles/session',
                          params: { circle: String(circle.id), id: String(session.id) },
                        }),
                      )}
                      {link(`Cancel ${session.title}`, () => confirmCancel(session), theme.danger)}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Go live with ${session.title}`}
                        hitSlop={8}
                        disabled={busyId !== null}
                        onPress={() =>
                          router.push({
                            pathname: '/circle/live',
                            params: { session: String(session.id), title: session.title, host: '1', start: '1' },
                          })
                        }>
                        <ThemedText type="smallBold" style={{ color: theme.primary }}>
                          Go live
                        </ThemedText>
                      </Pressable>
                    </View>
                  ) : session.status === 'live' ? (
                    <View style={styles.actions}>
                      {link(`Rejoin ${session.title}`, () =>
                        router.push({
                          pathname: '/circle/live',
                          params: { session: String(session.id), title: session.title, host: '1' },
                        }),
                      )}
                      {link(`End ${session.title}`, () => end(session), theme.danger)}
                    </View>
                  ) : null}
                </View>
              );
            })}
            <Button
              label="Schedule a session"
              onPress={() => router.push({ pathname: '/circles/session', params: { circle: String(circle.id) } })}
            />
          </View>

          <Button
            label="Open group chat"
            variant="secondary"
            onPress={() =>
              router.push({ pathname: '/circle/chat', params: { id: String(circle.id), title: circle.title } })
            }
          />
          <Button
            label="Edit details"
            variant="secondary"
            onPress={() => router.push({ pathname: '/circles/edit', params: { id: String(circle.id) } })}
          />

          <View style={styles.danger}>
            <ThemedText type="smallBold" style={{ color: '#991B1B' }}>
              Danger zone
            </ThemedText>
            <ThemedText type="small" style={{ color: '#B91C1C' }}>
              Deleting a circle cancels all its memberships.
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete circle"
              onPress={confirmDelete}
              style={styles.deleteButton}>
              <ThemedText type="smallBold" style={{ color: '#fff' }}>
                Delete circle
              </ThemedText>
            </Pressable>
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
  empty: { paddingVertical: Spacing.three, textAlign: 'center' },
  session: { borderTopWidth: 1, paddingTop: Spacing.two, gap: Spacing.two },
  sessionTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  grow: { flex: 1, gap: 2 },
  tag: { borderRadius: 999, paddingHorizontal: Spacing.two, paddingVertical: 2 },
  actions: { flexDirection: 'row', gap: Spacing.four, flexWrap: 'wrap', paddingBottom: Spacing.one },
  danger: {
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  deleteButton: {
    backgroundColor: '#DC2626',
    borderRadius: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
