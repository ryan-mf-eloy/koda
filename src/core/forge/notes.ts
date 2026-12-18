import * as z from 'zod';
import { InlineCommentShape } from '@koda/contracts/entities/code';
import type { KodaInputs } from '@koda/contracts/rpc';
import { savePull } from './cache';
import type { Client } from './client';
import { fail, id, oid, parse, row, rows, segment, text, type Row } from './protocol';
import { rawPull, present, branches } from './pulls';
import { comment, timeline } from './reviews';
import { files, context } from './diff';
import { readReview, reviewedFiles, type ReviewRevision } from './revisions';
type Code = KodaInputs['code'];
const inline = z.object(InlineCommentShape);
type Note = z.infer<typeof inline>;
function position(c: Client, v: Row, note: Note) {
  const { path, line, body, side } = note;
  const left = side === 'old';
  if (c.gh)
    return { body, path, line, side: left ? 'LEFT' : 'RIGHT', commit_id: branches(c, v).headSha };
  if (c.bb) return { content: { raw: body }, inline: { path, [left ? 'from' : 'to']: line } };
  const refs = row(v.diff_refs);
  if (refs.head_sha !== v.sha) fail('forge.head_changed');
  return {
    body,
    position: {
      position_type: 'text',
      base_sha: oid(c.t, refs.base_sha),
      start_sha: oid(c.t, refs.start_sha),
      head_sha: oid(c.t, refs.head_sha),
      old_path: path,
      new_path: path,
      [left ? 'old_line' : 'new_line']: line,
    },
  };
}
async function post(c: Client, n: number, v: Row, note: Note) {
  const path = c.pulls + '/' + n + (c.gl ? '/discussions' : '/comments');
  const payload = position(c, v, note);
  const pending = c.receipts.pending(path, 'POST', payload);
  if (typeof pending === 'number') {
    const selected = (await timeline(c, n)).items.filter(
      (r) =>
        r.path === note.path &&
        r.side === note.side &&
        r.line === note.line &&
        r.body === note.body &&
        r.author.name === c.t.handle &&
        Date.parse(r.at) >= Math.floor(pending / 1000) * 1000,
    );
    if (selected.length !== 1) fail();
    c.receipts.confirm(path, 'POST', payload);
    return selected[0] ?? fail();
  }
  const response = row(await c.write(path, payload));
  const result = c.gl
    ? comment(rows(response.notes)[0] ?? fail(), id(response.id))
    : comment(response);
  if (
    result.body !== note.body ||
    result.path !== note.path ||
    result.line !== note.line ||
    result.side !== note.side
  )
    fail('forge.line_outdated');
  return result;
}
export async function inlineNote(c: Client, i: Code['addReviewComment']) {
  const { raw: v, revision } = await readReview(c, i.number);
  context(await reviewedFiles(c, i.number, revision), i);
  return post(c, i.number, v, i);
}
export async function thread(
  c: Client,
  i: Code['resolveThread'] | Code['replyThread'],
  expectedRoot?: string,
) {
  const path = c.pulls + '/' + i.number;
  const item =
    (await timeline(c, i.number)).items.find((r) => r.threadId === i.threadId) ??
    fail('forge.not_found');
  if (expectedRoot && item.id !== expectedRoot) fail('forge.not_found');
  const root = segment(item.id);
  const discussion = path + '/discussions/' + segment(i.threadId);
  if ('body' in i) {
    const result = await c.write(
      c.gl
        ? discussion + '/notes'
        : c.bb
          ? path + '/comments'
          : path + '/comments/' + root + '/replies',
      c.bb ? { content: { raw: i.body }, parent: { id: Number(root) } } : { body: i.body },
    );
    return comment(row(result), i.threadId);
  }
  if (c.gh) {
    const verb = i.resolved ? 'resolveReviewThread' : 'unresolveReviewThread';
    const data = await c.graph(
      'mutation($id:ID!){' + verb + '(input:{threadId:$id}){thread{isResolved}}}',
      { id: i.threadId.split(':')[0] },
    );
    if (row(row(data[verb]).thread).isResolved !== i.resolved) fail();
  } else if (c.gl) {
    const response = row(await c.write(discussion, { resolved: i.resolved }, 'PUT'));
    if (rows(response.notes)[0]?.resolved !== i.resolved) fail();
  } else
    await c.write(
      path + '/comments/' + root + '/resolve',
      undefined,
      i.resolved ? 'POST' : 'DELETE',
    );
  return { ...item, resolved: i.resolved };
}
const noteSchema = inline.extend({
  id: z.string(),
  commit_sha: z.string().nullable(),
  author_kind: z.literal('human'),
});
export async function submit(
  c: Client,
  i: Code['submitReview'],
  expected?: ReviewRevision | string,
) {
  const n = i.number,
    path = c.pulls + '/' + n;
  const { raw: v, revision } = await readReview(c, n, expected);
  const p = present(c, v);
  const author = row(v.user ?? v.author);
  if (
    i.action === 'approve' &&
    (p.author.name.toLowerCase() === c.t.handle.toLowerCase() ||
      (c.t.userId && id(author.uuid ?? author.id) === c.t.userId))
  )
    fail('forge.cannot_review_own');
  if (c.gl && i.action === 'request-changes') {
    const version = text(row(await c.get('@/api/v4/version')).version);
    const [major, minor] = version.split('.').map(Number);
    if (!(
      major !== undefined &&
      minor !== undefined &&
      (major > 19 || (major === 19 && minor >= 7))
    ))
      fail('forge.action_unsupported');
  }
  const notes = [...new Set(i.notes)].map((key) => {
    const value = c.d.db.conn
      .prepare('select * from review_notes where scope=? and id=? and sent_at is null')
      .get('pr:' + p.repoId + '#' + n, key);
    const note = parse(noteSchema, value);
    if (note.commit_sha && note.commit_sha !== p.headSha) fail('forge.line_outdated');
    return note;
  });
  if (notes.length) {
    const list = await files(c, n);
    for (const note of notes) context(list, note);
  }
  for (const note of notes) {
    await readReview(c, n, revision);
    await post(c, n, v, note);
    c.d.db.write(({ conn }) =>
      conn.prepare('update review_notes set sent_at=? where id=?').run(c.d.clock.now(), note.id),
    );
  }
  if (c.gh) {
    const event = { approve: 'APPROVE', comment: 'COMMENT', 'request-changes': 'REQUEST_CHANGES' }[
      i.action
    ];
    if (i.body || !notes.length || i.action !== 'comment') {
      if (notes.length) await readReview(c, n, revision);
      const result = row(
        await c.write(path + '/reviews', { event, body: i.body, commit_id: p.headSha }),
      );
      if (
        result.state !==
          { approve: 'APPROVED', comment: 'COMMENTED', 'request-changes': 'CHANGES_REQUESTED' }[
            i.action
          ] ||
        result.commit_id !== p.headSha
      )
        fail();
      p.comments.push(comment(result));
    }
  } else {
    if (i.body && !(c.gl && i.action === 'request-changes')) {
      if (notes.length) await readReview(c, n, revision);
      await c.write(
        path + (c.gl ? '/notes' : '/comments'),
        c.gl ? { body: i.body } : { content: { raw: i.body } },
      );
    }
    if (i.action !== 'comment') {
      await readReview(c, n, revision);
      if (c.gl && i.action === 'request-changes') {
        const published = row(
          await c.write(path + '/draft_notes/bulk_publish', {
            ids: [],
            reviewer_state: 'requested_changes',
            note: i.body,
          }),
        );
        if (published.reviewer_state !== 'requested_changes') fail('forge.action_unsupported');
      } else {
        const value = row(
          await c.write(
            path + (i.action === 'approve' ? '/approve' : '/request-changes'),
            c.gl ? { sha: p.headSha } : undefined,
          ),
        );
        if (
          c.bb &&
          (i.action === 'approve' ? value.approved !== true : value.state !== 'changes_requested')
        )
          fail('forge.action_unsupported');
        if (c.gl && !rows(value.approved_by).some((u) => row(u.user).username === c.t.handle))
          fail('forge.action_unsupported');
      }
    }
  }
  const final = await rawPull(c, n);
  if (c.bb && i.action !== 'comment') {
    const author = rows(final.participants ?? []).find(
      (r) =>
        row(r.user).nickname === c.t.handle ||
        (c.t.userId !== undefined && row(r.user).uuid === c.t.userId),
    );
    if (
      !author ||
      (i.action === 'approve' ? author.approved !== true : author.state !== 'changes_requested')
    )
      fail('forge.action_unsupported');
  }
  const result = present(c, final);
  result.comments = p.comments;
  savePull(c, result);
  return result;
}
