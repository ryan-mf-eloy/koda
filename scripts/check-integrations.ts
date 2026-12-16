import { live } from './check-integrations-live.ts';
import {
  baseline,
  checkIntegrations,
  renderIssue,
  snapshotDate,
} from './check-integrations-report.ts';

async function run() {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const kinds = args.filter((a) => a === '--weekly' || a === '--release');
  if (kinds.length > 1 || args.some((a) => !['--weekly', '--release', '--live'].includes(a)))
    throw new Error('usage');
  const network = args.includes('--live');
  const report = await checkIntegrations(network ? live : baseline);
  const issue = renderIssue(report);
  process.stdout.write(
    JSON.stringify(
      {
        mode: kinds[0]?.slice(2) ?? 'manual',
        source: network ? 'network' : 'offline',
        checked: network ? new Date().toISOString() : snapshotDate,
        evidence: 'public metadata only, no authenticated checks',
        ...report,
        issue,
      },
      null,
      2,
    ),
  );
  if (issue) process.exitCode = 1;
}
run().catch(() => {
  console.error('Public check unavailable. Use [--weekly | --release] [--live].');
  process.exitCode = 2;
});
