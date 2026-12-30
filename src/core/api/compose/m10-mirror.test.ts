import { describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { mirrorPair, said } from './m10-mirror-fixture';

/** An agent that works on the Core of a host, seen from the desktop (L24b §4.5, §4.6). */

const pair = mirrorPair(() => startFakeProviderServer([...defaultRoutes]));

describe.skipIf(process.platform === 'win32')('a conversation on a host', () => {
  it('sends the run, lends the key and brings the answer back', async () => {
    const h = await pair();
    await h.load([said('Ahoy')]);
    const conversationId = await h.talk();
    const sent = await h.send(conversationId, 'Who is there?');
    await h.until(() => h.run(sent.runId!)).toMatchObject({ status: 'completed' });
    expect(await h.said(conversationId)).toMatchObject([
      { author: 'user', text: 'Who is there?' },
      { author: 'agent', text: 'Ahoy' },
    ]);
    const { here, there } = h.logs(conversationId);
    expect(here.map(({ type }) => type)).toEqual(there.map(({ type }) => type));
  });
});
