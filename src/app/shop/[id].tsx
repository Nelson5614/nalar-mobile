import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CartButton, credits, isSoldOut, ProductCard, ProductImage } from '@/components/shop';
import { Avatar, Button, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { cart, useCart } from '@/lib/cart';
import { api } from '@/lib/session';
import type { ShopProduct } from '@/lib/types';

type Loaded = { product: ShopProduct; related: ShopProduct[]; owned: boolean } | { error: string };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/** The cover first, then the gallery, without showing the same picture twice. */
const picturesOf = (product: ShopProduct) =>
  [product.cover_image_url, ...(product.images ?? []).map((image) => image.url)].filter(
    (url, index, all): url is string => Boolean(url) && all.indexOf(url) === index,
  );

export default function Product() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { count } = useCart();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: ShopProduct; related?: ShopProduct[]; viewer_owns?: boolean }>(`/api/v1/shop/products/${id}`)
      .then(
        (response) =>
          !cancelled &&
          setLoaded({ product: response.data, related: response.related ?? [], owned: Boolean(response.viewer_owns) }),
      )
      .catch((e) => !cancelled && setLoaded({ error: messageOf(e) }));

    return () => {
      cancelled = true;
    };
  }, [id]);

  const pageWidth = Math.min(width, MaxContentWidth);

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{ headerShown: true, title: '', headerBackTitle: 'Back', headerRight: () => <CartButton /> }}
      />
      {!loaded ? (
        <ActivityIndicator style={styles.loading} />
      ) : 'error' in loaded ? (
        <View style={styles.content}>
          <ErrorText>{loaded.error}</ErrorText>
        </View>
      ) : (
        <ScrollView contentInsetAdjustmentBehavior="automatic">
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={styles.gallery}>
            {(picturesOf(loaded.product).length ? picturesOf(loaded.product) : [null]).map((uri, index) => (
              <View key={uri ?? index} style={{ width: pageWidth, padding: Spacing.three }}>
                <ProductImage uri={uri} type={loaded.product.type} />
              </View>
            ))}
          </ScrollView>

          <View style={styles.content}>
            <ThemedText type="subtitle">{loaded.product.title}</ThemedText>
            <ThemedText type="smallBold">{credits(Number(loaded.product.price_credits))}</ThemedText>
            <Details product={loaded.product} />

            {loaded.product.creator ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Sold by ${loaded.product.creator.name}`}
                onPress={() => router.push(`/creator/${loaded.product.creator!.id}`)}
                style={styles.seller}>
                <Avatar uri={loaded.product.creator.profile_photo_url} name={loaded.product.creator.name} size={36} />
                <ThemedText type="small">{`Sold by ${loaded.product.creator.name}`}</ThemedText>
              </Pressable>
            ) : null}

            {/* A download is delivered whole, so a second copy would buy nothing (SHOP-25).
                A physical product can be ordered again. */}
            {loaded.owned && loaded.product.type === 'digital' ? (
              <>
                <ThemedText type="smallBold">You own this.</ThemedText>
                <Button label="Open in My library" onPress={() => router.push('/library')} />
              </>
            ) : isSoldOut(loaded.product) ? (
              <ThemedText type="smallBold" themeColor="danger">
                Sold out
              </ThemedText>
            ) : (
              <Button label="Add to cart" onPress={() => cart.add(loaded.product)} />
            )}
            {count ? (
              <Button label={`View cart (${count})`} variant="secondary" onPress={() => router.push('/shop/cart')} />
            ) : null}

            {loaded.product.description ? <ThemedText>{loaded.product.description}</ThemedText> : null}

            {loaded.related.length ? (
              <>
                <ThemedText type="smallBold">More from this seller</ThemedText>
                <View style={styles.related}>
                  {loaded.related.slice(0, 4).map((product) => (
                    <View key={product.id} style={styles.relatedItem}>
                      <ProductCard product={product} onPress={() => router.push(`/shop/${product.id}`)} />
                    </View>
                  ))}
                </View>
              </>
            ) : null}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function Details({ product }: { product: ShopProduct }) {
  const rating = Number(product.reviews_avg_rating);
  const parts = [
    product.type === 'digital'
      ? 'Download'
      : product.inventory_count !== null && product.inventory_count > 0
        ? `${product.inventory_count} left`
        : null,
    product.reviews_count && rating ? `★ ${rating.toFixed(1)} (${product.reviews_count})` : null,
  ].filter(Boolean);

  return parts.length ? <ThemedText themeColor="textSecondary">{parts.join(' · ')}</ThemedText> : null;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  loading: { marginTop: Spacing.four },
  gallery: { alignSelf: 'center', maxWidth: MaxContentWidth },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  seller: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44 },
  related: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  relatedItem: { width: '47%' },
});
