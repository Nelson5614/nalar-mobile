import { requireOptionalNativeModule } from 'expo';

type Clipboard = typeof import('expo-clipboard');

let loaded: Clipboard | null | undefined;

// A development build made before expo-clipboard was added has no native half,
// and loading the package there throws, which a development build shows as a
// red error even when caught. So the native module is looked for first.
function clipboard(): Clipboard | null {
  if (loaded === undefined) {
    loaded = null;
    if (requireOptionalNativeModule('ExpoClipboard')) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        loaded = require('expo-clipboard') as Clipboard;
      } catch {
        loaded = null;
      }
    }
  }
  return loaded;
}

/** Whether this build of the app can copy at all. */
export const canCopy = (): boolean => clipboard() !== null;

/** Copies text, and says whether it worked. */
export async function copyText(text: string): Promise<boolean> {
  const lib = clipboard();
  if (!lib) return false;
  try {
    await lib.setStringAsync(text);
    return true;
  } catch {
    return false;
  }
}
