import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { ChatBans } from '@/components/chat-bans';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

const ban = (userId: number, name: string, expires_at: string | null = null) => ({
  id: userId + 1000,
  user_id: userId,
  expires_at,
  user: { id: userId, name, profile_photo_url: null },
});

async function choose(option: string) {
  const calls = (Alert.alert as jest.Mock).mock.calls;
  const buttons = calls[calls.length - 1][2] as { text: string; onPress?: () => void }[];
  await act(async () => buttons.find((b) => b.text === option)?.onPress?.());
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

// The creator's list of who is banned from their stream's chat, with a way
// to let someone back in. The server says who may see it.
describe('<ChatBans />', () => {
  test('lists who is banned, for good or until when', async () => {
    const until = new Date(Date.now() + 60 * 60 * 1000);
    mockGet.mockResolvedValue([ban(7, 'Thabo Fan'), ban(8, 'Lineo', until.toISOString())]);
    await render(<ChatBans visible streamId={41} onClose={jest.fn()} />);

    expect(await screen.findByText('Thabo Fan')).toBeTruthy();
    expect(screen.getByText('Banned for good')).toBeTruthy();
    expect(
      screen.getByText(`Banned until ${until.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`),
    ).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/streams/41/chat/banned');
  });

  test('lifting a ban asks first, then lets them chat again', async () => {
    mockGet.mockResolvedValue([ban(7, 'Thabo Fan')]);
    mockPost.mockResolvedValue({ message: 'User unbanned successfully.' });
    await render(<ChatBans visible streamId={41} onClose={jest.fn()} />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Lift the ban on Thabo Fan' }));
    expect(mockPost).not.toHaveBeenCalled();
    await choose('Lift ban');

    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/41/chat/unban', { user_id: 7 });
    expect(screen.queryByText('Thabo Fan')).toBeNull();
    expect(screen.getByText('Nobody is banned from this chat.')).toBeTruthy();
  });

  test('with nobody banned, it says so', async () => {
    mockGet.mockResolvedValue([]);
    await render(<ChatBans visible streamId={41} onClose={jest.fn()} />);

    expect(await screen.findByText('Nobody is banned from this chat.')).toBeTruthy();
  });

  test('a refusal shows the server’s reason and keeps the ban listed', async () => {
    mockGet.mockResolvedValue([ban(7, 'Thabo Fan')]);
    mockPost.mockRejectedValue(new ApiError(404, 'User is not currently banned.'));
    await render(<ChatBans visible streamId={41} onClose={jest.fn()} />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Lift the ban on Thabo Fan' }));
    await choose('Lift ban');

    expect(await screen.findByText('User is not currently banned.')).toBeTruthy();
    expect(screen.getByText('Thabo Fan')).toBeTruthy();
  });

  test('a failed load says so', async () => {
    mockGet.mockRejectedValue(new ApiError(0, 'You’re offline. Check your connection.'));
    await render(<ChatBans visible streamId={41} onClose={jest.fn()} />);

    expect(await screen.findByText('You’re offline. Check your connection.')).toBeTruthy();
  });

  test('closing hides it', async () => {
    const onClose = jest.fn();
    mockGet.mockResolvedValue([]);
    await render(<ChatBans visible streamId={41} onClose={onClose} />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalled();
  });
});
