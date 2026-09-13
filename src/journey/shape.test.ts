import { describe, expect, it } from 'vitest';
import { cutLine } from './shape';

const line = (...points: [number, number][]) => Float64Array.from(points.flat());

describe('cutLine', () => {
  it('cuts the line from the point nearest the boarding station to the one nearest the alighting', () => {
    const shape = line([51.0, -1.0], [51.1, -1.1], [51.2, -1.0], [51.3, -1.1], [51.4, -1.0]);

    expect(cutLine(shape, [51.1, -1.1001], [51.3, -1.0999])).toEqual([
      [51.1, -1.1],
      [51.2, -1.0],
      [51.3, -1.1],
    ]);
  });

  it('looks for where the leg is left after where it is boarded, on a line that passes a place twice', () => {
    const loop = line(
      [51.0, -1.0],
      [51.1, -1.0],
      [51.1, -0.9],
      [51.0, -0.9],
      [51.0, -1.0],
      [51.2, -1.0],
    );

    expect(cutLine(loop, [51.1, -0.9], [51.0, -1.0])).toEqual([
      [51.1, -0.9],
      [51.0, -0.9],
      [51.0, -1.0],
    ]);
  });

  it('gives nothing for a line that cannot be drawn between the two', () => {
    expect(cutLine(line([51.0, -1.0]), [51.0, -1.0], [51.1, -1.0])).toBeNull();
    expect(cutLine(line([51.0, -1.0], [51.1, -1.0]), [51.1, -1.0], [51.0, -1.0])).toBeNull();
  });
});
