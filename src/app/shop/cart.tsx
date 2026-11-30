import { router, Stack } from 'expo-router';
import { SymbolView } from '@/components/icon';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { credits, ProductImage } from '@/components/shop';
import { Button } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cart, useCart, type CartItem } from '@/lib/cart';

export default function Cart() {
  const theme = useTheme();
  const { items, total } = useCart();

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Cart', headerBackTitle: 'Back' }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        {items.length === 0 ? (
          <>
            <ThemedText themeColor="textSecondary">Your cart is empty.</ThemedText>
            <Button label="Browse the shop" onPress={() => router.replace('/shop')} />
          </>
        ) : (
          <>
            {items.map((item) => (
              <Line key={item.id} item={item} />
            ))}
            <View style={[styles.total, { borderColor: theme.backgroundElement }]}>
              <ThemedText type="smallBold">Total</ThemedText>
              <ThemedText type="smallBold">{credits(total)}</ThemedText>
            </View>
            <Button label="Check out" onPress={() => router.push('/shop/checkout')} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Line({ item }: { item: CartItem }) {
  const theme = useTheme();
  const atMost = item.inventory_count ?? Infinity;

  return (
    <View style={styles.line}>
      <ProductImage uri={item.cover_image_url} type={item.type} size={64} />
      <View style={styles.lineText}>
        <ThemedText type="smallBold" numberOfLines={2}>
          {item.title}
        </ThemedText>
        {item.creator_name ? (
          <ThemedText type="small" themeColor="textSecondary">
            {item.creator_name}
          </ThemedText>
        ) : null}
        <ThemedText type="small">{credits(item.price_credits * item.quantity)}</ThemedText>

        <View style={styles.controls}>
          {item.type === 'physical' ? (
            <>
              <Stepper
                symbol="minus"
                label={item.quantity > 1 ? `One less ${item.title}` : `Remove ${item.title}`}
                onPress={() =>
                  item.quantity > 1 ? cart.setQuantity(item.id, item.quantity - 1) : cart.remove(item.id)
                }
              />
              <ThemedText type="smallBold" accessibilityLabel={`Quantity ${item.quantity}`}>
                {item.quantity}
              </ThemedText>
              <Stepper
                symbol="plus"
                label={`One more ${item.title}`}
                disabled={item.quantity >= atMost}
                onPress={() => cart.setQuantity(item.id, item.quantity + 1)}
              />
            </>
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              Download
            </ThemedText>
          )}
          {item.type === 'digital' || item.quantity > 1 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${item.title}`}
              onPress={() => cart.remove(item.id)}
              style={styles.remove}>
              <ThemedText type="small" style={{ color: theme.danger }}>
                Remove
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function Stepper({
  symbol,
  label,
  onPress,
  disabled = false,
}: {
  symbol: 'plus' | 'minus';
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.stepper, { borderColor: theme.primary }, disabled && { opacity: 0.4 }]}>
      <SymbolView name={symbol} tintColor={theme.primary} size={16} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  line: { flexDirection: 'row', gap: Spacing.three },
  lineText: { flex: 1, gap: Spacing.one },
  controls: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  stepper: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  remove: { minHeight: 44, justifyContent: 'center' },
  total: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: Spacing.three,
  },
});
