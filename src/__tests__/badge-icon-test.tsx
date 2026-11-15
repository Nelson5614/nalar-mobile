import { render, screen } from '@testing-library/react-native';

import { BADGE_DESIGNS, BadgeIcon, designFor } from '@/components/badge-icon';

// The order badges are listed in, from the first one a creator earns to the
// rarest. Each step should look more premium than the one before it.
const LADDER = ['verified', 'rising_star', 'trusted_creator', 'top_earner'];

describe('badge icons', () => {
  test('every badge has its own glyph and colours', () => {
    const glyphs = LADDER.map((slug) => BADGE_DESIGNS[slug].symbol);
    const faces = LADDER.map((slug) => BADGE_DESIGNS[slug].face);

    expect(new Set(glyphs).size).toBe(LADDER.length);
    expect(new Set(faces).size).toBe(LADDER.length);
  });

  test('each badge further down the list is more premium', () => {
    const tiers = LADDER.map((slug) => BADGE_DESIGNS[slug].tier);

    expect(tiers).toEqual([1, 2, 3, 4]);
    expect(BADGE_DESIGNS.verified.rim).toBeNull();
    expect(BADGE_DESIGNS.top_earner.sparkles).toBeGreaterThan(BADGE_DESIGNS.rising_star.sparkles);
  });

  test('a badge the app does not know yet still gets a plain rosette', () => {
    expect(designFor('new_badge').symbol).toBe('rosette');
    expect(designFor('new_badge').tier).toBe(1);
  });

  test('renders with a name a screen reader can say', async () => {
    await render(<BadgeIcon slug="top_earner" name="Top Earner" size={48} />);

    expect(screen.getByLabelText('Top Earner badge')).toBeTruthy();
    expect(screen.getByTestId('badge-icon-top_earner')).toBeTruthy();
  });
});
