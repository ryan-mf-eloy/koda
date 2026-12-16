import { describe, expect, it } from 'vitest';
import { contextDataMeta } from '../context-data-meta';
import { CHUNK_BYTES, UploadRefSchema } from '../entities/uploads';
import { SkillIdSchema } from '../entities/skills';
import { resolveMeta } from '../procedure-meta';
import { memoryContract } from './memory';
import { uploadsContract } from './uploads';
import { knowledgeContract } from './knowledge';
import { agentImportContract } from './agent-import';
import { artifactsContract } from './artifacts';

const ulid = '01JF0000000000000000000000';
const agentId = 'agt_' + ulid;
const uploadId = 'upl_' + ulid;
const blobId = 'blb_' + 'a'.repeat(64);

describe('L01 context data boundary', () => {
  it('distinguishes local-only, input-sensitive and ordinary calls', () => {
    const rows = Object.values(contextDataMeta).map(resolveMeta);
    expect(rows.filter((m) => m.kind === 'query')).toHaveLength(28);
    expect(rows.filter((m) => m.access === 'local-only')).toHaveLength(28);
    expect(rows.filter((m) => m.accessFor !== null)).toHaveLength(3);
    const tag = contextDataMeta['knowledge.addRepo'].accessFor;
    expect(tag({ source: { grant: '0'.repeat(22) } }, undefined, 'local-desktop')).toBe(
      'local-only',
    );
    expect(tag({ source: { url: 'https://example.org/repo' } }, undefined, 'local-desktop')).toBe(
      'remote-with-approval',
    );
    const media = contextDataMeta['knowledge.setMediaReading'].accessFor;
    expect(media({ readImages: 'local' }, undefined, 'local-desktop')).toBe('remote-allowed');
    expect(media({ ocrModelId: 'ocr' }, undefined, 'local-desktop')).toBe('local-only');
  });
  it('bounds chunks by decoded bytes even when two lengths use equally long base64 strings', () => {
    const schema = uploadsContract.append['~orpc'].inputSchema;
    const append = (n: number) =>
      schema?.safeParse({
        uploadId,
        offset: 0,
        bytes: 'AAAA'.repeat(Math.floor(n / 3)) + (['', 'AA==', 'AAA='][n % 3] ?? ''),
      }).success;
    expect(append(CHUNK_BYTES)).toBe(true);
    expect(append(CHUNK_BYTES + 1)).toBe(false);
    expect(append(0)).toBe(false);
  });
  it('requires a receipt even when a caller knows an existing file digest', () => {
    const input = { blobId, name: 'report', mime: 'text/plain', sizeBytes: 23, flags: {} };
    expect(UploadRefSchema.safeParse(input).success).toBe(false);
    expect(UploadRefSchema.safeParse({ ...input, uploadId }).success).toBe(true);
  });
  it('uses bounded pages, strict grants and versioned skill ids', () => {
    expect(memoryContract.list['~orpc'].inputSchema?.parse({})).toMatchObject({
      limit: 50,
      scope: 'both',
      status: 'active',
    });
    expect(
      artifactsContract.list['~orpc'].inputSchema?.safeParse({ agentId, limit: 201 }).success,
    ).toBe(false);
    expect(
      knowledgeContract.addFolder['~orpc'].inputSchema?.safeParse({ agentId, grant: '/tmp' })
        .success,
    ).toBe(false);
    expect(
      agentImportContract.importStage['~orpc'].inputSchema?.safeParse({
        grant: 'x'.repeat(22),
        path: 'a',
      }).success,
    ).toBe(false);
    expect(SkillIdSchema.safeParse('skl_builtin_web-research').success).toBe(true);
    expect(SkillIdSchema.safeParse('skl_builtin_../bad').success).toBe(false);
  });
  it('watches scoped collections without affecting sibling agents', () => {
    expect(contextDataMeta['memory.list'].topics({ agentId })).toEqual([
      'memory:agent:' + agentId,
      'memory:workspace',
    ]);
    expect(contextDataMeta['knowledge.list'].topics({ agentId })).toEqual(['knowledge:' + agentId]);
    expect(contextDataMeta['artifacts.list'].topics({ agentId })).toEqual(['artifacts:' + agentId]);
  });
});
