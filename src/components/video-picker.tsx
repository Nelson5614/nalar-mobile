import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Checkbox, ErrorText, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

type Video = { id: number; title: string | null; is_premium?: boolean };
type Page = { data: Video[]; current_page?: number; last_page?: number };

const PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 300;

type Props =
  | { mode: 'select'; selected: number[]; onToggle: (id: number) => void; exclude?: number[] }
  | { mode: 'add'; onAdd: (id: number) => void; exclude?: number[] };

/**
 * The creator's own posted videos, searched on the server one page at a time
 * (SERIES-18), as the web Series form's "Add existing videos" picker. Ticked
 * when making a series, or added one at a time to an existing one.
 */
export function VideoPicker(props: Props) {
  const theme = useTheme();
  const [search, setSearch] = useState('');
  const [videos, setVideos] = useState<Video[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchPage = (term: string, nextPage: number) =>
    api.get<Page>(
      `/api/v1/media?mine=1&status=ready&per_page=${PAGE_SIZE}&page=${nextPage}${term ? `&search=${encodeURIComponent(term)}` : ''}`,
    );

  // State is only set once the page is back, never straight from the effect.
  const apply = useCallback((response: Page, nextPage: number, append: boolean) => {
    const rows = response.data ?? [];
    const current = response.current_page ?? nextPage;
    setVideos((shown) => (append ? [...shown, ...rows] : rows));
    setPage(current);
    setHasMore(response.last_page ? current < response.last_page : false);
    setError('');
  }, []);

  const fail = useCallback(
    (e: unknown) => setError(e instanceof ApiError ? e.message : 'We could not load your videos. Please try again.'),
    [],
  );

  async function load(term: string, nextPage: number, append: boolean) {
    setLoading(true);
    try {
      apply(await fetchPage(term, nextPage), nextPage, append);
    } catch (e) {
      fail(e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetchPage('', 1)
      .then((response) => !cancelled && apply(response, 1, false))
      .catch((e) => !cancelled && fail(e))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [apply, fail]);

  function onSearch(term: string) {
    setSearch(term);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => load(term.trim(), 1, false), SEARCH_DELAY_MS);
  }

  const shown = videos.filter((video) => !props.exclude?.includes(video.id));

  return (
    <View style={styles.wrap}>
      <Field
        label="Search your videos"
        value={search}
        onChangeText={onSearch}
        placeholder="Search your videos by title"
        autoCapitalize="none"
        returnKeyType="search"
      />
      {error ? <ErrorText>{error}</ErrorText> : null}
      {!error && !loading && shown.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {search ? 'No posted videos match that search.' : 'No other posted videos to add.'}
        </ThemedText>
      ) : null}
      {shown.map((video) => {
        const title = video.title || 'Untitled video';

        return props.mode === 'select' ? (
          <Checkbox
            key={video.id}
            label={title}
            checked={props.selected.includes(video.id)}
            onChange={() => props.onToggle(video.id)}
          />
        ) : (
          <View key={video.id} style={[styles.row, { borderColor: theme.backgroundElement }]}>
            <ThemedText style={styles.grow} numberOfLines={1}>
              {title}
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Add ${title}`}
              hitSlop={8}
              onPress={() => props.onAdd(video.id)}>
              <ThemedText type="smallBold" style={{ color: theme.primary }}>
                Add
              </ThemedText>
            </Pressable>
          </View>
        );
      })}
      {hasMore ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show more videos"
          disabled={loading}
          onPress={() => load(search.trim(), page + 1, true)}>
          <ThemedText type="smallBold" style={{ color: theme.primary }}>
            {loading ? 'Loading…' : 'Show more videos'}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    borderTopWidth: 1,
  },
  grow: { flex: 1 },
});
