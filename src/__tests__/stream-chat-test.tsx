import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { CHAT_POLL_MS, StreamChat } from '@/components/stream-chat';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockLeave = jest.fn();
let mockRealtime: object | undefined = { key: 'k', host: 'nalar.test', port: 8080, scheme: 'http' };
let mockEvents: { onMessage: (m: object) => void; onRemoved: (id: number) => void; onViewers: (n: number) => void };

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  useSession: () => ({ launch: { route: 'home', config: { realtime: mockRealtime }, me: { id: 6 } } }),
}));

jest.mock('@/lib/realtime', () => ({
  joinStreamChat: (config: unknown, _id: number, events: typeof mockEvents) => {
    if (!config) return null;
    mockEvents = events;
    return mockLeave;
  },
}));

const msg = (id: number, text: string, name = 'Thabo Fan', extra: object = {}) => ({
  id,
  message: text,
  is_system_message: false,
  user: { id: 100 + id, name, profile_photo_url: null },
  ...extra,
});

const history = (...messages: object[]) => ({ messages, has_more: false, can_moderate: false });

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  mockRealtime = { key: 'k', host: 'nalar.test', port: 8080, scheme: 'http' };
  mockGet.mockResolvedValue(history(msg(1, 'Hello from Maseru')));
});

afterEach(() => jest.useRealTimers());

// The creator removes a message or bans its sender from the broadcast screen,
// as on the web; the server decides who may (`can_moderate`).
describe('<StreamChat /> moderation', () => {
  const moderating = (...messages: object[]) => ({ messages, has_more: false, can_moderate: true });

  async function choose(option: string) {
    const calls = (Alert.alert as jest.Mock).mock.calls;
    const buttons = calls[calls.length - 1][2] as { text: string; onPress?: () => void }[];
    await act(async () => buttons.find((b) => b.text === option)?.onPress?.());
  }

  beforeEach(() => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockPost.mockResolvedValue({ message: 'Moderation action applied successfully' });
  });

  test('the creator removes a message, and it goes at once', async () => {
    mockGet.mockResolvedValue(moderating(msg(1, 'Buy cheap followers here')));
    await render(<StreamChat streamId={41} live overlay />);

    await fireEvent.press(
      await screen.findByRole('button', { name: 'Thabo Fan: Buy cheap followers here. Tap to moderate' }),
    );
    await choose('Remove message');

    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/chat/1/moderate', { action: 'delete' });
    expect(screen.queryByText('Buy cheap followers here')).toBeNull();
  });

  test('the creator bans the sender from this stream’s chat', async () => {
    mockGet.mockResolvedValue(moderating(msg(1, 'rude')));
    await render(<StreamChat streamId={41} live overlay />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Thabo Fan: rude. Tap to moderate' }));
    expect(Alert.alert).toHaveBeenCalledWith('Thabo Fan', 'rude', expect.any(Array));
    await choose('Ban from this chat');

    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/chat/1/moderate', {
      action: 'ban_user',
      ban_duration: 'permanent',
    });
  });

  test('a refusal shows the server’s reason', async () => {
    mockGet.mockResolvedValue(moderating(msg(1, 'rude')));
    mockPost.mockRejectedValue(new ApiError(403, 'You do not have permission to moderate this chat'));
    await render(<StreamChat streamId={41} live overlay />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Thabo Fan: rude. Tap to moderate' }));
    await choose('Remove message');

    expect(await screen.findByText('You do not have permission to moderate this chat')).toBeTruthy();
    expect(screen.getByText('rude')).toBeTruthy();
  });

  test('your own messages and the chat’s notices are not moderated', async () => {
    mockGet.mockResolvedValue(
      moderating(
        msg(1, 'Thanks for coming', 'Sarah Creator', { user: { id: 6, name: 'Sarah Creator' } }),
        msg(2, 'Thabo has been banned from the chat', 'Sarah Creator', { is_system_message: true }),
      ),
    );
    await render(<StreamChat streamId={41} live overlay />);

    expect(await screen.findByText('Thanks for coming')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Tap to moderate/ })).toBeNull();
  });

  test('viewers cannot moderate', async () => {
    await render(<StreamChat streamId={41} live overlay />);

    expect(await screen.findByText('Hello from Maseru')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Tap to moderate/ })).toBeNull();
  });
});

describe('<StreamChat />', () => {
  test('shows the recent messages with who wrote them', async () => {
    await render(<StreamChat streamId={41} live />);

    expect(await screen.findByText('Hello from Maseru')).toBeTruthy();
    expect(screen.getByText('Thabo Fan')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/streams/41/chat?limit=50');
  });

  test('sending posts the message once, even when the live echo arrives too', async () => {
    mockPost.mockResolvedValue({ message: msg(2, 'Great show', 'John Fan'), status: 'sent' });
    await render(<StreamChat streamId={41} live />);
    await screen.findByText('Hello from Maseru');

    await fireEvent.changeText(screen.getByLabelText('Chat message'), 'Great show');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/41/chat', { message: 'Great show' });
    expect(await screen.findByText('Great show')).toBeTruthy();
    expect(screen.getByLabelText('Chat message').props.value).toBe('');

    await act(async () => mockEvents.onMessage(msg(2, 'Great show', 'John Fan')));
    expect(screen.getAllByText('Great show')).toHaveLength(1);
  });

  test('a message from someone else arrives live', async () => {
    await render(<StreamChat streamId={41} live />);
    await screen.findByText('Hello from Maseru');

    await act(async () => mockEvents.onMessage(msg(3, 'Greetings from Leribe', 'Lineo')));

    expect(screen.getByText('Greetings from Leribe')).toBeTruthy();
    expect(screen.getByText('Lineo')).toBeTruthy();
  });

  test('a message the creator removes disappears for everyone', async () => {
    await render(<StreamChat streamId={41} live />);
    await screen.findByText('Hello from Maseru');

    await act(async () => mockEvents.onRemoved(1));

    expect(screen.queryByText('Hello from Maseru')).toBeNull();
  });

  test('a refused message shows the server’s reason and keeps the text', async () => {
    mockPost.mockRejectedValue(new ApiError(403, 'Your message was blocked by chat filters'));
    await render(<StreamChat streamId={41} live />);
    await screen.findByText('Hello from Maseru');

    await fireEvent.changeText(screen.getByLabelText('Chat message'), 'something rude');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Your message was blocked by chat filters')).toBeTruthy();
    expect(screen.getByLabelText('Chat message').props.value).toBe('something rude');
  });

  test('before or after the stream is live, the chat can be read but not written to', async () => {
    await render(<StreamChat streamId={41} live={false} />);

    expect(await screen.findByText('Hello from Maseru')).toBeTruthy();
    expect(screen.getByText('Chat opens while the stream is live.')).toBeTruthy();
    expect(screen.queryByLabelText('Chat message')).toBeNull();
  });

  test('shows how many people are watching', async () => {
    await render(<StreamChat streamId={41} live />);
    await screen.findByText('Hello from Maseru');

    await act(async () => mockEvents.onViewers(3));

    expect(screen.getByText('3 watching')).toBeTruthy();
  });

  test('without realtime on the server, new messages still arrive by checking', async () => {
    jest.useFakeTimers();
    mockRealtime = undefined;
    mockGet
      .mockResolvedValueOnce(history(msg(1, 'Hello from Maseru')))
      .mockResolvedValueOnce(history(msg(1, 'Hello from Maseru'), msg(4, 'Still here')));
    await render(<StreamChat streamId={41} live />);
    expect(await screen.findByText('Hello from Maseru')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(CHAT_POLL_MS);
    });

    expect(await screen.findByText('Still here')).toBeTruthy();
  });

  test('leaving the stream leaves the chat', async () => {
    const view = await render(<StreamChat streamId={41} live />);
    await screen.findByText('Hello from Maseru');

    await view.unmount();
    expect(mockLeave).toHaveBeenCalled();
  });

  test('in the panel room the chat shows just the latest few', async () => {
    mockGet.mockResolvedValue(history(...Array.from({ length: 12 }, (_, i) => msg(i + 1, `Message ${i + 1}`))));
    await render(<StreamChat streamId={41} live overlay latest={4} />);

    expect(await screen.findByText('Message 12')).toBeTruthy();
    expect(screen.getByText('Message 9')).toBeTruthy();
    expect(screen.queryByText('Message 8')).toBeNull();
  });

  test('the creator’s overlay shows the latest messages over the camera', async () => {
    mockGet.mockResolvedValue(history(...Array.from({ length: 12 }, (_, i) => msg(i + 1, `Message ${i + 1}`))));
    await render(<StreamChat streamId={41} live overlay />);

    expect(await screen.findByText('Message 12')).toBeTruthy();
    expect(screen.queryByText('Message 1')).toBeNull();
    expect(screen.getByLabelText('Chat message')).toBeTruthy();
  });
});
