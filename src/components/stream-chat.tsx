import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { ChatBans } from '@/components/chat-bans';
import { OptionsSheet, type SheetOption } from '@/components/options-sheet';
import { LinkedText } from '@/components/linked-text';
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
// Over a video the messages scroll in a box this share of the screen high, so
// with the pinned message and the composer the chat stays under half of it.
const OVERLAY_HEIGHT = 0.3;
// On a panel the chat opens to this share of the screen from the first message,
// its box to type in included, so the cameras above keep the bigger part.
const FILL_HEIGHT = 0.28;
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
  heightRatio = OVERLAY_HEIGHT,
  fill = false,
}: {
  streamId: number;
  live: boolean;
  overlay?: boolean;
  // How much of the screen an overlay's messages may take; the panel room,
  // with its cameras, gives less.
  heightRatio?: number;
  // In a half of the screen kept for chat (a stream's panel), the chat fills it
  // and the messages scroll in whatever room is left over the composer.
  fill?: boolean;
}) {
  const theme = useTheme();
  const window = useWindowDimensions();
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
  const [menu, setMenu] = useState<{ title: string; message: string; options: SheetOption[] } | null>(null);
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

  // The app's own sheet, not Alert: Android's dialog shows three buttons at
  // most, so this menu of four or five lost its Cancel and could not be closed.
  function moderateMenu(m: StreamChatMessage) {
    const isPinned = pinned?.id === m.id;
    const mine = m.user?.id === myId;
    setMenu({
      title: nameOf(m),
      message: m.message,
      options: [
        isPinned
          ? { text: 'Unpin message', onPress: () => moderate(m, { action: 'unpin' }) }
          : { text: 'Pin message', onPress: () => moderate(m, { action: 'pin' }) },
        m.is_highlighted
          ? { text: 'Remove highlight', onPress: () => moderate(m, { action: 'unhighlight' }) }
          : { text: 'Highlight message', onPress: () => moderate(m, { action: 'highlight' }) },
        { text: 'Remove message', destructive: true, onPress: () => moderate(m, { action: 'delete' }) },
        // Banning yourself from your own chat is never what was meant.
        ...(mine
          ? []
          : [
              {
                text: 'Ban from this chat',
                destructive: true,
                onPress: () => moderate(m, { action: 'ban_user', ban_duration: 'permanent' }),
              },
            ]),
      ],
    });
  }

  function unpinMenu(m: StreamChatMessage) {
    Alert.alert('Unpin this message?', m.message, [
      { text: 'Keep it pinned', style: 'cancel' },
      { text: 'Unpin', onPress: () => moderate(m, { action: 'unpin' }) },
    ]);
  }

  const shown = messages ?? [];
  // On a panel the chat waits for its first message before taking room from
  // the cameras; until then only the box to type in shows.
  const opened = fill && shown.length > 0;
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
        <LinkedText text={pinned.message} style={ink} />
      </ThemedText>
    </View>
  ) : null;

  return (
    <View
      testID="stream-chat"
      style={overlay ? [styles.overlay, opened && { height: window.height * FILL_HEIGHT }] : styles.panel}>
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

      {fill && !opened ? null : (
        <MessagesFrame overlay={overlay} fill={fill} maxHeight={window.height * heightRatio}>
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
                    <LinkedText
                      text={m.message}
                      style={ink}
                      onLongPress={canModerate ? () => moderateMenu(m) : undefined}
                    />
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
        </MessagesFrame>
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
      {menu ? (
        <OptionsSheet
          visible
          title={menu.title}
          message={menu.message}
          options={menu.options}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: Spacing.two },
  overlay: { gap: Spacing.one, paddingHorizontal: Spacing.three },
  fill: { flex: 1 },
  overlayMessages: { gap: Spacing.one },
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

/**
 * Over a video, the messages scroll in a box of their own, held to the bottom
 * as new ones arrive, so the chat never climbs over the person on camera.
 * Under the player they are a plain list.
 */
function MessagesFrame({
  overlay,
  fill,
  maxHeight,
  children,
}: {
  overlay: boolean;
  fill: boolean;
  maxHeight: number;
  children: ReactNode;
}) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  if (!overlay) return <>{children}</>;

  return (
    <ScrollView
      testID="chat-messages"
      ref={scroller}
      style={fill ? styles.fill : { maxHeight }}
      contentContainerStyle={styles.overlayMessages}
      onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: true })}>
      {children}
    </ScrollView>
  );
}
