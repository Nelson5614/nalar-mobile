import { fireEvent, render, screen } from '@testing-library/react-native';

import { Avatar, initialsOf } from '@/components/ui';

// A missing or unreachable photo left an empty circle; the web shows initials.
describe('<Avatar />', () => {
  test('with no photo, shows the person’s initials', async () => {
    await render(<Avatar name="Sarah Creator" />);

    expect(screen.getByText('SC')).toBeTruthy();
    expect(screen.getByTestId('avatar-placeholder-Sarah Creator')).toBeTruthy();
  });

  test('a photo that fails to load falls back to the initials', async () => {
    await render(<Avatar uri="http://nalar.test/storage/me.jpg" name="Sarah Creator" />);
    expect(screen.getByTestId('avatar-photo-Sarah Creator')).toBeTruthy();

    await fireEvent(screen.getByTestId('avatar-photo-Sarah Creator'), 'error', {
      nativeEvent: { error: 'unreachable' },
    });

    expect(screen.queryByTestId('avatar-photo-Sarah Creator')).toBeNull();
    expect(screen.getByText('SC')).toBeTruthy();
  });

  test('a new photo gets its own chance to load', async () => {
    const view = await render(<Avatar uri="http://nalar.test/a.jpg" name="Una" />);
    await fireEvent(screen.getByTestId('avatar-photo-Una'), 'error', { nativeEvent: { error: 'unreachable' } });

    await view.rerender(<Avatar uri="https://cdn.nalar.africa/b.jpg" name="Una" />);

    expect(screen.getByTestId('avatar-photo-Una')).toBeTruthy();
  });
});

describe('initialsOf', () => {
  test.each([
    ['Sarah Creator', 'SC'],
    ['Una', 'U'],
    ['  thabo  mokoena  ', 'TM'],
    ['Rets’elisitsoe Nelson Mathebeng', 'RM'],
    ['', '?'],
  ])('%s reads as %s', (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });
});
