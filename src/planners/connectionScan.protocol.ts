import type { PlainJourney } from './toJourney';
import type { LoadProgress } from './types';

export type ConnectionScanRequest =
  | { id: number; type: 'load'; bytes: ArrayBuffer }
  | {
      id: number;
      type: 'plan';
      origins: string[];
      destinations: string[];
      date: number;
      time: number;
    };

/**
 * A request before the client gives it an id. Omit has to be spread over the members of the union
 * by hand, since applied to the union as a whole it would keep only the keys they all share.
 */
export type ConnectionScanCommand = ConnectionScanRequest extends infer R
  ? R extends ConnectionScanRequest
    ? Omit<R, 'id'>
    : never
  : never;

export type ConnectionScanResponse =
  | { id: number; type: 'loaded' }
  | { id: number; type: 'planned'; journeys: PlainJourney[] }
  | { id: number; type: 'error'; message: string };

/** Sent while a request is being handled rather than in answer to it, so it carries no id. */
export type ConnectionScanEvent = { type: 'progress'; progress: LoadProgress };

export type ConnectionScanMessage = ConnectionScanResponse | ConnectionScanEvent;

export const isEvent = (message: ConnectionScanMessage): message is ConnectionScanEvent =>
  !('id' in message);
