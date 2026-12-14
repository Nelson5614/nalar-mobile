import type * as GoogleSignInModule from '@react-native-google-signin/google-signin';
import { Platform, TurboModuleRegistry } from 'react-native';

/** A failure whose message was written for the person, so it can be shown. */
export class GoogleSignInError extends Error {
  name = 'GoogleSignInError';
}

const FAILED = 'Google sign-in didn’t work. Please try again, or sign in with your email.';
const NO_PLAY = 'Google sign-in needs Google Play services on this phone. Sign in with your email instead.';

// Read whole, as written, so Metro can put the values into the bundle.
const webClientId = () => process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const iosClientId = () => process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

// Loaded on first use, and only when the build has the package's native half.
// A build made before it was added has none, and even a caught failure to load
// it shows in a development build as an uncaught error over the screen.
let loaded: typeof GoogleSignInModule | null | undefined;
function google(): typeof GoogleSignInModule | null {
  if (loaded === undefined) {
    loaded = null;
    if (TurboModuleRegistry.get('RNGoogleSignin')) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        loaded = require('@react-native-google-signin/google-signin') as typeof GoogleSignInModule;
      } catch {
        loaded = null;
      }
    }
  }

  return loaded;
}

/**
 * The button only shows once this build can finish a sign-in: the web client
 * id everywhere (the server checks the token was made for it), and on iPhone
 * the iOS client id too, whose URL scheme app.config.ts puts in the build,
 * and only in a build that has the package's native half.
 */
export function googleAvailable(): boolean {
  if (!google()) return false;
  if (Platform.OS === 'android') return Boolean(webClientId());
  if (Platform.OS === 'ios') return Boolean(webClientId() && iosClientId());

  return false;
}

/**
 * Google's ID token for the person, or null when they close the picker.
 * Throws GoogleSignInError, whose message is safe to show; the native detail
 * stays out of the screen.
 */
export async function googleIdToken(): Promise<string | null> {
  const lib = google();
  if (!lib) throw new GoogleSignInError(FAILED);
  const { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } = lib;

  GoogleSignin.configure({ webClientId: webClientId(), iosClientId: iosClientId() });

  try {
    if (Platform.OS === 'android') await GoogleSignin.hasPlayServices();
    // Without this Google signs straight back in to the last account, so
    // someone with two accounts could never pick the other one.
    await GoogleSignin.signOut().catch(() => {});

    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) return null;
    if (!response.data.idToken) throw new GoogleSignInError(FAILED);

    return response.data.idToken;
  } catch (e) {
    if (e instanceof GoogleSignInError) throw e;
    if (isErrorWithCode(e) && e.code === statusCodes.SIGN_IN_CANCELLED) return null;
    if (isErrorWithCode(e) && e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) throw new GoogleSignInError(NO_PLAY);

    throw new GoogleSignInError(FAILED);
  }
}
