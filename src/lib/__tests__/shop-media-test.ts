import { pickImages, pickProductFile, pickVideo, snapPhoto } from '@/lib/shop-media';

const mockLaunchLibrary = jest.fn();
const mockLaunchCamera = jest.fn();
const mockCameraPermission = jest.fn();
const mockGetDocument = jest.fn();

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: (...args: unknown[]) => mockLaunchLibrary(...args),
  launchCameraAsync: (...args: unknown[]) => mockLaunchCamera(...args),
  requestCameraPermissionsAsync: () => mockCameraPermission(),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));

jest.mock('expo-document-picker', () => ({ getDocumentAsync: (...args: unknown[]) => mockGetDocument(...args) }));

const mockResize = jest.fn();
const mockSave = jest.fn();
let mockSavedSize = 900 * 1024;

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => {
      const context = {
        resize: (size: object) => {
          mockResize(size);
          return context;
        },
        renderAsync: async () => ({ saveAsync: (options: object) => mockSave(options) }),
      };
      return context;
    },
  },
}));

jest.mock('expo-file-system', () => ({
  File: class {
    get size() {
      return mockSavedSize;
    }
  },
}));

const MB = 1024 * 1024;

beforeEach(() => {
  jest.clearAllMocks();
  mockSavedSize = 900 * 1024;
  mockSave.mockResolvedValue({ uri: 'file:///cache/shrunk.jpg', width: 2048, height: 1536 });
});

describe('shop pickers', () => {
  // An iPhone photo is HEIC, which the server's image rule turns away; the
  // compatible representation hands over a JPEG instead, as Safari does.
  test('photos and videos are asked for in a format the server accepts', async () => {
    mockLaunchLibrary.mockResolvedValue({ canceled: true });

    await pickImages(true);
    await pickVideo();

    expect(mockLaunchLibrary).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        preferredAssetRepresentationMode: 'compatible',
      }),
    );
    expect(mockLaunchLibrary).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ mediaTypes: ['videos'], preferredAssetRepresentationMode: 'compatible' }),
    );
  });

  test('backing out is not an error', async () => {
    mockLaunchLibrary.mockResolvedValue({ canceled: true });

    expect(await pickImages(false)).toBeNull();
  });

  // A phone photo is far bigger than the 4 MB the shop takes. It is shrunk to
  // 2048px on its long side and saved again as a JPEG, which also leaves its
  // location behind: covers and gallery photos are public.
  test('a large photo is shrunk and saved again as a JPEG', async () => {
    mockLaunchLibrary.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///IMG_0001.heic', fileName: 'IMG_0001.HEIC', width: 4032, height: 3024, fileSize: 6 * MB },
      ],
    });

    const picked = await pickImages(false);

    expect(mockResize).toHaveBeenCalledWith({ width: 2048 });
    expect(mockSave).toHaveBeenCalledWith({ format: 'jpeg', compress: 0.8 });
    expect(picked).toEqual({
      files: [{ uri: 'file:///cache/shrunk.jpg', name: 'IMG_0001.jpg', type: 'image/jpeg', size: 900 * 1024 }],
    });
  });

  test('a tall photo is shrunk by its height, and a small one is only saved again', async () => {
    mockLaunchLibrary.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'a', width: 3024, height: 4032 },
        { uri: 'b', width: 800, height: 600 },
      ],
    });

    await pickImages(true);

    expect(mockResize).toHaveBeenCalledTimes(1);
    expect(mockResize).toHaveBeenCalledWith({ height: 2048 });
    expect(mockSave).toHaveBeenCalledTimes(2);
  });

  test('turns down files over the server’s limits before they are sent', async () => {
    mockSavedSize = 5 * MB;
    mockLaunchLibrary.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'a', width: 2000, height: 2000 }] });
    expect(await pickImages(true)).toEqual({ error: 'Each image must be 4 MB or smaller.' });

    mockLaunchLibrary.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'v', fileSize: 101 * MB }] });
    expect(await pickVideo()).toEqual({ error: 'Videos must be 100 MB or smaller.' });

    mockGetDocument.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'p', name: 'big.pdf', size: 16 * MB }] });
    expect(await pickProductFile('pdf')).toEqual({ error: 'PDF files must be 15 MB or smaller.' });
  });

  test('a photo that cannot be prepared says so', async () => {
    mockSave.mockRejectedValue(new Error('decode failed'));
    mockLaunchLibrary.mockResolvedValue({ canceled: false, assets: [{ uri: 'a', width: 100, height: 100 }] });

    expect(await pickImages(false)).toEqual({ error: 'We couldn’t prepare that photo. Please try another one.' });
  });

  test('a product file keeps its own name for the buyer’s library', async () => {
    mockGetDocument.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///w.mp3', name: 'Lesson one.mp3', mimeType: 'audio/mpeg', size: 2 * MB }],
    });

    expect(await pickProductFile('audio')).toEqual({
      files: [{ uri: 'file:///w.mp3', name: 'Lesson one.mp3', type: 'audio/mpeg', size: 2 * MB }],
    });
    expect(mockGetDocument).toHaveBeenCalledWith(expect.objectContaining({ type: 'audio/*' }));
  });
});

// Verification photos are identity documents: a camera shot is shrunk and
// saved again like a picked photo, so its location never leaves the phone.
describe('taking a photo', () => {
  test('a camera photo is saved again as a JPEG', async () => {
    mockCameraPermission.mockResolvedValue({ granted: true });
    mockLaunchCamera.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///camera.heic', fileName: 'IMG_1.heic', width: 4032, height: 3024 }],
    });

    await expect(snapPhoto()).resolves.toEqual({
      files: [{ uri: 'file:///cache/shrunk.jpg', name: 'IMG_1.jpg', type: 'image/jpeg', size: 900 * 1024 }],
    });
    expect(mockSave).toHaveBeenCalledWith({ format: 'jpeg', compress: 0.8 });
  });

  test('without camera access it says where to allow it', async () => {
    mockCameraPermission.mockResolvedValue({ granted: false });

    await expect(snapPhoto()).resolves.toEqual({ error: 'Allow camera access in Settings to take a photo.' });
    expect(mockLaunchCamera).not.toHaveBeenCalled();
  });
});
