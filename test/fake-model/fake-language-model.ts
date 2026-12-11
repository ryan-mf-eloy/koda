import { MockLanguageModelV4 } from 'ai/test';
import { FakeScriptSchema, type FakeScript, type FakeScriptInput, type FakeTurn } from './schema';

/**
 * `FakeLanguageModel` (L28 §5.2): the AI SDK 7 language model of the `fake` brand, built on
 * `MockLanguageModelV4` so it satisfies the pinned `ai` interface. It replays a script, records
 * every call in full (`calls`), and never touches the network.
 *
 * Skeleton of the M2 freeze: text, reasoning, tool calls, usage, finish and `when` matching work;
 * `delayMs`, `chunkSize`/`tokensPerSecond` on the fake clock, `abortAfterChunks` and the mapping
 * of `error` to the vendor error shapes are package D's to finish.
 */

type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];
type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type StreamResult = Awaited<ReturnType<MockLanguageModelV4['doStream']>>;
type StreamPart = StreamResult['stream'] extends ReadableStream<infer P> ? P : never;
type Content = GenerateResult['content'][number];

/** Thrown for a scripted `error` turn, or for an unexpected call of a strict script. */
export class FakeModelError extends Error {
  constructor(
    readonly kind: string,
    message: string,
  ) {
    super(message);
    this.name = 'FakeModelError';
  }
}

function lastUserText(options: CallOptions): string {
  const users = options.prompt.filter((m) => m.role === 'user');
  const last = users.at(-1);
  if (!last) return '';
  return last.content.map((part) => (part.type === 'text' ? part.text : '')).join('');
}

function matches(turn: FakeTurn, options: CallOptions): boolean {
  const when = turn.when;
  if (!when) return true;
  if (when.lastUserIncludes !== undefined && !lastUserText(options).includes(when.lastUserIncludes))
    return false;
  if (when.system) {
    const system = options.prompt
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n');
    if (!when.system.test(system)) return false;
  }
  return true;
}

function contentOf(turn: FakeTurn): Content[] {
  const out: Content[] = [];
  let n = 0;
  for (const item of turn.stream ?? []) {
    if ('text' in item) out.push({ type: 'text', text: item.text });
    else if ('reasoning' in item) out.push({ type: 'reasoning', text: item.reasoning });
    else if ('toolCall' in item) {
      n += 1;
      out.push({
        type: 'tool-call',
        toolCallId: item.toolCall.id ?? `call_${n}`,
        toolName: item.toolCall.name,
        input: JSON.stringify(item.toolCall.args ?? {}),
      });
    }
  }
  return out;
}

function usageOf(turn: FakeTurn): GenerateResult['usage'] {
  const u = turn.usage;
  if (u === undefined || u === 'omit') {
    const none = undefined;
    return {
      inputTokens: { total: none, noCache: none, cacheRead: none, cacheWrite: none },
      outputTokens: { total: none, text: none, reasoning: none },
    };
  }
  const cacheRead = u.cacheRead ?? 0;
  const cacheWrite = u.cacheWrite ?? 0;
  return {
    inputTokens: {
      total: u.input + cacheRead + cacheWrite,
      noCache: u.input,
      cacheRead,
      cacheWrite,
    },
    outputTokens: {
      total: u.output,
      text: u.output - (u.reasoning ?? 0),
      reasoning: u.reasoning ?? 0,
    },
  };
}

function finishOf(turn: FakeTurn): GenerateResult['finishReason'] {
  const hasTool = (turn.stream ?? []).some((i) => 'toolCall' in i);
  const unified = turn.finish ?? (hasTool ? 'tool-calls' : 'stop');
  return { unified, raw: unified };
}

function partsOf(turn: FakeTurn): StreamPart[] {
  const parts: StreamPart[] = [{ type: 'stream-start', warnings: [] }];
  contentOf(turn).forEach((c, i) => {
    const id = String(i);
    if (c.type === 'text') {
      parts.push({ type: 'text-start', id }, { type: 'text-delta', id, delta: c.text });
      parts.push({ type: 'text-end', id });
    } else if (c.type === 'reasoning') {
      parts.push({ type: 'reasoning-start', id }, { type: 'reasoning-delta', id, delta: c.text });
      parts.push({ type: 'reasoning-end', id });
    } else {
      parts.push(c);
    }
  });
  parts.push({ type: 'finish', usage: usageOf(turn), finishReason: finishOf(turn) });
  return parts;
}

export class FakeLanguageModel extends MockLanguageModelV4 {
  readonly script: FakeScript;
  /** Every call, in order, with its full options (prompt, tools, provider options). */
  readonly calls: CallOptions[] = [];
  private readonly used = new Set<number>();

  constructor(script: FakeScriptInput, modelId = 'fake-model') {
    super({ provider: 'fake', modelId });
    this.script = FakeScriptSchema.parse(script);
    this.doGenerate = (options) => {
      const turn = this.take(options);
      return Promise.resolve({
        content: contentOf(turn),
        finishReason: finishOf(turn),
        usage: usageOf(turn),
        warnings: [],
      });
    };
    this.doStream = (options) => {
      const turn = this.take(options);
      const parts = partsOf(turn);
      return Promise.resolve({
        stream: new ReadableStream<StreamPart>({
          start(controller) {
            for (const part of parts) controller.enqueue(part);
            controller.close();
          },
        }),
      });
    };
  }

  private take(options: CallOptions): FakeTurn {
    this.calls.push(options);
    const index = this.script.turns.findIndex((t, i) => !this.used.has(i) && matches(t, options));
    const turn = index === -1 ? undefined : this.script.turns[index];
    if (!turn) {
      if (this.script.strict) throw new FakeModelError('unexpected', 'no scripted turn left');
      return { stream: [{ text: '' }] };
    }
    this.used.add(index);
    if (turn.error) throw new FakeModelError(turn.error.kind, `scripted ${turn.error.kind}`);
    return turn;
  }
}
