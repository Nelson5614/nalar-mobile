import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import Badges from '@/app/badges';
import Feedback from '@/app/support/feedback';
import Support from '@/app/support/index';
import NewTicket from '@/app/support/new';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  useSession: () => ({
    launch: { route: 'home', me: { id: 5, badges: [{ slug: 'verified', name: 'Verified' }] } },
  }),
}));

jest.mock('expo-router', () => ({
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    back: (...args: unknown[]) => mockBack(...args),
  },
  Stack: { Screen: () => null },
}));

const types = { payment_issue: 'Payment issue', shop_order_issue: 'Shop order issue', other: 'Other' };

const ticket = (extra: object = {}) => ({
  public_id: 'SUP-1234',
  type: 'Payment issue',
  status: 'Open',
  priority: 'Normal',
  reason: 'My top-up did not arrive',
  created_at: 'Nov 10, 2026',
  updated_at: '2 hours ago',
  messages: [{ id: 1, body: 'We found your payment.', author: 'Support', created_at: '1 hour ago' }],
  ...extra,
});

beforeEach(() => jest.clearAllMocks());

describe('Help & support', () => {
  test('lists my tickets with their status and the replies from support', async () => {
    mockGet.mockResolvedValue({ data: [ticket()], types });

    await render(<Support />);

    expect(await screen.findByText('My top-up did not arrive')).toBeTruthy();
    expect(screen.getByText('SUP-1234 · Payment issue · Nov 10, 2026')).toBeTruthy();
    expect(screen.getByText('Open')).toBeTruthy();
    expect(screen.getByText('We found your payment.')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/support');

    await fireEvent.press(screen.getByRole('button', { name: 'Open a ticket' }));
    expect(mockPush).toHaveBeenCalledWith('/support/new');
    await fireEvent.press(screen.getByRole('button', { name: 'Send quick feedback' }));
    expect(mockPush).toHaveBeenCalledWith('/support/feedback');
  });

  test('says so when there are no tickets', async () => {
    mockGet.mockResolvedValue({ data: [], types });

    await render(<Support />);

    expect(await screen.findByText('You haven’t opened any tickets.')).toBeTruthy();
  });
});

describe('opening a ticket', () => {
  test('picks a type, describes the problem and goes back with the reference', async () => {
    mockGet.mockResolvedValue({ data: [], types });
    mockPost.mockResolvedValue({
      message: 'Support ticket SUP-9 was created. Our team will review it shortly.',
      data: { public_id: 'SUP-9' },
    });

    await render(<NewTicket />);

    const send = await screen.findByRole('button', { name: 'Send ticket' });
    expect(send.props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(screen.getByRole('radio', { name: 'Shop order issue' }));
    await fireEvent.changeText(screen.getByLabelText('In a few words'), 'My order has not arrived');
    await fireEvent.changeText(screen.getByLabelText('What happened?'), 'It shipped two weeks ago.');
    await fireEvent.press(screen.getByRole('button', { name: 'Send ticket' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/support', {
      type: 'shop_order_issue',
      reason: 'My order has not arrived',
      description: 'It shipped two weeks ago.',
    });
    expect(await screen.findByText('Support ticket SUP-9 was created. Our team will review it shortly.')).toBeTruthy();
  });

  test('shows the server’s reason next to the field it is about', async () => {
    mockGet.mockResolvedValue({ data: [], types });
    mockPost.mockRejectedValue(new ApiError(422, 'Invalid', { description: 'The description is too long.' }));

    await render(<NewTicket />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Other' }));
    await fireEvent.changeText(screen.getByLabelText('In a few words'), 'Question');
    await fireEvent.changeText(screen.getByLabelText('What happened?'), 'Long text');
    await fireEvent.press(screen.getByRole('button', { name: 'Send ticket' }));

    expect(await screen.findByText('The description is too long.')).toBeTruthy();
  });
});

describe('quick feedback', () => {
  test('sends a problem or an idea and thanks me', async () => {
    mockPost.mockResolvedValue({ message: 'Thank you. Your SUP-3 is with our team, and we read every one of these.' });

    await render(<Feedback />);

    await fireEvent.press(screen.getByRole('radio', { name: 'An idea' }));
    await fireEvent.changeText(screen.getByLabelText('Your feedback'), 'Dark mode for the shop please.');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith('/api/v1/feedback', {
        kind: 'idea',
        message: 'Dark mode for the shop please.',
      }),
    );
    expect(await screen.findByText(/we read every one of these/)).toBeTruthy();
  });

  test('needs a few words before it can be sent', async () => {
    await render(<Feedback />);

    await fireEvent.changeText(screen.getByLabelText('Your feedback'), 'Hi');
    expect(screen.getByRole('button', { name: 'Send' }).props.accessibilityState.disabled).toBe(true);
  });
});

describe('badges', () => {
  test('explains how each badge is earned and lost, and marks the ones I hold', async () => {
    mockGet.mockResolvedValue({
      data: [
        {
          slug: 'verified',
          name: 'Verified',
          description: 'Identity checked by Nalar.',
          manual_award: true,
          award: { mode: 'all', rules: [] },
          revoke: { mode: 'any', rules: ['Identity documents expire'] },
        },
        {
          slug: 'rising',
          name: 'Rising creator',
          description: 'Growing fast.',
          manual_award: false,
          award: { mode: 'all', rules: ['At least 100 subscribers', 'At least 30 days on the platform'] },
          revoke: { mode: 'any', rules: [] },
        },
      ],
    });

    await render(<Badges />);

    expect(await screen.findByText('Rising creator')).toBeTruthy();
    expect(screen.getByText('You have this badge')).toBeTruthy();
    expect(screen.getByText('Awarded by the Nalar team after a review.')).toBeTruthy();
    expect(screen.getByText('Earned when all of these are true:')).toBeTruthy();
    expect(screen.getByText('At least 100 subscribers')).toBeTruthy();
    expect(screen.getByText('Lost if any of these happen:')).toBeTruthy();
    expect(screen.getByText('Identity documents expire')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/badges');
    expect(screen.getByLabelText('Verified badge')).toBeTruthy();
    expect(screen.getByLabelText('Rising creator badge')).toBeTruthy();
  });
});
