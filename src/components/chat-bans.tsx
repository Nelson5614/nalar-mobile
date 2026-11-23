import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Avatar, ErrorText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

type Ban = {
  id: number;
  user_id: number;
  expires_at: string | null;
  user?: { id: number; name: string | null; profile_photo_url?: string | null } | null;
};

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

function untilText(ban: Ban) {
  if (!ban.expires_at) return 'Banned for good';
  const until = new Date(ban.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `Banned until ${until}`;
}

/**
 * Who is banned from a stream's chat, for the creator and the stream's
 * moderators, with a way to let someone back in. The server lists only bans
 * still in force (STREAM-53) and refuses anyone who may not moderate.
 */
export function ChatBans({ visible, streamId, onClose }: { visible: boolean; streamId: number; onClose: () => void }) {
  const theme = useTheme();
  const [bans, setBans] = useState<Ban[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    api
      .get<Ban[]>(`/api/v1/streams/${streamId}/chat/banned`)
      .then((result) => {
        if (cancelled) return;
        setError('');
        setBans(Array.isArray(result) ? result : []);
      })
      .catch((e) => {
        if (cancelled) return;
        setBans([]);
        setError(messageOf(e));
      });
    return () => {
      cancelled = true;
    };
  }, [visible, streamId]);

  async function lift(ban: Ban) {
    setError('');
    try {
      await api.post(`/api/v1/streams/${streamId}/chat/unban`, { user_id: ban.user_id });
      setBans((current) => (current ?? []).filter((b) => b.id !== ban.id));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function confirmLift(ban: Ban) {
    const name = ban.user?.name ?? 'this viewer';
    Alert.alert(`Lift the ban on ${name}?`, 'They can write in this stream’s chat again.', [
      { text: 'Keep the ban', style: 'cancel' },
      { text: 'Lift ban', onPress: () => lift(ban) },
    ]);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Hide the list"
        style={styles.backdrop}
        onPress={onClose}
      />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: theme.background }]}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.head}>
            <ThemedText type="subtitle" accessibilityRole="header">
              Banned from chat
            </ThemedText>
            <Pressable accessibilityRole="button" accessibilityLabel="Done" hitSlop={8} onPress={onClose}>
              <ThemedText type="smallBold" style={{ color: theme.primary }}>
                Done
              </ThemedText>
            </Pressable>
          </View>

          {bans === null ? (
            <ActivityIndicator />
          ) : bans.length ? (
            bans.map((ban) => {
              const name = ban.user?.name ?? 'Viewer';
              return (
                <View key={ban.id} style={styles.row}>
                  <Avatar uri={ban.user?.profile_photo_url} name={name} size={36} />
                  <View style={styles.rowText}>
                    <ThemedText type="smallBold" numberOfLines={1}>
                      {name}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {untilText(ban)}
                    </ThemedText>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Lift the ban on ${name}`}
                    onPress={() => confirmLift(ban)}
                    style={({ pressed }) => [
                      styles.action,
                      { backgroundColor: theme.backgroundElement },
                      pressed && { opacity: 0.7 },
                    ]}>
                    <ThemedText type="smallBold">Lift ban</ThemedText>
                  </Pressable>
                </View>
              );
            })
          ) : !error ? (
            <ThemedText type="small" themeColor="textSecondary">
              Nobody is banned from this chat.
            </ThemedText>
          ) : null}

          {error ? <ErrorText>{error}</ErrorText> : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { maxHeight: '70%', borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  content: { padding: Spacing.four, gap: Spacing.three },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  rowText: { flex: 1 },
  action: { minHeight: 36, borderRadius: 18, paddingHorizontal: Spacing.three, justifyContent: 'center' },
});
