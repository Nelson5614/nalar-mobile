import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import CircleForm from '@/app/circles/edit';
import HostedCircle from '@/app/circles/hosted';
import ManageCircles from '@/app/circles/manage';
import SessionForm from '@/app/circles/session';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPatch = jest.fn();
const mockDelete = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockOpen = jest.fn();
const mockPickImages = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    patch: (...args: unknown[]) => mockPatch(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
  useSession: () => ({ launch: { route: 'home', me: { id: 6, name: 'Sarah Creator' } } }),
}));

jest.mock('@/lib/shop-media', () => ({
  pickImages: (...args: unknown[]) => mockPickImages(...args),
  blobOf: () => new Blob(['photo']),
}));

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args), back: (...args: unknown[]) => mockBack(...args) },
  Redirect: () => null,
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));

jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...args: unknown[]) => mockOpen(...args) }));

const earnings = { data: { credit_value_lsl: 3, platform_fee_percentage: 25, sale_fees: { circle: 10 } } };
const circle = (extra: object = {}) => ({
  id: 11,
  public_id: 'c11',
  title: 'Lighting club',
  description: 'Weekly lighting lessons',
  cover_image_url: null,
  is_free: false,
  monthly_price_credits: 30,
  max_members: 25,
  member_count: 4,
  ...extra,
});
const session = (extra: object = {}) => ({
  id: 5,
  title: 'Week one',
  scheduled_for: '2026-11-20T18:00:00+02:00',
  duration_minutes: 60,
  status: 'scheduled',
  ...extra,
});

const sent = (form: FormData) => {
  const fields: Record<string, unknown[]> = {};
  for (const [key, value] of (form as any).entries()) (fields[key] ??= []).push(value);
  return fields;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});

// The web Creator Studio's Circles tab (CirclesManager.vue).
describe('your circles', () => {
  test('lists only your own circles with their price and members', async () => {
    mockGet.mockResolvedValue({
      data: [circle(), circle({ id: 12, title: 'Open studio', is_free: true, max_members: null, member_count: 1 })],
    });
    await render(<ManageCircles />);

    expect(await screen.findByText('Lighting club')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/circles?user_id=6');
    expect(screen.getByText('30 credits/mo')).toBeTruthy();
    expect(screen.getByText('4 members · 25 max')).toBeTruthy();
    expect(screen.getByText('Free')).toBeTruthy();
    expect(screen.getByText('1 member')).toBeTruthy();
  });

  test('with none yet it says what a circle is for', async () => {
    mockGet.mockResolvedValue({ data: [] });
    await render(<ManageCircles />);

    expect(await screen.findByText('No circles yet.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'New circle' }));
    expect(mockPush).toHaveBeenCalledWith('/circles/edit');
  });

  test('a circle opens its own page', async () => {
    mockGet.mockResolvedValue({ data: [circle()] });
    await render(<ManageCircles />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Manage Lighting club' }));

    expect(mockPush).toHaveBeenCalledWith({ pathname: '/circles/hosted', params: { id: '11' } });
  });
});

describe('creating and editing a circle', () => {
  test('creates a paid circle with a cover and shows what a member earns', async () => {
    mockGet.mockResolvedValue(earnings);
    mockPickImages.mockResolvedValue({
      files: [{ uri: 'file:///cover.jpg', name: 'cover.jpg', type: 'image/jpeg', size: 10 }],
    });
    mockPost.mockResolvedValue({ circle: circle() });
    await render(<CircleForm />);

    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Lighting club');
    await fireEvent.press(screen.getByRole('button', { name: 'Paid' }));
    await fireEvent.changeText(screen.getByLabelText('Monthly price (credits)'), '30');
    // 30 credits at M3 less the 10% circle fee.
    expect(screen.getByText('Estimated earnings: M81.00 per member/month')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Max members (optional)'), '25');
    await fireEvent.press(screen.getByRole('button', { name: 'Choose cover image' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Create circle' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    const [path, form] = mockPost.mock.calls[0];
    expect(path).toBe('/api/v1/circles');
    expect(sent(form)).toMatchObject({
      title: ['Lighting club'],
      is_free: ['0'],
      monthly_price_credits: ['30'],
      max_members: ['25'],
    });
    expect(sent(form).cover_image).toHaveLength(1);
  });

  test('a free circle sends no price', async () => {
    mockGet.mockResolvedValue(earnings);
    mockPost.mockResolvedValue({ circle: circle({ is_free: true }) });
    await render(<CircleForm />);

    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Open studio');
    await fireEvent.press(screen.getByRole('button', { name: 'Create circle' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(sent(mockPost.mock.calls[0][1])).toMatchObject({ is_free: ['1'] });
    expect(sent(mockPost.mock.calls[0][1]).monthly_price_credits).toBeUndefined();
  });

  test('editing changes the details, as the web edit tab does', async () => {
    mockParams = { id: '11' };
    mockGet.mockImplementation((path: string) =>
      Promise.resolve(path === '/api/v1/creator/earnings' ? earnings : { circle: circle() }),
    );
    mockPatch.mockResolvedValue({ circle: circle({ monthly_price_credits: 40 }) });
    await render(<CircleForm />);

    expect(await screen.findByDisplayValue('Lighting club')).toBeTruthy();
    // Free or paid is set when the circle is made.
    expect(screen.queryByRole('button', { name: 'Free' })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Monthly price (credits)'), '40');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPatch).toHaveBeenCalledWith('/api/v1/circles/11', {
      title: 'Lighting club',
      description: 'Weekly lighting lessons',
      monthly_price_credits: 40,
      max_members: 25,
    });
  });

  test('shows the server’s reason when it is turned down', async () => {
    mockGet.mockResolvedValue(earnings);
    mockPost.mockRejectedValue(
      new ApiError(422, 'The given data was invalid.', { title: 'The title field is required.' }),
    );
    await render(<CircleForm />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Create circle' }));

    expect(await screen.findByText('The title field is required.')).toBeTruthy();
  });
});

// The web's manage modal: sessions, edit and the danger zone.
describe('one circle', () => {
  function routeGets(sessions: object[]) {
    mockParams = { id: '11' };
    mockGet.mockImplementation((path: string) =>
      Promise.resolve(path.endsWith('/sessions') ? { data: sessions } : { circle: circle() }),
    );
  }

  test('lists the sessions with what can be done to each', async () => {
    routeGets([
      session(),
      session({ id: 6, title: 'Q and A', status: 'live' }),
      session({ id: 7, title: 'Old', status: 'ended' }),
    ]);
    await render(<HostedCircle />);

    expect(await screen.findByText('Week one')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit Week one' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel Week one' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'End Q and A' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit Old' })).toBeNull();
  });

  test('going live starts the session in the app', async () => {
    routeGets([session()]);
    await render(<HostedCircle />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Go live with Week one' }));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/circle/live',
      params: { session: '5', title: 'Week one', host: '1', start: '1' },
    });
  });

  test('a session already live can be rejoined by the host', async () => {
    routeGets([session({ status: 'live' })]);
    await render(<HostedCircle />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Rejoin Week one' }));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/circle/live',
      params: { session: '5', title: 'Week one', host: '1' },
    });
  });

  test('cancelling a session asks first', async () => {
    routeGets([session()]);
    mockDelete.mockResolvedValue({});
    const alert = jest.spyOn(Alert, 'alert');
    await render(<HostedCircle />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel Week one' }));
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await buttons.find((button) => button.text === 'Cancel session')!.onPress!();

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/circle-sessions/5');
  });

  test('ends a live session', async () => {
    routeGets([session({ status: 'live' })]);
    mockPost.mockResolvedValue({ session: session({ status: 'ended' }) });
    await render(<HostedCircle />);

    await fireEvent.press(await screen.findByRole('button', { name: 'End Week one' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/circle-sessions/5/end');
    expect(await screen.findByText('Ended')).toBeTruthy();
  });

  test('opens the chat, the details and a new session', async () => {
    routeGets([]);
    await render(<HostedCircle />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Open group chat' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/circle/chat', params: { id: '11', title: 'Lighting club' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Edit details' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/circles/edit', params: { id: '11' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Schedule a session' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/circles/session', params: { circle: '11' } });
  });

  test('deleting the circle asks first, then leaves', async () => {
    routeGets([]);
    mockDelete.mockResolvedValue({});
    const alert = jest.spyOn(Alert, 'alert');
    await render(<HostedCircle />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Delete circle' }));
    expect(alert.mock.calls[0][1]).toBe(
      'This will permanently delete the circle and cancel all memberships. This action cannot be undone.',
    );
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await buttons.find((button) => button.text === 'Delete permanently')!.onPress!();

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/circles/11');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });
});

describe('scheduling a session', () => {
  test('schedules a session at a date and time', async () => {
    mockParams = { circle: '11' };
    mockPost.mockResolvedValue({ session: session() });
    await render(<SessionForm />);

    await fireEvent.changeText(screen.getByLabelText('Session title'), 'Week one');
    await fireEvent.changeText(screen.getByLabelText('Date'), '2099-11-20');
    await fireEvent.changeText(screen.getByLabelText('Time'), '18:00');
    await fireEvent.press(screen.getByRole('button', { name: 'Schedule session' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPost).toHaveBeenCalledWith('/api/v1/circles/11/sessions', {
      title: 'Week one',
      scheduled_for: '2099-11-20T18:00',
      duration_minutes: 60,
    });
  });

  test('a time that has passed is turned down before sending', async () => {
    mockParams = { circle: '11' };
    await render(<SessionForm />);

    await fireEvent.changeText(screen.getByLabelText('Session title'), 'Week one');
    await fireEvent.changeText(screen.getByLabelText('Date'), '2020-01-01');
    await fireEvent.changeText(screen.getByLabelText('Time'), '18:00');
    await fireEvent.press(screen.getByRole('button', { name: 'Schedule session' }));

    expect(screen.getByText('Scheduled time must be in the future.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('moving a session sends the new time', async () => {
    mockParams = { circle: '11', id: '5' };
    mockGet.mockResolvedValue({ data: [session()] });
    mockPatch.mockResolvedValue({ session: session() });
    await render(<SessionForm />);

    expect(await screen.findByDisplayValue('Week one')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Date'), '2099-12-01');
    await fireEvent.press(screen.getByRole('button', { name: 'Save session' }));

    await waitFor(() => expect(mockPatch).toHaveBeenCalled());
    expect(mockPatch.mock.calls[0][0]).toBe('/api/v1/circle-sessions/5');
    expect(mockPatch.mock.calls[0][1]).toMatchObject({
      title: 'Week one',
      scheduled_for: expect.stringMatching(/^2099-12-01T\d\d:\d\d$/),
    });
  });
});
