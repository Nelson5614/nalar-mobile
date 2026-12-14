import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { OrLine } from '@/components/auth-screen';
import { ThemedText } from '@/components/themed-text';
import { ErrorText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { deviceName } from '@/lib/device';
import { ApiError } from '@/lib/api';
import { GoogleSignInError, googleAvailable, googleIdToken } from '@/lib/google';
import { api, useSession } from '@/lib/session';
import type { LoginResponse } from '@/lib/types';

// Google's own mark, as its sign-in branding asks for.
const GOOGLE_G = require('@/../assets/images/google-g.svg');

/**
 * Continue with Google: Google's ID token goes to POST /api/v1/auth/google,
 * which applies the web's account rules and answers like a password login,
 * a two-step challenge included. Hidden until this build is set up for it.
 */
export function GoogleSignInButton({ divider = false }: { divider?: boolean }) {
  const { signIn } = useSession();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!googleAvailable()) return null;

  async function continueWithGoogle() {
    setBusy(true);
    setError('');
    try {
      const idToken = await googleIdToken();
      if (!idToken) return;

      const response = await api.post<LoginResponse>('/api/v1/auth/google', {
        id_token: idToken,
        device_name: deviceName(),
      });

      if ('two_factor' in response) {
        router.push({
          pathname: '/two-factor',
          params: { challenge: response.challenge_id },
        });
      } else {
        await signIn(response);
        router.replace('/');
      }
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Continue with Google"
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={continueWithGoogle}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: theme.background, borderColor: theme.backgroundSelected },
          pressed && { opacity: 0.6 },
        ]}>
        {busy ? (
          <ActivityIndicator color={theme.text} />
        ) : (
          <>
            <Image source={GOOGLE_G} style={styles.g} contentFit="contain" testID="google-logo" accessible={false} />
            <ThemedText type="smallBold">Continue with Google</ThemedText>
          </>
        )}
      </Pressable>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {divider ? <OrLine label="or with email" /> : null}
    </>
  );
}

function messageFor(e: unknown): string {
  if (e instanceof GoogleSignInError) return e.message;
  if (e instanceof ApiError) return Object.values(e.fieldErrors)[0] ?? e.message;

  return 'Something went wrong. Please try again.';
}

const styles = StyleSheet.create({
  button: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  g: { width: 20, height: 20 },
});
