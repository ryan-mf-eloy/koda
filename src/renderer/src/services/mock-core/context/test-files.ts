import type { MockCore } from '..';
export async function fileUpload(core: MockCore, name: string, data: string | Uint8Array) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  core.state.files.offer({ name, bytes });
  const { value } = await core.client.app.pickGrants({ kind: 'file' });
  const upload = (await core.client.uploads.fromPaths(value)).value[0];
  if (!upload) throw new Error('Upload missing');
  return upload;
}
