/** A latitude and longitude, as Leaflet takes them. */
export type LatLng = [number, number];

/**
 * The part of a trip's line a leg rides, from the point nearest where it is boarded to the point
 * nearest where it is left.
 *
 * The feed's shapes run through every station and timing point a train passes, but say nothing of
 * how far along them each call is, so the ends are found by where they are. The alighting end is
 * looked for after the boarding one, so a line that passes the same place twice is cut the way the
 * train runs.
 *
 * `line` is latitude and longitude pairs, flattened. Nothing comes back for a line too short to
 * draw, and the caller draws the leg between its stations instead.
 */
export function cutLine(line: Float64Array, from: LatLng, to: LatLng): LatLng[] | null {
  const count = line.length / 2;
  if (count < 2) return null;

  const start = nearest(line, from, 0, count);
  const end = nearest(line, to, start, count);
  if (end <= start) return null;

  const points: LatLng[] = [];
  for (let i = start; i <= end; i++) points.push([line[i * 2]!, line[i * 2 + 1]!]);
  return points;
}

/** The index of the point in `[first, count)` nearest the place, the first of equally near ones. */
function nearest(
  line: Float64Array,
  [latitude, longitude]: LatLng,
  first: number,
  count: number,
): number {
  // Flat over the distance between two points of a line, and only ever compared.
  const scale = Math.cos((latitude * Math.PI) / 180);
  let best = first;
  let distance = Number.POSITIVE_INFINITY;

  for (let i = first; i < count; i++) {
    const d = (line[i * 2]! - latitude) ** 2 + ((line[i * 2 + 1]! - longitude) * scale) ** 2;
    if (d < distance) {
      best = i;
      distance = d;
    }
  }

  return best;
}
