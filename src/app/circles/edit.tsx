import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import type { Picked } from '@/lib/chat-media';
import { earningsFor, estimate } from '@/lib/earnings';
import { api } from '@/lib/session';
import { blobOf, pickImages } from '@/lib/shop-media';
import type { CreatorEarnings, HostedCircle } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const digits = (value: string) => value.replace(/[^0-9]/g, '');

// The web's "New circle" form and the manage modal's Edit tab. Whether a
// circle is free or paid is set when it is made; the web's edit tab offers
// the price only on a paid circle, and so does this.
export default function CircleForm() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const editing = Boolean(params.id);
  const [earnings, setEarnings] = useState<CreatorEarnings | null>(null);
  const [loaded, setLoaded] = useState(!editing);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isFree, setIsFree] = useState(true);
  const [price, setPrice] = useState('');
  const [maxMembers, setMaxMembers] = useState('');
  const [cover, setCover] = useState<Picked | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: CreatorEarnings }>('/api/v1/creator/earnings')
      .then((response) => !cancelled && setEarnings(response.data))
      // The form still works without the estimate.
      .catch(() => {});

    if (params.id) {
      api
        .get<{ circle: HostedCircle }>(`/api/v1/circles/${params.id}`)
        .then(({ circle }) => {
          if (cancelled) return;
          setTitle(circle.title);
          setDescription(circle.description ?? '');
          setIsFree(circle.is_free);
          setPrice(circle.monthly_price_credits ? String(circle.monthly_price_credits) : '');
          setMaxMembers(circle.max_members ? String(circle.max_members) : '');
          setLoaded(true);
        })
        .catch((e) => !cancelled && setError(messageOf(e)));
    }

    return () => {
      cancelled = true;
    };
  }, [params.id]);

  async function chooseCover() {
    const picked = await pickImages(false);
    if (!picked) return;
    if ('error' in picked) return setFieldErrors((errors) => ({ ...errors, cover_image: picked.error }));
    setCover(picked.files[0]);
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      if (editing) {
        await api.patch(`/api/v1/circles/${params.id}`, {
          title: title.trim(),
          description: description || undefined,
          monthly_price_credits: !isFree && price ? Number(price) : undefined,
          max_members: maxMembers ? Number(maxMembers) : undefined,
        });
      } else {
        const form = new FormData();
        form.append('title', title.trim());
        if (description) form.append('description', description);
        form.append('is_free', isFree ? '1' : '0');
        if (!isFree) form.append('monthly_price_credits', price);
        if (maxMembers) form.append('max_members', maxMembers);
        if (cover) form.append('cover_image', blobOf(cover), cover.name);
        await api.post('/api/v1/circles', form);
      }
      router.back();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setFieldErrors(e.fieldErrors);
      else setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  if (!loaded && !error) return <ActivityIndicator style={styles.loading} />;

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen
        options={{ headerShown: true, title: editing ? 'Edit circle' : 'New circle', headerBackTitle: 'Back' }}
      />

      <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} error={fieldErrors.title} />
      <Field
        label="Description"
        value={description}
        onChangeText={setDescription}
        maxLength={2000}
        multiline
        style={styles.multiline}
        error={fieldErrors.description}
      />

      {!editing ? (
        <View style={styles.section}>
          <ThemedText type="small">Pricing</ThemedText>
          <View style={styles.choices}>
            {[
              { free: true, label: 'Free' },
              { free: false, label: 'Paid' },
            ].map((option) => {
              const selected = isFree === option.free;

              return (
                <Pressable
                  key={option.label}
                  accessibilityRole="button"
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected }}
                  onPress={() => setIsFree(option.free)}
                  style={[
                    styles.choice,
                    { borderColor: theme.primary },
                    selected && { backgroundColor: theme.primary },
                  ]}>
                  <ThemedText type="smallBold" style={{ color: selected ? '#fff' : theme.primary }}>
                    {option.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {!isFree ? (
        <View style={styles.section}>
          <Field
            label="Monthly price (credits)"
            value={price}
            onChangeText={(value) => setPrice(digits(value))}
            keyboardType="number-pad"
            error={fieldErrors.monthly_price_credits}
          />
          {earnings ? (
            <ThemedText type="small" style={{ color: '#047857' }}>
              {`Estimated earnings: ${estimate(price, earningsFor(earnings, 'circle'))} per member/month`}
            </ThemedText>
          ) : null}
        </View>
      ) : null}

      <Field
        label="Max members (optional)"
        value={maxMembers}
        onChangeText={(value) => setMaxMembers(digits(value))}
        keyboardType="number-pad"
        placeholder="Unlimited"
        error={fieldErrors.max_members}
      />

      {!editing ? (
        <View style={styles.section}>
          <ThemedText type="small">Cover image (optional)</ThemedText>
          {cover ? (
            <Image
              source={{ uri: cover.uri }}
              style={styles.cover}
              contentFit="cover"
              accessibilityLabel="Cover preview"
            />
          ) : null}
          <Button
            label={cover ? 'Change cover image' : 'Choose cover image'}
            variant="secondary"
            onPress={chooseCover}
          />
          {fieldErrors.cover_image ? <ErrorText>{fieldErrors.cover_image}</ErrorText> : null}
        </View>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button label={editing ? 'Save changes' : 'Create circle'} busy={busy} onPress={save} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: Spacing.four },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  section: { gap: Spacing.one },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
  choices: { flexDirection: 'row', gap: Spacing.two },
  choice: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  cover: { width: '100%', aspectRatio: 2, borderRadius: 8 },
});
