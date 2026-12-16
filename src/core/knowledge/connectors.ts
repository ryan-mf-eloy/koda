import {
  KnowledgeBrandSchema,
  KnowledgeSourceSchema,
  type KnowledgeBrand,
} from '@koda/contracts/entities/knowledge';
import * as z from 'zod';
import { KodaError, type Clock } from '../kernel';
import type { ConnectorAccount, ConnectorFile, Picked } from './source-ports';

export function connectors(accounts: () => readonly ConnectorAccount[]) {
  function tile(brand: KnowledgeBrand) {
    const all = accounts().filter((a) => a.brand === brand);
    const pages = brand === 'notion' || brand === 'confluence';
    const mode = pages
      ? all.some((a) => a.mode === 'api' || a.fetchAvailable === false)
        ? 'api'
        : 'mcp'
      : 'native';
    const usable = all.filter((a) => a.mode === mode && !a.needs && a.fetchAvailable !== false);
    const needs =
      all.find((a) => a.needs)?.needs ??
      (mode === 'api'
        ? 'api-credential'
        : brand === 'onedrive' || brand === 'sharepoint'
          ? 'byo-app'
          : 'connect');
    return KnowledgeSourceSchema.parse({
      brand,
      mode,
      connected: usable.length > 0,
      accountIds: usable.map((a) => a.id),
      ...(usable.length ? {} : { needs }),
    });
  }
  return {
    sources: () => KnowledgeBrandSchema.options.map(tile),
    require(brand: KnowledgeBrand, id: string) {
      const info = tile(brand);
      if (info.needs)
        throw new KodaError('knowledge.source_unavailable', { params: { needs: info.needs } });
      const a = accounts().find(
        (v) =>
          v.brand === brand &&
          v.id === id &&
          v.mode === info.mode &&
          !v.needs &&
          v.fetchAvailable !== false,
      );
      if (!a) throw new KodaError('integrations.not_connected');
      return a;
    },
  };
}
const File = z.strictObject({
  externalId: z.string().min(1).max(4096),
  name: z.string().max(512),
  mime: z.string().max(256),
  url: z.string().max(8192).optional(),
});
const Delta = z.strictObject({
  files: z.array(File).max(10000),
  removed: z.array(File.shape.externalId).max(10000).optional(),
  cursor: z.string().max(8192).optional(),
});
const Payload = z.strictObject({
  bytes: z.instanceof(Uint8Array).refine((b) => b.length <= 100_000_000),
  url: File.shape.url,
  children: z.array(File).max(2000).optional(),
});
function output(file: ConnectorFile) {
  switch (file.mime) {
    case 'application/vnd.google-apps.document':
      return 'text/html';
    case 'application/vnd.google-apps.spreadsheet':
      return 'text/csv';
    case 'application/vnd.google-apps.presentation':
      return 'text/plain';
    default:
      return file.mime;
  }
}
export function throttle(clock: Clock) {
  const next = new Map<string, number>();
  return async (id: string, signal: AbortSignal) => {
    signal.throwIfAborted();
    const at = Math.max(clock.now(), next.get(id) ?? 0);
    next.set(id, at + 334);
    if (at > clock.now())
      await new Promise<void>((resolve, reject) => {
        const stop = clock.setTimer(at - clock.now(), () => {
          signal.removeEventListener('abort', abort);
          resolve();
        });
        function abort() {
          stop();
          reject(new KodaError('rpc.cancelled'));
        }
        signal.addEventListener('abort', abort, { once: true });
      });
  };
}
async function listing(
  account: ConnectorAccount,
  selection: Picked[],
  cursor: string | undefined,
  signal: AbortSignal,
) {
  if (account.changes) {
    const delta = Delta.parse(await account.changes(selection, cursor, signal));
    // Removals only describe a delta within the same selection.
    return { ...delta, removed: cursor === undefined ? undefined : delta.removed };
  }
  const mime = account.brand === 'confluence' ? 'text/html' : 'text/markdown';
  return { files: selection.map((p) => ({ ...p, mime })), removed: undefined, cursor: undefined };
}

export async function readConnector(
  account: ConnectorAccount,
  selection: Picked[],
  cursor: string | undefined,
  signal: AbortSignal,
  wait: ReturnType<typeof throttle>,
) {
  const batch = await listing(account, selection, cursor, signal);
  const queue: ConnectorFile[] = batch.files;
  const docs = [];
  const visited = new Set<string>();
  let bytes = 0;
  let truncated = false;
  for (let i = 0; i < queue.length; i++) {
    const file = queue[i]!;
    if (visited.has(file.externalId)) continue;
    if (visited.size >= 2000) {
      truncated = true;
      break;
    }
    visited.add(file.externalId);
    signal.throwIfAborted();
    if (account.mode === 'mcp') await wait(account.id, signal);
    const mime = output(file);
    const data = Payload.parse(await account.fetchFile(file.externalId, mime, signal));
    bytes += data.bytes.length;
    if (bytes > 2_000_000_000) {
      truncated = true;
      break;
    }
    docs.push({
      externalId: file.externalId,
      title: file.name,
      url: data.url ?? file.url,
      mime,
      bytes: data.bytes,
    });
    if (data.children) {
      if (queue.length + data.children.length > 10000) truncated = true;
      queue.push(...data.children.slice(0, 10000 - queue.length));
    }
  }
  return { docs, removed: batch.removed, cursor: batch.cursor, truncated };
}
