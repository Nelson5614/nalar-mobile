import type { Href } from 'expo-router';

import type { AppNotification } from '@/lib/types';

/**
 * The server names the screen (NotificationFeedService::target), for a row in
 * the Inbox and for a push alike. A screen this version of the app does not
 * know opens nothing, so an older install never lands somewhere wrong.
 */
export function routeFor(target: AppNotification['target'] | undefined): Href | null {
  if (!target) return null;
  const id = target.id ?? '';

  switch (target.screen) {
    case 'watch':
      return { pathname: '/watch/[id]', params: { id } };
    case 'conversation':
      return { pathname: '/conversation/[id]', params: { id } };
    case 'stream':
      return { pathname: '/stream/[id]', params: { id } };
    case 'circle':
      return { pathname: '/circle/[id]', params: { id } };
    case 'creator':
      return { pathname: '/creator/[id]', params: { id } };
    case 'consultations':
      return '/consultations/mine';
    case 'library':
      return '/library';
    case 'dashboard':
      return '/studio';
    case 'verification':
      return '/verification';
    case 'shop_manage':
      return '/shop/manage';
    case 'engagement':
      return '/engagement';
    case 'badges':
      return '/badges';
    default:
      return null;
  }
}
