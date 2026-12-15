import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, BackHandler, PanResponder, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LiveRoom } from '@/components/live-room';

export type Call = {
  // Which call this is, so starting it again while it runs brings it back
  // instead of connecting a second time.
  key: string;
  serverUrl: string;
  token: string;
  title: string;
  subtitle?: string;
  // Told when the call ends, from either the full call or the small window.
  onEnd?: () => void;
  // Leave pressed, in the full call or the small window. Without it the call
  // simply ends; with it the screen decides, as a circle's host chooses
  // between leaving and ending the session for everyone.
  onLeave?: () => void;
};

type CallState = {
  active: Call | null;
  minimised: boolean;
  start: (call: Call) => void;
  end: () => void;
  minimise: () => void;
  expand: () => void;
};

const CallContext = createContext<CallState | null>(null);

export function useCall(): CallState {
  const value = useContext(CallContext);
  if (!value) throw new Error('useCall needs a CallProvider');
  return value;
}

// The floating window's size and how far it sits above the tab bar.
const MINI_WIDTH = 112;
const MINI_HEIGHT = 160;
const MINI_LIFT = 96;
// How close the window may be dragged to the screen's safe edges.
const MINI_MARGIN = 8;
// A touch that moves less than this is a tap on the window, not a drag.
const DRAG_START = 6;

type Point = { x: number; y: number };
type Area = { width: number; height: number; insets: { top: number; bottom: number; left: number; right: number } };

/** Where the window first appears: the bottom right corner, above the tab bar. */
export function placeMini({ width, height, insets }: Area): Point {
  return { x: width - insets.right - 12 - MINI_WIDTH, y: height - insets.bottom - MINI_LIFT - MINI_HEIGHT };
}

/** Where a drag of dx, dy leaves the window, kept on screen and clear of the notch and home bar. */
export function moveMini(from: Point, dx: number, dy: number, { width, height, insets }: Area): Point {
  const keep = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
  return {
    x: keep(from.x + dx, insets.left + MINI_MARGIN, width - insets.right - MINI_MARGIN - MINI_WIDTH),
    y: keep(from.y + dy, insets.top + MINI_MARGIN, height - insets.bottom - MINI_MARGIN - MINI_HEIGHT),
  };
}

/**
 * Holds a video call above every screen, as the web's callStore and
 * CallOverlay do: full screen, or shrunk to a small floating window while the
 * person carries on in the app. The room is drawn once, in the same place in
 * the tree whichever way it shows, so shrinking and growing never reconnect.
 */
export function CallProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [active, setActive] = useState<Call | null>(null);
  const [minimised, setMinimised] = useState(false);
  const activeRef = useRef<Call | null>(null);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const start = useCallback((call: Call) => {
    setMinimised(false);
    if (activeRef.current?.key === call.key) return;
    activeRef.current = call;
    setActive(call);
  }, []);

  const end = useCallback(() => {
    const ending = activeRef.current;
    activeRef.current = null;
    setActive(null);
    setMinimised(false);
    ending?.onEnd?.();
  }, []);

  const minimise = useCallback(() => setMinimised(true), []);
  const expand = useCallback(() => setMinimised(false), []);

  // The window goes wherever it is dragged, and keeps that spot for the next
  // time the call is shrunk. Kept on screen again if the screen turns.
  const { width, height } = useWindowDimensions();
  const area = { width, height, insets };
  const [spot, setSpot] = useState<Point | null>(null);
  const here = moveMini(spot ?? placeMini(area), 0, 0, area);
  const [drag] = useState(() => new Animated.ValueXY());
  const { top, bottom, left, right } = insets;
  // Made again only when the window lands somewhere new, never during a drag.
  const mover = useMemo(() => {
    const room = { width, height, insets: { top, bottom, left, right } };
    const drop = (_: unknown, gesture: { dx: number; dy: number }) => {
      setSpot(moveMini(here, gesture.dx, gesture.dy, room));
      drag.setValue({ x: 0, y: 0 });
    };
    return PanResponder.create({
      // Taken from the buttons inside only once the finger really moves, so a tap still opens or ends the call.
      onMoveShouldSetPanResponderCapture: (_, gesture) =>
        Math.abs(gesture.dx) > DRAG_START || Math.abs(gesture.dy) > DRAG_START,
      onPanResponderMove: Animated.event([null, { dx: drag.x, dy: drag.y }], { useNativeDriver: false }),
      onPanResponderRelease: drop,
      onPanResponderTerminate: drop,
    });
    // here is drawn from these, so its x and y stand for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag, here.x, here.y, width, height, top, bottom, left, right]);

  // Android's back button shrinks a full call, as leaving the page does on the web.
  useEffect(() => {
    if (!active || minimised) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setMinimised(true);
      return true;
    });
    return () => subscription.remove();
  }, [active, minimised]);

  const value = useMemo(
    () => ({ active, minimised, start, end, minimise, expand }),
    [active, minimised, start, end, minimise, expand],
  );

  return (
    <CallContext.Provider value={value}>
      {children}
      {active ? (
        <Animated.View
          testID={minimised ? 'call-window' : undefined}
          {...(minimised ? mover.panHandlers : {})}
          style={
            minimised
              ? [styles.mini, { left: here.x, top: here.y, transform: drag.getTranslateTransform() }]
              : StyleSheet.absoluteFill
          }>
          <LiveRoom
            serverUrl={active.serverUrl}
            token={active.token}
            title={active.title}
            subtitle={active.subtitle}
            onLeave={active.onLeave ?? end}
            minimised={minimised}
            onMinimise={minimise}
            onExpand={expand}
          />
        </Animated.View>
      ) : null}
    </CallContext.Provider>
  );
}

const styles = StyleSheet.create({
  mini: {
    position: 'absolute',
    width: MINI_WIDTH,
    height: MINI_HEIGHT,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#000',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
});
