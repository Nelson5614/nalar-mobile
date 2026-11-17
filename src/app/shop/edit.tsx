import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Checkbox, ErrorText, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import type { Picked } from '@/lib/chat-media';
import { api } from '@/lib/session';
import { blobOf, pickImages, pickProductFile, pickVideo, type ProductFileKind } from '@/lib/shop-media';
import type { ManagedProduct, ProductAsset, SellerShop, ShopEarnings } from '@/lib/types';

const fetchShop = async () => (await api.get<{ data: SellerShop }>('/api/v1/shop/manage')).data;
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

type FormState = {
  title: string;
  short_description: string;
  description: string;
  type: 'physical' | 'digital';
  price_credits: string;
  track_inventory: boolean;
  inventory_count: string;
  allow_download: boolean;
  is_active: boolean;
};

const BLANK: FormState = {
  title: '',
  short_description: '',
  description: '',
  type: 'physical',
  price_credits: '1',
  track_inventory: false,
  inventory_count: '1',
  allow_download: false,
  is_active: true,
};

function fromProduct(product: ManagedProduct): FormState {
  const tracked = product.type === 'physical' && product.inventory_count !== null;

  return {
    title: product.title,
    short_description: product.short_description ?? '',
    description: product.description ?? '',
    type: product.type,
    price_credits: String(product.price_credits),
    track_inventory: tracked,
    inventory_count: tracked ? String(product.inventory_count) : '1',
    allow_download: product.type === 'digital' && !!product.allow_download,
    is_active: !!product.is_active,
  };
}

// The web's EstimatedEarnings, with the shop's own fee (SHOP-26).
function estimate(credits: string, earnings: ShopEarnings) {
  const fee = Number.isFinite(earnings.platform_fee_percentage)
    ? Math.min(100, Math.max(0, earnings.platform_fee_percentage))
    : 25;
  const value = Math.max(0, Number(credits) || 0) * Math.max(0, earnings.credit_value_lsl || 0) * (1 - fee / 100);

  return `M${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// The web's product form from My Shop. Saving follows the web's order: a new
// digital product is created as a draft, gets its file, and is only then
// published, so a failed upload never leaves an empty product on sale (SHOP-01).
export default function ProductForm() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const [productId, setProductId] = useState<number | null>(params.id ? Number(params.id) : null);
  const [product, setProduct] = useState<ManagedProduct | null>(null);
  const [form, setForm] = useState<FormState>(BLANK);
  const [earnings, setEarnings] = useState<ShopEarnings | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [cover, setCover] = useState<Picked | null>(null);
  const [video, setVideo] = useState<Picked | null>(null);
  const [pendingImages, setPendingImages] = useState<Picked[]>([]);
  const [productFile, setProductFile] = useState<{ file: Picked; kind: ProductFileKind } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const editing = productId !== null;
  const physical = form.type === 'physical';
  const tracksStock = physical && form.track_inventory;
  const set = (changes: Partial<FormState>) => setForm((current) => ({ ...current, ...changes }));

  function apply(shop: SellerShop, id: number | null) {
    setEarnings(shop.earnings ?? null);
    if (id === null) return;

    const found = shop.products.find((candidate) => candidate.id === id);
    if (!found) {
      setMissing(true);
      return;
    }
    setProduct(found);
    setForm(fromProduct(found));
  }

  const load = async (id: number | null) => apply(await fetchShop(), id);

  useEffect(() => {
    let cancelled = false;
    const openedWith = params.id ? Number(params.id) : null;
    fetchShop()
      .then((shop) => !cancelled && apply(shop, openedWith))
      .catch((e) => !cancelled && setError(messageOf(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
    // Loaded once, for the product the screen was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function buildForm(isActive: boolean, withFiles = true) {
    const data = new FormData();
    data.append('title', form.title);
    if (form.short_description) data.append('short_description', form.short_description);
    if (form.description) data.append('description', form.description);
    data.append('type', form.type);
    data.append('price_credits', String(Number(form.price_credits)));
    // Leaving the count out is what the server stores as unlimited; 0 would
    // mean tracked with none left.
    if (tracksStock) data.append('inventory_count', String(Number(form.inventory_count)));
    data.append('allow_download', !physical && form.allow_download ? '1' : '0');
    data.append('is_active', isActive ? '1' : '0');
    if (withFiles && cover) data.append('cover_image', blobOf(cover), cover.name);
    if (withFiles && video) data.append('video', blobOf(video), video.name);

    return data;
  }

  async function uploadImage(id: number, image: Picked) {
    const data = new FormData();
    data.append('image', blobOf(image), image.name);

    return (await api.post<{ data: { id: number; url: string | null } }>(`/api/v1/shop/products/${id}/images`, data))
      .data;
  }

  async function uploadFile(id: number, chosen: { file: Picked; kind: ProductFileKind }) {
    const data = new FormData();
    data.append('kind', chosen.kind);
    data.append('file', blobOf(chosen.file), chosen.file.name);
    const response = await api.post<{ data?: ProductAsset }>(`/api/v1/shop/products/${id}/assets`, data);
    // A 2xx is not proof the file was stored (SHOP-24).
    if (!response?.data?.id) throw new Error('Upload returned no file');

    return response.data;
  }

  async function save() {
    if (busy) return;
    setError('');
    setFieldErrors({});

    if (!physical && !editing && !productFile) {
      setError('Choose a PDF or audio file for this digital product.');
      return;
    }
    if (tracksStock && form.is_active && Number(form.inventory_count) < 1) {
      setError('Add at least 1 in stock before listing this product, or turn stock tracking off for unlimited.');
      return;
    }

    setBusy(true);
    try {
      if (editing) {
        const update = buildForm(form.is_active);
        update.append('_method', 'PATCH');
        await api.post(`/api/v1/shop/products/${productId}`, update);
        router.back();
        return;
      }

      const wantsListed = form.is_active;
      const created = await api.post<{ data: { id: number } }>(
        '/api/v1/shop/products',
        buildForm(physical ? wantsListed : false),
      );
      const newId = created.data.id;

      if (!physical && productFile) {
        try {
          await uploadFile(newId, productFile);
        } catch (e) {
          setProductFile(null);
          setCover(null);
          setVideo(null);
          setPendingImages([]);
          setProductId(newId);
          await load(newId);
          setError(`${messageOf(e)} Your product was saved as a draft. Add the file again to finish it.`);
          return;
        }

        if (wantsListed) {
          const publish = buildForm(true, false);
          publish.append('_method', 'PATCH');
          await api.post(`/api/v1/shop/products/${newId}`, publish);
        }
      }

      for (const image of pendingImages) {
        try {
          await uploadImage(newId, image);
        } catch {
          // Gallery images are extras; the product itself is saved.
        }
      }

      router.back();
    } catch (e) {
      setError(messageOf(e));
      if (e instanceof ApiError) setFieldErrors(e.fieldErrors);
    } finally {
      setBusy(false);
    }
  }

  // A new pick answers whatever the server said about the last one.
  function clearFileError(field: string) {
    setError('');
    setFieldErrors(({ [field]: _gone, ...rest }) => rest);
  }

  async function chooseCover() {
    const picked = await pickImages(false);
    if (!picked) return;
    if ('error' in picked) return setError(picked.error);
    setCover(picked.files[0]);
    clearFileError('cover_image');
  }

  async function chooseVideo() {
    const picked = await pickVideo();
    if (!picked) return;
    if ('error' in picked) return setError(picked.error);
    setVideo(picked.files[0]);
    clearFileError('video');
  }

  async function addImages() {
    const picked = await pickImages(true);
    if (!picked) return;
    if ('error' in picked) return setError(picked.error);
    if (!editing || !product) {
      setPendingImages((current) => [...current, ...picked.files]);
      return;
    }

    setBusy(true);
    setError('');
    try {
      for (const file of picked.files) {
        const image = await uploadImage(product.id, file);
        setProduct((current) => current && { ...current, images: [...(current.images ?? []), image] });
      }
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeImage(image: { id: number }) {
    if (!product) return;
    setError('');
    try {
      await api.delete(`/api/v1/shop/products/${product.id}/images/${image.id}`);
      setProduct(
        (current) => current && { ...current, images: (current.images ?? []).filter((i) => i.id !== image.id) },
      );
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function chooseFile(kind: ProductFileKind) {
    const picked = await pickProductFile(kind);
    if (!picked) return;
    if ('error' in picked) return setError(picked.error);
    const chosen = { file: picked.files[0], kind };
    if (!editing || !product) {
      setProductFile(chosen);
      return;
    }

    setBusy(true);
    setError('');
    try {
      const asset = await uploadFile(product.id, chosen);
      setProduct((current) => current && { ...current, assets: [...(current.assets ?? []), asset] });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeFile(asset: ProductAsset) {
    if (!product) return;
    setError('');
    try {
      await api.delete(`/api/v1/shop/products/${product.id}/assets/${asset.id}`);
      setProduct(
        (current) => current && { ...current, assets: (current.assets ?? []).filter((a) => a.id !== asset.id) },
      );
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const header = <Stack.Screen options={{ headerShown: true, title: '', headerBackTitle: 'My Shop' }} />;

  if (loading || missing) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.background }]}>
        {header}
        {missing ? (
          <View style={styles.content}>
            <ThemedText>We couldn’t find that product in your shop.</ThemedText>
          </View>
        ) : (
          <ActivityIndicator style={styles.loading} />
        )}
      </View>
    );
  }

  const coverUri = cover?.uri ?? product?.cover_image_url ?? null;
  const savedImages = product?.images ?? [];

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      {header}
      <ThemedText type="subtitle">{editing ? 'Edit product' : 'New product'}</ThemedText>

      <Field
        label="Title"
        value={form.title}
        onChangeText={(title) => set({ title })}
        maxLength={160}
        error={fieldErrors.title}
      />

      <View style={styles.section}>
        <ThemedText type="small">Type</ThemedText>
        <View style={styles.choices}>
          {(['physical', 'digital'] as const).map((type) => {
            const selected = form.type === type;

            return (
              <Pressable
                key={type}
                accessibilityRole="button"
                accessibilityLabel={type === 'physical' ? 'Physical' : 'Digital'}
                accessibilityState={{ selected }}
                onPress={() => set({ type })}
                style={[styles.choice, { borderColor: theme.primary }, selected && { backgroundColor: theme.primary }]}>
                <ThemedText type="smallBold" style={{ color: selected ? '#fff' : theme.primary }}>
                  {type === 'physical' ? 'Physical' : 'Digital'}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
        {fieldErrors.type ? <ErrorText>{fieldErrors.type}</ErrorText> : null}
      </View>

      <View style={styles.section}>
        <Field
          label="Price (credits)"
          value={form.price_credits}
          onChangeText={(price) => set({ price_credits: price.replace(/[^0-9]/g, '') })}
          keyboardType="number-pad"
          error={fieldErrors.price_credits}
        />
        {earnings ? (
          <ThemedText type="small" style={{ color: '#047857' }}>
            {`Estimated earnings: ${estimate(form.price_credits, earnings)} per sale`}
          </ThemedText>
        ) : null}
      </View>

      {physical ? (
        <View style={styles.section}>
          <Checkbox
            label="Track stock"
            checked={form.track_inventory}
            onChange={(track_inventory) => set({ track_inventory })}
          />
          {form.track_inventory ? (
            <Field
              label="In stock"
              value={form.inventory_count}
              onChangeText={(count) => set({ inventory_count: count.replace(/[^0-9]/g, '') })}
              keyboardType="number-pad"
              error={fieldErrors.inventory_count}
            />
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              Unlimited, buyers can always order this.
            </ThemedText>
          )}
        </View>
      ) : null}

      <View style={styles.section}>
        <Field
          label="Short description"
          value={form.short_description}
          onChangeText={(short_description) => set({ short_description })}
          placeholder="A brief summary shown next to the title"
          maxLength={500}
          error={fieldErrors.short_description}
        />
        <ThemedText type="small" themeColor="textSecondary">{`${form.short_description.length}/500`}</ThemedText>
      </View>

      <Field
        label="Detailed description"
        value={form.description}
        onChangeText={(description) => set({ description })}
        placeholder="Full product details, specs, what’s included"
        multiline
        maxLength={5000}
        style={[styles.multiline, { color: theme.text, backgroundColor: theme.backgroundElement }]}
        error={fieldErrors.description}
      />

      <View style={styles.section}>
        <ThemedText type="smallBold">Cover image</ThemedText>
        <View style={styles.mediaRow}>
          {coverUri ? (
            <Image
              source={{ uri: coverUri }}
              style={styles.cover}
              contentFit="cover"
              accessibilityIgnoresInvertColors
            />
          ) : (
            <View style={[styles.cover, styles.placeholder, { borderColor: theme.textSecondary }]}>
              <ThemedText type="small" themeColor="textSecondary">
                No image
              </ThemedText>
            </View>
          )}
          <Button label="Choose cover image" variant="secondary" onPress={chooseCover} />
        </View>
        {fieldErrors.cover_image ? <ErrorText>{fieldErrors.cover_image}</ErrorText> : null}
      </View>

      <View style={styles.section}>
        <ThemedText type="smallBold">Product video</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          An MP4, MOV or WebM video, up to 100 MB, to show off your product.
        </ThemedText>
        {video ? (
          <View style={styles.fileRow}>
            <ThemedText type="small" style={styles.fileName} numberOfLines={1}>
              {video.name}
            </ThemedText>
            <RemoveLink label={`Remove ${video.name}`} onPress={() => setVideo(null)} />
          </View>
        ) : product?.video_url ? (
          <ThemedText type="small">This product has a video. Choosing another replaces it.</ThemedText>
        ) : null}
        <Button label="Choose video" variant="secondary" onPress={chooseVideo} />
        {fieldErrors.video ? <ErrorText>{fieldErrors.video}</ErrorText> : null}
      </View>

      <View style={[styles.panel, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText type="smallBold">Gallery images</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Add photos so buyers can see the product from every angle. Up to 4 MB each.
        </ThemedText>
        {savedImages.length || pendingImages.length ? (
          <View style={styles.gallery}>
            {savedImages.map((image, index) => (
              <Thumb
                key={`saved-${image.id}`}
                uri={image.url}
                label={`Remove image ${index + 1}`}
                onRemove={() => removeImage(image)}
              />
            ))}
            {pendingImages.map((image, index) => (
              <Thumb
                key={`pending-${image.uri}`}
                uri={image.uri}
                label={`Remove image ${savedImages.length + index + 1}`}
                onRemove={() => setPendingImages((current) => current.filter((_, i) => i !== index))}
              />
            ))}
          </View>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            No gallery images yet.
          </ThemedText>
        )}
        <Button label="Add images" variant="secondary" busy={busy && editing} onPress={addImages} />
      </View>

      {!physical ? (
        <View style={styles.section}>
          <Checkbox
            label="Let buyers download this file"
            checked={form.allow_download}
            onChange={(allow_download) => set({ allow_download })}
          />
          <ThemedText type="small" themeColor="textSecondary">
            Good for workbooks and worksheets buyers need to print or fill in. Buyers keep any copy they download, even
            if you turn this off later. Leave it off to keep the file view-only in their library.
          </ThemedText>
        </View>
      ) : null}

      <Checkbox
        label="Listed (visible in your storefront)"
        checked={form.is_active}
        onChange={(is_active) => set({ is_active })}
      />

      {!physical ? (
        <View style={[styles.panel, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="smallBold">Product file</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            PDFs up to 15 MB and audio up to 25 MB open inside the buyer’s library.
          </ThemedText>
          {productFile ? (
            <ThemedText type="small">{`${productFile.kind.toUpperCase()} · ${productFile.file.name}`}</ThemedText>
          ) : null}
          {(product?.assets ?? []).map((asset) => (
            <View key={String(asset.id)} style={styles.fileRow}>
              <ThemedText type="small" style={styles.fileName} numberOfLines={1}>
                {`${asset.kind.toUpperCase()} · ${asset.original_filename ?? 'File'}`}
              </ThemedText>
              <RemoveLink label={`Remove ${asset.original_filename ?? 'file'}`} onPress={() => removeFile(asset)} />
            </View>
          ))}
          {!productFile && !(product?.assets ?? []).length ? (
            <ThemedText type="small" themeColor="textSecondary">
              Choose the file buyers will view after purchase.
            </ThemedText>
          ) : null}
          <View style={styles.choices}>
            <View style={styles.grow}>
              <Button label="Add PDF" variant="secondary" disabled={busy} onPress={() => chooseFile('pdf')} />
            </View>
            <View style={styles.grow}>
              <Button label="Add audio" variant="secondary" disabled={busy} onPress={() => chooseFile('audio')} />
            </View>
          </View>
        </View>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}

      <Button label="Save product" busy={busy} onPress={save} />
      <Button label="Cancel" variant="secondary" onPress={() => router.back()} />
    </ScrollView>
  );
}

function Thumb({ uri, label, onRemove }: { uri: string | null; label: string; onRemove: () => void }) {
  const theme = useTheme();

  return (
    <View>
      {uri ? (
        <Image source={{ uri }} style={styles.thumb} contentFit="cover" accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.thumb, { backgroundColor: theme.background }]} />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={8}
        onPress={onRemove}
        style={[styles.thumbRemove, { backgroundColor: theme.danger }]}>
        <ThemedText type="smallBold" style={styles.thumbRemoveText}>
          ×
        </ThemedText>
      </Pressable>
    </View>
  );
}

function RemoveLink({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={onPress}>
      <ThemedText type="smallBold" style={{ color: theme.danger }}>
        Remove
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  loading: { marginTop: Spacing.four },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  section: { gap: Spacing.one },
  choices: { flexDirection: 'row', gap: Spacing.two },
  choice: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grow: { flex: 1 },
  multiline: { minHeight: 110, textAlignVertical: 'top' },
  mediaRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  cover: { width: 80, height: 80, borderRadius: 8 },
  placeholder: { borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  panel: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  gallery: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, paddingTop: Spacing.one },
  thumb: { width: 64, height: 64, borderRadius: 8 },
  thumbRemove: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbRemoveText: { color: '#fff', lineHeight: 18 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  fileName: { flex: 1 },
});
