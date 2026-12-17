import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, it, vi, onTestFinished } from 'vitest';
import { knowledgeDesktop, local } from './m5-knowledge-fixture';
import { forgeHelper } from './m5-knowledge-helper';

async function fill(helperPath: string, host: string, path: string, protocol = 'https') {
  const child = spawn(
    'git',
    [
      '-c',
      'credential.helper=',
      '-c',
      'credential.useHttpPath=true',
      '-c',
      'credential.helper=' + helperPath.replaceAll('\\', '/').replaceAll(' ', '\\ '),
      'credential',
      'fill',
    ],
    {
      cwd: dirname(helperPath),
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
        GIT_TERMINAL_PROMPT: '0',
      },
      stdio: ['pipe', 'pipe', 'ignore'],
    },
  );
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += String(chunk);
  });
  child.stdin.end('protocol=' + protocol + '\nhost=' + host + '\npath=' + path + '\n\n');
  return new Promise<string>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', () => resolve(output));
  });
}
it('L13 AC 19 and L16 AC 18: Git asks the Core for the selected private repository only', async () => {
  const { k, add, state, t, send, tokenForm } = await knowledgeDesktop();
  const id = 'github';
  const accountId = add(id, []);
  const methodIndex = state.catalogue.get(id).auth.findIndex((m) => m.type === 'token');
  t.db.prepare("update integration_accounts set auth_method='token' where id=?").run(accountId);
  const warnings = vi.spyOn(state.k.logger, 'warn');
  const errors = vi.spyOn(state.k.logger, 'error');
  const { synthetic, requestId } = await tokenForm(id);
  state.k.db.write((tx) => {
    const refs = state.secrets.store.claimForm(
      tx,
      requestId,
      { ownerKind: 'account', ownerId: accountId },
      { allowedOrigins: ['https://api.github.com'] },
    );
    tx.conn
      .prepare('UPDATE integration_accounts SET secret_ref=? WHERE id=?')
      .run(refs.token, accountId);
    tx.conn
      .prepare(
        'UPDATE integration_connection_details SET fields_json=?,method_index=? WHERE account_id=?',
      )
      .run(JSON.stringify(refs), methodIndex, accountId);
  });
  send.mockResolvedValue(Response.json([{ id: 12, full_name: 'org/project', private: true }]));
  const { entries } = await k.sourceBrowse({ brand: id, accountId });
  const url = new URL('https://github.com/org/project.git');
  expect(entries).toEqual([{ externalId: url.href, name: 'org/project', kind: 'repo' }]);
  const get = vi.spyOn(state.accounts, 'getForgeCredential');
  const ctl = new AbortController();
  await expect(
    forgeHelper(
      { ...state, db: state.k.db, clock: state.k.clock },
      accountId,
      new URL('https://elsewhere.invalid/org/project.git'),
      ctl.signal,
    ),
  ).rejects.toMatchObject({ code: 'integrations.account_expired' });
  const grant = await forgeHelper(
    { ...state, db: state.k.db, clock: state.k.clock },
    accountId,
    url,
    ctl.signal,
  );
  onTestFinished(() => grant.dispose());
  const path = grant.helperPath;
  expect((await readFile(path, 'utf8')).includes(synthetic)).toBe(false);
  for (const [host, repo] of [
    ['github.com:8443', 'org/project.git'],
    ['github.com', 'org/other.git'],
  ] as const)
    expect(await fill(path, host, repo)).toBe('');
  expect(await fill(path, 'github.com', 'org/project.git', 'http')).toBe('');
  expect(get).not.toHaveBeenCalled();
  const answer = await fill(path, 'github.com', 'org/project.git');
  expect(answer.includes('password=' + synthetic)).toBe(true);
  expect(get).toHaveBeenCalledWith({ accountId, protocol: 'https', host: 'github.com' });
  await state.policy.setScopeEnabled({ id, scopeId: 'repo:read', enabled: false }, local);
  expect(await fill(path, 'github.com', 'org/project.git')).toBe('');
  expect(get).toHaveBeenCalledTimes(1);
  const records = [
    entries,
    warnings.mock.calls,
    errors.mock.calls,
    t.db.prepare('select payload from events').all(),
    t.db.prepare('select * from integration_activity').all(),
  ];
  expect(JSON.stringify(records).includes(synthetic)).toBe(false);
  await grant.dispose();
  await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' });
});
