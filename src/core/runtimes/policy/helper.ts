import { Buffer } from 'node:buffer';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import * as z from 'zod';
import { KodaError, type Clock } from '../../kernel';
import { sendRuntimeRequest, type BridgeEndpoint } from '../../provider-net';
type Streams = { stdin: NodeJS.ReadableStream; stdout: NodeJS.WritableStream };
const failed = () => new KodaError('runtime.hook_unreachable');
const path = z.string().max(4096).refine(isAbsolute);
const port = z
  .string()
  .regex(/^\d{1,5}$/)
  .transform(Number)
  .pipe(z.int().min(1).max(65535));
function options(args: readonly string[]): { endpoint: BridgeEndpoint; tokenFile?: string } {
  const [flag, value, fileFlag, file] = args;
  if (![2, 4].includes(args.length) || (args.length === 4 && fileFlag !== '--token-file'))
    throw failed();
  if (flag !== '--socket' && flag !== '--port') throw failed();
  const endpoint =
    flag === '--socket' ? { socketPath: path.parse(value) } : { port: port.parse(value) };
  return { endpoint, ...(fileFlag ? { tokenFile: path.parse(file) } : {}) };
}
async function privateToken(file: string) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const s = await handle.stat();
    if (
      !s.isFile() ||
      s.nlink !== 1 ||
      s.size > 256 ||
      (process.platform !== 'win32' && ((s.mode & 0o077) !== 0 || s.uid !== process.getuid?.()))
    )
      throw failed();
    const data = Buffer.alloc(257);
    const { bytesRead } = await handle.read(data);
    if (bytesRead !== s.size) throw failed();
    return data.toString('utf8', 0, bytesRead);
  } finally {
    await handle.close();
  }
}
const limit = 1_048_576;
async function* frames(input: NodeJS.ReadableStream, mcp: boolean) {
  let buffer: Buffer = Buffer.alloc(0);
  for await (const chunk of input) {
    buffer = Buffer.concat([buffer, Buffer.from(chunk as Uint8Array)]);
    let index: number;
    while (mcp && (index = buffer.indexOf(10)) !== -1) {
      if (index > limit) throw failed();
      if (index > 0) yield buffer.subarray(0, index);
      buffer = buffer.subarray(index + 1);
    }
    if (buffer.length > limit) throw failed();
  }
  if (buffer.length) yield buffer;
  else if (!mcp) throw failed();
}
const result = z.object({
  hookSpecificOutput: z.object({
    hookEventName: z.literal('PreToolUse'),
    permissionDecision: z.enum(['allow', 'deny', 'ask']),
  }),
});
export async function runRuntimeHelper(
  args: readonly string[],
  streams: Streams,
  env: Readonly<NodeJS.ProcessEnv>,
  random: (n: number) => Buffer,
  clock: Clock,
): Promise<number> {
  const mcp = args[0] === 'mcp';
  try {
    if (mcp || args[0] === 'pre-tool-use') args = args.slice(1);
    const { endpoint, tokenFile } = options(args);
    const token = tokenFile ? await privateToken(tokenFile) : env.KODA_BRIDGE_TOKEN;
    if (!token) throw failed();
    for await (const body of frames(streams.stdin, mcp)) {
      const response = await sendRuntimeRequest(
        { endpoint, token, random, clock },
        mcp ? '/mcp' : '/pre-tool-use',
        body,
      );
      if (mcp && !response.length) continue;
      const value: unknown = JSON.parse(response.toString('utf8'));
      streams.stdout.write(JSON.stringify(mcp ? value : result.parse(value)) + '\n');
    }
    return 0;
  } catch {
    if (mcp) return 1;
    streams.stdout.write(
      JSON.stringify({
        hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny' },
      }) + '\n',
    );
    return 0;
  }
}
