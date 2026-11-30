import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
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
        <View
          style={
            minimised
              ? [styles.mini, { bottom: insets.bottom + MINI_LIFT, right: insets.right + 12 }]
              : StyleSheet.absoluteFill
          }>
          <LiveRoom
            serverUrl={active.serverUrl}
            token={active.token}
            title={active.title}
            subtitle={active.subtitle}
            onLeave={end}
            minimised={minimised}
            onMinimise={minimise}
            onExpand={expand}
          />
        </View>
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
