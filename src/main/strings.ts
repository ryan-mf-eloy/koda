/**
 * The few strings main shows itself, in native dialogs and the "Updating your data…" window
 * (L01 §4.1, §5.1, §5.5): main cannot rely on the renderer for them. Same keys and wording as the
 * renderer's `en.json` / `pt-BR.json`. An unknown key is shown as the key.
 */
const EN = {
  'shell.quit.title': 'Agents are still working',
  'shell.quit.detail': 'Quitting stops them. You can keep Koda running in the background instead.',
  'shell.quit.stop': 'Stop agents and quit',
  'shell.quit.keepRunning': 'Keep running in background',
  'shell.quit.cancel': 'Cancel',
  'shell.updating': 'Updating your data…',
  'shell.coreFailed.title': 'Koda could not start',
  'shell.coreFailed.detail': 'Koda’s engine stopped working ({code}). You can try again.',
  'shell.coreFailed.detailNoRetry':
    'Koda’s engine could not start ({code}). Trying again will not help; the logs have the details.',
  'shell.coreFailed.restart': 'Restart',
  'shell.coreFailed.openLogs': 'Open logs',
  'shell.coreFailed.quit': 'Quit',
  'shell.blocked.title': 'This data folder is in use',
  'shell.blocked.detail': 'This data folder is in use by koda-core (pid {pid}).',
  'shell.blocked.retry': 'Retry',
  'shell.blocked.stop': 'Stop koda-core',
  'shell.blocked.quit': 'Quit',
  'shell.blocked.stopConfirm': 'Stop koda-core (pid {pid})? Its clients will be disconnected.',
} as const;

export type MainStringKey = keyof typeof EN;

const PT_BR: Record<MainStringKey, string> = {
  'shell.quit.title': 'Os agentes ainda estão trabalhando',
  'shell.quit.detail': 'Sair vai interrompê-los. Você pode manter o Koda rodando em segundo plano.',
  'shell.quit.stop': 'Parar agentes e sair',
  'shell.quit.keepRunning': 'Manter em segundo plano',
  'shell.quit.cancel': 'Cancelar',
  'shell.updating': 'Atualizando seus dados…',
  'shell.coreFailed.title': 'O Koda não conseguiu iniciar',
  'shell.coreFailed.detail':
    'O motor do Koda parou de funcionar ({code}). Você pode tentar de novo.',
  'shell.coreFailed.detailNoRetry':
    'O motor do Koda não conseguiu iniciar ({code}). Tentar de novo não vai resolver; os registros têm os detalhes.',
  'shell.coreFailed.restart': 'Reiniciar',
  'shell.coreFailed.openLogs': 'Abrir registros',
  'shell.coreFailed.quit': 'Sair',
  'shell.blocked.title': 'Esta pasta de dados está em uso',
  'shell.blocked.detail': 'Esta pasta de dados está em uso pelo koda-core (pid {pid}).',
  'shell.blocked.retry': 'Tentar de novo',
  'shell.blocked.stop': 'Parar koda-core',
  'shell.blocked.quit': 'Sair',
  'shell.blocked.stopConfirm':
    'Parar o koda-core (pid {pid})? Os clientes dele serão desconectados.',
};

export interface MainStrings {
  readonly locale: 'en' | 'pt-BR';
  t(key: string, params?: Record<string, string | number>): string;
}

/** `locale` is `app.getLocale()`; Portuguese of any region uses pt-BR. */
export function mainStrings(locale: string): MainStrings {
  const pt = locale.toLowerCase().startsWith('pt');
  const table: Record<string, string> = pt ? PT_BR : EN;
  return {
    locale: pt ? 'pt-BR' : 'en',
    t(key, params = {}) {
      const text = Object.hasOwn(table, key) ? (table[key] ?? key) : key;
      return text.replace(/\{(\w+)\}/g, (match, name: string) =>
        Object.hasOwn(params, name) ? String(params[name]) : match,
      );
    },
  };
}
