import type { LoadProgress } from '../planners/types';
import type { FeedIndex, GroupIndex } from './types';

export type ReaderRequest =
  | { type: 'describe'; bytes: ArrayBuffer }
  | { type: 'line'; id: number; trip: string };

/** The feed as the page needs it: names, groups, and how much of it there was. */
export interface FeedDescription {
  index: FeedIndex;
  groups: GroupIndex;
  trips: number;
}

export type ReaderMessage =
  | { type: 'progress'; progress: LoadProgress }
  | ({ type: 'described' } & FeedDescription)
  | { type: 'failed'; message: string }
  /** Latitude and longitude pairs, flattened, or null for a trip with no line. */
  | { type: 'line'; id: number; line: Float64Array | null };
