import { AddHostButton, HostList } from '@/features/hosts';
import { SettingGroup } from '../components/SettingGroup';
import { AutonomyPanel } from './hosts/AutonomyPanel';
import { OwedHosts } from './hosts/OwedHosts';
import { ReenableDialog } from './hosts/ReenableDialog';
import { LocalOnly } from '../components/LocalOnly';

/**
 * Settings → Hosts (L24b §9): the computers that Koda reaches over SSH, and what they do on their
 * own. "Koda on the host" and the runtimes of a host get their place when the Core serves them.
 */
export function HostsSection() {
  return (
    <LocalOnly>
      <SettingGroup id="sshHosts" action={<AddHostButton />}>
        <HostList
          autonomy={{
            details: (host) => <AutonomyPanel host={host} />,
            reenable: (id, onClose) => <ReenableDialog id={id} onClose={onClose} />,
          }}
        />
      </SettingGroup>
      <OwedHosts />
    </LocalOnly>
  );
}
