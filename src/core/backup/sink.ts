import { once } from 'node:events';
import type { Writable } from 'node:stream';

/** Receives a file piece by piece: waits while the receiver is busy, throws when it is gone. */
export type Sink = (chunk: Uint8Array) => Promise<void>;

/** Lets the server answer its other requests before the work goes on. */
export const pause = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Sends to a stream such as a response, no faster than its reader takes it. */
export function sinkTo(out: Writable): Sink {
  const gone = new AbortController();
  out.on('close', () => {
    gone.abort();
  });
  return async (chunk) => {
    gone.signal.throwIfAborted();
    if (!out.write(chunk)) await once(out, 'drain', { signal: gone.signal });
  };
}
