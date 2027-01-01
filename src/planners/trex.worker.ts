import {
  DepartAfterQuery,
  type GtfsData,
  JourneyFactory,
  loadGTFS,
  MultipleCriteriaFilter,
  prepare,
  RangeQuery,
  Trex,
  toGtfsData,
} from 'trex-planner';
import { toPlainJourney } from './plainJourney';
import type { TrexMessage, TrexRequest, TrexResponse } from './trex.protocol';

/** Each prepared date is a timetable and its transfers, so only the last few asked for are kept. */
const DATES_KEPT = 3;

interface Prepared {
  departAfter: DepartAfterQuery;
  range: RangeQuery;
  ms: number;
}

let gtfs: GtfsData | undefined;
/** The workers a date is prepared on. Each is posted a copy of the timetable. */
let threads = 1;
/** Least recently asked for first. */
const dates = new Map<number, Promise<Prepared>>();
/** One date is prepared at a time, as each takes every worker there is. */
let preparing: Promise<unknown> = Promise.resolve();

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<TrexRequest>) => void) | null;
  postMessage: (message: TrexMessage) => void;
};

scope.onmessage = (event) => {
  const request = event.data;
  handle(request)
    .catch(
      (e: unknown): TrexResponse => ({
        id: request.id,
        type: 'error',
        message: e instanceof Error ? e.message : String(e),
      }),
    )
    .then((response) => {
      scope.postMessage(response);
    });
};

async function handle(request: TrexRequest): Promise<TrexResponse> {
  const { id } = request;

  if (request.type === 'load') {
    await load(request.bytes);
    return { id, type: 'loaded' };
  }

  if (request.type === 'threads') {
    threads = request.threads;
    // prepared again when next asked for, so that the time it took is on this many
    dates.clear();
    return { id, type: 'threadsSet' };
  }

  const prepared = await dateOf(request.date);

  if (request.type === 'prepare') return { id, type: 'prepared', ms: prepared.ms };

  const { origins, destinations, date, time } = request;
  const journeys =
    request.type === 'range'
      ? prepared.range.plan(origins, destinations, localDate(date), time, request.endTime)
      : prepared.departAfter.plan(origins, destinations, localDate(date), time);

  return { id, type: 'planned', journeys: journeys.map(toPlainJourney) };
}

async function load(bytes: ArrayBuffer): Promise<void> {
  const feed = await loadGTFS(new Uint8Array(bytes), {
    onProgress: ({ phase, bytesRead, bytesTotal, entry, rows }) => {
      scope.postMessage({
        type: 'progress',
        progress: { phase, bytesRead, bytesTotal, entry, rows },
      });
    },
  });

  scope.postMessage({
    type: 'progress',
    progress: { phase: 'building', bytesRead: bytes.byteLength, rows: 0 },
  });
  gtfs = toGtfsData(feed);
}

function dateOf(date: number): Promise<Prepared> {
  let prepared = dates.get(date);

  if (!prepared) {
    prepared = preparing.then(() => prepareDate(date));
    preparing = prepared.catch(() => dates.delete(date));
  }

  dates.delete(date);
  dates.set(date, prepared);
  for (const oldest of dates.keys()) {
    if (dates.size <= DATES_KEPT) break;
    dates.delete(oldest);
  }

  return prepared;
}

async function prepareDate(date: number): Promise<Prepared> {
  if (!gtfs) throw new Error('No feed has been loaded yet');

  const started = performance.now();
  // Not every browser lets a worker start workers of its own.
  const data = await prepare(gtfs, localDate(date), {
    threads: typeof Worker === 'undefined' ? 1 : threads,
    createWorker: () =>
      new Worker(new URL('./trexPrepare.worker.ts', import.meta.url), { type: 'module' }),
  });

  const trex = new Trex(data);
  const journeys = new JourneyFactory(data);

  return {
    departAfter: new DepartAfterQuery(trex, journeys, [new MultipleCriteriaFilter()]),
    range: new RangeQuery(trex, journeys),
    ms: performance.now() - started,
  };
}

/** The package reads the date of a Date in local time. */
const localDate = (date: number): Date =>
  new Date(Math.floor(date / 10000), (Math.floor(date / 100) % 100) - 1, date % 100);
