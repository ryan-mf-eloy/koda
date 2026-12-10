import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/design-system/tokens/index.css';
import { App } from '@/app/App';
import { localeBundles } from '@/app/registry';
import { initI18n } from '@/shared/i18n';
import { usePreferences } from '@/shared/preferences';

initI18n(localeBundles, usePreferences.getState().locale);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
