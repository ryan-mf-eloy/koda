/**
 * `pnpm catalogue:update` (M2 breakdown §2.6, §6 Q4; L04 §5.3): downloads models.dev, keeps the
 * brands of the catalogue brand map, validates, and writes `resources/catalogue.json.gz`, which is
 * committed. Run by hand, never in CI.
 *
 * Placeholder from the M2 contract freeze: the `catalogue` package owns this script and the three
 * `resources/` files (breakdown §3) and replaces this body. Until then it refuses to run, so the
 * command exists without pretending to produce a snapshot.
 */
process.stderr.write(
  'catalogue:update is not implemented yet: the M2 catalogue package owns scripts/catalogue.ts\n',
);
process.exitCode = 1;
