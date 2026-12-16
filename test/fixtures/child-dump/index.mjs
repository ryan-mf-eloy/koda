import { writeFileSync } from 'node:fs';

// Launched only with an explicit, synthetic environment from the process integration test.
writeFileSync('child.json', JSON.stringify({ argv: process.argv.slice(2), env: process.env }), {
  flag: 'wx',
  mode: 0o600,
});
