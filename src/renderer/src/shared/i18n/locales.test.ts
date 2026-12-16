import errorsEn from './errors/en.json';
import errorsPtBR from './errors/pt-BR.json';
import { i18n, initI18n } from './index';
import en from './locales/en.json';
import ptBR from './locales/pt-BR.json';

function keysOf(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keysOf(child, prefix ? `${prefix}.${key}` : key),
  );
}

it('common namespace has the same keys in every locale', () => {
  expect(keysOf(ptBR).sort()).toEqual(keysOf(en).sort());
});

it('registers the errors namespace, keyed by error code, in every locale', () => {
  initI18n({}, 'pt-BR');
  expect(i18n.t('rpc.not_found', { ns: 'errors' })).toBe(errorsPtBR.rpc.not_found);
  expect(i18n.t('rpc.not_found', { ns: 'errors', lng: 'en' })).toBe(errorsEn.rpc.not_found);
});

it('localizes import review, compaction and memory actions in both languages', () => {
  const keys = [
    'agent.import.restricted',
    'agent.import.modelUnavailable',
    'agent.import.untrustedKnowledge',
    'agent.import.redacted',
    'agent.import.nameTaken',
    'agent.import.pausedRoutines',
    'agent.import.pendingMemory',
    'run.notice.context_truncated',
    'run.notice.context_pruned',
    'chat.slash.compact',
    'chat.slash.remember',
  ];
  initI18n({}, 'pt-BR');
  for (const lng of ['en', 'pt-BR']) {
    for (const key of keys) {
      expect(keysOf(lng === 'en' ? en : ptBR)).toContain(key);
      expect(i18n.t(key, { lng })).not.toBe(key);
    }
    expect(i18n.t('agent.feed.remembered', { lng, title: 'Sample' })).toContain('Sample');
    expect(i18n.t('agent.feed.tool', { lng, tool: 'create_skill' })).toContain('create_skill');
  }
});
