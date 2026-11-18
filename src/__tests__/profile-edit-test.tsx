import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import EditProfile from '@/app/profile/edit';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPut = jest.fn();
const mockPost = jest.fn();
const mockReload = jest.fn();
const mockPick = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    put: (...args: unknown[]) => mockPut(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  useSession: () => ({
    launch: { route: 'home', me: { id: 5, public_id: 'sarah1', name: 'Sarah Creator', profile_photo_url: null } },
    reload: () => mockReload(),
  }),
}));

jest.mock('@/lib/shop-media', () => ({
  pickImages: (...args: unknown[]) => mockPick(...args),
  // The real File is a Blob read from disk; any Blob satisfies FormData here.
  blobOf: () => new Blob(['photo']),
}));

jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { push: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
}));

const profile = (extra: object = {}) => ({
  data: {
    id: 5,
    name: 'Sarah Creator',
    bio: 'I film studio tours.',
    profile_photo_url: null,
    cover_image_url: 'https://cdn.test/banner.jpg',
    ...extra,
  },
});
const photo = { files: [{ uri: 'file:///me.jpg', name: 'me.jpg', type: 'image/jpeg', size: 300_000 }] };

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(profile());
  mockReload.mockResolvedValue(undefined);
});

// The web profile page's edit controls (Creator/Profile.vue): banner, photo, name and bio.
describe('edit profile', () => {
  test('starts from the current name, bio and banner', async () => {
    await render(<EditProfile />);

    expect(await screen.findByDisplayValue('Sarah Creator')).toBeTruthy();
    expect(screen.getByDisplayValue('I film studio tours.')).toBeTruthy();
    expect(screen.getByText('20 / 1000')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/creators/sarah1');
  });

  test('saves the name and bio, then refreshes who is signed in', async () => {
    mockPut.mockResolvedValue({ message: 'Profile updated successfully' });
    await render(<EditProfile />);

    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Sarah M');
    await fireEvent.changeText(screen.getByLabelText('Bio'), 'Lighting and studio tours.');
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith('/api/v1/profile/update', {
        name: 'Sarah M',
        bio: 'Lighting and studio tours.',
      }),
    );
    expect(mockReload).toHaveBeenCalled();
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  test('a refused field shows its message under it', async () => {
    mockPut.mockRejectedValue(new ApiError(422, 'Please check.', { bio: 'Your bio can be up to 1,000 characters.' }));
    await render(<EditProfile />);

    await fireEvent.press(await screen.findByText('Save'));

    expect(await screen.findByText('Your bio can be up to 1,000 characters.')).toBeTruthy();
  });

  test('a new photo is uploaded straight away', async () => {
    mockPick.mockResolvedValue(photo);
    mockPost.mockResolvedValue({ photo_url: 'https://cdn.test/me.jpg' });
    await render(<EditProfile />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/api/v1/profile/photo', expect.any(FormData)));
    expect(mockReload).toHaveBeenCalled();
  });

  test('a new banner is uploaded straight away', async () => {
    mockPick.mockResolvedValue(photo);
    mockPost.mockResolvedValue({ cover_image_url: 'https://cdn.test/new-banner.jpg' });
    await render(<EditProfile />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Change banner' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/api/v1/profile/cover', expect.any(FormData)));
  });

  test('a photo the server turns down says why', async () => {
    mockPick.mockResolvedValue(photo);
    mockPost.mockRejectedValue(new ApiError(422, 'Please check.', { photo: 'The photo must be an image.' }));
    await render(<EditProfile />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));

    expect(await screen.findByText('The photo must be an image.')).toBeTruthy();
  });
});
