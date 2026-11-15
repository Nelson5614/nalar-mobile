import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CartButton, ProductCard } from '@/components/shop';
import { ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';
import type { ShopProduct } from '@/lib/types';

type Page = { data: ShopProduct[]; meta?: { current_page: number; last_page: number } };

const FILTERS = [
  { key: '', label: 'All' },
  { key: 'physical', label: 'Products' },
  { key: 'digital', label: 'Downloads' },
] as const;

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const pathFor = (page: number, type: string) => `/api/v1/shop/products?page=${page}${type ? `&type=${type}` : ''}`;

export default function Shop() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const cellWidth = (Math.min(width, MaxContentWidth) - Spacing.three * 3) / 2;
  const [type, setType] = useState('');
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const apply = useCallback((nextPage: number, response: Page) => {
    setProducts((current) => (nextPage === 1 ? response.data : [...current, ...response.data]));
    setPage(nextPage);
    setLastPage(response.meta?.last_page ?? nextPage);
    setError('');
  }, []);

  const load = (nextPage: number, nextType: string) =>
    api.get<Page>(pathFor(nextPage, nextType)).then((response) => apply(nextPage, response));

  useEffect(() => {
    let cancelled = false;
    api
      .get<Page>(pathFor(1, type))
      .then((response) => !cancelled && apply(1, response))
      .catch((e) => !cancelled && setError(messageOf(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [apply, type]);

  async function refresh() {
    setRefreshing(true);
    await load(1, type).catch((e) => setError(messageOf(e)));
    setRefreshing(false);
  }

  async function loadMore() {
    if (more || loading || page >= lastPage) return;
    setMore(true);
    await load(page + 1, type).catch((e) => setError(messageOf(e)));
    setMore(false);
  }

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{ headerShown: true, title: 'Shop', headerBackTitle: 'Back', headerRight: () => <CartButton /> }}
      />
      {/* The filters ride inside the list so the see-through header never sits on them. */}
      <FlatList
        data={loading ? [] : products}
        keyExtractor={(product) => String(product.id)}
        numColumns={2}
        columnWrapperStyle={styles.row}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          <>
            <View style={styles.filters} accessibilityRole="tablist">
              {FILTERS.map((filter) => {
                const selected = filter.key === type;
                return (
                  <Pressable
                    key={filter.key}
                    accessibilityRole="tab"
                    accessibilityLabel={filter.label}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      if (selected) return;
                      setLoading(true);
                      setType(filter.key);
                    }}
                    style={[
                      styles.chip,
                      { borderColor: theme.primary },
                      selected && { backgroundColor: theme.primary },
                    ]}>
                    <ThemedText type="small" style={selected ? styles.selectedText : undefined}>
                      {filter.label}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            {error ? <ErrorText>{error}</ErrorText> : null}
            {loading ? <ActivityIndicator style={styles.loading} /> : null}
          </>
        }
        ListEmptyComponent={
          loading || error ? undefined : <ThemedText themeColor="textSecondary">Nothing for sale here yet.</ThemedText>
        }
        ListFooterComponent={more ? <ActivityIndicator /> : undefined}
        renderItem={({ item }) => (
          // A fixed half width, so one product on its own row is not stretched across the screen.
          <View style={{ width: cellWidth }}>
            <ProductCard product={item} onPress={() => router.push(`/shop/${item.id}`)} />
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  loading: { marginTop: Spacing.four },
  filters: { flexDirection: 'row', gap: Spacing.two, paddingVertical: Spacing.three },
  chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: Spacing.three, minHeight: 36, justifyContent: 'center' },
  selectedText: { color: '#fff' },
  list: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  row: { gap: Spacing.three },
});
