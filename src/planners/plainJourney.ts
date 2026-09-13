import type { PlainJourney, PlainLeg, PlainTrip } from './toJourney';

/**
 * Strip the parts of a journey that cannot survive the crossing out of a worker.
 *
 * A trip's Service is a class, and posting a message copies an object's data but not the class it
 * belongs to, so it would arrive with its fields and without its methods — worse than leaving it
 * out, because the caller cannot see that it is broken. Whether a trip runs on a date is settled
 * before the journey is returned anyway.
 *
 * Written structurally rather than against either package's types, since each worker that posts a
 * journey back reads the feed with its own copy of the loader.
 */
export function toPlainJourney(journey: {
  legs: unknown[];
  departureTime: number;
  arrivalTime: number;
}): PlainJourney {
  return {
    legs: journey.legs.map(toPlainLeg),
    departureTime: journey.departureTime,
    arrivalTime: journey.arrivalTime,
  };
}

function toPlainLeg(leg: unknown): PlainLeg {
  const timetableLeg = leg as {
    origin: string;
    destination: string;
    stopTimes?: PlainTrip['stopTimes'];
    trip?: PlainTrip & { service?: unknown };
    duration?: number;
    startTime?: number;
    endTime?: number;
    mode?: string;
  };

  if (timetableLeg.trip === undefined) {
    return {
      origin: timetableLeg.origin,
      destination: timetableLeg.destination,
      duration: timetableLeg.duration ?? 0,
      startTime: timetableLeg.startTime ?? 0,
      endTime: timetableLeg.endTime ?? 0,
      // A package may type a transfer without the feed's mode; it is passed on where it is there.
      mode: timetableLeg.mode,
    };
  }

  return {
    origin: timetableLeg.origin,
    destination: timetableLeg.destination,
    stopTimes: timetableLeg.stopTimes ?? [],
    trip: {
      tripId: timetableLeg.trip.tripId,
      routeId: timetableLeg.trip.routeId,
      shortName: timetableLeg.trip.shortName,
      headsign: timetableLeg.trip.headsign,
      stopTimes: timetableLeg.trip.stopTimes,
    },
  };
}
