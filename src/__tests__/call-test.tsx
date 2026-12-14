import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { BackHandler, Pressable, StyleSheet, Text } from 'react-native';

import { CallProvider, moveMini, placeMini, useCall } from '@/components/call';

const mockMounts = jest.fn();
const mockEnd = jest.fn();
let mockTracks: { participant: { identity: string; name: string; isLocal: boolean } }[] = [];

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

// LiveKit's native room, stood in for. Each time the room is made counts as a
// new connection, which is what minimising must never cause.
jest.mock('@livekit/react-native', () => {
  const { useEffect: effect } = jest.requireActual('react');
  return {
    registerGlobals: jest.fn(),
    AudioSession: { startAudioSession: jest.fn(), stopAudioSession: jest.fn() },
    LiveKitRoom: ({ children }: { children: React.ReactNode }) => {
      effect(() => mockMounts(), []);
      return children;
    },
    useConnectionState: () => 'connected',
    useTracks: (sources: unknown[]) => (sources[0] === 'screen_share' ? [] : mockTracks),
    useDataChannel: () => ({ send: jest.fn(), isSending: false }),
    useLocalParticipant: () => ({
      localParticipant: {
        setMicrophoneEnabled: jest.fn(),
        setCameraEnabled: jest.fn(),
        getTrackPublication: () => undefined,
      },
      isMicrophoneEnabled: true,
      isCameraEnabled: true,
    }),
    isTrackReference: () => true,
    useIsMuted: () => false,
    useIsSpeaking: () => false,
    VideoTrack: () => null,
  };
});
jest.mock('livekit-client', () => ({
  Track: { Source: { Camera: 'camera', Microphone: 'microphone', ScreenShare: 'screen_share' } },
  ConnectionState: { Connected: 'connected', Connecting: 'connecting', Reconnecting: 'reconnecting' },
}));

const call = {
  key: 'consultation-50',
  serverUrl: 'wss://live.test',
  token: 'jwt',
  title: 'Portfolio review',
  subtitle: 'with Sarah Creator',
  onEnd: () => mockEnd(),
};

/** Stands in for a screen: starts the call, and shows what the app shows under it. */
function Screen() {
  const { start, active } = useCall();
  useEffect(() => {
    start(call);
  }, [start]);

  return (
    <>
      <Text>{active ? 'call running' : 'no call'}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Start again" onPress={() => start(call)} />
    </>
  );
}

const renderApp = () =>
  render(
    <CallProvider>
      <Screen />
    </CallProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  mockTracks = [
    { participant: { identity: '5', name: 'John Fan', isLocal: true } },
    { participant: { identity: '6', name: 'Sarah Creator', isLocal: false } },
  ];
});

// The owner asked for the small window to go wherever the person drags it.
describe('moving the small window', () => {
  // A phone 400 by 800 points with a notch and a home bar.
  const area = { width: 400, height: 800, insets: { top: 50, bottom: 30, left: 0, right: 0 } };

  test('it starts in the bottom right corner, above the tab bar', () => {
    expect(placeMini(area)).toEqual({ x: 400 - 12 - 112, y: 800 - 30 - 96 - 160 });
  });

  test('a drag moves it by as far as the finger went', () => {
    expect(moveMini({ x: 100, y: 300 }, -40, 120, area)).toEqual({ x: 60, y: 420 });
  });

  test('it cannot be dragged off the screen or under the notch and home bar', () => {
    expect(moveMini({ x: 100, y: 300 }, -500, -500, area)).toEqual({ x: 8, y: 50 + 8 });
    expect(moveMini({ x: 100, y: 300 }, 500, 900, area)).toEqual({ x: 400 - 8 - 112, y: 800 - 30 - 8 - 160 });
  });

  test('it stays where it was left when the call is shrunk again', async () => {
    await renderApp();
    await fireEvent.press(screen.getByRole('button', { name: 'Minimise call' }));
    const window = screen.getByTestId('call-window');
    const start = StyleSheet.flatten(window.props.style);

    // The window's own drag handlers, as a finger presses, moves 50 points up and left, and lets go.
    await act(() => {
      window.props.onResponderGrant?.(dragEvent(0, 0));
      window.props.onResponderMove?.(dragEvent(-50, -50));
      window.props.onResponderRelease?.(dragEvent(-50, -50));
    });
    const moved = StyleSheet.flatten(screen.getByTestId('call-window').props.style);
    expect({ x: moved.left, y: moved.top }).toEqual({ x: start.left - 50, y: start.top - 50 });

    await fireEvent.press(screen.getByLabelText('Return to call with Sarah Creator'));
    await fireEvent.press(screen.getByRole('button', { name: 'Minimise call' }));
    const again = StyleSheet.flatten(screen.getByTestId('call-window').props.style);
    expect({ x: again.left, y: again.top }).toEqual({ x: moved.left, y: moved.top });
  });
});

/** One finger that pressed at (200, 400) and is now dx, dy away, as React Native reports it. */
function dragEvent(dx: number, dy: number) {
  const touch = {
    touchActive: true,
    startPageX: 200,
    startPageY: 400,
    startTimeStamp: 0,
    currentPageX: 200 + dx,
    currentPageY: 400 + dy,
    currentTimeStamp: dx || dy ? 100 : 1,
    previousPageX: 200,
    previousPageY: 400,
    previousTimeStamp: 0,
  };
  return {
    nativeEvent: { changedTouches: [], touches: [], pageX: 200 + dx, pageY: 400 + dy },
    touchHistory: {
      touchBank: [touch],
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: touch.currentTimeStamp,
    },
  };
}

// The web keeps a call in a floating window while you browse (callStore,
// CallOverlay); the app now does the same.
describe('a call that follows you around the app', () => {
  test('starts full screen, with a way to shrink it', async () => {
    await renderApp();

    expect(screen.getByText('Portfolio review')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Leave' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Minimise call' })).toBeTruthy();
    expect(screen.queryByTestId('call-mini')).toBeNull();
  });

  test('minimised, it floats as a small window and the room stays connected', async () => {
    await renderApp();

    await fireEvent.press(screen.getByRole('button', { name: 'Minimise call' }));

    expect(screen.getByTestId('call-mini')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Minimise call' })).toBeNull();
    // The other person shows in the window, not yourself.
    expect(screen.getByLabelText('Return to call with Sarah Creator')).toBeTruthy();
    expect(screen.getByText('call running')).toBeTruthy();
    expect(mockMounts).toHaveBeenCalledTimes(1);
  });

  test('tapping the window brings the call back full screen, still the same connection', async () => {
    await renderApp();
    await fireEvent.press(screen.getByRole('button', { name: 'Minimise call' }));

    await fireEvent.press(screen.getByLabelText('Return to call with Sarah Creator'));

    expect(screen.getByRole('button', { name: 'Minimise call' })).toBeTruthy();
    expect(screen.queryByTestId('call-mini')).toBeNull();
    expect(mockMounts).toHaveBeenCalledTimes(1);
  });

  test('hanging up from the window ends the call and tells the screen', async () => {
    await renderApp();
    await fireEvent.press(screen.getByRole('button', { name: 'Minimise call' }));

    await fireEvent.press(screen.getByRole('button', { name: 'End call' }));

    expect(screen.queryByTestId('call-mini')).toBeNull();
    expect(screen.getByText('no call')).toBeTruthy();
    expect(mockEnd).toHaveBeenCalledTimes(1);
  });

  test('Leave in the full call ends it too', async () => {
    await renderApp();

    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));

    expect(screen.getByText('no call')).toBeTruthy();
    expect(mockEnd).toHaveBeenCalledTimes(1);
  });

  // Android's back button: on the web, leaving the page shrinks the call
  // rather than ending it.
  test('the back button shrinks the call instead of ending it', async () => {
    const handlers: Parameters<typeof BackHandler.addEventListener>[1][] = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      handlers.push(handler);
      return { remove: () => handlers.splice(handlers.indexOf(handler), 1) };
    });
    await renderApp();

    let handled: boolean | null | undefined = false;
    await act(async () => {
      handled = handlers[handlers.length - 1]?.({} as never);
    });

    expect(handled).toBe(true);
    expect(screen.getByTestId('call-mini')).toBeTruthy();
    expect(mockEnd).not.toHaveBeenCalled();
  });

  test('starting the same call again while it runs just brings it back', async () => {
    await renderApp();
    await fireEvent.press(screen.getByRole('button', { name: 'Minimise call' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Start again' }));

    expect(screen.getByRole('button', { name: 'Minimise call' })).toBeTruthy();
    expect(mockMounts).toHaveBeenCalledTimes(1);
  });
});
