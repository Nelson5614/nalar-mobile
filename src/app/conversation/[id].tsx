import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ChatThread, type ThreadPaths } from '@/components/chat-thread';
import { ErrorText } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { joinThread, type RealtimeConfig, type ThreadEvents } from '@/lib/realtime';
import { api, useSession } from '@/lib/session';
import type { ConversationPage } from '@/lib/types';

export { mergeLatest } from '@/components/chat-thread';

const pathsFor = (id: string): ThreadPaths => ({
  page: `/api/v1/conversations/${id}`,
  send: `/api/v1/conversations/${id}/messages`,
  voice: `/api/v1/conversations/${id}/voice-messages`,
  attachment: `/api/v1/conversations/${id}/attachments`,
  message: (messageId) => `/api/v1/messages/${messageId}`,
  reaction: (messageId) => `/api/v1/messages/${messageId}/reaction`,
  link: (messageId) => `/api/v1/messages/${messageId}/link`,
});

const describe = (header: ConversationPage['data']) => ({
  title: header.other_user?.name ?? '',
  photo: header.other_user?.profile_photo_url ?? null,
});

const isNumbered = (id: string) => /^\d+$/.test(id);

export default function ConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [resolved, setResolved] = useState<{ from: string; to: string } | null>(null);
  const [error, setError] = useState('');

  // LINK-02. Web links carry the public id, but live messages are broadcast on
  // the numbered channel, so the thread always runs on the number.
  useEffect(() => {
    if (isNumbered(id)) return;
    let cancelled = false;
    api
      .get<ConversationPage>(`/api/v1/conversations/${id}`)
      .then((page) => !cancelled && setResolved({ from: id, to: String(page.data.id) }))
      .catch(
        (e) => !cancelled && setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      );
    return () => {
      cancelled = true;
    };
  }, [id]);

  const threadId = isNumbered(id) ? id : resolved?.from === id ? resolved.to : null;

  if (threadId) return <Thread id={threadId} />;

  return error ? (
    <View style={styles.padded}>
      <ErrorText>{error}</ErrorText>
    </View>
  ) : (
    <ActivityIndicator style={styles.fill} />
  );
}

function Thread({ id }: { id: string }) {
  const { launch } = useSession();
  const realtime = launch?.route === 'home' ? (launch.config.realtime as RealtimeConfig | undefined) : undefined;
  const paths = useMemo(() => pathsFor(id), [id]);
  const join = useCallback((events: ThreadEvents) => joinThread(realtime, id, events), [realtime, id]);

  return (
    <ChatThread
      paths={paths}
      join={join}
      describe={describe}
      headerAvatar
      backTitle="Inbox"
      maxLength={5000}
      unsendNote="It will be removed for both of you."
      cachePrefix="dm"
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  padded: { padding: 16 },
});
