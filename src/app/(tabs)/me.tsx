import { Redirect, router, type Href } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BadgeIcon } from '@/components/badge-icon';
import { SymbolView, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useSession } from '@/lib/session';

type Tile = { name: string; icon: IconName; path: Href; show: boolean };

// The web's account menu, which on a phone is a grid of tiles under the
// person's name (AppLayout.vue, `accountMenuItems`). The creator pages live
// here rather than in the tab bar, and the names match the web's wherever the
// app has the same page.
export default function Me() {
  const theme = useTheme();
  const { launch, signOut } = useSession();

  if (launch?.route !== 'home') return <Redirect href="/" />;

  const { me, config } = launch;
  const profilePath: Href = `/creator/${me.public_id ?? me.id}`;
  const tiles: Tile[] = [
    // Saved Sparks and videos (SAVE-01).
    { name: 'Saved', icon: 'bookmark', path: '/saved', show: true },
    { name: 'Payment Methods', icon: 'creditcard', path: '/payment-methods', show: true },
    { name: 'My Consultations', icon: 'video', path: '/consultations/mine', show: true },
    { name: 'My Purchases', icon: 'bag', path: '/shop/orders', show: config.features?.shop !== false },
    { name: 'My Shop', icon: 'storefront', path: '/shop/manage', show: config.features?.shop !== false },
    { name: 'Shop', icon: 'cart', path: '/shop', show: config.features?.shop !== false },
    { name: 'My Circles', icon: 'person.3', path: '/circles', show: config.features?.circles !== false },
    // As on the web, offered until the Verified badge is earned.
    { name: 'Get Verified', icon: 'checkmark.seal', path: '/verification', show: !me.is_verified },
    { name: 'Creator Dashboard', icon: 'square.grid.2x2', path: '/studio', show: true },
    { name: 'Creator Studio', icon: 'slider.horizontal.3', path: '/creator-studio', show: true },
    { name: 'View Profile', icon: 'person.crop.circle', path: profilePath, show: true },
    { name: 'Badges', icon: 'rosette', path: '/badges', show: true },
    { name: 'Support', icon: 'lifepreserver', path: '/support', show: true },
    { name: 'Settings', icon: 'gearshape', path: '/settings', show: true },
  ];

  // A tab has no header, so the screen keeps itself clear of the status bar;
  // the iOS-only scroll inset did nothing on Android.
  return (
    <SafeAreaView testID="tab-screen" edges={['top']} style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Avatar uri={me.profile_photo_url} name={me.name} size={56} />
          <View style={styles.headerText}>
            <View style={styles.nameRow}>
              <ThemedText numberOfLines={1} style={styles.name}>
                {me.name}
              </ThemedText>
              {(me.badges ?? []).map((badge) => (
                <BadgeIcon key={badge.slug} slug={badge.slug} name={badge.name} size={20} />
              ))}
            </View>
            <View style={styles.links}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="View your profile"
                hitSlop={8}
                onPress={() => router.push(profilePath)}>
                <ThemedText type="small" style={{ color: theme.primary }}>
                  View your profile
                </ThemedText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit profile"
                hitSlop={8}
                onPress={() => router.push('/profile/edit')}>
                <ThemedText type="small" style={{ color: theme.primary }}>
                  Edit profile
                </ThemedText>
              </Pressable>
            </View>
          </View>
        </View>

        <View style={[styles.grid, { backgroundColor: theme.backgroundElement }]}>
          {tiles
            .filter((tile) => tile.show)
            .map((tile) => (
              <Pressable
                key={tile.name}
                accessibilityRole="button"
                accessibilityLabel={tile.name}
                onPress={() => router.push(tile.path)}
                style={({ pressed }) => [
                  styles.tile,
                  { backgroundColor: theme.background, borderColor: theme.backgroundElement },
                  pressed && { opacity: 0.7 },
                ]}>
                <View style={[styles.tileIcon, { backgroundColor: `${theme.primary}1A` }]}>
                  <SymbolView name={tile.icon} tintColor={theme.primary} size={20} />
                </View>
                <ThemedText type="smallBold">{tile.name}</ThemedText>
              </Pressable>
            ))}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Log Out"
          onPress={async () => {
            await signOut();
            router.replace('/');
          }}
          style={({ pressed }) => [styles.logout, pressed && { opacity: 0.7 }]}>
          <SymbolView name="rectangle.portrait.and.arrow.right" tintColor={theme.textSecondary} size={20} />
          <ThemedText>Log Out</ThemedText>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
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
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  headerText: { flex: 1, gap: Spacing.half },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  name: { flexShrink: 1, fontSize: 20, lineHeight: 26, fontWeight: 700 },
  links: { flexDirection: 'row', gap: Spacing.three },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two + 2, borderRadius: 16, padding: Spacing.two + 4 },
  tile: {
    // A fixed half, so an odd last tile stays one column wide as on the web.
    width: '48%',
    minHeight: 88,
    borderRadius: 12,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  tileIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 48,
    paddingHorizontal: Spacing.two,
  },
});
