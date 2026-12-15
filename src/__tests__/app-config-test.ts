import type { ExpoConfig } from 'expo/config';

import appJson from '../../app.json';
import withLinks from '../../app.config';

const build = (apiUrl?: string) => {
  const before = process.env.EXPO_PUBLIC_API_URL;
  if (apiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = apiUrl;
  try {
    return withLinks({ config: appJson.expo as ExpoConfig } as never) as ExpoConfig;
  } finally {
    if (before === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = before;
  }
};

// LINK-03. A build asks the phone for the links of the site it talks to: the
// production build for nalar.africa, a preview build for staging.
describe('the links each build claims', () => {
  test('the store build claims nalar.africa on iOS', () => {
    const config = build('https://nalar.africa');

    // Only the address share links use: a www twin that redirects would fail
    // verification, and on older Android one failure sends every link to the browser.
    expect(config.ios?.associatedDomains).toEqual(['applinks:nalar.africa', 'webcredentials:nalar.africa']);
    // Everything else in app.json stays as it was.
    expect(config.ios?.bundleIdentifier).toBe('africa.nalar.app');
    expect(config.scheme).toBe('nalar');
  });

  test('and on Android, verified, for the pages the app can show', () => {
    const [filter] = build('https://nalar.africa').android?.intentFilters ?? [];

    expect(filter.autoVerify).toBe(true);
    expect(filter.action).toBe('VIEW');
    expect(filter.category).toEqual(['BROWSABLE', 'DEFAULT']);

    const data = filter.data as { scheme: string; host: string; path?: string; pathPrefix?: string }[];
    expect(new Set(data.map((d) => d.host))).toEqual(new Set(['nalar.africa']));
    expect(data.every((d) => d.scheme === 'https')).toBe(true);

    const prefixes = data.map((d) => d.pathPrefix ?? d.path);
    for (const path of ['/', '/watch/', '/sparks', '/creator/', '/consultations/', '/streams', '/conversations']) {
      expect(prefixes).toContain(path);
    }
    // Buying credits finishes in the browser where it started.
    expect(prefixes.some((p) => p?.startsWith('/credits'))).toBe(false);
    expect(build('https://nalar.africa').android?.package).toBe('africa.nalar.app');
  });

  test('a preview build claims the staging site instead', () => {
    expect(build('https://nalar.co.ls').ios?.associatedDomains).toContain('applinks:nalar.co.ls');
  });

  test('a development build on a local address claims nothing', () => {
    expect(build('http://192.168.8.16:8000').ios?.associatedDomains).toBeUndefined();
    expect(build(undefined).android?.intentFilters).toBeUndefined();
  });
});

// Sharing the phone's screen in a call needs LiveKit's screen-share service and
// Android's permission to capture the screen from it.
describe('screen sharing on Android', () => {
  test('the call plugin runs its screen-share service', () => {
    const plugins = build(undefined).plugins ?? [];
    const livekit = plugins.find((p) => Array.isArray(p) && p[0] === '@livekit/react-native-expo-plugin');

    expect(livekit).toEqual(['@livekit/react-native-expo-plugin', { android: { enableScreenShareService: true } }]);
  });

  test('the app asks for the permissions that service needs', () => {
    expect(build(undefined).android?.permissions).toEqual(
      expect.arrayContaining([
        'android.permission.FOREGROUND_SERVICE',
        'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION',
      ]),
    );
  });
});

// Google sign-in. On iPhone, Google hands the person back to the app through a
// URL scheme made from the iOS client id, which has to be in the build.
describe('Google sign-in', () => {
  const withIosClient = (iosClientId: string | undefined, apiUrl?: string) => {
    const before = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    if (iosClientId === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    else process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = iosClientId;
    try {
      return build(apiUrl);
    } finally {
      if (before === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
      else process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = before;
    }
  };
  const googlePlugin = (config: ExpoConfig) =>
    (config.plugins ?? []).find((p) => (Array.isArray(p) ? p[0] : p) === '@react-native-google-signin/google-signin');

  test('the iOS return address is the iOS client id turned around', () => {
    const config = withIosClient('222-abc.apps.googleusercontent.com');

    expect(googlePlugin(config)).toEqual([
      '@react-native-google-signin/google-signin',
      { iosUrlScheme: 'com.googleusercontent.apps.222-abc' },
    ]);
  });

  test('alongside the links a store build claims', () => {
    const config = withIosClient('222-abc.apps.googleusercontent.com', 'https://nalar.africa');

    expect(googlePlugin(config)).toBeDefined();
    expect(config.ios?.associatedDomains).toContain('applinks:nalar.africa');
  });

  test('without an iOS client id the build leaves Google out', () => {
    expect(googlePlugin(withIosClient(undefined))).toBeUndefined();
  });
});

// Picture-in-picture needs expo-video's native setting, so it is part of the build.
describe('picture-in-picture', () => {
  test('the build lets video play in a small window over other apps', () => {
    const plugin = (build('https://nalar.africa').plugins ?? []).find(
      (entry) => entry === 'expo-video' || (Array.isArray(entry) && entry[0] === 'expo-video'),
    );

    expect(Array.isArray(plugin) ? plugin[1] : null).toMatchObject({ supportsPictureInPicture: true });
  });
});

