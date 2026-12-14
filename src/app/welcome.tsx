import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AuthScreen, SwitchLink } from '@/components/auth-screen';
import { CreatorHero } from '@/components/creator-showcase';
import { GoogleSignInButton } from '@/components/google-sign-in';
import { SymbolView, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const OFFERS: { icon: IconName; label: string }[] = [
  { icon: 'play.rectangle', label: 'Videos' },
  { icon: 'bolt.fill', label: 'Sparks' },
  { icon: 'person.2.fill', label: 'Circles' },
  { icon: 'video.fill', label: 'Consultations' },
];

export default function Welcome() {
  const theme = useTheme();

  return (
    <AuthScreen
      eyebrow="For creators and their fans"
      title="Share what you make. Get paid by your fans."
      hero={<CreatorHero />}
      footer={
        <View style={styles.actions}>
          <Button label="Create an account" onPress={() => router.push('/register')} />
          <GoogleSignInButton />
          <SwitchLink prompt="Already on Nalar?" action="Sign in" onPress={() => router.push('/sign-in')} />
        </View>
      }>
      <View style={styles.chips}>
        {OFFERS.map((offer) => (
          <View key={offer.label} style={[styles.chip, { backgroundColor: theme.backgroundElement }]}>
            <SymbolView name={offer.icon} tintColor={theme.primary} size={15} />
            <ThemedText type="smallBold">{offer.label}</ThemedText>
          </View>
        ))}
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  actions: { gap: Spacing.three },
});
