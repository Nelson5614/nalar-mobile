import { render, screen } from '@testing-library/react-native';

import { CreatorHero, CreatorStrip } from '@/components/creator-showcase';

// The sign-in screens say at a glance that Nalar is a place for creators: a
// drawing of creators and what fans do with them, made in the app, no photos.
describe('the creator visuals', () => {
  test('the Welcome hero shows creators at work, and says so to a screen reader', async () => {
    await render(<CreatorHero />);

    expect(screen.getByLabelText(/Creators on Nalar/)).toBeTruthy();
    for (const tag of ['LIVE', '+25 credits', 'New Spark']) {
      expect(screen.getByText(tag)).toBeTruthy();
    }
  });

  test('the strip on Sign in and Create account names who Nalar is for', async () => {
    await render(<CreatorStrip />);

    expect(screen.getByText('Made for creators and their fans')).toBeTruthy();
  });
});
