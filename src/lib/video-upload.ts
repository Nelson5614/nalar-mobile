import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';

import type { Picked } from '@/lib/chat-media';

export type PickedVideo = Picked & { durationSeconds: number; width: number; height: number };
export type VideoPick = { video: PickedVideo } | { error: string } | null;
export type SubtitlePick = { file: Picked } | { error: string } | null;

const SPARK_RATIO = 9 / 16;
const RATIO_TOLERANCE = 0.08;
const SUBTITLE_MAX = 10 * 1024 * 1024;
const UPLOAD_FAILED = 'The upload didn’t finish. Check your connection and try again.';

/** The web's own Spark checks (Pages/Media/Upload.vue), with its words. */
export function sparkProblem(video: PickedVideo, maxSeconds: number): string | null {
  if (video.durationSeconds > maxSeconds) return `Sparks must be ${maxSeconds} seconds or shorter.`;

  const { width, height } = video;
  if (!width || !height || height <= width || Math.abs(width / height - SPARK_RATIO) > RATIO_TOLERANCE) {
    return 'Sparks must be portrait 9:16 videos.';
  }

  return null;
}

// The server posts a free, public video of 90 seconds or less in portrait as a
// Spark; saying so before Post means the move is never a surprise.
export const looksLikeSpark = (video: PickedVideo, maxSeconds: number) =>
  video.durationSeconds >= 1 && video.durationSeconds <= maxSeconds && video.height > video.width;

/** Null means the person backed out, which is not an error. */
export async function pickUploadVideo(): Promise<VideoPick> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'],
    // An iPhone records HEVC; the compatible copy is H.264, as Safari sends.
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  if (result.canceled) return null;

  const asset = result.assets[0];

  return {
    video: {
      uri: asset.uri,
      name: asset.fileName ?? `video-${Date.now()}.mp4`,
      type: asset.mimeType ?? 'video/mp4',
      size: asset.fileSize,
      durationSeconds: Math.max(1, Math.ceil((asset.duration ?? 0) / 1000)),
      width: asset.width,
      height: asset.height,
    },
  };
}

export async function pickSubtitle(): Promise<SubtitlePick> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['text/vtt', 'text/plain', 'application/x-subrip', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) return null;

  const asset = result.assets[0];
  const extension = asset.name.split('.').pop()?.toLowerCase() ?? '';
  if (!['vtt', 'srt', 'txt'].includes(extension)) {
    return { error: 'Please upload subtitles as a VTT, SRT, or TXT file.' };
  }
  if (asset.size && asset.size > SUBTITLE_MAX) return { error: 'Subtitle files must be 10 MB or smaller.' };

  return { file: { uri: asset.uri, name: asset.name, type: asset.mimeType ?? 'text/plain', size: asset.size } };
}

/**
 * Sends the video to Mux's one-time upload link as a single PUT, which Mux
 * accepts for the whole file. On iOS the upload runs in a background session,
 * so it keeps going if the person switches apps. `onProgress` gets 0 to 1.
 */
export async function putToMux(url: string, video: Picked, onProgress: (fraction: number) => void): Promise<void> {
  let result: FileSystem.FileSystemUploadResult | null | undefined;
  try {
    const task = FileSystem.createUploadTask(
      url,
      video.uri,
      {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: { 'Content-Type': video.type },
      },
      ({ totalBytesSent, totalBytesExpectedToSend }) => {
        if (totalBytesExpectedToSend > 0) onProgress(totalBytesSent / totalBytesExpectedToSend);
      },
    );
    result = await task.uploadAsync();
  } catch {
    throw new Error(UPLOAD_FAILED);
  }
  if (!result || result.status < 200 || result.status >= 300) throw new Error(UPLOAD_FAILED);
}
