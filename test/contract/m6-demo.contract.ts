import { it } from 'vitest';
import { mockTransport } from './transport';
import { demoIssues, demoReviews, demoPipelines } from './m6-demo';

it.each([
  ['L20 AC 12 and L20 AC 13: validate selected comments and guard merge heads', demoReviews],
  ['L20 AC 14 and L20 AC 15: follow failed jobs through logs and explanations', demoPipelines],
  ['L20 AC 4 and L20 AC 12: create a reviewable branch from an issue', demoIssues],
] as const)('L30 AC 2 offline forge. %s', async (_, run) => {
  const backend = await mockTransport('fresh');
  try {
    await run(backend.client);
  } finally {
    await backend.close();
  }
});
