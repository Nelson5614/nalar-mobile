import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import StreamModeration from '@/app/stream/moderation';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockDelete = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
  useSession: () => ({ launch: { route: 'home', me: { id: 6, public_id: 'sarah6', name: 'Sarah Creator' } } }),
}));

jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));

const thabo = { id: 31, user: { id: 101, name: 'Thabo Mokoena', profile_photo_url: null } };
const swear = { id: 5, pattern: 'darn', replacement: '****', action: 'replace' };
const spam = { id: 6, pattern: 'buy followers', replacement: null, action: 'block' };

function serve({ moderators = [thabo], filters = [swear, spam], followers = [] as object[] } = {}) {
  mockGet.mockImplementation(async (path: string) => {
    if (path === '/api/v1/creator/moderators') return { moderators };
    if (path === '/api/v1/creator/chat-filters') return { filters };
    if (path.startsWith('/api/v1/creators/sarah6/followers')) return { data: followers, meta: {} };
    throw new Error(`unexpected ${path}`);
  });
}

const confirm = async (alert: jest.SpyInstance, button: string) => {
  const buttons = alert.mock.calls[alert.mock.calls.length - 1][2] as { text: string; onPress?: () => void }[];
  await act(async () => buttons.find((b) => b.text === button)?.onPress?.());
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('chat moderators', () => {
  test('lists who moderates your chats', async () => {
    serve();
    await render(<StreamModeration />);

    expect(await screen.findByText('Thabo Mokoena')).toBeTruthy();
  });

  test('says when nobody moderates yet', async () => {
    serve({ moderators: [] });
    await render(<StreamModeration />);

    expect(await screen.findByText('No moderators yet. Only you can moderate your chats.')).toBeTruthy();
  });

  test('a moderator is removed after a confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    serve();
    mockDelete.mockResolvedValue({ message: 'Moderator removed successfully' });
    await render(<StreamModeration />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Remove Thabo Mokoena as a moderator' }));
    expect(mockDelete).not.toHaveBeenCalled();
    await confirm(alert, 'Remove');

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/creator/moderators/31');
    await waitFor(() => expect(screen.queryByText('Thabo Mokoena')).toBeNull());
  });

  test('a follower is found by name and made a moderator', async () => {
    serve({
      moderators: [],
      followers: [{ id: 102, public_id: 'ler', name: 'Lerato Thabane', profile_photo_url: null }],
    });
    mockPost.mockResolvedValue({ moderator: { id: 40, user: { id: 102, name: 'Lerato Thabane' } } });
    await render(<StreamModeration />);

    await fireEvent.changeText(await screen.findByLabelText('Find a follower'), 'ler');
    await fireEvent.press(screen.getByRole('button', { name: 'Search' }));
    expect(mockGet).toHaveBeenCalledWith('/api/v1/creators/sarah6/followers?q=ler');

    await fireEvent.press(await screen.findByRole('button', { name: 'Make Lerato Thabane a moderator' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/creator/moderators', { user_id: 102 });
    expect(await screen.findByText('Lerato Thabane is now a moderator.')).toBeTruthy();
  });

  test('a search with no match says so', async () => {
    serve({ followers: [] });
    await render(<StreamModeration />);

    await fireEvent.changeText(await screen.findByLabelText('Find a follower'), 'zz');
    await fireEvent.press(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('No followers match that name.')).toBeTruthy();
  });

  test('the server’s reason shows when someone cannot be added', async () => {
    serve({ followers: [{ id: 101, public_id: 'tm', name: 'Thabo Mokoena', profile_photo_url: null }] });
    mockPost.mockRejectedValue(new ApiError(422, 'This user is already a moderator'));
    await render(<StreamModeration />);

    await fireEvent.changeText(await screen.findByLabelText('Find a follower'), 'thabo');
    await fireEvent.press(screen.getByRole('button', { name: 'Search' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Make Thabo Mokoena a moderator' }));

    expect(await screen.findByText('This user is already a moderator')).toBeTruthy();
  });
});

describe('word filters', () => {
  test('lists each filter and what it does', async () => {
    serve();
    await render(<StreamModeration />);

    expect(await screen.findByText('“darn” is replaced with “****”')).toBeTruthy();
    expect(screen.getByText('Messages with “buy followers” are hidden')).toBeTruthy();
  });

  test('a word can be set to hide the whole message', async () => {
    serve({ filters: [] });
    mockPost.mockResolvedValue({ filter: { id: 9, pattern: 'scam', replacement: null, action: 'block' } });
    await render(<StreamModeration />);

    await fireEvent.changeText(await screen.findByLabelText('Word or phrase'), 'scam');
    await fireEvent.press(screen.getByRole('button', { name: 'Add filter' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/creator/chat-filters', {
      pattern: 'scam',
      action: 'block',
      replacement: null,
    });
    expect(await screen.findByText('Messages with “scam” are hidden')).toBeTruthy();
  });

  test('a word can be replaced instead', async () => {
    serve({ filters: [] });
    mockPost.mockResolvedValue({ filter: { id: 10, pattern: 'dang', replacement: '***', action: 'replace' } });
    await render(<StreamModeration />);

    await fireEvent.changeText(await screen.findByLabelText('Word or phrase'), 'dang');
    await fireEvent.press(screen.getByRole('button', { name: 'Replace the word' }));
    await fireEvent.changeText(screen.getByLabelText('Replace with'), '***');
    await fireEvent.press(screen.getByRole('button', { name: 'Add filter' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/creator/chat-filters', {
      pattern: 'dang',
      action: 'replace',
      replacement: '***',
    });
  });

  test('an empty word is not sent', async () => {
    serve({ filters: [] });
    await render(<StreamModeration />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Add filter' }));

    expect(screen.getByText('Type the word or phrase to filter.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('a filter is removed', async () => {
    serve();
    mockDelete.mockResolvedValue({ message: 'Chat filter deleted successfully' });
    await render(<StreamModeration />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Remove the filter for darn' }));

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/creator/chat-filters/5');
    await waitFor(() => expect(screen.queryByText('“darn” is replaced with “****”')).toBeNull());
  });

  test('a failed load says why', async () => {
    mockGet.mockRejectedValue(new ApiError(0, 'We can’t reach Nalar right now. Check your connection and try again.'));
    await render(<StreamModeration />);

    expect(
      await screen.findByText('We can’t reach Nalar right now. Check your connection and try again.'),
    ).toBeTruthy();
  });
});
