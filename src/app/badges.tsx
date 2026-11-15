import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';

import { BadgeIcon } from '@/components/badge-icon';
import { ThemedText } from '@/components/themed-text';
import { ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api, useSession } from '@/lib/session';
import type { BadgeExplainer, BadgeRules } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// The web's badge pages (FEATURE_PLAN.md §8): what earns each badge and, as
// importantly, what loses it.
export default function Badges() {
  const theme = useTheme();
  const { launch } = useSession();
  const held = new Set(launch?.route === 'home' ? (launch.me.badges ?? []).map((badge) => badge.slug) : []);
  const [badges, setBadges] = useState<BadgeExplainer[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: BadgeExplainer[] }>('/api/v1/badges')
      .then((response) => !cancelled && setBadges(response.data))
      .catch((e) => !cancelled && setError(messageOf(e)));

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Badges', headerBackTitle: 'Back' }} />
      <FlatList
        data={badges ?? []}
        keyExtractor={(badge) => badge.slug}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <ThemedText themeColor="textSecondary">
              Badges show fans what a creator has earned. Here is how each one is earned and how it can be lost.
            </ThemedText>
            {error ? <ErrorText>{error}</ErrorText> : null}
            {badges === null && !error ? <ActivityIndicator /> : null}
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.card, { borderColor: theme.backgroundElement }]}>
            <View style={styles.titleRow}>
              <BadgeIcon slug={item.slug} name={item.name} size={44} />
              <ThemedText type="smallBold" style={styles.title}>
                {item.name}
              </ThemedText>
            </View>
            {held.has(item.slug) ? (
              <View style={[styles.held, { backgroundColor: theme.primary }]}>
                <ThemedText type="small" style={styles.heldText}>
                  You have this badge
                </ThemedText>
              </View>
            ) : null}
            {item.description ? <ThemedText type="small">{item.description}</ThemedText> : null}
            {item.manual_award ? (
              <ThemedText type="small" themeColor="textSecondary">
                Awarded by the Nalar team after a review.
              </ThemedText>
            ) : (
              <Rules
                rules={item.award}
                heading={
                  item.award.mode === 'any' ? 'Earned when any of these is true:' : 'Earned when all of these are true:'
                }
              />
            )}
            <Rules
              rules={item.revoke}
              heading={item.revoke.mode === 'all' ? 'Lost when all of these happen:' : 'Lost if any of these happen:'}
            />
          </View>
        )}
      />
    </View>
  );
}

function Rules({ rules, heading }: { rules: BadgeRules; heading: string }) {
  if (!rules.rules.length) return null;

  return (
    <View style={styles.rules}>
      <ThemedText type="small" themeColor="textSecondary">
        {heading}
      </ThemedText>
      {rules.rules.map((rule) => (
        <View key={rule} style={styles.rule}>
          <ThemedText type="small">•</ThemedText>
          <ThemedText type="small" style={styles.ruleText}>
            {rule}
          </ThemedText>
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
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  title: { flex: 1 },
  held: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: Spacing.two, paddingVertical: Spacing.half },
  heldText: { color: '#fff' },
  rules: { gap: Spacing.one },
  rule: { flexDirection: 'row', gap: Spacing.two },
  ruleText: { flex: 1 },
});
