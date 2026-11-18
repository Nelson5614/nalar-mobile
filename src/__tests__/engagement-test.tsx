import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import CreatorStudio from '@/app/creator-studio';
import Engagement from '@/app/engagement';
import PollForm from '@/app/engagement/poll';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockDelete = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args), back: (...args: unknown[]) => mockBack(...args) },
  Stack: { Screen: () => null },
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const inHours = (hours: number) => new Date(Date.now() + hours * 3600 * 1000 + 60 * 1000).toISOString();
const poll = (extra: object = {}) => ({
  id: 3,
  question: 'Next video?',
  expires_at: inHours(5),
  options: [
    { id: 1, option_text: 'Lighting', votes_count: 3 },
    { id: 2, option_text: 'Editing', votes_count: 1 },
  ],
  ...extra,
});
const suggestion = (extra: object = {}) => ({
  id: 9,
  content: 'Do a lighting video',
  created_at: '2026-11-16T10:00:00Z',
  user: { name: 'Thabo' },
  upvotes_count: 2,
  downvotes_count: 0,
  user_vote: null,
  ...extra,
});

function serve({
  polls = [poll()],
  suggestions = [suggestion()],
  history = { data: [] as object[], current_page: 1, last_page: 1 },
  past = { data: [] as object[], current_page: 1, last_page: 1 },
} = {}) {
  mockGet.mockImplementation((path: string) => {
    if (path === '/api/v1/polls/creator/active') return Promise.resolve({ polls });
    if (path === '/api/v1/suggestions') return Promise.resolve({ suggestions });
    if (path.startsWith('/api/v1/suggestions?history=1')) return Promise.resolve({ suggestions: past });
    if (path.startsWith('/api/v1/polls/history')) return Promise.resolve(history);
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

beforeEach(() => jest.clearAllMocks());

// The web Creator Studio's Engagement tab.
describe('engagement', () => {
  test('Creator Studio opens it in the app', async () => {
    await render(<CreatorStudio />);

    await fireEvent.press(screen.getByLabelText('Engagement'));

    expect(mockPush).toHaveBeenCalledWith('/engagement');
  });

  test('shows running polls with their results and time left', async () => {
    serve();
    await render(<Engagement />);

    expect(await screen.findByText('Next video?')).toBeTruthy();
    expect(screen.getByText('Ends in 5 hours')).toBeTruthy();
    expect(screen.getByText('Lighting')).toBeTruthy();
    expect(screen.getByText('3 votes · 75%')).toBeTruthy();
    expect(screen.getByText('1 vote · 25%')).toBeTruthy();
    expect(screen.getByText('4 votes in all')).toBeTruthy();
  });

  test('says so when nothing is running', async () => {
    serve({ polls: [], suggestions: [] });
    await render(<Engagement />);

    expect(await screen.findByText('No active polls. Create a new poll to engage with your fans.')).toBeTruthy();
    expect(screen.getByText("No suggestions yet. Your fans can suggest content they'd like to see.")).toBeTruthy();
  });

  test('New poll opens the poll form', async () => {
    serve();
    await render(<Engagement />);

    await fireEvent.press(await screen.findByText('New poll'));

    expect(mockPush).toHaveBeenCalledWith('/engagement/poll');
  });

  test('deleting a poll asks first, then removes it', async () => {
    serve();
    mockDelete.mockResolvedValue({});
    const alert = jest.spyOn(Alert, 'alert');
    await render(<Engagement />);

    await fireEvent.press(await screen.findByLabelText('Delete Next video?'));
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await buttons.find((button) => button.text === 'Delete')!.onPress!();

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/polls/3');
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(4));
  });

  test('shows fan suggestions with their votes, and votes on one', async () => {
    serve();
    mockPost.mockResolvedValue({ upvotes_count: 3, downvotes_count: 0, user_vote: 'upvote' });
    await render(<Engagement />);

    expect(await screen.findByText('Do a lighting video')).toBeTruthy();
    expect(screen.getByText('Thabo')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Upvote, 2 votes'));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/suggestions/9/vote', { vote_type: 'upvote' });
    expect(await screen.findByLabelText('Upvote, 3 votes')).toBeTruthy();
  });

  test('History lists ended polls a page at a time', async () => {
    serve({
      history: {
        data: [poll({ id: 7, question: 'Old question', expires_at: '2026-11-01T10:00:00Z' })],
        current_page: 1,
        last_page: 2,
      },
    });
    await render(<Engagement />);

    await fireEvent.press(await screen.findByLabelText('History'));

    expect(await screen.findByText('Old question')).toBeTruthy();
    expect(screen.getByText('Ended')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/polls/history?status=expired&page=1');

    await fireEvent.press(screen.getByText('Show more polls'));

    expect(mockGet).toHaveBeenCalledWith('/api/v1/polls/history?status=expired&page=2');
  });

  // ENGAGE-04 fixed: the web's Suggestions History, expired suggestions included.
  test('History lists past suggestions a page at a time', async () => {
    serve({
      past: {
        data: [suggestion({ id: 12, content: 'Film a studio tour', upvotes_count: 4, downvotes_count: 1 })],
        current_page: 1,
        last_page: 2,
      },
    });
    await render(<Engagement />);

    await fireEvent.press(await screen.findByLabelText('History'));

    expect(await screen.findByText('Film a studio tour')).toBeTruthy();
    expect(screen.getByLabelText('4 upvotes, 1 downvote')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/suggestions?history=1&page=1');

    await fireEvent.press(screen.getByText('Show more suggestions'));

    expect(mockGet).toHaveBeenCalledWith('/api/v1/suggestions?history=1&page=2');
  });

  test('History says so when there are no past suggestions', async () => {
    serve();
    await render(<Engagement />);

    await fireEvent.press(await screen.findByLabelText('History'));

    expect(await screen.findByText('No suggestions yet.')).toBeTruthy();
  });

  test('a failed load says so plainly', async () => {
    mockGet.mockRejectedValue(new Error('Network request failed'));
    await render(<Engagement />);

    expect(await screen.findByText('We could not load your polls and suggestions. Please try again.')).toBeTruthy();
  });
});

// The web Studio's Create New Poll modal.
describe('new poll', () => {
  test('sends the question and the filled options', async () => {
    mockPost.mockResolvedValue({ id: 4 });
    await render(<PollForm />);

    await fireEvent.changeText(screen.getByLabelText('Question'), 'Next video?');
    await fireEvent.changeText(screen.getByLabelText('Option 1'), 'Lighting');
    await fireEvent.changeText(screen.getByLabelText('Option 2'), 'Editing');
    await fireEvent.press(screen.getByText('Add option'));
    await fireEvent.press(screen.getByText('Create poll'));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith('/api/v1/polls', {
        question: 'Next video?',
        options: ['Lighting', 'Editing'],
      }),
    );
    expect(mockBack).toHaveBeenCalled();
  });

  test('needs a question and two options before sending', async () => {
    await render(<PollForm />);

    await fireEvent.changeText(screen.getByLabelText('Option 1'), 'Lighting');
    await fireEvent.press(screen.getByText('Create poll'));

    expect(screen.getByText('Poll question is required.')).toBeTruthy();
    expect(screen.getByText('At least 2 options are required.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('takes at most five options, and an option can be removed', async () => {
    await render(<PollForm />);

    for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByText('Add option'));

    expect(screen.getByLabelText('Option 5')).toBeTruthy();
    expect(screen.queryByText('Add option')).toBeNull();

    await fireEvent.press(screen.getByLabelText('Remove option 5'));

    expect(screen.queryByLabelText('Option 5')).toBeNull();
    expect(screen.getByText('Add option')).toBeTruthy();
  });

  test('a refusal from the server shows its message', async () => {
    mockPost.mockRejectedValue(new ApiError(429, 'Too many requests. Please wait a moment and try again.'));
    await render(<PollForm />);

    await fireEvent.changeText(screen.getByLabelText('Question'), 'Next video?');
    await fireEvent.changeText(screen.getByLabelText('Option 1'), 'a');
    await fireEvent.changeText(screen.getByLabelText('Option 2'), 'b');
    await fireEvent.press(screen.getByText('Create poll'));

    expect(await screen.findByText('Too many requests. Please wait a moment and try again.')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });
});
