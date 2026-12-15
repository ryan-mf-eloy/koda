import type { Db, EventStore, WriteTx } from '../../db';
import type { Clock } from '../../kernel';
import { deriveDefinition } from './definition';
import { readRow } from './rows';
import type { AnyToolSpec } from './spec';

/**
 * The boot upsert of native definitions (L08 §2.1, AC 1). It never touches the covered columns
 * `classes_override` and `enabled`, nor `deferred_override` (the user's choice survives a reboot,
 * AC 46); a new row takes their defaults and `mac = 'unsigned'` until M's signer runs.
 */

export interface SyncResult {
  added: string[];
  changed: string[];
}

function emitChanged(
  events: EventStore,
  tx: WriteTx,
  name: string,
  origin: 'native' | 'fixture',
  change: 'added' | 'schema',
) {
  events.append(tx, {
    name: 'tool.definition_changed',
    principal: 'system',
    payload: { name, origin, change },
    entityKind: 'tool',
    entityId: name,
  });
}

export function syncDefinitions(
  deps: { db: Db; clock: Clock; events: EventStore },
  specs: readonly AnyToolSpec[],
  originOf: (spec: AnyToolSpec) => 'native' | 'fixture' = () => 'native',
): SyncResult {
  const result: SyncResult = { added: [], changed: [] };
  const now = deps.clock.now();
  deps.db.write((tx) => {
    const insert = tx.conn.prepare(
      `insert into tool_definitions (name, origin, origin_ref, group_key, description, input_schema,
         output_schema, classes, dynamic_classes, taints, persistence, secret_ref_args,
         deferred_default, timeout_ms, timeout_max_ms, max_result_tokens, concurrency,
         definition_hash, token_estimate, updated_at)
       values (@name, 'native', null, @group, @description, @input, @output, @classes, @dynamic,
         @taints, @persistence, @secretArgs, @deferred, @timeout, @timeoutMax, @maxTokens,
         @concurrency, @hash, @tokens, @now)`,
    );
    const update = tx.conn.prepare(
      `update tool_definitions set group_key = @group, description = @description,
         input_schema = @input, output_schema = @output, classes = @classes,
         dynamic_classes = @dynamic, taints = @taints, persistence = @persistence,
         secret_ref_args = @secretArgs, deferred_default = @deferred, timeout_ms = @timeout,
         timeout_max_ms = @timeoutMax, max_result_tokens = @maxTokens, concurrency = @concurrency,
         definition_hash = @hash, token_estimate = @tokens, updated_at = @now
       where name = @name`,
    );
    for (const spec of specs) {
      const d = deriveDefinition(spec);
      const values = {
        name: spec.name,
        group: spec.group,
        description: spec.description,
        input: d.inputSchema,
        output: d.outputSchema,
        classes: JSON.stringify(d.staticClasses),
        dynamic: d.dynamicClasses ? 1 : 0,
        taints: spec.taints === false ? 0 : 1,
        persistence: spec.persistence ?? null,
        secretArgs: spec.acceptsSecretRefs ? JSON.stringify(spec.acceptsSecretRefs.args) : null,
        deferred: spec.deferred ? 1 : 0,
        timeout: spec.timeout.defaultMs,
        timeoutMax: spec.timeout.maxMs,
        maxTokens: spec.maxResultTokens,
        concurrency: spec.concurrency,
        hash: d.definitionHash,
        tokens: d.tokenEstimate,
        now,
      };
      const existing = readRow(deps.db, spec.name);
      if (!existing) {
        insert.run(values);
        result.added.push(spec.name);
        emitChanged(deps.events, tx, spec.name, originOf(spec), 'added');
      } else if (
        existing.definition_hash !== d.definitionHash ||
        existing.classes !== values.classes ||
        existing.timeout_ms !== values.timeout ||
        existing.deferred_default !== values.deferred ||
        existing.taints !== values.taints
      ) {
        update.run(values);
        result.changed.push(spec.name);
        emitChanged(deps.events, tx, spec.name, originOf(spec), 'schema');
      }
    }
  });
  return result;
}
