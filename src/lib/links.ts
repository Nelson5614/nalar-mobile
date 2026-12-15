import { router, type Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';

import { webLinkToAppPath } from '@/lib/deep-link';

export type TextPart = { text: string; url?: string };

// Only web addresses: a scheme like javascript: or intent: must never become
// something to tap.
const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;

// Punctuation that usually ends the sentence, not the address.
const TRAILING = /[.,;:!?'"]+$/;

/** Drops sentence punctuation and a closing bracket the address never opened. */
function trimEnd(candidate: string): string {
  let url = candidate.replace(TRAILING, '');
  while (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) {
    url = url.slice(0, -1).replace(TRAILING, '');
  }
  return url;
}

/** A message's text, with each web address in it marked as a link. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;

  for (const match of text.matchAll(URL_PATTERN)) {
    const shown = trimEnd(match[0]);
    if (!shown) continue;
    const start = match.index ?? 0;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: shown, url: /^www\./i.test(shown) ? `https://${shown}` : shown });
    last = start + shown.length;
  }

  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts.length ? parts : [{ text }];
}

type Deps = { go: (path: string) => void; openWeb: (url: string) => unknown };

const defaults: Deps = {
  go: (path) => router.push(path as Href),
  openWeb: (url) => WebBrowser.openBrowserAsync(url).catch(() => {}),
};

/**
 * A link tapped in a message. A Nalar link opens the same screen it would from
 * outside the app (LINK-03); anything else opens in the in-app browser.
 */
export function openLink(url: string, deps: Deps = defaults): void {
  const link = webLinkToAppPath(url);
  if (link.kind === 'app') deps.go(link.path);
  else deps.openWeb(link.kind === 'web' ? link.url : url);
}
