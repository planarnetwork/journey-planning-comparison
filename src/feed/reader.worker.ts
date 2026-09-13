import { type GTFSFeed, linkTrips, loadGTFS } from '@gb-transit/gtfs-loader';
import { buildIndex } from './buildIndex';
import { toGroups } from './groups';
import type { ReaderMessage, ReaderRequest } from './reader.protocol';
import type { FeedIndex } from './types';

/**
 * Reads the feed for the page, in a worker of its own.
 *
 * The planners each read it too, into whatever they scan. This one reads it for everything else:
 * the station names in the autocomplete, the groups a query may be asked in, the operator a leg
 * belongs to, and the line a train runs along. It is a fourth reading of the same bytes and the
 * same five seconds of parsing, which is the price of the page not depending on which planner
 * happened to load — nothing here has to ask raptor for a station name, and a planner's protocol
 * never has to grow a field because the page wanted something new out of the feed.
 *
 * What crosses back is a few thousand stations and a hundred routes. The feed itself is let go once
 * it has been described, keeping only each trip's line and the lines themselves, which the map asks
 * for a leg at a time.
 */
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<ReaderRequest>) => void) | null;
  postMessage: (message: ReaderMessage, transfer?: Transferable[]) => void;
};

/** The shape each trip runs along, by trip id. */
let tripShapes = new Map<string, string>();
/** Each shape's points as latitude and longitude pairs, flattened. */
let shapes = new Map<string, Float64Array>();

scope.onmessage = (event) => {
  const request = event.data;

  if (request.type === 'line') {
    const shape = tripShapes.get(request.trip);
    const line = shape === undefined ? undefined : shapes.get(shape);
    // A copy, so the one held here survives being handed over.
    const copy = line ? line.slice() : null;
    scope.postMessage({ type: 'line', id: request.id, line: copy }, copy ? [copy.buffer] : []);
    return;
  }

  describe(request.bytes)
    .catch(
      (e: unknown): ReaderMessage => ({
        type: 'failed',
        message: e instanceof Error ? e.message : String(e),
      }),
    )
    .then((message) => {
      scope.postMessage(message);
    });
};

async function describe(bytes: ArrayBuffer): Promise<ReaderMessage> {
  const feed = await loadGTFS(new Uint8Array(bytes), {
    onProgress: (progress) =>
      scope.postMessage({
        type: 'progress',
        progress: {
          phase: progress.phase,
          bytesRead: progress.bytesRead,
          bytesTotal: progress.bytesTotal,
          entry: progress.entry,
          rows: progress.rows,
        },
      }),
  });

  const index = buildIndex(Object.values(feed.stops), feed.routes, feed.agencies);
  keepLines(feed, index);

  return {
    type: 'described',
    index,
    // Areas are read straight off the feed here. A journey planner keeps none of them — an area is
    // a fares construct with no part in planning — so this is the only place they survive.
    groups: toGroups(feed.areas, index.stops),
    trips: feed.trips.length,
  };
}

/**
 * Hold on to the line each trip runs along, and nothing else of the feed.
 *
 * The trips a planner makes from a join or split are not in the feed, so they are made here too, to
 * know their lines by the ids the planners give them.
 */
function keepLines(feed: GTFSFeed, index: FeedIndex): void {
  const station = (stop: string) => index.stops[stop]?.station ?? stop;
  const trips = [...feed.trips, ...linkTrips(feed.trips, feed.links, station)];

  tripShapes = new Map();
  for (const trip of trips) {
    if (trip.shapeId !== undefined) tripShapes.set(trip.tripId, trip.shapeId);
  }

  shapes = new Map();
  for (const [id, points] of Object.entries(feed.shapes)) {
    const line = new Float64Array(points.length * 2);
    points.forEach((point, i) => {
      line[i * 2] = point.latitude;
      line[i * 2 + 1] = point.longitude;
    });
    shapes.set(id, line);
  }
}
