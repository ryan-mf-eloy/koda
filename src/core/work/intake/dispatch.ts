import { parseEventPayload, type EventName } from '@koda/contracts/events';
import { PrincipalSchema } from '@koda/contracts/schemas/principal';
import type { JsonValue, StoredEvent, WorkEvents, WriteTx } from '../../db';
import { asKodaError, toIso } from '../../kernel';
import type { Envelope } from './envelope';
import type { Interests } from './interest';
import type { Matcher, Received } from './match';
import type { EventIntakeDeps, KodaEvent } from './ports';
import type { VendorWrites } from './writes';

/** The `triggers` consumer (L18 §2.5, §5.7.3 step 5): stored events start automations here. */

export const KODA_EVENTS = [
  'task.created',
  'task.status_changed',
  'task.assigned',
  'run.failed',
  'automation.run_failed',
  'integration.account_expired',
] as const satisfies readonly EventName[];

/** Events that wait for their match, by id. In the database, so a restart loses none. */
const WAITING = 'intake.waiting';

export function createDispatch(
  deps: Pick<
    EventIntakeDeps,
    'db' | 'ids' | 'logger' | 'meta' | 'payloads' | 'koda' | 'automations'
  > & {
    matcher: Matcher;
    interests: Interests;
    writes: Pick<VendorWrites, 'onSettled'>;
  },
) {
  const { db, meta, matcher, payloads } = deps;
  let work: Promise<void> | undefined;
  let again = false;
  let open = false;

  const waiting = (): string[] => (meta.get(WAITING) as string[] | undefined) ?? [];
  const put = (tx: WriteTx, id: string) =>
    meta.set(tx, WAITING, [...new Set([...waiting(), id])] satisfies JsonValue);
  const remove = (tx: WriteTx, id: string) =>
    meta.set(
      tx,
      WAITING,
      waiting().filter((other) => other !== id),
    );

  const kodaTriggers = (event: string) =>
    deps.automations
      .triggers()
      .filter((trigger) => trigger.source === 'koda' && trigger.event === event);

  function load(id: string): StoredEvent | undefined {
    const row = db.conn
      .prepare('select id, seq, at, name, principal, payload from events where id = ?')
      .get(id) as
      | { id: string; seq: number; at: number; name: EventName; principal: string; payload: string }
      | undefined;
    if (!row) return undefined;
    const payload = parseEventPayload(row.name, JSON.parse(row.payload));
    const principal = PrincipalSchema.safeParse(row.principal);
    return payload.success && principal.success
      ? ({ ...row, principal: principal.data, payload: payload.data } as StoredEvent)
      : undefined;
  }

  /** An event of Koda has no file yet: its envelope is made here, and then it starts the runs. */
  async function fireKoda(event: KodaEvent): Promise<void> {
    const seen = kodaTriggers(event.name).length > 0 ? deps.koda.describe(event) : null;
    if (!seen) return db.write((tx) => remove(tx, event.id));
    const envelope: Omit<Envelope, 'accountId'> = {
      source: 'koda',
      event: event.name,
      occurredAt: toIso(event.at),
      actor: null,
      resource: seen.item,
      thread: seen.item.id,
      ...(seen.title === undefined ? {} : { title: seen.title }),
      fields: seen.fields,
      createdByKoda: seen.cause !== null,
      raw: event.payload,
    };
    const owner = `stage:${deps.ids.ulid()}`;
    const payloadBlob = await payloads.put(owner, JSON.stringify(envelope));
    db.write((tx) => {
      for (const trigger of kodaTriggers(event.name))
        if (matcher.accepts(trigger.filter, envelope))
          matcher.start(tx, trigger.automationId, seen.cause, {
            ref: event.id,
            key: `e:koda:${event.id}`,
            payloadBlob,
            at: event.at,
          });
      payloads.drop(tx, payloadBlob, owner);
      remove(tx, event.id);
    });
  }

  async function one(id: string): Promise<void> {
    const event = load(id);
    if (!event) return db.write((tx) => remove(tx, id));
    if (event.name !== 'integration.event_received') return fireKoda(event as KodaEvent);
    if (matcher.waits(event)) return;
    db.write((tx) => {
      matcher.match(tx, event);
      remove(tx, id);
    });
  }

  async function drain(): Promise<void> {
    do {
      again = false;
      for (const id of waiting()) {
        if (!open) return;
        try {
          await one(id);
        } catch (error) {
          deps.logger.warn('an event could not start its automations', {
            code: asKodaError(error).code,
          });
        }
      }
    } while (again && open);
  }

  function run(): void {
    if (!open || waiting().length === 0) return;
    again = true;
    work ??= drain().finally(() => {
      work = undefined;
    });
  }

  return {
    register(events: WorkEvents): void {
      events.consume({
        name: 'triggers',
        events: ['integration.event_received', ...KODA_EVENTS],
        handle(event, tx) {
          if (event.name === 'integration.event_received') {
            // The answer of a call in flight says who wrote it, so the match waits for it.
            if (!matcher.waits(event as Received)) return matcher.match(tx, event as Received);
          } else if (kodaTriggers(event.name).length === 0) return;
          put(tx, event.id);
          tx.afterCommit(run);
        },
      });
    },
    start(): void {
      open = true;
      deps.writes.onSettled(run);
      run();
    },
    async idle(): Promise<void> {
      while (work) await work;
    },
    async stop(): Promise<void> {
      open = false;
      await work;
    },
  };
}

export type Dispatch = ReturnType<typeof createDispatch>;
