import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Avatar, ErrorText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api } from '@/lib/session';

export type PanelGuest = {
  id: number;
  status: string;
  muted: boolean;
  user: { id: number | null; name: string | null; profile_photo_url?: string | null };
};

export type PanelState = {
  open: boolean;
  available: boolean;
  max_guests: number;
  requests: PanelGuest[];
  members: PanelGuest[];
};

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/**
 * The creator running their stream's panel (FEATURE_PLAN.md §14 decision 17):
 * who is asking to join and who is on camera, with accept, decline, mute,
 * remove and close. The server enforces each one in LiveKit; this sheet only
 * asks, and shows its refusal as worded.
 */
export function PanelSheet({
  visible,
  streamId,
  panel,
  onChange,
  onClose,
}: {
  visible: boolean;
  streamId: number;
  panel: PanelState;
  onChange: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const [error, setError] = useState('');
  const base = `/api/v1/creator/streams/${streamId}/panel`;

  async function send(path: string, body?: object) {
    setError('');
    try {
      await (body ? api.post(`${base}${path}`, body) : api.post(`${base}${path}`));
      onChange();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const nameOf = (guest: PanelGuest) => guest.user.name ?? 'Guest';

  function remove(guest: PanelGuest) {
    Alert.alert(`Remove ${nameOf(guest)}?`, 'They leave the panel and can’t ask to join this stream again.', [
      { text: 'Keep them', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => send(`/guests/${guest.id}/remove`) },
    ]);
  }

  function close() {
    Alert.alert('Close the panel?', 'Everyone on it leaves, waiting requests are declined, and nobody new can ask.', [
      { text: 'Keep it open', style: 'cancel' },
      { text: 'Close panel', style: 'destructive', onPress: () => send('/close') },
    ]);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Hide the panel"
        style={styles.backdrop}
        onPress={onClose}
      />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: theme.background }]}>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText type="subtitle" accessibilityRole="header">
            Panel
          </ThemedText>

          {!panel.open ? (
            <>
              <ThemedText type="small" themeColor="textSecondary">
                The panel is closed. Viewers can’t ask to join.
              </ThemedText>
              <Action label="Open the panel" text="Open panel" onPress={() => send('/open')} />
            </>
          ) : (
            <>
              <ThemedText type="smallBold">Asking to join</ThemedText>
              {panel.requests.length ? (
                panel.requests.map((guest) => (
                  <Row key={guest.id} guest={guest}>
                    <Action
                      label={`Decline ${nameOf(guest)}`}
                      text="Decline"
                      onPress={() => send(`/guests/${guest.id}/decline`)}
                    />
                    <Action
                      label={`Accept ${nameOf(guest)}`}
                      text="Accept"
                      primary
                      onPress={() => send(`/guests/${guest.id}/accept`)}
                    />
                  </Row>
                ))
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  Nobody has asked to join yet.
                </ThemedText>
              )}

              <ThemedText type="smallBold">{`On the panel · ${panel.members.length} of ${panel.max_guests}`}</ThemedText>
              {panel.members.map((guest) => (
                <Row key={guest.id} guest={guest}>
                  <Action
                    label={`${guest.muted ? 'Unmute' : 'Mute'} ${nameOf(guest)}`}
                    text={guest.muted ? 'Unmute' : 'Mute'}
                    onPress={() => send(`/guests/${guest.id}/mute`, { muted: !guest.muted })}
                  />
                  <Action label={`Remove ${nameOf(guest)}`} text="Remove" danger onPress={() => remove(guest)} />
                </Row>
              ))}

              <Action label="Close the panel" text="Close panel" danger onPress={close} />
            </>
          )}

          {error ? <ErrorText>{error}</ErrorText> : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function Row({ guest, children }: { guest: PanelGuest; children: React.ReactNode }) {
  const name = guest.user.name ?? 'Guest';
  return (
    <View style={styles.row}>
      <Avatar uri={guest.user.profile_photo_url} name={name} size={36} />
      <View style={styles.rowText}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {name}
        </ThemedText>
        {guest.muted ? (
          <ThemedText type="small" themeColor="textSecondary">
            Muted
          </ThemedText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Action({
  label,
  text,
  onPress,
  primary,
  danger,
}: {
  label: string;
  text: string;
  onPress: () => void;
  primary?: boolean;
  danger?: boolean;
}) {
  const theme = useTheme();
  const background = primary ? theme.primary : theme.backgroundElement;
  const color = primary ? '#fff' : danger ? '#dc2626' : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.action, { backgroundColor: background }, pressed && { opacity: 0.7 }]}>
      <ThemedText type="smallBold" style={{ color }}>
        {text}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { maxHeight: '75%', borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  content: { padding: Spacing.three, gap: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  rowText: { flex: 1 },
  action: { minHeight: 36, borderRadius: 18, paddingHorizontal: Spacing.three, justifyContent: 'center' },
});
