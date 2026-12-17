import { idSchema } from '@koda/contracts/schemas/ids';
import { KodaError } from '../../kernel';
import type { RuntimesService } from '../ports';
import { canonicalHost, type Discovery } from './detection';
import { credential } from './credentials';
import { launch } from './launch';
import type { InstallDeps, ProbeResult } from './ports';
import { isolatedEnv } from './local';

export function terminals(
  d: InstallDeps,
  s: Discovery,
  probe: (id: string) => Promise<ProbeResult>,
  closed: () => boolean,
): Pick<RuntimesService, 'signIn' | 'openInstaller'> {
  return {
    async signIn({ credentialId: id }) {
      const row = credential(d, id),
        host = row.host_id,
        m = s.machine(host);
      await s.ensure(row.installation, host);
      let stop: (() => void) | undefined;
      const scratch = m.scratch(d.ids.ulid());
      const release = () => {
        stop?.();
        scratch.close();
      };
      try {
        if (host && row.runtime === 'codex') {
          stop = await m.forward?.(1455);
          if (!stop) throw new KodaError('runtime.sign_in_port_busy');
        }
        const interactive = row.installation.startsWith('acp:');
        const args = interactive ? (await probe(id)).terminalArgs : [];
        if (!args) throw new KodaError('runtime.blocked_by_policy');
        const cmd = launch(d, s, credential(d, id), d.ids.ulid(), true);
        cmd.argv.push(...args);
        const terminal = await d.terminals.spawnForSignIn({
          ...cmd,
          cwd: scratch.dir,
          ...(host ? { hostId: host } : {}),
        });
        void terminal.exited
          .finally(release)
          .then(async (code) => {
            if (code === 0 && !closed()) await probe(id);
          })
          .catch(() => {});
        return {
          value: { terminalId: idSchema('trm').parse(terminal.id) },
          changeSeq: d.feed.head(),
        };
      } catch (error) {
        release();
        throw error;
      }
    },
    async openInstaller(input) {
      const host = canonicalHost(input.hostId),
        m = s.machine(host);
      const prefill = s.definition(input.kind).installCommand[m.platform];
      if (!prefill) throw new KodaError('runtime.no_installer');
      const env = isolatedEnv(m, 'acp', null);
      const cwd = env.HOME ?? env.USERPROFILE;
      if (!cwd) throw new KodaError('terminal.spawn_failed');
      const terminal = await d.terminals.spawnForSignIn({
        argv: [m.shell],
        env: {},
        cwd,
        prefill,
        ...(host ? { hostId: host } : {}),
      });
      void terminal.exited
        .then(async () => {
          if (!closed()) await s.detect(input.kind, host);
        })
        .catch(() => {});
      return {
        value: { terminalId: idSchema('trm').parse(terminal.id) },
        changeSeq: d.feed.head(),
      };
    },
  };
}
