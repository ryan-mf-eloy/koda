import { readFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { it } from 'vitest';
import { realClock } from '../../kernel';
import { WINDOWS_COMMAND, windowsLine } from '../script';
import { eachLine } from './ask';
import { COMMON } from './shell';
import { tier2 } from './tier2';
import { realWindows } from './testing-real';

const TRACE = 'C:\\koda-tests\\trace.txt';
const T = `function T($w){ [IO.File]::AppendAllText('${TRACE}', [DateTime]::Now.ToString('HH:mm:ss.fff')+' '+$w+[Environment]::NewLine) }
T 'begin'
`;
const traced = (COMMON + tier2(['fs']))
  .replace('$Epoch=', `${T}$Epoch=`)
  .replace('while($line=Read-Text $kodaIn){', 'while($line=Read-Text $kodaIn){ T "got $line"')
  .replace(
    'catch{ Answer @{error=(Word $_);code=0} }',
    'catch{ T "caught $_"; $w=Word $_; T "word $w"; Answer @{error=$w;code=0} }; T "answered"',
  )
  .replace(
    '$now=[IO.Path]::GetPathRoot($path)',
    '$now=[IO.Path]::GetPathRoot($path); T "root $now"',
  )
  .replace(
    '$name=True-Name $now $name',
    'T "name $now $name"; $name=True-Name $now $name; T "true $name"',
  )
  .replace('$to=Target $item\n    if($to)', 'T "item"; $to=Target $item; T "to $to"\n    if($to)');
const wait = (ms: number) => new Promise<void>((done) => realClock.setTimer(ms, done));
const say = (words: string) => console.warn(`[probe] ${words}`);
const trace = () => {
  try {
    return readFileSync(TRACE, 'utf8');
  } catch (error) {
    return String(error);
  }
};

it.runIf(process.env['KODA_PROBE'] === '1')('probe', { timeout: 600_000 }, async () => {
  const host = await realWindows(true);
  const folder = host.folder('probe');
  const asks = [
    { op: 'lstat', path: folder },
    { op: 'lstat', path: `${folder}\\missing` },
    { op: 'realpath', path: folder },
    { op: 'realpath', path: `${folder}\\missing\\b` },
    { op: 'list', path: folder },
  ];
  type Line = { write(text: string): void; lines: string[]; close(): void };
  const overSsh = async (): Promise<Line> => {
    const channel = await host.link.exec(WINDOWS_COMMAND, { class: 'long' });
    const lines: string[] = [];
    channel.stderr.on('data', (part: Buffer) => say(`err ${part.toString().slice(0, 500)}`));
    channel.exited.then((end) => say(`exited ${JSON.stringify(end)}`), String);
    eachLine(channel.stdout, (line) => lines.push(line));
    return { write: (text) => channel.stdin.write(text), lines, close: () => channel.close() };
  };
  const here = (): Promise<Line> => {
    const child = spawn(WINDOWS_COMMAND, { shell: true, stdio: 'pipe' });
    const lines: string[] = [];
    child.stderr.on('data', (part: Buffer) => say(`err ${part.toString().slice(0, 500)}`));
    child.on('exit', (code) => say(`exited ${String(code)}`));
    eachLine(child.stdout, (line) => lines.push(line));
    return Promise.resolve({
      write: (text) => child.stdin.write(text),
      lines,
      close: () => child.kill(),
    });
  };
  for (const [name, open] of [
    ['ssh', overSsh],
    ['here', here],
  ] as const) {
    for (const together of [false, true]) {
      for (const from of [0, 1, 2, 3]) {
        rmSync(TRACE, { force: true });
        const one = await open();
        one.write(windowsLine(traced));
        const some = asks.slice(from);
        if (together) for (const ask of some) one.write(JSON.stringify(ask) + '\n');
        else
          for (const [at, ask] of some.entries()) {
            one.write(JSON.stringify(ask) + '\n');
            for (let n = 0; n < 80 && one.lines.length <= at; n++) await wait(100);
          }
        for (let n = 0; n < 80 && one.lines.length < some.length; n++) await wait(100);
        const answered = `${String(one.lines.length)}/${String(some.length)}`;
        say(`${name} together=${String(together)} from=${String(from)} answers=${answered}`);
        say(one.lines.join(' | ').slice(0, 600));
        if (one.lines.length < some.length) say(trace());
        one.close();
        await wait(500);
      }
    }
  }
  host.close();
});
