import { buildChildEnv, type SecretRedactor } from '../../secrets';
import type { ToolCtx } from '../registry/spec';
import { SHELL_TERM } from './shell';

/**
 * The agent shell's environment (L08 §5.10, L03 §5.5): built from nothing with the `agent-shell`
 * row, plus `PAGER=cat`, `GIT_PAGER=cat`, `GIT_TERMINAL_PROMPT=0`, `TERM` and `TMPDIR` = the run
 * temp dir. User variables pass L03's secret-name check (`env.secret_name`).
 */
export function shellChildEnv(deps: {
  source: Readonly<Record<string, string | undefined>>;
  platform: string;
  redactor: SecretRedactor;
}) {
  return (ctx: ToolCtx, userVars: Readonly<Record<string, string>>): Record<string, string> =>
    buildChildEnv({
      consumer: 'agent-shell',
      source: deps.source,
      platform: deps.platform,
      set: {
        TMPDIR: ctx.scope.tempDir,
        PAGER: 'cat',
        GIT_PAGER: 'cat',
        GIT_TERMINAL_PROMPT: '0',
        TERM: SHELL_TERM,
        KODA_AGENT: ctx.agentId,
        KODA_RUN: ctx.runId,
      },
      userVars,
      redactor: deps.redactor,
    });
}
