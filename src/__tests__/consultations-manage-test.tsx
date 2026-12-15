import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, Share } from 'react-native';

import CreatorStudio from '@/app/creator-studio';
import ManageConsultations from '@/app/consultations/manage';
import ServiceForm from '@/app/consultations/service';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPut = jest.fn();
const mockDelete = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockOpen = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    put: (...args: unknown[]) => mockPut(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args), back: (...args: unknown[]) => mockBack(...args) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));

jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...args: unknown[]) => mockOpen(...args) }));

const limits = {
  price_min: 1,
  price_max: 1000,
  duration_min: 15,
  duration_max: 120,
  duration_step: 15,
  max_services: 20,
  in_person_enabled: true,
  max_advance_days: 90,
};

const menu = (services: object[] = [], extra: object = {}) => ({
  data: { services, limits, earnings: { credit_value_lsl: 3, platform_fee_percentage: 10 }, ...extra },
});

const call = {
  id: 1,
  public_id: 'svc1',
  title: 'Brand strategy call',
  description: null,
  mode: 'online',
  duration_minutes: 60,
  price_credits: 120,
};
const fade = {
  id: 2,
  public_id: 'svc2',
  title: 'Skin fade',
  description: null,
  mode: 'in_person',
  duration_minutes: 45,
  price_credits: 80,
};
// Each service carries its own hours (FEATURE_PLAN §6, revised 2026-12-04).
const weekly = {
  id: 7,
  date: '2026-12-14',
  day_of_week: 1,
  repeats_weekly: true,
  start_time: '09:00',
  end_time: '17:00',
  timezone: 'Africa/Johannesburg',
};
const oneOff = {
  ...weekly,
  id: 8,
  date: '2026-12-19',
  day_of_week: 6,
  repeats_weekly: false,
  start_time: '10:00',
  end_time: '12:00',
};
const passed = { ...weekly, id: 9, date: '2026-12-01', day_of_week: 2, repeats_weekly: false };
const withHours = (service: object, availability: object[]) => ({ ...service, availability });

const settings = (extra: object = {}) => ({
  min_notice_minutes: 0,
  notice_choices: [0, 15, 30, 60, 120, 240, 720, 1440, 2880],
  instant_enabled: false,
  ...extra,
});

function routeGets(
  services: object[],
  venue: object | null = null,
  prefs: object | null = null,
  running: object | null = null,
) {
  mockGet.mockImplementation((path: string) => {
    if (path === '/api/v1/consultations/instant') return Promise.resolve({ data: running });
    if (path === '/api/v1/consultations/settings') {
      return prefs ? Promise.resolve({ data: prefs }) : Promise.reject(new Error('no settings'));
    }
    if (path === '/api/v1/consultations/services') return Promise.resolve(menu(services));
    if (path === '/api/v1/consultations/venue') return Promise.resolve({ data: venue });
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

// Only the clock is faked, so "today" is fixed and waitFor still runs.
const NOW = new Date('2026-12-15T08:00:00Z');

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  jest.useFakeTimers({
    now: NOW,
    doNotFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'setImmediate',
      'clearImmediate',
      'nextTick',
      'queueMicrotask',
    ],
  });
});

afterEach(() => {
  jest.useRealTimers();
});

// The web's Creator Studio tabs; the ones not in the app yet open on the web.
describe('Creator Studio', () => {
  test('Consultations opens in the app and the rest open the web studio', async () => {
    await render(<CreatorStudio />);

    await fireEvent.press(screen.getByRole('button', { name: 'Consultations' }));
    expect(mockPush).toHaveBeenCalledWith('/consultations/manage');

    // Streams opens the creator's own streams, where Go live is one button.
    await fireEvent.press(screen.getByRole('button', { name: 'Streams' }));
    expect(mockPush).toHaveBeenCalledWith('/stream/mine');
    expect(mockOpen).not.toHaveBeenCalled();
  });
});

// The web's Consultations manager (Creator/Studio/ConsultationsManager.vue).
describe('managing consultations', () => {
  // The creator-wide hours endpoint is gone; asking for it was the "route
  // could not be found" error (CONSULT-20).
  test('lists each service with its own hours, without the old hours endpoint', async () => {
    routeGets([withHours(call, [weekly, oneOff])]);
    await render(<ManageConsultations />);

    expect(await screen.findByText('Brand strategy call')).toBeTruthy();
    expect(screen.getByText('Online · 1 h · 120 credits')).toBeTruthy();
    expect(screen.getByLabelText('Mondays, 09:00 to 17:00, every week')).toBeTruthy();
    expect(screen.getByLabelText('Sat 19 Dec, 10:00 to 12:00')).toBeTruthy();
    expect(mockGet).not.toHaveBeenCalledWith('/api/v1/consultations/availability');
    expect(screen.queryByText(/couldn|could not be found/i)).toBeNull();
    // No in-person service and no address yet, so no address section.
    expect(screen.queryByText('Where clients come to you')).toBeNull();
  });

  test('a new creator is told what to do first', async () => {
    routeGets([]);
    await render(<ManageConsultations />);

    expect(await screen.findByText('No services yet. Add one so clients can book you.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add availability' })).toBeNull();
  });

  test('weekly hours on Monday to Friday show as one Weekdays row', async () => {
    const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
    routeGets([withHours(call, days.map((date) => ({ ...weekly, date })))]);
    await render(<ManageConsultations />);

    expect(await screen.findByLabelText('Weekdays, 09:00 to 17:00, every week')).toBeTruthy();
    expect(screen.queryByText('Mondays')).toBeNull();
  });

  test('a service with no hours left says clients cannot book it', async () => {
    routeGets([withHours(call, [passed])]);
    await render(<ManageConsultations />);

    expect(await screen.findByText('No hours set, so clients can’t book this yet. Edit it to add some.')).toBeTruthy();
  });

  test('adds and edits services from their own screen', async () => {
    routeGets([call]);
    await render(<ManageConsultations />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Add service' }));
    expect(mockPush).toHaveBeenCalledWith('/consultations/service');
    await fireEvent.press(screen.getByRole('button', { name: 'Edit Brand strategy call' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/consultations/service', params: { id: 'svc1' } });
  });

  test('removing a service asks first and says bookings still go ahead', async () => {
    routeGets([call]);
    mockDelete.mockResolvedValue(undefined);
    const alert = jest.spyOn(Alert, 'alert');
    await render(<ManageConsultations />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Remove Brand strategy call' }));
    expect(alert.mock.calls[0][1]).toBe('Existing bookings still go ahead.');
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await buttons.find((button) => button.text === 'Remove')!.onPress!();

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/consultations/services/svc1');
    expect(await screen.findByText('No services yet. Add one so clients can book you.')).toBeTruthy();
  });

  test('with an in-person service the address can be changed', async () => {
    routeGets([fade], { area_label: 'Maseru West', address: '12 Kingsway', directions: null });
    mockPut.mockResolvedValue({ data: { area_label: 'Maseru Central', address: '12 Kingsway', directions: null } });
    await render(<ManageConsultations />);

    expect(await screen.findByText('Where clients come to you')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Area or neighbourhood'), 'Maseru Central');
    await fireEvent.press(screen.getByRole('button', { name: 'Save address' }));

    expect(mockPut).toHaveBeenCalledWith('/api/v1/consultations/venue', {
      area_label: 'Maseru Central',
      address: '12 Kingsway',
      directions: '',
    });
    expect(await screen.findByText('Address saved.')).toBeTruthy();
  });
});

describe('the service form', () => {
  test('adds an online service and shows what a booking earns', async () => {
    routeGets([]);
    mockPost.mockResolvedValue({ data: call });
    await render(<ServiceForm />);

    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Brand strategy call');
    // From the 30 minute default, two steps of 15 minutes.
    await fireEvent.press(screen.getByRole('button', { name: 'Longer' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Longer' }));
    expect(screen.getByText('1 h')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Price (credits)'), '120');

    // 120 credits at M3 less the 10% consultation fee.
    expect(screen.getByText('Estimated earnings: M324.00 per booking')).toBeTruthy();
    expect(screen.getByText('Price between 1 and 1000 credits.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Save service' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    // A new service starts on weekdays, 09:00 to 17:00: one weekly block per
    // day, each from the next of that day (today is Tuesday 15 December).
    expect(mockPost).toHaveBeenCalledWith('/api/v1/consultations/services', {
      title: 'Brand strategy call',
      description: '',
      mode: 'online',
      duration_minutes: 60,
      price_credits: 120,
      availability: [
        { date: '2026-12-21', start_time: '09:00', end_time: '17:00', repeats_weekly: true },
        { date: '2026-12-15', start_time: '09:00', end_time: '17:00', repeats_weekly: true },
        { date: '2026-12-16', start_time: '09:00', end_time: '17:00', repeats_weekly: true },
        { date: '2026-12-17', start_time: '09:00', end_time: '17:00', repeats_weekly: true },
        { date: '2026-12-18', start_time: '09:00', end_time: '17:00', repeats_weekly: true },
      ],
      timezone: 'Africa/Johannesburg',
    });
  });

  test('the Every day shortcut offers the same hours all week', async () => {
    routeGets([]);
    mockPost.mockResolvedValue({ data: call });
    await render(<ServiceForm />);

    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Call');
    expect(screen.getByRole('button', { name: 'Weekdays' }).props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Every day' }));
    await fireEvent.changeText(screen.getByLabelText('From'), '08:00');
    await fireEvent.changeText(screen.getByLabelText('To'), '12:00');
    await fireEvent.press(screen.getByRole('button', { name: 'Save service' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    const sent = mockPost.mock.calls[0][1].availability;
    expect(sent).toHaveLength(7);
    expect(
      sent.every(
        (b: { start_time: string; end_time: string; repeats_weekly: boolean }) =>
          b.repeats_weekly && b.start_time === '08:00' && b.end_time === '12:00',
      ),
    ).toBe(true);
  });

  test('editing a weekdays service opens on Weekdays with its times', async () => {
    mockParams = { id: 'svc1' };
    const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
    routeGets([
      withHours(
        call,
        days.map((date) => ({ ...weekly, date, start_time: '08:00', end_time: '16:00' })),
      ),
    ]);
    await render(<ServiceForm />);

    await screen.findByDisplayValue('Brand strategy call');
    expect(screen.getByRole('button', { name: 'Weekdays' }).props.accessibilityState.selected).toBe(true);
    expect(screen.getByLabelText('From').props.value).toBe('08:00');
    expect(screen.getByLabelText('To').props.value).toBe('16:00');
  });

  test('hours are set in the form: a date, times, weekly repeat, and more dates', async () => {
    routeGets([]);
    mockPost.mockResolvedValue({ data: call });
    await render(<ServiceForm />);

    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Call');
    await fireEvent.press(screen.getByRole('button', { name: 'Specific dates' }));
    expect(screen.getByText('Tue 15 Dec')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Earlier date for hours 1' }).props.accessibilityState.disabled).toBe(
      true,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Later date for hours 1' }));
    expect(screen.getByText('Wed 16 Dec')).toBeTruthy();
    await fireEvent.changeText(screen.getAllByLabelText('From')[0], '13:00');
    await fireEvent.press(screen.getByRole('switch', { name: 'Repeat every Wednesday' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Add another date' }));
    expect(screen.getByText('Thu 17 Dec')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save service' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(mockPost.mock.calls[0][1].availability).toEqual([
      { date: '2026-12-16', start_time: '13:00', end_time: '17:00', repeats_weekly: true },
      { date: '2026-12-17', start_time: '09:00', end_time: '17:00', repeats_weekly: false },
    ]);
  });

  test('a date cannot go past the furthest day clients may book ahead', async () => {
    routeGets([], null);
    mockGet.mockImplementation((path: string) =>
      path === '/api/v1/consultations/services'
        ? Promise.resolve(menu([], { limits: { ...limits, max_advance_days: 1 } }))
        : Promise.resolve({ data: null }),
    );
    await render(<ServiceForm />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Specific dates' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Later date for hours 1' }));
    expect(screen.getByRole('button', { name: 'Later date for hours 1' }).props.accessibilityState.disabled).toBe(true);
  });

  test('times are checked before anything is sent', async () => {
    routeGets([]);
    await render(<ServiceForm />);

    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Call');
    await fireEvent.changeText(screen.getByLabelText('To'), '9am');
    await fireEvent.press(screen.getByRole('button', { name: 'Save service' }));
    expect(screen.getByText('Enter times as hours and minutes, like 09:00.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('To'), '08:00');
    await fireEvent.press(screen.getByRole('button', { name: 'Save service' }));
    expect(screen.getByText('The end time must be after the start time.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('a set of hours can be removed while another is left', async () => {
    routeGets([]);
    mockPost.mockResolvedValue({ data: call });
    await render(<ServiceForm />);

    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Call');
    await fireEvent.press(screen.getByRole('button', { name: 'Specific dates' }));
    expect(screen.queryByRole('button', { name: 'Remove hours 1' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Add another date' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove hours 1' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save service' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(mockPost.mock.calls[0][1].availability).toEqual([
      { date: '2026-12-16', start_time: '09:00', end_time: '17:00', repeats_weekly: false },
    ]);
  });

  test('the server’s reason for a block shows on that block', async () => {
    routeGets([]);
    mockPost.mockRejectedValue(
      new ApiError(422, 'The given data was invalid.', {
        'availability.0.end_time': '09:00 to 09:30 is too short for a 60 minute service.',
      }),
    );
    await render(<ServiceForm />);

    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Call');
    await fireEvent.press(screen.getByRole('button', { name: 'Save service' }));

    expect(await screen.findByText('09:00 to 09:30 is too short for a 60 minute service.')).toBeTruthy();
  });

  // The server refuses an in-person service until the address exists, so a
  // first one asks for the address here and saves it first, as the web does.
  test('a first in-person service asks for the address and saves it first', async () => {
    routeGets([]);
    mockPut.mockResolvedValue({ data: { area_label: 'Maseru West', address: '12 Kingsway', directions: null } });
    mockPost.mockResolvedValue({ data: fade });
    await render(<ServiceForm />);

    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Skin fade');
    await fireEvent.press(screen.getByRole('button', { name: 'In person' }));
    await fireEvent.changeText(screen.getByLabelText('Area or neighbourhood'), 'Maseru West');
    await fireEvent.changeText(screen.getByLabelText('Street address'), '12 Kingsway');
    await fireEvent.press(screen.getByRole('button', { name: 'Save service' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPut).toHaveBeenCalledWith('/api/v1/consultations/venue', {
      area_label: 'Maseru West',
      address: '12 Kingsway',
      directions: '',
    });
    expect(mockPut.mock.invocationCallOrder[0]).toBeLessThan(mockPost.mock.invocationCallOrder[0]);
  });

  test('editing changes only what future clients book', async () => {
    mockParams = { id: 'svc1' };
    routeGets([withHours(call, [weekly, passed, oneOff])]);
    mockPut.mockResolvedValue({ data: { ...call, price_credits: 150 } });
    await render(<ServiceForm />);

    expect(await screen.findByDisplayValue('Brand strategy call')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Price (credits)'), '150');
    await fireEvent.press(screen.getByRole('button', { name: 'Save service' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    // Its hours go back as a set, without the one-off date that has passed.
    expect(mockPut).toHaveBeenCalledWith('/api/v1/consultations/services/svc1', {
      title: 'Brand strategy call',
      description: '',
      mode: 'online',
      duration_minutes: 60,
      price_credits: 150,
      availability: [
        { date: '2026-12-14', start_time: '09:00', end_time: '17:00', repeats_weekly: true },
        { date: '2026-12-19', start_time: '10:00', end_time: '12:00', repeats_weekly: false },
      ],
      timezone: 'Africa/Johannesburg',
    });
  });

  test('shows the server’s reason when it turns the service down', async () => {
    routeGets([]);
    mockPost.mockRejectedValue(
      new ApiError(422, 'The given data was invalid.', { price_credits: 'The price must be at least 1 credit.' }),
    );
    await render(<ServiceForm />);

    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Call');
    await fireEvent.press(screen.getByRole('button', { name: 'Save service' }));

    expect(await screen.findByText('The price must be at least 1 credit.')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });
});

// CONSULT-16 and CONSULT-17 on the web's manager: how much notice a booking
// needs, and a session started right now with a link to share.
describe('booking notice and instant sessions', () => {
  test('the notice choices show with the saved one picked, and picking another saves it', async () => {
    routeGets([call], null, settings({ min_notice_minutes: 60 }));
    mockPut.mockResolvedValue({ data: settings({ min_notice_minutes: 1440 }) });
    await render(<ManageConsultations />);

    expect(await screen.findByText('Booking notice')).toBeTruthy();
    expect(screen.getByRole('radio', { name: '1 hour' }).props.accessibilityState).toEqual(
      expect.objectContaining({ checked: true }),
    );
    expect(screen.getByRole('radio', { name: 'No notice, up to the start time' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: '1 day' }));

    expect(mockPut).toHaveBeenCalledWith('/api/v1/consultations/settings', { min_notice_minutes: 1440 });
    expect(await screen.findByText('Booking notice saved.')).toBeTruthy();
    expect(screen.getByRole('radio', { name: '1 day' }).props.accessibilityState).toEqual(
      expect.objectContaining({ checked: true }),
    );
  });

  test('a notice that does not save goes back to the one before, with the reason', async () => {
    routeGets([call], null, settings({ min_notice_minutes: 60 }));
    mockPut.mockRejectedValue(new ApiError(422, 'Pick one of the notice options in the list.'));
    await render(<ManageConsultations />);

    await fireEvent.press(await screen.findByRole('radio', { name: '2 days' }));

    expect(await screen.findByText('Pick one of the notice options in the list.')).toBeTruthy();
    expect(screen.getByRole('radio', { name: '1 hour' }).props.accessibilityState).toEqual(
      expect.objectContaining({ checked: true }),
    );
  });

  test('Start now shows only for online services when the admin allows it', async () => {
    routeGets([call, fade], null, settings({ instant_enabled: true }));
    await render(<ManageConsultations />);

    expect(await screen.findByRole('button', { name: 'Start Brand strategy call now' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start Skin fade now' })).toBeNull();
  });

  test('without the admin switch there is no Start now', async () => {
    routeGets([call], null, settings());
    await render(<ManageConsultations />);

    await screen.findByText('Brand strategy call');
    expect(screen.queryByRole('button', { name: 'Start Brand strategy call now' })).toBeNull();
  });

  test('starting now gives a link to share and a way into the room', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    routeGets([call], null, settings({ instant_enabled: true }));
    mockPost.mockResolvedValue({
      data: {
        id: 77,
        public_id: 'bk77',
        title: 'Brand strategy call',
        price_credits: 120,
        share_url: 'http://nalar.test/consultations/bk77/join',
      },
    });
    await render(<ManageConsultations />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Start Brand strategy call now' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/consultations/instant', { consultation_offering_id: 'svc1' });
    expect(await screen.findByText('Brand strategy call is live')).toBeTruthy();
    expect(
      screen.getByText('Send this link to anyone you want on the call. They pay 120 credits to join.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Share link' }));
    expect(share).toHaveBeenCalledWith({
      message: expect.stringContaining('http://nalar.test/consultations/bk77/join'),
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Open the room' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/consultations/room', params: { booking: '77' } });
  });

  test('a session that cannot start says why', async () => {
    routeGets([call], null, settings({ instant_enabled: true }));
    mockPost.mockRejectedValue(new ApiError(422, 'You already have a session at this time.'));
    await render(<ManageConsultations />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Start Brand strategy call now' }));

    expect(await screen.findByText('You already have a session at this time.')).toBeTruthy();
    expect(screen.queryByText('Brand strategy call is live')).toBeNull();
  });

  // CONSULT-19. The creator lost the link and could not get back to the session.
  const running = {
    id: 77,
    public_id: 'bk77',
    title: 'Brand strategy call',
    price_credits: 120,
    share_url: 'http://nalar.test/consultations/bk77/join',
  };

  test('a session still running shows again when the screen opens', async () => {
    routeGets([call], null, settings({ instant_enabled: true }), running);
    await render(<ManageConsultations />);

    expect(await screen.findByText('Brand strategy call is live')).toBeTruthy();
    expect(screen.getByText('http://nalar.test/consultations/bk77/join')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Share link' })).toBeTruthy();
  });

  test('End session, after a confirm, closes it so another can start', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    routeGets([call], null, settings({ instant_enabled: true }), running);
    mockPost.mockResolvedValue({ data: { public_id: 'bk77', status: 'completed' } });
    await render(<ManageConsultations />);

    await fireEvent.press(await screen.findByRole('button', { name: 'End session' }));
    const [title, , buttons] = alert.mock.calls[0] as [string, string, { text: string; onPress?: () => void }[]];
    expect(title).toBe('End Brand strategy call?');
    expect(mockPost).not.toHaveBeenCalled();
    await waitFor(() => buttons.find((b) => b.text === 'End session')?.onPress?.());

    expect(mockPost).toHaveBeenCalledWith('/api/v1/consultations/bookings/bk77/end');
    expect(await screen.findByText('Session ended. You can start a new one.')).toBeTruthy();
    expect(screen.queryByText('Brand strategy call is live')).toBeNull();
  });

  test('if ending fails, the session stays and says why', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    routeGets([call], null, settings({ instant_enabled: true }), running);
    mockPost.mockRejectedValue(new ApiError(422, 'This session has already ended.'));
    await render(<ManageConsultations />);

    await fireEvent.press(await screen.findByRole('button', { name: 'End session' }));
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await waitFor(() => buttons.find((b) => b.text === 'End session')?.onPress?.());

    expect(await screen.findByText('This session has already ended.')).toBeTruthy();
    expect(screen.getByText('Brand strategy call is live')).toBeTruthy();
  });
});
