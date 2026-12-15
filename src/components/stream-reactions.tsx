import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

/** The reactions a viewer can send, as the web stream page offers them. */
export const REACTIONS = [
  { key: 'heart', emoji: '❤️', label: 'React with a heart' },
  { key: 'clap', emoji: '👏', label: 'React with applause' },
  { key: 'like', emoji: '👍', label: 'React with a thumbs up' },
  { key: 'smile', emoji: '😄', label: 'React with a smile' },
  { key: 'fire', emoji: '🔥', label: 'React with fire' },
] as const;

export type ReactionKey = (typeof REACTIONS)[number]['key'];
export type ReactionEvent = { reaction: string; total?: number };

const FLOAT_MS = 1600;
// Two taps closer than this, and near each other, are a double tap.
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP = 40;

export type Point = { x: number; y: number };

/** Sends one reaction, and gives back the stream's total the server reports. */
export async function postReaction(streamId: number, key: ReactionKey): Promise<number | undefined> {
  const response = await api.post<{ total?: number }>(`/api/v1/streams/${streamId}/reactions`, { reaction: key });
  return response?.total;
}

/**
 * Calls `onDouble` with where the second tap landed when two taps come close
 * together, as a double tap on the picture does on other video apps.
 */
export function useDoubleTap(onDouble: (at: Point | undefined) => void) {
  const last = useRef<{ at: number; point?: Point } | null>(null);

  return useCallback(
    (event?: GestureResponderEvent) => {
      const native = event?.nativeEvent;
      const point =
        native && typeof native.locationX === 'number' ? { x: native.locationX, y: native.locationY } : undefined;
      const now = Date.now();
      const previous = last.current;
      const near =
        !previous?.point ||
        !point ||
        Math.hypot(previous.point.x - point.x, previous.point.y - point.y) < DOUBLE_TAP_SLOP;
      if (previous && now - previous.at < DOUBLE_TAP_MS && near) {
        last.current = null;
        onDouble(point);
      } else {
        last.current = { at: now, point };
      }
    },
    [onDouble],
  );
}

/**
 * A stream's reaction count. The server's total wins whenever it is higher,
 * and a late or out-of-order total never takes the count back down
 * (STREAM-60). `bump` counts the viewer's own tap at once.
 */
export function useReactionCount(initial: number | undefined) {
  const base = initial ?? 0;
  // What has happened since the screen was given `initial`; the count shown
  // is whichever is higher.
  const [live, setLive] = useState(0);
  const take = useCallback((total: number | undefined) => {
    if (typeof total === 'number') setLive((current) => Math.max(current, total));
  }, []);
  const bump = useCallback((by: number) => setLive((current) => Math.max(0, Math.max(current, base) + by)), [base]);

  return { count: Math.max(base, live), take, bump };
}

const NAMES: Record<string, string> = {
  heart: 'Heart',
  clap: 'Clap',
  like: 'Like',
  smile: 'Smile',
  fire: 'Fire',
};

/**
 * The count, as a pill beside the LIVE badge. Given the stream, a tap opens
 * how many of each reaction it has had (owner's request).
 */
export function ReactionCount({ count, streamId }: { count: number; streamId?: number }) {
  const [open, setOpen] = useState(false);
  const label = `${count} ${count === 1 ? 'reaction' : 'reactions'}`;
  const pill = (
    <ThemedText type="smallBold" style={styles.light}>
      {`❤️ ${count}`}
    </ThemedText>
  );

  if (streamId === undefined) {
    return (
      <View accessible accessibilityLabel={label} style={styles.countPill}>
        {pill}
      </View>
    );
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Shows each kind of reaction"
        hitSlop={6}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.countPill, pressed && { opacity: 0.7 }]}>
        {pill}
      </Pressable>
      {open ? <ReactionBreakdown streamId={streamId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

type Breakdown = { total: number; by_type: Record<string, number> };

/** A small sheet with each kind of reaction and how many there were, most first. */
function ReactionBreakdown({ streamId, onClose }: { streamId: number; onClose: () => void }) {
  const theme = useTheme();
  const [breakdown, setBreakdown] = useState<Breakdown | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get<Breakdown>(`/api/v1/streams/${streamId}/reactions`)
      .then((result) => !cancelled && setBreakdown(result))
      .catch(
        (e) => !cancelled && setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      );
    return () => {
      cancelled = true;
    };
  }, [streamId]);

  const rows = REACTIONS.map((r) => ({ ...r, count: breakdown?.by_type?.[r.key] ?? 0 }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable accessible={false} style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { backgroundColor: theme.background }]}>
          <View style={styles.sheetHead}>
            <ThemedText type="smallBold" style={styles.sheetTitle}>
              Reactions
            </ThemedText>
            {breakdown ? (
              <ThemedText type="small" themeColor="textSecondary">
                {`${breakdown.total} in all`}
              </ThemedText>
            ) : null}
          </View>
          {error ? (
            <ThemedText type="small" style={{ color: theme.danger }}>
              {error}
            </ThemedText>
          ) : !breakdown ? (
            <ActivityIndicator />
          ) : rows.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              No reactions yet. Double tap the stream to send a heart.
            </ThemedText>
          ) : (
            rows.map((row) => (
              <View
                key={row.key}
                accessible
                accessibilityLabel={`${row.emoji} ${NAMES[row.key]}: ${row.count}`}
                style={[styles.kind, { backgroundColor: theme.backgroundElement }]}>
                <ThemedText style={styles.kindEmoji}>{row.emoji}</ThemedText>
                <ThemedText style={styles.grow}>{NAMES[row.key]}</ThemedText>
                <ThemedText type="smallBold">{row.count}</ThemedText>
              </View>
            ))
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Done"
            onPress={onClose}
            style={[styles.close, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold">Done</ThemedText>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

type Floating = { id: number; emoji: string; drift: number; value: Animated.Value; at?: Point; big: boolean };

/**
 * Emoji rising up the right of the picture, for the viewer's own taps and for
 * everyone else's. Call `add(key)` for each reaction.
 */
export function useFloatingReactions() {
  const [items, setItems] = useState<Floating[]>([]);
  const next = useRef(0);

  // `at` floats it from where the viewer tapped; without it, it rises up the right.
  const add = useCallback((key: string, at?: Point) => {
    const emoji = REACTIONS.find((r) => r.key === key)?.emoji;
    if (!emoji) return;
    const item: Floating = {
      id: next.current++,
      emoji,
      drift: Math.random() * 40 - 20,
      value: new Animated.Value(0),
      at,
      big: Boolean(at),
    };
    setItems((current) => [...current.slice(-12), item]);
    Animated.timing(item.value, {
      toValue: 1,
      duration: FLOAT_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start(() => setItems((current) => current.filter((i) => i.id !== item.id)));
  }, []);

  const layer = (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {items.map((item) => (
        <Animated.Text
          key={item.id}
          style={[
            styles.float,
            item.at ? { left: item.at.x - 24, top: item.at.y - 30, fontSize: 52 } : styles.floatSide,
            {
              opacity: item.value.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] }),
              transform: [
                { translateY: item.value.interpolate({ inputRange: [0, 1], outputRange: [0, -220] }) },
                { translateX: item.value.interpolate({ inputRange: [0, 1], outputRange: [0, item.drift] }) },
                {
                  scale: item.value.interpolate({
                    inputRange: [0, 0.15, 1],
                    outputRange: item.big ? [0.4, 1.4, 1] : [0.6, 1.2, 1],
                  }),
                },
              ],
            },
          ]}>
          {item.emoji}
        </Animated.Text>
      ))}
    </View>
  );

  return { add, layer };
}

/**
 * The reaction buttons down the right of a live stream. A tap counts at once
 * and floats; the server's reply carries the true total, and a refusal takes
 * the tap back off the count.
 */
export function ReactionBar({
  streamId,
  onSent,
  onTotal,
  onFailed,
}: {
  streamId: number;
  onSent: (key: ReactionKey) => void;
  onTotal: (total: number | undefined) => void;
  onFailed: () => void;
}) {
  function send(key: ReactionKey) {
    onSent(key);
    postReaction(streamId, key).then(onTotal).catch(onFailed);
  }

  return (
    <View style={styles.bar}>
      {REACTIONS.map((reaction) => (
        <Pressable
          key={reaction.key}
          accessibilityRole="button"
          accessibilityLabel={reaction.label}
          hitSlop={4}
          onPress={() => send(reaction.key)}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
          <ThemedText style={styles.emoji}>{reaction.emoji}</ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  light: { color: '#fff' },
  countPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  bar: { gap: 8, alignItems: 'center' },
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  pressed: { transform: [{ scale: 1.15 }], backgroundColor: 'rgba(0,0,0,0.55)' },
  emoji: { fontSize: 22, lineHeight: 28 },
  float: { position: 'absolute', fontSize: 30 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36, gap: 10 },
  sheetHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 4 },
  sheetTitle: { fontSize: 18, lineHeight: 24 },
  kind: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  kindEmoji: { fontSize: 24, lineHeight: 30 },
  grow: { flex: 1 },
  close: { marginTop: 6, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  floatSide: { right: 28, bottom: 200 },
});
