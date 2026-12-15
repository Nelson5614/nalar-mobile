import type { StyleProp, TextStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { openLink, splitLinks } from '@/lib/links';

type Props = {
  text: string;
  // The colour of the text around it, so a link on a coloured bubble or over
  // the camera stays readable.
  style?: StyleProp<TextStyle>;
  // Holding a link does what holding the message does (its menu).
  onLongPress?: () => void;
};

/**
 * A message's text with each web address in it tappable, for use inside the
 * message's own text. A Nalar link opens its screen in the app; anything else
 * opens in the in-app browser (lib/links.ts). Used by the inbox, circle and
 * live stream chats.
 */
export function LinkedText({ text, style, onLongPress }: Props) {
  return (
    <>
      {splitLinks(text).map((part, i) =>
        part.url ? (
          <ThemedText
            key={i}
            accessibilityRole="link"
            accessibilityLabel={part.text}
            onPress={() => openLink(part.url!)}
            onLongPress={onLongPress}
            style={[style, { textDecorationLine: 'underline' }]}>
            {part.text}
          </ThemedText>
        ) : (
          part.text
        ),
      )}
    </>
  );
}
