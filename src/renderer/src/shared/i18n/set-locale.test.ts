import { i18n, initI18n, setLocale, type LoadWords } from '.';

const bundles = { demo: { en: { hello: 'Hello' } } };
const words = { demo: { hello: 'Olá' } };

describe('a language that loads later', () => {
  it('L27 AC 8: loads its words when it is asked for, and shows them', async () => {
    const load = vi.fn<LoadWords>((locale) =>
      locale === 'pt-BR' ? Promise.resolve(words) : undefined,
    );
    initI18n(bundles, 'en', load);
    expect(load).not.toHaveBeenCalled();
    await setLocale('pt-BR');
    expect(i18n.t('demo:hello')).toBe('Olá');
    await setLocale('en');
    expect(i18n.t('demo:hello')).toBe('Hello');
  });

  it('keeps the last choice when an earlier language arrives after it', async () => {
    let arrive = (_words: typeof words) => {};
    const late = new Promise<typeof words>((resolve) => (arrive = resolve));
    initI18n(bundles, 'en', (locale) => (locale === 'pt-BR' ? late : undefined));
    const first = setLocale('pt-BR');
    await setLocale('en');
    arrive(words);
    await first;
    expect(i18n.language).toBe('en');
  });

  it('shows English words when it cannot load, and tries again', async () => {
    const load = vi.fn<LoadWords>(() => Promise.reject(new Error('offline')));
    initI18n(bundles, 'en', load);
    await setLocale('pt-BR');
    expect(i18n.t('demo:hello')).toBe('Hello');
    load.mockResolvedValue(words);
    await setLocale('pt-BR');
    expect(i18n.t('demo:hello')).toBe('Olá');
  });
});
