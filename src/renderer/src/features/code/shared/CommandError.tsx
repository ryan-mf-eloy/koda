import type { QueryResult } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';

export type CommandFailure = QueryResult<unknown>['error'];
export function needsReview(error: CommandFailure) {
  return (
    error?.code === 'code.git_config_changed' ||
    error?.code === 'code.hash_stale' ||
    error?.code === 'code.untrusted'
  );
}
export function CommandError({ error }: { error: CommandFailure }) {
  return error ? (
    <p role="alert" className="text-sm text-danger">
      {translateMessage(error.messageRef)}
    </p>
  ) : null;
}
