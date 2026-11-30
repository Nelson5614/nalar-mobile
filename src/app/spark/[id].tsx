import { Stack, useLocalSearchParams } from 'expo-router';

import { SparkFeed } from '@/app/(tabs)/sparks';
import { api } from '@/lib/session';
import type { Spark, SparksPage } from '@/lib/types';

/**
 * A viewer's saved Sparks, starting at the one opened from Saved; a swipe up
 * plays the next one saved, as the Sparks tab does (SAVE-01).
 *
 * Opened from a shared link (`shared`), it plays that Spark first and then
 * carries on through the Sparks feed (LINK-03).
 */
export default function SparkScreen() {
  const { id, shared } = useLocalSearchParams<{ id: string; shared?: string }>();
  const from = `/api/v1/saved/sparks?from=${encodeURIComponent(id)}`;

  if (shared) {
    return (
      <>
        <Stack.Screen options={{ headerShown: true, title: 'Sparks', headerBackTitle: 'Back' }} />
        <SparkFeed fetchPage={(cursor) => sharedFirst(id, cursor)} emptyText="No Sparks yet." />
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: 'Saved Sparks', headerBackTitle: 'Saved' }} />
      <SparkFeed
        fetchPage={(cursor) => api.get<SparksPage>(cursor ? `${from}&cursor=${encodeURIComponent(cursor)}` : from)}
        emptyText="No saved Sparks yet."
      />
    </>
  );
}

async function sharedFirst(id: string, cursor?: string | null): Promise<SparksPage> {
  if (cursor) return api.get<SparksPage>(`/api/v1/sparks?cursor=${encodeURIComponent(cursor)}`);

  // A Spark taken down since it was shared still lands on the feed.
  const [one, feed] = await Promise.all([
    api.get<{ data: Spark }>(`/api/v1/sparks/${encodeURIComponent(id)}`).catch(() => null),
    api.get<SparksPage>('/api/v1/sparks'),
  ]);
  if (!one) return feed;

  return { ...feed, data: [one.data, ...feed.data.filter((spark) => spark.id !== one.data.id)] };
}
