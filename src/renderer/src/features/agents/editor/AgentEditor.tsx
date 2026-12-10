import { useState } from 'react';
import { useSearchParams } from 'react-router';
import type { Agent } from '@/domain';
import { ScrollArea } from '@/design-system/primitives';
import { RightPanelContent } from '@/shared/layout';
import { isEditorSection, type EditorSection } from '../lib/sections';
import { DraftProvider } from '../store/draft-context';
import { createDraftStore } from '../store/draft-store';
import { EditorHeader } from './EditorHeader';
import { EditorPreviewPanel } from './EditorPreviewPanel';
import { SaveBar } from './SaveBar';
import { SectionContent } from './SectionContent';
import { SectionNav } from './SectionNav';

export interface AgentEditorProps {
  agent: Agent;
}

/** The full agent editor: header, sticky section nav, one section at a time, save bar. */
export function AgentEditor({ agent }: AgentEditorProps) {
  const [store] = useState(() => createDraftStore(agent));
  const [params, setParams] = useSearchParams();
  const raw = params.get('section');
  const section: EditorSection = isEditorSection(raw) ? raw : 'overview';
  const select = (next: EditorSection) =>
    setParams(next === 'overview' ? {} : { section: next }, { replace: true });

  return (
    <DraftProvider store={store}>
      <div className="relative flex h-full min-h-0 flex-col">
        <EditorHeader onSelectSection={select} />
        <ScrollArea className="min-h-0 flex-1">
          <div className="@container mx-auto flex w-full max-w-[1040px] gap-6 px-6 pt-6 pb-28 @3xl:gap-10">
            <SectionNav value={section} onChange={select} />
            <section
              className="max-w-[720px] min-w-0 flex-1"
              aria-labelledby={`section-${section}`}
            >
              <SectionContent section={section} onSelectSection={select} />
            </section>
          </div>
        </ScrollArea>
        <SaveBar />
      </div>
      <RightPanelContent>
        <EditorPreviewPanel />
      </RightPanelContent>
    </DraftProvider>
  );
}
