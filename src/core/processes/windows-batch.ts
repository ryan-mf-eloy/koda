import { win32 } from 'node:path';

const flags = ['/d', '/v:on', '/s', '/c'];
const name = (index: number) => 'KODA_ARG_' + index;

function argumentsFor(count: number) {
  const delayed = Array.from({ length: count }, (_, i) => '"!' + name(i) + '!"');
  // /s strips one outer pair. The inner quotes must reach cmd.exe unchanged.
  return [...flags, '"' + delayed.join(' ') + '"'];
}

export function batchInvocation(file: string, values: readonly string[]) {
  const fields = [file, ...values];
  const env = Object.fromEntries(fields.map((value, i) => [name(i), value]));
  return { env, args: argumentsFor(fields.length) };
}

interface Launch {
  command: string;
  args: readonly string[];
  env: Readonly<Record<string, string>>;
}

/** Only the fixed template may bypass Node's normal escaping. */
export function isBatchInvocation({ command, args, env }: Launch) {
  if (!win32.isAbsolute(command) || win32.basename(command).toLowerCase() !== 'cmd.exe')
    return false;
  const file = env[name(0)];
  if (!file || !win32.isAbsolute(file) || !/\.(bat|cmd)$/i.test(file)) return false;
  const count = Object.keys(env).filter((key) => /^KODA_ARG_[0-9]+$/.test(key)).length;
  const expected = argumentsFor(count);
  return (
    args.length === expected.length &&
    expected.every((v, i) => args[i] === v) &&
    Array.from({ length: count }, (_, i) => Object.hasOwn(env, name(i))).every(Boolean)
  );
}
