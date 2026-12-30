import { RuleFieldsSchema } from '@koda/contracts/entities/guardrails';
import type { Db } from '../../db';
import type { CompiledRule } from '../decide/types';

/**
 * On a host, "Always allow" counts for the run that asked and for its sub-agents, and makes no rule
 * (L24b §5.18, R50 f). The answers themselves are the list, so it ends with the run and a new
 * bundle neither carries nor clears it.
 */
export function createRunRules(db: Pick<Db, 'conn'>) {
  const answered = db.conn.prepare(
    `select a.id, a.proposed_rule as rule from approvals a join runs r on r.id = a.run_id
      where r.root_run_id = ? and a.state = 'answered' and a.answer = 'always-allow'
        and a.proposed_rule is not null order by a.answered_at, a.id`,
  );
  return (rootRunId: string): CompiledRule[] =>
    (answered.all(rootRunId) as { id: string; rule: string }[]).flatMap(({ id, rule }) => {
      const { effect, matcher, toolName, appliesUnattended } = RuleFieldsSchema.parse(
        JSON.parse(rule),
      );
      if (effect !== 'allow') return [];
      return {
        id: `rul_${id.slice('apr_'.length)}`,
        ...{ effect, matcher, toolName: toolName ?? null },
        appliesUnattended: appliesUnattended ?? false,
      };
    });
}
export type RunRules = ReturnType<typeof createRunRules>;
