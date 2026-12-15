import { ApiError, type Api } from '@/lib/api';
import type { MediaDetail } from '@/lib/types';

export type Playback =
  | { kind: 'play'; url: string; protect: boolean }
  | { kind: 'locked'; credits: number }
  | { kind: 'preparing'; message: string }
  | { kind: 'unavailable'; message: string };

const PREPARING = 'This video is still being prepared. Please try again in a few minutes.';
const UNAVAILABLE = 'This video can’t be played right now.';

/** The viewer's quality cap; Auto lets the player adapt to the connection. */
export type Quality = 'auto' | '1080p' | '720p' | '480p' | '360p';
export const QUALITIES: Quality[] = ['auto', '1080p', '720p', '480p', '360p'];

/**
 * A Mux stream link. A free stream takes the quality cap on the link; a signed
 * one takes it only inside its token (MEDIA-14), so a token's link has none.
 */
export const streamUrl = (playbackId: string, token?: string, quality: Quality = 'auto') =>
  `https://stream.mux.com/${playbackId}.m3u8${
    token ? `?token=${token}` : quality !== 'auto' ? `?max_resolution=${quality}` : ''
  }`;

/**
 * Decides how the watch screen plays a video. Paid and subscriber-only video
 * (FEED-11) always streams with a
 * short-lived signed token and is played protected (watermark, capture
 * blocked); the server refuses a token to anyone who has not unlocked it, so
 * the locked check here only saves a round trip.
 */
export async function resolvePlayback(api: Api, media: MediaDetail, quality: Quality = 'auto'): Promise<Playback> {
  if (media.playback_pending) return { kind: 'preparing', message: PREPARING };
  if (!media.mux_playback_id) return { kind: 'unavailable', message: UNAVAILABLE };

  if (!media.requires_payment && !media.requires_signed_playback) {
    return { kind: 'play', url: streamUrl(media.mux_playback_id, undefined, quality), protect: false };
  }

  // A subscriber-only video shows no paywall; the server already let only
  // subscribers this far, and refuses a token to anyone else.
  if (media.requires_payment && !media.is_unlocked && !media.viewer_is_creator) {
    return { kind: 'locked', credits: media.required_credits ?? 0 };
  }

  try {
    const capped = quality === 'auto' ? '' : `?max_resolution=${quality}`;
    const { playback_token } = await api.get<{ playback_token: string }>(
      `/api/v1/media/${media.id}/playback-token${capped}`,
    );

    return { kind: 'play', url: streamUrl(media.mux_playback_id, playback_token), protect: true };
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) return { kind: 'preparing', message: e.message };

    return { kind: 'unavailable', message: e instanceof ApiError ? e.message : UNAVAILABLE };
  }
}
