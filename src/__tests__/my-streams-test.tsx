import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import MyStreams from '@/app/stream/mine';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockDelete = jest.fn();
const mockPush = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

// The screen takes only the thumbnail helper from live-now, which also brings in realtime.
jest.mock('@/lib/realtime', () => ({ watchLiveStreams: () => null }));

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: { push: (...args: unknown[]) => mockPush(...args) },
    Stack: { Screen: () => null },
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});

type Row = {
  id: number;
  public_id?: string;
  title: string;
  status: string;
  started_at?: string;
  ended_at?: string;
  reactions_count?: number;
};

const page = (data: Row[], last = 1, current = 1) => ({ data, current_page: current, last_page: last });

function serve(groups: { live?: Row[]; created?: Row[]; ended?: Row[]; endedLast?: number }) {
  mockGet.mockImplementation((path: string) => {
    if (path.includes('status=live')) return Promise.resolve(page(groups.live ?? []));
    if (path.includes('status=created')) return Promise.resolve(page(groups.created ?? []));
    if (path.includes('status=ended')) {
      const current = Number(path.match(/page=(\d+)/)?.[1] ?? 1);
      return Promise.resolve(page(groups.ended ?? [], groups.endedLast ?? 1, current));
    }
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

const stuck: Row = {
  id: 29,
  public_id: 'Devndaak545Teajv',
  title: 'theree',
  status: 'live',
  started_at: '2026-11-25T14:14:20Z',
};
const planned: Row = { id: 40, title: 'Sunday Q&A', status: 'created' };
const replay: Row = {
  id: 12,
  public_id: 'Pub12',
  title: 'Masterclass',
  status: 'ended',
  ended_at: '2026-12-01T10:00:00Z',
};

const alertButtons = (alert: jest.SpyInstance, call = 0) =>
  alert.mock.calls[call][2] as { text: string; onPress?: () => void }[];

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

const tab = (name: string) => screen.getByRole('tab', { name });

describe('My streams', () => {
  test('sorts streams into Live, Upcoming and Past tabs', async () => {
    serve({ live: [stuck], created: [planned], ended: [replay] });
    await render(<MyStreams />);

    expect(await screen.findByText('theree')).toBeTruthy();
    expect(tab('Live').props.accessibilityState.selected).toBe(true);
    expect(screen.queryByText('Sunday Q&A')).toBeNull();

    await fireEvent.press(tab('Upcoming'));
    expect(screen.getByText('Sunday Q&A')).toBeTruthy();
    expect(screen.queryByText('theree')).toBeNull();

    await fireEvent.press(tab('Past'));
    expect(screen.getByText('Masterclass')).toBeTruthy();

    expect(mockGet).toHaveBeenCalledWith('/api/v1/creator/streams?status=live');
    expect(mockGet).toHaveBeenCalledWith('/api/v1/creator/streams?status=created');
    expect(mockGet).toHaveBeenCalledWith('/api/v1/creator/streams?status=ended&page=1');
  });

  test('with nothing live, it opens on the first tab that has streams', async () => {
    serve({ ended: [replay] });
    await render(<MyStreams />);

    expect(await screen.findByText('Masterclass')).toBeTruthy();
    expect(tab('Past').props.accessibilityState.selected).toBe(true);
  });

  test('with no streams at all, it says so and offers to go live', async () => {
    serve({});
    await render(<MyStreams />);

    expect(await screen.findByText('No streams yet')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Live' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Go live' }));
    expect(mockPush).toHaveBeenCalledWith('/stream/new');
  });

  test('a live stream can be ended after a confirmation, and moves to Past', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    serve({ live: [stuck] });
    mockPost.mockResolvedValueOnce({ message: 'Stream ended.' });
    await render(<MyStreams />);

    await fireEvent.press(await screen.findByRole('button', { name: 'End theree' }));
    expect(mockPost).not.toHaveBeenCalled();

    serve({ ended: [{ ...stuck, status: 'ended' }] });
    await act(async () =>
      alertButtons(alert)
        .find((b) => b.text === 'End stream')
        ?.onPress?.(),
    );

    expect(mockPost).toHaveBeenCalledWith('/api/v1/creator/streams/29/end');
    expect(await screen.findByText('Nothing is live right now.')).toBeTruthy();
    await fireEvent.press(tab('Past'));
    expect(screen.getByText('theree')).toBeTruthy();
  });

  test('a stream that will not end says why and stays in the list', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    serve({ live: [stuck] });
    mockPost.mockRejectedValueOnce(
      new ApiError(502, 'We could not end the stream right now. Please try again in a moment.'),
    );
    await render(<MyStreams />);

    await fireEvent.press(await screen.findByRole('button', { name: 'End theree' }));
    await act(async () =>
      alertButtons(alert)
        .find((b) => b.text === 'End stream')
        ?.onPress?.(),
    );

    expect(
      await screen.findByText('We could not end the stream right now. Please try again in a moment.'),
    ).toBeTruthy();
    expect(screen.getByText('theree')).toBeTruthy();
  });

  // Each stream opens its details: how it went, and its title to fix.
  test('a live, upcoming or past stream opens its details', async () => {
    serve({ live: [stuck], created: [planned], ended: [replay] });
    await render(<MyStreams />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Details for theree' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/stream/manage/[id]', params: { id: '29' } });

    await fireEvent.press(tab('Upcoming'));
    await fireEvent.press(screen.getByRole('button', { name: 'Details for Sunday Q&A' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/stream/manage/[id]', params: { id: '40' } });

    await fireEvent.press(tab('Past'));
    await fireEvent.press(screen.getByRole('button', { name: 'Details for Masterclass' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/stream/manage/[id]', params: { id: '12' } });
  });

  // STREAM-60: each stream says how many reactions it has had.
  test('live and past streams show their reaction counts', async () => {
    serve({ live: [{ ...stuck, reactions_count: 7 } as Row], ended: [{ ...replay, reactions_count: 1 } as Row] });
    await render(<MyStreams />);

    expect(await screen.findByText(/7 reactions/)).toBeTruthy();
    await fireEvent.press(tab('Past'));
    expect(screen.getByText(/1 reaction\b/)).toBeTruthy();
  });

  test('chat moderators and word filters are one tap away', async () => {
    serve({ live: [stuck] });
    await render(<MyStreams />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Chat moderators and filters' }));
    expect(mockPush).toHaveBeenCalledWith('/stream/moderation');
  });

  test('an upcoming stream goes live from the phone camera', async () => {
    serve({ created: [planned] });
    await render(<MyStreams />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Go live with Sunday Q&A' }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/stream/broadcast',
      params: { id: '40', title: 'Sunday Q&A' },
    });
  });

  test('an upcoming stream can be cancelled after a confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    serve({ created: [planned] });
    mockDelete.mockResolvedValueOnce({ message: 'Stream cancelled.' });
    await render(<MyStreams />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel Sunday Q&A' }));
    expect(mockDelete).not.toHaveBeenCalled();
    serve({});
    await act(async () =>
      alertButtons(alert)
        .find((b) => b.text === 'Cancel stream')
        ?.onPress?.(),
    );

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/creator/streams/40', undefined);
    await waitFor(() => expect(screen.queryByText('Sunday Q&A')).toBeNull());
  });

  // Fans who paid in advance would lose their credits, so the server refuses.
  test('an upcoming stream fans paid for says it cannot be cancelled', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    const refusal =
      '1 fan has already paid to watch this stream, so it can’t be cancelled. Go live as planned, or contact support to arrange refunds.';
    serve({ created: [planned] });
    mockDelete.mockRejectedValueOnce(new ApiError(409, refusal, {}, undefined, { unlock_count: 1 }));
    await render(<MyStreams />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel Sunday Q&A' }));
    await act(async () =>
      alertButtons(alert)
        .find((b) => b.text === 'Cancel stream')
        ?.onPress?.(),
    );

    expect(await screen.findByText(refusal)).toBeTruthy();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Sunday Q&A')).toBeTruthy();
  });

  test('a past stream nobody paid for is deleted after one confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    serve({ ended: [replay] });
    mockDelete.mockResolvedValueOnce({ message: 'Stream deleted.' });
    await render(<MyStreams />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Delete Masterclass' }));
    serve({});
    await act(async () =>
      alertButtons(alert)
        .find((b) => b.text === 'Delete')
        ?.onPress?.(),
    );

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/creator/streams/12', undefined);
    await waitFor(() => expect(screen.queryByText('Masterclass')).toBeNull());
  });

  // STREAM-35: deleting a replay fans paid for takes their access, unrefunded.
  test('deleting a paid-for replay shows the server warning and needs a second yes', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    const warning =
      '3 viewers paid to watch this stream. Deleting it removes their access for good, and their credits are not refunded.';
    serve({ ended: [replay] });
    mockDelete
      .mockRejectedValueOnce(new ApiError(409, warning, {}, undefined, { requires_confirmation: true }))
      .mockResolvedValueOnce({ message: 'Stream deleted.' });
    await render(<MyStreams />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Delete Masterclass' }));
    await act(async () =>
      alertButtons(alert, 0)
        .find((b) => b.text === 'Delete')
        ?.onPress?.(),
    );

    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert.mock.calls[1][1]).toBe(warning);
    await act(async () =>
      alertButtons(alert, 1)
        .find((b) => b.text === 'Delete anyway')
        ?.onPress?.(),
    );

    expect(mockDelete).toHaveBeenLastCalledWith('/api/v1/creator/streams/12', { confirm_paid_deletion: true });
  });

  test('more past streams load a page at a time', async () => {
    serve({ ended: [replay], endedLast: 2 });
    await render(<MyStreams />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Show more past streams' }));
    expect(mockGet).toHaveBeenCalledWith('/api/v1/creator/streams?status=ended&page=2');
  });

  test('a failed load says why and can be tried again', async () => {
    mockGet.mockRejectedValue(new ApiError(0, 'We can’t reach Nalar right now. Check your connection and try again.'));
    await render(<MyStreams />);

    expect(
      await screen.findByText('We can’t reach Nalar right now. Check your connection and try again.'),
    ).toBeTruthy();
    serve({ live: [stuck] });
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('theree')).toBeTruthy();
  });
});
