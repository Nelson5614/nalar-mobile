import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { AuthScreen, authField, SwitchLink } from '@/components/auth-screen';
import { CreatorStrip } from '@/components/creator-showcase';
import { GoogleSignInButton } from '@/components/google-sign-in';
import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { ApiError } from '@/lib/api';
import { deviceName } from '@/lib/device';
import { api, useSession } from '@/lib/session';
import type { LoginResponse } from '@/lib/types';

export default function SignIn() {
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit() {
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      const response = await api.post<LoginResponse>('/api/v1/auth/login', {
        email: email.trim(),
        password,
        device_name: deviceName(),
      });

      if ('two_factor' in response) {
        router.push({ pathname: '/two-factor', params: { challenge: response.challenge_id } });
      } else {
        await signIn(response);
        router.replace('/');
      }
    } catch (e) {
      const apiError = e instanceof ApiError ? e : null;
      setFieldErrors(apiError?.fieldErrors ?? {});
      if (!apiError || Object.keys(apiError.fieldErrors).length === 0) {
        setError(apiError?.message ?? 'Something went wrong. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthScreen
      eyebrow="Welcome back"
      title="Pick up where you left off."
      onBack={router.canGoBack?.() ? () => router.back() : undefined}
      hero={<CreatorStrip />}
      footer={
        <SwitchLink prompt="New to Nalar?" action="Create an account" onPress={() => router.replace('/register')} />
      }>
      <GoogleSignInButton divider />
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
        placeholder="you@example.com"
        style={authField}
        error={fieldErrors.email}
      />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        onSubmitEditing={submit}
        style={authField}
        error={fieldErrors.password}
      />
      <ThemedText
        type="linkPrimary"
        accessibilityRole="link"
        style={styles.forgot}
        onPress={() => router.push('/forgot-password')}>
        Forgot your password?
      </ThemedText>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button label="Sign in" busy={busy} disabled={!email || !password} onPress={submit} />
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  forgot: { alignSelf: 'flex-end', marginTop: -Spacing.two },
});
