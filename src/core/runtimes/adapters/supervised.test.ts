import { all } from './fixture';
import { afterEach, expect, it } from 'vitest';
import { join } from 'node:path';
import { writeFileSync, existsSync } from 'node:fs';
import { migratedTestDb } from '../../db/testing';
import { createProcesses } from '../../processes';
import { realClock } from '../../kernel';
import { createLocalWorkspace, rootsGuard } from '../../workspace';
import { fixture } from './fixture';
import { createExternalRuntimes } from './index';

function supervised(script: string) {
  const t = migratedTestDb();
  afterEach(() => t.close());
  const f = fixture();
  const root = f.start.cwd;
  const file = join(root, 'peer.cjs');
  writeFileSync(file, script);
  const { spawner } = createProcesses({
    ...t,
    clock: realClock,
    bootId: 'fixture',
    envPolicy: { isAllowedName: (name) => ['HOME', 'COPILOT_CONNECTION_TOKEN'].includes(name) },
  });
  f.start.workspace = createLocalWorkspace({
    clock: realClock,
    guard: rootsGuard({ writeRoots: [root], readRoots: [], denylist: [] }),
    token: () => t.ids.ulid(),
    trashDir: join(root, 'trash'),
    sandbox: 'active',
    spawner: {
      async spawn({ stdin, ...request }) {
        const child = await spawner.spawn({
          ...request,
          stdin: stdin === 'null' ? 'ignore' : 'pipe',
        });
        if (!child.stdout) throw new Error('Missing pipe');
        return {
          ...child,
          pgid: child.pid,
          output: child.stdout,
          write(data) {
            child.stdin?.write(data);
          },
          endInput() {
            child.stdin?.end();
          },
        };
      },
    },
  });
  f.launch.argv = [process.execPath, file];
  f.launch.env = { HOME: root };
  f.deps.clock = realClock;
  const registry = createExternalRuntimes(f.deps);
  return { ...f, registry };
}

it('L05 AC 6, 18, 25, 33 — a supervised child gets a private cwd, stdin and independent diagnostics', async () => {
  const { start, registry, launch } = supervised(`
 if (!process.argv.includes('--no-session-persistence') || process.cwd()===process.env.HOME)process.exit(1);
 process.stderr.write("invalid diagnostic bytes");
 process.stdin.on('data',data=>{
 const frame={type:'result',result:data.toString(),usage:{input_tokens:3}};
 process.stdout.write(JSON.stringify(frame)+'\\n');
 });
 `);
  start.installation = 'claude-cli';
  launch.mediation = 'none';
  try {
    const result = await registry.get('claude-cli').oneShot({
      credentialId: 'credential',
      system: 'title',
      model: start.model,
      prompt: 'short',
      maxOutputTokens: 5,
      signal: start.signal,
    });
    expect(result).toEqual({ text: 'short', usage: { inputTokens: 3 } });
  } finally {
    await registry.close();
  }
});

it.each([false, true])(
  'L05 AC 2, 19, 20, 33 — supervised SDK over authenticated loopback, one-shot %s',
  async (shot) => {
    const { start, turn, registry, launch } = supervised(String.raw`
 const net=require('node:net');
 const server=net.createServer(socket=>{
 let data='',sessionId;
 const reply=payload=>{
 const body=JSON.stringify({jsonrpc:'2.0',...payload});
 socket.write('Content-Length: '+Buffer.byteLength(body)+'\r\n\r\n'+body);
 };
 socket.on('data',chunk=>{
 data+=chunk.toString();
 for(;;){
 const split=data.indexOf('\r\n\r\n');
 if(split<0)return;
 const end=split+4+Number(data.match(/Content-Length: (\d+)/i)[1]);
 if(data.length<end)return;
 const {id,method,params}=JSON.parse(data.slice(split+4,end));data=data.slice(end);
 if(method==='connect'){
 if(!params.token||!process.argv.includes('--headless')||process.argv.includes(params.token))process.exit(1);
 reply({id,result:{protocolVersion:4}});
 }else if(method==='session.create'){
 sessionId=params.sessionId;
 const once=process.cwd()!==process.env.HOME;
 if(Object.keys(params.mcp.servers).join()!==(once?'':'koda')||params.enableConfigDiscovery!==false)process.exit(2);
 if(once&&params.tools.availableTools.length)process.exit(3);
 reply({id,result:{sessionId}});
 }else if(method==='session.send'){
 reply({id,result:{messageId:'m'}});
 for(const event of [{type:'assistant.message_delta',data:{deltaContent:'hello'}},{type:'session.idle',data:{}}])reply({method:'session.event',params:{sessionId,event}});
 }else if(method==='session.delete'){
 require('node:fs').writeFileSync(require('node:path').join(process.env.HOME,'removed'),'ok');
 reply({id,result:{success:true}});
 }else if(id!==undefined)reply({id,result:{success:true}});
 }
 });
 });
 server.listen(0,'127.0.0.1',()=>console.log('listening on port '+server.address().port));
 `);
    launch.helper = { command: 'koda-hook', args: ['--socket', 'bridge.sock'] };
    start.installation = 'copilot';
    const rt = registry.get('copilot');
    try {
      if (shot) {
        const result = await rt.oneShot({
          credentialId: 'credential',
          system: 'title',
          model: start.model,
          prompt: 'short',
          maxOutputTokens: 5,
          signal: start.signal,
        });
        expect(result.text).toBe('hello');
        expect(existsSync(join(start.cwd, 'removed'))).toBe(true);
        return;
      }
      const h = await rt.start(start);
      await rt.send(h, turn);
      expect(await all(rt.events(h))).toMatchObject([
        { type: 'turn.started' },
        { type: 'text.delta', text: 'hello' },
        { type: 'turn.completed', stopReason: 'end' },
      ]);
    } finally {
      await registry.close();
    }
  },
);
