import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

type Design = {
  /** 1 is the first badge a creator earns; each step up is rarer and more ornate. */
  tier: number;
  symbol: SymbolViewProps['name'];
  glyph: string;
  face: string;
  /** A metal rim around the face. The entry badge is a plain seal without one. */
  rim: string | null;
  /** A thin light ring just inside the rim, so the face reads as raised. */
  innerRing: string | null;
  gloss: boolean;
  sparkles: number;
  sparkle: string;
  shadow: string | null;
  /** Ribbon tails hanging under the medal. */
  ribbon: string | null;
  /** A jewelled diamond behind the medal, kept for the rarest badge. */
  frame: { fill: string; edge: string } | null;
};

// Each badge keeps the identity the web gives it in `BadgeIcon.vue` (check
// seal, star, shield medal, crown) and gets more finish the rarer it is: a
// flat seal, then a gold coin, then a rimmed medal on ribbons, then a crown on
// a jewelled frame. Drawn from views and SF Symbols, so it needs no new
// dependency.
export const BADGE_DESIGNS: Record<string, Design> = {
  verified: {
    tier: 1,
    symbol: 'checkmark',
    glyph: '#FFFFFF',
    face: '#0D9488',
    rim: null,
    innerRing: null,
    gloss: false,
    sparkles: 0,
    sparkle: '#FFFFFF',
    shadow: null,
    ribbon: null,
    frame: null,
  },
  rising_star: {
    tier: 2,
    symbol: 'star.fill',
    glyph: '#FFFBEB',
    face: '#F59E0B',
    rim: '#B45309',
    innerRing: '#FDE68A',
    gloss: true,
    sparkles: 1,
    sparkle: '#FCD34D',
    shadow: '#92400E',
    ribbon: null,
    frame: null,
  },
  trusted_creator: {
    tier: 3,
    symbol: 'checkmark.shield.fill',
    glyph: '#FFFFFF',
    face: '#059669',
    rim: '#D4A017',
    innerRing: '#6EE7B7',
    gloss: true,
    sparkles: 2,
    sparkle: '#FDE68A',
    shadow: '#064E3B',
    ribbon: '#065F46',
    frame: null,
  },
  top_earner: {
    tier: 4,
    symbol: 'crown.fill',
    glyph: '#FCD34D',
    face: '#6D28D9',
    rim: '#FBBF24',
    innerRing: '#C4B5FD',
    gloss: true,
    sparkles: 3,
    sparkle: '#FDE68A',
    shadow: '#7C3AED',
    ribbon: null,
    frame: { fill: '#2E1065', edge: '#F59E0B' },
  },
};

const FALLBACK: Design = {
  tier: 1,
  symbol: 'rosette',
  glyph: '#FFFFFF',
  face: '#64748B',
  rim: null,
  innerRing: null,
  gloss: false,
  sparkles: 0,
  sparkle: '#FFFFFF',
  shadow: null,
  ribbon: null,
  frame: null,
};

/** A badge added in the admin panel before the app knows it still gets an icon. */
export const designFor = (slug: string): Design => BADGE_DESIGNS[slug] ?? FALLBACK;

// Where the sparkles sit, as fractions of the icon: top right first, so a
// single sparkle lands where the web's Rising Star puts its own.
const SPARKLE_SPOTS = [
  { top: -0.04, right: -0.04 },
  { top: 0.02, left: -0.06 },
  { bottom: 0.06, right: -0.08 },
];

export function BadgeIcon({ slug, name, size = 40 }: { slug: string; name: string; size?: number }) {
  const design = designFor(slug);
  const disc = design.frame ? size * 0.74 : design.ribbon ? size * 0.78 : size * 0.86;
  const rimWidth = design.rim ? Math.max(1.5, size * 0.07) : 0;
  const lift = design.ribbon ? -size * 0.07 : 0;

  return (
    <View
      testID={`badge-icon-${slug}`}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${name} badge`}
      style={[styles.box, { width: size, height: size }]}>
      {design.ribbon ? (
        <>
          <View
            style={[
              styles.tail,
              {
                backgroundColor: design.ribbon,
                width: size * 0.2,
                height: size * 0.38,
                bottom: 0,
                left: size * 0.3,
                transform: [{ rotate: '18deg' }],
              },
            ]}
          />
          <View
            style={[
              styles.tail,
              {
                backgroundColor: design.ribbon,
                width: size * 0.2,
                height: size * 0.38,
                bottom: 0,
                right: size * 0.3,
                transform: [{ rotate: '-18deg' }],
              },
            ]}
          />
        </>
      ) : null}

      {design.frame ? (
        <View
          style={[
            styles.frame,
            {
              width: size * 0.7,
              height: size * 0.7,
              borderRadius: size * 0.12,
              backgroundColor: design.frame.fill,
              borderColor: design.frame.edge,
              borderWidth: Math.max(1.5, size * 0.05),
            },
            design.shadow ? glow(design.shadow, design.tier) : null,
          ]}
        />
      ) : null}

      <View
        style={[
          styles.disc,
          {
            width: disc,
            height: disc,
            borderRadius: disc / 2,
            backgroundColor: design.face,
            borderColor: design.rim ?? 'transparent',
            borderWidth: rimWidth,
            transform: [{ translateY: lift }],
          },
          design.shadow && !design.frame ? glow(design.shadow, design.tier) : null,
        ]}>
        {design.innerRing ? (
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                borderRadius: disc / 2,
                borderColor: design.innerRing,
                borderWidth: Math.max(1, size * 0.025),
                margin: 1,
              },
            ]}
          />
        ) : null}
        {design.gloss ? (
          // A soft light across the top half, the way a struck coin catches it.
          <View
            style={[
              styles.gloss,
              { width: disc, height: disc / 2, borderTopLeftRadius: disc / 2, borderTopRightRadius: disc / 2 },
            ]}
          />
        ) : null}
        <SymbolView name={design.symbol} tintColor={design.glyph} size={disc * 0.52} weight="bold" />
      </View>

      {SPARKLE_SPOTS.slice(0, design.sparkles).map((spot, index) => (
        <View
          key={index}
          style={[
            styles.sparkle,
            Object.fromEntries(Object.entries(spot).map(([edge, fraction]) => [edge, fraction * size])),
          ]}>
          <SymbolView name="sparkle" tintColor={design.sparkle} size={size * (index === 0 ? 0.26 : 0.18)} />
        </View>
      ))}
    </View>
  );
}

/** Rarer badges cast a wider, warmer glow. */
const glow = (color: string, tier: number) => ({
  shadowColor: color,
  shadowOffset: { width: 0, height: tier >= 4 ? 0 : 1.5 },
  shadowOpacity: tier >= 4 ? 0.6 : 0.35,
  shadowRadius: tier * 1.5,
  elevation: tier * 2,
});

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  disc: { alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  frame: { position: 'absolute', transform: [{ rotate: '45deg' }] },
  tail: { position: 'absolute', borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  gloss: { position: 'absolute', top: 0, backgroundColor: 'rgba(255,255,255,0.22)' },
  sparkle: { position: 'absolute' },
});
