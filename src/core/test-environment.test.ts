import { resolve } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { scripts } from '../../package.json';

it('L30 AC 22: the Core typecheck rejects explicit undefined on an optional property', () => {
  expect(scripts.typecheck).toMatch(/\btsc\b[^&|]*\btsconfig\.core\.json\b/);
  const project = ts.getParsedCommandLineOfConfigFile(
    resolve(import.meta.dirname, '../../tsconfig.core.json'),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
      },
    },
  );
  if (!project) throw new Error('Core TypeScript configuration could not be loaded');
  expect(project.errors).toEqual([]);

  // Replace this test only in the compiler host. A concurrent build must never see a broken file.
  const path = resolve(import.meta.dirname, 'test-environment.test.ts').replaceAll('\\', '/');
  expect(project.fileNames).toContain(path);
  const fixture = ts.createSourceFile(
    path,
    'type Input = { id?: string };\nconst valid: Input = {};\nconst invalid: Input = { id: undefined };',
    ts.ScriptTarget.Latest,
  );
  const host = ts.createCompilerHost(project.options);
  const original = host.getSourceFile;
  host.getSourceFile = (name, ...args) => (name === path ? fixture : original(name, ...args));
  const program = ts.createProgram([path], project.options, host);
  const diagnostics = program.getSemanticDiagnostics(fixture);
  expect(diagnostics.map((d) => d.code)).toEqual([2375]);
});

it('L30 AC 23: the test script selects both projects and the Core runs in Node', () => {
  expect(scripts.test).toMatch(/\bvitest\s+run\b/);
  expect(scripts.test).toContain('--project node');
  expect(scripts.test).toContain('--project web');
  expect(globalThis).not.toHaveProperty('window');
  expect(process.versions.node).toBeTruthy();
});
