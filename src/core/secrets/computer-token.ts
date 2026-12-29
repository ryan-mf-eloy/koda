import type { SecretRef } from '@koda/contracts/entities/vault';
import type { Principal } from '@koda/contracts/principal';
import type { Db } from '../db';
import { refOf } from './secret-rows';
import type { SetInput } from './secret-store';

/** The one `token` that Koda keeps for each OS service of this computer (L03 §5.3). */
export function computerTokens(
  db: Db,
  set: (input: SetInput, principal: Principal) => { value: { ref: SecretRef } },
) {
  const ids = db.conn
    .prepare<[string], string>(
      `select id from secrets where owner_kind = 'computer' and owner_id = ? and kind = 'token'`,
    )
    .pluck();

  function computerToken(ownerId: string): SecretRef | undefined {
    const id = ids.get(ownerId);
    return id === undefined ? undefined : refOf(id);
  }

  /** The new value takes the place of the old one in one write. */
  function setComputerToken(ownerId: string, value: string): SecretRef {
    const id = ids.get(ownerId);
    const input: SetInput = {
      ...(id === undefined ? {} : { id }),
      kind: 'token',
      label: ownerId,
      value,
      ownerKind: 'computer',
      ownerId,
    };
    return set(input, 'system').value.ref;
  }

  return { computerToken, setComputerToken };
}
