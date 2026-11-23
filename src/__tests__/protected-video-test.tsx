import { act, render } from '@testing-library/react-native';

import ProtectedVideo, { fitFor } from '@/components/protected-video';

const mockViewProps: Record<string, unknown>[] = [];
const listeners: Record<string, (payload: unknown) => void> = {};

jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({
    play: jest.fn(),
    pause: jest.fn(),
    addListener: (event: string, cb: (payload: unknown) => void) => {
      listeners[event] = cb;
      return { remove: jest.fn() };
    },
  }),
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
