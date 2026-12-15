import { ApiError, type Api } from '@/lib/api';
import { resolvePlayback, streamUrl } from '@/lib/playback';
import type { MediaDetail } from '@/lib/types';

const media = (overrides: Partial<MediaDetail> = {}): MediaDetail => ({
  id: 4,
  title: 'Masterclass',
  creator: { id: 6, name: 'Sarah Creator' },
  requires_payment: false,
  is_unlocked: false,
  viewer_is_creator: false,
  playback_pending: false,
  mux_playback_id: 'pb-1',
  required_credits: 0,
  ...overrides,
});

function apiReturning(result: unknown) {
  const get = jest.fn(async () => {
    if (result instanceof Error) throw result;
    return result;
  });
  return { api: { get } as unknown as Api, get };
}

describe('streamUrl', () => {
  test('points at the Mux stream, with the token when there is one', () => {
    expect(streamUrl('pb-1')).toBe('https://stream.mux.com/pb-1.m3u8');
    expect(streamUrl('pb-1', 'tok')).toBe('https://stream.mux.com/pb-1.m3u8?token=tok');
  });
});

// MEDIA-14: the viewer picks a quality. Mux caps a free stream by its link,
// and a signed one only by its token, so a paid video asks for a new token.
describe('a chosen quality', () => {
  test('caps a free video by its link, and Auto leaves it adaptive', async () => {
    const { api } = apiReturning(null);

    await expect(resolvePlayback(api, media(), '480p')).resolves.toMatchObject({
      url: 'https://stream.mux.com/pb-1.m3u8?max_resolution=480p',
    });
    await expect(resolvePlayback(api, media(), 'auto')).resolves.toMatchObject({
      url: 'https://stream.mux.com/pb-1.m3u8',
    });
  });

  test('a paid video asks for a token carrying the quality', async () => {
    const { api, get } = apiReturning({ playback_token: 'tok-720', drm_token: null, expires_in: 300 });

    await expect(
      resolvePlayback(api, media({ requires_payment: true, is_unlocked: true }), '720p'),
    ).resolves.toMatchObject({ url: 'https://stream.mux.com/pb-1.m3u8?token=tok-720' });
    expect(get).toHaveBeenCalledWith('/api/v1/media/4/playback-token?max_resolution=720p');
  });
});

describe('resolvePlayback', () => {
  test('a free video plays straight from its playback id, unprotected', async () => {
    const { api, get } = apiReturning(null);

    await expect(resolvePlayback(api, media())).resolves.toEqual({
      kind: 'play',
      url: 'https://stream.mux.com/pb-1.m3u8',
      protect: false,
    });
    expect(get).not.toHaveBeenCalled();
  });

  test('a paid video the viewer has unlocked plays with a fresh token, protected', async () => {
    const { api, get } = apiReturning({ playback_token: 'tok-9', drm_token: null, expires_in: 300 });

    await expect(resolvePlayback(api, media({ requires_payment: true, is_unlocked: true }))).resolves.toEqual({
      kind: 'play',
      url: 'https://stream.mux.com/pb-1.m3u8?token=tok-9',
      protect: true,
    });
    expect(get).toHaveBeenCalledWith('/api/v1/media/4/playback-token');
  });

  // FEED-11: a subscriber-only video has no paywall, but Mux serves it signed,
  // so the subscriber plays it with a token, protected.
  test('a subscriber-only video plays with a token, protected, with no paywall', async () => {
    const { api, get } = apiReturning({ playback_token: 'tok-subs', drm_token: null, expires_in: 300 });

    await expect(resolvePlayback(api, media({ requires_signed_playback: true }))).resolves.toEqual({
      kind: 'play',
      url: 'https://stream.mux.com/pb-1.m3u8?token=tok-subs',
      protect: true,
    });
    expect(get).toHaveBeenCalledWith('/api/v1/media/4/playback-token');
  });

  test('the creator watches their own paid video the same way', async () => {
    const { api } = apiReturning({ playback_token: 'tok-9' });

    await expect(
      resolvePlayback(api, media({ requires_payment: true, viewer_is_creator: true })),
    ).resolves.toMatchObject({
      kind: 'play',
      protect: true,
    });
  });

  test('a paid video nobody has unlocked shows its price and asks for no token', async () => {
    const { api, get } = apiReturning(null);

    await expect(resolvePlayback(api, media({ requires_payment: true, required_credits: 30 }))).resolves.toEqual({
      kind: 'locked',
      credits: 30,
    });
    expect(get).not.toHaveBeenCalled();
  });

  test('a video still being prepared says so', async () => {
    const { api } = apiReturning(null);

    await expect(resolvePlayback(api, media({ playback_pending: true }))).resolves.toEqual({
      kind: 'preparing',
      message: 'This video is still being prepared. Please try again in a few minutes.',
    });
  });

  test('the server refusing a token because the video is not ready passes its message on', async () => {
    const { api } = apiReturning(
      new ApiError(409, 'This video is still being prepared. Please try again in a few minutes.'),
    );

    await expect(resolvePlayback(api, media({ requires_payment: true, is_unlocked: true }))).resolves.toEqual({
      kind: 'preparing',
      message: 'This video is still being prepared. Please try again in a few minutes.',
    });
  });

  test('any other token failure shows the safe message', async () => {
    const { api } = apiReturning(new ApiError(0, 'We can’t reach Nalar right now.'));

    await expect(resolvePlayback(api, media({ requires_payment: true, is_unlocked: true }))).resolves.toEqual({
      kind: 'unavailable',
      message: 'We can’t reach Nalar right now.',
    });
  });

  test('a free video with no stream yet is unavailable', async () => {
    const { api } = apiReturning(null);

    await expect(resolvePlayback(api, media({ mux_playback_id: null }))).resolves.toEqual({
      kind: 'unavailable',
      message: 'This video can’t be played right now.',
    });
  });
});
