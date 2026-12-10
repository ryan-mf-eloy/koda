import i18next from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { describeCron, isValidCron, type Translate } from './cron';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    resources: { en: { agents: en }, 'pt-BR': { agents: ptBR } },
    lng: 'en',
    ns: ['agents'],
    defaultNS: 'agents',
    interpolation: { escapeValue: false },
  });
});

const tFor =
  (lng: string): Translate =>
  (key, options) =>
    i18n.t(key, { lng, ...options });
const en_ = (cron: string) => describeCron(cron, tFor('en'), 'en-US');
const pt = (cron: string) => describeCron(cron, tFor('pt-BR'), 'pt-BR');

describe('isValidCron', () => {
  it('accepts common expressions', () => {
    for (const cron of ['* * * * *', '*/15 * * * *', '0 9 * * 1-5', '30 8 * * 1,4', '0 9 1 * *']) {
      expect(isValidCron(cron)).toBe(true);
    }
  });
  it('rejects malformed or out of range ones', () => {
    for (const cron of [
      '',
      '0 9 * *',
      '61 9 * * *',
      '0 24 * * *',
      'a b c d e',
      '0 9 * * 8',
      '*/0 * * * *',
    ]) {
      expect(isValidCron(cron)).toBe(false);
    }
  });
});

describe('describeCron (en)', () => {
  it('describes minutes and hours', () => {
    expect(en_('* * * * *')).toBe('Every minute');
    expect(en_('*/15 * * * *')).toBe('Every 15 minutes');
    expect(en_('0 * * * *')).toBe('Every hour');
    expect(en_('5 * * * *')).toBe('Every hour at :05');
    expect(en_('0 */4 * * *')).toBe('Every 4 hours');
  });
  it('describes days of the week', () => {
    expect(en_('0 9 * * *')).toBe('Every day at 9:00 AM');
    expect(en_('0 9 * * 1-5')).toBe('Weekdays at 9:00 AM');
    expect(en_('0 10 * * 0,6')).toBe('Weekends at 10:00 AM');
    expect(en_('0 18 * * 5')).toBe('Every Friday at 6:00 PM');
    expect(en_('30 8 * * 1,4')).toBe('Monday and Thursday at 8:30 AM');
    expect(en_('0 9 * * 0-6')).toBe('Every day at 9:00 AM');
  });
  it('describes monthly schedules and falls back for the rest', () => {
    expect(en_('0 9 1 * *')).toBe('Day 1 of every month at 9:00 AM');
    expect(en_('0 9 1 6 *')).toBe('Custom schedule');
    expect(en_('nope')).toBe('Not a valid schedule');
  });
});

describe('describeCron (pt-BR)', () => {
  it('uses Portuguese sentences, 24h clock and gendered weekdays', () => {
    expect(pt('0 9 * * 1-5')).toBe('Dias úteis às 9:00');
    expect(pt('0 18 * * 5')).toBe('Toda sexta-feira às 18:00');
    expect(pt('0 10 * * 0')).toBe('Todo domingo às 10:00');
    expect(pt('*/30 * * * *')).toBe('A cada 30 minutos');
    expect(pt('30 8 * * 1,4')).toBe('Segunda-feira e quinta-feira, às 8:30');
  });
});
