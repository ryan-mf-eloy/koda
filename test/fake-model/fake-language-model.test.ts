import { generateText, streamText } from 'ai';
import { describe, expect, it } from 'vitest';
import { FakeLanguageModel, FakeModelError } from '.';

describe('FakeLanguageModel (L28 §5.2 skeleton)', () => {
  it('answers a scripted turn through the real AI SDK and records the call', async () => {
    const model = new FakeLanguageModel({
      turns: [{ stream: [{ text: 'Hello' }], usage: { input: 10, output: 2 } }],
    });
    const result = await generateText({ model, prompt: 'Hi' });
    expect(result.text).toBe('Hello');
    expect(result.usage.inputTokens).toBe(10);
    expect(result.usage.outputTokens).toBe(2);
    expect(model.calls).toHaveLength(1);
  });

  it('streams text and matches a turn by the last user message', async () => {
    const model = new FakeLanguageModel({
      turns: [
        { when: { lastUserIncludes: 'weather' }, stream: [{ text: 'Sunny' }] },
        { stream: [{ text: 'Other' }] },
      ],
    });
    const result = streamText({ model, prompt: 'What is the weather?' });
    expect(await result.text).toBe('Sunny');
  });

  it('leaves usage unknown when the script omits it', async () => {
    const model = new FakeLanguageModel({ turns: [{ stream: [{ text: 'x' }], usage: 'omit' }] });
    const result = await generateText({ model, prompt: 'Hi' });
    expect(result.usage.inputTokens).toBeUndefined();
  });

  it('fails an unexpected call of a strict script', async () => {
    const model = new FakeLanguageModel({ turns: [] });
    await expect(generateText({ model, prompt: 'Hi', maxRetries: 0 })).rejects.toBeInstanceOf(
      FakeModelError,
    );
  });
});
