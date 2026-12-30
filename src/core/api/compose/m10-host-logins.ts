import type { InstallKind } from '@koda/contracts/entities/runtime-access';
import type { BundleLogin } from '@koda/contracts/link/logins';
import type { BundleModel, RunBundleV1 } from '@koda/contracts/link/run-bundle';
import type { WriteTx } from '../../db';
import { givenLogin } from '../../runtimes';
import { SNAPSHOT_MARK } from '../../secrets';
import { writeSetting } from './m10-host-policy';

/**
 * The agent programs of this host for the runs of its desktop (L05 §5.14.3). The person signed in
 * here and gave the consents on the desktop. This Core opens no file of a login: it starts the
 * program of the user, which finds its own.
 */
export interface HostPrograms {
  /** The program is here in a version that Koda can use. */
  present(kind: InstallKind): Promise<boolean>;
  /** The private folder of a login. It fails when this is not the one that the desktop means. */
  folderOf(id: string, kind: BundleLogin['kind'], named: string): string;
}

/** The logins that these models use. */
export const loginsOf = ({ logins }: Pick<RunBundleV1, 'logins'>, chain: readonly BundleModel[]) =>
  logins.filter(({ credentialId }) => chain.some(({ loginId }) => loginId === credentialId));

/** What the person accepted for the programs of these logins. */
export function writeConsents(tx: WriteTx, now: number, logins: readonly BundleLogin[]): void {
  const { conn } = tx;
  for (const { kind, disclosureVersion, fullAccessAckId, ackRows, ackVersion } of logins) {
    conn
      .prepare('insert or ignore into runtime_disclosures values (?, ?, ?)')
      .run(kind, disclosureVersion, now);
    // A run without full access says nothing about a grant that another agent uses here.
    if (fullAccessAckId === undefined) continue;
    conn
      .prepare('delete from runtime_full_access_acks where runtime = ? and id <> ?')
      .run(kind, fullAccessAckId);
    conn
      .prepare(
        `insert into runtime_full_access_acks
           (id, runtime, target_key, rows_json, ack_version, accepted_at, accepted_by, mac)
           values (?, ?, 'local', ?, ?, ?, 'local-desktop', ?)
         on conflict (id) do update set rows_json = excluded.rows_json,
           ack_version = excluded.ack_version, revoked_at = null`,
      )
      .run(fullAccessAckId, kind, JSON.stringify(ackRows), ackVersion, now, SNAPSHOT_MARK);
  }
}

/** The login as a credential of the connection of its model. */
export function writeLogin(
  tx: WriteTx,
  now: number,
  connectionId: string,
  { credentialId: id, kind, installation, configDir, disclosureVersion }: BundleLogin,
): void {
  const { conn } = tx;
  // The user of this host has one login for each program. The desktop may have added it again.
  if (configDir === null)
    conn
      .prepare(
        `delete from provider_credentials
          where kind = 'cli' and runtime = ? and config_dir is null and id <> ?`,
      )
      .run(kind, id);
  conn
    .prepare(
      `insert into provider_credentials
         (id, connection_id, kind, label, runtime, installation, config_dir, status,
          created_at, updated_at)
         values (@id, @connectionId, 'cli', @id, @kind, @installation, @configDir, 'ok', @now, @now)
       on conflict (id) do update set connection_id = @connectionId, runtime = @kind,
         installation = @installation, config_dir = @configDir, status = 'ok', last_error = null,
         updated_at = @now`,
    )
    .run({ id, connectionId, kind, installation, configDir, now });
  const { flag, authorizations } = givenLogin(
    { id, connection_id: connectionId, config_dir: configDir, installation },
    disclosureVersion,
  );
  for (const { id: subject, digest } of authorizations)
    conn
      .prepare(
        `insert into runtime_authorizations (id, digest, mac) values (?, ?, ?)
         on conflict (id) do update set digest = excluded.digest, mac = excluded.mac`,
      )
      .run(subject, digest, SNAPSHOT_MARK);
  writeSetting(tx, now, flag, true);
}
