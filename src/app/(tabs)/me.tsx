import { Redirect, router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { Button, Screen } from '@/components/ui';
import { useSession } from '@/lib/session';

// The balance, buying and history live on the Credits tab, as on the web.
export default function Me() {
  const { launch, signOut } = useSession();

  if (launch?.route !== 'home') return <Redirect href="/" />;

  const { me, config } = launch;

  return (
    <Screen>
      <ThemedText type="subtitle">Hi, {me.name}</ThemedText>
      {config.features?.shop !== false ? (
        <>
          <Button label="Shop" variant="secondary" onPress={() => router.push('/shop')} />
          <Button label="My orders" variant="secondary" onPress={() => router.push('/shop/orders')} />
        </>
      ) : null}
      <Button label="My library" variant="secondary" onPress={() => router.push('/library')} />
      {config.features?.circles !== false ? (
        <Button label="My circles" variant="secondary" onPress={() => router.push('/circles')} />
      ) : null}
      <Button label="My consultations" variant="secondary" onPress={() => router.push('/consultations/mine')} />
      <Button label="Badges" variant="secondary" onPress={() => router.push('/badges')} />
      <Button label="Help & support" variant="secondary" onPress={() => router.push('/support')} />
      <Button label="Account settings" variant="secondary" onPress={() => router.push('/settings')} />
      <Button
        label="Sign out"
        variant="secondary"
        onPress={async () => {
          await signOut();
          router.replace('/');
        }}
      />
    </Screen>
  );
}
