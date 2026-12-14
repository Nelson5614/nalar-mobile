import { Image } from 'expo-image';
import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SymbolView } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { KeyboardLift } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

const LOGO = require('@/../assets/images/nalar-logo.png');
const LOGO_DARK = require('@/../assets/images/nalar-logo-dark.png');
const GLOW = require('@/../assets/images/logo-glow.png');

/** Taller, rounder fields for the sign-in screens; passed as a Field's style. */
export const authField = { minHeight: 54, borderRadius: 14 } as const;

type Props = PropsWithChildren<{
  eyebrow: string;
  title: string;
  subtitle?: string;
  /** Sits under the form, such as "New to Nalar? Create an account". */
  footer?: ReactNode;
  /** These screens have no navigation bar, so they draw their own way back. */
  onBack?: () => void;
  /** Between the logo and the heading: what says Nalar is for creators. */
  hero?: ReactNode;
}>;

/**
 * The look the sign-in screens share, after the web's: the logo over a soft
 * teal glow, a small teal heading, a large title and a quieter line under it.
 */
export function AuthScreen({ eyebrow, title, subtitle, footer, onBack, hero, children }: Props) {
  const theme = useTheme();
  const scheme = useColorScheme();

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
      <Image
        source={GLOW}
        tintColor={theme.primary}
        style={[styles.glow, { opacity: scheme === 'dark' ? 0.35 : 0.22 }]}
        accessible={false}
      />
      <KeyboardLift style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.top}>
            {onBack ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                hitSlop={8}
                onPress={onBack}
                style={({ pressed }) => [
                  styles.back,
                  { backgroundColor: theme.backgroundElement },
                  pressed && { opacity: 0.6 },
                ]}>
                <SymbolView name="chevron.left" tintColor={theme.text} size={18} />
              </Pressable>
            ) : null}
            <Image
              source={scheme === 'dark' ? LOGO_DARK : LOGO}
              style={styles.logo}
              contentFit="contain"
              accessibilityLabel="Nalar"
            />
          </View>
          {hero ? <View style={styles.hero}>{hero}</View> : null}
          <View style={styles.heading}>
            <ThemedText type="smallBold" themeColor="primary" style={styles.eyebrow}>
              {eyebrow.toUpperCase()}
            </ThemedText>
            <ThemedText style={styles.title}>{title}</ThemedText>
            {subtitle ? (
              <ThemedText themeColor="textSecondary" style={styles.subtitle}>
                {subtitle}
              </ThemedText>
            ) : null}
          </View>
          <View style={styles.form}>{children}</View>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </ScrollView>
      </KeyboardLift>
    </SafeAreaView>
  );
}

/** "or with email" between Google and the form. */
export function OrLine({ label }: { label: string }) {
  const theme = useTheme();

  return (
    <View style={styles.orLine}>
      <View style={[styles.rule, { backgroundColor: theme.backgroundSelected }]} />
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <View style={[styles.rule, { backgroundColor: theme.backgroundSelected }]} />
    </View>
  );
}

/** A question and its answer as a link: "New to Nalar? Create an account". */
export function SwitchLink({ prompt, action, onPress }: { prompt: string; action: string; onPress: () => void }) {
  return (
    <View style={styles.switchRow}>
      <ThemedText type="small" themeColor="textSecondary">
        {prompt}
      </ThemedText>
      <ThemedText type="smallBold" themeColor="primary" accessibilityRole="link" onPress={onPress} suppressHighlighting>
        {action}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  glow: { position: 'absolute', top: -140, alignSelf: 'center', width: 520, height: 520 },
  content: { flexGrow: 1, paddingHorizontal: Spacing.four, paddingTop: Spacing.five, paddingBottom: Spacing.four },
  top: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  logo: { width: 132, height: 28 },
  hero: { marginTop: Spacing.four },
  heading: { marginTop: Spacing.four, gap: Spacing.two },
  eyebrow: { letterSpacing: 1.4, fontSize: 12 },
  title: { fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 16, lineHeight: 23 },
  form: { marginTop: Spacing.four, gap: Spacing.three },
  footer: { marginTop: 'auto', paddingTop: Spacing.four },
  orLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  rule: { flex: 1, height: StyleSheet.hairlineWidth * 2 },
  switchRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: Spacing.one, paddingVertical: Spacing.two },
});
