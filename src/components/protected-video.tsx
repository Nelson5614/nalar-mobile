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
  const player = useVideoPlayer(url, (p) => p.play());
  const [inFront, setInFront] = useState(AppState.currentState === 'active');
  const [fit, setFit] = useState<'cover' | 'contain'>('contain');
  const onEndRef = useRef(onEnd);

  useEffect(() => {
    if (!fill) return;
    const subscription = player.addListener('videoTrackChange', ({ videoTrack }) => setFit(fitFor(videoTrack?.size)));

    return () => subscription.remove();
  }, [player, fill]);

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
        contentFit={fill ? fit : 'contain'}
        allowsPictureInPicture={!protect}
        fullscreenOptions={{ enable: !protect }}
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
