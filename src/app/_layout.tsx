import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { CallProvider } from '@/components/call';
import { SessionProvider, useSession } from '@/lib/session';

SplashScreen.preventAutoHideAsync();

function Navigator() {
  const { launch } = useSession();

  useEffect(() => {
    if (launch) SplashScreen.hideAsync();
  }, [launch]);

  // A video call sits above every screen, so it can shrink to a floating
  // window while the person carries on in the app.
  return (
    <CallProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </CallProvider>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <SessionProvider>
        <Navigator />
      </SessionProvider>
    </ThemeProvider>
  );
}
