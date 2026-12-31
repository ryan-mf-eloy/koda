import { afterEach, beforeAll, expect, it } from 'vitest';
import { errorText } from '@/features/providers/lib/actions';
import { i18n, initI18n } from '@/shared/i18n';
import { translateMessage } from '@/shared/i18n/translate-message';
import { localeBundles } from './registry';

beforeAll(() => initI18n(localeBundles, 'en'));
afterEach(() => i18n.changeLanguage('en'));

it('R5732, L00 §4.5: a text names whom it knows, and needs no name', () => {
  expect(errorText('provider.timeout')).toBe('The provider took too long to answer.');
  expect(errorText('provider.timeout', { provider: 'OpenAI' })).toBe(
    'OpenAI took too long to answer.',
  );
  expect(errorText('provider.unreachable', { provider: 'OpenAI' })).toBe(
    "Can't reach the provider.",
  );
});

it('R5732: a value that nobody gave is a gap, never the name of a variable', () => {
  expect(translateMessage({ key: 'inbox.run_failed' })).toContain('…');
  expect(translateMessage({ key: 'inbox.run_failed' })).not.toContain('{{');
});
