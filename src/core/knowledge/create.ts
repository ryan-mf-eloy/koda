import { basename } from 'node:path';
import * as z from 'zod';
import { ReadImagesSchema, type KnowledgeItem } from '@koda/contracts/entities/knowledge';
import type { ContextCaller } from '@koda/contracts/rpc/context-service';
import type { UploadRef } from '@koda/contracts/entities/uploads';
import { publishEvent, type WriteTx } from '../db';
import { KodaError } from '../kernel';
import { address, refOf } from './fetch';
import { checkRoot } from './folder';
import {
  agent,
  local,
  invalidate,
  requireItem,
  view,
  selection as picks,
  type Item,
  type Service,
} from './records';
import { enqueue, payload } from './states';
import { needsReading } from './media';
import { supported } from './convert';
import { connectors } from './connectors';
import { copyRows } from './write';
import type { KnowledgeDeps, KnowledgeModule } from './ports';

const options = z.object({
  readImages: ReadImagesSchema.optional(),
  ocrModelId: z.string().optional(),
  transcribeMedia: z.boolean().optional(),
});
export function reading(
  d: KnowledgeDeps,
  agentId: string,
  input: unknown,
  caller: ContextCaller,
  prior?: Item,
) {
  const o = options.parse(input);
  if (o.readImages === 'model' || o.ocrModelId || o.transcribeMedia) local(caller);
  const mode = o.readImages ?? prior?.read_images ?? 'off',
    model = o.ocrModelId ?? prior?.ocr_model_id ?? null;
  const transcribe = o.transcribeMedia ?? !!prior?.transcribe_media;
  if (mode === 'model' && (!model || !d.vision(model)))
    throw new KodaError('knowledge.ocr_model_invalid');
  if (transcribe && !d.voicePaths(agentId).transcription) throw new KodaError('voice.unavailable');
  return { mode, model: mode === 'model' ? model : null, transcribe };
}
interface Source {
  kind: Item['kind'];
  origin: Item['origin'];
  name: string;
  location: string;
  brand?: Item['source_brand'];
  account?: string | null | undefined;
  selection?: string | null;
  blob?: string | null;
  size?: number | null;
  untrusted?: boolean;
  media?: ReturnType<typeof reading>;
}
function create(d: KnowledgeDeps, tx: WriteTx, agentId: string, s: Source) {
  agent(d, agentId);
  if (
    Number(
      tx.conn.prepare('SELECT count(*) FROM knowledge_items WHERE agent_id=?').pluck().get(agentId),
    ) >= 200
  )
    throw new KodaError('knowledge.limit_reached');
  const id = d.ids.next('kno'),
    now = d.clock.now();
  if (s.blob && s.size) d.quota.applyDelta(tx, agentId, { knowledge: s.size });
  tx.conn
    .prepare(
      `INSERT INTO knowledge_items(id,agent_id,kind,origin,name,location,source_brand,source_account_id,source_selection,blob_id,size_bytes,force_taint,read_images,ocr_model_id,transcribe_media,added_at,updated_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id,
      agentId,
      s.kind,
      s.origin,
      d.redactor.redact(s.name).text.slice(0, 200),
      s.location,
      s.brand ?? null,
      s.account ?? null,
      s.selection ?? null,
      s.blob ?? null,
      s.size ?? null,
      Number(!!s.untrusted),
      s.media?.mode ?? 'off',
      s.media?.model ?? null,
      Number(!!s.media?.transcribe),
      now,
      now,
    );
  const item = requireItem(d, id);
  publishEvent(d, tx, 'knowledge.added', 'system', payload(item));
  return item;
}
function bind(d: KnowledgeDeps, tx: WriteTx, agentId: string, s: Source) {
  const item = create(d, tx, agentId, s);
  enqueue(d, tx, item);
  return item;
}
export function additions(d: KnowledgeDeps) {
  const conn = d.db.conn,
    accounts = connectors(d.accounts);
  function add(agentId: string, source: Source) {
    return d.db.write((tx) => {
      const item = bind(d, tx, agentId, source);
      return { value: view(d, item), changeSeq: invalidate(d, tx, agentId) };
    });
  }
  function link(agentId: string, url: string): Source {
    const location = address(d, url);
    if (
      conn
        .prepare(
          "SELECT 1 FROM knowledge_items WHERE agent_id=? AND origin='url' AND location=? AND status!='deleting'",
        )
        .get(agentId, location)
    )
      throw new KodaError('knowledge.duplicate');
    return { kind: 'link', origin: 'url', location, name: location };
  }
  async function folder(grant: string, caller: ContextCaller) {
    local(caller);
    const picked = d.paths.redeem(grant, caller.clientId);
    if (picked.kind !== 'directory') throw new KodaError('path.grant_invalid');
    return checkRoot(picked.path, d.allowed);
  }
  async function repo(
    input: Pick<Parameters<Service['addRepo']>[0], 'source' | 'ref'>,
    caller: ContextCaller,
  ): Promise<Source> {
    const { source, ref } = input;
    const location =
      'grant' in source ? await folder(source.grant, caller) : address(d, source.url, true);
    return {
      kind: 'repo',
      origin: 'git',
      location,
      name: basename(location) || location,
      selection: JSON.stringify({ ref: refOf(ref) }),
      account: 'accountId' in source ? source.accountId : undefined,
    };
  }
  function upload(file: UploadRef, media: ReturnType<typeof reading>): Source {
    if (file.sizeBytes > 100000000) throw new KodaError('knowledge.too_large');
    if (!supported(file.mime)) throw new KodaError('knowledge.unsupported_type');
    needsReading(file.mime, media.mode, media.transcribe);
    return {
      kind: 'file',
      origin: 'upload',
      name: file.name,
      location: file.name,
      blob: file.blobId,
      size: file.sizeBytes,
      media,
    };
  }
  const prepare: KnowledgeModule['prepare'] = async (items, caller) => {
    const ready: ((tx: WriteTx, agentId: string) => void)[] = [];
    for (const item of items) {
      if (item.kind === 'file' && item.uploadId) {
        const file = d.claims.inspect(caller.principal, item.uploadId);
        const src = upload(file, { mode: 'off', transcribe: false, model: null });
        ready.push((tx, agentId) => {
          const row = bind(d, tx, agentId, src);
          d.claims.claim(tx, caller.principal, file.uploadId, {
            kind: 'knowledge_item',
            id: row.id,
          });
        });
      } else if (item.kind === 'link') {
        const url = address(d, item.location);
        ready.push((tx, agentId) => bind(d, tx, agentId, link(agentId, url)));
      } else if (item.kind === 'folder' && item.grant) {
        const location = await folder(item.grant, caller);
        ready.push((tx, agentId) =>
          bind(d, tx, agentId, {
            kind: 'folder',
            origin: 'local-folder',
            location,
            name: basename(location),
          }),
        );
      } else if (item.kind === 'repo') {
        if (!item.grant) local(caller);
        const source = await repo(
          { source: item.grant ? { grant: item.grant } : { url: item.location } },
          caller,
        );
        ready.push((tx, agentId) => bind(d, tx, agentId, source));
      } else throw new KodaError('rpc.invalid_input');
    }
    return {
      bind(tx, agentId) {
        for (const save of ready) save(tx, agentId);
        if (ready.length) invalidate(d, tx, agentId);
      },
      async dispose() {
        ready.length = 0;
      },
    };
  };
  const commands: Pick<
    Service,
    'addFiles' | 'addLink' | 'addFolder' | 'addRepo' | 'sources' | 'sourceBrowse' | 'connect'
  > = {
    async addFiles(input, caller) {
      const { agentId, uploads } = input;
      const media = reading(d, agentId, input, caller);
      agent(d, agentId);
      await d.quota.ensureMeasured(agentId);
      return d.db.write((tx) => {
        const items: KnowledgeItem[] = [],
          skipped: { uploadId: string; code: 'knowledge.duplicate'; existingId: string }[] = [];
        for (const ref of uploads) {
          const file = d.claims.inspect(caller.principal, ref.uploadId);
          if (file.blobId !== ref.blobId) throw new KodaError('upload.not_found');
          const existing = conn
            .prepare(
              "SELECT id FROM knowledge_items WHERE agent_id=? AND blob_id=? AND status!='deleting'",
            )
            .pluck()
            .get(agentId, file.blobId) as string | undefined;
          if (existing) {
            skipped.push({
              uploadId: file.uploadId,
              existingId: existing,
              code: 'knowledge.duplicate',
            });
            continue;
          }
          const source = upload(file, media);
          d.quota.assertQuota(agentId, file.sizeBytes);
          const row = bind(d, tx, agentId, source);
          d.claims.claim(tx, caller.principal, file.uploadId, {
            kind: 'knowledge_item',
            id: row.id,
          });
          items.push(view(d, row));
        }
        return { value: { items, skipped }, changeSeq: invalidate(d, tx, agentId) };
      });
    },
    async addLink({ agentId, url }) {
      return add(agentId, link(agentId, url));
    },
    async addFolder({ agentId, grant, include = [] }, caller) {
      const location = await folder(grant, caller);
      return add(agentId, {
        kind: 'folder',
        origin: 'local-folder',
        location,
        name: basename(location) || location,
        selection: JSON.stringify({ include }),
      });
    },
    async addRepo(input, caller) {
      return add(input.agentId, await repo(input, caller));
    },
    sources() {
      return accounts.sources();
    },
    async sourceBrowse(input, caller) {
      local(caller);
      return { entries: await accounts.require(input.brand, input.accountId).browse(input) };
    },
    async connect({ agentId, brand, accountId, selection }) {
      accounts.require(brand, accountId);
      const identity = (items: readonly { externalId: string }[]) =>
        JSON.stringify(items.map((item) => item.externalId).sort());
      const key = identity(selection);
      const detached = conn
        .prepare(
          "SELECT * FROM knowledge_items WHERE agent_id=? AND origin='connector' AND source_brand=? AND source_account_id IS NULL AND status!='deleting' ORDER BY added_at,id",
        )
        .all(agentId, brand) as Item[];
      const restore = detached.find((i) => identity(picks(i)) === key);
      if (restore)
        return d.db.write((tx) => {
          // Change tokens and cursors belong to the revoked account.
          tx.conn
            .prepare(
              'UPDATE knowledge_items SET source_account_id=?,source_selection=?,sync_cursor=null WHERE id=?',
            )
            .run(accountId, JSON.stringify(selection), restore.id);
          enqueue(d, tx, restore);
          return {
            value: view(d, requireItem(d, restore.id)),
            changeSeq: invalidate(d, tx, agentId),
          };
        });
      return add(agentId, {
        kind: 'folder',
        origin: 'connector',
        name: selection[0]!.name,
        location: brand,
        brand,
        account: accountId,
        selection: JSON.stringify(selection),
      });
    },
  };
  function importFile(tx: WriteTx, agentId: string, blobId: string, name: string) {
    const info = d.blobs.resolve(blobId);
    if (!info) throw new KodaError('blob.not_found');
    const row = bind(d, tx, agentId, {
      kind: 'file',
      origin: 'upload',
      name,
      location: name,
      blob: blobId,
      size: info.size,
      untrusted: true,
    });
    d.blobs.addRef(tx, blobId, { kind: 'knowledge_item', id: row.id });
    invalidate(d, tx, agentId);
    return row.id;
  }
  function copyItems(tx: WriteTx, from: string, to: string) {
    const items = conn
      .prepare("SELECT * FROM knowledge_items WHERE agent_id=? AND status!='deleting'")
      .all(from) as Item[];
    for (const i of items) {
      const item = create(d, tx, to, {
        kind: i.kind,
        origin: i.origin,
        name: i.name,
        location: i.location,
        account: i.source_account_id,
        brand: i.source_brand,
        selection: i.source_selection,
        blob: i.blob_id,
        size: i.size_bytes,
        untrusted: !!i.force_taint,
        media: { mode: i.read_images, model: i.ocr_model_id, transcribe: !!i.transcribe_media },
      });
      if (i.blob_id) d.blobs.addRef(tx, i.blob_id, { kind: 'knowledge_item', id: item.id });
      if (i.last_synced_at !== null) {
        conn
          .prepare(
            "UPDATE knowledge_items SET status='indexed',doc_count=?,skipped_count=?,last_synced_at=?,next_sync_at=?,sync_cursor=?,etag=?,last_modified=? WHERE id=?",
          )
          .run(
            i.doc_count,
            i.skipped_count,
            i.last_synced_at,
            i.next_sync_at,
            i.sync_cursor,
            i.etag,
            i.last_modified,
            item.id,
          );
        copyRows(d, tx, i, item);
      } else enqueue(d, tx, item);
    }
    if (items.length) invalidate(d, tx, to);
  }
  return { commands, prepare, copyItems, importFile };
}
