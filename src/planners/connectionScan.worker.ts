import {
  ConnectionScanAlgorithm,
  DepartAfterQuery,
  JourneyFactory,
  loadGTFS,
  MultipleCriteriaFilter,
  ScanResultsFactory,
  toGtfsData,
} from 'connection-scan-algorithm';
import type {
  ConnectionScanMessage,
  ConnectionScanRequest,
  ConnectionScanResponse,
} from './connectionScan.protocol';
import { toPlainJourney } from './plainJourney';

/**
 * Holds the feed as a list of connections, and scans it for queries.
 *
 * The package ships no worker, so this is that: the timetable is millions of connections, and
 * neither building nor scanning them belongs on the thread drawing the page.
 */
let query: DepartAfterQuery | undefined;

// `self` is typed as a Window here, because the DOM lib and the WebWorker lib cannot both be on
// without colliding, and the rest of the app needs the DOM one.
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<ConnectionScanRequest>) => void) | null;
  postMessage: (message: ConnectionScanMessage) => void;
};

scope.onmessage = (event) => {
  const request = event.data;
  handle(request)
    .catch(
      (e: unknown): ConnectionScanResponse => ({
        id: request.id,
        type: 'error',
        message: e instanceof Error ? e.message : String(e),
      }),
    )
    .then((response) => {
      scope.postMessage(response);
    });
};

async function handle(request: ConnectionScanRequest): Promise<ConnectionScanResponse> {
  switch (request.type) {
    case 'load':
      return load(request.id, request.bytes);
    case 'plan':
      return plan(request);
  }
}

async function load(id: number, bytes: ArrayBuffer): Promise<ConnectionScanResponse> {
  // The loader the package re-exports rather than the app's own, which is an older release: the
  // feed has to be read by the copy that puts it into connections.
  const feed = await loadGTFS(new Uint8Array(bytes), {
    onProgress: (p) => {
      scope.postMessage({
        type: 'progress',
        progress: {
          phase: p.phase,
          bytesRead: p.bytesRead,
          bytesTotal: p.bytesTotal,
          entry: p.entry,
          rows: p.rows,
        },
      });
    },
  });

  scope.postMessage({
    type: 'progress',
    progress: { phase: 'building', bytesRead: bytes.byteLength, rows: 0 },
  });

  const gtfs = toGtfsData(feed);
  const csa = new ConnectionScanAlgorithm(gtfs, new ScanResultsFactory(gtfs));
  query = new DepartAfterQuery(csa, new JourneyFactory(gtfs), [new MultipleCriteriaFilter()]);

  return { id, type: 'loaded' };
}

function plan(request: Extract<ConnectionScanRequest, { type: 'plan' }>): ConnectionScanResponse {
  if (!query) {
    throw new Error('No feed has been loaded yet, send a load request before planning');
  }

  const journeys = query.plan(
    request.origins,
    request.destinations,
    new Date(request.date),
    request.time,
  );

  return { id: request.id, type: 'planned', journeys: journeys.map(toPlainJourney) };
}
