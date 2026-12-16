import { KodaError } from '../../kernel';
import { githubTools } from './github';
import { gitlabTools } from './gitlab';
import type { Handlers } from './operation';
import { binding } from './auth';
import { identity } from './identity';
import type { NativeConnectors, NativeContext, NativeDeps } from './ports';
import { guarded } from './request';
export type * from './ports';
const implementations = new Map<string, Handlers>([
  ['github', githubTools],
  ['gitlab', gitlabTools],
]);
export function createNativeConnectors(deps: NativeDeps): NativeConnectors {
  const closed = new AbortController();
  const identify = (ctx: NativeContext) => guarded(deps, ctx, closed.signal, identity);
  return {
    definitions(id) {
      const handlers = implementations.get(id);
      return (deps.catalogue.get(id).native?.tools ?? []).flatMap((t) => {
        const handler = handlers?.[t.name];
        return handler?.input ? [{ ...t, input: handler.input }] : [];
      });
    },
    async execute(ctx, name, args) {
      const handlers = implementations.get(ctx.integrationId);
      const tool = handlers && Object.hasOwn(handlers, name) ? handlers[name] : undefined;
      if (
        !tool ||
        !deps.catalogue.get(ctx.integrationId).native?.tools.some((t) => t.name === name)
      )
        throw new KodaError('tool.not_found');
      return guarded(deps, ctx, closed.signal, tool.prepare(args));
    },
    identity: identify,
    probeApi: identify,
    async test(ctx) {
      await identify(ctx);
    },
    async revoke(ctx) {
      const { method } = binding(deps, ctx);
      return method.type === 'cli' ? 'cli' : 'manual';
    },
    close() {
      closed.abort();
    },
  };
}
