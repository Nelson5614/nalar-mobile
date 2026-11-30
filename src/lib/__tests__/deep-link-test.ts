import { pendingLink, resolveSystemPath, webLinkToAppPath } from '@/lib/deep-link';

jest.mock('@/lib/config', () => ({ API_URL: 'https://nalar.africa' }));
jest.mock('@/lib/token-store', () => ({ tokenStore: { get: jest.fn() } }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const signedIn = { hasToken: async () => true, openWeb: jest.fn() };
const signedOut = { hasToken: async () => false, openWeb: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  pendingLink.clear();
});

// LINK-03. A Nalar web link tapped on a phone with the app opens the same
// thing in the app. These are the web's own paths (routes/web.php) and the
// screens that show them.
describe('the web links the app opens', () => {
  test.each([
    ['/', '/home'],
    ['/watch/vid123', '/watch/vid123'],
    ['/share/media/vid123', '/watch/vid123'],
    ['/media/42', '/watch/42'],
    ['/sparks', '/sparks'],
    ['/sparks/spk9', '/spark/spk9?shared=1'],
    ['/streams', '/streams'],
    ['/streams/discover', '/streams'],
    ['/streams/str4', '/stream/str4'],
    ['/creator/cr8', '/creator/cr8'],
    ['/creator/cr8/series/ser2', '/series/ser2'],
    ['/creator/cr8/circles/cir3', '/circle/cir3'],
    ['/creator/cr8/circles/cir3/chat', '/circle/cir3'],
    ['/creator/cr8/circles/cir3/sessions/s1/live', '/circle/cir3'],
    ['/creator/cr8/shop', '/creator/cr8'],
    ['/creator/cr8/shop/prd5', '/shop/prd5'],
    ['/creator/cr8/consultations', '/consultations/cr8'],
    ['/creator/cr8/consultations/off1/book', '/consultations/cr8'],
    ['/consultations/XU6m3pxDu8C5Fqir/join', '/consultations/XU6m3pxDu8C5Fqir/join'],
    ['/consultations/XU6m3pxDu8C5Fqir/room', '/consultations/room?booking=XU6m3pxDu8C5Fqir'],
    ['/my/consultations', '/consultations/mine'],
    ['/conversations', '/inbox'],
    ['/conversations/12', '/conversation/12'],
    ['/notifications', '/inbox'],
    ['/badges', '/badges'],
    ['/badges/trusted-creator', '/badges'],
    ['/support', '/support'],
    ['/library/purchases', '/library'],
    ['/my/shop', '/shop/manage'],
    ['/verification', '/verification'],
  ])('%s opens %s', (web, app) => {
    expect(webLinkToAppPath(`https://nalar.africa${web}`)).toEqual({ kind: 'app', path: app });
  });

  test('the www address and a trailing slash or query make no difference', () => {
    expect(webLinkToAppPath('https://www.nalar.africa/watch/vid123/?utm_source=whatsapp')).toEqual({
      kind: 'app',
      path: '/watch/vid123',
    });
  });

  test.each([
    '/credits',
    '/creator/apply',
    '/creator/dashboard',
    '/creator/application/status',
    '/reset-password/abc',
    '/watch/vid123&x=1',
  ])('%s is a web page, so it opens in the browser', (web) => {
    expect(webLinkToAppPath(`https://nalar.africa${web}`)).toEqual({ kind: 'web', url: `https://nalar.africa${web}` });
  });

  test('a creator whose name starts like a web-only page is still a creator', () => {
    expect(webLinkToAppPath('https://nalar.africa/creator/mediaqueen')).toEqual({
      kind: 'app',
      path: '/creator/mediaqueen',
    });
  });

  test('another site, or the app’s own nalar:// links, are left alone', () => {
    expect(webLinkToAppPath('https://example.com/watch/vid123')).toEqual({ kind: 'pass' });
    expect(webLinkToAppPath('nalar://consultations/5/join')).toEqual({ kind: 'pass' });
    expect(webLinkToAppPath('/consultations/mine')).toEqual({ kind: 'pass' });
  });
});

describe('opening a link', () => {
  test('signed in, it goes straight to the screen', async () => {
    expect(await resolveSystemPath('https://nalar.africa/watch/vid123', true, signedIn)).toBe('/watch/vid123');
    expect(pendingLink.peek()).toBeNull();
  });

  test('signed out, it is kept for after sign-in and the launch gate takes over', async () => {
    expect(await resolveSystemPath('https://nalar.africa/consultations/b1/join', true, signedOut)).toBe('/');
    expect(pendingLink.peek()).toBe('/consultations/b1/join');
  });

  test('a kept link is forgotten after a while', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await resolveSystemPath('https://nalar.africa/watch/vid123', true, signedOut);

    now.mockReturnValue(1_000_000 + 16 * 60 * 1000);

    expect(pendingLink.peek()).toBeNull();
    now.mockRestore();
  });

  test('a page the app does not have opens in the browser', async () => {
    expect(await resolveSystemPath('https://nalar.africa/credits', true, signedIn)).toBe('/');
    expect(signedIn.openWeb).toHaveBeenCalledWith('https://nalar.africa/credits');
  });

  test('with the app already open, a web-only page leaves the person where they are', async () => {
    expect(await resolveSystemPath('https://nalar.africa/credits', false, signedIn)).toBe('');
    expect(signedIn.openWeb).toHaveBeenCalledWith('https://nalar.africa/credits');
  });

  test('anything else passes through untouched', async () => {
    expect(await resolveSystemPath('nalar://consultations/mine', true, signedOut)).toBe('nalar://consultations/mine');
    expect(signedOut.openWeb).not.toHaveBeenCalled();
  });
});
