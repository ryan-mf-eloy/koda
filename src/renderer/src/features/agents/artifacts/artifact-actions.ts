import type { Artifact } from '@/domain';

/** What a surface can do with an artifact. Missing handlers hide their action. */
export interface ArtifactActions {
  onOpen?: (artifact: Artifact) => void;
  onDownload?: (artifact: Artifact) => void;
  onReveal?: (artifact: Artifact) => void;
  onRename?: (artifact: Artifact, title: string) => void;
  onDelete?: (artifacts: Artifact[]) => void;
}
