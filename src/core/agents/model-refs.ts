import type { Db } from '../db';
import type { AgentModelRef, AgentModelRefs } from './ports';

/**
 * `AgentModelRefs` over the `agents` table (L10 §2 model columns), offered to L04 model-policy
 * for `providers.modelUsage` and the reachability rule. Reads only; `deleting` rows are left out.
 * It needs no other port, so compose builds it before the agents module (model-policy is built
 * first: agents consume its `ModelCatalog`).
 */

interface RefRow {
  id: string;
  name: string;
  provider_id: string | null;
  model_id: string | null;
  credential_id: string | null;
  fallback_model_id: string | null;
  fallback_allow_crossing: number;
}

const COLUMNS =
  'id, name, provider_id, model_id, credential_id, fallback_model_id, fallback_allow_crossing';

function refOf(row: RefRow): AgentModelRef {
  return {
    id: row.id,
    name: row.name,
    providerId: row.provider_id,
    modelId: row.model_id,
    credentialId: row.credential_id,
    fallbackModelId: row.fallback_model_id,
    fallbackAllowCrossing: row.fallback_allow_crossing === 1,
  };
}

export function modelRefsOverDb(db: Db): AgentModelRefs {
  const byId = db.conn.prepare(
    `select ${COLUMNS} from agents where id = ? and state != 'deleting'`,
  );
  const byModel = db.conn.prepare(
    `select ${COLUMNS} from agents
      where state != 'deleting' and (model_id = ? or fallback_model_id = ?)
      order by sort_key, id`,
  );
  return {
    get(agentId) {
      const row = byId.get(agentId) as RefRow | undefined;
      return row ? refOf(row) : undefined;
    },
    referencing: (modelId) => (byModel.all(modelId, modelId) as RefRow[]).map(refOf),
  };
}
