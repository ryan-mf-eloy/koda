import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ModelProfileSchema } from '@koda/contracts/entities/model';
import { PriceRuleSchema } from '@koda/contracts/entities/price';
import { isKodaError } from '../kernel';
import { brandOfProvider } from './map-entry';
import { mergeProfile } from './merge';
import { parseKodaOverrides } from './overrides';
import { parsePlans } from './plans';
import { parseSnapshot } from './snapshot';

/** The committed resources (L04 §5.3 "the snapshot … is validated by a unit test"). */
const RESOURCES = join(import.meta.dirname, '..', '..', '..', 'resources');
const read = (name: string) => readFileSync(join(RESOURCES, name));

const body = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function rejection(bytes: Uint8Array): { code: string; detail: string } {
  try {
    parseSnapshot(bytes);
  } catch (error) {
    if (isKodaError(error)) return { code: error.code, detail: String(error.detail ?? '') };
    throw error;
  }
  throw new Error('expected a rejection');
}

describe('the committed catalogue snapshot', () => {
  const file = read('catalogue.json.gz');
  const parsed = parseSnapshot(file);

  it('parses with the Core schema and stays within the size budget', () => {
    expect(file.byteLength).toBeLessThanOrEqual(600 * 1024);
    expect(parsed.entries.size).toBeGreaterThan(100);
    expect([...parsed.entries.keys()].some((key) => key.startsWith('anthropic/'))).toBe(true);
  });

  it('gives every model a valid merged profile with every listed effort mapped', () => {
    for (const entry of parsed.entries.values()) {
      const outcome = mergeProfile({
        brand: brandOfProvider(entry.provider),
        slug: entry.slug,
        local: false,
        bundled: entry,
        outputPriceMicro: entry.price?.base.output ?? null,
      });
      if (!outcome.ok) throw new Error(`${entry.key}: ${outcome.detail}`);
      expect(ModelProfileSchema.safeParse(outcome.profile).success).toBe(true);
      for (const level of outcome.profile.efforts) {
        if (outcome.profile.runtime === 'native')
          expect(outcome.profile.effortMap[level], entry.key).toBeDefined();
      }
      if (entry.price) expect(PriceRuleSchema.safeParse(entry.price).success).toBe(true);
    }
  });

  it('ships a valid Koda overrides file and plans file', () => {
    expect(parseKodaOverrides(read('models.overrides.json'))).toBeDefined();
    expect(parsePlans(read('plans.json')).length).toBeGreaterThan(0);
  });

  it('hashes the validated content, so a re-encoded equal body has the same sha', () => {
    const again = parseSnapshot(parsed.body);
    expect(again.sha256).toBe(parsed.sha256);
  });
});

describe('parseSnapshot rejects untrusted bodies (brief §4.1)', () => {
  it('rejects non-JSON, a wrong shape and an out-of-range number, naming paths not values', () => {
    expect(rejection(new TextEncoder().encode('<html>')).code).toBe('provider.catalogue_invalid');
    expect(rejection(body({ anthropic: { models: 'nope' } })).code).toBe(
      'provider.catalogue_invalid',
    );
    const huge = rejection(
      body({
        anthropic: {
          id: 'anthropic',
          models: { m: { id: 'm', name: 'secret-looking-name', cost: { input: 1e12, output: 1 } } },
        },
      }),
    );
    expect(huge.code).toBe('provider.catalogue_invalid');
    expect(huge.detail).not.toContain('secret-looking-name');
    expect(huge.detail).not.toContain('1000000000000');
  });

  it('accepts a gzipped body and drops providers Koda does not map', () => {
    const bytes = gzipSync(
      body({
        unknownvendor: { id: 'unknownvendor', models: { x: { id: 'x', name: 'x' } } },
        deepseek: {
          id: 'deepseek',
          models: {
            'deepseek-chat': {
              id: 'deepseek-chat',
              name: 'DeepSeek',
              modalities: { input: ['text'], output: ['text'] },
              limit: { context: 128_000, output: 8_000 },
            },
          },
        },
      }),
    );
    const parsed = parseSnapshot(bytes);
    expect([...parsed.entries.keys()]).toEqual(['deepseek/deepseek-chat']);
  });
});
