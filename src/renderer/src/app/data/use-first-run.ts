import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@/services';

let checked = false;

/**
 * App start (L26 §9): a workspace that has not been through onboarding opens `/welcome`. Checked
 * once per window load, so finishing or skipping onboarding never bounces back to it.
 */
export function useFirstRun(): void {
  const navigate = useNavigate();
  const status = useQuery('onboarding.status', {}, { enabled: !checked });
  const firstRun = status.data?.firstRun;
  useEffect(() => {
    if (checked || firstRun === undefined) return;
    checked = true;
    if (firstRun) void navigate('/welcome', { replace: true });
  }, [firstRun, navigate]);
}

/** Tests only: lets the next mount check again. */
export function resetFirstRunForTests(): void {
  checked = false;
}
