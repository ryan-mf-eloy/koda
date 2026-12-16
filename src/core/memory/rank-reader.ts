import { enableVectors, READER_PRAGMAS } from '../db';
export async function openRankReader(file: string) {
  const { default: Database } = await import('better-sqlite3');
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    for (const pragma of READER_PRAGMAS) db.pragma(pragma);
    enableVectors(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
