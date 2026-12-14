import { fireEvent, render, screen } from '@testing-library/react-native';

import Welcome from '@/app/welcome';

const mockPush = jest.fn();

jest.mock('@/lib/session', () => ({ api: { post: jest.fn() }, useSession: () => ({ signIn: jest.fn() }) }));
jest.mock('@/lib/google', () => ({
  GoogleSignInError: class extends Error {},
  googleAvailable: () => false,
  googleIdToken: jest.fn(),
}));
jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args), replace: jest.fn() } }));

beforeEach(() => jest.clearAllMocks());

// The first screen someone signed out sees.
describe('<Welcome />', () => {
  test('says what Nalar is for', async () => {
    await render(<Welcome />);

    for (const thing of ['Videos', 'Sparks', 'Circles', 'Consultations']) {
      expect(screen.getByText(thing)).toBeTruthy();
    }
  });

  test('shows creators at work', async () => {
    await render(<Welcome />);

    expect(screen.getByLabelText(/Creators on Nalar/)).toBeTruthy();
  });

  test('Create an account opens the form', async () => {
    await render(<Welcome />);

    await fireEvent.press(screen.getByRole('button', { name: 'Create an account' }));

    expect(mockPush).toHaveBeenCalledWith('/register');
  });

  test('someone with an account goes to Sign in', async () => {
    await render(<Welcome />);

    await fireEvent.press(screen.getByRole('link', { name: 'Sign in' }));

    expect(mockPush).toHaveBeenCalledWith('/sign-in');
  });
});
