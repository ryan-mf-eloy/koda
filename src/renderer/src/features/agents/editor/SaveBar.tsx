import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { useStore } from 'zustand';
import { Button, toast } from '@/design-system/primitives';
import { duration, ease } from '@/design-system/tokens';
import { useHotkey } from '@/shared/hooks/use-hotkey';
import { useReducedMotion } from '@/shared/preferences';
import { useAgentsStore } from '../store/agents-store';
import { useDraftStore } from '../store/draft-context';
import { changedKeys, isDirty } from '../store/draft-store';

/** Floating "Unsaved changes · Discard · Save" bar that slides in while the draft is dirty. */
export function SaveBar() {
  const { t } = useTranslation('agents');
  const store = useDraftStore();
  const dirty = useStore(store, isDirty);
  const count = useStore(store, (state) => changedKeys(state).length);
  const save = useAgentsStore((state) => state.save);
  const reduced = useReducedMotion();

  const commit = () => {
    if (!isDirty(store.getState())) return;
    const saved = store.getState().commit();
    save(saved);
    toast({ tone: 'success', title: t('editor.saved', { name: saved.name }), id: 'agent-saved' });
  };
  useHotkey('mod+s', commit);

  return (
    <AnimatePresence>
      {dirty ? (
        <motion.div
          initial={{ opacity: 0, y: reduced ? 0 : 16 }}
          animate={{ opacity: 1, y: 0, transition: { duration: duration.slow, ease: ease.out } }}
          exit={{ opacity: 0, y: reduced ? 0 : 8, transition: { duration: duration.fast } }}
          className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-6"
        >
          <div
            role="status"
            className="pointer-events-auto flex items-center gap-3 rounded-xl border border-line bg-overlay py-2 pr-2 pl-4 shadow-md"
          >
            <span className="size-1.5 rounded-full bg-warning" aria-hidden />
            <span className="text-sm">{t('editor.unsavedCount', { count })}</span>
            <Button size="sm" variant="ghost" onClick={() => store.getState().discard()}>
              {t('common:actions.discard')}
            </Button>
            <Button size="sm" variant="primary" kbd={['mod', 'S']} onClick={commit}>
              {t('common:actions.save')}
            </Button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
