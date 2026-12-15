import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import en from '@/features/settings/i18n/en.json';
import ptBR from '@/features/settings/i18n/pt-BR.json';
import { i18n, initI18n } from '@/shared/i18n';
import { toastFeedback, CHANGED_ELSEWHERE_TOAST } from './command-feedback';
import { translateMessage, translateReason } from '@/shared/i18n/translate-message';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@/design-system/primitives', () => ({ toast }));

beforeAll(() => initI18n({ settings: { en, 'pt-BR': ptBR } }, 'en'));

afterEach(() => {
  toast.mockReset();
});

describe('toast store as the command sink (L30 §5.9 row 2)', () => {
  it('translates an error code, a namespaced key and an unknown key', async () => {
    await i18n.changeLanguage('en');
    expect(translateMessage({ key: 'core.internal' })).toBe(
      i18n.t('core.internal', { ns: 'errors' }),
    );
    expect(translateMessage({ key: 'common.offline_action_failed' })).toBe(
      i18n.t('offline_action_failed', { ns: 'common' }),
    );
    expect(translateMessage({ key: 'no.such.key' })).toBe(
      i18n.t('core.internal', { ns: 'errors' }),
    );
  });

  it('shows a failed command as one danger toast with its reason', () => {
    toastFeedback.toast({
      key: 'settings.invalid_value',
      params: { key: 'workspaceFolder', reason: 'not_writable' },
    });
    expect(toast).toHaveBeenCalledTimes(1);
    const shown = toast.mock.calls[0]?.[0] as { tone: string; description?: string };
    expect(shown.tone).toBe('danger');
    expect(shown.description).toBe(
      translateReason({ key: 'x', params: { reason: 'not_writable' } }),
    );
    expect(shown.description).toBeTruthy();
  });

  it('shows "Changed elsewhere" as one reused warning', () => {
    toastFeedback.notice({ key: 'common.changed_elsewhere' });
    toastFeedback.notice({ key: 'common.changed_elsewhere' });
    for (const [options] of toast.mock.calls)
      expect(options).toMatchObject({ id: CHANGED_ELSEWHERE_TOAST, tone: 'warning' });
  });
});
