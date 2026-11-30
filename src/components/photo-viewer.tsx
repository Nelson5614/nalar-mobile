import { Image } from 'expo-image';
import { SymbolView } from '@/components/icon';
import { Modal, Pressable, StyleSheet } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

// The phone's real insets come from initialWindowMetrics; this only stands in where there are none (tests).
const NO_INSETS = { frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

type Props = { uri: string | null; label: string; onClose: () => void };

/** The whole photo on black, as the chat shows a sent photo. Open while `uri` is set. */
export function PhotoViewer({ uri, label, onClose }: Props) {
  return (
    <Modal visible={uri !== null} animationType="fade" onRequestClose={onClose}>
      {/* A modal is its own window, so it needs its own provider to know the notch and status bar. */}
      <SafeAreaProvider initialMetrics={initialWindowMetrics ?? NO_INSETS}>
        <SafeAreaView style={styles.viewer}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close photo"
            hitSlop={8}
            onPress={onClose}
            style={styles.close}>
            <SymbolView name="xmark" tintColor="#fff" size={18} weight="semibold" />
          </Pressable>
          {uri ? (
            <Image
              source={uri}
              style={styles.fill}
              contentFit="contain"
              accessible
              accessibilityRole="image"
              accessibilityLabel={label}
            />
          ) : null}
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  viewer: { flex: 1, backgroundColor: '#000' },
  close: {
    alignSelf: 'flex-start',
    margin: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fill: { flex: 1 },
});
