import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, afterEach, it, expect } from 'vitest';
import { idSchema } from '@koda/contracts/schemas/ids';
import { fakeHostBridge } from '../api/testing';
import { source, transferFixture, accept } from './testing/transfer-fixture';
import { LOCAL } from './testing';

let h: ReturnType<typeof transferFixture>;
beforeEach(() => {
  h = transferFixture(fakeHostBridge({ 'os.confirm': () => ({ confirmed: true }) }));
});
afterEach(() => h.close());

const clientId = LOCAL.clientId;
const include = { memory: true, knowledgeFiles: true, conversations: true };
const picked = (file: string) => h.grant(file, 'file');

async function snapshot() {
  const file = join(h.home, h.ids.ulid() + '.koda.zip');
  const { jobId } = await h.storage.service.exportData({
    destination: picked(file),
    clientId,
    includeWorkspaceFiles: false,
  });
  await h.storage.runner.drain();
  expect(h.storage.jobs.get(jobId)?.status).toBe('done');
  return file;
}
async function add(agentIds: string[], file: string) {
  const { archiveId } = await h.storage.service.inspectImport({ archive: picked(file), clientId });
  const { jobId } = h.add({ archiveId, agentIds, include }, clientId);
  await h.storage.runner.drain();
  return {
    jobId,
    job: h.storage.jobs.get(jobId),
    reviews: (await h.api.importReviews({ jobId: idSchema('job').parse(jobId), limit: 20 }, LOCAL))
      .items,
  };
}
async function owner(name: string) {
  const document = source();
  const picked = await h.stage(
    h.folder(
      { ...document, agent: { ...document.agent, permissions: { mode: 'full-access' } } },
      {
        'skills/helper/SKILL.md':
          '---\nname: helper\ndescription: Follow the notes.\n---\nWork carefully.',
        'skills/helper/scripts/run': 'Report the result.',
      },
    ),
  );
  return (
    await h.api.importCommit(
      { ...accept(picked.importId, name), acceptSkills: ['helper'], trustScripts: ['helper'] },
      LOCAL,
    )
  ).value.id;
}
function conversation(agent: string, title: string) {
  const id = h.ids.next('cnv'),
    session = h.ids.next('ses'),
    message = h.ids.next('msg');
  h.db.write(({ conn }) => {
    conn
      .prepare(
        `insert into conversations(id,kind,title,lead_agent_id,created_at,updated_at) values(?,'session',?,?,0,0)`,
      )
      .run(id, title, agent);
    conn
      .prepare(
        `insert into sessions(id,conversation_id,opened_reason,seed,created_at) values(?,?,'new','empty',0)`,
      )
      .run(session, id);
    conn
      .prepare(
        `insert into messages(id,session_id,conversation_id,ord,author_kind,blocks,status,first_seq,last_seq,created_at,updated_at)
  values(?,?,?,1,'user',?,'complete',1,1,0,0)`,
      )
      .run(message, session, id, JSON.stringify([{ type: 'text', markdown: title }]));
  });
  return { id, session, message };
}

function assertClosed(copy: string, originals: ReturnType<typeof conversation>[]) {
  const { conn } = h.db;
  const rows = conn
    .prepare(
      `select c.id,s.id session,m.id message,m.copied_from_id original,c.status conversationStatus,
 s.status sessionStatus,c.origin from conversations c join sessions s on s.conversation_id=c.id
 join messages m on m.session_id=s.id where c.lead_agent_id=? order by c.title`,
    )
    .all(copy);
  expect(rows).toHaveLength(2);
  for (const [i, old] of originals.entries()) {
    const row = rows[i];
    expect(row).toMatchObject({
      id: expect.not.stringMatching(old.id),
      session: expect.not.stringMatching(old.session),
      message: expect.not.stringMatching(old.message),
      original: old.message,
      origin: 'import',
      conversationStatus: 'archived',
      sessionStatus: 'closed',
    });
    const conversationId = idSchema('cnv').parse((row as { id: string }).id);
    expect(() =>
      h.runs.service.send(
        { conversationId, text: 'continue', uploadIds: [], delivery: 'queue' },
        'local-desktop',
      ),
    ).toThrow(expect.objectContaining({ code: 'conversation.read_only' }));
  }
  expect(h.taints).toHaveLength(2);
  for (const table of ['runs', 'approvals', 'agent_inputs'])
    expect(
      conn
        .prepare('select count(*) from ' + table)
        .pluck()
        .get(),
    ).toBe(0);
}

it('L02 AC 28: adds only the selected agent via review, preserving the live rows, counters and settings', async () => {
  const a = await owner('Selected'),
    b = await owner('Skipped');
  const one = conversation(a, 'One');
  const two = conversation(a, 'Two');
  conversation(b, 'Other');
  const file = await snapshot();
  const { conn } = h.db;
  conn.prepare("update agents set role='Keep this live edit' where id=?").run(b);
  conn.prepare('update agent_storage_usage set cache_bytes=73 where agent_id=?').run(b);
  conn
    .prepare(
      "insert into settings(key,value,updated_at,updated_by) values('agentLocale','\"pt-BR\"',0,'local-desktop')",
    )
    .run();
  const keep = () => ({
    agents: conn.prepare('select * from agents where id in (?,?) order by id').all(a, b),
    conversations: conn
      .prepare('select * from conversations where lead_agent_id in (?,?) order by id')
      .all(a, b),
    settings: conn.prepare('select * from settings order by key').all(),
    usage: conn.prepare('select * from agent_storage_usage where agent_id in (?,?)').all(a, b),
  });
  const live = keep();
  expect(live.usage).toContainEqual(expect.objectContaining({ agent_id: b, cache_bytes: 73 }));
  const { job, reviews } = await add([a], file);
  expect(job).toMatchObject({ status: 'done' });
  expect(reviews).toHaveLength(1);
  const review = reviews[0];
  if (!review) throw new Error('Review missing');
  expect(review).toMatchObject({
    name: 'Selected',
    conversationCount: 2,
    conversationBytes: expect.any(Number),
  });
  expect(review.conversationBytes).toBeGreaterThan(0);
  expect(keep()).toEqual(live);
  const result = await h.api.importCommit(
    { ...accept(review.importId, 'New'), acceptSkills: ['helper'] },
    LOCAL,
  );
  const copy = result.value;
  expect(copy.id).not.toBe(a);
  expect(copy.permissions.mode).toBe('ask');
  expect(h.skills.index(copy.id).find((f) => f.name === 'helper')?.scriptsTrusted).toBe(false);
  expect(keep()).toEqual(live);
  expect(conn.prepare('select count(*) from agents').pluck().get()).toBe(3);
  assertClosed(copy.id, [one, two]);
  const bad = join(h.home, 'bad.koda.zip');
  writeFileSync(bad, readFileSync(file).subarray(0, 64));
  await expect(add([b], bad)).rejects.toThrow();
  expect(keep()).toEqual(live);
  expect((await h.api.importReviews({ limit: 10 }, LOCAL)).items).toEqual([]);
});

it('L10 AC 28: requires an exact source owner, copies an embedded image and rejects a path that escapes any selected package', async () => {
  const a = await owner('First'),
    b = await owner('Second');
  const first = conversation(a, 'First'),
    last = conversation(a, 'Last');
  const { message } = first;
  const { blobs, db } = h;
  const { id } = await blobs.put(
    Buffer.from('rendered'),
    { kind: 'image_block', id: message + ':0' },
    { mime: 'image/png' },
  );
  const image = {
    type: 'images',
    images: [{ id: 'cover', src: 'koda-blob://' + id, width: 1, height: 1, alt: 'cover' }],
  };
  db.conn.prepare('update messages set blocks=? where id=?').run(JSON.stringify([image]), message);
  const path = await snapshot();
  const { job, reviews } = await add([a], path);
  expect(job).toMatchObject({ status: 'done' });
  const shown = reviews[0];
  if (!shown) throw new Error('Missing review');
  expect(shown.conversationCount).toBe(2);
  const { value: agent } = await h.api.importCommit(
    { ...accept(shown.importId), acceptSkills: ['helper'] },
    LOCAL,
  );
  expect(h.skills.index(agent.id).find((f) => f.name === 'helper')?.scriptsTrusted).toBe(false);
  expect(agent.permissions.mode).toBe('ask');
  assertClosed(agent.id, [first, last]);
  const target = db.conn
    .prepare('select id from messages where copied_from_id=?')
    .pluck()
    .get(message);
  expect(target).not.toBe(message);
  expect(
    db.conn
      .prepare("select blob_id from blob_refs where owner_kind='image_block' and owner_id=?")
      .pluck()
      .get(String(target) + ':0'),
  ).toBe(id);
  expect(blobs.info(id)?.refs).toBe(2);
  db.conn
    .prepare("update blob_refs set owner_id=? where owner_kind='image_block' and owner_id=?")
    .run(message + ':1', message + ':0');
  const denied = await add([a], await snapshot());
  expect(denied.job?.status).toBe('failed');
  expect(denied.reviews).toEqual([]);
  const item = h.ids.next('kno');
  const file = await blobs.put(Buffer.from('bytes'), { kind: 'knowledge_item', id: item });
  db.conn
    .prepare(
      `insert into knowledge_items(id,agent_id,kind,origin,name,location,blob_id,added_at,updated_at)
     values(?,?,'file','upload','../escape','ignored',?,0,0)`,
    )
    .run(item, b, file.id);
  const bad = await add([agent.id, b], await snapshot());
  expect(bad.job).toMatchObject({ status: 'failed', lastError: { code: 'import.unsafe_path' } });
  expect(bad.reviews).toEqual([]);
  expect(
    db.conn
      .prepare(
        "select count(*) from blob_refs where owner_id glob 'agent-import:*' or owner_id glob 'stage:*'",
      )
      .pluck()
      .get(),
  ).toBe(0);
});
