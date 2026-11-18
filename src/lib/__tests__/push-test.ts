import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { openFromPush, registerForPush } from '@/lib/push';

const mockPost = jest.fn();
const mockPush = jest.fn();
const mockRefreshUnread = jest.fn();

jest.mock('@/lib/session', () => ({ api: { post: (...args: unknown[]) => mockPost(...args) } }));
jest.mock('@/lib/unread', () => ({ refreshUnread: () => mockRefreshUnread() }));
jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args) } }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { eas: { projectId: 'p-1' } } } },
}));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(),
  clearLastNotificationResponseAsync: jest.fn(),
  AndroidImportance: { DEFAULT: 3 },
}));

const notifications = Notifications as jest.Mocked<typeof Notifications>;
const permission = (granted: boolean, canAskAgain = true) => ({ granted, canAskAgain }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  notifications.getExpoPushTokenAsync.mockResolvedValue({ type: 'expo', data: 'ExponentPushToken[abc123]' });
  mockPost.mockResolvedValue(undefined);
});

// MOBILE-03 in the app: the phone tells the server where to push.
describe('registerForPush', () => {
  test('with permission, sends the Expo token and the platform', async () => {
    notifications.getPermissionsAsync.mockResolvedValue(permission(true));

    await registerForPush();

    expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'p-1' });
    expect(mockPost).toHaveBeenCalledWith('/api/v1/push-tokens', {
      token: 'ExponentPushToken[abc123]',
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
    });
  });

  test('asks once when it may, and sends nothing if the answer is no', async () => {
    notifications.getPermissionsAsync.mockResolvedValue(permission(false));
    notifications.requestPermissionsAsync.mockResolvedValue(permission(false, false));

    await registerForPush();

    expect(notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('does not ask again after the person said no in Settings', async () => {
    notifications.getPermissionsAsync.mockResolvedValue(permission(false, false));

    await registerForPush();

    expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('a phone that cannot get a token carries on without push', async () => {
    notifications.getPermissionsAsync.mockResolvedValue(permission(true));
    notifications.getExpoPushTokenAsync.mockRejectedValue(new Error('Must use physical device'));

    await expect(registerForPush()).resolves.toBeUndefined();
    expect(mockPost).not.toHaveBeenCalled();
  });
});

describe('openFromPush', () => {
  test('opens the screen the server named', () => {
    openFromPush({ type: 'message', target: { screen: 'conversation', id: '12' } });

    expect(mockPush).toHaveBeenCalledWith({ pathname: '/conversation/[id]', params: { id: '12' } });
  });

  test('a withdrawal opens the Creator Dashboard', () => {
    openFromPush({ type: 'payout_paid', target: { screen: 'dashboard', id: null } });

    expect(mockPush).toHaveBeenCalledWith('/studio');
  });

  test('a push with no screen, or one this version does not know, opens the Inbox', () => {
    openFromPush({ type: 'stream_started', target: null });
    openFromPush({ type: 'later', target: { screen: 'something_new', id: '1' } });
    openFromPush(undefined);

    expect(mockPush.mock.calls).toEqual([['/inbox'], ['/inbox'], ['/inbox']]);
  });
});
