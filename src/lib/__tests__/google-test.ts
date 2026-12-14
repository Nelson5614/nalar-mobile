import { Platform, TurboModuleRegistry } from 'react-native';

const mockConfigure = jest.fn();
const mockHasPlayServices = jest.fn();
const mockSignIn = jest.fn();
const mockSignOut = jest.fn();
let mockNativeMissing = false;
let mockLoaded = false;

jest.mock('@react-native-google-signin/google-signin', () => {
  mockLoaded = true;
  if (mockNativeMissing) {
    throw new Error("TurboModuleRegistry.getEnforcing(...): 'RNGoogleSignin' could not be found.");
  }
  return {
    GoogleSignin: {
      configure: (...a: unknown[]) => mockConfigure(...a),
      hasPlayServices: (...a: unknown[]) => mockHasPlayServices(...a),
      signIn: (...a: unknown[]) => mockSignIn(...a),
      signOut: (...a: unknown[]) => mockSignOut(...a),
    },
    isSuccessResponse: (r: { type: string }) => r.type === 'success',
    isErrorWithCode: (e: unknown) => typeof e === 'object' && e !== null && 'code' in e,
    statusCodes: {
      SIGN_IN_CANCELLED: 'cancelled',
      IN_PROGRESS: 'in_progress',
      PLAY_SERVICES_NOT_AVAILABLE: 'no_play',
    },
  };
});

const WEB = '111-web.apps.googleusercontent.com';
const IOS = '222-ios.apps.googleusercontent.com';

const load = () => {
  let lib!: typeof import('@/lib/google');
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    lib = require('@/lib/google');
  });
  return lib;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockNativeMissing = false;
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = WEB;
  process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = IOS;
  jest.replaceProperty(Platform, 'OS', 'android');
  // The native half of the package, present in a build that includes it.
  jest.spyOn(TurboModuleRegistry, 'get').mockImplementation((name) => (name === 'RNGoogleSignin' ? ({} as never) : null));
  mockHasPlayServices.mockResolvedValue(true);
  mockSignOut.mockResolvedValue(null);
});

afterAll(() => {
  delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
});

// Native Google sign-in. The token must be addressed to the web client id,
// because that is the audience the server checks (GoogleIdTokenVerifier).
describe('asking Google who the person is', () => {
  test('returns the ID token for the web client id', async () => {
    mockSignIn.mockResolvedValue({
      type: 'success',
      data: { idToken: 'id-tok' },
    });

    await expect(load().googleIdToken()).resolves.toBe('id-tok');

    expect(mockConfigure).toHaveBeenCalledWith({
      webClientId: WEB,
      iosClientId: IOS,
    });
  });

  test('offers the account picker each time, so someone can switch accounts', async () => {
    mockSignIn.mockResolvedValue({
      type: 'success',
      data: { idToken: 'id-tok' },
    });

    await load().googleIdToken();

    expect(mockSignOut.mock.invocationCallOrder[0]).toBeLessThan(mockSignIn.mock.invocationCallOrder[0]);
  });

  test('closing the picker is not an error', async () => {
    mockSignIn.mockResolvedValue({ type: 'cancelled', data: null });

    await expect(load().googleIdToken()).resolves.toBeNull();
  });

  test('a cancel reported as an error is not an error either', async () => {
    mockSignIn.mockRejectedValue({
      code: 'cancelled',
      message: 'internal detail',
    });

    await expect(load().googleIdToken()).resolves.toBeNull();
  });

  test('a phone without Google Play services gets a message it can act on', async () => {
    mockHasPlayServices.mockRejectedValue({
      code: 'no_play',
      message: 'internal detail',
    });

    await expect(load().googleIdToken()).rejects.toThrow(
      'Google sign-in needs Google Play services on this phone. Sign in with your email instead.',
    );
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  test('any other failure says so plainly, without the native detail', async () => {
    mockSignIn.mockRejectedValue({
      code: '10',
      message: 'DEVELOPER_ERROR internal detail',
    });

    const failure = load().googleIdToken();

    await expect(failure).rejects.toThrow('Google sign-in didn’t work. Please try again, or sign in with your email.');
    await expect(failure).rejects.not.toThrow(/DEVELOPER_ERROR/);
  });

  test('a success with no token is a failure', async () => {
    mockSignIn.mockResolvedValue({ type: 'success', data: { idToken: null } });

    await expect(load().googleIdToken()).rejects.toThrow('Google sign-in didn’t work.');
  });
});

describe('whether the button shows', () => {
  test('on Android, once the web client id is set', () => {
    expect(load().googleAvailable()).toBe(true);
  });

  test('not without the web client id', () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

    expect(load().googleAvailable()).toBe(false);
  });

  test('on iPhone only with the iOS client id too, which the build needs for its return address', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    expect(load().googleAvailable()).toBe(true);

    delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    expect(load().googleAvailable()).toBe(false);
  });

  test('not in a build made before Google sign-in was added, which would crash', () => {
    jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue(null);
    mockNativeMissing = true;
    jest.resetModules();
    mockLoaded = false;
    const lib = load();

    expect(lib.googleAvailable()).toBe(false);
    // Not even loaded: in a development build the failed lookup shows as an
    // uncaught error over the screen, even though it is caught.
    expect(mockLoaded).toBe(false);
    return expect(lib.googleIdToken()).rejects.toThrow('Google sign-in didn’t work.');
  });

  test('not on the web', () => {
    jest.replaceProperty(Platform, 'OS', 'web');

    expect(load().googleAvailable()).toBe(false);
  });
});
