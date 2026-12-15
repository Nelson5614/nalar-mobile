import { act, render } from '@testing-library/react-native';

import ProtectedVideo, { fitFor } from '@/components/protected-video';

const mockViewProps: Record<string, unknown>[] = [];
const listeners: Record<string, (payload: unknown) => void> = {};

const mockPlayer = {
  currentTime: 0,
  play: jest.fn(),
  pause: jest.fn(),
  replaceAsync: jest.fn(async () => {
    // A new stream starts from the top until told otherwise.
    mockPlayer.currentTime = 0;
  }),
  addListener: (event: string, cb: (payload: unknown) => void) => {
    listeners[event] = cb;
    return { remove: jest.fn() };
  },
};

jest.mock('expo-video', () => ({
  useVideoPlayer: () => mockPlayer,
  VideoView: (props: Record<string, unknown>) => {
    mockViewProps.push(props);
    return null;
  },
}));

jest.mock('expo-screen-capture', () => ({
  usePreventScreenCapture: jest.fn(),
  enableAppSwitcherProtectionAsync: jest.fn(() => Promise.resolve()),
  disableAppSwitcherProtectionAsync: jest.fn(() => Promise.resolve()),
}));

const lastView = () => mockViewProps[mockViewProps.length - 1];

beforeEach(() => {
  mockViewProps.length = 0;
  mockPlayer.currentTime = 0;
  jest.clearAllMocks();
});

describe('fitFor', () => {
  // A phone stream is portrait, so it fills a phone held upright, as on TikTok;
  // a landscape OBS stream is shown whole with bars rather than cropped.
  test('portrait fills the screen and landscape fits inside it', () => {
    expect(fitFor({ width: 720, height: 1280 })).toBe('cover');
    expect(fitFor({ width: 1920, height: 1080 })).toBe('contain');
    expect(fitFor(undefined)).toBe('contain');
  });
});

describe('<ProtectedVideo fill />', () => {
  test('fills the screen without native controls, fitting to the stream once its size is known', async () => {
    await render(<ProtectedVideo url="https://stream.mux.com/pb.m3u8" protect={false} fill />);

    expect(lastView().nativeControls).toBe(false);
    expect(lastView().contentFit).toBe('contain');

    await act(async () => listeners.videoTrackChange?.({ videoTrack: { size: { width: 720, height: 1280 } } }));
    expect(lastView().contentFit).toBe('cover');

    await act(async () => listeners.videoTrackChange?.({ videoTrack: { size: { width: 1920, height: 1080 } } }));
    expect(lastView().contentFit).toBe('contain');
  });

  test('a video on its own page keeps its controls and 16:9 frame', async () => {
    await render(<ProtectedVideo url="https://stream.mux.com/pb.m3u8" protect={false} />);

    expect(lastView().nativeControls).toBe(true);
    expect(lastView().contentFit).toBe('contain');
  });
});

// A new quality is a new stream link. A new player would start again from the
// beginning, so the same player swaps streams and carries on where it was.
describe('<ProtectedVideo /> changing quality', () => {
  test('swaps the stream in place and goes back to the same moment', async () => {
    const view = await render(<ProtectedVideo url="https://stream.mux.com/pb.m3u8" protect={false} />);
    mockPlayer.currentTime = 95;

    await view.rerender(<ProtectedVideo url="https://stream.mux.com/pb.m3u8?max_resolution=480p" protect={false} />);
    await act(async () => {});

    expect(mockPlayer.replaceAsync).toHaveBeenCalledWith('https://stream.mux.com/pb.m3u8?max_resolution=480p');
    expect(mockPlayer.currentTime).toBe(95);
    expect(mockPlayer.play).toHaveBeenCalled();
  });

  test('the first stream is not swapped for itself', async () => {
    await render(<ProtectedVideo url="https://stream.mux.com/pb.m3u8" protect={false} />);
    await act(async () => {});

    expect(mockPlayer.replaceAsync).not.toHaveBeenCalled();
  });
});

// The app is held upright, so fullscreen stayed upright too and a landscape
// video played small. Full screen now turns the picture to suit the video.
describe('<ProtectedVideo /> fullscreen', () => {
  test('a landscape video goes full screen sideways', async () => {
    await render(<ProtectedVideo url="https://stream.mux.com/pb.m3u8" protect={false} />);

    await act(async () => listeners.videoTrackChange?.({ videoTrack: { size: { width: 1920, height: 1080 } } }));

    expect(lastView().fullscreenOptions).toEqual({ enable: true, orientation: 'landscape' });
  });

  test('a portrait video stays upright in full screen', async () => {
    await render(<ProtectedVideo url="https://stream.mux.com/pb.m3u8" protect={false} />);

    await act(async () => listeners.videoTrackChange?.({ videoTrack: { size: { width: 720, height: 1280 } } }));

    expect(lastView().fullscreenOptions).toEqual({ enable: true, orientation: 'portrait' });
  });

  test('a paid video still has no full screen, so its watermark stays on', async () => {
    await render(<ProtectedVideo url="https://stream.mux.com/pb.m3u8" protect watermark="E7A8" />);

    await act(async () => listeners.videoTrackChange?.({ videoTrack: { size: { width: 1920, height: 1080 } } }));

    expect(lastView().fullscreenOptions).toMatchObject({ enable: false });
  });
});

// Picture-in-picture: a free video or stream keeps playing in a small window
// over other apps when the viewer leaves Nalar. Paid and subscriber video never
// does, since outside the app its watermark and capture blocking cannot follow.
describe('<ProtectedVideo /> picture-in-picture', () => {
  test('a free video or live stream floats out when the viewer leaves the app', async () => {
    await render(<ProtectedVideo url="https://stream.mux.com/pb.m3u8" protect={false} fill />);

    expect(lastView().allowsPictureInPicture).toBe(true);
    expect(lastView().startsPictureInPictureAutomatically).toBe(true);
  });

  test('protected video never leaves the app', async () => {
    await render(<ProtectedVideo url="https://stream.mux.com/pb.m3u8?token=t" protect watermark="E7A8" />);

    expect(lastView().allowsPictureInPicture).toBe(false);
    expect(lastView().startsPictureInPictureAutomatically).toBe(false);
  });
});

