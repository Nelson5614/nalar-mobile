import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api, useSession } from '@/lib/session';

type Person = { id: number; name: string; profile_photo_url?: string | null };
type Moderator = { id: number; user: Person };
type Filter = { id: number; pattern: string; replacement: string | null; action: 'replace' | 'block' };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const describe = (filter: Filter) =>
  filter.action === 'block'
    ? `Messages with “${filter.pattern}” are hidden`
    : `“${filter.pattern}” is replaced with “${filter.replacement || '***'}”`;

/**
 * Who may moderate the creator's live chats, and the words their chats hide or
 * replace. Both apply to every stream (the server enforces them through
 * LiveSessionPolicy and ChatFilterService); the web has no screen for them.
 */
export default function StreamModeration() {
  const theme = useTheme();
  const { launch } = useSession();
  const me = launch?.route === 'home' ? launch.me : null;

  const [moderators, setModerators] = useState<Moderator[] | null>(null);
  const [filters, setFilters] = useState<Filter[] | null>(null);
  const [error, setError] = useState('');

  const [term, setTerm] = useState('');
  const [found, setFound] = useState<Person[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [modNote, setModNote] = useState('');
  const [modError, setModError] = useState('');

  const [pattern, setPattern] = useState('');
  const [action, setAction] = useState<'block' | 'replace'>('block');
  const [replacement, setReplacement] = useState('');
  const [filterError, setFilterError] = useState('');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.get<{ moderators: Moderator[] }>('/api/v1/creator/moderators'),
      api.get<{ filters: Filter[] }>('/api/v1/creator/chat-filters'),
    ])
      .then(([mods, words]) => {
        if (cancelled) return;
        setModerators(mods.moderators ?? []);
        setFilters(words.filters ?? []);
      })
      .catch((e) => !cancelled && setError(messageOf(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  async function search() {
    const q = term.trim();
    if (!q || !me?.public_id) return;
    setSearching(true);
    setModError('');
    try {
      const result = await api.get<{ data: Person[] }>(
        `/api/v1/creators/${me.public_id}/followers?q=${encodeURIComponent(q)}`,
      );
      setFound(result.data ?? []);
    } catch (e) {
      setModError(messageOf(e));
    } finally {
      setSearching(false);
    }
  }

  async function addModerator(person: Person) {
    setModError('');
    setModNote('');
    try {
      const result = await api.post<{ moderator: Moderator }>('/api/v1/creator/moderators', { user_id: person.id });
      setModerators((current) => [...(current ?? []), { ...result.moderator, user: result.moderator?.user ?? person }]);
      setFound(null);
      setTerm('');
      setModNote(`${person.name} is now a moderator.`);
    } catch (e) {
      setModError(messageOf(e));
    }
  }

  function removeModerator(moderator: Moderator) {
    Alert.alert(`Remove ${moderator.user.name}?`, 'They will no longer be able to moderate your chats.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/api/v1/creator/moderators/${moderator.id}`);
            setModerators((current) => (current ?? []).filter((m) => m.id !== moderator.id));
          } catch (e) {
            setModError(messageOf(e));
          }
        },
      },
    ]);
  }

  async function addFilter() {
    const word = pattern.trim();
    if (!word) return setFilterError('Type the word or phrase to filter.');
    setAdding(true);
    setFilterError('');
    try {
      const result = await api.post<{ filter: Filter }>('/api/v1/creator/chat-filters', {
        pattern: word,
        action,
        replacement: action === 'replace' ? replacement.trim() || null : null,
      });
      setFilters((current) => [...(current ?? []), result.filter]);
      setPattern('');
      setReplacement('');
    } catch (e) {
      setFilterError(e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : messageOf(e));
    } finally {
      setAdding(false);
    }
  }

  async function removeFilter(filter: Filter) {
    setFilterError('');
    try {
      await api.delete(`/api/v1/creator/chat-filters/${filter.id}`);
      setFilters((current) => (current ?? []).filter((f) => f.id !== filter.id));
    } catch (e) {
      setFilterError(messageOf(e));
    }
  }

  const card = [styles.card, { backgroundColor: theme.backgroundElement }];

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Chat moderation', headerBackTitle: 'Streams' }} />

      {error ? <ErrorText>{error}</ErrorText> : null}
      {!error && moderators === null ? <ActivityIndicator /> : null}

      {moderators !== null ? (
        <View style={card}>
          <ThemedText type="smallBold">Moderators</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            They can remove messages, pin them and ban people in all your live chats.
          </ThemedText>
          {moderators.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              No moderators yet. Only you can moderate your chats.
            </ThemedText>
          ) : (
            moderators.map((moderator) => (
              <View key={moderator.id} style={styles.row}>
                <Avatar uri={moderator.user.profile_photo_url} name={moderator.user.name} size={36} />
                <ThemedText style={styles.grow} numberOfLines={1}>
                  {moderator.user.name}
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${moderator.user.name} as a moderator`}
                  hitSlop={8}
                  onPress={() => removeModerator(moderator)}>
                  <ThemedText type="small" style={{ color: theme.danger }}>
                    Remove
                  </ThemedText>
                </Pressable>
              </View>
            ))
          )}

          <View style={styles.searchRow}>
            <View style={styles.grow}>
              <Field
                label="Find a follower"
                value={term}
                onChangeText={setTerm}
                placeholder="Their name"
                returnKeyType="search"
                onSubmitEditing={search}
                style={{ backgroundColor: theme.background }}
              />
            </View>
            <View style={styles.searchButton}>
              <Button label="Search" variant="secondary" busy={searching} onPress={search} />
            </View>
          </View>
          {found?.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              No followers match that name.
            </ThemedText>
          ) : null}
          {found?.map((person) => (
            <View key={person.id} style={styles.row}>
              <Avatar uri={person.profile_photo_url} name={person.name} size={36} />
              <ThemedText style={styles.grow} numberOfLines={1}>
                {person.name}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Make ${person.name} a moderator`}
                hitSlop={8}
                onPress={() => addModerator(person)}
                style={[styles.pill, { backgroundColor: theme.primary }]}>
                <ThemedText type="smallBold" style={styles.onPrimary}>
                  Add
                </ThemedText>
              </Pressable>
            </View>
          ))}
          {modError ? <ErrorText>{modError}</ErrorText> : null}
          {modNote ? (
            <ThemedText type="small" style={{ color: '#047857' }}>
              {modNote}
            </ThemedText>
          ) : null}
        </View>
      ) : null}

      {filters !== null ? (
        <View style={card}>
          <ThemedText type="smallBold">Word filters</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Words and phrases your live chats hide or replace, as soon as someone sends them.
          </ThemedText>
          {filters.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              No filters yet.
            </ThemedText>
          ) : (
            filters.map((filter) => (
              <View key={filter.id} style={styles.row}>
                <ThemedText type="small" style={styles.grow}>
                  {describe(filter)}
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove the filter for ${filter.pattern}`}
                  hitSlop={8}
                  onPress={() => removeFilter(filter)}>
                  <ThemedText type="small" style={{ color: theme.danger }}>
                    Remove
                  </ThemedText>
                </Pressable>
              </View>
            ))
          )}

          <Field
            label="Word or phrase"
            value={pattern}
            onChangeText={(text) => {
              setPattern(text);
              setFilterError('');
            }}
            maxLength={50}
            autoCapitalize="none"
            style={{ backgroundColor: theme.background }}
          />
          <View style={styles.choices}>
            {(
              [
                ['block', 'Hide the message'],
                ['replace', 'Replace the word'],
              ] as const
            ).map(([key, label]) => {
              const selected = action === key;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected }}
                  onPress={() => setAction(key)}
                  style={[
                    styles.choice,
                    { borderColor: selected ? theme.primary : theme.backgroundSelected },
                    selected && { backgroundColor: theme.primary },
                  ]}>
                  <ThemedText type="smallBold" style={{ color: selected ? '#fff' : theme.text }}>
                    {label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
          {action === 'replace' ? (
            <Field
              label="Replace with"
              value={replacement}
              onChangeText={setReplacement}
              placeholder="***"
              maxLength={50}
              style={{ backgroundColor: theme.background }}
            />
          ) : null}
          {filterError ? <ErrorText>{filterError}</ErrorText> : null}
          <Button label="Add filter" busy={adding} onPress={addFilter} />
        </View>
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
  card: { borderRadius: 14, padding: Spacing.three, gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.one },
  grow: { flex: 1 },
  searchRow: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two },
  searchButton: { minWidth: 96 },
  pill: { borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: 6 },
  onPrimary: { color: '#fff' },
  choices: { flexDirection: 'row', gap: Spacing.two },
  choice: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
