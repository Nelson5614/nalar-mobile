import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { GoogleSignInButton } from '@/components/google-sign-in';
import { ApiError } from '@/lib/api';
import { GoogleSignInError } from '@/lib/google';

const mockPost = jest.fn();
const mockSignIn = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockIdToken = jest.fn();
let mockAvailable = true;

jest.mock('@/lib/session', () => ({
  api: { post: (...args: unknown[]) => mockPost(...args) },
  useSession: () => ({ signIn: mockSignIn }),
}));

jest.mock('@/lib/google', () => ({
  GoogleSignInError: class GoogleSignInError extends Error {},
  googleAvailable: () => mockAvailable,
  googleIdToken: () => mockIdToken(),
}));

jest.mock('expo-router', () => ({
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
  },
}));

const press = async () => {
  await render(<GoogleSignInButton />);
  await fireEvent.press(screen.getByRole('button', { name: 'Continue with Google' }));
};

beforeEach(() => {
  jest.clearAllMocks();
  mockAvailable = true;
  mockIdToken.mockResolvedValue('id-tok');
});

// The app half of POST /api/v1/auth/google: the server checks the token and
// applies the web's account rules, then answers like a password login.
describe('<GoogleSignInButton />', () => {
  test('sends Google’s token, signs the person in and returns to the launch gate', async () => {
    const issued = { token: 'tok-1', expires_at: '2026-12-01T00:00:00Z' };
    mockPost.mockResolvedValue(issued);

    await press();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));
    expect(mockPost).toHaveBeenCalledWith('/api/v1/auth/google', {
      id_token: 'id-tok',
      device_name: expect.any(String),
    });
    expect(mockSignIn).toHaveBeenCalledWith(issued);
  });

  test('a two-step account goes to the code screen, as with a password', async () => {
    mockPost.mockResolvedValue({ two_factor: true, challenge_id: 'ch-1' });

    await press();

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith({ pathname: '/two-factor', params: { challenge: 'ch-1' } }),
    );
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  test('a refusal shows the server’s own message', async () => {
    mockPost.mockRejectedValue(
      new ApiError(422, 'The given data was invalid.', {
        id_token: 'Your Google account email is not verified. Verify it with Google, then try again.',
      }),
    );

    await press();

    expect(
      await screen.findByText('Your Google account email is not verified. Verify it with Google, then try again.'),
    ).toBeTruthy();
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  test('a suspended account hears so', async () => {
    mockPost.mockRejectedValue(
      new ApiError(422, 'The given data was invalid.', {
        email: 'Your account is suspended. Contact support if you think this is a mistake.',
      }),
    );

    await press();

    expect(await screen.findByText(/Your account is suspended/)).toBeTruthy();
  });

  test('closing Google’s picker leaves the screen as it was', async () => {
    mockIdToken.mockResolvedValue(null);

    await press();

    await waitFor(() => expect(mockIdToken).toHaveBeenCalled());
    expect(mockPost).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('a failure on Google’s side shows its plain message', async () => {
    mockIdToken.mockRejectedValue(
      new GoogleSignInError('Google sign-in didn’t work. Please try again, or sign in with your email.'),
    );

    await press();

    expect(await screen.findByText(/Google sign-in didn’t work/)).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('no network shows a general message, not a raw error', async () => {
    mockPost.mockRejectedValue(new TypeError('Network request failed'));

    await press();

    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    expect(screen.queryByText(/Network request failed/)).toBeNull();
  });

  test('an unexpected error from the Google library is not shown as is', async () => {
    mockIdToken.mockRejectedValue(new Error('RNGoogleSignin: internal detail'));

    await press();

    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    expect(screen.queryByText(/internal detail/)).toBeNull();
  });

  test('is not shown until Google sign-in is set up for this build', async () => {
    mockAvailable = false;

    await render(<GoogleSignInButton />);

    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();
  });

  test('can sit above the email form with an "or with email" line', async () => {
    await render(<GoogleSignInButton divider />);

    expect(screen.getByText('or with email')).toBeTruthy();
  });

  test('and that line goes with it when Google is not set up', async () => {
    mockAvailable = false;

    await render(<GoogleSignInButton divider />);

    expect(screen.queryByText('or with email')).toBeNull();
  });

  test('carries Google’s own four-colour mark, not a plain letter', async () => {
    await render(<GoogleSignInButton />);

    expect(screen.getByTestId('google-logo')).toBeTruthy();
    expect(screen.queryByText('G')).toBeNull();
  });
});
