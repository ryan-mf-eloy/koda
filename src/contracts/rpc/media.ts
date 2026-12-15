import { oc } from '@orpc/contract';
import * as z from 'zod';
import type { ProcedureMeta } from '../procedure-meta';
import { commandInput, commandResult, OkResultSchema } from './feed';

/**
 * Remote images (L03 §3, §5.10): no remote URL is ever loaded by the renderer; a placeholder
 * offers **Load once** (`media.allowOnce`, a token for that one URL, served through
 * `koda-img://proxy/<base64url(url)>?t=<token>`) and **Always load from this host**
 * (`media.addHost`, a host-wide user row of `media_allowlist`). Both are local-only: each widens
 * what the Core fetches.
 */

/** An absolute `http(s)` URL as a block stores it (other schemes fail `net.blocked_scheme`). */
const RemoteUrl = z.string().min(1).max(2_048);

/** `media.allowOnce` — errors: `net.blocked_scheme`, `rpc.invalid_input`. */
export const AllowOnceInputSchema = commandInput({ url: RemoteUrl });
/**
 * The command result every command returns (L00 §4.3): `value.token` is opaque, single URL, valid
 * 10 min (L03 §3); `changeSeq` is the feed head (the token is in memory: nothing is written).
 */
export const AllowOnceOutputSchema = commandResult(
  z.object({ token: z.string().min(16).max(128) }),
);
export const allowOnce = oc.input(AllowOnceInputSchema).output(AllowOnceOutputSchema);

/** `media.addHost` — errors: `rpc.invalid_input`. A lowercase host name (punycode for IDN). */
export const AddHostInputSchema = commandInput({ host: z.string().min(1).max(253) });
export const addHost = oc.input(AddHostInputSchema).output(OkResultSchema);

export const mediaContract = { media: { allowOnce, addHost } };

export type AllowOnceInput = z.infer<typeof AllowOnceInputSchema>;
export type AllowOnceOutput = z.infer<typeof AllowOnceOutputSchema>;
export type AddHostInput = z.infer<typeof AddHostInputSchema>;

const local = {
  kind: 'command',
  access: 'local-only',
  since: '0.4',
  maxInputBytes: 4_096,
} as const;

export const mediaMeta = {
  'media.allowOnce': local,
  'media.addHost': local,
} as const satisfies Record<string, ProcedureMeta>;
