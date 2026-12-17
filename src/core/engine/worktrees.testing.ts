import type { Db } from '../db';
import type { IdGenerator } from '../kernel';

export function projectFixture({ db, ids }: { db: Db; ids: IdGenerator }) {
  const repo = ids.next('rep');
  const worktreeId = ids.next('wtr');
  db.write((tx) => {
    tx.conn
      .prepare(
        `insert into repos(id,path,name,owner,object_format,default_branch,created_at,updated_at)
     values(?,?,'project','local','sha256','main',0,0)`,
      )
      .run(repo, '/test/' + repo);
    tx.conn
      .prepare(
        `insert into worktrees(id,repo_id,name,path,branch,base_branch,origin_kind,is_primary,state,created_at,updated_at)
     values(?,?,'main',?,'main','main','primary',1,'ready',0,0)`,
      )
      .run(worktreeId, repo, '/test/' + repo);
  });
  return worktreeId;
}
