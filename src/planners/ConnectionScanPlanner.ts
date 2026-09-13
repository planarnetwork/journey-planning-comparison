import { version } from 'connection-scan-algorithm/package.json';
import type { FeedIndex } from '../feed/types';
import {
  type ConnectionScanCommand,
  type ConnectionScanMessage,
  type ConnectionScanResponse,
  isEvent,
} from './connectionScan.protocol';
import { runProfileQuery } from './profile';
import type { PlainJourney } from './toJourney';
import type { LoadProgress, Planner, PlannerQuery, PlannerRun } from './types';

/**
 * planarnetwork/connection-scan-algorithm, in a worker written here because the package ships none.
 *
 * The timetable is one list of connections sorted by arrival, and a query is a single pass along
 * it. There is nothing to prepare but the list and no rounds to limit, which is what sets it
 * against RAPTOR: it answers only the earliest arrival at each destination, so a profile of several
 * departures is as many passes.
 */
export class ConnectionScanPlanner implements Planner {
  readonly id = 'csa';
  readonly name = 'Connection scan';
  readonly sub = 'one pass over sorted connections';
  readonly pkg = 'connection-scan-algorithm';
  readonly version = version;
  readonly hue = 140;

  private worker: Worker | undefined;
  private readonly pending = new Map<
    number,
    { resolve: (response: ConnectionScanResponse) => void; reject: (error: Error) => void }
  >();
  private onProgress: ((progress: LoadProgress) => void) | undefined;
  private nextId = 1;

  async load(bytes: ArrayBuffer, onProgress?: (progress: LoadProgress) => void): Promise<void> {
    const worker = new Worker(new URL('./connectionScan.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<ConnectionScanMessage>) => this.receive(event.data);
    worker.onerror = (event) => this.fail(new Error(event.message || `${this.name} failed`));
    this.worker = worker;
    this.onProgress = onProgress;

    try {
      const response = await this.send({ type: 'load', bytes });
      if (response.type !== 'loaded') throw new Error(message(response));
    } finally {
      this.onProgress = undefined;
    }
  }

  plan(query: PlannerQuery, feed: FeedIndex): Promise<PlannerRun> {
    return runProfileQuery(this.search, query, feed);
  }

  terminate(): void {
    this.fail(new Error(`${this.name} was stopped`));
    this.worker?.terminate();
    this.worker = undefined;
  }

  private readonly search = async (
    origins: string[],
    destinations: string[],
    date: Date,
    seconds: number,
  ): Promise<PlainJourney[]> => {
    const response = await this.send({
      type: 'plan',
      origins,
      destinations,
      date: date.getTime(),
      time: seconds,
    });
    if (response.type !== 'planned') throw new Error(message(response));
    return response.journeys;
  };

  private send(command: ConnectionScanCommand): Promise<ConnectionScanResponse> {
    const worker = this.worker;
    if (!worker) return Promise.reject(new Error('No feed has been loaded yet'));

    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ ...command, id });
    });
  }

  private receive(message: ConnectionScanMessage): void {
    if (isEvent(message)) {
      this.onProgress?.(message.progress);
      return;
    }

    const waiting = this.pending.get(message.id);
    if (!waiting) return;
    this.pending.delete(message.id);
    waiting.resolve(message);
  }

  /** Nothing is left waiting on a worker that is not coming back. */
  private fail(error: Error): void {
    for (const waiting of this.pending.values()) waiting.reject(error);
    this.pending.clear();
  }
}

const message = (response: ConnectionScanResponse): string =>
  response.type === 'error' ? response.message : `Unexpected reply ${response.type}`;
