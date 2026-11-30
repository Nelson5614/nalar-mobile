import { Image } from 'expo-image';
import { Stack } from 'expo-router';
import { SymbolView } from '@/components/icon';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import type { Picked } from '@/lib/chat-media';
import { api } from '@/lib/session';
import { blobOf, pickImages, snapPhoto, type ShopPick } from '@/lib/shop-media';
import type { KycStatus } from '@/lib/types';

const LABELS: Record<string, string> = {
  national_id: 'National ID',
  passport: 'Passport',
  drivers_license: 'Driver’s license',
};
const UNAVAILABLE = 'Identity verification is currently unavailable.';
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// The web's Identity verification page (Pages/Kyc/Verify.vue). A reviewer
// checks the photos by hand; approval awards the Verified badge, which a
// creator needs before they can withdraw.
export default function Verification() {
  const theme = useTheme();
  const [status, setStatus] = useState<KycStatus | null>(null);
  const [loadError, setLoadError] = useState('');
  const [legalName, setLegalName] = useState('');
  const [documentType, setDocumentType] = useState('national_id');
  const [documentNumber, setDocumentNumber] = useState('');
  const [document, setDocument] = useState<Picked | null>(null);
  const [selfie, setSelfie] = useState<Picked | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: KycStatus }>('/api/v1/kyc')
      .then((response) => !cancelled && setStatus(response.data))
      .catch((e) => !cancelled && setLoadError(e instanceof ApiError && e.status === 404 ? UNAVAILABLE : messageOf(e)));

    return () => {
      cancelled = true;
    };
  }, []);

  async function choose(pick: Promise<ShopPick>, set: (file: Picked) => void, field: string) {
    const picked = await pick;
    if (!picked) return;
    if ('error' in picked) return setFieldErrors((errors) => ({ ...errors, [field]: picked.error }));
    setFieldErrors(({ [field]: _cleared, ...rest }) => rest);
    set(picked.files[0]);
  }

  async function submit() {
    if (busy) return;
    if (!document || !selfie) return setError('Add a photo of your document and a selfie holding it.');

    const form = new FormData();
    form.append('legal_name', legalName.trim());
    form.append('document_type', documentType);
    form.append('document_number', documentNumber.trim());
    form.append('document', blobOf(document), document.name);
    form.append('selfie', blobOf(selfie), selfie.name);

    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      const response = await api.post<{ message: string; data: KycStatus }>('/api/v1/kyc', form);
      setStatus(response.data);
      setNotice(response.message);
      setDocument(null);
      setSelfie(null);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setFieldErrors(e.fieldErrors);
      else setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const pending = status?.submission?.status === 'pending';
  const rejected = status?.submission?.status === 'rejected';

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Identity verification', headerBackTitle: 'Back' }} />

      <ThemedText themeColor="textSecondary">
        Verifying your identity earns the <ThemedText style={{ color: theme.primary }}>Verified</ThemedText> badge, the
        foundation for every other Nalar badge.
      </ThemedText>

      {loadError ? <ErrorText>{loadError}</ErrorText> : null}
      {!status && !loadError ? <ActivityIndicator /> : null}
      {notice ? (
        <ThemedText type="small" style={styles.success}>
          {notice}
        </ThemedText>
      ) : null}

      {status?.is_verified ? (
        <View style={[styles.state, styles.verified]}>
          <SymbolView name="checkmark.circle.fill" tintColor="#16A34A" size={40} />
          <ThemedText type="smallBold" style={{ color: '#166534' }}>
            You’re verified
          </ThemedText>
          <ThemedText type="small" style={{ color: '#15803D' }}>
            Your identity has been confirmed.
          </ThemedText>
        </View>
      ) : pending ? (
        <View style={[styles.state, styles.pending]}>
          <ThemedText type="smallBold" style={{ color: '#92400E' }}>
            Under review
          </ThemedText>
          <ThemedText type="small" style={[styles.centre, { color: '#B45309' }]}>
            We’re reviewing your submission. You’ll be notified once it’s done.
          </ThemedText>
        </View>
      ) : status ? (
        <View style={[styles.form, { backgroundColor: theme.background, borderColor: theme.backgroundElement }]}>
          {rejected ? (
            <View style={styles.rejected}>
              <ThemedText type="small" style={{ color: '#B91C1C' }}>
                {`Your previous submission was rejected: ${status.submission?.rejection_reason ?? 'no reason was given'}. Please correct and resubmit.`}
              </ThemedText>
            </View>
          ) : null}

          <Field
            label="Full legal name"
            value={legalName}
            onChangeText={setLegalName}
            maxLength={160}
            autoComplete="name"
            error={fieldErrors.legal_name}
          />

          <View style={styles.section}>
            <ThemedText type="small">Document type</ThemedText>
            <View style={styles.chips}>
              {status.document_types.map((type) => {
                const selected = documentType === type;

                return (
                  <Pressable
                    key={type}
                    accessibilityRole="button"
                    accessibilityLabel={LABELS[type] ?? type}
                    accessibilityState={{ selected }}
                    onPress={() => setDocumentType(type)}
                    style={[
                      styles.chip,
                      { borderColor: theme.primary },
                      selected && { backgroundColor: theme.primary },
                    ]}>
                    <ThemedText type="small" style={{ color: selected ? '#fff' : theme.primary }}>
                      {LABELS[type] ?? type}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            {fieldErrors.document_type ? <ErrorText>{fieldErrors.document_type}</ErrorText> : null}
          </View>

          <Field
            label="Document number"
            value={documentNumber}
            onChangeText={setDocumentNumber}
            maxLength={60}
            autoCapitalize="characters"
            autoCorrect={false}
            error={fieldErrors.document_number}
          />

          <PhotoField
            label="Photo of your document"
            file={document}
            takeLabel="Take photo of document"
            chooseLabel="Choose document photo"
            onTake={() => choose(snapPhoto(), setDocument, 'document')}
            onChoose={() => choose(pickImages(false), setDocument, 'document')}
            error={fieldErrors.document}
          />

          <PhotoField
            label="Selfie holding your document"
            file={selfie}
            takeLabel="Take selfie"
            chooseLabel="Choose selfie"
            onTake={() => choose(snapPhoto(), setSelfie, 'selfie')}
            onChoose={() => choose(pickImages(false), setSelfie, 'selfie')}
            error={fieldErrors.selfie}
          />

          <ThemedText type="small" themeColor="textSecondary">
            Your documents are stored securely and only used to verify your identity.
          </ThemedText>

          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button label="Submit for verification" busy={busy} onPress={submit} />
        </View>
      ) : null}
    </ScrollView>
  );
}

type PhotoFieldProps = {
  label: string;
  file: Picked | null;
  takeLabel: string;
  chooseLabel: string;
  onTake: () => void;
  onChoose: () => void;
  error?: string;
};

function PhotoField({ label, file, takeLabel, chooseLabel, onTake, onChoose, error }: PhotoFieldProps) {
  return (
    <View style={styles.section}>
      <ThemedText type="small">{label}</ThemedText>
      {file ? (
        <Image
          source={{ uri: file.uri }}
          style={styles.preview}
          contentFit="cover"
          accessibilityLabel={`${label} preview`}
        />
      ) : null}
      <View style={styles.row}>
        <View style={styles.grow}>
          <Button label="Take photo" accessibilityLabel={takeLabel} variant="secondary" onPress={onTake} />
        </View>
        <View style={styles.grow}>
          <Button label="Choose photo" accessibilityLabel={chooseLabel} variant="secondary" onPress={onChoose} />
        </View>
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  state: { borderRadius: 12, borderWidth: 1, padding: Spacing.four, alignItems: 'center', gap: Spacing.one },
  verified: { borderColor: '#BBF7D0', backgroundColor: '#F0FDF4' },
  pending: { borderColor: '#FDE68A', backgroundColor: '#FFFBEB' },
  centre: { textAlign: 'center' },
  success: { color: '#047857' },
  form: { borderRadius: 12, borderWidth: 1, padding: Spacing.three, gap: Spacing.three },
  rejected: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    padding: Spacing.two,
  },
  section: { gap: Spacing.one },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { minHeight: 36, paddingHorizontal: Spacing.three, borderWidth: 1, borderRadius: 18, justifyContent: 'center' },
  preview: { width: '100%', aspectRatio: 4 / 3, borderRadius: 8 },
  row: { flexDirection: 'row', gap: Spacing.two },
  grow: { flex: 1 },
});
