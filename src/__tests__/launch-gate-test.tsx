import { render, screen } from '@testing-library/react-native';

import Index from '@/app/index';
import { pendingLink } from '@/lib/deep-link';

let mockLaunch: { route: string } | null = null;

jest.mock('@/lib/session', () => ({ useSession: () => ({ launch: mockLaunch, reload: jest.fn() }) }));
jest.mock('@/lib/config', () => ({ API_URL: 'https://nalar.africa' }));
jest.mock('@/lib/token-store', () => ({ tokenStore: { get: jest.fn() } }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  return { Redirect: ({ href }: { href: string }) => <Text>{`went to ${href}`}</Text> };
});

beforeEach(() => pendingLink.clear());

// LINK-03. A link tapped while signed out waits through sign-in, then opens.
describe('the launch gate and a waiting link', () => {
  test('signed in with nothing waiting, home', async () => {
    mockLaunch = { route: 'home' };
    await render(<Index />);

    expect(screen.getByText('went to /home')).toBeTruthy();
  });

  test('signed in with a link waiting, the link, once', async () => {
    pendingLink.set('/consultations/b1/join');
    mockLaunch = { route: 'home' };
    await render(<Index />);

    expect(screen.getByText('went to /consultations/b1/join')).toBeTruthy();
    expect(pendingLink.peek()).toBeNull();
  });

  test('signed out, the link keeps waiting while they sign in', async () => {
    pendingLink.set('/watch/vid123');
    mockLaunch = { route: 'welcome' };
    await render(<Index />);

    expect(screen.getByText('went to /welcome')).toBeTruthy();
    expect(pendingLink.peek()).toBe('/watch/vid123');
  });

  test('still checking their email, the link keeps waiting too', async () => {
    pendingLink.set('/watch/vid123');
    mockLaunch = { route: 'verify-email' };
    await render(<Index />);

    expect(screen.getByText('went to /verify-email')).toBeTruthy();
    expect(pendingLink.peek()).toBe('/watch/vid123');
  });
});
