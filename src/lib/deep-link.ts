import * as WebBrowser from 'expo-web-browser';

import { API_URL } from '@/lib/config';
import { tokenStore } from '@/lib/token-store';

/**
 * LINK-03. A nalar link tapped anywhere on the phone (WhatsApp, mail, a
 * browser) opens here when the app is installed. The site vouches for the app
 * in its .well-known files (the server's App\Support\MobileApp lists the paths
 * it claims), and app.config.ts asks the phone for the same ones.
 *
 * The web's paths differ from the app's screens, so each is mapped here. A
 * claimed path the app has no screen for opens in the browser instead.
 */

type Link = { kind: 'app'; path: string } | { kind: 'web'; url: string } | { kind: 'pass' };

const ID = '([\\w-]+)';
// The creator's own tools that share /creator/ with creator profiles.
const WEB_ONLY_UNDER_CREATOR = '(?!(?:dashboard|studio|onboard|apply|application|media)(?:/|$))';

const RULES: [RegExp, (...ids: string[]) => string][] = [
  [/^$/, () => '/home'],
  [new RegExp(`^/(?:watch|share/media|media)/${ID}$`), (id) => `/watch/${id}`],
  [/^\/sparks$/, () => '/sparks'],
  [new RegExp(`^/sparks/${ID}$`), (id) => `/spark/${id}?shared=1`],
  [/^\/streams(?:\/discover)?$/, () => '/streams'],
  [new RegExp(`^/streams/${ID}$`), (id) => `/stream/${id}`],
  [new RegExp(`^/creator/${WEB_ONLY_UNDER_CREATOR}${ID}$`), (creator) => `/creator/${creator}`],
  [new RegExp(`^/creator/${ID}/series/${ID}$`), (_creator, series) => `/series/${series}`],
  [
    new RegExp(`^/creator/${ID}/circles/${ID}(?:/chat|/sessions/${ID}/live)?$`),
    (_creator, circle) => `/circle/${circle}`,
  ],
  // The app's shop lists every creator's products, so a creator's shop opens their profile.
  [new RegExp(`^/creator/${ID}/shop$`), (creator) => `/creator/${creator}`],
  [new RegExp(`^/creator/${ID}/shop/${ID}$`), (_creator, product) => `/shop/${product}`],
  [new RegExp(`^/creator/${ID}/consultations(?:/${ID}/book)?$`), (creator) => `/consultations/${creator}`],
  [new RegExp(`^/consultations/${ID}/join$`), (booking) => `/consultations/${booking}/join`],
  [new RegExp(`^/consultations/${ID}/room$`), (booking) => `/consultations/room?booking=${booking}`],
  [/^\/my\/consultations$/, () => '/consultations/mine'],
  [/^\/(?:conversations|notifications)$/, () => '/inbox'],
  [new RegExp(`^/conversations/${ID}$`), (id) => `/conversation/${id}`],
  [new RegExp(`^/badges(?:/${ID})?$`), () => '/badges'],
  [/^\/support$/, () => '/support'],
  [/^\/library\/purchases$/, () => '/library'],
  [/^\/my\/shop$/, () => '/shop/manage'],
  [/^\/verification$/, () => '/verification'],
];

/** The site the app was built against, and its www twin. */
function ourHosts(): string[] {
  const host = /^https:\/\/([^/:]+)/i.exec(API_URL)?.[1]?.toLowerCase();
  if (!host) return [];

  return host.startsWith('www.') ? [host, host.slice(4)] : [host, `www.${host}`];
}

export function webLinkToAppPath(url: string): Link {
  // Parsed by hand: React Native's URL does not implement pathname or host.
  const match = /^https:\/\/([^/?#]+)([^?#]*)/i.exec(url);
  if (!match || !ourHosts().includes(match[1].toLowerCase())) return { kind: 'pass' };

  const path = match[2].replace(/\/+$/, '');
  for (const [pattern, toApp] of RULES) {
    const found = pattern.exec(path);
    if (found) return { kind: 'app', path: toApp(...found.slice(1)) };
  }

  return { kind: 'web', url };
}

// A link opened while signed out waits here for sign-in, then the launch gate
// (app/index.tsx) sends the person on. Held for a while only, so a link
// someone gave up on does not ambush them days later.
const KEEP_FOR_MS = 15 * 60 * 1000;
let pending: { path: string; at: number } | null = null;

export const pendingLink = {
  set(path: string) {
    pending = { path, at: Date.now() };
  },
  peek(): string | null {
    return pending && Date.now() - pending.at < KEEP_FOR_MS ? pending.path : null;
  },
  clear() {
    pending = null;
  },
};

type Deps = { hasToken: () => Promise<boolean>; openWeb: (url: string) => unknown };

const defaults: Deps = {
  hasToken: async () => Boolean(await tokenStore.get()),
  // The in-app browser, not Linking.openURL: the phone would hand our own
  // link straight back to the app.
  openWeb: (url) => WebBrowser.openBrowserAsync(url).catch(() => {}),
};

/** Where the app goes for a link the phone hands it (app/+native-intent.tsx). */
export async function resolveSystemPath(path: string, initial = true, deps: Deps = defaults): Promise<string> {
  const link = webLinkToAppPath(path);

  if (link.kind === 'pass') return path;
  if (link.kind === 'web') {
    deps.openWeb(link.url);
    // With the app already open, an empty answer leaves the person where
    // they were; the page opens over it in the browser.
    return initial ? '/' : '';
  }
  if (await deps.hasToken()) return link.path;

  pendingLink.set(link.path);
  return '/';
}
