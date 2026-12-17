import * as z from 'zod';
import { KodaError } from '../../kernel';

const limit = 1024 * 1024;
const batch = z.array(z.array(z.string().nullable()));
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

export class Results {
  private columns: string[] | undefined;
  private rows: (string | null)[][] = [];
  private lengths: number[] = [];
  private used = 0;
  private count = 0;
  constructor(private readonly redact: (value: string) => string) {}
  add(names: string[], values: unknown) {
    this.columns ??= names.map(this.redact);
    const parsed = batch.safeParse(values);
    if (!parsed.success) throw new KodaError('tool.invalid_input');
    for (const row of parsed.data) {
      const index = this.count++;
      if (index >= 1000 || index !== this.rows.length) continue;
      if (row.length !== this.columns.length) throw new KodaError('tool.invalid_input');
      const clean = row.map((value) => (value === null ? null : this.redact(value)));
      const length = bytes(clean) + (index === 0 ? 0 : 1);
      if (this.used + length > limit) continue;
      this.used += length;
      this.rows.push(clean);
      this.lengths.push(length);
    }
  }
  finish(rowCount: number | null) {
    const result = {
      columns: this.columns ?? [],
      rows: [] as (string | null)[][],
      rowCount,
      omitted: this.count - this.rows.length,
    };
    while (bytes(result) + this.used > limit) {
      const last = this.lengths.pop();
      if (last === undefined) throw new KodaError('net.too_large');
      this.used -= last;
      this.rows.pop();
      result.omitted++;
    }
    return { ...result, rows: this.rows };
  }
}
