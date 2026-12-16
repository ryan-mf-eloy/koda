import { createHash } from 'node:crypto';
import { ModelIdSchema } from '@koda/contracts/entities/model';
import { KodaError } from '../../kernel';
import type { EmbeddingProvider } from '../../memory';
import type { ModelInfo } from '../../providers';
import type { MediaPolicyDeps } from './media-policy';

type Call = { modelId: string; projectedMicro: number | null };
interface Gateway {
  specialist(model: ModelInfo, kind: 'embedding'): boolean;
  permitted(call: Call): boolean;
  send<T>(call: Call, signal: AbortSignal, run: (signal: AbortSignal) => Promise<T>): Promise<T>;
}

export function embeddingProvider(d: MediaPolicyDeps, gateway: Gateway): EmbeddingProvider {
  const firstUse = d.db.conn
    .prepare(
      `SELECT min(created_at) FROM embedding_spaces
    WHERE provider_id=? AND model IN (?,?)`,
    )
    .pluck();

  function lookup(providerId: string, model: string) {
    const id = ModelIdSchema.safeParse(model).success ? model : providerId + ':' + model;
    const m = d.directory.model(id);
    if (!m || m.connectionId !== providerId || !gateway.specialist(m, 'embedding')) return;
    const settings = m.profile.embedding;
    if (!settings) return;
    const { dimensions, recallFloor, vectorOnlyFloor, queryPrefix, documentPrefix } = settings;
    const at = firstUse.get(providerId, m.slug, m.id);
    const date = new Date(typeof at === 'number' ? at : d.clock.now()).toISOString().slice(0, 10);
    const vector = createHash('sha256')
      .update(JSON.stringify([dimensions, queryPrefix ?? '', documentPrefix ?? '']))
      .digest('hex');
    const revision = m.slug + '@' + date + '#' + vector;
    return {
      modelId: m.id,
      profile: { revision, dimensions, recallFloor, vectorOnlyFloor },
      queryPrefix,
      documentPrefix,
    };
  }

  function call(modelId: string, tokens: number) {
    const projectedMicro = d.cost.maxNextCallCost(modelId, tokens, 0).micro;
    return { modelId, projectedMicro };
  }

  return {
    profile: (providerId, model) => lookup(providerId, model)?.profile,
    estimateCost(providerId, model, tokens) {
      const route = lookup(providerId, model);
      return route ? call(route.modelId, tokens).projectedMicro : null;
    },
    async permit(providerId, model, tokens) {
      const route = lookup(providerId, model);
      return !!route && gateway.permitted(call(route.modelId, tokens));
    },
    async embed({ providerId, model, revision, texts, mode, signal }) {
      const route = lookup(providerId, model);
      if (!route || route.profile.revision !== revision)
        throw new KodaError('embedding.unavailable');
      const prefix = (mode === 'query' ? route.queryPrefix : route.documentPrefix) ?? '';
      const tokens = texts.reduce((sum, text) => sum + d.estimateTokens(prefix + text), 0);
      const { modelId } = route;
      return gateway.send(call(modelId, tokens), signal, (s) =>
        d.net.media.embed({ modelId, mode, texts, signal: s }),
      );
    },
  };
}
