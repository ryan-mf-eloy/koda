import { errorCode, runCommand, type ApprovalAnswer } from '@/services';
import { approvalFacts } from '@/shared/lib/approval-facts';
import { answerEntry, holdAnswer, isUnloading } from '@/shared/lib/deferred-answers';

/**
 * Each answerable block carries one id and exactly one command answers it (L06 §5.11.1): an
 * approval (`apr_`, including "Did this happen?"), a decision the agent asked for (`dec_`), a form
 * (`frm_`), a Secure Form (`sfm_`). The first answer wins in the Core; these resolve `true` when it
 * took ours and `false` when it did not (the data layer has shown why). A request the Core takes no
 * answer for yet (`eli_`, an MCP elicitation, L15) answers nothing.
 */

export type AnswerValues = Record<string, string | number | boolean | string[]>;

type Kind = 'approval' | 'decision' | 'form' | 'secure-form' | 'unsupported';

export function requestKind(id: string): Kind {
  if (id.startsWith('apr_')) return 'approval';
  if (id.startsWith('dec_')) return 'decision';
  if (id.startsWith('frm_')) return 'form';
  if (id.startsWith('sfm_')) return 'secure-form';
  return 'unsupported';
}

/** True when a command exists for the request's id. */
export const canAnswer = (id: string) => requestKind(id) !== 'unsupported';

/**
 * True when the answer may wait for the undo window (L06 §5.11.1). A Secure Form never does: a
 * secret is not held in renderer state, and what it submits cannot be taken back.
 */
export const canUndo = (id: string) => {
  const kind = requestKind(id);
  return kind === 'approval' || kind === 'decision' || kind === 'form';
};

/** Options of an answer's command: posted at once while the page is leaving. */
const leaving = () => (isUnloading() ? { immediate: true } : undefined);

async function settle(call: () => Promise<unknown>): Promise<boolean> {
  try {
    await call();
    return true;
  } catch (error) {
    // The data layer already showed the reason; anything else is a bug that must surface.
    if (errorCode(error) !== undefined) return false;
    throw error;
  }
}

/** Answers a decision: an approval's option is the `ApprovalAnswer`, an agent's is its own id. */
export function answerDecision(id: string, optionId: string): Promise<boolean> {
  switch (requestKind(id)) {
    case 'approval':
      return settle(() =>
        runCommand(
          'approvals.answer',
          { approvalId: id as `apr_${string}`, answer: optionId as ApprovalAnswer },
          leaving(),
        ),
      );
    case 'decision':
      return settle(() =>
        runCommand('toolInputs.answer', { requestId: id as `dec_${string}`, optionId }, leaving()),
      );
    default:
      return Promise.resolve(false);
  }
}

/** The keyboard path of the pending card: the same held answer a click on the option makes. */
export function deferDecision(id: string, optionId: string, expiresAt?: string | null): void {
  if (answerEntry(id)) return;
  holdAnswer(id, { optionId }, () => answerDecision(id, optionId), {
    expiresAt: approvalFacts(id)?.expiresAt ?? expiresAt,
  });
}

/**
 * Sends a form's answers. A Secure Form goes to `secrets.submitRequested` (sensitive: never queued,
 * resent or cached) and its values are held by nothing but this call's argument.
 */
export function submitForm(id: string, values: AnswerValues): Promise<boolean> {
  switch (requestKind(id)) {
    case 'form':
      return settle(() =>
        runCommand('toolInputs.answer', { requestId: id as `frm_${string}`, values }, leaving()),
      );
    case 'secure-form': {
      const secrets: Record<string, string> = {};
      for (const [name, value] of Object.entries(values)) secrets[name] = String(value);
      return settle(() =>
        runCommand('secrets.submitRequested', {
          requestId: id as `sfm_${string}`,
          values: secrets,
        }),
      );
    }
    default:
      return Promise.resolve(false);
  }
}
