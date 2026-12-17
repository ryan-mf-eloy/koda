import { mkdtempSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';

export function clearRuntimeInstalls(conn: Database.Database) {
  const present = conn.prepare("select 1 from sqlite_schema where type='table' and name=?");
  for (const name of [
    'mcp_runtimes',
    'mcp_runtime_failures',
    'runtime_installs',
    'skill_materializations',
    'skill_external_edits',
    'cli_attachment_copies',
  ]) {
    if (present.get(name)) conn.prepare('delete from ' + name).run();
  }
}

/** A crash during sanitation must not publish an executable path to the backup list. */
export function backupCopy(source: Database.Database, path: string) {
  const temp = mkdtempSync(join(dirname(path), '.staging-'));
  const file = join(temp, 'copy');
  try {
    source.prepare('VACUUM INTO ?').run(file);
    const copy = new Database(file, { fileMustExist: true });
    try {
      copy.pragma('trusted_schema=OFF');
      copy.pragma('journal_mode=DELETE');
      copy.pragma('secure_delete=ON');
      copy.transaction(() => clearRuntimeInstalls(copy))();
    } finally {
      copy.close();
    }
    renameSync(file, path);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
