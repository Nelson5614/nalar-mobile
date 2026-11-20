import type { Href } from 'expo-router';
import { router, Stack } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { API_URL } from '@/lib/config';

type Section = { name: string; tab: string; icon: SymbolViewProps['name']; path?: Href; about: string };

// The web Creator Studio's tabs, in its order. A section the app has its own
// screen for opens here; the rest open that tab of the web studio until they
// do, so nothing a creator manages is out of reach from the phone.
const SECTIONS: Section[] = [
  {
    name: 'Streams',
    tab: 'streams',
    icon: 'dot.radiowaves.left.and.right',
    path: '/stream/new',
    about: 'Go live from your camera',
  },
  {
    name: 'Series',
    tab: 'series',
    icon: 'rectangle.stack',
    path: '/series/manage',
    about: 'Group videos into series',
  },
  {
    name: 'Circles',
    tab: 'circles',
    icon: 'person.3',
    path: '/circles/manage',
    about: 'Live classrooms with group chat and monthly memberships',
  },
  {
    name: 'Consultations',
    tab: 'consultations',
    icon: 'calendar',
    path: '/consultations/manage',
    about: 'Services, address and weekly hours',
  },
  {
    name: 'Subscription',
    tab: 'subscription',
    icon: 'star.circle',
    path: '/channel-subscription',
    about: 'A monthly price that unlocks all your premium content',
  },
  {
    name: 'Engagement',
    tab: 'engagement',
    icon: 'bubble.left.and.bubble.right',
    path: '/engagement',
    about: 'Polls and fan suggestions',
  },
];

export default function CreatorStudio() {
  const theme = useTheme();

  return (
    <Screen underHeader>
      <Stack.Screen options={{ headerShown: true, title: 'Creator Studio', headerBackTitle: 'Me' }} />
      {SECTIONS.map((section) => {
        const onWeb = !section.path;

        return (
          <Pressable
            key={section.tab}
            accessibilityRole="button"
            accessibilityLabel={onWeb ? `${section.name}, opens on the web` : section.name}
            onPress={() =>
              section.path
                ? router.push(section.path)
                : WebBrowser.openBrowserAsync(`${API_URL}/creator/studio?tab=${section.tab}`)
            }
            style={({ pressed }) => [
              styles.row,
              { borderColor: theme.backgroundElement },
              pressed && { opacity: 0.7 },
            ]}>
            <View style={[styles.icon, { backgroundColor: `${theme.primary}1A` }]}>
              <SymbolView name={section.icon} tintColor={theme.primary} size={20} />
            </View>
            <View style={styles.text}>
              <ThemedText type="smallBold">{section.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {onWeb ? `${section.about} · on the web` : section.about}
              </ThemedText>
            </View>
            <SymbolView
              name={onWeb ? 'arrow.up.right.square' : 'chevron.right'}
              tintColor={theme.textSecondary}
              size={16}
            />
          </Pressable>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: 1,
    minHeight: 56,
  },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
});
