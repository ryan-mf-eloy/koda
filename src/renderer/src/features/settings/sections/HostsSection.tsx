import { AddHostButton, HostList } from '@/features/hosts';
import { SettingGroup } from '../components/SettingGroup';
import { LocalOnly } from '../components/LocalOnly';

/**
 * Settings → Hosts (L24b §9): the computers that Koda reaches over SSH. "Run on its own" and the
 * runtimes of a host get their own place in its details when the Core serves them.
 */
export function HostsSection() {
  return (
    <LocalOnly>
      <SettingGroup id="sshHosts" action={<AddHostButton />}>
        <HostList />
      </SettingGroup>
    </LocalOnly>
  );
}
