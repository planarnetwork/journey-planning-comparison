import type { PlainJourney } from './toJourney';
import type { LoadProgress } from './types';

/** Dates are YYYYMMDD numbers, as the feed writes them, and times seconds after midnight. */
export type TrexRequest =
  | { id: number; type: 'load'; bytes: ArrayBuffer }
  | { id: number; type: 'threads'; threads: number }
  | { id: number; type: 'prepare'; date: number }
  | {
      id: number;
      type: 'departAfter';
      origins: string[];
      destinations: string[];
      date: number;
      time: number;
    }
  | {
      id: number;
      type: 'range';
      origins: string[];
      destinations: string[];
      date: number;
      time: number;
      endTime: number;
    };

/** A request before the client gives it an id, with Omit spread over the members of the union. */
export type TrexCommand = TrexRequest extends infer R
  ? R extends TrexRequest
    ? Omit<R, 'id'>
    : never
  : never;

export type TrexResponse =
  | { id: number; type: 'loaded' }
  | { id: number; type: 'threadsSet' }
  /** `ms` is what preparing the date took, whenever that was. */
  | { id: number; type: 'prepared'; ms: number }
  | { id: number; type: 'planned'; journeys: PlainJourney[] }
  | { id: number; type: 'error'; message: string };

/** Sent while a request is being handled rather than in answer to it, so it carries no id. */
export type TrexEvent = { type: 'progress'; progress: LoadProgress };

export type TrexMessage = TrexResponse | TrexEvent;

export const isEvent = (message: TrexMessage): message is TrexEvent => !('id' in message);
