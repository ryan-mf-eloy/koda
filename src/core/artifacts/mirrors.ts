import { isId } from '@koda/contracts/ids';
import { BlobIdSchema } from '@koda/contracts/entities/storage';
import { KodaError } from '../kernel';
import { classify, safeName } from './file-types';
import type { ArtifactDeps, ArtifactMirror, MirrorArtifact } from './ports';
import { changed, type Catalog, type Row, type Version } from './rows';
import { enforceCap, ownerId, remember } from './versions';
import { forbidden } from './paths';

function validSize(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}

function sameMirror(row: Row, page: ArtifactMirror) {
  return (
    row.host_id === page.hostId &&
    row.mirror_session_id === page.mirrorSessionId &&
    row.agent_id === page.agentId
  );
}
function validFile(file: MirrorArtifact) {
  return validSize(file.sizeBytes) && validSize(file.version) && file.version > 0;
}
export function mirrors(deps: ArtifactDeps, db: Catalog) {
  function prepare(page: ArtifactMirror, file: MirrorArtifact) {
    const before = db.optional(file.id);
    if (before && !sameMirror(before, page)) forbidden();
    if (
      !isId('art', file.id) ||
      !isId('agt', page.agentId) ||
      !safeName(file.title) ||
      !BlobIdSchema.safeParse(file.blobId).success
    )
      forbidden();
    if (!validFile(file)) forbidden();
    const type = classify(file.title, file.mime);
    if (!type) forbidden();
    const now = deps.clock.now();
    const row: Row = {
      ...type,
      id: file.id,
      agent_id: page.agentId,
      title: file.title,
      path: `remote/${page.hostId}/${file.id}`,
      summary: '',
      search_text: '',
      size_bytes: file.sizeBytes,
      content_hash: file.blobId.slice(4),
      file_key: null,
      mtime_ms: now,
      current_version: file.version,
      origin_kind: 'conversation',
      origin_id: page.conversationId,
      origin_label: page.label.slice(0, 512),
      run_id: null,
      transparent: null,
      state: 'present',
      state_changed_at: now,
      created_at: before?.created_at ?? now,
      updated_at: now,
      registered_root: null,
      registered_root_key: null,
      registered_proof: null,
      pending_version_until: null,
      host_id: page.hostId,
      mirror_session_id: page.mirrorSessionId,
    };
    return { before, row, remote: file.blobId };
  }
  function mirror(page: ArtifactMirror) {
    let entries;
    try {
      if (
        !isId('hst', page.hostId) ||
        !isId('ses', page.mirrorSessionId) ||
        !isId('cnv', page.conversationId)
      )
        forbidden();
      if (new Set(page.files.map((item) => item.id)).size !== page.files.length) forbidden();
      entries = page.files.map((file) => prepare(page, file));
    } catch (error) {
      deps.hosts?.detach(page.hostId, page.mirrorSessionId);
      throw error;
    }
    const pruned = new Set<string>();
    deps.db.write((tx) => {
      for (const { before, row, remote } of entries) {
        if (before && row.current_version <= before.current_version) continue;
        db.save(row);
        remember(
          deps,
          db,
          tx,
          row,
          {
            artifact_id: row.id,
            version: row.current_version,
            blob_id: null,
            remote_blob_id: remote,
            size_bytes: row.size_bytes,
            content_hash: row.content_hash,
            author: 'agent',
            run_id: null,
            created_at: row.updated_at,
          },
          pruned,
        );
        if (!before) enforceCap(deps, db, tx, row);
        changed(deps, tx, row, before ? { author: 'agent' } : 'created');
      }
    });
    for (const id of pruned)
      void deps.blobs.dropPrunedVersion(id).catch(() => deps.logger.warn('artifact prune failed'));
  }

  async function fetch(row: Row, version: Version, check: () => void) {
    if (!row.host_id || version.blob_id) return version;
    const remote = version.remote_blob_id;
    if (!remote || !row.mirror_session_id || !deps.hosts) throw new KodaError('host.offline');
    const lease = deps.accounting.reserveWorkspace(version.size_bytes, 'artifact');
    try {
      const stream = await deps.hosts.read(row.host_id, row.mirror_session_id, remote);
      await deps.blobs.put(
        stream,
        { kind: 'artifact_version', id: ownerId(row.id, version.version) },
        {
          maxBytes: version.size_bytes,
          expectedId: remote,
          bind(tx, id, size) {
            check();
            if (size !== version.size_bytes || id !== 'blb_' + version.content_hash) forbidden();
            const updated = tx.conn
              .prepare(
                `update artifact_versions set blob_id=? where artifact_id=? and version=?
         and blob_id is null and remote_blob_id=?`,
              )
              .run(id, row.id, version.version, remote);
            if (!updated.changes) throw new KodaError('db.conflict');
            deps.feed.append(tx, [{ topic: 'artifacts', entityId: row.agent_id, op: 'upsert' }]);
          },
        },
      );
      return db.version(row, version.version);
    } finally {
      lease.release();
    }
  }
  return { mirror, fetch };
}
