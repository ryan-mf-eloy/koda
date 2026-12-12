import {
  isAuditEvent,
  parseEventPayload,
  type EventName,
  type EventPayload,
} from '@koda/contracts/events';
import type { Principal } from '@koda/contracts/principal';
import type { EventStore, JsonValue, WriteTx } from '../../db';
import { KodaError } from '../../kernel';

/**
 * The L03 §3.2 events an agent form writes (`secure_form.*`, `secret.updated` on binding): the
 * payload is checked against the catalogue (ids, kinds, labels, never values) before it is stored.
 */
export function emitEvent<N extends EventName>(
  events: EventStore,
  tx: WriteTx,
  name: N,
  principal: Principal,
  payload: EventPayload<N>,
  entity: { kind: string; id: string },
): void {
  const parsed = parseEventPayload(name, payload);
  if (!parsed.success) throw new KodaError('core.internal', { detail: `invalid ${name} payload` });
  events.append(tx, {
    name,
    principal,
    payload: parsed.data as Record<string, JsonValue>,
    audit: isAuditEvent(name, principal),
    entityKind: entity.kind,
    entityId: entity.id,
  });
}
