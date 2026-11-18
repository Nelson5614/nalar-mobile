import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { LiveRoom, RoomMessage } from '@/components/live-room';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

type Room = { token: string; livekit_host: string };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/**
 * A circle's live session. The host starts it (or comes back to it); a member
 * is counted in, then gets a token. Same endpoints as the web's LiveRoom.vue.
 */
export default function CircleLive() {
  const { session, title, host, start } = useLocalSearchParams<{
    session: string;
    title?: string;
    host?: string;
    start?: string;
  }>();
  const isHost = host === '1';
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const base = `/api/v1/circle-sessions/${session}`;

    (async () => {
      try {
        let next: Room;
        if (isHost && start === '1') {
          next = await api.post<Room>(`${base}/start`);
        } else {
          if (!isHost) await api.post(`${base}/join`);
          next = await api.get<Room>(`${base}/token`);
        }
        if (!cancelled) setRoom(next);
      } catch (e) {
        if (!cancelled) setError(messageOf(e));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [session, isHost, start]);

  function leave() {
    const base = `/api/v1/circle-sessions/${session}`;
    if (!isHost) {
      api.post(`${base}/leave`).catch(() => {});
      router.back();
      return;
    }

    Alert.alert('Leave the session?', 'You can leave and come back, or end it for everyone.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', onPress: () => router.back() },
      {
        text: 'End for everyone',
        style: 'destructive',
        onPress: async () => {
          await api.post(`${base}/end`).catch(() => {});
          router.back();
        },
      },
    ]);
  }

  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ headerShown: false }} />
      {error ? (
        <RoomMessage message={error} onBack={() => router.back()} />
      ) : room ? (
        <LiveRoom
          serverUrl={room.livekit_host}
          token={room.token}
          title={title ?? 'Live session'}
          subtitle={isHost ? 'You are hosting' : undefined}
          onLeave={leave}
        />
      ) : (
        <ActivityIndicator color="#fff" style={styles.fill} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
});
