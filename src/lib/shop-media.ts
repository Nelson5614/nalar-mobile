import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import type { Picked } from '@/lib/chat-media';

// The server's own ceilings (StoreShopProductRequest, StoreShopProductImageRequest,
// ShopProductAsset::MAX_UPLOAD_KB), checked here so a big file is turned down
// before it is sent rather than after.
const MB = 1024 * 1024;
const IMAGE_MAX = 4 * MB;
const VIDEO_MAX = 100 * MB;
const FILE_MAX = { pdf: 15 * MB, audio: 25 * MB } as const;

// An iPhone hands over its photos as HEIC (and video as HEVC), which the
// server's image rule turns away. The compatible representation is a JPEG
// (and H.264), what Safari sends when the same photo is uploaded on the web.
const COMPATIBLE = ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible;

export type ProductFileKind = keyof typeof FILE_MAX;
export type ShopPick = { files: Picked[] } | { error: string } | null;

const LONG_EDGE = 2048;

// Shrinks a photo to the long edge and saves it again as a JPEG. Saving again
// writes the pixels only, so the photo's location and other metadata never
// leave the phone; covers and gallery photos are public.
async function prepare(asset: ImagePicker.ImagePickerAsset, index: number): Promise<Picked> {
  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width > LONG_EDGE || asset.height > LONG_EDGE) {
    context.resize(asset.width >= asset.height ? { width: LONG_EDGE } : { height: LONG_EDGE });
  }
  const saved = await (await context.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  const base = (asset.fileName ?? `photo-${Date.now()}-${index}`).replace(/\.[^.]+$/, '');

  return { uri: saved.uri, name: `${base}.jpg`, type: 'image/jpeg', size: new File(saved.uri).size };
}

/** Null means the person backed out, which is not an error. */
export async function pickImages(multiple: boolean): Promise<ShopPick> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: multiple,
    preferredAssetRepresentationMode: COMPATIBLE,
  });
  if (result.canceled) return null;

  let files: Picked[];
  try {
    files = await Promise.all(result.assets.map(prepare));
  } catch {
    return { error: 'We couldn’t prepare that photo. Please try another one.' };
  }
  if (files.some((file) => file.size && file.size > IMAGE_MAX)) {
    return { error: 'Each image must be 4 MB or smaller.' };
  }

  return { files };
}

/** A camera photo, prepared the same way as a picked one. */
export async function snapPhoto(): Promise<ShopPick> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return { error: 'Allow camera access in Settings to take a photo.' };

  let result: ImagePicker.ImagePickerResult;
  try {
    result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] });
  } catch {
    return { error: 'The camera isn’t available on this device.' };
  }
  if (result.canceled) return null;

  let file: Picked;
  try {
    file = await prepare(result.assets[0], 0);
  } catch {
    return { error: 'We couldn’t prepare that photo. Please try another one.' };
  }
  if (file.size && file.size > IMAGE_MAX) return { error: 'Each image must be 4 MB or smaller.' };

  return { files: [file] };
}

export async function pickVideo(): Promise<ShopPick> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'],
    preferredAssetRepresentationMode: COMPATIBLE,
  });
  if (result.canceled) return null;

  const asset = result.assets[0];
  if (asset.fileSize && asset.fileSize > VIDEO_MAX) return { error: 'Videos must be 100 MB or smaller.' };

  return {
    files: [
      {
        uri: asset.uri,
        name: asset.fileName ?? `video-${Date.now()}.mp4`,
        type: asset.mimeType ?? 'video/mp4',
        size: asset.fileSize,
      },
    ],
  };
}

export async function pickProductFile(kind: ProductFileKind): Promise<ShopPick> {
  const result = await DocumentPicker.getDocumentAsync({
    type: kind === 'pdf' ? 'application/pdf' : 'audio/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) return null;

  const asset = result.assets[0];
  if (asset.size && asset.size > FILE_MAX[kind]) {
    return { error: kind === 'pdf' ? 'PDF files must be 15 MB or smaller.' : 'Audio files must be 25 MB or smaller.' };
  }

  return {
    files: [
      {
        uri: asset.uri,
        name: asset.name,
        type: asset.mimeType ?? (kind === 'pdf' ? 'application/pdf' : 'audio/mpeg'),
        size: asset.size,
      },
    ],
  };
}

// Expo's fetch takes a real Blob, not React Native's { uri, name, type }
// object (the same reason as chat-media's formWith).
export const blobOf = (file: Picked) => new File(file.uri);
