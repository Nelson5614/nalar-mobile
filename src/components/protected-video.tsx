import {
  disableAppSwitcherProtectionAsync,
  enableAppSwitcherProtectionAsync,
  usePreventScreenCapture,
} from 'expo-screen-capture';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { watermarkSpot } from '@/lib/watermark';

type Props = { url: string; protect: boolean; watermark?: string; onEnd?: () => void; fill?: boolean };

/**
 * How a full-screen video sits on a phone held upright: a portrait stream (a
 * phone broadcast is 720 by 1280) fills it, as on TikTok; a landscape one
 * (OBS) is shown whole with bars rather than cropped to a sliver.
 */
export function fitFor(size: { width: number; height: number } | undefined): 'cover' | 'contain' {
  return size && size.height >= size.width ? 'cover' : 'contain';
}

/**
 * The app's version of the web ProtectedPlayer (FEATURE_PLAN.md §10). Paid
 * video gets a moving watermark of the viewer's tag, is covered whenever the
 * app is not in front, blocks screen capture, and stays inline so the
 * watermark cannot be lost in native fullscreen. This deters recording; it
 * does not prevent it (PIRACY-06).
 */
export default function ProtectedVideo({ url, protect, watermark, onEnd, fill = false }: Props) {
  // Made once: a new link (another quality) is swapped into this player, so
  // the video carries on from where it was instead of starting again.
  const [firstUrl] = useState(url);
  const player = useVideoPlayer(firstUrl, (p) => p.play());
  const shownUrl = useRef(firstUrl);
  const [inFront, setInFront] = useState(AppState.currentState === 'active');

  useEffect(() => {
    if (url === shownUrl.current) return;
    shownUrl.current = url;
    const resumeAt = player.currentTime;
    player
      .replaceAsync(url)
      .then(() => {
        player.currentTime = resumeAt;
        player.play();
      })
      .catch(() => {});
  }, [url, player]);
  const [size, setSize] = useState<{ width: number; height: number } | undefined>(undefined);
  const onEndRef = useRef(onEnd);

  useEffect(() => {
    const subscription = player.addListener('videoTrackChange', ({ videoTrack }) => setSize(videoTrack?.size));

    return () => subscription.remove();
  }, [player]);

  // The app is held upright, so full screen turns the picture to suit the
  // video: a landscape one goes sideways and the viewer tilts the phone.
  const orientation = !size ? 'default' : size.width > size.height ? 'landscape' : 'portrait';

  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);

  // A series plays on to its next video, as a playlist does.
  useEffect(() => {
    const subscription = player.addListener('playToEnd', () => onEndRef.current?.());

    return () => subscription.remove();
  }, [player]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setInFront(state === 'active');
      if (state !== 'active') player.pause();
    });

    return () => subscription.remove();
  }, [player]);

  return (
    <View style={fill ? styles.fill : styles.frame}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        // A live stream has nothing to scrub, and TikTok shows none.
        nativeControls={!fill}
        contentFit={fill ? fitFor(size) : 'contain'}
        // A free video keeps playing in a small window over other apps when the
        // viewer leaves Nalar; protected video stays inside, where its
        // watermark and capture blocking apply.
        allowsPictureInPicture={!protect}
        startsPictureInPictureAutomatically={!protect}
        fullscreenOptions={{ enable: !protect, orientation }}
      />
      {protect ? <Protection watermark={watermark} /> : null}
      {protect && !inFront ? <View style={[StyleSheet.absoluteFill, styles.cover]} /> : null}
    </View>
  );
}

function Protection({ watermark }: { watermark?: string }) {
  const [step, setStep] = useState(0);
  usePreventScreenCapture();

  useEffect(() => {
    enableAppSwitcherProtectionAsync().catch(() => {});

    return () => {
      disableAppSwitcherProtectionAsync().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setStep((s) => s + 1), 4000);

    return () => clearInterval(timer);
  }, []);

  if (!watermark) return null;

  return (
    <ThemedText type="smallBold" pointerEvents="none" style={[styles.mark, watermarkSpot(step)]}>
      {watermark}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000' },
  cover: { backgroundColor: '#000' },
  mark: { position: 'absolute', color: 'rgba(255,255,255,0.55)' },
});
