import { render } from '@testing-library/react-native';

import { ICONS, SymbolView } from '@/components/icon';

const mockSymbol = jest.fn();

jest.mock('expo-symbols', () => ({
  SymbolView: (props: object) => {
    mockSymbol(props);
    return null;
  },
}));

// The Material Symbols font expo-symbols draws on Android. The package does not
// export this file by name, so it is loaded by its path.
const material: Record<string, number> = jest.requireActual(
  '../../node_modules/expo-symbols/build/android/symbols.json',
);

beforeEach(() => jest.clearAllMocks());

// Apple's SF Symbols exist only on iOS; with no Android name an icon drew
// nothing at all on an Android phone.
describe('<SymbolView /> (app icons)', () => {
  test('passes the Apple name to iOS and its Material twin to Android', async () => {
    await render(<SymbolView name="house.fill" tintColor="#000" size={24} />);

    expect(mockSymbol).toHaveBeenCalledWith(
      expect.objectContaining({ name: { ios: 'house.fill', android: 'home' }, tintColor: '#000', size: 24 }),
    );
  });

  test('every icon the app uses has an Android name that exists in the Material font', () => {
    const missing = Object.entries(ICONS).filter(([, android]) => !(android in material));

    expect(missing).toEqual([]);
  });
});
