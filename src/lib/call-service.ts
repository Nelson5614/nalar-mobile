import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type CallServiceModule = {
  start(title: string): void;
  stop(): void;
};

// Android only (modules/call-service). Missing on iPhone and on builds made
// before it existed; the call then runs as it always did.
const native = requireOptionalNativeModule<CallServiceModule>('NalarCallService');

/**
 * Shows "call in progress" and keeps Nalar running while it is in the
 * background, so Android does not pause a live call: its screen share prompt
 * and switching apps both send Nalar to the background.
 */
export function startCallService(title: string) {
  if (Platform.OS !== 'android' || !native) return;
  try {
    native.start(title);
  } catch {
    // Android can refuse (no camera or microphone permission); the call goes on in the foreground.
  }
}

export function stopCallService() {
  if (Platform.OS !== 'android' || !native) return;
  try {
    native.stop();
  } catch {
    // Already stopped.
  }
}
