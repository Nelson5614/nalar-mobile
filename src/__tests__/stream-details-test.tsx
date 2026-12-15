import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import StreamDetails from '@/app/stream/manage/[id]';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPatch = jest.fn();
const mockPush = jest.fn();
let mockParams: Record<string, string> = { id: '12' };

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    patch: (...args: unknown[]) => mockPatch(...args),
  },
}));

// The ban list has its own tests (chat-bans-test); here it only shows where it opens.
jest.mock('@/components/chat-bans', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    ChatBans: ({ visible, streamId }: { visible: boolean; streamId: number }) =>
      visible ? <Text>{`bans for ${streamId}`}</Text> : null,
  };
});

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  router: { push: (...args: unknown[]) => mockPush(...args) },
  Stack: { Screen: () => null },
}));

const ended = {
  id: 12,
  public_id: 'Pub12',
  title: 'Masterclass',
  description: 'Lighting for beginners',
  status: 'ended',
  started_at: '2026-12-01T10:00:00Z',
  ended_at: '2026-12-01T11:30:00Z',
  total_views: 240,
  peak_viewers: 61,
  reactions_count: 14,
};

const analytics = {
  analytics: { total_views: 240, peak_viewers: 61 },
  credit_stats: { total_credits_earned: 150, unique_viewers: 10, creator_revenue_lsl: 337.5 },
  reaction_stats: { total: 14, by_type: { heart: 9, clap: 3, like: 0, smile: 0, fire: 2 } },
};

function serve(stream: object = ended, { analyticsFail = false } = {}) {
  mockGet.mockImplementation(async (path: string) => {
    if (path === '/api/v1/creator/streams/12') return { data: stream };
    if (path === '/api/v1/creator/streams/12/analytics') {
      if (analyticsFail) throw new ApiError(500, 'Something went wrong on our side. Please try again shortly.');
      return analytics;
    }
    if (path === '/api/v1/creator/streams/12/chat-analytics') return { totalMessages: 87, uniqueUsers: 21 };
    throw new Error(`unexpected ${path}`);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { id: '12' };
});

describe('stream details', () => {
  test('a past stream shows how it went, reactions included', async () => {
    serve();
    await render(<StreamDetails />);

    const stats = await screen.findByTestId('stream-stats');
    expect(within(stats).getByLabelText('Views: 240')).toBeTruthy();
    expect(within(stats).getByLabelText('Peak viewers: 61')).toBeTruthy();
    expect(within(stats).getByLabelText('Reactions: 14')).toBeTruthy();
    expect(within(stats).getByLabelText('Chat messages: 87')).toBeTruthy();
    expect(within(stats).getByLabelText('Credits earned: 150')).toBeTruthy();
    expect(within(stats).getByLabelText('Length: 1 h 30 min')).toBeTruthy();

    // Kinds nobody sent are left out of the breakdown.
    const breakdown = screen.getByTestId('reaction-breakdown');
    expect(within(breakdown).getByLabelText('❤️ Heart: 9')).toBeTruthy();
    expect(within(breakdown).getByLabelText('🔥 Fire: 2')).toBeTruthy();
    expect(within(breakdown).queryByLabelText(/Smile/)).toBeNull();
  });

  test('a stream with no reactions says so', async () => {
    serve();
    mockGet.mockImplementation(async (path: string) => {
      if (path === '/api/v1/creator/streams/12') return { data: { ...ended, reactions_count: 0 } };
      if (path.endsWith('/analytics')) return { ...analytics, reaction_stats: { total: 0, by_type: {} } };
      return { totalMessages: 0, uniqueUsers: 0 };
    });
    await render(<StreamDetails />);

    expect(await screen.findByText('No reactions during this stream.')).toBeTruthy();
  });

  test('the title and description can be changed', async () => {
    serve();
    mockPatch.mockResolvedValue({
      message: 'Stream details updated.',
      data: { ...ended, title: 'Lighting masterclass' },
    });
    await render(<StreamDetails />);

    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Lighting masterclass');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    expect(mockPatch).toHaveBeenCalledWith('/api/v1/creator/streams/12', {
      title: 'Lighting masterclass',
      description: 'Lighting for beginners',
    });
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  test('a refused change shows the reason on the field', async () => {
    serve();
    mockPatch.mockRejectedValue(
      new ApiError(422, 'The given data was invalid.', { title: 'The title must be at least 3 characters.' }),
    );
    await render(<StreamDetails />);

    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Hi');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('The title must be at least 3 characters.')).toBeTruthy();
  });

  test('a stream that has not started has nothing to report yet', async () => {
    serve({ ...ended, status: 'created', started_at: null, ended_at: null, total_views: 0, reactions_count: 0 });
    await render(<StreamDetails />);

    expect(await screen.findByText('How it went shows here once you have gone live.')).toBeTruthy();
    expect(mockGet).not.toHaveBeenCalledWith('/api/v1/creator/streams/12/analytics');
  });

  test('when the figures cannot load, the details can still be edited', async () => {
    serve(ended, { analyticsFail: true });
    await render(<StreamDetails />);

    expect(await screen.findByText('Something went wrong on our side. Please try again shortly.')).toBeTruthy();
    expect(screen.getByLabelText('Title')).toBeTruthy();
  });

  test('the replay opens from here', async () => {
    serve();
    await render(<StreamDetails />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Watch the replay' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/stream/[id]', params: { id: 'Pub12' } });
  });

  test('a live stream offers to watch it live', async () => {
    serve({ ...ended, status: 'live', ended_at: null });
    await render(<StreamDetails />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Watch live' })).toBeTruthy());
  });

  // Moved here from the live chat, where "Bans" was unclear.
  test('the people banned from the stream’s chat are listed from here', async () => {
    serve();
    await render(<StreamDetails />);

    await fireEvent.press(await screen.findByRole('button', { name: 'People banned from this chat' }));

    expect(screen.getByText('bans for 12')).toBeTruthy();
  });

  test('a stream that has not started has nobody banned to show', async () => {
    serve({ ...ended, status: 'created', started_at: null, ended_at: null });
    await render(<StreamDetails />);

    await screen.findByText('How it went shows here once you have gone live.');
    expect(screen.queryByRole('button', { name: 'People banned from this chat' })).toBeNull();
  });
});
