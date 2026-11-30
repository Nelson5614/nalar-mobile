import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type SheetOption = { text: string; destructive?: boolean; onPress: () => void };

/**
 * A list of choices sliding up from the bottom, with a Cancel. For menus of
 * more than three choices: Android's own dialog shows three buttons at most,
 * so the rest, Cancel included, went missing and the menu could not be closed.
 * Tapping outside it or the back button closes it too.
 */
export function OptionsSheet({
  visible,
  title,
  message,
  options,
  onClose,
}: {
  visible: boolean;
  title: string;
  message?: string;
  options: SheetOption[];
  onClose: () => void;
}) {
  const theme = useTheme();

  return (
    <Modal testID="options-sheet" visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.backdrop} onPress={onClose} />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: theme.background }]}>
        <View style={styles.head}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {title}
          </ThemedText>
          {message ? (
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={3}>
              {message}
            </ThemedText>
          ) : null}
        </View>
        {options.map((option) => (
          <Pressable
            key={option.text}
            accessibilityRole="button"
            accessibilityLabel={option.text}
            onPress={() => {
              onClose();
              option.onPress();
            }}
            style={({ pressed }) => [
              styles.row,
              { borderTopColor: theme.backgroundElement },
              pressed && { backgroundColor: theme.backgroundElement },
            ]}>
            <ThemedText style={option.destructive ? { color: theme.danger } : undefined}>{option.text}</ThemedText>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          onPress={onClose}
          style={({ pressed }) => [
            styles.row,
            styles.cancel,
            { backgroundColor: theme.backgroundElement },
            pressed && { opacity: 0.7 },
          ]}>
          <ThemedText type="smallBold">Cancel</ThemedText>
        </Pressable>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: Spacing.two },
  head: { padding: Spacing.three, gap: Spacing.half, alignItems: 'center' },
  row: {
    minHeight: 52,
    justifyContent: 'center',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
  },
  cancel: { marginTop: Spacing.two, marginHorizontal: Spacing.three, borderRadius: 12, borderTopWidth: 0 },
});
