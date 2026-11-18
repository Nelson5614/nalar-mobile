import { render } from '@testing-library/react-native';

import TabsLayout from '@/app/(tabs)/_layout';

let mockUnread = 0;
const mockScreens: Record<string, { tabBarBadge?: string | number }> = {};

let mockFeatures: Record<string, boolean> = {};
const mockUsePush = jest.fn();

jest.mock('@/lib/unread', () => ({ useUnreadCount: () => mockUnread }));
jest.mock('@/lib/push', () => ({ usePushNotifications: (enabled: boolean) => mockUsePush(enabled) }));

jest.mock('@/lib/session', () => ({
  useSession: () => ({ launch: { route: 'home', config: { features: mockFeatures } } }),
}));

jest.mock('expo-router', () => {
  const Tabs = ({ children }: { children: React.ReactNode }) => children;
  Tabs.Screen = function Screen({ name, options }: { name: string; options: object }) {
    mockScreens[name] = options;
    return null;
  };
  return { Tabs, Redirect: () => null };
});

describe('the tab bar', () => {
  test('has Credits as its own tab, between Inbox and Me', async () => {
    await render(<TabsLayout />);

    expect(Object.keys(mockScreens)).toEqual(['home', 'sparks', 'inbox', 'credits', 'me']);
    expect((mockScreens.credits as { title?: string }).title).toBe('Credits');
  });

  // The creator pages open from the Me menu, as on the web, not from the tab bar.
  test('has no Studio tab', async () => {
    await render(<TabsLayout />);

    expect(mockScreens.studio).toBeUndefined();
  });

  // MOBILE-03: push is set up once someone is signed in, unless the admin switch is off.
  test('turns on push for a signed-in person', async () => {
    mockFeatures = { push_notifications: true };
    await render(<TabsLayout />);

    expect(mockUsePush).toHaveBeenLastCalledWith(true);
  });

  test('leaves push off when the admin has turned it off', async () => {
    mockFeatures = { push_notifications: false };
    await render(<TabsLayout />);

    expect(mockUsePush).toHaveBeenLastCalledWith(false);
  });

  test.each([
    [0, undefined],
    [4, 4],
    [150, '99+'],
  ])('with %i unread, the Inbox badge shows %p', async (unread, badge) => {
    mockUnread = unread;

    await render(<TabsLayout />);

    expect(mockScreens.inbox.tabBarBadge).toBe(badge);
    expect(mockScreens.home.tabBarBadge).toBeUndefined();
  });
});
