import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initI18n } from '@/shared/i18n';
import {
  dropHeldAnswer,
  holdAnswer,
  resetAnswers,
  setAnswerDropSink,
} from '@/shared/lib/deferred-answers';
import { ANSWER_DROPPED_TOAST, connectAnswerNotice } from './answer-notice';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@/design-system/primitives', () => ({ toast }));

beforeAll(() => initI18n({}, 'en'));

afterEach(() => {
  toast.mockReset();
  resetAnswers();
  setAnswerDropSink(undefined);
});

describe('the notice of a dropped answer (adv-m3 #3)', () => {
  it('shows one warning toast when a held answer is dropped', () => {
    connectAnswerNotice();
    holdAnswer('apr_1', { optionId: 'allow-once' }, () => Promise.resolve(true));
    dropHeldAnswer('apr_1');
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      id: ANSWER_DROPPED_TOAST,
      title: 'This request was closed before your answer went out, so it was not sent.',
      tone: 'warning',
    });
  });
});
