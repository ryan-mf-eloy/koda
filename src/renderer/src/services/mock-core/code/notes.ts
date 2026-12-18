import type { DiffNoteView } from '@koda/contracts/entities/code';
import type { MockContext } from '../handlers/types';
import { send } from '../handlers/sessions';
import { fail, result } from '../kernel';
import { change, ok, safePath, type Handlers } from './shared';

function target(ctx: MockContext, scope: string) {
  const code = ctx.state.code;
  if (!scope.startsWith('pr:')) {
    const t = code.tree(scope);
    return { repoId: t.repoId, id: t.id };
  }
  const repoId = code.repo(scope.slice(3, scope.indexOf('#'))).id;
  return { repoId, id: undefined };
}
export function selected(ctx: MockContext, scope: string, ids: string[]) {
  const set = new Set(ids);
  const rows = ctx.state.code.scoped(scope).filter((n) => set.has(n.id));
  if (rows.length !== set.size) fail('rpc.invalid_input');
  return rows;
}
export function sendToTree(ctx: MockContext, id: string, text: string) {
  const c =
    [...ctx.state.conversations.values()].find(
      (c) => c.worktreeId === id && c.kind === 'session' && c.status === 'active',
    ) ?? fail('code.no_session');
  const {
    value: { runId },
  } = send({ conversationId: c.id, text, delivery: 'queue' }, ctx);
  return { sessionId: ctx.sim.sessions.log(c.id).sessionId, runId };
}
export const noteHandlers = {
  'code.listNotes': ({ scope }, ctx) => {
    target(ctx, scope);
    return ctx.state.code.scoped(scope);
  },
  'code.addNote': ({ scope, line, path, body, side }, ctx) => {
    const { repoId, id } = target(ctx, scope);
    const code = ctx.state.code;
    safePath(path);
    if (!body.trim() || code.scoped(scope).length >= 10000) fail('rpc.invalid_input');
    const sha = id ? code.panel(id).commits[0]?.sha : code.pulls.get(scope)?.headSha;
    const n: DiffNoteView = {
      scope,
      line,
      path,
      side,
      body: body.trim(),
      id: ctx.kernel.newId('rvn'),
      author: { kind: 'human', name: ctx.state.profile.name },
      at: ctx.kernel.iso(),
      sentToAgent: false,
      ...(sha ? { commitSha: sha } : {}),
    };
    code.notes.set(n.id, n);
    return result(n, change(ctx, repoId, id));
  },
  'code.deleteNote': ({ id }, ctx) => {
    const code = ctx.state.code,
      n = code.notes.get(id) ?? fail('rpc.invalid_input');
    const t = target(ctx, n.scope);
    code.notes.delete(id);
    return result(ok, change(ctx, t.repoId, t.id));
  },
  'code.sendNotes': ({ scope, noteIds }, ctx) => {
    const { repoId, id } = target(ctx, scope);
    const notes = selected(ctx, scope, noteIds);
    const worktreeId =
      id ??
      ctx.state.code
        .repo(repoId)
        .worktrees.find((t) => t.pullRequestNumber === Number(scope.split('#')[1]))?.id ??
      fail('code.no_session');
    const { sessionId } = sendToTree(
      ctx,
      worktreeId,
      notes.map((n) => n.path + ':' + n.line + '\n' + n.body).join('\n\n'),
    );
    for (const note of notes) note.sentToAgent = true;
    return result({ sessionId }, change(ctx, repoId, id));
  },
} satisfies Handlers;
