import { isAbsolute, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Client, Root } from '@modelcontextprotocol/client';
import { KodaError } from '../../kernel';

/** The SDK client, unlike the server id, never survives a restart. */
export function createSessionRoots() {
  const clients = new WeakMap<Client, Map<string, number>>();
  function list(client: Client): Root[] {
    const dirs = clients.get(client);
    return dirs ? [...dirs.keys()].sort().map((uri) => ({ uri })) : [];
  }
  function hold(client: Client, directory: string, onHost = false) {
    if (!(onHost ? posix : { isAbsolute }).isAbsolute(directory))
      throw new KodaError('mcp.invalid_config');
    const uri = pathToFileURL(directory, onHost ? { windows: false } : {}).href;
    const dirs = clients.get(client) ?? new Map<string, number>();
    clients.set(client, dirs);
    const count = dirs.get(uri) ?? 0;
    dirs.set(uri, count + 1);
    const notify = () => void client.sendRootsListChanged().catch(() => {});
    if (!count) notify();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const left = (dirs.get(uri) ?? 1) - 1;
      if (left) dirs.set(uri, left);
      else {
        dirs.delete(uri);
        notify();
      }
    };
  }
  return { list, hold };
}
