import { useRef, useState } from 'react';
import {
  runCommand,
  submitHostSecrets,
  useCommand,
  type HostDetailView,
  type SecretFormId,
} from '@/services';
import { blankDraft, draftErrors, draftOf, secretsOf, toPatch, type HostDraft } from '../lib/draft';

/**
 * The draft of a host with its test and its save. The secrets go to the Core once: a test only
 * looks at their form, so the save after it can use the same one.
 */
export function useHostForm(host: HostDetailView | undefined) {
  const [start] = useState<HostDraft>(() => (host ? draftOf(host) : blankDraft));
  const [draft, setDraft] = useState(start);
  const [checked, setChecked] = useState(false);
  const [secretFailed, setSecretFailed] = useState(false);
  const form = useRef<{ of: string; id: SecretFormId }>(undefined);
  const create = useCommand('hosts.create');
  const update = useCommand('hosts.update');
  const test = useCommand('hosts.test');
  const [result, setResult] = useState<Awaited<ReturnType<typeof test.run>>>();
  const errors = draftErrors(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(start);

  const change = (patch: Partial<HostDraft>) => {
    setDraft((now) => ({ ...now, ...patch }));
    setResult(undefined);
  };
  /** Opens the secure form again only when a secret was typed since the last one. */
  const secretForm = async (): Promise<SecretFormId | undefined> => {
    const secrets = secretsOf(draft);
    const of = JSON.stringify(secrets);
    if (form.current?.of === of) return form.current.id;
    const id = await submitHostSecrets(secrets, host?.id);
    form.current = id ? { of, id } : undefined;
    return id;
  };
  const withSecrets = async <T>(work: (id: SecretFormId | undefined) => Promise<T>) => {
    setChecked(true);
    setSecretFailed(false);
    if (errors.length > 0) return undefined;
    let id: SecretFormId | undefined;
    try {
      id = await secretForm();
    } catch {
      setSecretFailed(true);
      return undefined;
    }
    const value = await work(id);
    // A form that a refused command took is gone, so the next try opens a new one.
    if (value === undefined) form.current = undefined;
    return value;
  };
  const save = () =>
    withSecrets((id) =>
      host
        ? update.run({ id: host.id as `hst_${string}`, patch: toPatch(draft, id) })
        : create.run({ host: toPatch(draft, id) }),
    );
  const runTest = async () => {
    setResult(undefined);
    if (host) setResult(await test.run({ target: { id: host.id as `hst_${string}` } }));
    else setResult(await withSecrets((id) => test.run({ target: { draft: toPatch(draft, id) } })));
  };
  /** Closing the dialog forgets a form that no host claimed. */
  const discard = () => {
    const id = form.current?.id;
    form.current = undefined;
    if (id) void runCommand('secrets.cancelRequested', { requestId: id }).catch(() => undefined);
  };
  return {
    draft,
    change,
    dirty,
    errors: checked ? errors : [],
    result,
    save,
    runTest,
    discard,
    testing: test.state === 'pending',
    saving: create.state === 'pending' || update.state === 'pending',
    error: create.error ?? update.error ?? test.error,
    secretFailed,
  };
}
