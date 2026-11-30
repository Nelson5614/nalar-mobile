import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, Linking, Share } from 'react-native';

import Book from '@/app/consultations/book';
import Menu from '@/app/consultations/[creator]';
import Mine from '@/app/consultations/mine';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockReload = jest.fn();
const mockOpenBrowser = jest.fn();
let mockBalance = 100;
let mockParams: Record<string, string> = {};

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  useSession: () => ({
    launch: {
      route: 'home',
      config: { top_up: { url: 'http://nalar.test/credits', link_enabled: { ios: true, android: true } } },
      me: { credit_balance: mockBalance },
    },
    reload: (...args: unknown[]) => mockReload(...args),
  }),
}));

jest.mock('@/lib/config', () => ({ PLATFORM: 'ios', API_URL: 'http://nalar.test' }));

jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args) }));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
  },
  Stack: { Screen: () => null },
}));

const confirmEveryAlert = () =>
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
    buttons?.find((b) => b.style !== 'cancel')?.onPress?.();
  });

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  mockBalance = 100;
});

describe('consultation menu', () => {
  const service = (extra: object = {}) => ({
    id: 3,
    title: 'Portfolio review',
    description: 'Notes you can act on.',
    mode: 'online',
    price_credits: 40,
    duration_minutes: 30,
    ...extra,
  });

  const menu = (extra: object = {}) => ({
    data: {
      creator: { id: 6, public_id: 'c6', name: 'Sarah Creator', profile_photo_url: null },
      services: [service()],
      venue_area: null,
      ...extra,
    },
  });

  beforeEach(() => {
    mockParams = { creator: 'c6' };
  });

  test('a card per session with its mode, price and length, as the web shows them', async () => {
    mockGet.mockResolvedValue(menu());

    await render(<Menu />);

    expect(await screen.findByText('Book a session with Sarah Creator')).toBeTruthy();
    expect(screen.getByText('Portfolio review')).toBeTruthy();
    expect(screen.getByText('Online video call')).toBeTruthy();
    expect(screen.getByText('Notes you can act on.')).toBeTruthy();
    expect(screen.getByText('40 credits')).toBeTruthy();
    expect(screen.getByText('30 min')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/creators/c6/consultations');
  });

  test('Book a time opens the booking screen for that session', async () => {
    mockGet.mockResolvedValue(menu());
    await render(<Menu />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Book a time for Portfolio review' }));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/consultations/book',
      params: {
        offering: '3',
        title: 'Portfolio review',
        price: '40',
        creator: 'Sarah Creator',
        mode: 'online',
        duration: '30',
        area: '',
      },
    });
  });

  test('an in-person session names the area and a long one reads in hours', async () => {
    mockGet.mockResolvedValue(
      menu({ services: [service({ mode: 'in_person', duration_minutes: 90 })], venue_area: 'Maseru' }),
    );

    await render(<Menu />);

    expect(await screen.findByText('In person, Maseru')).toBeTruthy();
    expect(screen.getByText('1 hr 30 min')).toBeTruthy();
  });

  test('no open sessions says so', async () => {
    mockGet.mockResolvedValue(menu({ services: [] }));

    await render(<Menu />);

    expect(await screen.findByText('Sarah Creator isn’t taking bookings right now.')).toBeTruthy();
  });
});

describe('booking a consultation', () => {
  const slots = { data: ['2026-11-05T09:00:00+00:00', '2026-11-05T10:00:00+00:00'] };
  const TOPIC = 'What would you like to consult about?';

  beforeEach(() => {
    mockParams = {
      offering: '3',
      title: 'Portfolio review',
      price: '40',
      creator: 'Sarah Creator',
      mode: 'online',
      duration: '30',
      area: '',
    };
    mockGet.mockResolvedValue(slots);
  });

  async function pickAndAsk(slot = 1) {
    await fireEvent.press((await screen.findAllByRole('radio'))[slot]);
    await fireEvent.changeText(screen.getByLabelText(TOPIC), 'My portfolio before applying');
    await fireEvent.press(screen.getByRole('button', { name: 'Book for 40 credits' }));
  }

  // As the web's confirm step: what it costs, what you have, and what is left.
  test('confirming shows the cost and balance, then books and opens my bookings', async () => {
    mockPost.mockResolvedValue({ data: { id: 50 } });
    await render(<Book />);
    await pickAndAsk();

    expect(screen.getByText('Confirm your booking')).toBeTruthy();
    expect(screen.getByText('Portfolio review with Sarah Creator')).toBeTruthy();
    expect(screen.getByText('Online video call, 30 min')).toBeTruthy();
    expect(screen.getByText('Cost')).toBeTruthy();
    expect(screen.getByText('100 credits')).toBeTruthy();
    expect(screen.getByText('60 credits')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm and pay 40 credits' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/consultations/bookings', {
      consultation_offering_id: 3,
      scheduled_for: '2026-11-05T10:00:00+00:00',
      topic: 'My portfolio before applying',
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/consultations/mine'));
    expect(mockReload).toHaveBeenCalled();
  });

  test('going back from the confirm step books nothing', async () => {
    await render(<Book />);
    await pickAndAsk();

    await fireEvent.press(screen.getByRole('button', { name: 'Go back' }));

    expect(screen.queryByText('Confirm your booking')).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('an in-person session asks what they would like done and says when the address shows', async () => {
    mockParams = { ...mockParams, mode: 'in_person', area: 'Maseru West' };
    await render(<Book />);

    await fireEvent.press((await screen.findAllByRole('radio'))[0]);
    await fireEvent.changeText(screen.getByLabelText('What would you like done?'), 'Skin fade with a line up');
    await fireEvent.press(screen.getByRole('button', { name: 'Book for 40 credits' }));

    expect(screen.getByText('In person, Maseru West, 30 min')).toBeTruthy();
    expect(screen.getByText('You will see the full address in your bookings as soon as you pay.')).toBeTruthy();
  });

  test('cannot book without a time and a real topic', async () => {
    await render(<Book />);
    await screen.findAllByRole('radio');

    expect(screen.getByRole('button', { name: 'Book for 40 credits' })).toBeDisabled();
    await fireEvent.press(screen.getAllByRole('radio')[0]);
    await fireEvent.changeText(screen.getByLabelText(TOPIC), 'short');
    expect(screen.getByRole('button', { name: 'Book for 40 credits' })).toBeDisabled();
  });

  test('too few credits offers a top-up instead', async () => {
    mockBalance = 10;
    await render(<Book />);

    expect(await screen.findByText('You need 30 more credits to book this.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Book for 40 credits' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Buy credits' }));
    expect(mockOpenBrowser).toHaveBeenCalledWith('http://nalar.test/credits');
  });

  // As the web: a time someone else just took goes from the list, and the
  // times are read again.
  test('a time that was just taken leaves the list and the times are read again', async () => {
    mockPost.mockRejectedValue(new ApiError(422, 'That consultation slot is no longer available.'));
    mockGet.mockResolvedValueOnce(slots).mockResolvedValueOnce(slots);
    await render(<Book />);
    await pickAndAsk(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm and pay 40 credits' }));

    expect(await screen.findByText('Someone just took that time. Please pick another.')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getAllByRole('radio')).toHaveLength(1));
    expect(screen.queryByText('Confirm your booking')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test('any other refusal shows the server’s message', async () => {
    mockPost.mockRejectedValue(new ApiError(422, 'Insufficient credits for this consultation.'));
    await render(<Book />);
    await pickAndAsk();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm and pay 40 credits' }));

    expect(await screen.findByText('Insufficient credits for this consultation.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockReload).toHaveBeenCalled();
  });
});

describe('my consultations', () => {
  // A day ahead, so the booking reads as still to come whatever day the tests run.
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const booking = (extra: object = {}) => ({
    id: 50,
    status: 'scheduled',
    mode: 'online',
    scheduled_for: tomorrow,
    room_opens_at: tomorrow,
    duration_minutes: 30,
    offering: { id: 3, title: 'Portfolio review' },
    creator: { id: 6, name: 'Sarah Creator', profile_photo_url: null },
    can_cancel: true,
    can_join: false,
    can_rate: false,
    venue: null,
    ...extra,
  });
  const mine = (as_guest: object[], as_host: object[] = []) => ({ data: { as_guest, as_host } });

  test('lists my bookings and cancels one after confirming', async () => {
    mockGet.mockResolvedValue(mine([booking()]));
    mockPost.mockResolvedValue({ message: 'Consultation cancelled.', data: { refunded_credits: 40 } });
    confirmEveryAlert();
    await render(<Mine />);

    expect(await screen.findByText('Portfolio review')).toBeTruthy();
    expect(screen.getByText(/^with Sarah Creator/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel booking' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/consultations/bookings/50/cancel');
    expect(await screen.findByText('Cancelled. 40 credits are back in your balance.')).toBeTruthy();
    expect(mockReload).toHaveBeenCalled();
  });

  // As the web's My consultations: what you booked, and the sessions you host.
  test('bookings sit under Booked by you and Sessions you host, each with a status', async () => {
    mockGet.mockResolvedValue(
      mine(
        [booking(), booking({ id: 52, status: 'no_show' })],
        [booking({ id: 51, status: 'completed', fan: { name: 'Thabo' } })],
      ),
    );
    await render(<Mine />);

    expect(await screen.findByText('Booked by you')).toBeTruthy();
    expect(screen.getByText('Sessions you host')).toBeTruthy();
    expect(screen.getByText('Upcoming')).toBeTruthy();
    expect(screen.getByText('Missed')).toBeTruthy();
    expect(screen.getByText('Completed')).toBeTruthy();
    expect(screen.getByText(/^with Thabo/)).toBeTruthy();
  });

  test('the topic shows, worded for who is reading it', async () => {
    mockGet.mockResolvedValue(
      mine(
        [booking({ topic: 'My portfolio before applying' })],
        [booking({ id: 51, topic: 'Pricing a series', fan: { name: 'Thabo' } })],
      ),
    );
    await render(<Mine />);

    expect(await screen.findByText('Topic')).toBeTruthy();
    expect(screen.getByText('My portfolio before applying')).toBeTruthy();
    expect(screen.getByText('What they want to consult about')).toBeTruthy();
    expect(screen.getByText('Pricing a series')).toBeTruthy();
  });

  test('an in-person booking shows where to go, with directions to open in maps', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    mockGet.mockResolvedValue(
      mine([
        booking({
          mode: 'in_person',
          topic: 'Skin fade with a line up',
          venue: {
            area_label: 'Maseru West',
            address: '12 Kingsway, Maseru',
            directions: 'Upstairs, next to the pharmacy',
            maps_url: 'https://www.google.com/maps/search/?api=1&query=12+Kingsway',
          },
        }),
      ]),
    );
    await render(<Mine />);

    expect(await screen.findByText('What you asked for')).toBeTruthy();
    expect(screen.getByText('Where to go')).toBeTruthy();
    expect(screen.getByText('12 Kingsway, Maseru')).toBeTruthy();
    expect(screen.getByText('Upstairs, next to the pharmacy')).toBeTruthy();
    expect(screen.getByText('In person. Please arrive a few minutes early.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Get directions' }));
    expect(openURL).toHaveBeenCalledWith('https://www.google.com/maps/search/?api=1&query=12+Kingsway');
  });

  // The server says when the room is open (ConsultationBookingPolicy::joinRoom).
  test('an open room offers Join to the guest and Start to the host, both to the lobby', async () => {
    mockGet.mockResolvedValue(
      mine([booking({ can_join: true })], [booking({ id: 51, can_join: true, fan: { name: 'Thabo' } })]),
    );
    await render(<Mine />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Join' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/consultations/room', params: { booking: '50' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Start' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/consultations/room', params: { booking: '51' } });
  });

  test('a room that is not open yet says when it opens, with no Join button', async () => {
    mockGet.mockResolvedValue(mine([booking({ can_join: false })]));
    await render(<Mine />);

    expect(await screen.findByText(/^Opens /)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
  });

  test('a booking that can no longer be cancelled has no cancel button', async () => {
    mockGet.mockResolvedValue(mine([booking({ can_cancel: false })]));

    await render(<Mine />);

    await screen.findByText('Portfolio review');
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).toBeNull();
  });

  // CONSULT-18: the creator sends the session's link to whoever they want on the call.
  test('the host shares the session link, and sees how many joined through it', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    mockGet.mockResolvedValue(
      mine(
        [],
        [
          booking({
            id: 51,
            is_instant: true,
            guest_count: 3,
            share_url: 'http://nalar.test/consultations/bk_51/join',
          }),
        ],
      ),
    );
    await render(<Mine />);

    expect(await screen.findByText(/^Instant session/)).toBeTruthy();
    expect(screen.getByText('3 people joined through your link')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Share link' }));
    expect(share).toHaveBeenCalledWith({
      message: expect.stringContaining('http://nalar.test/consultations/bk_51/join'),
    });
  });

  // CONSULT-13: both sides are asked to rate, half of the Trusted Creator criterion.
  test('a finished session asks for a rating, and sends it', async () => {
    mockGet.mockResolvedValue(mine([booking({ status: 'completed', can_rate: true, can_cancel: false })]));
    mockPost.mockResolvedValue({ data: {} });
    await render(<Mine />);

    expect(await screen.findByText('How was this session?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Leave a rating' }));
    expect(screen.getByRole('button', { name: 'Submit rating' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('radio', { name: '4 out of 5' }));
    await fireEvent.changeText(screen.getByLabelText('Anything you’d like to add? (optional)'), 'Very helpful');
    await fireEvent.press(screen.getByRole('button', { name: 'Submit rating' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/consultations/bookings/50/rating', {
      rating: 4,
      comment: 'Very helpful',
    });
    expect(await screen.findByText('Thanks for the feedback.')).toBeTruthy();
    expect(screen.queryByText('How was this session?')).toBeNull();
  });

  test('a refused rating shows the server’s reason and keeps the form', async () => {
    mockGet.mockResolvedValue(mine([booking({ status: 'completed', can_rate: true, can_cancel: false })]));
    mockPost.mockRejectedValue(new ApiError(422, 'You have already rated this consultation.'));
    await render(<Mine />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Leave a rating' }));
    await fireEvent.press(screen.getByRole('radio', { name: '5 out of 5' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit rating' }));

    expect(await screen.findByText('You have already rated this consultation.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit rating' })).toBeTruthy();
  });

  test('no bookings yet says so', async () => {
    mockGet.mockResolvedValue(mine([]));

    await render(<Mine />);

    expect(await screen.findByText(/No consultations yet/)).toBeTruthy();
  });
});
