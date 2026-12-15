import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Alert, Dimensions, StyleSheet } from 'react-native';

import { CHAT_POLL_MS, StreamChat } from '@/components/stream-chat';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockLeave = jest.fn();
let mockRealtime: object | undefined = { key: 'k', host: 'nalar.test', port: 8080, scheme: 'http' };
let mockEvents: {
  onMessage: (m: object) => void;
  onRemoved: (id: number) => void;
  onViewers: (n: number) => void;
  onReaction?: (r: { reaction: string; total?: number }) => void;
};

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

const mockPush = jest.fn();
const mockOpenBrowser = jest.fn();

jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args) } }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args) }));
jest.mock('@/lib/config', () => ({ ...jest.requireActual('@/lib/config'), API_URL: 'https://nalar.africa' }));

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

  // The moderation menu is the app's own sheet (Android's dialog showed three
  // buttons at most, so Cancel went missing); unpinning keeps a two-button dialog.
  async function choose(option: string) {
    const sheet = screen.queryByTestId('options-sheet');
    if (sheet) {
      await fireEvent.press(within(sheet).getByRole('button', { name: option }));
      return;
    }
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
    const sheet = screen.getByTestId('options-sheet');
    expect(within(sheet).getByText('Thabo Fan')).toBeTruthy();
    expect(within(sheet).getByText('rude')).toBeTruthy();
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

  test('your own messages can be pinned, but not banned, and the chat’s notices are left alone', async () => {
    mockGet.mockResolvedValue(
      moderating(
        msg(1, 'Thanks for coming', 'Sarah Creator', { user: { id: 6, name: 'Sarah Creator' } }),
        msg(2, 'Thabo has been banned from the chat', 'Sarah Creator', { is_system_message: true }),
      ),
    );
    await render(<StreamChat streamId={41} live overlay />);

    await fireEvent.press(
      await screen.findByRole('button', { name: 'Sarah Creator: Thanks for coming. Tap to moderate' }),
    );
    const sheet = screen.getByTestId('options-sheet');
    expect(within(sheet).getByRole('button', { name: 'Pin message' })).toBeTruthy();
    expect(within(sheet).queryByRole('button', { name: 'Ban from this chat' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /Tap to moderate/ })).toHaveLength(1);
  });

  // Android's dialog showed three buttons at most, so this menu had no Cancel.
  test('the moderation menu has a Cancel that closes it and does nothing', async () => {
    mockGet.mockResolvedValue(moderating(msg(1, 'rude')));
    await render(<StreamChat streamId={41} live overlay />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Thabo Fan: rude. Tap to moderate' }));
    await choose('Cancel');

    expect(screen.queryByTestId('options-sheet')).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();
    expect(screen.getByText('rude')).toBeTruthy();
  });

  test('the creator pins a message, and it shows above the chat', async () => {
    mockGet.mockResolvedValue(moderating(msg(1, 'Welcome all')));
    await render(<StreamChat streamId={41} live overlay />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Thabo Fan: Welcome all. Tap to moderate' }));
    await choose('Pin message');

    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/chat/1/moderate', { action: 'pin' });
    expect(within(screen.getByTestId('pinned-message')).getByText('Welcome all')).toBeTruthy();
  });

  test('the creator unpins the pinned message', async () => {
    const rules = msg(1, 'Read the rules', 'Thabo Fan', { is_pinned: true });
    mockGet.mockImplementation(async (path: string) => (path.endsWith('/chat/pinned') ? [rules] : moderating(rules)));
    await render(<StreamChat streamId={41} live overlay />);

    await fireEvent.press(
      await screen.findByRole('button', { name: 'Pinned, Thabo Fan: Read the rules. Tap to unpin' }),
    );
    await choose('Unpin');

    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/chat/1/moderate', { action: 'unpin' });
    expect(screen.queryByTestId('pinned-message')).toBeNull();
  });

  test('the creator highlights a message, and can take it off', async () => {
    mockGet.mockResolvedValue(moderating(msg(1, 'Big news')));
    await render(<StreamChat streamId={41} live overlay />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Thabo Fan: Big news. Tap to moderate' }));
    await choose('Highlight message');
    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/chat/1/moderate', { action: 'highlight' });
    expect(screen.getByTestId('highlighted-1')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Thabo Fan: Big news. Tap to moderate' }));
    await choose('Remove highlight');
    expect(mockPost).toHaveBeenCalledWith('/api/v1/streams/chat/1/moderate', { action: 'unhighlight' });
    expect(screen.queryByTestId('highlighted-1')).toBeNull();
  });

  // The owner found "Bans" over the live chat unclear. Who is banned, and
  // lifting it, now sit on the stream's details screen instead.
  test('the live chat has no Bans button, even for the creator', async () => {
    mockGet.mockResolvedValue(moderating(msg(1, 'rude')));
    await render(<StreamChat streamId={41} live overlay />);

    await screen.findByText('rude');
    expect(screen.queryByText('Bans')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Banned from this chat' })).toBeNull();
  });

  test('viewers cannot moderate', async () => {
    await render(<StreamChat streamId={41} live overlay />);

    expect(await screen.findByText('Hello from Maseru')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Tap to moderate/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Banned from this chat' })).toBeNull();
  });
});

// What the creator pins sits above the chat, and highlights stand out, for
// everyone, as the server broadcasts them.
describe('<StreamChat /> pinned and highlighted', () => {
  test('the pinned message shows on opening the chat', async () => {
    const rules = msg(1, 'Read the rules', 'Sarah Creator', { is_pinned: true });
    mockGet.mockImplementation(async (path: string) => (path.endsWith('/chat/pinned') ? [rules] : history(rules)));
    await render(<StreamChat streamId={41} live />);

    expect(await screen.findByTestId('pinned-message')).toBeTruthy();
    expect(within(screen.getByTestId('pinned-message')).getByText('Read the rules')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Tap to unpin/ })).toBeNull();
  });

  test('a new pin arrives live and replaces the last one, and an unpin takes it down', async () => {
    await render(<StreamChat streamId={41} live />);
    await screen.findByText('Hello from Maseru');

    await act(async () => mockEvents.onMessage(msg(1, 'Hello from Maseru', 'Thabo Fan', { is_pinned: true })));
    expect(within(screen.getByTestId('pinned-message')).getByText('Hello from Maseru')).toBeTruthy();

    await act(async () => mockEvents.onMessage(msg(5, 'Giveaway at 8', 'Sarah Creator', { is_pinned: true })));
    expect(within(screen.getByTestId('pinned-message')).getByText('Giveaway at 8')).toBeTruthy();
    expect(within(screen.getByTestId('pinned-message')).queryByText('Hello from Maseru')).toBeNull();

    await act(async () => mockEvents.onMessage(msg(5, 'Giveaway at 8', 'Sarah Creator', { is_pinned: false })));
    expect(screen.queryByTestId('pinned-message')).toBeNull();
  });

  test('a removed message that was pinned comes down too', async () => {
    await render(<StreamChat streamId={41} live />);
    await screen.findByText('Hello from Maseru');
    await act(async () => mockEvents.onMessage(msg(1, 'Hello from Maseru', 'Thabo Fan', { is_pinned: true })));

    await act(async () => mockEvents.onRemoved(1));

    expect(screen.queryByTestId('pinned-message')).toBeNull();
  });

  test('a highlighted message stands out, live too', async () => {
    await render(<StreamChat streamId={41} live />);
    await screen.findByText('Hello from Maseru');

    await act(async () => mockEvents.onMessage(msg(3, 'Big news', 'Sarah Creator', { is_highlighted: true })));

    expect(screen.getByTestId('highlighted-3')).toBeTruthy();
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
    let reads = 0;
    mockGet.mockImplementation(async (path: string) => {
      if (path.endsWith('/chat/pinned')) return [];
      reads += 1;
      return reads === 1
        ? history(msg(1, 'Hello from Maseru'))
        : history(msg(1, 'Hello from Maseru'), msg(4, 'Still here'));
    });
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

  // The owner: the chat over a stream should cover a bit less than half the
  // screen, and scroll from there, rather than climb over the person on camera.
  test('over the video, the messages scroll in a box under a third of the screen high', async () => {
    mockGet.mockResolvedValue(history(...Array.from({ length: 12 }, (_, i) => msg(i + 1, `Message ${i + 1}`))));
    await render(<StreamChat streamId={41} live overlay />);

    expect(await screen.findByText('Message 12')).toBeTruthy();
    // Older messages are there to scroll back to.
    expect(screen.getByText('Message 1')).toBeTruthy();
    const box = StyleSheet.flatten(screen.getByTestId('chat-messages').props.style);
    expect(box.maxHeight).toBeCloseTo(Dimensions.get('window').height * 0.3);
    expect(screen.getByLabelText('Chat message')).toBeTruthy();
  });

  test('in the panel room, where the cameras take more space, the box is shorter', async () => {
    mockGet.mockResolvedValue(history(msg(1, 'Hello from Maseru')));
    await render(<StreamChat streamId={41} live overlay heightRatio={0.2} />);

    await screen.findByText('Hello from Maseru');
    const box = StyleSheet.flatten(screen.getByTestId('chat-messages').props.style);
    expect(box.maxHeight).toBeCloseTo(Dimensions.get('window').height * 0.2);
  });

  // The owner: on a panel the chat stays out of the way until someone writes;
  // until then only the box to type in shows, and the cameras keep the room.
  test('on a panel with no messages yet, the chat is only the box to type in', async () => {
    mockGet.mockResolvedValue(history());
    await render(<StreamChat streamId={41} live overlay fill />);

    expect(await screen.findByLabelText('Chat message')).toBeTruthy();
    expect(screen.queryByTestId('chat-messages')).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId('stream-chat').props.style).height).toBeUndefined();
  });

  // The owner: opened at 45% the chat, with its box to type in, took more of
  // the screen than the cameras did. It now keeps to well under a third.
  test('from the first message, it opens to under a third of the screen and the messages scroll', async () => {
    mockGet.mockResolvedValue(history());
    await render(<StreamChat streamId={41} live overlay fill />);
    await screen.findByLabelText('Chat message');

    await act(async () => mockEvents.onMessage(msg(3, 'First!', 'Lineo')));

    expect(await screen.findByText('First!')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('chat-messages').props.style).flex).toBe(1);
    expect(StyleSheet.flatten(screen.getByTestId('stream-chat').props.style).height).toBeCloseTo(
      Dimensions.get('window').height * 0.28,
    );
  });

  test('under the player, the chat is a plain list with no box of its own', async () => {
    await render(<StreamChat streamId={41} live />);

    await screen.findByText('Hello from Maseru');
    expect(screen.queryByTestId('chat-messages')).toBeNull();
  });
});

// Links in the live chat open as they do in the inbox and circle chats.
describe('<StreamChat /> links', () => {
  beforeEach(() => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockOpenBrowser.mockResolvedValue(undefined);
  });

  test('a Nalar link in a message opens its screen in the app', async () => {
    mockGet.mockResolvedValue(history(msg(1, 'My shop: https://nalar.africa/creator/cr8/shop/prd2')));
    await render(<StreamChat streamId={41} live overlay />);

    await fireEvent.press(await screen.findByRole('link', { name: 'https://nalar.africa/creator/cr8/shop/prd2' }));

    expect(mockPush).toHaveBeenCalledWith('/shop/prd2');
    expect(mockOpenBrowser).not.toHaveBeenCalled();
  });

  test('a link to another site opens in the browser', async () => {
    mockGet.mockResolvedValue(history(msg(1, 'Lyrics at www.example.com/song.')));
    await render(<StreamChat streamId={41} live />);

    await fireEvent.press(await screen.findByRole('link', { name: 'www.example.com/song' }));

    expect(mockOpenBrowser).toHaveBeenCalledWith('https://www.example.com/song');
  });

  test('for the creator, a link opens and the rest of the message still opens the moderation menu', async () => {
    mockGet.mockResolvedValue({ messages: [msg(1, 'see https://example.com')], has_more: false, can_moderate: true });
    await render(<StreamChat streamId={41} live overlay />);

    await fireEvent.press(await screen.findByRole('link', { name: 'https://example.com' }));
    expect(mockOpenBrowser).toHaveBeenCalledWith('https://example.com');
    expect(screen.queryByTestId('options-sheet')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Thabo Fan: see https://example.com. Tap to moderate' }));
    expect(screen.getByTestId('options-sheet')).toBeTruthy();
  });

  test('a link in the pinned message can be tapped', async () => {
    const rules = msg(1, 'Rules: https://nalar.africa/support', 'Sarah Creator', { is_pinned: true });
    mockGet.mockImplementation(async (path: string) => (path.endsWith('/chat/pinned') ? [rules] : history(rules)));
    await render(<StreamChat streamId={41} live />);

    const pinned = await screen.findByTestId('pinned-message');
    await fireEvent.press(within(pinned).getByRole('link', { name: 'https://nalar.africa/support' }));

    expect(mockPush).toHaveBeenCalledWith('/support');
  });
});

// STREAM-60: the chat's live channel also carries reactions; the screen counts them.
describe('<StreamChat /> reactions', () => {
  test('passes on each reaction its live channel hears, with the total', async () => {
    const onReaction = jest.fn();
    await render(<StreamChat streamId={41} live overlay onReaction={onReaction} />);
    await screen.findByText('Hello from Maseru');

    await act(async () => mockEvents.onReaction?.({ reaction: 'fire', total: 9 }));

    expect(onReaction).toHaveBeenCalledWith({ reaction: 'fire', total: 9 });
  });

  test('a new handler does not make the chat join again', async () => {
    const { rerender } = await render(<StreamChat streamId={41} live overlay onReaction={jest.fn()} />);
    await screen.findByText('Hello from Maseru');
    const second = jest.fn();

    await rerender(<StreamChat streamId={41} live overlay onReaction={second} />);
    await act(async () => mockEvents.onReaction?.({ reaction: 'heart', total: 2 }));

    expect(mockLeave).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ reaction: 'heart', total: 2 });
  });
});
