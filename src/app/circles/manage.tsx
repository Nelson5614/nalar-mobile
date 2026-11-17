import { Image } from 'expo-image';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api, useSession } from '@/lib/session';
import type { HostedCircle } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const members = (circle: HostedCircle) => {
  const count = circle.member_count ?? 0;
  const line = `${count} ${count === 1 ? 'member' : 'members'}`;

  return circle.max_members ? `${line} · ${circle.max_members} max` : line;
};

// The web Creator Studio's Circles tab (CirclesManager.vue): live classrooms
// with group chat and monthly memberships.
export default function ManageCircles() {
  const theme = useTheme();
  const { launch } = useSession();
  const meId = launch?.route === 'home' ? launch.me.id : null;
  const [circles, setCircles] = useState<HostedCircle[] | null>(null);
  const [error, setError] = useState('');

  useFocusEffect(
    useCallback(() => {
      if (meId === null) return;
      let cancelled = false;
      api
        .get<{ data: HostedCircle[] }>(`/api/v1/circles?user_id=${meId}`)
        .then((response) => {
          if (cancelled) return;
          setCircles(response.data ?? []);
          setError('');
        })
        .catch((e) => !cancelled && setError(messageOf(e)));

      return () => {
        cancelled = true;
      };
    }, [meId]),
  );

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Circles', headerBackTitle: 'Studio' }} />

      <ThemedText themeColor="textSecondary">Live classrooms with group chat and monthly memberships.</ThemedText>
      <Button label="New circle" onPress={() => router.push('/circles/edit')} />

      {error ? <ErrorText>{error}</ErrorText> : null}
      {circles === null && !error ? <ActivityIndicator /> : null}

      {circles?.length === 0 ? (
        <View style={[styles.empty, { borderColor: theme.backgroundElement }]}>
          <ThemedText type="smallBold">No circles yet.</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.centre}>
            Create a circle to host live sessions and group chats with your members.
          </ThemedText>
        </View>
      ) : null}

      {circles?.map((circle) => (
        <Pressable
          key={circle.id}
          accessibilityRole="button"
          accessibilityLabel={`Manage ${circle.title}`}
          onPress={() => router.push({ pathname: '/circles/hosted', params: { id: String(circle.id) } })}
          style={({ pressed }) => [styles.card, { borderColor: theme.backgroundElement }, pressed && { opacity: 0.8 }]}>
          <View style={[styles.cover, { backgroundColor: theme.backgroundElement }]}>
            {circle.cover_image_url ? (
              <Image source={{ uri: circle.cover_image_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : null}
            <View style={styles.coverRow}>
              <ThemedText type="smallBold" numberOfLines={1} style={styles.coverTitle}>
                {circle.title}
              </ThemedText>
              <View style={[styles.price, { backgroundColor: circle.is_free ? '#DCFCE7' : `${theme.primary}E6` }]}>
                <ThemedText type="small" style={{ color: circle.is_free ? '#15803D' : '#fff' }}>
                  {circle.is_free ? 'Free' : `${circle.monthly_price_credits ?? 0} credits/mo`}
                </ThemedText>
              </View>
            </View>
          </View>
          <ThemedText type="small" themeColor="textSecondary" style={styles.meta}>
            {members(circle)}
          </ThemedText>
        </Pressable>
      ))}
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
  empty: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: 12,
    padding: Spacing.four,
    alignItems: 'center',
    gap: 4,
  },
  centre: { textAlign: 'center' },
  card: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  cover: { height: 112, justifyContent: 'flex-end' },
  coverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.two,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  coverTitle: { flex: 1, color: '#fff' },
  price: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  meta: { padding: Spacing.three },
});
