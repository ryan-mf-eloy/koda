import type { Id } from '@koda/contracts/ids';
import type { SecureFormField } from '@koda/contracts/entities/vault';
import type { WriteTx } from '../db';
import { KodaError } from '../kernel';
import type { FormRow } from './form-rows';
import type { AgentFormRequest } from './ports';

const marker = 'invocation';
const missing = () => new KodaError('secure_form.not_found');

interface Pending {
  matches(row: FormRow): boolean;
  check(): void;
  accept(value: string): void;
}

export function oneUseForms() {
  const pending = new Map<string, Pending>();

  function issue(
    tx: WriteTx,
    id: Id<'sfm'>,
    request: AgentFormRequest,
    field: SecureFormField,
    expires: number,
    check: () => void,
  ) {
    const { agentId, runId, conversationId, origin } = request;
    const fields = JSON.stringify([field]);
    const origins = JSON.stringify([origin]);
    let value: string | undefined;
    const claim: Pending = {
      matches: (row) =>
        row.origin === 'agent' &&
        row.claimed_by === marker &&
        row.run_id === runId &&
        row.agent_id === agentId &&
        row.conversation_id === conversationId &&
        row.fields === fields &&
        row.target_origins === origins &&
        row.expires_at === expires &&
        row.result_refs === null,
      check,
      accept(answer) {
        value = answer;
      },
    };
    tx.afterCommit(() => pending.set(id, claim));
    return () => {
      const answer = value;
      value = undefined;
      pending.delete(id);
      return answer;
    };
  }

  function submission(row: FormRow, values: Map<SecureFormField, string>) {
    const claim = pending.get(row.id);
    if (!claim && row.claimed_by !== marker) return;
    if (!claim?.matches(row)) throw missing();
    const [answer] = values.values();
    if (!answer || values.size !== 1) throw missing();
    if (answer.trimStart().startsWith('secret://'))
      throw new KodaError('tool.secret_ref_not_accepted');
    claim.check();
    return (tx: WriteTx) => tx.afterCommit(() => claim.accept(answer));
  }

  return {
    marker,
    issue,
    submission,
    changed(id: string) {
      pending.delete(id);
    },
    close() {
      pending.clear();
    },
  };
}
export type OneUseForms = ReturnType<typeof oneUseForms>;
