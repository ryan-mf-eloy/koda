import { createIdGenerator, realClock, type Clock } from '../../kernel';
import type { HostDriver, HostLink } from '../ports';
import { fakeLink } from '../ssh/testing';
import { openPosixDriver, type OpenOptions, type PosixDriverDeps } from './driver';

/** A host on this computer: real shells behind a fake server, with a home folder of its own. */
export async function fakeDriver(
  options: Parameters<typeof fakeLink>[0] & {
    clock?: Clock;
    helper?: PosixDriverDeps['helper'];
    streamSupervisor?: string;
  } = {},
) {
  const { clock = realClock, helper, streamSupervisor = '', ...ssh } = options;
  const fake = await fakeLink(ssh);
  const ids = createIdGenerator(clock);
  const signal = new AbortController().signal;
  const open = (link: HostLink = fake.link, more: Partial<OpenOptions> = {}): Promise<HostDriver> =>
    openPosixDriver(
      link,
      { clock, ids, streamSupervisor, helper: helper ?? (() => Promise.resolve(undefined)) },
      { open: [], trashDays: 7, signal, ...more },
    );
  return { ...fake, ids, open, driver: await open() };
}
