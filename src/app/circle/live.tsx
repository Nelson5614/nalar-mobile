import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { useCall } from '@/components/call';
import { RoomMessage } from '@/components/live-room';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

type Room = { token: string; livekit_host: string };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/**
 * A circle's live session. The host starts it (or comes back to it); a member
 * is counted in, then gets a token. Same endpoints as the web's LiveRoom.vue.
 * The call is held at the app's root (components/call), as consultations are,
 * so it carries on in a small window while the person uses the rest of the app.
 */
export default function CircleLive() {
  const { session, title, host, start } = useLocalSearchParams<{
    session: string;
    title?: string;
    host?: string;
    start?: string;
  }>();
  const isHost = host === '1';
  const call = useCall();
  const callKey = `circle-${session}`;
  const inThisCall = call.active?.key === callKey;
  const [error, setError] = useState('');
  const [left, setLeft] = useState(false);
  const base = `/api/v1/circle-sessions/${session}`;

  // Leaving from the small window while on another screen must not take that
  // screen away, so this one is only left when it is the one in front.
  const onScreen = useRef(true);
  useFocusEffect(
    useCallback(() => {
      onScreen.current = true;
      return () => {
        onScreen.current = false;
      };
    }, []),
  );
  const { end } = call;
  const goBack = useCallback(() => {
    if (onScreen.current) router.back();
  }, []);

  const leave = useCallback(() => {
    if (!isHost) {
      api.post(`${base}/leave`).catch(() => {});
      end();
      goBack();
      return;
    }

    Alert.alert('Leave the session?', 'You can leave and come back, or end it for everyone.', [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave',
        onPress: () => {
          end();
          goBack();
        },
      },
      {
        text: 'End for everyone',
        style: 'destructive',
        onPress: async () => {
          await api.post(`${base}/end`).catch(() => {});
          end();
          goBack();
        },
      },
    ]);
  }, [isHost, base, end, goBack]);

  // The host's first open starts the session; anyone else, or the host
  // coming back, is counted in and gets a token.
  const fetchRoom = useCallback(
    async (first: boolean): Promise<Room> => {
      if (first && isHost && start === '1') return api.post<Room>(`${base}/start`);
      if (!isHost) await api.post(`${base}/join`);
      return api.get<Room>(`${base}/token`);
    },
    [base, isHost, start],
  );

  const begin = useCallback(
    (room: Room) =>
      call.start({
        key: callKey,
        serverUrl: room.livekit_host,
        token: room.token,
        title: title ?? 'Live session',
        subtitle: isHost ? 'You are hosting' : undefined,
        onLeave: leave,
        onEnd: () => setLeft(true),
      }),
    // call.start is stable; the rest names this session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [callKey, title, isHost, leave],
  );

  // Coming back to a session already running brings it back up instead of
  // joining a second time.
  useEffect(() => {
    if (call.active?.key === callKey) {
      call.expand();
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const room = await fetchRoom(true);
        if (!cancelled) begin(room);
      } catch (e) {
        if (!cancelled) setError(messageOf(e));
      }
    })();
    return () => {
      cancelled = true;
    };
    // Once per session; the call is read as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callKey]);

  async function rejoin() {
    setLeft(false);
    try {
      begin(await fetchRoom(false));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ headerShown: false }} />
      {error ? (
        <RoomMessage message={error} onBack={() => router.back()} />
      ) : inThisCall && !call.minimised ? (
        // The full call is drawn over this screen by the call holder.
        <View style={styles.fill} />
      ) : inThisCall ? (
        <View style={styles.note}>
          <ThemedText type="subtitle" style={[styles.light, styles.center]}>
            {title ?? 'Live session'}
          </ThemedText>
          <ThemedText style={[styles.light, styles.center]}>
            Your session is still running in the small window.
          </ThemedText>
          <Button label="Return to session" onPress={call.expand} />
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      ) : left ? (
        <View style={styles.note}>
          <ThemedText type="subtitle" style={[styles.light, styles.center]}>
            You’ve left the session
          </ThemedText>
          <ThemedText style={[styles.light, styles.center]}>You can rejoin while it is still live.</ThemedText>
          <Button label="Rejoin" onPress={rejoin} />
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      ) : (
        <ActivityIndicator color="#fff" style={styles.fill} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  note: { flex: 1, justifyContent: 'center', padding: Spacing.four, gap: Spacing.three },
  light: { color: '#fff' },
  center: { textAlign: 'center' },
});
