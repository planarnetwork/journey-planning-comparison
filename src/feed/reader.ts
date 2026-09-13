import type { LoadProgress } from '../planners/types';
import type { FeedDescription, ReaderMessage } from './reader.protocol';

/**
 * The lines trains run along, fetched a trip at a time from the worker that read the feed.
 */
export interface TripLines {
  /** Latitude and longitude pairs, flattened, or null for a trip with no line. */
  of(trip: string): Promise<Float64Array | null>;
}

/**
 * Read the feed for the page.
 *
 * What comes back describes the feed in full, and the worker is kept only to answer for the lines
 * trains run along: those are wanted a journey at a time, and holding every one of them on the page
 * would be holding a table of every trip in the country for the few a query shows.
 */
export function describeFeed(
  bytes: ArrayBuffer,
  onProgress?: (progress: LoadProgress) => void,
): Promise<FeedDescription & { lines: TripLines }> {
  const worker = new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, (line: Float64Array | null) => void>();
  const known = new Map<string, Promise<Float64Array | null>>();
  let nextId = 1;

  const lines: TripLines = {
    of(trip) {
      let line = known.get(trip);
      if (!line) {
        const id = nextId++;
        line = new Promise((resolve) => waiting.set(id, resolve));
        known.set(trip, line);
        worker.postMessage({ type: 'line', id, trip });
      }
      return line;
    },
  };

  return new Promise<FeedDescription & { lines: TripLines }>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<ReaderMessage>) => {
      const message = event.data;
      if (message.type === 'progress') return onProgress?.(message.progress);
      if (message.type === 'failed') return reject(new Error(message.message));
      if (message.type === 'line') {
        waiting.get(message.id)?.(message.line);
        waiting.delete(message.id);
        return;
      }
      // Named rather than taken by elimination, so a message added later is ignored instead of
      // resolving this with nothing in it.
      if (message.type !== 'described') return;

      const { index, groups, trips } = message;
      resolve({ index, groups, trips, lines });
    };
    worker.onerror = (event) => reject(new Error(event.message || 'The feed could not be read'));
    worker.postMessage({ type: 'describe', bytes });
  }).catch((e: unknown) => {
    worker.terminate();
    throw e;
  });
}
