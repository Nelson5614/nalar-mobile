import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ChatBans } from '@/components/chat-bans';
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
const nameOf = (m: StreamChatMessage) => m.user?.name ?? 'Viewer';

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
 * The creator and the stream's moderators can pin one message above the chat,
 * highlight messages, remove them, ban their senders and lift those bans.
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
  // Kept apart from the list: the pinned message may be older than the
  // latest messages loaded.
  const [pinned, setPinned] = useState<StreamChatMessage | null>(null);
  const [viewers, setViewers] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [bansOpen, setBansOpen] = useState(false);
  // The server says who may moderate (the creator and the stream's moderators).
  const [canModerate, setCanModerate] = useState(false);
  const myId = launch?.route === 'home' ? (launch.me as { id?: number } | undefined)?.id : undefined;

  /** A message as the server now has it. Pinning one unpins the last, server side. */
  function take(message: StreamChatMessage) {
    setMessages((current) => merge(current ?? [], [message]));
    setPinned((current) => (message.is_pinned ? message : current?.id === message.id ? null : current));
  }

  function drop(id: number) {
    setMessages((current) => (current ?? []).filter((m) => m.id !== id));
    setPinned((current) => (current?.id === id ? null : current));
  }

  useEffect(() => {
    let cancelled = false;
    const fetchLatest = () => {
      api
        .get<{ messages: StreamChatMessage[]; can_moderate?: boolean }>(`/api/v1/streams/${streamId}/chat?limit=50`)
        .then((result) => {
          if (cancelled) return;
          setMessages(result.messages ?? []);
          setCanModerate(Boolean(result.can_moderate));
        })
        // A missed read keeps what is shown; the next one tries again.
        .catch(() => !cancelled && setMessages((current) => current ?? []));
      api
        .get<StreamChatMessage[]>(`/api/v1/streams/${streamId}/chat/pinned`)
        .then((result) => !cancelled && setPinned(Array.isArray(result) && result.length ? result[0] : null))
        .catch(() => {});
    };

    fetchLatest();
    const leave = joinStreamChat(realtime, streamId, {
      onMessage: (message) => {
        setMessages((current) => merge(current ?? [], [message]));
        setPinned((current) => (message.is_pinned ? message : current?.id === message.id ? null : current));
      },
      onRemoved: (id) => {
        setMessages((current) => (current ?? []).filter((m) => m.id !== id));
        setPinned((current) => (current?.id === id ? null : current));
      },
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

  async function moderate(m: StreamChatMessage, body: { action: string; ban_duration?: string }) {
    setError('');
    try {
      await api.post(`/api/v1/streams/chat/${m.id}/moderate`, body);
      // Each change reaches everyone through the channel too; here it shows at once.
      if (body.action === 'delete') drop(m.id);
      if (body.action === 'pin' || body.action === 'unpin') take({ ...m, is_pinned: body.action === 'pin' });
      if (body.action === 'highlight' || body.action === 'unhighlight') {
        take({ ...m, is_pinned: pinned?.id === m.id, is_highlighted: body.action === 'highlight' });
      }
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function moderateMenu(m: StreamChatMessage) {
    const isPinned = pinned?.id === m.id;
    const mine = m.user?.id === myId;
    Alert.alert(nameOf(m), m.message, [
      isPinned
        ? { text: 'Unpin message', onPress: () => moderate(m, { action: 'unpin' }) }
        : { text: 'Pin message', onPress: () => moderate(m, { action: 'pin' }) },
      m.is_highlighted
        ? { text: 'Remove highlight', onPress: () => moderate(m, { action: 'unhighlight' }) }
        : { text: 'Highlight message', onPress: () => moderate(m, { action: 'highlight' }) },
      { text: 'Remove message', style: 'destructive', onPress: () => moderate(m, { action: 'delete' }) },
      // Banning yourself from your own chat is never what was meant.
      ...(mine
        ? []
        : [
            {
              text: 'Ban from this chat',
              style: 'destructive' as const,
              onPress: () => moderate(m, { action: 'ban_user', ban_duration: 'permanent' }),
            },
          ]),
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function unpinMenu(m: StreamChatMessage) {
    Alert.alert('Unpin this message?', m.message, [
      { text: 'Keep it pinned', style: 'cancel' },
      { text: 'Unpin', onPress: () => moderate(m, { action: 'unpin' }) },
    ]);
  }

  const shown = overlay ? (messages ?? []).slice(-latest) : (messages ?? []);
  const ink = overlay ? styles.onCamera : undefined;
  const highlight = overlay ? styles.highlightOnCamera : [styles.highlight, { borderLeftColor: theme.primary }];

  const bansButton = canModerate ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Banned from this chat"
      hitSlop={8}
      onPress={() => setBansOpen(true)}
      style={({ pressed }) => pressed && { opacity: 0.6 }}>
      <ThemedText type="smallBold" style={overlay ? ink : { color: theme.primary }}>
        Bans
      </ThemedText>
    </Pressable>
  ) : null;

  const pinnedBody = pinned ? (
    <View
      testID="pinned-message"
      style={[styles.pinned, overlay ? styles.pinnedOnCamera : { backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="smallBold" style={overlay ? styles.pinnedLabelOnCamera : { color: theme.primary }}>
        Pinned
      </ThemedText>
      <ThemedText type="smallBold" style={ink} numberOfLines={1}>
        {nameOf(pinned)}
      </ThemedText>
      <ThemedText type="small" style={ink} numberOfLines={3}>
        {pinned.message}
      </ThemedText>
    </View>
  ) : null;

  return (
    <View style={overlay ? styles.overlay : styles.panel}>
      {!overlay ? (
        <View style={styles.head}>
          <ThemedText type="smallBold" accessibilityRole="header">
            Live chat
          </ThemedText>
          <View style={styles.headSide}>
            {viewers !== null ? (
              <ThemedText type="small" themeColor="textSecondary">{`${viewers} watching`}</ThemedText>
            ) : null}
            {bansButton}
          </View>
        </View>
      ) : viewers !== null || canModerate ? (
        <View style={styles.headSide}>
          {viewers !== null ? <ThemedText type="smallBold" style={ink}>{`${viewers} watching`}</ThemedText> : null}
          {bansButton}
        </View>
      ) : null}

      {pinned && canModerate ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Pinned, ${nameOf(pinned)}: ${pinned.message}. Tap to unpin`}
          onPress={() => unpinMenu(pinned)}
          style={({ pressed }) => pressed && { opacity: 0.6 }}>
          {pinnedBody}
        </Pressable>
      ) : (
        pinnedBody
      )}

      {messages === null ? (
        <ActivityIndicator color={overlay ? '#fff' : undefined} />
      ) : !shown.length && !overlay ? (
        <ThemedText type="small" themeColor="textSecondary">
          No messages yet. Say hello.
        </ThemedText>
      ) : (
        shown.map((m) => {
          if (m.is_system_message) {
            return (
              <ThemedText key={m.id} type="small" style={[styles.system, ink]}>
                {m.message}
              </ThemedText>
            );
          }
          const body = (
            <>
              <ThemedText type="smallBold" style={ink}>
                {nameOf(m)}
              </ThemedText>
              <ThemedText type="small" style={ink}>
                {m.message}
              </ThemedText>
            </>
          );
          const testID = m.is_highlighted ? `highlighted-${m.id}` : undefined;
          return canModerate ? (
            <Pressable
              key={m.id}
              testID={testID}
              accessibilityRole="button"
              accessibilityLabel={`${nameOf(m)}: ${m.message}. Tap to moderate`}
              onPress={() => moderateMenu(m)}
              style={({ pressed }) => [styles.line, m.is_highlighted && highlight, pressed && { opacity: 0.6 }]}>
              {body}
            </Pressable>
          ) : (
            <View key={m.id} testID={testID} style={[styles.line, m.is_highlighted && highlight]}>
              {body}
            </View>
          );
        })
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

      {canModerate ? <ChatBans visible={bansOpen} streamId={streamId} onClose={() => setBansOpen(false)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: Spacing.two },
  overlay: { gap: Spacing.one, paddingHorizontal: Spacing.three },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headSide: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  line: { gap: 2 },
  highlight: { borderLeftWidth: 3, paddingLeft: Spacing.two, paddingVertical: Spacing.one },
  highlightOnCamera: {
    backgroundColor: 'rgba(250,204,21,0.35)',
    borderRadius: 8,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  pinned: { borderRadius: 10, padding: Spacing.two, gap: 2 },
  pinnedOnCamera: { backgroundColor: 'rgba(0,0,0,0.55)' },
  pinnedLabelOnCamera: { color: '#facc15' },
  system: { fontStyle: 'italic' },
  onCamera: { color: '#fff', textShadowColor: 'rgba(0,0,0,0.75)', textShadowRadius: 4 },
  overlayError: { color: '#fecaca' },
  composer: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingTop: Spacing.one },
  input: { flex: 1, minHeight: 40, borderRadius: 20, paddingHorizontal: Spacing.three },
  overlayInput: { color: '#fff', backgroundColor: 'rgba(0,0,0,0.45)' },
  send: { minHeight: 40, borderRadius: 20, paddingHorizontal: Spacing.three, justifyContent: 'center' },
  sendText: { color: '#fff' },
});
