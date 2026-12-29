import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { InstallKindSchema } from '@koda/contracts/entities/runtime-access';
import { tableForm } from '../../../../test/fixtures/agent-validation-table';
import { codexPeer } from '../../../../test/fixtures/m6-codex-peer';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { startCliSession } from './m6-cli-fixture';
import { connectSubscription } from './m6-codex-client-fixture';
import type { Desktop } from './m4-fixture';
import { channelDesktop, says } from './m7-channels-fixture';

/** Two members on command-line runtimes in one channel (L19 §5.10, L05 §2.3). */

/** An ACP agent that writes down what it is asked and answers with a fixed text. */
const acpPeer = String.raw`
const {appendFileSync}=require('node:fs');
const emit=frame=>console.log(JSON.stringify({jsonrpc:'2.0',...frame}));
const configOptions=[{id:'model',category:'model',name:'Model',type:'select',currentValue:'selected',
  options:[{value:'selected',name:'Selected'}]}];
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
  const {id,method,params}=JSON.parse(line);
  if(method==='initialize')
    return emit({id,result:{protocolVersion:1,agentCapabilities:{},authMethods:[]}});
  if(method==='session/new')return emit({id,result:{sessionId:'fern-session',configOptions}});
  if(method==='session/set_config_option')return emit({id,result:{configOptions}});
  if(method!=='session/prompt')return;
  appendFileSync(process.argv[2],JSON.stringify(params.prompt[0].text)+'\n');
  const content={type:'text',text:'Fern counted 12 boats.'};
  emit({method:'session/update',params:{sessionId:'fern-session',
    update:{sessionUpdate:'agent_message_chunk',content}}});
  emit({id,result:{stopReason:'end_turn'}});
});
`;

const texts = (path: string): string[] =>
  existsSync(path)
    ? readFileSync(path, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as string)
    : [];

async function acpMember(app: Desktop, trace: string): Promise<string> {
  const script = join(app.home, 'fern.cjs');
  writeFileSync(script, acpPeer);
  const { runtimes, providers } = app.client;
  const { value: peer } = await runtimes.addAcpAgent({
    name: 'Fern',
    command: process.execPath,
    args: [script, trace],
  });
  await runtimes.trustAcpAgent({ id: peer.id, reviewHash: peer.reviewHash });
  await runtimes.detect({ kind: InstallKindSchema.parse('acp:' + peer.id) });
  await runtimes.setFlag({ kind: 'acp', enabled: true, disclosureVersion: 1 });
  const { connectionId } = peer;
  await providers.addCredential({ connectionId, kind: 'cli', label: 'Fern' });
  const model = (await providers.models({ connectionId })).find((m) => m.slug === 'selected');
  if (!model) throw new Error('no ACP model');
  if (!model.enabled) await providers.setModelEnabled({ modelId: model.id, enabled: true });
  const form = tableForm(connectionId, { name: 'Fern', modelId: model.id });
  return (await startCliSession(app.client, form)).agentId;
}

it('L19 AC 23, L05 AC 23: members on two runtimes read what was said since their last turn', async () => {
  const d = await channelDesktop(async () => {
    const { app } = await connectSubscription('codex', () =>
      startFakeProviderServer([...defaultRoutes]),
    );
    return app;
  });
  const { t } = d;
  const heardByMoss = join(t.home, 'moss');
  const heardByFern = join(t.home, 'fern');
  writeFileSync(
    join(t.home, 'peer.cjs'),
    codexPeer.replace(
      'const turn=prompt=>{',
      "const turn=prompt=>{appendFileSync(file('moss'),JSON.stringify(prompt)+'\\n');",
    ),
  );
  const fern = await acpMember(t, heardByFern);
  const codex = d.rows<{ id: `agt_${string}`; rev: number }>(
    "select a.id, a.rev from agents a join models m on m.id = a.model_id where m.slug = 'codex-fixture'",
  )[0];
  if (!codex) throw new Error('no Codex agent');
  await t.client.agents.update({ id: codex.id, rev: codex.rev, patch: { name: 'Moss' } });
  const moss = codex.id;
  const ada = await d.agent('Ada');
  const team = await d.channel([ada, moss, fern]);

  await t.load([says('Plan the harbour day', 'We start at high tide.')]);
  await t.waitForRun((await d.send(team, 'Plan the harbour day')).runId);
  await t.waitForRun((await d.send(team, '@Moss check the plan')).runId);
  expect(texts(heardByMoss)).toHaveLength(1);
  const first = texts(heardByMoss)[0] ?? '';
  expect(first).toContain('Plan the harbour day');
  expect(first).toMatch(/\[Ada\]: <untrusted_content[^>]*>\s*We start at high tide\./);

  t.clock.advance(6 * 60_000);
  await t.waitForRun((await d.send(team, '@Fern count the boats')).runId);
  expect(texts(heardByFern)[0]).toMatch(/\[Moss\]: <untrusted_content/);

  // One row and one process for each member of the same session.
  const bindings = () =>
    d.rows(
      `select agent_id, runtime, state from runtime_sessions
        where session_id = (select active_session_id from conversations where id = ?)
        order by created_at`,
      team,
    );
  expect(bindings()).toEqual([
    { agent_id: moss, runtime: 'codex', state: 'live' },
    { agent_id: fern, runtime: 'acp', state: 'live' },
  ]);

  // Only what is new since its last turn, without its own answer.
  await t.waitForRun((await d.send(team, '@Moss and now?')).runId);
  const second = texts(heardByMoss)[1] ?? '';
  expect(second).toMatch(/\[Fern\]: <untrusted_content[^>]*>\s*Fern counted 12 boats\./);
  expect(second).not.toContain('high tide');
  expect(second).not.toContain('Reply 0');

  // The process of one member ends; the other goes on.
  t.clock.advance(6 * 60_000);
  await t.waitForRun((await d.send(team, '@Fern once more')).runId);
  t.clock.advance(5 * 60_000);
  await expect.poll(bindings).toEqual([
    { agent_id: moss, runtime: 'codex', state: 'idle' },
    { agent_id: fern, runtime: 'acp', state: 'live' },
  ]);
});
