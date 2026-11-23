import { watchLiveStreams } from '@/lib/realtime';

const mockChannel = jest.fn();
const mockListen = jest.fn();
const mockLeave = jest.fn();

jest.mock('laravel-echo', () =>
  jest.fn().mockImplementation(() => ({
    channel: (name: string) => {
      mockChannel(name);
      const subscription = {
        listen: (event: string, cb: () => void) => {
          mockListen(event, cb);
          return subscription;
        },
      };
      return subscription;
    },
    leave: (name: string) => mockLeave(name),
  })),
);
jest.mock('pusher-js/react-native', () => jest.fn());
jest.mock('@/lib/session', () => ({ api: { post: jest.fn() } }));

const config = { key: 'k', host: 'nalar.test', port: 8080, scheme: 'http', auth_endpoint: '/api/broadcasting/auth' };

describe('watchLiveStreams', () => {
  // The server names the event with broadcastAs(), so Echo must be told the
  // name is already complete (the leading dot); without it Echo listens for
  // App\Events\StreamStatusChanged and never hears anything (STREAM-48).
  test('listens on the public streams channel for the event by its broadcast name', () => {
    const onChange = jest.fn();
    const stop = watchLiveStreams(config, onChange);

    expect(mockChannel).toHaveBeenCalledWith('streams');
    expect(mockListen).toHaveBeenCalledWith('.StreamStatusChanged', expect.any(Function));

    mockListen.mock.calls[0][1]();
    expect(onChange).toHaveBeenCalled();

    stop?.();
    expect(mockLeave).toHaveBeenCalledWith('streams');
  });

  test('without a realtime key there is nothing to listen to', () => {
    expect(watchLiveStreams(undefined, jest.fn())).toBeNull();
    expect(watchLiveStreams({ ...config, key: null }, jest.fn())).toBeNull();
  });
});
