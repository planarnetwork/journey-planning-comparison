import { version } from 'trex-planner/package.json';
import type { FeedIndex } from '../feed/types';
import { toDateNumber } from '../journey/time';
import { HORIZON_MINUTES, type Range, runRangeQuery, type Search } from './profile';
import type { PlainJourney } from './toJourney';
import { isEvent, type TrexCommand, type TrexMessage, type TrexResponse } from './trex.protocol';
import type { LoadProgress, Planner, PlannerQuery, PlannerRun, Threaded } from './types';

const LATE =
  'T-REX plans one date at a time, so it does not carry on to the next morning’s trains.';

/**
 * planarnetwork/trex, in a worker written here, which starts the package's own workers to prepare.
 *
 * Unlike the others it does most of its work before the first query on a date: it finds the
 * changes worth making between that day's trains, which is what `prepare` is. A query then follows
 * only those, and a range query answers a profile of several departures in one search.
 */
export class TrexPlanner implements Planner, Threaded {
  readonly id = 'trex';
  readonly name = 'T-REX';
  readonly sub = 'precomputed transfers, prepared by date';
  readonly pkg = 'trex-planner';
  readonly version = version;
  readonly hue = 250;
  readonly threadsHint =
    'A date is prepared on these workers, and prepared again when the number changes. A search runs on one.';

  private worker: Worker | undefined;
  private readonly pending = new Map<
    number,
    { resolve: (response: TrexResponse) => void; reject: (error: Error) => void }
  >();
  private onProgress: ((progress: LoadProgress) => void) | undefined;
  private nextId = 1;

  constructor(private count: number) {}

  get threads(): number {
    return this.count;
  }

  async load(bytes: ArrayBuffer, onProgress?: (progress: LoadProgress) => void): Promise<void> {
    const worker = new Worker(new URL('./trex.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<TrexMessage>) => this.receive(event.data);
    worker.onerror = (event) => this.fail(new Error(event.message || `${this.name} failed`));
    this.worker = worker;
    this.onProgress = onProgress;

    try {
      const response = await this.send({ type: 'load', bytes });
      if (response.type !== 'loaded') throw new Error(message(response));
      await this.setThreads(this.count);
    } finally {
      this.onProgress = undefined;
    }
  }

  async setThreads(count: number): Promise<void> {
    const response = await this.send({ type: 'threads', threads: count });
    if (response.type !== 'threadsSet') throw new Error(message(response));
    this.count = count;
  }

  async prepare(date: Date): Promise<number> {
    const response = await this.send({ type: 'prepare', date: toDateNumber(date) });
    if (response.type !== 'prepared') throw new Error(message(response));
    return response.ms;
  }

  async plan(query: PlannerQuery, feed: FeedIndex): Promise<PlannerRun> {
    const run = await runRangeQuery(this.range, this.search, query, feed);
    const late = query.time + HORIZON_MINUTES > 1440 && run.journeys.length < query.num;
    return late ? { ...run, note: LATE } : run;
  }

  terminate(): void {
    this.fail(new Error(`${this.name} was stopped`));
    this.worker?.terminate();
    this.worker = undefined;
  }

  private readonly search: Search = (origins, destinations, date, time) =>
    this.journeys({
      type: 'departAfter',
      origins,
      destinations,
      date: toDateNumber(date),
      time,
    });

  private readonly range: Range = (origins, destinations, date, time, endTime) =>
    this.journeys({
      type: 'range',
      origins,
      destinations,
      date: toDateNumber(date),
      time,
      endTime,
    });

  private async journeys(command: TrexCommand): Promise<PlainJourney[]> {
    const response = await this.send(command);
    if (response.type !== 'planned') throw new Error(message(response));
    return response.journeys;
  }

  private send(command: TrexCommand): Promise<TrexResponse> {
    const worker = this.worker;
    if (!worker) return Promise.reject(new Error('No feed has been loaded yet'));

    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ ...command, id });
    });
  }

  private receive(message: TrexMessage): void {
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

const message = (response: TrexResponse): string =>
  response.type === 'error' ? response.message : `Unexpected reply ${response.type}`;
