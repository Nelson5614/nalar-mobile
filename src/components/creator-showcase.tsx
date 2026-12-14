import { StyleSheet, View, type ViewStyle } from 'react-native';

import { SymbolView, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Kinds of creator, drawn as avatars: an icon on a soft tint of its colour.
 * No photos of real people, so nothing here can be mistaken for an endorsement.
 */
const CREATORS: { icon: IconName; color: string; kind: string }[] = [
  { icon: 'music.note', color: '#F59E0B', kind: 'musicians' },
  { icon: 'figure.run', color: '#F43F5E', kind: 'coaches' },
  { icon: 'book.fill', color: '#6366F1', kind: 'teachers' },
  { icon: 'paintbrush.fill', color: '#0EA5E9', kind: 'artists' },
  { icon: 'film.fill', color: '#8B5CF6', kind: 'filmmakers' },
];

const LABEL = `Creators on Nalar: ${CREATORS.map((c) => c.kind).join(', ')}, going live, posting Sparks and earning credits from their fans.`;

function Avatar({ icon, color, size, style }: { icon: IconName; color: string; size: number; style?: ViewStyle }) {
  const theme = useTheme();

  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, borderColor: theme.background, backgroundColor: theme.background },
        style,
      ]}>
      <View style={[styles.fill, { borderRadius: size / 2, backgroundColor: `${color}26` }]}>
        <SymbolView name={icon} tintColor={color} size={Math.round(size * 0.42)} />
      </View>
    </View>
  );
}

function Tag({ label, dot, style }: { label: string; dot?: string; style: ViewStyle }) {
  const theme = useTheme();

  return (
    <View style={[styles.tag, { backgroundColor: theme.background, shadowColor: theme.text }, style]}>
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <ThemedText type="smallBold" style={styles.tagText}>
        {label}
      </ThemedText>
    </View>
  );
}

/** Welcome's picture: a creator in the middle, others around, and what fans do. */
export function CreatorHero() {
  const theme = useTheme();

  return (
    <View style={styles.hero} accessible accessibilityRole="image" accessibilityLabel={LABEL}>
      <Avatar icon="music.note" color={CREATORS[0].color} size={58} style={{ left: '4%', top: 24 }} />
      <Avatar icon="figure.run" color={CREATORS[1].color} size={50} style={{ left: '18%', top: 132 }} />
      <Avatar icon="book.fill" color={CREATORS[2].color} size={54} style={{ right: '5%', top: 18 }} />
      <Avatar icon="paintbrush.fill" color={CREATORS[3].color} size={48} style={{ right: '17%', top: 138 }} />

      <View style={[styles.center, { borderColor: theme.background, backgroundColor: theme.primary }]}>
        <SymbolView name="mic.fill" tintColor="#fff" size={40} />
      </View>

      <Tag label="LIVE" dot="#EF4444" style={{ left: '56%', top: 14 }} />
      <Tag label="+25 credits" style={{ left: '2%', top: 96 }} />
      <Tag label="New Spark" dot={theme.primary} style={{ right: '0%', top: 92 }} />
    </View>
  );
}

/** A small row of the same creators, for Sign in and Create account. */
export function CreatorStrip() {
  const theme = useTheme();

  return (
    <View style={[styles.strip, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.stack} accessible={false}>
        {CREATORS.map((creator, i) => (
          <Avatar
            key={creator.kind}
            icon={creator.icon}
            color={creator.color}
            size={30}
            style={{ position: 'relative', marginLeft: i === 0 ? 0 : -8 }}
          />
        ))}
      </View>
      <ThemedText type="small" themeColor="textSecondary" style={styles.stripText}>
        Made for creators and their fans
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { height: 200, marginTop: Spacing.two },
  avatar: { position: 'absolute', borderWidth: 3, overflow: 'hidden' },
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  center: {
    position: 'absolute',
    alignSelf: 'center',
    top: 46,
    width: 104,
    height: 104,
    borderRadius: 52,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tag: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  tagText: { fontSize: 12, lineHeight: 16 },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: Spacing.two,
    paddingVertical: 6,
    paddingLeft: 6,
    paddingRight: Spacing.three,
    borderRadius: 999,
  },
  stack: { flexDirection: 'row' },
  stripText: { fontSize: 13 },
});
