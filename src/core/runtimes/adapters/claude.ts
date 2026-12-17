import * as z from 'zod';
import { decode } from './events';
import { lines } from './lines';
import type { Channel, Protocol } from './protocol';
import { record } from './usage';

export function claude(c: Channel, id: string): Protocol {
  const write = (msg: unknown) => c.proc.write(Buffer.from(JSON.stringify(msg) + '\n'));
  const writes = new Map<string, string>();
  function accept(frame: unknown) {
    for (const event of decode('claude-cli', frame)) {
      c.emit(event);
      if (
        event.type === 'tool.requested' &&
        ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(event.tool)
      ) {
        const input = record.parse(event.input);
        const path = input.file_path ?? input.notebook_path;
        if (typeof path === 'string' && writes.size < 4096) writes.set(event.callId, path);
      }
      if (event.type === 'tool.finished') {
        const path = writes.get(event.callId);
        writes.delete(event.callId);
        if (path && event.status === 'ok') c.emit({ type: 'file.changed', path, diffRef: null });
      }
    }
  }
  async function read() {
    for await (const line of lines(c.proc.output)) {
      const f = record.parse(JSON.parse(line));
      if (!c.oneShot && f.session_id !== undefined && f.session_id !== id) return c.fail();
      if (f.type === 'result') {
        if (c.oneShot)
          c.emit({ type: 'text.delta', blockId: 'text', text: z.string().parse(f.result) });
        writes.clear();
        c.report(f);
        c.complete(f.is_error ? 'error' : f.subtype === 'error_max_turns' ? 'max-steps' : 'end');
      } else accept(f);
    }
  }
  void read().catch(c.fail);
  async function send(content: string) {
    if (c.oneShot) {
      c.proc.write(Buffer.from(content));
      c.proc.endInput();
      return;
    }
    write({ type: 'user', message: { role: 'user', content } });
  }
  return {
    id,
    send,
    steer: send,
    compact: () => send('/compact'),
    async interrupt() {
      write({
        type: 'control_request',
        request_id: c.deps.uuid(),
        request: { subtype: 'interrupt' },
      });
    },
    async close() {
      c.proc.endInput();
    },
  };
}
