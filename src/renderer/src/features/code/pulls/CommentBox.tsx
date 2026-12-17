import { CircleCheck, FileWarning, MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCommand, useQuery } from '@/services';
import { pullInput } from '@/services/code';
import { CommandError } from '../shared/CommandError';
import { CodeQueryState } from '../shared/CodeQueryState';
import { Avatar, Button, Checkbox, SplitButton, Textarea, toast } from '@/design-system/primitives';
import { prKey, type ReviewAction } from '../store/review-store';

export interface CommentBoxProps {
  repoId: string;
  number: number;
  userName: string;
  disabled?: boolean;
  headSha: string;
}

const icons = {
  comment: <MessageSquare strokeWidth={1.75} />,
  approve: <CircleCheck strokeWidth={1.75} />,
  'request-changes': <FileWarning strokeWidth={1.75} />,
} as const;

/** New comment with Comment / Approve / Request changes. */
export function CommentBox({ repoId, number, userName, disabled, headSha }: CommentBoxProps) {
  const { t } = useTranslation('code');
  const input = pullInput(repoId, number);
  const notes = useQuery('code.listNotes', { scope: 'pr:' + prKey(input.repoId, number) });
  const review = useCommand('code.submitReview');
  const [selected, select] = useState<string[]>([]);
  const [empty, setEmpty] = useState(false);
  const all = notes.status === 'ready' ? (notes.data ?? []) : [];
  const ids = all
    .filter((note) => selected.includes(note.id) && (!note.commitSha || note.commitSha === headSha))
    .map((note) => note.id);
  const busy = disabled || review.state === 'pending';
  const outdated = ids.length !== selected.length;
  const blocked =
    busy || ids.length > 500 || outdated || (ids.length > 0 && (notes.refetching || !!notes.error));
  const [body, setBody] = useState('');
  const [action, setAction] = useState<ReviewAction>('comment');

  async function submit() {
    if (blocked) return;
    if (action === 'comment' && !body.trim() && !ids.length) {
      setEmpty(true);
      return;
    }
    setEmpty(false);
    const result = await review.run({
      ...input,
      action,
      ...(body.trim() ? { body: body.trim() } : {}),
      ...(ids.length ? { notes: ids } : {}),
    });
    if (!result) {
      // A forge may already have accepted part of the review. Reconcile before selecting again.
      if (ids.length) {
        select([]);
        void notes.refetch();
      }
      return;
    }
    toast({ title: t(`review.submitted.${action}`), tone: 'success' });
    setBody('');
    setAction('comment');
    select([]);
  }
  return (
    <div className="flex gap-3">
      <Avatar name={userName || ' '} size="lg" className="mt-1" />
      <div className="flex min-w-0 flex-1 flex-col gap-2 rounded-lg border border-line bg-surface p-3">
        <CodeQueryState query={notes} />
        {all.length > 0 && (
          <fieldset disabled={busy || notes.refetching || !!notes.error} className="space-y-2">
            <legend className="text-sm font-medium">{t('review.selectNotes')}</legend>
            {all.map((note) => (
              <Checkbox
                key={note.id}
                label={
                  <span className="break-all">
                    {note.path} · {note.line} · {note.body}
                  </span>
                }
                checked={selected.includes(note.id)}
                disabled={!!note.commitSha && note.commitSha !== headSha}
                onCheckedChange={(checked) =>
                  select((current) =>
                    checked ? [...current, note.id] : current.filter((id) => id !== note.id),
                  )
                }
              />
            ))}
          </fieldset>
        )}
        {outdated && (
          <Button disabled={busy} size="sm" onClick={() => select([])}>
            {t('review.clearOutdated')}
          </Button>
        )}
        <CommandError error={review.error} />
        {empty && (
          <p className="text-sm text-danger" role="alert">
            {t('review.empty')}
          </p>
        )}
        <Textarea
          autoGrow
          minRows={3}
          maxRows={12}
          value={body}
          disabled={busy}
          maxLength={131072}
          aria-label={t('review.commentLabel')}
          placeholder={t('review.commentPlaceholder')}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void submit();
            }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-fg-muted">{t('review.markdownHint')}</span>
          <SplitButton
            variant={action === 'comment' ? 'secondary' : 'primary'}
            icon={icons[action]}
            disabled={blocked}
            loading={review.state === 'pending'}
            onClick={() => void submit()}
            selected={action}
            menuLabel={t('review.moreActions')}
            onSelect={(value) => setAction(value as ReviewAction)}
            options={(['comment', 'approve', 'request-changes'] as const).map((value) => ({
              value,
              label: t(`review.action.${value}`),
              description: t(`review.actionHint.${value}`),
              icon: icons[value],
            }))}
          >
            {t(`review.action.${action}`)}
          </SplitButton>
        </div>
      </div>
    </div>
  );
}
