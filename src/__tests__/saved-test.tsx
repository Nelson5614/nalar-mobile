import { act, fireEvent, render, screen } from '@testing-library/react-native';

import Saved from '@/app/saved';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPush = jest.fn();

jest.mock('@/lib/session', () => ({
  api: { get: (...args: unknown[]) => mockGet(...args) },
}));

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  Stack: { Screen: () => null },
}));

const item = (type: 'spark' | 'video', publicId: string, title: string | null, extra: object = {}) => ({
  type,
  public_id: publicId,
  title,
  thumbnail_url: null,
  thumbnail_token: null,
  requires_payment: false,
  creator: { public_id: 'sarah1', name: 'Sarah Creator', profile_photo_url: null },
  saved_at: '2026-11-24T10:00:00Z',
  ...extra,
});

const page = (items: object[], current = 1, last = 1) => ({
  data: items,
  meta: { current_page: current, last_page: last },
});

beforeEach(() => jest.clearAllMocks());

// SAVE-01: saved Sparks and videos, found again in one place.
describe('<Saved />', () => {
  test('lists saved Sparks and videos, and each opens where it plays', async () => {
    mockGet.mockResolvedValue(
      page([item('video', 'vid123abc45', 'How to braid'), item('spark', 'spk123', 'Morning run')]),
    );
    await render(<Saved />);

    expect(await screen.findByText('How to braid')).toBeTruthy();
    expect(screen.getByText('Video · Sarah Creator')).toBeTruthy();
    expect(screen.getByText('Spark · Sarah Creator')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/saved?page=1');

    await fireEvent.press(screen.getByRole('button', { name: 'How to braid, video by Sarah Creator' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/watch/[id]', params: { id: 'vid123abc45' } });

    await fireEvent.press(screen.getByRole('button', { name: 'Morning run, Spark by Sarah Creator' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/spark/[id]', params: { id: 'spk123' } });
  });

  test('a Spark with no caption still has a name', async () => {
    mockGet.mockResolvedValue(page([item('spark', 'spk123', null)]));
    await render(<Saved />);

    expect(await screen.findByRole('button', { name: 'Spark, Spark by Sarah Creator' })).toBeTruthy();
  });

  test('scrolling to the end loads the next page', async () => {
    mockGet.mockImplementation(async (path: string) =>
      path.endsWith('page=1')
        ? page([item('video', 'v1', 'First')], 1, 2)
        : page([item('video', 'v2', 'Second')], 2, 2),
    );
    await render(<Saved />);
    expect(await screen.findByText('First')).toBeTruthy();

    await act(async () => screen.getByTestId('saved-list').props.onEndReached());

    expect(await screen.findByText('Second')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/saved?page=2');
  });

  test('with nothing saved, it says how to save', async () => {
    mockGet.mockResolvedValue(page([]));
    await render(<Saved />);

    expect(await screen.findByText('Nothing saved yet. Tap Save on a Spark or a video to keep it here.')).toBeTruthy();
  });

  test('a failed load says so and can be tried again', async () => {
    mockGet
      .mockRejectedValueOnce(new ApiError(0, 'You’re offline. Check your connection.'))
      .mockResolvedValue(page([item('video', 'v1', 'First')]));
    await render(<Saved />);

    expect(await screen.findByText('You’re offline. Check your connection.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('First')).toBeTruthy();
  });
});
