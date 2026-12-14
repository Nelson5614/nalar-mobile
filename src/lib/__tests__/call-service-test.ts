import { Platform } from 'react-native';

const mockStart = jest.fn();
const mockStop = jest.fn();
let mockNative: { start: typeof mockStart; stop: typeof mockStop } | null = null;

jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => (name === 'NalarCallService' ? mockNative : null),
}));

const load = () => {
  let lib!: typeof import('@/lib/call-service');
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    lib = require('@/lib/call-service');
  });
  return lib;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockNative = { start: mockStart, stop: mockStop };
  jest.replaceProperty(Platform, 'OS', 'android');
});

// The Android "call in progress" service that keeps a call running in the
// background (modules/call-service). A call must never fail because of it.
describe('the call service', () => {
  test('on Android it starts with the call’s name and stops', () => {
    const { startCallService, stopCallService } = load();

    startCallService('skin care');
    stopCallService();

    expect(mockStart).toHaveBeenCalledWith('skin care');
    expect(mockStop).toHaveBeenCalledTimes(1);
  });

  test('on iPhone it does nothing', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const { startCallService, stopCallService } = load();

    startCallService('skin care');
    stopCallService();

    expect(mockStart).not.toHaveBeenCalled();
    expect(mockStop).not.toHaveBeenCalled();
  });

  test('an older build without the service carries on without it', () => {
    mockNative = null;
    const { startCallService, stopCallService } = load();

    expect(() => startCallService('skin care')).not.toThrow();
    expect(() => stopCallService()).not.toThrow();
  });

  test('if Android refuses the service, the call carries on', () => {
    mockStart.mockImplementation(() => {
      throw new Error('ForegroundServiceStartNotAllowedException');
    });
    const { startCallService } = load();

    expect(() => startCallService('skin care')).not.toThrow();
  });
});
