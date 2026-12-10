import { ArrowLeft } from 'lucide-react';
import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Spinner, toast } from '@/design-system/primitives';
import { isValidUrl } from '../lib/url';
import { looksLikeKey } from '../lib/mask';
import { useProviders } from '../store';
import { AddProviderForm, type AddProviderDraft } from './AddProviderForm';
import { ProviderPickerGrid, type ProviderChoice } from './ProviderPickerGrid';
import { SuccessCheck } from './SuccessCheck';

type Step = 'pick' | 'form' | 'testing' | 'done';
const TEST_MS = 1000;
const blank: AddProviderDraft = { name: '', baseUrl: '', key: '' };

/** Pick a provider → name/URL/key → test → done. */
export function AddProviderDialog() {
  const { t } = useTranslation('providers');
  const open = useProviders((state) => state.addOpen);
  const setOpen = useProviders((state) => state.setAddOpen);
  const providers = useProviders((state) => state.providers);
  const customIds = useProviders((state) => state.customIds);
  const addProvider = useProviders((state) => state.addProvider);
  const setTab = useProviders((state) => state.setTab);

  const [wasOpen, setWasOpen] = useState(false);
  const [step, setStep] = useState<Step>('pick');
  const [choice, setChoice] = useState<ProviderChoice | null>(null);
  const [draft, setDraft] = useState<AddProviderDraft>(blank);
  const [addedName, setAddedName] = useState('');

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setStep('pick');
      setChoice(null);
      setDraft(blank);
    }
  }

  const finish = useEffectEvent(() => {
    if (!choice) return;
    const name = choice.kind === 'catalog' ? choice.provider.name : draft.name.trim();
    addProvider({
      kind: choice.kind,
      providerId: choice.kind === 'catalog' ? choice.provider.id : undefined,
      name,
      baseUrl: draft.baseUrl.trim() || undefined,
      key: draft.key.trim() || undefined,
    });
    setAddedName(name);
    setStep('done');
    toast({ tone: 'success', title: t('toast.connected', { name }) });
  });

  useEffect(() => {
    if (step !== 'testing') return;
    const timer = window.setTimeout(finish, TEST_MS);
    return () => window.clearTimeout(timer);
  }, [step]);

  const pick = (next: ProviderChoice) => {
    setChoice(next);
    setDraft(
      next.kind === 'local'
        ? { name: 'LM Studio', baseUrl: 'http://localhost:1234/v1', key: '' }
        : next.kind === 'compatible'
          ? { name: '', baseUrl: '', key: '' }
          : blank,
    );
    setStep('form');
  };

  const valid =
    choice?.kind === 'catalog'
      ? looksLikeKey(draft.key)
      : draft.name.trim().length > 0 && isValidUrl(draft.baseUrl);

  const title =
    step === 'pick'
      ? t('add.title')
      : step === 'done'
        ? t('add.doneTitle', { name: addedName })
        : choice?.kind === 'catalog'
          ? t('add.connectTitle', { name: choice.provider.name })
          : t(choice?.kind === 'local' ? 'add.local' : 'add.compatible');

  const footer =
    step === 'pick' ? (
      <Button variant="ghost" onClick={() => setOpen(false)}>
        {t('common:actions.cancel')}
      </Button>
    ) : step === 'done' ? (
      <>
        <Button
          variant="ghost"
          onClick={() => {
            setTab('defaults');
            setOpen(false);
          }}
        >
          {t('add.chooseDefaults')}
        </Button>
        <Button variant="primary" onClick={() => setOpen(false)}>
          {t('common:actions.done')}
        </Button>
      </>
    ) : (
      <>
        <Button
          variant="ghost"
          className="mr-auto"
          icon={<ArrowLeft strokeWidth={1.75} />}
          disabled={step === 'testing'}
          onClick={() => setStep('pick')}
        >
          {t('common:actions.back')}
        </Button>
        <Button
          variant="primary"
          loading={step === 'testing'}
          disabled={!valid || step === 'testing'}
          onClick={() => setStep('testing')}
        >
          {t('add.testAndAdd')}
        </Button>
      </>
    );

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={title}
      description={step === 'pick' ? t('add.description') : undefined}
      size="md"
      closeLabel={t('common:actions.close')}
      footer={footer}
    >
      {step === 'pick' ? (
        <ProviderPickerGrid
          providers={providers.filter((provider) => !customIds.includes(provider.id))}
          onPick={pick}
        />
      ) : null}
      {(step === 'form' || step === 'testing') && choice ? (
        <div className="flex flex-col gap-4">
          <AddProviderForm
            choice={choice}
            draft={draft}
            onChange={setDraft}
            onSubmit={() => valid && setStep('testing')}
          />
          {step === 'testing' ? (
            <p className="flex items-center gap-2 text-sm text-fg-muted" aria-live="polite">
              <Spinner size={14} />
              {t('add.testing')}
            </p>
          ) : null}
        </div>
      ) : null}
      {step === 'done' ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <SuccessCheck />
          <p className="text-sm text-fg-muted">
            {t(choice?.kind === 'catalog' ? 'add.doneHint' : 'add.doneHintEmpty')}
          </p>
        </div>
      ) : null}
    </Dialog>
  );
}
