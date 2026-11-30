import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from '@/components/icon';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import type { ShopProduct } from '@/lib/types';

export const credits = (amount: number) => `${amount} ${amount === 1 ? 'credit' : 'credits'}`;

/** A physical product the seller has none of. A null count means unlimited. */
export const isSoldOut = (product: Pick<ShopProduct, 'type' | 'inventory_count'>) =>
  product.type === 'physical' && product.inventory_count !== null && product.inventory_count <= 0;

/** The product's picture, or a grey square with a bag or a document. */
export function ProductImage({ uri, type, size }: { uri: string | null; type: string; size?: number }) {
  const theme = useTheme();
  const box = size ? { width: size, height: size } : styles.square;

  return uri ? (
    <Image accessibilityIgnoresInvertColors source={{ uri }} style={[box, styles.image]} contentFit="cover" />
  ) : (
    <View style={[box, styles.image, styles.placeholder, { backgroundColor: theme.backgroundElement }]}>
      <SymbolView
        name={type === 'digital' ? 'doc.text' : 'bag'}
        tintColor={theme.textSecondary}
        size={size ? size * 0.4 : 32}
      />
    </View>
  );
}

export function ProductCard({ product, onPress }: { product: ShopProduct; onPress: () => void }) {
  const price = Number(product.price_credits);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${product.title}, ${credits(price)}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}>
      <ProductImage uri={product.cover_image_url} type={product.type} />
      <ThemedText type="smallBold" numberOfLines={2}>
        {product.title}
      </ThemedText>
      <ThemedText type="small">{credits(price)}</ThemedText>
      {product.creator ? (
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {product.creator.name}
        </ThemedText>
      ) : null}
      {isSoldOut(product) ? (
        <ThemedText type="small" themeColor="danger">
          Sold out
        </ThemedText>
      ) : null}
    </Pressable>
  );
}

/** For a screen's header: the cart, with how many things are in it. */
export function CartButton() {
  const theme = useTheme();
  const { count } = useCart();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count ? `Cart, ${count} ${count === 1 ? 'item' : 'items'}` : 'Cart'}
      onPress={() => router.push('/shop/cart')}
      hitSlop={8}
      style={styles.cartButton}>
      <SymbolView name="cart" tintColor={theme.primary} size={24} />
      {count ? (
        <View style={[styles.badge, { backgroundColor: theme.primary }]}>
          <ThemedText type="small" style={styles.badgeText}>
            {count > 99 ? '99+' : count}
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, gap: Spacing.one },
  square: { width: '100%', aspectRatio: 1 },
  image: { borderRadius: 12 },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  cartButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: 4,
    right: 0,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 11, lineHeight: 14 },
});
