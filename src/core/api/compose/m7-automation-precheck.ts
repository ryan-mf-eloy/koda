import { join } from 'node:path';
import type { RunPrecheck } from '../../work/automations';
import { inheritedEnvironment, type Secrets } from '../../secrets';
import { gitDirsOf } from '../../sandbox';
import { createLocalWorkspace, isWithin, rootsGuard, type StreamingSpawner } from '../../workspace';
import { agentStorage } from './agent-scope';
import type { CoveredSigning } from './covered';
import { machineDenylist } from './guardrails';
import type { M3Area } from './m3';
import type { Kernel } from './types';

/**
 * The precheck of an automation (L18 §4.2, §5.9): the user's own command, without a shell, in the
 * agent's folders, confined like every command of an agent. It gets no proxy credentials, so the
 * egress proxy refuses all of its connections (R4161).
 */

const TIMEOUT = 60_000;
/** A probe answers with a fingerprint or a short list. A run may read 8,000 characters of it. */
const OUTPUT_MAX = 1024 * 1024;

export function precheckRunner(
  k: Kernel,
  { m3, secrets, signing }: { m3: M3Area; secrets: Secrets; signing: CoveredSigning },
): RunPrecheck {
  const denylist = machineDenylist(k);
  const caseInsensitive = process.platform !== 'linux';

  function rootsOf(agentId: string) {
    const storage = agentStorage(k, agentId, signing.effective('agents', agentId));
    const dirs = (access: 'read' | 'write') =>
      storage.extraDirs.filter((dir) => dir.access === access).map(({ path }) => path);
    return {
      cwd: storage.outputDir,
      readRoots: dirs('read'),
      writeRoots: [storage.outputDir, ...dirs('write')],
    };
  }

  return async ({ agentId, argv, cwd, signal }) => {
    const admission = m3.procs.targets.admitExecute('local');
    if (admission.kind !== 'sandboxed' && admission.kind !== 'unsandboxed')
      return { kind: 'failed' };
    const sandboxed = admission.kind === 'sandboxed';
    const roots = rootsOf(agentId);
    const dir = cwd ?? roots.cwd;
    const inside = [...roots.readRoots, ...roots.writeRoots].some((root) =>
      isWithin(dir, root, caseInsensitive),
    );
    if (!inside) return { kind: 'failed' };
    const spawner: StreamingSpawner = {
      async spawn(request) {
        if (!sandboxed) return m3.streamingSpawner.spawn(request);
        const { readRoots, writeRoots } = roots;
        const profile = {
          readRoots,
          writeRoots,
          gitDirs: gitDirsOf(writeRoots),
          proxyPort: await m3.procs.egress.port(),
        };
        return m3.streamingSpawner.spawn({ ...request, profile });
      },
    };
    const workspace = createLocalWorkspace({
      guard: rootsGuard({ ...roots, caseInsensitive, denylist: denylist() }),
      clock: k.clock,
      token: () => k.ids.ulid(),
      trashDir: join(k.config.dataDir, 'trash'),
      sandbox: sandboxed ? 'active' : 'unsandboxed',
      spawner,
    });
    if (cwd === null) await workspace.mkdir(dir);
    let late = false;
    const cancel = k.clock.setTimer(TIMEOUT, () => {
      late = true;
    });
    try {
      const child = await workspace.spawn(argv, {
        cwd: dir,
        env: inheritedEnvironment({
          source: process.env,
          platform: process.platform,
          redactor: secrets.redactor,
        }),
        timeoutMs: TIMEOUT,
        signal,
        stdoutOnly: true,
        sandboxed,
      });
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of child.output) {
        size += chunk.byteLength;
        if (size > OUTPUT_MAX) {
          child.kill('SIGKILL');
          break;
        }
        chunks.push(chunk);
      }
      const { exitCode } = await child.exited;
      if (late || signal.aborted || size > OUTPUT_MAX || exitCode === null)
        return { kind: 'failed' };
      return { kind: 'exit', code: exitCode, stdout: Buffer.concat(chunks).toString('utf8') };
    } catch (error) {
      k.logger.warn('precheck could not run', {
        agentId,
        error: error instanceof Error ? error.name : 'unknown',
      });
      return { kind: 'failed' };
    } finally {
      cancel();
    }
  };
}
