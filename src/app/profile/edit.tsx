import { Image } from 'expo-image';
import { Redirect, Stack } from 'expo-router';
import { SymbolView } from '@/components/icon';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { api, useSession } from '@/lib/session';
import { blobOf, pickImages } from '@/lib/shop-media';

type Current = { name: string; bio: string | null; profile_photo_url: string | null; cover_image_url: string | null };

// The server's own limits (Api\V1\UserController): 2 MB a photo, 5 MB a banner, 1,000 characters of bio.
const MB = 1024 * 1024;
const BIO_MAX = 1000;

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/** The web profile page's edit controls (Creator/Profile.vue): banner, photo, name and bio. */
export default function EditProfile() {
  const theme = useTheme();
  const { launch, reload } = useSession();
  const me = launch?.route === 'home' ? launch.me : null;
  const [current, setCurrent] = useState<Current | null>(null);
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState<'save' | 'photo' | 'banner' | null>(null);

  const profileId = me ? String(me.public_id ?? me.id) : '';

  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    api
      .get<{ data: Current }>(`/api/v1/creators/${encodeURIComponent(profileId)}`)
      .then((response) => {
        if (cancelled) return;
        setCurrent(response.data);
        setName(response.data.name ?? '');
        setBio(response.data.bio ?? '');
      })
      .catch(() => !cancelled && setError('We could not load your profile. Please try again.'));

    return () => {
      cancelled = true;
    };
  }, [profileId]);

  if (!me) return <Redirect href="/" />;

  async function upload(kind: 'photo' | 'banner') {
    if (busy) return;
    const picked = await pickImages(false);
    if (!picked) return;
    const field = kind === 'photo' ? 'photo' : 'cover_image';
    if ('error' in picked) return setErrors((all) => ({ ...all, [field]: picked.error }));

    const file = picked.files[0];
    const limit = kind === 'photo' ? 2 * MB : 5 * MB;
    if (file.size && file.size > limit) {
      return setErrors((all) => ({
        ...all,
        [field]: kind === 'photo' ? 'Your photo must be 2 MB or smaller.' : 'Your banner must be 5 MB or smaller.',
      }));
    }

    setBusy(kind);
    setErrors((all) => ({ ...all, [field]: '' }));
    setSaved(false);
    try {
      const form = new FormData();
      form.append(field, blobOf(file), file.name);
      if (kind === 'photo') {
        const result = await api.post<{ photo_url: string }>('/api/v1/profile/photo', form);
        setCurrent((now) => (now ? { ...now, profile_photo_url: result.photo_url } : now));
        // The Me tab and every list read the signed-in photo from here.
        await reload();
      } else {
        const result = await api.post<{ cover_image_url: string }>('/api/v1/profile/cover', form);
        setCurrent((now) => (now ? { ...now, cover_image_url: result.cover_image_url } : now));
      }
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors[field])
        setErrors((all) => ({ ...all, [field]: e.fieldErrors[field] }));
      else setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (busy) return;
    setBusy('save');
    setErrors({});
    setError('');
    setSaved(false);
    try {
      await api.put('/api/v1/profile/update', { name: name.trim(), bio: bio.trim() });
      await reload();
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Edit profile', headerBackTitle: 'Back' }} />

      {!current && !error ? <ActivityIndicator /> : null}

      {current ? (
        <>
          <View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change banner"
              onPress={() => upload('banner')}
              style={[styles.banner, { backgroundColor: theme.backgroundElement }]}>
              {current.cover_image_url ? (
                <Image source={current.cover_image_url} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  Add a banner
                </ThemedText>
              )}
              <View style={styles.badge}>
                {busy === 'banner' ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <SymbolView name="camera.fill" tintColor="#fff" size={16} />
                )}
              </View>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change photo"
              onPress={() => upload('photo')}
              style={[styles.avatar, { borderColor: theme.background }]}>
              <Avatar uri={current.profile_photo_url} name={name || me.name} size={84} />
              <View style={[styles.badge, styles.avatarBadge]}>
                {busy === 'photo' ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <SymbolView name="camera.fill" tintColor="#fff" size={14} />
                )}
              </View>
            </Pressable>
          </View>

          <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
            Tap the banner or your photo to change it. A wide image works best for the banner.
          </ThemedText>
          {errors.cover_image ? <ErrorText>{errors.cover_image}</ErrorText> : null}
          {errors.photo ? <ErrorText>{errors.photo}</ErrorText> : null}

          <Field
            label="Name"
            accessibilityLabel="Name"
            value={name}
            onChangeText={(value) => {
              setName(value);
              setSaved(false);
            }}
            maxLength={255}
            error={errors.name}
          />
          <View style={styles.bio}>
            <Field
              label="Bio"
              accessibilityLabel="Bio"
              value={bio}
              onChangeText={(value) => {
                setBio(value);
                setSaved(false);
              }}
              multiline
              maxLength={BIO_MAX}
              style={styles.bioInput}
              placeholder="Tell fans who you are and what you make."
              error={errors.bio}
            />
            <ThemedText type="small" themeColor="textSecondary" style={styles.count}>
              {`${bio.length} / ${BIO_MAX}`}
            </ThemedText>
          </View>

          {saved ? (
            <ThemedText type="small" style={{ color: '#047857' }}>
              Saved.
            </ThemedText>
          ) : null}
          <Button label="Save" busy={busy === 'save'} onPress={save} />
        </>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}
    </ScrollView>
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
  banner: {
    width: '100%',
    aspectRatio: 3,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    position: 'absolute',
    left: Spacing.three,
    bottom: -42,
    borderWidth: 4,
    borderRadius: 50,
  },
  badge: {
    position: 'absolute',
    right: Spacing.two,
    bottom: Spacing.two,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarBadge: { right: -2, bottom: -2, width: 28, height: 28, borderRadius: 14 },
  hint: { marginTop: 42 },
  bio: { gap: Spacing.one },
  bioInput: { minHeight: 110, textAlignVertical: 'top', paddingTop: 12 },
  count: { alignSelf: 'flex-end' },
});
