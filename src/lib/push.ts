import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { routeFor } from '@/lib/notification-route';
import { api } from '@/lib/session';
import type { AppNotification } from '@/lib/types';
import { refreshUnread } from '@/lib/unread';

type PushData = { type?: string; target?: AppNotification['target'] } | undefined;

// A push that arrives while the app is open still shows, quietly.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/**
 * Asks once, then tells the server where to push (MOBILE-03). Best effort: a
 * simulator, a build with no EAS project id, or a refusal leaves the app
 * working as before, so nothing here throws and the token is never logged.
 * Signing out revokes the sign-in, and the server drops the token with it.
 */
export async function registerForPush(): Promise<void> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Notifications',
        importance: AndroidImportance.DEFAULT,
      });
    }

    const current = await Notifications.getPermissionsAsync();
    const granted = current.granted || (current.canAskAgain && (await Notifications.requestPermissionsAsync()).granted);
    if (!granted) return;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);

    await api.post('/api/v1/push-tokens', { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' });
  } catch {
    // Push is an extra; the Inbox still holds every notice.
  }
}

/** A tap opens the screen the Inbox would, or the Inbox itself. */
export function openFromPush(data: PushData): void {
  router.push(routeFor(data?.target) ?? '/inbox');
}

const dataOf = (response: Notifications.NotificationResponse) => response.notification.request.content.data as PushData;

/** Runs while someone is signed in and the admin switch is on. */
export function usePushNotifications(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;

    registerForPush();

    const received = Notifications.addNotificationReceivedListener(() => refreshUnread());
    const tapped = Notifications.addNotificationResponseReceivedListener((response) => openFromPush(dataOf(response)));

    // A tap that opened the app from closed arrives before the listener was there.
    Notifications.getLastNotificationResponseAsync().then((response) => {
      if (!response) return;
      Notifications.clearLastNotificationResponseAsync();
      openFromPush(dataOf(response));
    });

    return () => {
      received.remove();
      tapped.remove();
    };
  }, [enabled]);
}
