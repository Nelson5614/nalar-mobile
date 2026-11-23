import { joinStreamChat, watchLiveStreams } from '@/lib/realtime';

const mockChannel = jest.fn();
const mockJoin = jest.fn();
const mockListen = jest.fn();
const mockLeave = jest.fn();
const presence: Record<string, (arg: unknown) => void> = {};

jest.mock('laravel-echo', () =>
  jest.fn().mockImplementation(() => {
    const subscription = {
      listen: (event: string, cb: () => void) => {
        mockListen(event, cb);
        return subscription;
      },
      here: (cb: (arg: unknown) => void) => {
        presence.here = cb;
        return subscription;
      },
      joining: (cb: (arg: unknown) => void) => {
        presence.joining = cb;
        return subscription;
      },
      leaving: (cb: (arg: unknown) => void) => {
        presence.leaving = cb;
        return subscription;
      },
    };
    return {
      channel: (name: string) => {
        mockChannel(name);
        return subscription;
      },
      join: (name: string) => {
        mockJoin(name);
        return subscription;
      },
      leave: (name: string) => mockLeave(name),
    };
  }),
);
jest.mock('pusher-js/react-native', () => jest.fn());
jest.mock('@/lib/session', () => ({ api: { post: jest.fn() } }));

const config = { key: 'k', host: 'nalar.test', port: 8080, scheme: 'http', auth_endpoint: '/api/broadcasting/auth' };

const handler = (event: string) => mockListen.mock.calls.find(([name]) => name === event)?.[1];

beforeEach(() => jest.clearAllMocks());

describe('watchLiveStreams', () => {
  // The server names the event with broadcastAs(), so Echo must be told the
  // name is already complete (the leading dot); without it Echo listens for
  // App\Events\StreamStatusChanged and never hears anything (STREAM-48).
  test('listens on the public streams channel for the event by its broadcast name', () => {
    const onChange = jest.fn();
    const stop = watchLiveStreams(config, onChange);

    expect(mockChannel).toHaveBeenCalledWith('streams');
    expect(mockListen).toHaveBeenCalledWith('.StreamStatusChanged', expect.any(Function));

    handler('.StreamStatusChanged')();
    expect(onChange).toHaveBeenCalled();

    stop?.();
    expect(mockLeave).toHaveBeenCalledWith('streams');
  });

  test('without a realtime key there is nothing to listen to', () => {
    expect(watchLiveStreams(undefined, jest.fn())).toBeNull();
    expect(watchLiveStreams({ ...config, key: null }, jest.fn())).toBeNull();
  });
});

describe('joinStreamChat', () => {
  const events = () => ({ onMessage: jest.fn(), onRemoved: jest.fn(), onViewers: jest.fn() });

  test('joins the stream’s presence channel and hears new and removed messages', () => {
    const on = events();
    const leave = joinStreamChat(config, 41, on);

    expect(mockJoin).toHaveBeenCalledWith('stream-chat.41');

    const message = { id: 9, message: 'Hello', user: { id: 2, name: 'John Fan' } };
    handler('.StreamChatMessageSent')({ chatMessage: message });
    expect(on.onMessage).toHaveBeenCalledWith(message);

    handler('.StreamChatMessageModerated')({ message_id: 9, stream_id: 41 });
    expect(on.onRemoved).toHaveBeenCalledWith(9);

    leave?.();
    expect(mockLeave).toHaveBeenCalledWith('stream-chat.41');
  });

  test('counts who is watching as people come and go', () => {
    const on = events();
    joinStreamChat(config, 41, on);

    presence.here([{ id: 1 }, { id: 2 }]);
    expect(on.onViewers).toHaveBeenLastCalledWith(2);
    presence.joining({ id: 3 });
    expect(on.onViewers).toHaveBeenLastCalledWith(3);
    presence.leaving({ id: 1 });
    expect(on.onViewers).toHaveBeenLastCalledWith(2);
  });

  test('without a realtime key there is nothing to join', () => {
    expect(joinStreamChat(undefined, 41, events())).toBeNull();
  });
});
