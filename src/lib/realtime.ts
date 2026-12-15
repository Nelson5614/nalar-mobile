import Echo from 'laravel-echo';
import Pusher from 'pusher-js/react-native';

import { api } from '@/lib/session';

export type RealtimeConfig = {
  key: string | null;
  host: string | null;
  port: number;
  scheme: string | null;
  auth_endpoint: string;
};

export type ThreadEvents = {
  // Something in the thread changed: a new, edited or reacted-to message.
  onChange: () => void;
  onDeleted: (messageId: number) => void;
  // A circle names who is typing; a direct message has only one other person.
  onTyping: (name?: string) => void;
};

export type ThreadChannel = { typing: () => void; leave: () => void };

let echo: Echo<'reverb'> | null = null;

function connect(config: RealtimeConfig): Echo<'reverb'> {
  if (echo) return echo;

  echo = new Echo({
    broadcaster: 'reverb',
    key: config.key!,
    wsHost: config.host!,
    wsPort: config.port,
    wssPort: config.port,
    forceTLS: config.scheme === 'https',
    enabledTransports: ['ws', 'wss'],
    Pusher,
    // The app has a bearer token, not a session, so channel auth goes
    // through the API's own /api/broadcasting/auth.
    authorizer: (channel: { name: string }) => ({
      authorize: (socketId: string, callback: (error: Error | null, data: any) => void) => {
        api
          .post('/api/broadcasting/auth', { socket_id: socketId, channel_name: channel.name })
          .then((data) => callback(null, data))
          .catch((error) => callback(error, null));
      },
    }),
  });

  return echo;
}

/**
 * Joins a circle's presence channel. A group has many people typing, so each
 * whisper carries the typist's name. Returns null when the server publishes
 * no realtime key, and the screen keeps polling instead.
 */
export function joinCircleThread(
  config: RealtimeConfig | undefined,
  circleId: string,
  myName: string,
  events: ThreadEvents,
): ThreadChannel | null {
  if (!config?.key || !config.host) return null;

  const name = `circle.${circleId}`;
  const channel = connect(config)
    .join(name)
    .listen('.circle.message.sent', events.onChange)
    .listen('.circle.message.changed', (e: { id: number; deleted: boolean }) =>
      e.deleted ? events.onDeleted(e.id) : events.onChange(),
    )
    .listenForWhisper('typing', (e: { name?: string }) => events.onTyping(e?.name));

  return {
    typing: () => channel.whisper('typing', { name: myName }),
    leave: () => echo?.leave(name),
  };
}

/**
 * Hears streams going live or ending, on the public channel the web feed's
 * Live Now row uses. The server names the event with broadcastAs(), so the
 * leading dot stops Echo prefixing App\Events (STREAM-48). The event is only a
 * nudge to reload: the list itself, with its thumbnail tokens and access, comes
 * from the server. Returns null when the server publishes no realtime key.
 */
export function watchLiveStreams(config: RealtimeConfig | undefined, onChange: () => void): (() => void) | null {
  if (!config?.key || !config.host) return null;

  connect(config).channel('streams').listen('.StreamStatusChanged', onChange);

  return () => echo?.leave('streams');
}

export type StreamChatMessage = {
  id: number;
  message: string;
  is_system_message?: boolean;
  is_pinned?: boolean;
  is_highlighted?: boolean;
  user?: { id?: number | null; name?: string | null; profile_photo_url?: string | null } | null;
};

export type StreamChatEvents = {
  onMessage: (message: StreamChatMessage) => void;
  // The creator removed a message; it goes for everyone.
  onRemoved: (messageId: number) => void;
  onViewers: (count: number) => void;
  // A viewer reacted; `total` is the stream's count so far (STREAM-60).
  onReaction?: (event: { reaction: string; total?: number }) => void;
};

/**
 * Joins a live stream's chat, the presence channel the web stream page uses.
 * The server authorises it with the stream's view policy, so a fan who has
 * not unlocked a paid stream is refused. Returns null when the server
 * publishes no realtime key, and the chat polls instead.
 */
export function joinStreamChat(
  config: RealtimeConfig | undefined,
  streamId: number,
  events: StreamChatEvents,
): (() => void) | null {
  if (!config?.key || !config.host) return null;

  const name = `stream-chat.${streamId}`;
  let viewers = 0;
  connect(config)
    .join(name)
    .here((members: unknown[]) => {
      viewers = members.length;
      events.onViewers(viewers);
    })
    .joining(() => events.onViewers(++viewers))
    .leaving(() => events.onViewers((viewers = Math.max(0, viewers - 1))))
    .listen('.StreamChatMessageSent', (e: { chatMessage: StreamChatMessage }) => events.onMessage(e.chatMessage))
    .listen('.StreamChatMessageModerated', (e: { message_id: number }) => events.onRemoved(e.message_id))
    .listen('.StreamReactionSent', (e: { reaction: string; total?: number }) =>
      events.onReaction?.({ reaction: e.reaction, total: e.total }),
    );

  return () => echo?.leave(name);
}

/**
 * Joins a thread's private channel. Returns null when the server publishes no
 * realtime key, and the screen keeps polling instead.
 */
export function joinThread(
  config: RealtimeConfig | undefined,
  conversationId: string,
  events: ThreadEvents,
): ThreadChannel | null {
  if (!config?.key || !config.host) return null;

  const name = `conversation.${conversationId}`;
  const channel = connect(config)
    .private(name)
    .listen('.message.sent', events.onChange)
    .listen('.message.updated', events.onChange)
    .listen('.message.reactions', events.onChange)
    .listen('.message.deleted', (e: { id: number }) => events.onDeleted(e.id))
    .listenForWhisper('typing', () => events.onTyping());

  return {
    typing: () => channel.whisper('typing', {}),
    leave: () => echo?.leave(name),
  };
}
