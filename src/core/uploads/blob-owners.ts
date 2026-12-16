import * as z from 'zod';
import { BlobIdSchema } from '@koda/contracts/entities/storage';
import type { Principal } from '@koda/contracts/principal';
import { KodaError } from '../kernel';
import type { BlobOwnerKind } from '../storage';
import type { UploadStore } from './resources';

export interface BlobVisibility {
  conversation(principal: Principal, conversationId: string): boolean;
  agent(principal: Principal, agentId: string): boolean;
  skill(principal: Principal, skillId: string): boolean;
  template(principal: Principal, templateId: string): boolean;
}

type Gate = keyof BlobVisibility | 'local' | 'receipt' | 'source';
interface Resolver {
  kind: BlobOwnerKind;
  gate: Gate;
  query: string;
}
const audio = `FROM messages m, json_each(m.blocks) b WHERE b.type='object' AND b.value->>'type'='audio'`;
const files = `(f.value->>'path') AS owner_id,f.value->>'blobId' AS blob_id`;

// Each resolver identifies a particular (owner,blob) pair. A live owner id alone cannot
// authorize a different blob, even when a stale ref still points at it.
const resolvers: Resolver[] = [
  {
    kind: 'upload',
    gate: 'receipt',
    query: `SELECT id AS owner_id,blob_id,principal AS scope,expires_at AS visible FROM uploads_pending`,
  },
  {
    kind: 'attachment',
    gate: 'conversation',
    query: `SELECT a.message_id||':'||a.ord AS owner_id,a.blob_id,m.conversation_id AS scope,m.status!='deleted' AS visible FROM message_attachments a JOIN messages m ON m.id=a.message_id`,
  },
  {
    kind: 'audio_block',
    gate: 'conversation',
    query: `SELECT m.id||':'||b.key AS owner_id,b.value->>'blobId' AS blob_id,m.conversation_id AS scope,m.status!='deleted' AS visible ${audio}`,
  },
  {
    kind: 'artifact_version',
    gate: 'agent',
    query: `SELECT v.artifact_id||':'||v.version AS owner_id,v.blob_id,a.agent_id AS scope,a.state!='deleted' AS visible FROM artifact_versions v JOIN artifacts a ON a.id=v.artifact_id`,
  },
  {
    kind: 'knowledge_item',
    gate: 'agent',
    query: `SELECT id AS owner_id,blob_id,agent_id AS scope,status!='deleting' AS visible FROM knowledge_items`,
  },
  {
    kind: 'skill_file',
    gate: 'skill',
    query: `SELECT v.skill_id||':'||v.version||':'||${files},v.skill_id AS scope,s.state='active' AS visible FROM skill_versions v JOIN skills s ON s.id=v.skill_id, json_each(v.files) f WHERE f.type='object'`,
  },
  {
    kind: 'template_skill',
    gate: 'template',
    query: `SELECT s.template_id||':'||s.name||':'||${files},s.template_id AS scope,t.deleted_at IS NULL AS visible FROM agent_template_skills s JOIN agent_templates t ON t.id=s.template_id, json_each(s.files) f WHERE f.type='object'`,
  },
  {
    kind: 'avatar',
    gate: 'local',
    query: `SELECT id AS owner_id,avatar_blob AS blob_id,id AS scope,1 AS visible FROM profile`,
  },
  {
    kind: 'derivative',
    gate: 'source',
    query: `SELECT source_blob_id||':'||kind||':'||params AS owner_id,blob_id,source_blob_id AS scope,1 AS visible FROM blob_derivatives`,
  },
];
const link = z.object({ blob_id: BlobIdSchema, owner_id: z.string().min(1) });
const scope = z.object({ scope: z.string(), visible: z.int() });
const ref = z.object({ owner_kind: z.string(), owner_id: z.string() });
const CHAIN_LIMIT = 8;

export function createOwners(deps: UploadStore, visibility: BlobVisibility) {
  const { db, blobs, clock } = deps;
  const refs = db.conn.prepare('SELECT owner_kind,owner_id FROM blob_refs WHERE blob_id=?');
  const lookups = new Map(
    resolvers.map((r) => [
      String(r.kind),
      {
        gate: r.gate,
        lookup: db.conn.prepare(
          `SELECT scope,visible FROM (${r.query}) WHERE blob_id=? AND owner_id=?`,
        ),
      },
    ]),
  );
  function checkGate(
    principal: Principal,
    gate: Gate,
    row: z.infer<typeof scope>,
    seen: Set<string>,
  ): boolean {
    if (gate === 'source') return permitted(principal, row.scope, seen);
    if (gate === 'receipt')
      return (
        row.visible > clock.now() && (row.scope === principal || principal === 'local-desktop')
      );
    if (principal === 'local-desktop') return true;
    return row.visible === 1 && gate !== 'local' && visibility[gate](principal, row.scope);
  }
  function permitted(principal: Principal, id: string, seen: Set<string>): boolean {
    if (seen.size >= CHAIN_LIMIT || seen.has(id) || blobs.info(id)?.status !== 'ok') return false;
    const chain = new Set(seen).add(id);
    for (const raw of refs.all(id)) {
      const { owner_kind, owner_id } = ref.parse(raw);
      const entry = lookups.get(owner_kind);
      if (!entry) {
        if (principal === 'local-desktop') return true;
        continue;
      }
      const row = scope.safeParse(entry.lookup.get(id, owner_id));
      if (row.success && checkGate(principal, entry.gate, row.data, chain)) return true;
    }
    return false;
  }
  function authorize(principal: Principal, id: string) {
    const info = blobs.info(id);
    if (info?.status !== 'ok') throw new KodaError('blob.not_found');
    if (!permitted(principal, id, new Set())) throw new KodaError('blob.forbidden');
    return info;
  }
  async function reconcile() {
    for (const { kind, query } of resolvers) {
      const lookup = lookups.get(kind)?.lookup;
      if (!lookup) continue;
      const expected = `SELECT e.blob_id,e.owner_id FROM (${query}) e JOIN blobs b ON e.blob_id=b.id`;
      const actual = 'SELECT blob_id,owner_id FROM blob_refs WHERE owner_kind=?';
      const differences = db.conn
        .prepare(
          `SELECT * FROM (${expected} EXCEPT ${actual}) UNION ALL SELECT * FROM (${actual} EXCEPT ${expected})`,
        )
        .all(kind, kind);
      await db.writeBatches(differences, (tx, raw) => {
        const row = link.safeParse(raw);
        if (!row.success) return;
        const { owner_id: id, blob_id } = row.data;
        if (lookup.get(blob_id, id) && blobs.info(blob_id)) blobs.addRef(tx, blob_id, { kind, id });
        else blobs.removeRef(tx, blob_id, { kind, id });
      });
    }
  }
  return { authorize, reconcile };
}
