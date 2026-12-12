import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type * as TargetModule from '@/services/target';
import { TooltipProvider } from '@/design-system/primitives';
import type { AgentView } from '@/services';
import { initI18n } from '@/shared/i18n';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { EditorPreviewPanel } from '../editor/EditorPreviewPanel';
import { DraftProvider } from '../store/draft-context';
import { createDraftStore } from '../store/draft-store';
import { countText, knownMemoryCount } from './counts';

/**
 * The desktop build has no memory list yet (L11, M4); the Core's `counts.memory` is a literal 0.
 * No screen may print "0 memories" for it (adv-m3 round 2, N15; AGENTS.md rule 12).
 */
vi.mock('@/services/target', async (original) => ({
  ...(await original<typeof TargetModule>()),
  KODA_TARGET: 'desktop',
}));

initI18n({ agents: { en, 'pt-BR': ptBR } }, 'en');

const MASCOT = { seed: 's', shape: 'circle', hue: 'coral', accessory: 'none' } as const;
const view = {
  id: 'nova',
  name: 'Nova',
  role: 'Researcher',
  description: '',
  mascot: MASCOT,
  mood: 'idle',
  providerId: 'anthropic',
  modelId: 'claude-sonnet-5-5',
  effort: 'medium',
  memory: [],
  contextUsage: null,
  storage: { usedBytes: 0, limitBytes: null, breakdown: {} },
  coreId: 'agt_01JM0CK0000000000000000001',
  rev: 1,
  state: 'active',
  usageKnown: false,
} as unknown as AgentView;

describe('memory count without a source (desktop)', () => {
  it('is unknown for an empty list and the length for a filled one', () => {
    expect(knownMemoryCount([])).toBeNull();
    expect(knownMemoryCount([{}])).toBe(1);
    expect(countText(knownMemoryCount([]), String)).toBe('—');
  });
  it('shows "—" on the editor preview, not "0 memories"', () => {
    render(
      <TooltipProvider>
        <DraftProvider store={createDraftStore(view)}>
          <EditorPreviewPanel />
        </DraftProvider>
      </TooltipProvider>,
    );
    expect(screen.queryByText(/0 memories/)).toBeNull();
    expect(screen.getByText('Memory').parentElement?.textContent).toContain('—');
  });
});
