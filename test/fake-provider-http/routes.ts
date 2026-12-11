import type { FakeReply, FakeRoute, RecordedRequest } from './server';

/** Default answers of the fake provider server: one model per shape, the minimal valid bodies. */

const get = (path: string, reply: FakeReply): FakeRoute => {
  return (request: RecordedRequest) =>
    request.method === 'GET' && request.path.split('?')[0] === path ? reply : undefined;
};

/** OpenAI-compatible list (OpenAI, xAI, Mistral, DeepSeek, custom endpoints, LM Studio `/v1`). */
const openAiList = { object: 'list', data: [{ id: 'fake-model', object: 'model', created: 0 }] };

export const defaultRoutes: readonly FakeRoute[] = [
  get('/v1/models', { status: 200, json: openAiList }),
  get('/models', { status: 200, json: openAiList }),
  // Anthropic `GET /v1/models` shares the path; its shape is `{ data: [{ id, display_name }] }`,
  // which package D adds per brand.
  get('/v1beta/models', {
    status: 200,
    json: { models: [{ name: 'models/fake-model', displayName: 'Fake' }] },
  }),
  get('/api/version', { status: 200, json: { version: '0.0.0-fake' } }),
  get('/api/tags', { status: 200, json: { models: [{ name: 'fake-model:latest' }] } }),
  get('/api/v0/models', {
    status: 200,
    json: { data: [{ id: 'fake-model', type: 'llm', max_context_length: 8192 }] },
  }),
  get('/api/v1/key', {
    status: 200,
    json: { data: { label: 'fake', limit: null, usage: 0, limit_reset: null } },
  }),
  get('/api.json', { status: 200, json: {} }),
];
