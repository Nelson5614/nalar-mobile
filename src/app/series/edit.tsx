import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Checkbox, ErrorText, Field } from '@/components/ui';
import { VideoPicker } from '@/components/video-picker';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import type { Picked } from '@/lib/chat-media';
import { earningsFor, estimate } from '@/lib/earnings';
import { api } from '@/lib/session';
import { blobOf, pickImages } from '@/lib/shop-media';
import type { CreatorEarnings, HostedSeries } from '@/lib/types';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// The web Series form. A new series is made from videos already posted, picked
// in the order they should play; new videos are uploaded from Upload, which
// can put a video straight into a series.
export default function SeriesForm() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const editing = Boolean(params.id);
  const [earnings, setEarnings] = useState<CreatorEarnings | null>(null);
  const [loaded, setLoaded] = useState(!editing);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [premium, setPremium] = useState(false);
  const [price, setPrice] = useState('');
  const [cover, setCover] = useState<Picked | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: CreatorEarnings }>('/api/v1/creator/earnings')
      .then((response) => !cancelled && setEarnings(response.data))
      .catch(() => {});
    if (params.id) {
      api
        .get<{ data: HostedSeries }>(`/api/v1/series/${params.id}`)
        .then(({ data }) => {
          if (cancelled) return;
          setTitle(data.title);
          setDescription(data.description ?? '');
          setPremium(data.is_premium);
          setPrice(data.bundle_price_credits ? String(data.bundle_price_credits) : '');
          setLoaded(true);
        })
        .catch((e) => !cancelled && setError(messageOf(e)));
    }

    return () => {
      cancelled = true;
    };
  }, [params.id]);

  async function chooseCover() {
    const result = await pickImages(false);
    if (!result) return;
    if ('error' in result) return setFieldErrors((errors) => ({ ...errors, cover_image: result.error }));
    setCover(result.files[0]);
  }

  const toggle = (id: number) =>
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  function details(form: FormData) {
    form.append('title', title.trim());
    if (description) form.append('description', description);
    form.append('is_premium', premium ? '1' : '0');
    if (premium) form.append('bundle_price_credits', price);
    if (cover) form.append('cover_image', blobOf(cover), cover.name);
  }

  async function save() {
    if (busy) return;
    if (!editing && picked.length === 0) return setError('Add at least one video: pick from your posted videos.');
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      if (!editing) {
        const form = new FormData();
        details(form);
        picked.forEach((id) => form.append('media_ids[]', String(id)));
        await api.post('/api/v1/series', form);
      } else if (cover) {
        // A file cannot ride a JSON PATCH, so the web posts it with _method.
        const form = new FormData();
        form.append('_method', 'PATCH');
        details(form);
        await api.post(`/api/v1/series/${params.id}`, form);
      } else {
        await api.patch(`/api/v1/series/${params.id}`, {
          title: title.trim(),
          description,
          is_premium: premium,
          bundle_price_credits: premium ? Number(price) || null : null,
        });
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
        options={{ headerShown: true, title: editing ? 'Edit series' : 'New series', headerBackTitle: 'Back' }}
      />

      <Field
        label="Title"
        value={title}
        onChangeText={setTitle}
        maxLength={255}
        placeholder="My series"
        error={fieldErrors.title}
      />
      <Field
        label="Description"
        value={description}
        onChangeText={setDescription}
        multiline
        style={styles.multiline}
        placeholder="What's this series about?"
        error={fieldErrors.description}
      />

      <View style={styles.section}>
        <Checkbox label="Premium series" checked={premium} onChange={setPremium} />
        <ThemedText type="small" themeColor="textSecondary">
          Fans pay a one-time price in credits and unlock every video in the series, now and any added later.
        </ThemedText>
      </View>

      {premium ? (
        <View style={styles.section}>
          <Field
            label="Bundle price (credits)"
            value={price}
            onChangeText={(value) => setPrice(value.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            error={fieldErrors.bundle_price_credits}
          />
          {earnings ? (
            <ThemedText type="small" style={{ color: '#047857' }}>
              {`Estimated earnings: ${estimate(price, earningsFor(earnings, 'series'))} per series unlock`}
            </ThemedText>
          ) : null}
        </View>
      ) : null}

      <View style={styles.section}>
        <ThemedText type="small">Series thumbnail</ThemedText>
        {cover ? (
          <Image
            source={{ uri: cover.uri }}
            style={styles.cover}
            contentFit="cover"
            accessibilityLabel="Thumbnail preview"
          />
        ) : null}
        <Button label={cover ? 'Change thumbnail' : 'Choose thumbnail'} variant="secondary" onPress={chooseCover} />
        {fieldErrors.cover_image ? <ErrorText>{fieldErrors.cover_image}</ErrorText> : null}
      </View>

      {!editing ? (
        <View style={styles.section}>
          <ThemedText type="smallBold">{`Videos in this series${picked.length ? ` · ${picked.length} selected` : ''}`}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            They play in the order you tick them. To upload new ones, use Upload and choose this series.
          </ThemedText>
          <VideoPicker mode="select" selected={picked} onToggle={toggle} />
          {fieldErrors.media_ids ? <ErrorText>{fieldErrors.media_ids}</ErrorText> : null}
        </View>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button label={editing ? 'Save changes' : 'Create series'} busy={busy} onPress={save} />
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
  cover: { width: '100%', aspectRatio: 16 / 9, borderRadius: 8 },
});
