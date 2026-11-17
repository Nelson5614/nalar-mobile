import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import SeriesForm from '@/app/series/edit';
import HostedSeries from '@/app/series/hosted';
import ManageSeries from '@/app/series/manage';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPatch = jest.fn();
const mockDelete = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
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
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));

const earnings = { data: { credit_value_lsl: 3, platform_fee_percentage: 25, sale_fees: { series: 10 } } };
const myVideos = {
  data: [
    { id: 1, title: 'Part one' },
    { id: 2, title: 'Part two' },
  ],
  current_page: 1,
  last_page: 1,
};
const series = (extra: object = {}) => ({
  id: 4,
  title: 'Lighting course',
  description: 'All about light',
  is_premium: true,
  bundle_price_credits: 50,
  cover_url: null,
  media_count: 2,
  media: [
    { id: 1, title: 'Part one' },
    { id: 2, title: 'Part two' },
  ],
  ...extra,
});

function routeGets() {
  mockGet.mockImplementation((path: string) => {
    if (path === '/api/v1/creator/earnings') return Promise.resolve(earnings);
    if (path.startsWith('/api/v1/media?mine=1')) return Promise.resolve(myVideos);
    if (path.startsWith('/api/v1/series?user_id=')) return Promise.resolve({ data: [series()] });
    return Promise.resolve({ data: series() });
  });
}

const sent = (form: FormData) => {
  const fields: Record<string, unknown[]> = {};
  for (const [key, value] of (form as any).entries()) (fields[key] ??= []).push(value);
  return fields;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  routeGets();
});

// The web Creator Studio's Series tab (SeriesManager.vue).
describe('your series', () => {
  test('lists your series with their price and videos', async () => {
    await render(<ManageSeries />);

    expect(await screen.findByText('Lighting course')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/series?user_id=6');
    expect(screen.getByText('2 videos · 50 credits')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Manage Lighting course' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/series/hosted', params: { id: '4' } });
  });
});

describe('creating a series', () => {
  test('needs at least one video, as the web does', async () => {
    await render(<SeriesForm />);

    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Lighting course');
    await fireEvent.press(screen.getByRole('button', { name: 'Create series' }));

    expect(screen.getByText('Add at least one video: pick from your posted videos.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('creates a premium series from posted videos, with the estimate and a thumbnail', async () => {
    mockPickImages.mockResolvedValue({
      files: [{ uri: 'file:///c.jpg', name: 'c.jpg', type: 'image/jpeg', size: 9 }],
    });
    mockPost.mockResolvedValue({ data: series() });
    await render(<SeriesForm />);

    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Lighting course');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Premium series' }));
    await fireEvent.changeText(screen.getByLabelText('Bundle price (credits)'), '50');
    // 50 credits at M3 less the 10% series fee.
    expect(screen.getByText('Estimated earnings: M135.00 per series unlock')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Choose thumbnail' }));
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Part two' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Part one' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Create series' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    const [path, form] = mockPost.mock.calls[0];
    expect(path).toBe('/api/v1/series');
    // Picked order leads the series.
    expect(sent(form)).toMatchObject({
      title: ['Lighting course'],
      is_premium: ['1'],
      bundle_price_credits: ['50'],
      'media_ids[]': ['2', '1'],
    });
    expect(sent(form).cover_image).toHaveLength(1);
  });

  test('searches your videos on the server', async () => {
    await render(<SeriesForm />);

    await fireEvent.changeText(await screen.findByLabelText('Search your videos'), 'two');

    await waitFor(() =>
      expect(mockGet).toHaveBeenCalledWith('/api/v1/media?mine=1&status=ready&per_page=20&page=1&search=two'),
    );
  });

  test('shows the server’s reason when it is turned down', async () => {
    mockPost.mockRejectedValue(
      new ApiError(422, 'The given data was invalid.', { title: 'The title field is required.' }),
    );
    await render(<SeriesForm />);

    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Part one' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Create series' }));

    expect(await screen.findByText('The title field is required.')).toBeTruthy();
  });
});

describe('editing a series', () => {
  test('saves the details as JSON when the thumbnail stays', async () => {
    mockParams = { id: '4' };
    mockPatch.mockResolvedValue({ data: series() });
    await render(<SeriesForm />);

    await fireEvent.changeText(await screen.findByDisplayValue('Lighting course'), 'Lighting course II');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPatch).toHaveBeenCalledWith('/api/v1/series/4', {
      title: 'Lighting course II',
      description: 'All about light',
      is_premium: true,
      bundle_price_credits: 50,
    });
  });
});

// The web manage modal: the videos in the series and their order.
describe('one series', () => {
  beforeEach(() => {
    mockParams = { id: '4' };
  });

  test('moves a video up and saves the new order', async () => {
    mockPatch.mockResolvedValue({
      data: series({
        media: [
          { id: 2, title: 'Part two' },
          { id: 1, title: 'Part one' },
        ],
      }),
    });
    await render(<HostedSeries />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Move Part two up' }));

    expect(mockPatch).toHaveBeenCalledWith('/api/v1/series/4/media/order', { media_ids: [2, 1] });
  });

  test('removes a video', async () => {
    mockDelete.mockResolvedValue({});
    await render(<HostedSeries />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Remove Part one' }));

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/series/4/media/1');
  });

  test('adds a posted video that is not in the series yet', async () => {
    mockGet.mockImplementation((path: string) => {
      if (path.startsWith('/api/v1/media?mine=1')) {
        return Promise.resolve({
          data: [
            { id: 1, title: 'Part one' },
            { id: 3, title: 'Part three' },
          ],
          last_page: 1,
        });
      }
      return Promise.resolve({ data: series() });
    });
    mockPost.mockResolvedValue({});
    await render(<HostedSeries />);

    // Videos already in the series are not offered again.
    expect(await screen.findByRole('button', { name: 'Add Part three' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Part one' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Add Part three' }));

    expect(mockPost).toHaveBeenCalledWith('/api/v1/series/4/media', { media_id: 3 });
  });

  test('uploads a new video into it from the Upload screen', async () => {
    await render(<HostedSeries />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Upload a new video' }));

    expect(mockPush).toHaveBeenCalledWith('/upload');
  });

  test('deleting asks first and says unlocks are kept', async () => {
    mockDelete.mockResolvedValue({});
    const alert = jest.spyOn(Alert, 'alert');
    await render(<HostedSeries />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Delete series' }));
    expect(alert.mock.calls[0][1]).toBe(
      'Fans who already unlocked it keep their access; this only removes the bundle listing.',
    );
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await buttons.find((button) => button.text === 'Delete')!.onPress!();

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/series/4');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });
});
