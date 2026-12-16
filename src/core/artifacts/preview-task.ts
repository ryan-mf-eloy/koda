import type { ArtifactType, ArtifactContent } from '@koda/contracts/entities/artifacts';

export interface PreviewTask {
  type: ArtifactType;
  title: string;
  purpose: 'viewer' | 'thumbnail';
  bytes: Uint8Array;
  src: string;
  slides?: { name: string; bytes: Uint8Array }[];
}
export type ContentOf<T extends ArtifactType> = Extract<ArtifactContent, { type: T }>;
export type Block = ContentOf<'page'>['blocks'][number];
