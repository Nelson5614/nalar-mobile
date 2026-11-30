import { Image } from 'expo-image';
import { useState, type PropsWithChildren } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type KeyboardAvoidingViewProps,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function Screen({
  children,
  centered = false,
  underHeader = false,
}: PropsWithChildren<{ centered?: boolean; underHeader?: boolean }>) {
  const theme = useTheme();

  // A pushed screen sits under the see-through navigation bar, so iOS pads the
  // scroll view for the bar and the status bar both, as the other pushed
  // screens do.
  if (underHeader) {
    return (
      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    );
  }

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScrollView
        contentContainerStyle={[styles.content, centered && styles.centered]}
        keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  busy?: boolean;
  disabled?: boolean;
  // When several buttons share a label, this says which one is meant.
  accessibilityLabel?: string;
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  busy = false,
  disabled = false,
  accessibilityLabel,
}: ButtonProps) {
  const theme = useTheme();
  const primary = variant === 'primary';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? { backgroundColor: theme.primary } : { borderColor: theme.primary, borderWidth: 1 },
        (pressed || disabled) && { opacity: 0.6 },
      ]}>
      {busy ? (
        <ActivityIndicator color={primary ? '#fff' : theme.primary} />
      ) : (
        <ThemedText type="smallBold" style={{ color: primary ? '#fff' : theme.primary }}>
          {label}
        </ThemedText>
      )}
    </Pressable>
  );
}

export function Field({ label, error, style, ...input }: TextInputProps & { label: string; error?: string }) {
  const theme = useTheme();

  return (
    <View style={styles.field}>
      <ThemedText type="small">{label}</ThemedText>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={theme.textSecondary}
        {...input}
        // A passed style adds to the field's own (a taller box, say) rather
        // than replacing it and losing the background.
        style={[
          styles.input,
          {
            color: theme.text,
            backgroundColor: theme.backgroundElement,
            borderColor: error ? theme.danger : 'transparent',
          },
          style,
        ]}
      />
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

type CheckboxProps = { label: string; checked: boolean; onChange: (checked: boolean) => void; error?: string };

export function Checkbox({ label, checked, onChange, error }: CheckboxProps) {
  const theme = useTheme();

  return (
    <View style={styles.field}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked }}
        onPress={() => onChange(!checked)}
        style={styles.checkRow}>
        <View
          style={[
            styles.box,
            { borderColor: error ? theme.danger : theme.primary },
            checked && { backgroundColor: theme.primary },
          ]}>
          {checked ? (
            <ThemedText type="smallBold" style={{ color: '#fff' }}>
              ✓
            </ThemedText>
          ) : null}
        </View>
        <ThemedText type="small" style={styles.checkLabel}>
          {label}
        </ThemedText>
      </Pressable>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

type ToggleProps = { label: string; value: boolean; onChange: (on: boolean) => void };

/**
 * An on/off switch drawn in JS, like the web's toggle. The native iOS Switch
 * stopped responding to taps on newer iOS, so the app does not rely on it.
 */
export function Toggle({ label, value, onChange }: ToggleProps) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      hitSlop={8}
      onPress={() => onChange(!value)}
      style={[styles.track, { backgroundColor: value ? theme.primary : theme.backgroundSelected }]}>
      <View style={[styles.thumb, value && styles.thumbOn]} />
    </Pressable>
  );
}

/** A person's round photo, or a grey circle with a silhouette when they have none. */
/**
 * Lifts what it holds above the on-screen keyboard, on both platforms. Android
 * apps draw edge to edge, so the window no longer shrinks for the keyboard and
 * a chat box at the bottom was covered while typing.
 */
export function KeyboardLift({ children, ...props }: Omit<KeyboardAvoidingViewProps, 'testID' | 'behavior'>) {
  return (
    <KeyboardAvoidingView testID="keyboard-lift" behavior="padding" {...props}>
      {children}
    </KeyboardAvoidingView>
  );
}

/** "Sarah Creator" reads as SC, one name as its first letter, as the web's avatars do. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return `${first}${last}`.toUpperCase();
}

/**
 * A person's photo over their initials. The initials show while the photo
 * loads, when there is none, and when it cannot load, so a face is never an
 * empty circle.
 */
export function Avatar({ uri, name, size = 40 }: { uri?: string | null; name: string; size?: number }) {
  const theme = useTheme();
  const round = { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.backgroundElement };
  // Remembers which photo failed, so a different one gets its own chance.
  const [failed, setFailed] = useState<string | null>(null);
  const showPhoto = Boolean(uri) && failed !== uri;

  return (
    <View
      testID={showPhoto ? undefined : `avatar-placeholder-${name}`}
      style={[round, styles.avatarPlaceholder, styles.avatarClip]}>
      <ThemedText
        style={{ fontSize: size * 0.38, lineHeight: size * 0.5, fontWeight: 700, color: theme.textSecondary }}>
        {initialsOf(name)}
      </ThemedText>
      {showPhoto ? (
        <Image
          testID={`avatar-photo-${name}`}
          accessibilityIgnoresInvertColors
          source={{ uri: uri! }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          onError={() => setFailed(uri ?? null)}
        />
      ) : null}
    </View>
  );
}

export function ErrorText({ children }: PropsWithChildren) {
  return (
    <ThemedText type="small" themeColor="danger" accessibilityRole="alert">
      {children}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  track: { width: 51, height: 31, borderRadius: 16, padding: 2, justifyContent: 'center' },
  thumb: {
    width: 27,
    height: 27,
    borderRadius: 14,
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  thumbOn: { alignSelf: 'flex-end' },
  avatarPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  avatarClip: { overflow: 'hidden' },
  content: { flexGrow: 1, padding: Spacing.four, gap: Spacing.three },
  centered: { justifyContent: 'center' },
  button: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  field: { gap: Spacing.one },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: Spacing.three, fontSize: 16 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkLabel: { flex: 1 },
});
