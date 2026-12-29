import { asKodaError } from '../../kernel';
import { createIntake, parseBody, type HookResponse, type HookRoute } from '../listener';
import type { Interests } from './interest';
import type { AccountQueue } from './queue';
import type { EventIntakeDeps, VerifiedDelivery } from './ports';
import type { Recorder } from './record';
import { resourceOf, type SubscriptionRow } from './rows';
import type { Schemes } from './schemes';
import type { States } from './states';
import { deliveryKey, hasKey, takeKey } from './store';

/** `/events/<token>`: the checks of L18 §4.3 for a subscription, in their order. */

const RATE = 600;
const BODY_LIMIT = 256 * 1024;
const WHATSAPP_LIMIT = 3 * 1024 * 1024;
const RETRY = { status: 503, headers: { 'retry-after': '60' } } as const;

const json = (status: number, body: object): HookResponse => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const duplicate = () => json(200, { duplicate: true });

export function createDeliveries(
  deps: Pick<EventIntakeDeps, 'db' | 'clock' | 'secrets' | 'logger' | 'accounts'> & {
    interests: Interests;
    recorder: Recorder;
    states: States;
    schemes: Schemes;
    queue: AccountQueue;
    cursorOf(resource: ReturnType<typeof resourceOf>): string | null;
    urlOf(row: SubscriptionRow): string | null;
    signal(): AbortSignal;
  },
): { route: HookRoute; idle(): Promise<unknown> } {
  const { db, clock, states } = deps;
  const intake = createIntake(clock);
  const running = new Set<Promise<HookResponse>>();

  async function store(row: SubscriptionRow, delivery: VerifiedDelivery): Promise<HookResponse> {
    const resource = resourceOf(row);
    const reservation = deliveryKey(delivery.id);
    if (hasKey(db.conn, resource, reservation)) return duplicate();
    const adapter = deps.interests.sourceOf(row.source)?.adapter;
    const interest = deps.interests.of(resource);
    const signal = deps.signal();
    const events =
      interest && adapter
        ? await adapter.ingest(resource, { ...delivery, cursor: deps.cursorOf(resource) }, signal)
        : [];
    const staged = await deps.recorder.stage(resource, events, {
      via: 'webhook',
      wanted: (name) => interest?.events.has(name) ?? false,
      ...(adapter?.read && {
        reread: (itemId: string) =>
          adapter.read?.(resource, itemId, signal) ?? Promise.resolve(null),
      }),
    });
    return db.write((tx) => {
      const now = clock.now();
      const current = states.byId(row.id);
      const taken =
        current !== undefined &&
        takeKey(tx.conn, resource, { key: reservation, eventId: null, via: 'webhook', now });
      if (!taken) {
        deps.recorder.abandon(staged);
        return current ? duplicate() : { status: 404 };
      }
      states.delivered(tx, current);
      const added = deps.recorder.commit(tx, staged);
      return json(202, { accepted: added > 0 });
    });
  }

  async function answer(token: string, request: Parameters<HookRoute>[1]): Promise<HookResponse> {
    const row = states.byToken(token);
    if (!row) return { status: 404 };
    const read = await intake.body(request, {
      token,
      perMinute: RATE,
      bodyLimit: row.scheme === 'whatsapp' ? WHATSAPP_LIMIT : BODY_LIMIT,
    });
    if ('status' in read) {
      if (read.status === 429) states.throttled(row);
      const { step: _step, ...response } = read;
      return response;
    }
    let secret: string;
    try {
      if (row.secret_ref === null) return { status: 401 };
      secret = deps.secrets.read(row.secret_ref);
    } catch (error) {
      if (asKodaError(error).code !== 'secret.not_found') return RETRY;
      db.write((tx) => states.move(tx, row, 'failing', { code: 'secret.not_found' }));
      return { status: 401 };
    }
    const verdict = await deps.schemes.verify(row.scheme, {
      headers: request.headers,
      body: read.body,
      secret,
      now: clock.now(),
      url: deps.urlOf(row) ?? '',
    });
    if (!verdict.ok) {
      states.badSignature(row);
      return { status: verdict.status };
    }
    if ('challenge' in verdict) {
      db.write((tx) => states.delivered(tx, row));
      return json(200, { challenge: verdict.challenge });
    }
    if (hasKey(db.conn, resourceOf(row), deliveryKey(verdict.deliveryId))) return duplicate();
    const body = parseBody(read.body);
    if (!body) return { status: 400 };
    try {
      return await deps.queue.run(row, () =>
        store(row, {
          id: verdict.deliveryId,
          headers: request.headers,
          body: body.value,
          cursor: null,
        }),
      );
    } catch (error) {
      // Nothing was reserved, so the vendor's own retry brings it again.
      deps.logger.warn('event delivery was not stored', {
        source: row.source,
        code: asKodaError(error).code,
      });
      return RETRY;
    }
  }

  return {
    route(token, request) {
      const work = answer(token, request).finally(() => running.delete(work));
      running.add(work);
      return work;
    },
    idle: () => Promise.allSettled(running),
  };
}
