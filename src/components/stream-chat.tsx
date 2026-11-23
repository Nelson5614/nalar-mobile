import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ErrorText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { joinStreamChat, type RealtimeConfig, type StreamChatMessage } from '@/lib/realtime';
import { api, useSession } from '@/lib/session';

// Without realtime on the server, the chat checks for new messages this often.
export const CHAT_POLL_MS = 5000;
// The server's own limit (SendChatMessageRequest).
const MAX_LENGTH = 1000;
// Over the camera only the latest few fit without hiding the creator.
const OVERLAY_COUNT = 8;
const KEEP = 200;

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/** Adds messages by id, once each, oldest first. */
function merge(current: StreamChatMessage[], incoming: StreamChatMessage[]) {
  const byId = new Map(current.map((m) => [m.id, m]));
  incoming.forEach((m) => byId.set(m.id, m));
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-KEEP);
}

/**
 * A live stream's chat, from the web stream page's own endpoints and presence
 * channel. Under the player on the Watch screen, or over the camera on the
 * creator's broadcast screen (`overlay`). Writing is open only while live, as
 * the server allows; the server also filters and rate-limits every message.
 */
export function StreamChat({
  streamId,
  live,
  overlay = false,
  latest = OVERLAY_COUNT,
}: {
  streamId: number;
  live: boolean;
  overlay?: boolean;
  // How many of the newest messages an overlay shows; the panel room has
  // less space than the camera on the broadcast screen.
  latest?: number;
}) {
  const theme = useTheme();
  const { launch } = useSession();
  const realtime = launch?.route === 'home' ? (launch.config.realtime as RealtimeConfig | undefined) : undefined;
  const [messages, setMessages] = useState<StreamChatMessage[] | null>(null);
  const [viewers, setViewers] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  // The server says who may moderate (the creator and the stream's moderators).
  const [canModerate, setCanModerate] = useState(false);
  const myId = launch?.route === 'home' ? (launch.me as { id?: number } | undefined)?.id : undefined;

  useEffect(() => {
    let cancelled = false;
    const fetchLatest = () =>
      api
        .get<{ messages: StreamChatMessage[]; can_moderate?: boolean }>(`/api/v1/streams/${streamId}/chat?limit=50`)
        .then((result) => {
          if (cancelled) return;
          setMessages(result.messages ?? []);
          setCanModerate(Boolean(result.can_moderate));
        })
        // A missed read keeps what is shown; the next one tries again.
        .catch(() => !cancelled && setMessages((current) => current ?? []));

    fetchLatest();
    const leave = joinStreamChat(realtime, streamId, {
      onMessage: (message) => setMessages((current) => merge(current ?? [], [message])),
      onRemoved: (id) => setMessages((current) => (current ?? []).filter((m) => m.id !== id)),
      onViewers: setViewers,
    });
    // A fresh read replaces the list, so messages the creator removed go too.
    const timer = leave ? null : setInterval(fetchLatest, CHAT_POLL_MS);

    return () => {
      cancelled = true;
      leave?.();
      if (timer) clearInterval(timer);
    };
  }, [realtime, streamId]);

  async function send() {
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    setError('');
    try {
      const result = await api.post<{ message: StreamChatMessage }>(`/api/v1/streams/${streamId}/chat`, { message });
      setText('');
      if (result?.message) setMessages((current) => merge(current ?? [], [result.message]));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setSending(false);
    }
  }

  async function moderate(m: StreamChatMessage, body: object) {
    setError('');
    try {
      await api.post(`/api/v1/streams/chat/${m.id}/moderate`, body);
      // Removed for everyone through the channel too; gone here at once.
      if ((body as { action: string }).action === 'delete') {
        setMessages((current) => (current ?? []).filter((x) => x.id !== m.id));
      }
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function moderateMenu(m: StreamChatMessage) {
    Alert.alert(m.user?.name ?? 'Viewer', m.message, [
      { text: 'Remove message', style: 'destructive', onPress: () => moderate(m, { action: 'delete' }) },
      {
        text: 'Ban from this chat',
        style: 'destructive',
        onPress: () => moderate(m, { action: 'ban_user', ban_duration: 'permanent' }),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  const shown = overlay ? (messages ?? []).slice(-latest) : (messages ?? []);
  const ink = overlay ? styles.onCamera : undefined;

  return (
    <View style={overlay ? styles.overlay : styles.panel}>
      {!overlay ? (
        <View style={styles.head}>
          <ThemedText type="smallBold" accessibilityRole="header">
            Live chat
          </ThemedText>
          {viewers !== null ? (
            <ThemedText type="small" themeColor="textSecondary">{`${viewers} watching`}</ThemedText>
          ) : null}
        </View>
      ) : viewers !== null ? (
        <ThemedText type="smallBold" style={ink}>{`${viewers} watching`}</ThemedText>
      ) : null}

      {messages === null ? (
        <ActivityIndicator color={overlay ? '#fff' : undefined} />
      ) : !shown.length && !overlay ? (
        <ThemedText type="small" themeColor="textSecondary">
          No messages yet. Say hello.
        </ThemedText>
      ) : (
        shown.map((m) =>
          m.is_system_message ? (
            <ThemedText key={m.id} type="small" style={[styles.system, ink]}>
              {m.message}
            </ThemedText>
          ) : canModerate && m.user?.id !== myId ? (
            <Pressable
              key={m.id}
              accessibilityRole="button"
              accessibilityLabel={`${m.user?.name ?? 'Viewer'}: ${m.message}. Tap to moderate`}
              onPress={() => moderateMenu(m)}
              style={({ pressed }) => [styles.line, pressed && { opacity: 0.6 }]}>
              <ThemedText type="smallBold" style={ink}>
                {m.user?.name ?? 'Viewer'}
              </ThemedText>
              <ThemedText type="small" style={ink}>
                {m.message}
              </ThemedText>
            </Pressable>
          ) : (
            <View key={m.id} style={styles.line}>
              <ThemedText type="smallBold" style={ink}>
                {m.user?.name ?? 'Viewer'}
              </ThemedText>
              <ThemedText type="small" style={ink}>
                {m.message}
              </ThemedText>
            </View>
          ),
        )
      )}

      {error ? (
        overlay ? (
          <ThemedText type="small" style={[ink, styles.overlayError]}>
            {error}
          </ThemedText>
        ) : (
          <ErrorText>{error}</ErrorText>
        )
      ) : null}

      {live ? (
        <View style={styles.composer}>
          <TextInput
            accessibilityLabel="Chat message"
            placeholder="Say something…"
            placeholderTextColor={overlay ? 'rgba(255,255,255,0.7)' : theme.textSecondary}
            value={text}
            onChangeText={setText}
            maxLength={MAX_LENGTH}
            returnKeyType="send"
            onSubmitEditing={send}
            style={[
              styles.input,
              overlay ? styles.overlayInput : { color: theme.text, backgroundColor: theme.backgroundElement },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ busy: sending, disabled: !text.trim() || sending }}
            disabled={!text.trim() || sending}
            onPress={send}
            style={({ pressed }) => [styles.send, { backgroundColor: theme.primary }, pressed && { opacity: 0.7 }]}>
            <ThemedText type="smallBold" style={styles.sendText}>
              Send
            </ThemedText>
          </Pressable>
        </View>
      ) : (
        <ThemedText type="small" themeColor="textSecondary" style={ink}>
          Chat opens while the stream is live.
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: Spacing.two },
  overlay: { gap: Spacing.one, paddingHorizontal: Spacing.three },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  line: { gap: 2 },
  system: { fontStyle: 'italic' },
  onCamera: { color: '#fff', textShadowColor: 'rgba(0,0,0,0.75)', textShadowRadius: 4 },
  overlayError: { color: '#fecaca' },
  composer: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingTop: Spacing.one },
  input: { flex: 1, minHeight: 40, borderRadius: 20, paddingHorizontal: Spacing.three },
  overlayInput: { color: '#fff', backgroundColor: 'rgba(0,0,0,0.45)' },
  send: { minHeight: 40, borderRadius: 20, paddingHorizontal: Spacing.three, justifyContent: 'center' },
  sendText: { color: '#fff' },
});
