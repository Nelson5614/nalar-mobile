import { resolveSystemPath } from '@/lib/deep-link';

/**
 * Expo Router calls this with every link the phone hands the app
 * (expo-router getLinkingConfig and link/linking): a nalar web link (LINK-03)
 * or the app's own nalar:// one. The answer is the screen to open.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  return resolveSystemPath(path, initial);
}
