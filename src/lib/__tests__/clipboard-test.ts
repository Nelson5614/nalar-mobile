const mockSetString = jest.fn();
let mockNative: object | null = {};

jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockNative }));
jest.mock('expo-clipboard', () => ({ setStringAsync: (...args: unknown[]) => mockSetString(...args) }));

function fresh() {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/lib/clipboard') as typeof import('@/lib/clipboard');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockNative = {};
  mockSetString.mockResolvedValue(true);
});

describe('copying text', () => {
  test('copies the text when the phone build has the clipboard', async () => {
    const clipboard = fresh();

    expect(clipboard.canCopy()).toBe(true);
    await expect(clipboard.copyText('Hello there')).resolves.toBe(true);
    expect(mockSetString).toHaveBeenCalledWith('Hello there');
  });

  // A development build made before expo-clipboard was added has no native
  // half; loading the package there throws, which shows as a red error.
  test('in a build without the clipboard, Copy is not offered and nothing is loaded', async () => {
    mockNative = null;
    const clipboard = fresh();

    expect(clipboard.canCopy()).toBe(false);
    await expect(clipboard.copyText('Hello')).resolves.toBe(false);
    expect(mockSetString).not.toHaveBeenCalled();
  });

  test('a clipboard that refuses says so instead of throwing', async () => {
    mockSetString.mockRejectedValue(new Error('denied'));
    const clipboard = fresh();

    await expect(clipboard.copyText('Hello')).resolves.toBe(false);
  });
});
