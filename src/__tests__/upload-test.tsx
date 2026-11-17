import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import Upload from '@/app/upload';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockReplace = jest.fn();
const mockPickVideo = jest.fn();
const mockPickImages = jest.fn();
const mockPickSubtitle = jest.fn();
const mockPut = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

jest.mock('@/lib/video-upload', () => {
  const actual = jest.requireActual('@/lib/video-upload');
  return {
    sparkProblem: actual.sparkProblem,
    looksLikeSpark: actual.looksLikeSpark,
    pickUploadVideo: () => mockPickVideo(),
    pickSubtitle: () => mockPickSubtitle(),
    putToMux: (...args: unknown[]) => mockPut(...args),
  };
});

jest.mock('@/lib/shop-media', () => ({
  pickImages: (...args: unknown[]) => mockPickImages(...args),
  // Any Blob stands in for Expo's File read from disk.
  blobOf: () => new Blob(['file contents']),
}));

jest.mock('expo-router', () => ({
  router: { replace: (...args: unknown[]) => mockReplace(...args) },
  Stack: { Screen: () => null },
}));

const options = (extra: object = {}) => ({
  data: {
    price: { min: 1, max: 1000 },
    earnings: { credit_value_lsl: 3, platform_fee_percentage: 10 },
    spark_max_seconds: 90,
    series: [{ id: 4, title: 'Sesotho lessons', media_count: 3 }],
    ...extra,
  },
});

const clip = (extra: object = {}) => ({
  video: {
    uri: 'file:///Beach day.mp4',
    name: 'Beach day.mp4',
    type: 'video/mp4',
    size: 1000,
    durationSeconds: 600,
    width: 1920,
    height: 1080,
    ...extra,
  },
});

const portrait = { durationSeconds: 30, width: 1080, height: 1920 };

const sent = (form: FormData) => {
  const fields: Record<string, unknown[]> = {};
  for (const [key, value] of (form as any).entries()) (fields[key] ??= []).push(value);
  return fields;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(options());
  mockPut.mockImplementation((_url, _file, onProgress) => {
    onProgress(0.4);
    return Promise.resolve();
  });
});

async function chooseVideo(picked = clip()) {
  mockPickVideo.mockResolvedValue(picked);
  await render(<Upload />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Select video' }));
}

describe('uploading a video', () => {
  it('starts the upload as soon as a video is chosen, as the web does', async () => {
    mockPost.mockResolvedValueOnce({ upload_url: 'https://storage.mux.com/up', media_id: 5 });

    await chooseVideo();

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith('/api/v1/media', {
        title: 'Beach day',
        description: '',
        visibility: 'public',
        category: 'Music',
      }),
    );
    expect(mockPut).toHaveBeenCalledWith('https://storage.mux.com/up', clip().video, expect.any(Function));
    expect(await screen.findByText('Upload complete. Tap Post to publish it.')).toBeTruthy();
    expect(screen.getByDisplayValue('Beach day')).toBeTruthy();
  });

  it('shows the server’s message and sends nothing when the upload cannot start', async () => {
    mockPost.mockRejectedValueOnce(new ApiError(500, 'Server error during Mux direct upload creation.'));

    await chooseVideo();

    expect(await screen.findByText('Server error during Mux direct upload creation.')).toBeTruthy();
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('shows what a premium video earns per unlock at the premium fee', async () => {
    mockPost.mockResolvedValueOnce({ upload_url: 'https://storage.mux.com/up', media_id: 5 });
    await chooseVideo();

    await fireEvent.press(await screen.findByRole('button', { name: 'Premium' }));
    await fireEvent.changeText(screen.getByLabelText('Credits required to unlock'), '10');

    // 10 credits at M3 less the 10% premium fee.
    expect(screen.getByText('Estimated earnings: M27.00 per unlock')).toBeTruthy();
  });

  it('posts the details with the price and series, then opens the video', async () => {
    mockPost
      .mockResolvedValueOnce({ upload_url: 'https://storage.mux.com/up', media_id: 5 })
      .mockResolvedValueOnce({ id: 5, public_id: 'abc123' });
    await chooseVideo();

    await fireEvent.press(await screen.findByRole('button', { name: 'Premium' }));
    await fireEvent.changeText(screen.getByLabelText('Credits required to unlock'), '12');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Sesotho lessons' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Post' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(2));
    const [path, form] = mockPost.mock.calls[1];
    expect(path).toBe('/api/v1/media/5');
    expect(sent(form)).toMatchObject({
      _method: ['PUT'],
      title: ['Beach day'],
      visibility: ['premium'],
      is_premium: ['1'],
      required_credits: ['12'],
      category: ['Music'],
      'series_ids[]': ['4'],
    });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/watch/[id]', params: { id: 'abc123' } });
  });

  it('says where a short vertical video will go before it is posted', async () => {
    mockPost.mockResolvedValueOnce({ upload_url: 'https://storage.mux.com/up', media_id: 5 });
    await chooseVideo(clip(portrait));

    expect(await screen.findByText(/This video is short and vertical, so it will be posted in Sparks/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Premium' }));
    expect(screen.queryByText(/This video is short and vertical/)).toBeNull();
  });

  it('opens Sparks when the server posts the video as a Spark', async () => {
    mockPost
      .mockResolvedValueOnce({ upload_url: 'https://storage.mux.com/up', media_id: 5 })
      .mockResolvedValueOnce({
        moved_to_spark: true,
        spark: { id: 9, public_id: 's9' },
        message: 'Posted as a Spark.',
      });
    await chooseVideo(clip(portrait));

    await fireEvent.press(await screen.findByRole('button', { name: 'Post' }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/sparks'));
  });

  it('keeps the form and shows the field’s problem when posting is turned down', async () => {
    mockPost
      .mockResolvedValueOnce({ upload_url: 'https://storage.mux.com/up', media_id: 5 })
      .mockRejectedValueOnce(
        new ApiError(422, 'The given data was invalid.', { required_credits: 'Too many credits.' }),
      );
    await chooseVideo();

    await fireEvent.press(await screen.findByRole('button', { name: 'Post' }));

    expect(await screen.findByText('Too many credits.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('sends a chosen thumbnail with the details', async () => {
    mockPost
      .mockResolvedValueOnce({ upload_url: 'https://storage.mux.com/up', media_id: 5 })
      .mockResolvedValueOnce({ id: 5, public_id: 'abc123' });
    mockPickImages.mockResolvedValue({
      files: [{ uri: 'file:///thumb.jpg', name: 'thumb.jpg', type: 'image/jpeg', size: 10 }],
    });
    await chooseVideo();

    await fireEvent.press(await screen.findByRole('button', { name: 'Choose thumbnail' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Post' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(2));
    expect(sent(mockPost.mock.calls[1][1]).thumbnail).toHaveLength(1);
  });
});

describe('posting a Spark', () => {
  async function chooseSpark(picked = clip(portrait)) {
    mockPickVideo.mockResolvedValue(picked);
    await render(<Upload />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Spark' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Select video' }));
  }

  it('turns down a landscape video before anything is sent', async () => {
    await chooseSpark(clip({ durationSeconds: 30 }));

    expect(await screen.findByText('Sparks must be portrait 9:16 videos.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('creates the Spark with its caption and length, then uploads it', async () => {
    mockPost.mockResolvedValueOnce({ upload_url: 'https://storage.mux.com/spark', spark_id: 9 });
    await chooseSpark();

    await fireEvent.changeText(await screen.findByLabelText('Caption'), 'Sunset at Maletsunyane');
    await fireEvent.press(screen.getByRole('button', { name: 'Post Spark' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith('/api/v1/sparks', {
        caption: 'Sunset at Maletsunyane',
        duration_seconds: 30,
        aspect_ratio: '9:16',
      }),
    );
    expect(mockPut).toHaveBeenCalledWith('https://storage.mux.com/spark', clip(portrait).video, expect.any(Function));
    expect(
      await screen.findByText('Upload complete. Your Spark is processing and will appear in Sparks when ready.'),
    ).toBeTruthy();
  });

  it('nothing is created until Post Spark', async () => {
    await chooseSpark();

    expect(await screen.findByRole('button', { name: 'Post Spark' })).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });
});
