import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { LiveRoom, RoomMessage } from '@/components/live-room';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

type Room = {
  token: string;
  livekit_host: string;
  is_host: boolean;
  title: string | null;
  with: { name: string | null };
};

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/** A video consultation, for the creator and the fan alike (the web's Consultations/Room.vue). */
export default function ConsultationRoom() {
  const { booking } = useLocalSearchParams<{ booking: string }>();
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: Room }>(`/api/v1/consultations/bookings/${booking}/room`)
      .then((response) => !cancelled && setRoom(response.data))
      .catch((e) => !cancelled && setError(messageOf(e)));

    return () => {
      cancelled = true;
    };
  }, [booking]);

  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ headerShown: false }} />
      {error ? (
        <RoomMessage message={error} onBack={() => router.back()} />
      ) : room ? (
        <LiveRoom
          serverUrl={room.livekit_host}
          token={room.token}
          title={room.title ?? 'Consultation'}
          subtitle={room.with.name ? `with ${room.with.name}` : undefined}
          onLeave={() => router.back()}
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
