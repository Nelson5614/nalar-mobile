import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import { shortDate, timeLeft } from '@/lib/time';

type Option = { id: number; option_text: string; votes_count?: number };
type Poll = { id: number; question: string; expires_at: string | null; options: Option[] };
type Suggestion = {
  id: number;
  content: string;
  created_at: string;
  user?: { name?: string } | null;
  upvotes_count: number;
  downvotes_count: number;
  user_vote: 'upvote' | 'downvote' | null;
};
type Page<T> = { data: T[]; current_page: number; last_page: number };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const countOf = (option: Option) => option.votes_count ?? 0;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const votes = (count: number) => plural(count, 'vote');
const more = <T,>(page: number, shown: Page<T> | null, next: Page<T>) => ({
  ...next,
  data: page > 1 && shown ? [...shown.data, ...next.data] : next.data,
});

const SEGMENTS = [
  { key: 'active', label: 'Active' },
  { key: 'history', label: 'History' },
] as const;

// The web Creator Studio's Engagement tab: running polls, fan suggestions, and
// polls that have ended.
export default function Engagement() {
  const theme = useTheme();
  const [segment, setSegment] = useState<'active' | 'history'>('active');
  const [polls, setPolls] = useState<Poll[] | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [history, setHistory] = useState<Page<Poll> | null>(null);
  const [past, setPast] = useState<Page<Suggestion> | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    let cancelled = false;
    Promise.all([
      api.get<{ polls: Poll[] }>('/api/v1/polls/creator/active'),
      api.get<{ suggestions: Suggestion[] }>('/api/v1/suggestions'),
    ])
      .then(([active, received]) => {
        if (cancelled) return;
        setPolls(active.polls ?? []);
        setSuggestions(received.suggestions ?? []);
        setError('');
      })
      .catch(() => !cancelled && setError('We could not load your polls and suggestions. Please try again.'));

    return () => {
      cancelled = true;
    };
  }, []);

  useFocusEffect(load);

  async function loadHistory(page: number) {
    try {
      const response = await api.get<Page<Poll>>(`/api/v1/polls/history?status=expired&page=${page}`);
      setHistory((shown) => more(page, shown, response));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  // Every suggestion fans sent, expired ones included, newest first (the web's Suggestions History).
  async function loadPast(page: number) {
    try {
      const response = await api.get<{ suggestions: Page<Suggestion> }>(`/api/v1/suggestions?history=1&page=${page}`);
      setPast((shown) => more(page, shown, response.suggestions));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function show(key: 'active' | 'history') {
    setSegment(key);
    if (key === 'history' && !history) loadHistory(1);
    if (key === 'history' && !past) loadPast(1);
  }

  function confirmDelete(poll: Poll) {
    Alert.alert('Delete this poll?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/api/v1/polls/${poll.id}`);
            load();
          } catch (e) {
            setError(messageOf(e));
          }
        },
      },
    ]);
  }

  async function vote(suggestion: Suggestion, type: 'upvote' | 'downvote') {
    try {
      const counts = await api.post<Pick<Suggestion, 'upvotes_count' | 'downvotes_count' | 'user_vote'>>(
        `/api/v1/suggestions/${suggestion.id}/vote`,
        { vote_type: type },
      );
      setSuggestions((list) =>
        list.map((item) =>
          item.id === suggestion.id
            ? {
                ...item,
                upvotes_count: counts.upvotes_count,
                downvotes_count: counts.downvotes_count,
                user_vote: counts.user_vote,
              }
            : item,
        ),
      );
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const card = [styles.card, { borderColor: theme.backgroundElement }];

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Engagement', headerBackTitle: 'Studio' }} />

      <View style={[styles.segments, { backgroundColor: theme.backgroundElement }]}>
        {SEGMENTS.map(({ key, label }) => {
          const selected = segment === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => show(key)}
              style={[styles.segment, selected && { backgroundColor: theme.primary }]}>
              <ThemedText type="smallBold" style={selected ? styles.selectedText : undefined}>
                {label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {error ? <ErrorText>{error}</ErrorText> : null}

      {segment === 'active' ? (
        <>
          <View style={card}>
            <View style={styles.heading}>
              <ThemedText type="smallBold" style={styles.grow}>
                Active polls
              </ThemedText>
              <Button label="New poll" onPress={() => router.push('/engagement/poll')} />
            </View>
            {polls === null && !error ? <ActivityIndicator /> : null}
            {polls?.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                No active polls. Create a new poll to engage with your fans.
              </ThemedText>
            ) : null}
            {polls?.map((poll) => (
              <PollResults key={poll.id} poll={poll} onDelete={() => confirmDelete(poll)} />
            ))}
          </View>

          <View style={card}>
            <ThemedText type="smallBold">Fan suggestions</ThemedText>
            {polls !== null && suggestions.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                No suggestions yet. Your fans can suggest content they&apos;d like to see.
              </ThemedText>
            ) : null}
            {suggestions.map((item) => (
              <View key={item.id} style={[styles.item, { borderColor: theme.backgroundElement }]}>
                <View style={styles.heading}>
                  <ThemedText type="smallBold" style={[styles.grow, { color: theme.primary }]}>
                    {item.user?.name || 'Anonymous fan'}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {shortDate(item.created_at)}
                  </ThemedText>
                </View>
                <ThemedText>{item.content}</ThemedText>
                <View style={styles.votes}>
                  {(['upvote', 'downvote'] as const).map((type) => {
                    const count = type === 'upvote' ? item.upvotes_count : item.downvotes_count;
                    const mine = item.user_vote === type;
                    return (
                      <Pressable
                        key={type}
                        accessibilityRole="button"
                        accessibilityLabel={`${type === 'upvote' ? 'Upvote' : 'Downvote'}, ${votes(count ?? 0)}`}
                        accessibilityState={{ selected: mine }}
                        hitSlop={8}
                        onPress={() => vote(item, type)}>
                        <ThemedText
                          type="smallBold"
                          style={{
                            color: mine ? (type === 'upvote' ? '#047857' : theme.danger) : theme.textSecondary,
                          }}>
                          {`${type === 'upvote' ? '👍' : '👎'} ${count ?? 0}`}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
          </View>
        </>
      ) : (
        <>
          <View style={card}>
            <ThemedText type="smallBold">Past polls</ThemedText>
            {history === null && !error ? <ActivityIndicator /> : null}
            {history?.data.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                No polls have ended yet.
              </ThemedText>
            ) : null}
            {history?.data.map((poll) => (
              <PollResults key={poll.id} poll={poll} />
            ))}
            {history && history.current_page < history.last_page ? (
              <Pressable accessibilityRole="button" onPress={() => loadHistory(history.current_page + 1)}>
                <ThemedText type="smallBold" style={{ color: theme.primary }}>
                  Show more polls
                </ThemedText>
              </Pressable>
            ) : null}
          </View>

          <View style={card}>
            <ThemedText type="smallBold">Suggestions history</ThemedText>
            {past === null && !error ? <ActivityIndicator /> : null}
            {past?.data.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                No suggestions yet.
              </ThemedText>
            ) : null}
            {past?.data.map((item) => (
              <View key={item.id} style={[styles.item, { borderColor: theme.backgroundElement }]}>
                <View style={styles.heading}>
                  <ThemedText type="smallBold" style={[styles.grow, { color: theme.primary }]}>
                    {item.user?.name || 'Anonymous fan'}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {shortDate(item.created_at)}
                  </ThemedText>
                </View>
                <ThemedText>{item.content}</ThemedText>
                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  accessibilityLabel={`${plural(item.upvotes_count ?? 0, 'upvote')}, ${plural(item.downvotes_count ?? 0, 'downvote')}`}>
                  {`👍 ${item.upvotes_count ?? 0}   👎 ${item.downvotes_count ?? 0}`}
                </ThemedText>
              </View>
            ))}
            {past && past.current_page < past.last_page ? (
              <Pressable accessibilityRole="button" onPress={() => loadPast(past.current_page + 1)}>
                <ThemedText type="smallBold" style={{ color: theme.primary }}>
                  Show more suggestions
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function PollResults({ poll, onDelete }: { poll: Poll; onDelete?: () => void }) {
  const theme = useTheme();
  const total = poll.options.reduce((sum, option) => sum + countOf(option), 0);

  return (
    <View style={[styles.item, { borderColor: theme.backgroundElement }]}>
      <View style={styles.heading}>
        <ThemedText type="smallBold" style={styles.grow}>
          {poll.question}
        </ThemedText>
        {onDelete ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete ${poll.question}`}
            hitSlop={8}
            onPress={onDelete}>
            <ThemedText type="smallBold" style={{ color: theme.danger }}>
              Delete
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {timeLeft(poll.expires_at)}
      </ThemedText>
      {poll.options.map((option) => {
        const count = countOf(option);
        const share = total ? Math.round((count / total) * 100) : 0;
        return (
          <View key={option.id} style={styles.option}>
            <View style={styles.heading}>
              <ThemedText type="small" style={styles.grow}>
                {option.option_text}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">{`${votes(count)} · ${share}%`}</ThemedText>
            </View>
            <View style={[styles.bar, { backgroundColor: theme.backgroundElement }]}>
              <View style={[styles.fill, { width: `${share}%`, backgroundColor: theme.primary }]} />
            </View>
          </View>
        );
      })}
      <ThemedText type="small" themeColor="textSecondary">{`${votes(total)} in all`}</ThemedText>
    </View>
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
  segments: { flexDirection: 'row', borderRadius: 999, padding: 4 },
  segment: { flex: 1, minHeight: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  selectedText: { color: '#ffffff' },
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  heading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  grow: { flex: 1 },
  item: { borderTopWidth: 1, paddingTop: Spacing.two, gap: Spacing.one },
  option: { gap: 4 },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  votes: { flexDirection: 'row', gap: Spacing.four },
});
