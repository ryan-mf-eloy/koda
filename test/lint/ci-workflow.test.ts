import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { z } from 'zod';

const workflowShape = z.object({
  on: z.object({
    push: z.strictObject({ branches: z.array(z.string()) }),
    pull_request: z.strictObject({}).nullable(),
    workflow_dispatch: z.object({}).nullable(),
  }),
});

function hasCiTriggers(source: string): boolean {
  const doc = parseDocument(source, {
    version: '1.2',
    schema: 'core',
    stringKeys: true,
    uniqueKeys: true,
    resolveKnownTags: false,
    prettyErrors: false,
  });
  if (doc.errors.length || doc.warnings.length) throw new Error('Invalid CI workflow YAML');
  const workflow = workflowShape.safeParse(doc.toJS({ maxAliasCount: 0 }));
  if (!workflow.success) return false;
  const { branches } = workflow.data.on.push;
  return (
    branches.includes('main') &&
    branches.includes('claude/**') &&
    branches.every((branch) => !branch.startsWith('!'))
  );
}

it('L28 AC 13 / L29 AC 1: CI runs for main, claude/**, pull requests and dispatch', () => {
  const workflow = resolve(import.meta.dirname, '../..', '.github', 'workflows', 'ci.yml');
  expect(hasCiTriggers(readFileSync(workflow, 'utf8'))).toBe(true);
});

const push = "push: {branches: [main, 'claude/**']}";
const events = 'pull_request: null, workflow_dispatch: null';
it.each([
  ['comment', `on: {push: {branches: [main]}, ${events}} # claude/**`],
  ['wrong event', `on: {${push}, pull_request_target: null, workflow_dispatch: null}`],
  ['job name', `on: {${push}, pull_request: null}\njobs: {workflow_dispatch: {}}`],
  ['excluded branch', `on: {push: {branches: [main, 'claude/**', '!main']}, ${events}}`],
  ['path filter', `on: {push: {branches: [main, 'claude/**'], paths: ['docs/**']}, ${events}}`],
])('rejects a misleading CI trigger in a %s', (_reason, source) => {
  expect(hasCiTriggers(source)).toBe(false);
});

it('rejects duplicate event keys and alias expansion before checking the triggers', () => {
  expect(() => hasCiTriggers('on: {push: null, push: null}')).toThrow('Invalid CI workflow YAML');
  expect(() => hasCiTriggers('defaults: &events [push]\non: *events')).toThrow(/alias/i);
});
