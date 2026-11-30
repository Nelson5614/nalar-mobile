import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { SymbolView } from '@/components/icon';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Checkbox, Field } from '@/components/ui';
import { CONTENT_CATEGORIES } from '@/constants/categories';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import type { Picked } from '@/lib/chat-media';
import { estimate } from '@/lib/earnings';
import { api } from '@/lib/session';
import { blobOf, pickImages } from '@/lib/shop-media';
import type { UploadOptions } from '@/lib/types';
import {
  looksLikeSpark,
  pickSubtitle,
  pickUploadVideo,
  putToMux,
  sparkProblem,
  type PickedVideo,
} from '@/lib/video-upload';

type Kind = 'video' | 'spark';
type Stage = 'idle' | 'preparing' | 'uploading' | 'processing' | 'error';
type Note = { text: string; tone: 'info' | 'success' | 'error' };
type Visibility = 'public' | 'premium';

const SPARK_SECONDS = 90;
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const firstProblem = (e: unknown) =>
  e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : messageOf(e);
const withoutExtension = (name: string) => name.replace(/\.[^/.]+$/, '');

// The web's Upload page (Pages/Media/Upload.vue), laid out for a phone. A video
// starts uploading the moment it is chosen and is published by Post; a Spark is
// checked on the phone first and only created when Post Spark is tapped.
export default function Upload() {
  const theme = useTheme();
  const [options, setOptions] = useState<UploadOptions | null>(null);
  const [kind, setKind] = useState<Kind>('video');
  const [video, setVideo] = useState<PickedVideo | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [progress, setProgress] = useState(0);
  const [mediaId, setMediaId] = useState<number | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [posting, setPosting] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(CONTENT_CATEGORIES[0]);
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [credits, setCredits] = useState('1');
  const [seriesIds, setSeriesIds] = useState<number[]>([]);
  const [thumbnail, setThumbnail] = useState<Picked | null>(null);
  const [subtitle, setSubtitle] = useState<Picked | null>(null);
  const [subtitleLabel, setSubtitleLabel] = useState('English');
  const [subtitleLanguage, setSubtitleLanguage] = useState('en');

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ data: UploadOptions }>('/api/v1/creator/upload-options')
      .then((response) => !cancelled && setOptions(response.data))
      // The form still works without them; only the estimate and series wait.
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const sparkSeconds = options?.spark_max_seconds ?? SPARK_SECONDS;
  const premium = visibility === 'premium';
  const busy = stage === 'preparing' || stage === 'uploading';
  const showSparkHint =
    kind === 'video' && !!video && looksLikeSpark(video, sparkSeconds) && !premium && seriesIds.length === 0;

  function reset() {
    setVideo(null);
    setStage('idle');
    setProgress(0);
    setMediaId(null);
    setTitle('');
    setDescription('');
    setSeriesIds([]);
    setThumbnail(null);
    setSubtitle(null);
  }

  async function chooseVideo() {
    const picked = await pickUploadVideo();
    if (!picked) return;
    if ('error' in picked) return setNote({ text: picked.error, tone: 'error' });

    const chosen = picked.video;
    const name = withoutExtension(chosen.name);

    if (kind === 'spark') {
      const problem = sparkProblem(chosen, sparkSeconds);
      if (problem) return setNote({ text: problem, tone: 'error' });

      setVideo(chosen);
      setTitle(name);
      setDescription((caption) => caption || name);
      setNote({ text: 'Ready to post. Add a caption, then tap Post Spark.', tone: 'info' });
      return;
    }

    setVideo(chosen);
    setTitle(name);
    await startVideoUpload(chosen, name);
  }

  async function startVideoUpload(chosen: PickedVideo, name: string) {
    setStage('preparing');
    setProgress(0);

    let created: { upload_url: string; media_id: number };
    try {
      created = await api.post('/api/v1/media', {
        title: name,
        description,
        visibility,
        category,
        ...(premium ? { required_credits: Number(credits) || 1 } : {}),
      });
    } catch (e) {
      setStage('error');
      return setNote({ text: messageOf(e), tone: 'error' });
    }

    setMediaId(created.media_id);
    setStage('uploading');
    setNote({
      text: 'Upload started. Add the title and description while it uploads. The video publishes when you tap Post.',
      tone: 'info',
    });

    try {
      await putToMux(created.upload_url, chosen, setProgress);
    } catch (e) {
      setStage('error');
      return setNote({ text: (e as Error).message, tone: 'error' });
    }

    setStage('processing');
    setProgress(1);
    setNote({ text: 'Upload complete. Tap Post to publish it.', tone: 'success' });
  }

  async function post() {
    if (!mediaId || posting) return;
    if (!title.trim()) return setNote({ text: 'Please enter a title for your video.', tone: 'error' });
    const price = Number(credits);
    if (premium && (!Number.isInteger(price) || price < 1)) {
      return setNote({
        text: 'Please enter a valid number of credits (at least 1) for premium content.',
        tone: 'error',
      });
    }

    const form = new FormData();
    form.append('_method', 'PUT');
    form.append('title', title.trim());
    form.append('description', description);
    form.append('visibility', visibility);
    form.append('category', category);
    form.append('is_premium', premium ? '1' : '0');
    form.append('required_credits', premium ? String(price) : '1');
    seriesIds.forEach((id) => form.append('series_ids[]', String(id)));
    if (thumbnail) form.append('thumbnail', blobOf(thumbnail), thumbnail.name);
    if (subtitle) {
      form.append('subtitle', blobOf(subtitle), subtitle.name);
      form.append('subtitle_label', subtitleLabel || 'English');
      form.append('subtitle_language', subtitleLanguage || 'en');
    }

    setPosting(true);
    try {
      const saved = await api.post<{
        id?: number;
        public_id?: string | null;
        moved_to_spark?: boolean;
        message?: string;
      }>(`/api/v1/media/${mediaId}`, form);

      if (saved.moved_to_spark) {
        setNote({ text: saved.message ?? 'Posted as a Spark.', tone: 'success' });
        router.replace('/sparks');
        return;
      }
      router.replace({ pathname: '/watch/[id]', params: { id: saved.public_id ?? String(saved.id ?? mediaId) } });
    } catch (e) {
      setNote({ text: firstProblem(e), tone: 'error' });
    } finally {
      setPosting(false);
    }
  }

  async function postSpark() {
    if (!video || posting) return;
    setPosting(true);
    setStage('preparing');
    setNote({ text: 'Posting Spark...', tone: 'info' });

    try {
      let created: { upload_url: string };
      try {
        created = await api.post('/api/v1/sparks', {
          caption: description,
          duration_seconds: video.durationSeconds,
          aspect_ratio: '9:16',
        });
      } catch (e) {
        setStage('error');
        return setNote({ text: firstProblem(e), tone: 'error' });
      }

      setStage('uploading');
      try {
        await putToMux(created.upload_url, video, setProgress);
      } catch (e) {
        setStage('error');
        return setNote({ text: (e as Error).message, tone: 'error' });
      }

      reset();
      setNote({
        text: 'Upload complete. Your Spark is processing and will appear in Sparks when ready.',
        tone: 'success',
      });
    } finally {
      setPosting(false);
    }
  }

  async function chooseThumbnail() {
    const picked = await pickImages(false);
    if (!picked) return;
    if ('error' in picked) return setNote({ text: picked.error, tone: 'error' });
    setThumbnail(picked.files[0]);
  }

  async function chooseSubtitle() {
    const picked = await pickSubtitle();
    if (!picked) return;
    if ('error' in picked) return setNote({ text: picked.error, tone: 'error' });
    setSubtitle(picked.file);
  }

  const noteColor = !note
    ? theme.textSecondary
    : note.tone === 'error'
      ? theme.danger
      : note.tone === 'success'
        ? '#047857'
        : theme.primary;

  const noteText = note ? (
    <ThemedText type="small" accessibilityLiveRegion="polite" style={{ color: noteColor }}>
      {note.text}
    </ThemedText>
  ) : null;

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Upload', headerBackTitle: 'Back' }} />

      {!video ? (
        <View style={[styles.empty, { borderColor: theme.backgroundElement }]}>
          <SymbolView name="icloud.and.arrow.up.fill" tintColor={theme.primary} size={56} />
          <View style={[styles.toggle, { backgroundColor: theme.backgroundElement }]}>
            {(['video', 'spark'] as const).map((option) => {
              const selected = kind === option;
              const label = option === 'video' ? 'Video' : 'Spark';

              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setKind(option);
                    setNote(null);
                  }}
                  style={[styles.toggleOption, selected && { backgroundColor: theme.background }]}>
                  <ThemedText type="smallBold" style={{ color: selected ? theme.primary : theme.textSecondary }}>
                    {label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
          <ThemedText type="small" style={[styles.centre, { color: theme.textSecondary }]}>
            {kind === 'spark'
              ? `Sparks must be portrait and ${sparkSeconds} seconds or shorter`
              : 'Upload starts as soon as you select a video'}
          </ThemedText>
          <Button label="Select video" onPress={chooseVideo} />
          {noteText}
        </View>
      ) : (
        <>
          <View style={[styles.banner, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText type="small">
              {kind === 'spark' && stage === 'idle' ? 'Ready to post ' : 'Uploading as '}
              <ThemedText type="smallBold">{kind === 'spark' ? 'Spark' : 'Video'}</ThemedText>
            </ThemedText>
          </View>

          {showSparkHint ? (
            <View style={[styles.banner, { backgroundColor: `${theme.primary}14`, borderColor: `${theme.primary}4D` }]}>
              <ThemedText type="small">
                This video is short and vertical, so it will be posted in Sparks, where short videos get discovered. To
                keep it as a video, make it premium or add it to a series.
              </ThemedText>
            </View>
          ) : null}

          {kind === 'video' ? (
            <Field
              label="Title"
              value={title}
              onChangeText={setTitle}
              maxLength={100}
              placeholder="Add a title that describes your video"
            />
          ) : null}

          <Field
            label={kind === 'spark' ? 'Caption' : 'Description'}
            value={description}
            onChangeText={setDescription}
            multiline
            style={styles.multiline}
            placeholder={kind === 'spark' ? 'Add a short caption for this Spark' : 'Tell viewers about your video'}
          />

          {kind === 'video' ? (
            <>
              <View style={styles.section}>
                <ThemedText type="small">Category</ThemedText>
                <View style={styles.chips}>
                  {CONTENT_CATEGORIES.map((name) => {
                    const selected = category === name;

                    return (
                      <Pressable
                        key={name}
                        accessibilityRole="button"
                        accessibilityLabel={name}
                        accessibilityState={{ selected }}
                        onPress={() => setCategory(name)}
                        style={[
                          styles.chip,
                          { borderColor: theme.primary },
                          selected && { backgroundColor: theme.primary },
                        ]}>
                        <ThemedText type="small" style={{ color: selected ? '#fff' : theme.primary }}>
                          {name}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.section}>
                <ThemedText type="small">Visibility</ThemedText>
                <View style={styles.choices}>
                  {(['public', 'premium'] as const).map((option) => {
                    const selected = visibility === option;
                    const label = option === 'public' ? 'Public' : 'Premium';

                    return (
                      <Pressable
                        key={option}
                        accessibilityRole="button"
                        accessibilityLabel={label}
                        accessibilityState={{ selected }}
                        onPress={() => setVisibility(option)}
                        style={[
                          styles.choice,
                          { borderColor: theme.primary },
                          selected && { backgroundColor: theme.primary },
                        ]}>
                        <ThemedText type="smallBold" style={{ color: selected ? '#fff' : theme.primary }}>
                          {label}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {premium ? (
                <View style={styles.section}>
                  <Field
                    label="Credits required to unlock"
                    value={credits}
                    onChangeText={(value) => setCredits(value.replace(/[^0-9]/g, ''))}
                    keyboardType="number-pad"
                    placeholder="e.g. 1"
                  />
                  {options ? (
                    <ThemedText type="small" style={{ color: '#047857' }}>
                      {`Estimated earnings: ${estimate(credits, options.earnings)} per unlock`}
                    </ThemedText>
                  ) : null}
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    Viewers will spend this many credits to unlock your video.
                  </ThemedText>
                </View>
              ) : null}

              <View style={[styles.panel, { backgroundColor: theme.backgroundElement }]}>
                <ThemedText type="smallBold">Series</ThemedText>
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  Add this video to one or more series so viewers can watch related videos together.
                </ThemedText>
                {options && options.series.length === 0 ? (
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    You have not created any series yet.
                  </ThemedText>
                ) : null}
                {(options?.series ?? []).map((series) => (
                  <Checkbox
                    key={series.id}
                    label={series.title}
                    checked={seriesIds.includes(series.id)}
                    onChange={(checked) =>
                      setSeriesIds((ids) => (checked ? [...ids, series.id] : ids.filter((id) => id !== series.id)))
                    }
                  />
                ))}
              </View>

              <View style={styles.section}>
                <ThemedText type="small">Thumbnail</ThemedText>
                {thumbnail ? (
                  <Image
                    source={{ uri: thumbnail.uri }}
                    style={styles.thumbnail}
                    contentFit="cover"
                    accessibilityLabel="Thumbnail preview"
                  />
                ) : null}
                <Button
                  label={thumbnail ? 'Change thumbnail' : 'Choose thumbnail'}
                  variant="secondary"
                  onPress={chooseThumbnail}
                />
              </View>

              <View style={styles.section}>
                <ThemedText type="small">Subtitles</ThemedText>
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {subtitle?.name ?? 'Upload WebVTT or SRT subtitles. Max 10MB.'}
                </ThemedText>
                <Button
                  label={subtitle ? 'Change subtitles' : 'Choose subtitles'}
                  variant="secondary"
                  onPress={chooseSubtitle}
                />
                {subtitle ? (
                  <View style={styles.choices}>
                    <View style={styles.grow}>
                      <Field label="Subtitle label" value={subtitleLabel} onChangeText={setSubtitleLabel} />
                    </View>
                    <View style={styles.grow}>
                      <Field
                        label="Language code"
                        value={subtitleLanguage}
                        onChangeText={setSubtitleLanguage}
                        maxLength={12}
                        autoCapitalize="none"
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            </>
          ) : null}

          {stage !== 'idle' ? (
            <View style={[styles.panel, { backgroundColor: theme.backgroundElement }]}>
              <View style={styles.progressHeader}>
                <ThemedText type="smallBold">{statusTitle(stage, kind)}</ThemedText>
                <ThemedText type="smallBold" style={{ color: theme.primary }}>
                  {`${Math.round(progress * 100)}%`}
                </ThemedText>
              </View>
              <View
                accessibilityRole="progressbar"
                accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
                style={[styles.track, { backgroundColor: theme.background }]}>
                <View style={[styles.bar, { width: `${progress * 100}%`, backgroundColor: theme.primary }]} />
              </View>
            </View>
          ) : null}

          {noteText}

          {kind === 'spark' ? (
            <Button label="Post Spark" onPress={postSpark} busy={posting} disabled={busy} />
          ) : (
            <Button label="Post" onPress={post} busy={posting} disabled={!mediaId || !title.trim()} />
          )}
          {!busy && !posting ? <Button label="Choose another video" variant="secondary" onPress={reset} /> : null}
        </>
      )}
    </ScrollView>
  );
}

function statusTitle(stage: Stage, kind: Kind) {
  if (stage === 'preparing') return 'Preparing upload';
  if (stage === 'uploading') return kind === 'spark' ? 'Uploading Spark' : 'Uploading video';
  if (stage === 'processing') return 'Upload complete';
  if (stage === 'error') return 'Upload failed';

  return 'Ready to upload';
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  empty: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: 12,
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.three,
  },
  centre: { textAlign: 'center' },
  toggle: { flexDirection: 'row', borderRadius: 8, padding: 4 },
  toggleOption: { minHeight: 44, minWidth: 96, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  banner: { borderRadius: 8, padding: Spacing.three, borderWidth: 1, borderColor: 'transparent' },
  section: { gap: Spacing.one },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { minHeight: 36, paddingHorizontal: Spacing.three, borderWidth: 1, borderRadius: 18, justifyContent: 'center' },
  choices: { flexDirection: 'row', gap: Spacing.two },
  choice: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  multiline: { minHeight: 110, textAlignVertical: 'top' },
  panel: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  thumbnail: { width: '100%', aspectRatio: 16 / 9, borderRadius: 8 },
  progressHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  track: { height: 10, borderRadius: 5, overflow: 'hidden' },
  bar: { height: 10, borderRadius: 5 },
});
