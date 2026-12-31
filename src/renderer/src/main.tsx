// First: it reads the address before the router does.
import '@/services/phone/address';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/design-system/tokens/index.css';
import { App } from '@/app/App';
import { router } from '@/app/router';
import { startDataLayer } from '@/app/data/startup';
import { commands, localeBundles } from '@/app/registry';
import { registerCommands } from '@/features/search';
import { KODA_TARGET, startPhone } from '@/services';
import { initI18n } from '@/shared/i18n';
import { usePreferences } from '@/shared/preferences';

initI18n(localeBundles, usePreferences.getState().locale, { phone: KODA_TARGET === 'pwa' });
registerCommands(commands);
// L30 §5.8 step 2: create the target's transport (§5.1) and start `system.boot` before the first
// paint; features read the seeded cache. On the web target this loads the mock Core.
startDataLayer();
startPhone((route) => void router.navigate(route));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
