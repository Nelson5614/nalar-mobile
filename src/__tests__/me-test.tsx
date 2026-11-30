import { fireEvent, render, screen } from '@testing-library/react-native';

import Me from '@/app/(tabs)/me';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockSignOut = jest.fn();
let mockFeatures: Record<string, boolean> = {};
let mockVerified = true;

jest.mock('@/lib/session', () => ({
  useSession: () => ({
    launch: {
      route: 'home',
      config: { features: mockFeatures },
      me: {
        id: 5,
        public_id: 'sarah1',
        name: 'Sarah Creator',
        profile_photo_url: null,
        badges: [{ slug: 'verified', name: 'Verified' }],
        is_verified: mockVerified,
      },
    },
    signOut: (...args: unknown[]) => mockSignOut(...args),
  }),
}));

jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockFeatures = {};
  mockVerified = true;
});

// The web's account menu, which on a phone is a grid of tiles under the
// person's name. The creator pages live here, not in the tab bar.
describe('the Me menu', () => {
  test('opens with who I am, my badges and a way to my profile', async () => {
    await render(<Me />);

    expect(screen.getByText('Sarah Creator')).toBeTruthy();
    expect(screen.getByLabelText('Verified badge')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'View your profile' }));
    expect(mockPush).toHaveBeenCalledWith('/creator/sarah1');

    await fireEvent.press(screen.getByRole('button', { name: 'Edit profile' }));
    expect(mockPush).toHaveBeenCalledWith('/profile/edit');
  });

  test.each([
    ['Saved', '/saved'],
    ['Payment Methods', '/payment-methods'],
    ['My Consultations', '/consultations/mine'],
    ['My Purchases', '/shop/orders'],
    ['My Shop', '/shop/manage'],
    ['Shop', '/shop'],
    ['My Circles', '/circles'],
    ['Creator Dashboard', '/studio'],
    ['Creator Studio', '/creator-studio'],
    ['View Profile', '/creator/sarah1'],
    ['Badges', '/badges'],
    ['Support', '/support'],
    ['Settings', '/settings'],
  ])('the %s tile opens %s', async (name, path) => {
    await render(<Me />);

    await fireEvent.press(screen.getByRole('button', { name }));

    expect(mockPush).toHaveBeenCalledWith(path);
  });

  test('switched-off features have no tile', async () => {
    mockFeatures = { shop: false, circles: false };

    await render(<Me />);

    expect(screen.queryByRole('button', { name: 'Shop' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'My Purchases' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'My Shop' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'My Circles' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Creator Dashboard' })).toBeTruthy();
  });

  // The web shows Get Verified in the menu until the Verified badge is earned.
  test('Get Verified is there until I am verified', async () => {
    mockVerified = false;
    await render(<Me />);

    await fireEvent.press(screen.getByRole('button', { name: 'Get Verified' }));
    expect(mockPush).toHaveBeenCalledWith('/verification');
  });

  test('a verified person has no Get Verified tile', async () => {
    await render(<Me />);

    expect(screen.queryByRole('button', { name: 'Get Verified' })).toBeNull();
  });

  test('logs out from the bottom of the menu', async () => {
    mockSignOut.mockResolvedValue(undefined);

    await render(<Me />);
    await fireEvent.press(screen.getByRole('button', { name: 'Log Out' }));

    expect(mockSignOut).toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/');
  });
});

// Android draws under the status bar unless a screen keeps clear of it, and
// the iOS-only scroll inset did nothing there.
test('Me starts below the status bar, as Home and Inbox do', async () => {
  await render(<Me />);

  expect(screen.getByTestId('tab-screen').props.edges).toMatchObject({ top: 'additive', bottom: 'off' });
});
