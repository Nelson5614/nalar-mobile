import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { slotLabel } from '@/app/consultations/book';
import { useCall } from '@/components/call';
import { RoomMessage } from '@/components/live-room';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

type Room = {
  token: string;
  livekit_host: string;
  is_host: boolean;
  title: string | null;
  scheduled_for?: string;
  duration_minutes?: number;
  // Only for the two who booked; a guest who paid through a link gets none.
  topic?: string | null;
  with: { name: string | null; profile_photo_url?: string | null };
};

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/**
 * A video consultation, for the creator and the fan alike, as the web's
 * Consultations/Room.vue: a lobby first, then the call, and after leaving a
 * way back in while the session runs. The server decides when the room is
 * open and says why when it is not.
 */
export default function ConsultationRoom() {
  const { booking } = useLocalSearchParams<{ booking: string }>();
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState('');
  const [stage, setStage] = useState<'lobby' | 'call' | 'left'>('lobby');
  const call = useCall();
  const callKey = `consultation-${booking}`;
  const inThisCall = call.active?.key === callKey;

  const fetchRoom = useCallback(
    () => api.get<{ data: Room }>(`/api/v1/consultations/bookings/${booking}/room`).then((r) => r.data),
    [booking],
  );

  useEffect(() => {
    let cancelled = false;
    fetchRoom()
      .then((data) => !cancelled && setRoom(data))
      .catch((e) => !cancelled && setError(messageOf(e)));

    return () => {
      cancelled = true;
    };
  }, [fetchRoom]);

  // The call itself is held at the app's root (components/call), so it keeps
  // going in a small window while the person uses the rest of the app.
  function join(pass: Room) {
    call.start({
      key: callKey,
      serverUrl: pass.livekit_host,
      token: pass.token,
      title: pass.title ?? 'Consultation',
      subtitle: pass.with.name ? `with ${pass.with.name}` : undefined,
      onEnd: () => setStage('left'),
    });
    setStage('call');
  }

  // A fresh pass on the way back in: the first may be close to running out.
  async function rejoin() {
    try {
      const pass = await fetchRoom();
      setRoom(pass);
      join(pass);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const toList = () => router.replace('/consultations/mine');

  if (error) {
    return (
      <View style={styles.dark}>
        <Stack.Screen options={{ headerShown: false }} />
        <RoomMessage message={error} onBack={() => router.back()} />
      </View>
    );
  }

  if (!room) {
    return (
      <View style={styles.dark}>
        <Stack.Screen options={{ headerShown: false }} />
        <ActivityIndicator color="#fff" style={styles.dark} />
      </View>
    );
  }

  return (
    <Lobby
      room={room}
      left={stage === 'left' && !inThisCall}
      inCall={inThisCall}
      onJoin={() => (inThisCall ? call.expand() : join(room))}
      onRejoin={rejoin}
      onList={toList}
    />
  );
}

function Lobby({
  room,
  left,
  inCall,
  onJoin,
  onRejoin,
  onList,
}: {
  room: Room;
  left: boolean;
  // Under a call that has been shrunk to its floating window.
  inCall: boolean;
  onJoin: () => void;
  onRejoin: () => void;
  onList: () => void;
}) {
  const theme = useTheme();
  const title = room.title ?? 'Consultation';
  const other = room.with.name ?? (room.is_host ? 'your guest' : 'your host');

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title, headerBackTitle: 'Back' }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        {left ? (
          <View style={styles.centered}>
            <ThemedText type="subtitle" style={styles.center}>
              You’ve left the consultation
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.center}>
              You can rejoin while the session is still active.
            </ThemedText>
            <Button label="Rejoin" onPress={onRejoin} />
            <Button label="My consultations" variant="secondary" onPress={onList} />
          </View>
        ) : (
          <>
            <View style={[styles.hero, { backgroundColor: theme.primary }]}>
              <Avatar uri={room.with.profile_photo_url} name={other} size={80} />
              <ThemedText type="subtitle" style={[styles.onPrimary, styles.center]}>
                {title}
              </ThemedText>
              <ThemedText style={[styles.onPrimary, styles.center]}>{`with ${other}`}</ThemedText>
            </View>

            {room.scheduled_for ? <ThemedText>{slotLabel(room.scheduled_for)}</ThemedText> : null}
            <ThemedText themeColor="textSecondary">{`${room.duration_minutes ?? 30}-minute session`}</ThemedText>

            {room.topic ? (
              <View style={[styles.topic, { backgroundColor: theme.backgroundElement }]}>
                <ThemedText type="smallBold" themeColor="textSecondary">
                  {room.is_host ? 'What your guest wants to consult about' : 'Your topic'}
                </ThemedText>
                <ThemedText>{room.topic}</ThemedText>
              </View>
            ) : null}

            <Button label={inCall ? 'Return to call' : 'Join consultation'} onPress={onJoin} />
            <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
              {inCall
                ? 'Your call is still running in the small window.'
                : 'You’ll be asked to allow camera and microphone access.'}
            </ThemedText>
            <Button label="My consultations" variant="secondary" onPress={onList} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dark: { flex: 1, backgroundColor: '#000' },
  content: { padding: Spacing.three, gap: Spacing.three },
  centered: { gap: Spacing.three, paddingTop: Spacing.five },
  center: { textAlign: 'center' },
  hero: { borderRadius: 16, padding: Spacing.four, alignItems: 'center', gap: Spacing.two },
  onPrimary: { color: '#fff' },
  topic: { borderRadius: 10, padding: Spacing.three, gap: Spacing.one },
});
