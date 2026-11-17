import { looksLikeSpark, pickUploadVideo, putToMux, sparkProblem } from '@/lib/video-upload';

const mockCreateUploadTask = jest.fn();
const mockLaunch = jest.fn();

jest.mock('expo-file-system/legacy', () => ({
  createUploadTask: (...args: unknown[]) => mockCreateUploadTask(...args),
  FileSystemUploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
}));

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: (...args: unknown[]) => mockLaunch(...args),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));

const video = (extra: object = {}) => ({
  uri: 'file:///clip.mp4',
  name: 'clip.mp4',
  type: 'video/mp4',
  size: 1000,
  durationSeconds: 30,
  width: 1080,
  height: 1920,
  ...extra,
});

describe('the Spark rules the web checks before posting', () => {
  it('accepts a portrait 9:16 video of 90 seconds or less', () => {
    expect(sparkProblem(video(), 90)).toBeNull();
  });

  it('turns down anything longer than 90 seconds', () => {
    expect(sparkProblem(video({ durationSeconds: 91 }), 90)).toBe('Sparks must be 90 seconds or shorter.');
  });

  it('turns down a landscape or square video', () => {
    expect(sparkProblem(video({ width: 1920, height: 1080 }), 90)).toBe('Sparks must be portrait 9:16 videos.');
    expect(sparkProblem(video({ width: 1080, height: 1080 }), 90)).toBe('Sparks must be portrait 9:16 videos.');
  });

  it('says a short vertical video will be posted as a Spark, as the server does', () => {
    expect(looksLikeSpark(video(), 90)).toBe(true);
    expect(looksLikeSpark(video({ durationSeconds: 300 }), 90)).toBe(false);
    expect(looksLikeSpark(video({ width: 1920, height: 1080 }), 90)).toBe(false);
  });
});

describe('picking a video', () => {
  it('reads the length in whole seconds and the shape of the video', async () => {
    mockLaunch.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///a.mov',
          fileName: 'Beach day.mov',
          mimeType: 'video/quicktime',
          fileSize: 5,
          duration: 12_300,
          width: 720,
          height: 1280,
        },
      ],
    });

    await expect(pickUploadVideo()).resolves.toEqual({
      video: {
        uri: 'file:///a.mov',
        name: 'Beach day.mov',
        type: 'video/quicktime',
        size: 5,
        durationSeconds: 13,
        width: 720,
        height: 1280,
      },
    });
    expect(mockLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ['videos'], preferredAssetRepresentationMode: 'compatible' }),
    );
  });

  it('treats backing out as nothing picked, not an error', async () => {
    mockLaunch.mockResolvedValue({ canceled: true, assets: null });

    await expect(pickUploadVideo()).resolves.toBeNull();
  });
});

describe('sending the file to the upload link', () => {
  const task = (result: unknown) => ({ uploadAsync: jest.fn().mockResolvedValue(result) });

  it('puts the file as the whole body and reports how far it has got', async () => {
    const progress = jest.fn();
    mockCreateUploadTask.mockImplementation((_url, _uri, _options, callback) => {
      callback({ totalBytesSent: 25, totalBytesExpectedToSend: 100 });
      return task({ status: 200, body: '', headers: {} });
    });

    await putToMux('https://storage.mux.com/up', video(), progress);

    expect(mockCreateUploadTask).toHaveBeenCalledWith(
      'https://storage.mux.com/up',
      'file:///clip.mp4',
      expect.objectContaining({ httpMethod: 'PUT', uploadType: 0, headers: { 'Content-Type': 'video/mp4' } }),
      expect.any(Function),
    );
    expect(progress).toHaveBeenCalledWith(0.25);
  });

  it('fails with a plain message when the upload is turned down', async () => {
    mockCreateUploadTask.mockReturnValue(task({ status: 403, body: '<Error>AccessDenied</Error>', headers: {} }));

    await expect(putToMux('https://storage.mux.com/up', video(), jest.fn())).rejects.toThrow(
      'The upload didn’t finish. Check your connection and try again.',
    );
  });

  it('fails with the same message when the connection drops', async () => {
    mockCreateUploadTask.mockReturnValue({
      uploadAsync: jest.fn().mockRejectedValue(new Error('NSURLErrorDomain -1009')),
    });

    await expect(putToMux('https://storage.mux.com/up', video(), jest.fn())).rejects.toThrow(
      'The upload didn’t finish. Check your connection and try again.',
    );
  });
});
