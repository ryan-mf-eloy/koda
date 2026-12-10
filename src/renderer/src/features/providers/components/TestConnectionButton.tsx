import { CircleCheck, CircleX, PlugZap } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fade, useVariants } from '@/design-system/motion';
import { Button } from '@/design-system/primitives';
import type { ConnectionResult } from '../lib/connection';

export interface TestConnectionButtonProps {
  run: () => ConnectionResult;
  /** Changing this clears a previous result (e.g. after a new key). */
  resetKey?: string;
}

const TEST_MS = 700;

/** "Test connection" with an inline ✓ latency or ✗ error. */
export function TestConnectionButton({ run, resetKey }: TestConnectionButtonProps) {
  const { t } = useTranslation('providers');
  const variants = useVariants(fade);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ConnectionResult | null>(null);
  const [seenKey, setSeenKey] = useState(resetKey);

  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setResult(null);
  }

  const finish = useEffectEvent(() => {
    setResult(run());
    setTesting(false);
  });

  useEffect(() => {
    if (!testing) return;
    const timer = window.setTimeout(finish, TEST_MS);
    return () => window.clearTimeout(timer);
  }, [testing]);

  return (
    <div className="flex min-w-0 items-center gap-3">
      <Button
        variant="secondary"
        icon={<PlugZap strokeWidth={1.75} />}
        loading={testing}
        onClick={() => {
          setResult(null);
          setTesting(true);
        }}
      >
        {testing ? t('connection.testing') : t('connection.test')}
      </Button>
      {result ? (
        <motion.span
          key={String(result.ok)}
          variants={variants}
          initial="hidden"
          animate="visible"
          aria-live="polite"
          className={`flex min-w-0 items-center gap-1.5 text-sm ${result.ok ? 'text-success' : 'text-danger'}`}
        >
          {result.ok ? (
            <CircleCheck strokeWidth={1.75} className="size-4 shrink-0" />
          ) : (
            <CircleX strokeWidth={1.75} className="size-4 shrink-0" />
          )}
          <span className="truncate">
            {result.ok ? t('connection.ok', { ms: result.latencyMs }) : result.error}
          </span>
        </motion.span>
      ) : null}
    </div>
  );
}
