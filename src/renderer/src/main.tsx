import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/design-system/tokens/index.css';
import { App } from '@/app/App';
import { startDataLayer } from '@/app/data/startup';
import { commands, localeBundles } from '@/app/registry';
import { registerCommands } from '@/features/search';
import { initI18n } from '@/shared/i18n';
import { usePreferences } from '@/shared/preferences';

initI18n(localeBundles, usePreferences.getState().locale);
registerCommands(commands);
startDataLayer();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
