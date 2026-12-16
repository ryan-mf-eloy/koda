import { isAbsolute, join } from 'node:path';
import { mkdir, realpath, rm } from 'node:fs/promises';
import { McpDraftSchema, type McpServerDraft } from '@koda/contracts/entities/mcp';
import { KodaError } from '../../kernel';
import { prepareFields, type ImportedValues } from './fields';
import { type Pins, type Server, serverRecord } from './records';
import { binaryPins, invalid, normalizeLaunch, resolveBinary } from './review';
import type { McpLauncherDeps } from './ports';
import type { RuntimeManager } from './runtime';
import { resolveImage, installPackage } from './packages';
import { sensitive } from './fields';
import { masked } from './views';
import { failed, type Package } from './package-pin';

export interface Deps extends McpLauncherDeps {
  runtime: RuntimeManager;
}
export function sandboxAvailable(d: McpLauncherDeps, sandbox?: boolean) {
  if (sandbox && d.sandbox.status() !== 'active')
    throw new KodaError('mcp.sandbox_unavailable', {
      params: { reason: d.sandbox.reason() ?? 'no_os_sandbox' },
    });
}
export function patchDraft(row: Server, patch: unknown) {
  const { secretUrl: _url, secretArgs, args, headers, env, url: _masked, ...config } = masked(row);
  return McpDraftSchema.parse({
    ...config,
    args: args.map((a, i) => (secretArgs.includes(i) ? { secret: true } : a)),
    headers: headers.map(({ name }) => ({ name })),
    env: env.map(({ key }) => ({ key })),
    ...McpDraftSchema.partial().parse(patch),
  });
}
export async function prepare(
  d: Deps,
  input: McpServerDraft,
  signal: AbortSignal,
  options: { prior?: Server; values?: ImportedValues; source?: string; test?: boolean } = {},
) {
  const prior = options.prior;
  const id = prior?.id ?? d.ids.next('mcp');
  const draft = McpDraftSchema.parse(input);
  const data = join(d.root, 'data', id);
  let pins: Pins = { files: [] };
  let preview: Awaited<ReturnType<typeof installPackage>> | undefined;
  if (draft.transport === 'stdio') {
    if (!draft.launch) invalid();
    const { launch, args } = normalizeLaunch(draft.launch, draft.args ?? []);
    draft.launch = launch;
    draft.args = args;
    if (draft.hostId) {
      if (!d.host) throw new KodaError('mcp.host_kind_unsupported');
      const remote = await d.host.review(draft, signal);
      draft.launch = remote.launch;
      pins = remote.pins;
    } else {
      sandboxAvailable(d, draft.sandbox);
      if (draft.cwd) {
        if (!isAbsolute(draft.cwd)) invalid();
        draft.cwd = await realpath(draft.cwd);
      }
      if (launch.kind === 'binary') {
        const binary = await resolveBinary(launch.command, args, d.env.PATH ?? '');
        draft.launch = { kind: 'binary', command: binary.command };
        draft.args = binary.args;
      } else if (prior && JSON.stringify(launch) === JSON.stringify(prior.config.launch))
        pins = prior.pins;
      else if (launch.kind === 'oci') {
        const image = await resolveImage(d, launch, signal);
        draft.launch = image;
        pins.integrity = image.digest;
      } else {
        preview = await installPackage(d, launch, id, signal, Boolean(draft.runInstallScripts));
        draft.launch = preview.launch;
        pins = { files: [], integrity: preview.integrity, lockHash: preview.lockHash };
      }
    }
  }
  try {
    const fields = await prepareFields(d, draft, options.values, prior?.config);
    const c = fields.config;
    if (c.launch?.kind === 'binary' && !c.hostId) {
      pins = await binaryPins(
        c.launch.command,
        c.args.map((a) => (typeof a === 'string' ? a : { secret: true })),
        c.cwd ?? data,
      );
      if (
        sensitive(c.launch.command, d.redactor) ||
        pins.files.some((f) => sensitive(f.path, d.redactor))
      )
        invalid();
    }
    if (preview && !options.test) pins.lockId = await d.locks.put(preview.lock, id);
    const origins = prior?.config.url === c.url ? prior?.origins : undefined;
    const row = serverRecord(id, fields, pins, origins, options.source ?? prior?.source);
    if (prior) row.origin = prior.origin;
    return { row, preview };
  } catch (e) {
    if (preview) await rm(preview.path, { recursive: true, force: true });
    throw e;
  }
}
export type Preview = Awaited<ReturnType<typeof installPackage>>;
export async function replay(
  d: Deps,
  row: Server,
  pkg: Package,
  signal: AbortSignal,
  preview?: Preview,
) {
  if (preview && !row.config.runInstallScripts) return preview;
  const { lockId, lockHash, integrity } = row.pins;
  if (!lockHash || !integrity) failed();
  const lock = preview?.lock ?? (lockId ? await d.locks.get(lockId) : failed());
  return installPackage(d, pkg, row.id, signal, row.config.runInstallScripts, {
    lock,
    lockHash,
    integrity,
  });
}
export async function ownDirectory(path: string) {
  await mkdir(path, { mode: 0o700, recursive: true });
  if ((await realpath(path)) !== path) invalid();
  return path;
}
