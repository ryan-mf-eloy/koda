import { CircleHelp, type LucideIcon } from 'lucide-react';
import { conceptIcons as c } from '@/design-system/icons';
import { useTranslation } from 'react-i18next';
import { toast } from '@/design-system/primitives';
import { useSidebarNav } from './use-sidebar-nav';

export interface FooterLink {
  id: 'integrations' | 'models' | 'settings' | 'help';
  icon: LucideIcon;
  label: string;
  path?: string;
  kbd?: string[];
  run: (event?: { metaKey: boolean; ctrlKey: boolean; button: number }) => void;
}

/** Workspace utilities shown as icon buttons in the footer and the rail. */
export function useFooterLinks(): FooterLink[] {
  const { t } = useTranslation('sidebar');
  const { go } = useSidebarNav();
  const link = (id: FooterLink['id'], icon: LucideIcon, path: string, kbd?: string[]) => ({
    id,
    icon,
    path,
    kbd,
    label: t(`footer.${id}`),
    run: (event?: { metaKey: boolean; ctrlKey: boolean; button: number }) => go(path, event),
  });

  return [
    link('integrations', c.integration, '/integrations'),
    link('models', c.provider, '/providers'),
    link('settings', c.settings, '/settings', ['mod', ',']),
    {
      id: 'help',
      icon: CircleHelp,
      label: t('footer.help'),
      run: () => toast({ title: t('footer.help'), description: t('footer.helpToast') }),
    },
  ];
}
