import {
  DepartAfterQuery,
  LazyTransferTreeRepository,
  loadGtfs,
  PatternLoader,
  type PatternProvider,
  type StopID,
  StopTable,
  type TransferPatternRepository,
  UrlPatternProvider,
} from 'transfer-pattern-planner';
import { brotliDecompress, looksBrotli, readable } from './brotli';
import { toPlainJourney } from './plainJourney';
import type {
  PatternSource,
  TransferPatternMessage,
  TransferPatternRequest,
  TransferPatternResponse,
} from './transferPattern.protocol';

/**
 * Holds the feed and the patterns, and answers queries against them.
 *
 * The package ships no worker of its own, unlike raptor, so this is that: the feed is hundreds of
 * megabytes of objects and the whole pattern set half a gigabyte more, and neither belongs on the
 * thread drawing the page.
 */
let query: DepartAfterQuery | undefined;

// `self` is typed as a Window here, because the DOM lib and the WebWorker lib cannot both be on
// without colliding, and the rest of the app needs the DOM one.
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<TransferPatternRequest>) => void) | null;
  postMessage: (message: TransferPatternMessage) => void;
};

scope.onmessage = (event) => {
  const request = event.data;
  handle(request)
    .catch(
      (e: unknown): TransferPatternResponse => ({
        id: request.id,
        type: 'error',
        message: e instanceof Error ? e.message : String(e),
      }),
    )
    .then((response) => {
      scope.postMessage(response);
    });
};

async function handle(request: TransferPatternRequest): Promise<TransferPatternResponse> {
  switch (request.type) {
    case 'load':
      return load(request.id, request.bytes, request.patterns);
    case 'plan':
      return plan(request);
  }
}

async function load(
  id: number,
  bytes: ArrayBuffer,
  source: PatternSource,
): Promise<TransferPatternResponse> {
  // One table of stations for the feed and the patterns, so that the two speak of a station the
  // same way. Whichever reaches a station first numbers it, which is why they can be read at once.
  const stops = new StopTable();

  scope.postMessage({
    type: 'progress',
    progress: { phase: 'reading', bytesRead: bytes.byteLength, rows: 0 },
  });

  const [gtfs, patterns] = await Promise.all([
    loadGtfs(new Uint8Array(bytes), stops),
    readPatterns(source, stops),
  ]);

  scope.postMessage({
    type: 'progress',
    progress: { phase: 'building', bytesRead: bytes.byteLength, rows: 0 },
  });

  query = new DepartAfterQuery(gtfs, patterns);

  return { id, type: 'loaded' };
}

/**
 * The whole pattern set, or a reader that fetches one station at a time.
 *
 * Eagerly it is one file of tens of megabytes, held in full. Lazily nothing is read until a query
 * names the station it departs from, and only the hundred most recently asked for are kept.
 *
 * Either way a brotli file is decompressed here rather than by the loader, since a browser cannot
 * decompress brotli and this carries a decoder that can. Gzip is left alone — the loader reads that
 * with `DecompressionStream`, which every environment has — so nothing pays for the decoder unless
 * a file turns out to need it.
 */
function readPatterns(
  source: PatternSource,
  stops: StopTable,
): Promise<TransferPatternRepository> | TransferPatternRepository {
  if (source.kind === 'eager') {
    return loadWholeFile(source.url, stops);
  }

  return new LazyTransferTreeRepository(
    decompressing(new UrlPatternProvider(source.base, { extension: source.extension })),
    stops,
  );
}

/** Fetch the whole set and read it as it downloads, decompressing on the way through. */
async function loadWholeFile(url: string, stops: StopTable): Promise<TransferPatternRepository> {
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(
      `Unable to fetch transfer patterns from ${url}: ${response.status} ${response.statusText}`,
    );
  }

  return new PatternLoader(stops).load(await readable(response.body));
}

/**
 * A provider whose bytes arrive plain, whatever they were published as.
 *
 * The station files are tens of kilobytes, so each is decompressed in one go rather than streamed.
 */
function decompressing(provider: PatternProvider): PatternProvider {
  return {
    async get(station: StopID): Promise<Uint8Array | undefined> {
      const bytes = await provider.get(station);
      if (!bytes) return undefined;
      return looksBrotli(bytes.subarray(0, 4)) ? brotliDecompress(bytes) : bytes;
    },
  };
}

async function plan(
  request: Extract<TransferPatternRequest, { type: 'plan' }>,
): Promise<TransferPatternResponse> {
  if (!query) {
    throw new Error('No feed has been loaded yet, send a load request before planning');
  }

  const journeys = await query.plan(
    request.origins,
    request.destinations,
    new Date(request.date),
    request.time,
  );

  return { id: request.id, type: 'planned', journeys: journeys.map(toPlainJourney) };
}
