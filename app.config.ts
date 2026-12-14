import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * LINK-03. app.json plus the links this build asks the phone to open in the
 * app. The site is the one the build talks to (EXPO_PUBLIC_API_URL, set per
 * profile in eas.json), so a preview build claims staging and the store build
 * claims nalar.africa. The site must vouch back from its .well-known files,
 * which the admin switches on in Settings; until then links open in the browser.
 *
 * Keep these in step with the server's App\Support\MobileApp::APP_PATHS and
 * src/lib/deep-link.ts. Buying credits and payment returns are left out on
 * purpose: they finish in the browser where they started.
 */
const PATH_PREFIXES = [
  '/watch/',
  '/share/media/',
  '/media/',
  '/sparks',
  '/streams',
  '/creator/',
  '/consultations/',
  '/my/consultations',
  '/conversations',
  '/notifications',
  '/badges',
  '/support',
  '/library/purchases',
  '/my/shop',
  '/verification',
];

// Only a real https site can prove the app is its own; a local address cannot.
// The one host every share link uses (the server's APP_URL). A www twin is not
// claimed: it usually redirects, verification does not follow redirects, and
// on Android 11 and older one failed host sends every link to the browser.
function linkHosts(apiUrl: string | undefined): string[] {
  const host = /^https:\/\/([^/:]+)\/?$/i.exec(apiUrl ?? '')?.[1]?.toLowerCase();

  return host ? [host] : [];
}

// Google hands the person back to the iPhone app at the iOS client id turned
// around (`123-abc.apps.googleusercontent.com` becomes
// `com.googleusercontent.apps.123-abc`). With no iOS client id the button is
// hidden on iPhone (src/lib/google.ts), so the build leaves Google out.
function withGoogle(config: ExpoConfig): ExpoConfig {
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (!clientId) return config;

  const scheme = clientId.split('.').reverse().join('.');

  return {
    ...config,
    plugins: [...(config.plugins ?? []), ['@react-native-google-signin/google-signin', { iosUrlScheme: scheme }]],
  };
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const hosts = linkHosts(process.env.EXPO_PUBLIC_API_URL);
  const base = withGoogle(config as ExpoConfig);
  if (hosts.length === 0) return base;

  return {
    ...base,
    ios: {
      ...base.ios,
      associatedDomains: [...hosts.map((host) => `applinks:${host}`), `webcredentials:${hosts[0]}`],
    },
    android: {
      ...base.android,
      intentFilters: [
        {
          action: 'VIEW',
          autoVerify: true,
          category: ['BROWSABLE', 'DEFAULT'],
          data: hosts.flatMap((host) => [
            { scheme: 'https', host, path: '/' },
            ...PATH_PREFIXES.map((pathPrefix) => ({ scheme: 'https', host, pathPrefix })),
          ]),
        },
      ],
    },
  };
};
