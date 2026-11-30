import { act, fireEvent, render, screen } from '@testing-library/react-native';

import SparkScreen from '@/app/spark/[id]';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPlay = jest.fn();
let mockParams: { id: string; shared?: string } = { id: 'spk9' };

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  useSession: () => ({ launch: { route: 'home', me: { id: 2, name: 'John Fan' } } }),
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useFocusEffect: jest.fn(),
  router: { push: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
}));

jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ play: mockPlay, pause: jest.fn(), addListener: () => ({ remove: jest.fn() }) }),
  VideoView: () => null,
}));

const spark = (id: number, caption: string, extra: object = {}) => ({
  id,
  public_id: `spk${id}`,
  caption,
  mux_playback_id: `pb-${id}`,
  thumbnail_url: null,
  creator: { id: 6, name: 'Sarah Creator', profile_photo_url: null },
  like_count: 4,
  comment_count: 0,
  share_count: 0,
  save_count: 1,
  is_saved: true,
  ...extra,
});

const first = '/api/v1/saved/sparks?from=spk9';

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { id: 'spk9' };
});

// A saved Spark opens where it plays, and a swipe plays the next one saved.
describe('<SparkScreen /> (saved Sparks)', () => {
  test('opens on the Spark chosen, with the next saved one below it', async () => {
    mockGet.mockResolvedValue({ data: [spark(9, 'Morning run'), spark(7, 'Evening swim')], next_cursor: null });
    await render(<SparkScreen />);

    expect(await screen.findByText('Morning run')).toBeTruthy();
    expect(screen.getByTestId('spark-7')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith(first);
    expect(mockPlay).toHaveBeenCalled();
  });

  test('swiping to the end loads more saved Sparks', async () => {
    mockGet.mockImplementation(async (path: string) =>
      path === first
        ? { data: [spark(9, 'Morning run')], next_cursor: 'c2' }
        : { data: [spark(5, 'Older one')], next_cursor: null },
    );
    await render(<SparkScreen />);
    await screen.findByText('Morning run');

    await act(async () => screen.getByTestId('spark-feed').props.onEndReached());

    expect(await screen.findByText('Older one')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/saved/sparks?from=spk9&cursor=c2');
  });

  test('its rail works as in the Sparks tab', async () => {
    mockGet.mockResolvedValue({ data: [spark(9, 'Morning run')], next_cursor: null });
    mockPost.mockResolvedValue({ is_saved: false, save_count: 0 });
    await render(<SparkScreen />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Saved, 1 save' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/sparks/9/toggle-save');
    expect(await screen.findByRole('button', { name: 'Save, 0 saves' })).toBeTruthy();
  });

  test('with nothing saved any more, it says so', async () => {
    mockGet.mockResolvedValue({ data: [], next_cursor: null });
    await render(<SparkScreen />);

    expect(await screen.findByText('No saved Sparks yet.')).toBeTruthy();
  });

  test('a failed load shows the safe message', async () => {
    mockGet.mockRejectedValue(new ApiError(0, 'You’re offline. Check your connection.'));
    await render(<SparkScreen />);

    expect(await screen.findByText('You’re offline. Check your connection.')).toBeTruthy();
  });
});

// LINK-03. A Spark someone shared opens first, then the Sparks feed carries on.
describe('<SparkScreen /> (a shared Spark)', () => {
  beforeEach(() => {
    mockParams = { id: 'spk9', shared: '1' };
  });

  test('plays the shared Spark, then the feed below it without repeating it', async () => {
    mockGet.mockImplementation(async (path: string) =>
      path === '/api/v1/sparks/spk9'
        ? { data: spark(9, 'Morning run', { is_saved: false }) }
        : { data: [spark(9, 'Morning run'), spark(3, 'Sunset')], next_cursor: 'c2' },
    );
    await render(<SparkScreen />);

    expect(await screen.findByText('Morning run')).toBeTruthy();
    expect(screen.getByTestId('spark-3')).toBeTruthy();
    expect(screen.getAllByText('Morning run')).toHaveLength(1);
    expect(mockGet).toHaveBeenCalledWith('/api/v1/sparks/spk9');
    expect(mockGet).toHaveBeenCalledWith('/api/v1/sparks');
  });

  test('swiping on loads more of the feed', async () => {
    mockGet.mockImplementation(async (path: string) =>
      path === '/api/v1/sparks/spk9'
        ? { data: spark(9, 'Morning run') }
        : path === '/api/v1/sparks'
          ? { data: [], next_cursor: 'c2' }
          : { data: [spark(5, 'Older one')], next_cursor: null },
    );
    await render(<SparkScreen />);
    await screen.findByText('Morning run');

    await act(async () => screen.getByTestId('spark-feed').props.onEndReached());

    expect(await screen.findByText('Older one')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/sparks?cursor=c2');
  });

  test('a Spark that has been taken down still lands on the feed', async () => {
    mockGet.mockImplementation(async (path: string) => {
      if (path === '/api/v1/sparks/spk9') throw new ApiError(404, 'Not found.');
      return { data: [spark(3, 'Sunset')], next_cursor: null };
    });
    await render(<SparkScreen />);

    expect(await screen.findByText('Sunset')).toBeTruthy();
  });
});
