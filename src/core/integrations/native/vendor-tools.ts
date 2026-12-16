import * as z from 'zod';
import { identifier, label } from './identity';
import { operation, created, slug } from './operation';
import { driveId, browse as driveBrowse } from './drive';
import { dropboxId, browse as dropboxBrowse } from './dropbox';
import { KodaError } from '../../kernel';
const named = z.object({ id: identifier, name: label });
const listing = z.array(
  z.object({ externalId: z.string(), name: z.string(), kind: z.enum(['file', 'folder']) }),
);
const text = z.string().max(100_000);
const boundary = 'koda-multipart-drive-upload';
const name = label.refine((v) => !v.includes('/'));
export const trelloTools = {
  list_boards: operation(
    z.strictObject({}),
    z.array(named),
    async (c) => (await c.json('/1/members/me/boards')).data,
  ),
  create_card: operation(
    z.strictObject({ idList: slug, name: label }),
    named,
    async (c, a) => (await c.json('/1/cards?' + new URLSearchParams(a), { method: 'POST' })).data,
    (d) => d.id,
  ),
};
export const driveTools = {
  list_folder: operation(z.strictObject({ parent: driveId.optional() }), listing, (c, a) =>
    driveBrowse(c, a.parent),
  ),
  upload_file: operation(
    z.strictObject({ name, text, parent: driveId.optional() }),
    created,
    async (c, a) => {
      if (a.text.includes(boundary) || a.name.includes(boundary))
        throw new KodaError('tool.invalid_input');
      const metadata = { name: a.name, ...(a.parent ? { parents: [a.parent] } : {}) };
      const body = [
        '--' + boundary,
        'Content-Type: application/json; charset=UTF-8',
        '',
        JSON.stringify(metadata),
        '--' + boundary,
        'Content-Type: text/plain; charset=UTF-8',
        '',
        a.text,
        '--' + boundary + '--',
        '',
      ].join('\r\n');
      return (
        await c.json('/upload/drive/v3/files?uploadType=multipart', {
          method: 'POST',
          headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
          body,
        })
      ).data;
    },
    (d) => d.id,
  ),
};
export const dropboxTools = {
  list_folder: operation(z.strictObject({ path: dropboxId.optional() }), listing, (c, a) =>
    dropboxBrowse(c, a.path),
  ),
  upload: operation(
    z.strictObject({ path: z.string().regex(/^\/[a-zA-Z0-9_. -]{1,255}$/), text }),
    named,
    async (c, a) => {
      const headers = {
        'Dropbox-API-Arg': JSON.stringify({ path: a.path, mode: 'add' }),
        'Content-Type': 'application/octet-stream',
      };
      return (
        await c.json('/2/files/upload', {
          method: 'POST',
          host: 'content.dropboxapi.com',
          headers,
          body: a.text,
        })
      ).data;
    },
    (d) => d.id,
  ),
};
