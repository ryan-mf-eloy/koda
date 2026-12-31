import { it } from 'vitest';
import { realClock } from '../../kernel';
import { WINDOWS_COMMAND, windowsLine } from '../script';
import { eachLine } from './ask';
import { COMMON } from './shell';
import { tier2 } from './tier2';
import { realWindows } from './testing-real';

const wait = (ms: number) => new Promise<void>((done) => realClock.setTimer(ms, done));
const say = (words: string) => console.warn(`[probe] ${words}`);

const at = WINDOWS_COMMAND.lastIndexOf(' ') + 1;
const plain = Buffer.from(WINDOWS_COMMAND.slice(at), 'base64').toString('utf16le');
const command = (script: string, more = '') =>
  WINDOWS_COMMAND.slice(0, at).replace('-NonInteractive', `-NonInteractive ${more}`) +
  Buffer.from(script, 'utf16le').toString('base64');
const old = plain.replace(/if\(\[Console\]::IsInputRedirected -and [^]*?\n\}\n/, '');

it.runIf(process.env['KODA_PROBE'] === '1')('probe', { timeout: 600_000 }, async () => {
  const host = await realWindows(true);
  const folder = host.folder('probe');
  const asks = [
    { op: 'lstat', path: folder },
    { op: 'lstat', path: `${folder}\\missing` },
    { op: 'realpath', path: folder },
    { op: 'list', path: folder },
  ];
  say(`differs ${String(old !== plain)} length ${String(WINDOWS_COMMAND.length)}`);
  const facts = `
$i=[Console]::OpenStandardInput(); $f=$i.GetType().GetField('_handle',[Reflection.BindingFlags]'NonPublic,Instance')
[Console]::Out.WriteLine("$($i.GetType().FullName) field=$($null -ne $f) now=$($kodaIn.GetType().FullName) ps=$($PSVersionTable.PSVersion)")
`;
  for (const [name, line] of [
    ['old', command(old)],
    ['new', WINDOWS_COMMAND],
    ['old none', command(old, '-InputFormat None')],
    ['new again', WINDOWS_COMMAND],
  ] as const) {
    const channel = await host.link.exec(line, { class: 'long' });
    const lines: string[] = [];
    channel.stderr.on('data', (part: Buffer) => say(`err ${part.toString().slice(0, 800)}`));
    channel.exited.then((end) => say(`exited ${JSON.stringify(end)}`), String);
    eachLine(channel.stdout, (text) => lines.push(text));
    channel.stdin.write(windowsLine(facts + COMMON + tier2(['fs'])));
    for (let n = 0; n < 200 && lines.length < 1; n++) await wait(100);
    say(`${name}: ${lines.join(' | ')}`);
    for (const [index, ask] of asks.entries()) {
      const start = realClock.monotonic();
      channel.stdin.write(JSON.stringify(ask) + '\n');
      for (let n = 0; n < 60 && lines.length <= index + 1; n++) await wait(100);
      const took = Math.round(realClock.monotonic() - start);
      say(`${name} ask ${String(index)}: ${lines[index + 1] ?? 'no answer'} (${String(took)} ms)`);
      if (lines.length <= index + 1) break;
    }
    channel.stdin.end();
    await wait(1_500);
    channel.close();
  }
  host.close();
});
