import {
  FlaskConical,
  UserRound,
  Brain,
  Bell,
  Blocks,
  Cpu,
  GitBranch,
  Info,
  Keyboard,
  Languages,
  Palette,
  Settings2,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { SettingsSectionId } from '../lib/settings-index';

export const sectionIcons: Record<SettingsSectionId, LucideIcon> = {
  profile: UserRound,
  general: Settings2,
  appearance: Palette,
  language: Languages,
  notifications: Bell,
  shortcuts: Keyboard,
  providers: Cpu,
  integrations: Blocks,
  labs: FlaskConical,
  memory: Brain,
  git: GitBranch,
  privacy: ShieldCheck,
  about: Info,
};
