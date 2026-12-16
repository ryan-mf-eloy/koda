import { expect, it, vi } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import type { Kernel } from './types';
import { assemblerPortsOf } from './runner-context';

it('L16 AC 6 passes the scoped schema through context assembly without a second settings lookup', () => {
  const t = migratedTestDb();
  try {
    const inputSchema = {
      type: 'object',
      properties: { koda_account: { type: 'string', enum: ['acc_a', 'acc_b'] } },
    };
    const view = {
      name: 'gmail__list',
      group: 'integration',
      origin: 'integration',
      originRef: 'gmail',
      description: 'List mail',
      inputSchema,
      effectiveClasses: ['read'],
      deferred: false,
    };
    const detail = vi.fn(() => ({ ...view, inputSchema: {} }));
    const registry = { contextFor: vi.fn(() => [view]), detail };
    const ports = assemblerPortsOf(
      { db: t.db } as unknown as Kernel,
      { tools: { registry } } as unknown as Parameters<typeof assemblerPortsOf>[1],
    );
    expect(ports.tools.definitionsFor('run_1', ['read'], 65536)).toEqual([view]);
    expect(registry.contextFor).toHaveBeenCalledWith('run_1', ['read'], 65536);
    expect(detail).not.toHaveBeenCalled();
  } finally {
    t.close();
  }
});
