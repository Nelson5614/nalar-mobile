import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { ChatBans } from '@/components/chat-bans';
import { REACTIONS } from '@/components/stream-reactions';
import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import { serviceLength } from '@/lib/time';

type Stream = {
  id: number;
  public_id?: string | null;
  title: string;
  description?: string | null;
  status: 'created' | 'live' | 'ended';
  started_at?: string | null;
  ended_at?: string | null;
  total_views?: number | null;
  peak_viewers?: number | null;
  reactions_count?: number;
};

type Figures = {
  views: number;
  peak: number;
  credits: number;
  reactions: number;
  byType: Record<string, number>;
  messages: number | null;
};

type Analytics = {
  analytics?: { total_views?: number; peak_viewers?: number };
  credit_stats?: { total_credits_earned?: number };
  reaction_stats?: { total?: number; by_type?: Record<string, number> };
};

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const NAMES: Record<string, string> = {
  heart: '❤️ Heart',
  clap: '👏 Clap',
  like: '👍 Like',
  smile: '😄 Smile',
  fire: '🔥 Fire',
};

function lengthOf(stream: Stream): string | null {
  if (!stream.started_at) return null;
  const end = stream.ended_at ? new Date(stream.ended_at).getTime() : Date.now();
  return serviceLength(Math.max(0, Math.round((end - new Date(stream.started_at).getTime()) / 60000)));
}

/**
 * One of the creator's streams: how it went, from the same figures as the
 * web's stream analytics (reactions included, STREAM-60), and its title and
 * description to fix. Opened from My streams.
 */
export default function StreamDetails() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [stream, setStream] = useState<Stream | null>(null);
  const [figures, setFigures] = useState<Figures | null>(null);
  const [error, setError] = useState('');
  const [figuresError, setFiguresError] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');
  const [bansOpen, setBansOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: Stream }>(`/api/v1/creator/streams/${id}`)
      .then(async ({ data }) => {
        if (cancelled) return;
        setStream(data);
        setTitle(data.title);
        setDescription(data.description ?? '');
        if (data.status === 'created') return;
        try {
          const [stats, chat] = await Promise.all([
            api.get<Analytics>(`/api/v1/creator/streams/${id}/analytics`),
            api.get<{ totalMessages?: number }>(`/api/v1/creator/streams/${id}/chat-analytics`).catch(() => null),
          ]);
          if (cancelled) return;
          setFigures({
            views: stats.analytics?.total_views ?? data.total_views ?? 0,
            peak: stats.analytics?.peak_viewers ?? data.peak_viewers ?? 0,
            credits: stats.credit_stats?.total_credits_earned ?? 0,
            reactions: stats.reaction_stats?.total ?? data.reactions_count ?? 0,
            byType: stats.reaction_stats?.by_type ?? {},
            messages: chat?.totalMessages ?? null,
          });
        } catch (e) {
          if (!cancelled) setFiguresError(messageOf(e));
        }
      })
      .catch((e) => !cancelled && setError(messageOf(e)));
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function save() {
    if (!stream || saving) return;
    setSaving(true);
    setSaved('');
    setFieldErrors({});
    try {
      const response = await api.patch<{ data: Stream }>(`/api/v1/creator/streams/${stream.id}`, {
        title: title.trim(),
        description: description.trim(),
      });
      setStream((current) => (current ? { ...current, ...response.data } : current));
      setSaved('Saved.');
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setFieldErrors(e.fieldErrors);
      else setFieldErrors({ form: messageOf(e) });
    } finally {
      setSaving(false);
    }
  }

  if (!stream) {
    return (
      <View style={[styles.centre, { backgroundColor: theme.background }]}>
        <Stack.Screen options={{ headerShown: true, title: 'Stream', headerBackTitle: 'Streams' }} />
        {error ? <ErrorText>{error}</ErrorText> : <ActivityIndicator />}
      </View>
    );
  }

  const length = lengthOf(stream);
  const reactionRows = REACTIONS.map((r) => ({ key: r.key, label: NAMES[r.key], count: figures?.byType[r.key] ?? 0 }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);
  const most = Math.max(1, ...reactionRows.map((row) => row.count));
  const watchable = stream.status !== 'created';

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Stream', headerBackTitle: 'Streams' }} />

      <View style={styles.heading}>
        <ThemedText type="subtitle" numberOfLines={2}>
          {stream.title}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {stream.status === 'live' ? 'Live now' : stream.status === 'created' ? 'Not started yet' : 'Ended'}
        </ThemedText>
      </View>

      {watchable ? (
        <Button
          label={stream.status === 'live' ? 'Watch live' : 'Watch the replay'}
          variant="secondary"
          onPress={() =>
            router.push({ pathname: '/stream/[id]', params: { id: stream.public_id ?? String(stream.id) } })
          }
        />
      ) : null}

      <View style={styles.section}>
        <ThemedText type="smallBold">How it went</ThemedText>
        {!watchable ? (
          <ThemedText type="small" themeColor="textSecondary">
            How it went shows here once you have gone live.
          </ThemedText>
        ) : figuresError ? (
          <ErrorText>{figuresError}</ErrorText>
        ) : !figures ? (
          <ActivityIndicator />
        ) : (
          <>
            <View testID="stream-stats" style={styles.grid}>
              <Stat label="Views" value={figures.views} />
              <Stat label="Peak viewers" value={figures.peak} />
              <Stat label="Reactions" value={figures.reactions} />
              {figures.messages !== null ? <Stat label="Chat messages" value={figures.messages} /> : null}
              <Stat label="Credits earned" value={figures.credits} />
              {length ? <Stat label="Length" value={length} /> : null}
            </View>

            <View testID="reaction-breakdown" style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
              <ThemedText type="smallBold">Reactions</ThemedText>
              {reactionRows.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary">
                  No reactions during this stream.
                </ThemedText>
              ) : (
                reactionRows.map((row) => (
                  <View key={row.key} accessible accessibilityLabel={`${row.label}: ${row.count}`} style={styles.bar}>
                    <View style={styles.barLabels}>
                      <ThemedText type="small">{row.label}</ThemedText>
                      <ThemedText type="smallBold">{row.count}</ThemedText>
                    </View>
                    <View style={[styles.track, { backgroundColor: theme.background }]}>
                      <View
                        style={[styles.fill, { backgroundColor: theme.primary, width: `${(row.count / most) * 100}%` }]}
                      />
                    </View>
                  </View>
                ))
              )}
            </View>
          </>
        )}
      </View>

      {watchable ? (
        <View style={styles.section}>
          <Button label="People banned from this chat" variant="secondary" onPress={() => setBansOpen(true)} />
          <ChatBans visible={bansOpen} streamId={stream.id} onClose={() => setBansOpen(false)} />
        </View>
      ) : null}

      <View style={styles.section}>
        <ThemedText type="smallBold">Details</ThemedText>
        <Field
          label="Title"
          value={title}
          onChangeText={(text) => {
            setTitle(text);
            setSaved('');
          }}
          maxLength={100}
          error={fieldErrors.title}
        />
        <Field
          label="Description (optional)"
          value={description}
          onChangeText={(text) => {
            setDescription(text);
            setSaved('');
          }}
          maxLength={500}
          multiline
          style={styles.multiline}
          error={fieldErrors.description}
        />
        {fieldErrors.form ? <ErrorText>{fieldErrors.form}</ErrorText> : null}
        {saved ? (
          <ThemedText type="small" style={{ color: '#047857' }}>
            {saved}
          </ThemedText>
        ) : null}
        <Button label="Save changes" busy={saving} onPress={save} />
      </View>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      style={[styles.stat, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="subtitle" style={styles.statValue}>
        {String(value)}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.three },
  content: {
    padding: Spacing.three,
    gap: Spacing.four,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  heading: { gap: Spacing.one },
  section: { gap: Spacing.two },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  stat: { flexBasis: '47%', flexGrow: 1, borderRadius: 12, padding: Spacing.three, gap: 2 },
  statValue: { fontSize: 22, lineHeight: 28 },
  card: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  bar: { gap: 4 },
  barLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
});
