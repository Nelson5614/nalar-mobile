import { openLink, splitLinks } from '@/lib/links';

jest.mock('@/lib/config', () => ({ API_URL: 'https://nalar.africa' }));
jest.mock('@/lib/token-store', () => ({ tokenStore: { get: jest.fn() } }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const parts = (text: string) => splitLinks(text).map((p) => (p.url ? `[${p.text}->${p.url}]` : p.text));

describe('finding links in a message', () => {
  test('text with no link stays one plain part', () => {
    expect(parts('See you at 5.')).toEqual(['See you at 5.']);
  });

  test('a web address becomes a link, with the words around it kept', () => {
    expect(parts('Watch https://nalar.africa/watch/abc today')).toEqual([
      'Watch ',
      '[https://nalar.africa/watch/abc->https://nalar.africa/watch/abc]',
      ' today',
    ]);
  });

  test('an address starting www. opens over https', () => {
    expect(parts('www.example.com')).toEqual(['[www.example.com->https://www.example.com]']);
  });

  test('a full stop, comma or bracket after a link is not part of it', () => {
    expect(parts('Here: https://example.com/a.')).toEqual([
      'Here: ',
      '[https://example.com/a->https://example.com/a]',
      '.',
    ]);
    expect(parts('(https://example.com/b), ok')).toEqual([
      '(',
      '[https://example.com/b->https://example.com/b]',
      '), ok',
    ]);
  });

  test('a bracket that belongs to the address is kept', () => {
    expect(parts('https://en.wikipedia.org/wiki/Lagos_(state)')).toEqual([
      '[https://en.wikipedia.org/wiki/Lagos_(state)->https://en.wikipedia.org/wiki/Lagos_(state)]',
    ]);
  });

  test('several links in one message each become a link', () => {
    expect(splitLinks('a http://one.test b https://two.test/x?y=1 c').filter((p) => p.url)).toHaveLength(2);
  });

  test('only web addresses count: other schemes stay as text', () => {
    expect(parts('javascript:alert(1) and mailto:me@example.com')).toEqual([
      'javascript:alert(1) and mailto:me@example.com',
    ]);
  });
});

describe('opening a link from a message', () => {
  const deps = () => ({ go: jest.fn(), openWeb: jest.fn() });

  test('a Nalar link the app has a screen for opens that screen', () => {
    const d = deps();
    openLink('https://nalar.africa/sparks/spk9', d);

    expect(d.go).toHaveBeenCalledWith('/spark/spk9?shared=1');
    expect(d.openWeb).not.toHaveBeenCalled();
  });

  test('a Nalar link the app has no screen for opens the site in the browser', () => {
    const d = deps();
    openLink('https://nalar.africa/creator/studio', d);

    expect(d.openWeb).toHaveBeenCalledWith('https://nalar.africa/creator/studio');
    expect(d.go).not.toHaveBeenCalled();
  });

  test('any other site opens in the browser', () => {
    const d = deps();
    openLink('https://www.youtube.com/watch?v=1', d);

    expect(d.openWeb).toHaveBeenCalledWith('https://www.youtube.com/watch?v=1');
    expect(d.go).not.toHaveBeenCalled();
  });
});
