export type LocationPoint = {
  latitude: number;
  longitude: number;
  address: string | null;
};

export type TrackingStop = LocationPoint & {
  stop_order: number;
};

export type DriverPoint = {
  latitude: number;
  longitude: number;
  updated_at: string;
};

export type TrackingSnapshot = {
  trip_status: string;

  pickup: LocationPoint;
  dropoff: LocationPoint;

  stops: TrackingStop[];

  driver_location: DriverPoint | null;
  location_available: boolean;

  expires_at: string;
  refreshed_at: string;
};

export type TrackingErrorCode =
  | 'NO_SESSION'
  | 'INVALID_LINK'
  | 'LINK_ENDED'
  | 'TEMP_UNAVAILABLE'
  | 'INVALID_REQUEST';

export type TrackingError = {
  code: TrackingErrorCode;
};

/**
 * Validate data received from the NestJS backend.
 */
export function isTrackingSnapshot(
  value: unknown,
): value is TrackingSnapshot {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return false;
  }

  const data =
    value as Partial<TrackingSnapshot>;

  return (
    typeof data.trip_status === 'string' &&

    isPoint(data.pickup) &&

    isPoint(data.dropoff) &&

    Array.isArray(data.stops) &&

    data.stops.every(
      (stop) =>
        isPoint(stop) &&
        typeof stop.stop_order === 'number',
    ) &&

    typeof data.location_available ===
      'boolean' &&

    (
      data.driver_location === null ||

      (
        !!data.driver_location &&

        typeof data.driver_location.updated_at ===
          'string' &&

        validCoord(
          data.driver_location.latitude,
          data.driver_location.longitude,
        )
      )
    ) &&

    typeof data.expires_at === 'string' &&

    Number.isFinite(
      Date.parse(data.expires_at),
    ) &&

    typeof data.refreshed_at === 'string'
  );
}

function validCoord(
  lat: unknown,
  lng: unknown,
): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&

    Number.isFinite(lat) &&
    Number.isFinite(lng) &&

    lat >= -90 &&
    lat <= 90 &&

    lng >= -180 &&
    lng <= 180
  );
}

function isPoint(
  value: unknown,
): value is LocationPoint {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return false;
  }

  const point = value as Partial<LocationPoint>;

  return (
    validCoord(
      point.latitude,
      point.longitude,
    ) &&

    (
      point.address === null ||
      typeof point.address === 'string'
    )
  );
}


const PUBLIC_GPS_MAX_AGE_MS = 60_000;
const PUBLIC_GPS_FUTURE_SKEW_MS = 5_000;

const TRACKABLE_TRIP_STATUSES = new Set([
  'MATCHED',
  'DRIVER_ARRIVED',
  'IN_PROGRESS',
]);

function hasFreshPublicDriverLocation(
  data: TrackingSnapshot,
): boolean {
  if (
    !data.location_available ||
    !data.driver_location ||
    !TRACKABLE_TRIP_STATUSES.has(data.trip_status)
  ) {
    return false;
  }

  const timestamp = Date.parse(
    data.driver_location.updated_at,
  );

  if (!Number.isFinite(timestamp)) {
    return false;
  }

  const ageMs = Date.now() - timestamp;

  return (
    ageMs >= -PUBLIC_GPS_FUTURE_SKEW_MS &&
    ageMs <= PUBLIC_GPS_MAX_AGE_MS
  );
}

/**
 * Whitelist only permitted public fields.
 *
 * Never forward a complete Trip database record.
 */
export function toPublicSnapshot(
  data: TrackingSnapshot,
): TrackingSnapshot {
  const showDriverLocation =
  hasFreshPublicDriverLocation(data);

  return {
    trip_status: data.trip_status,

    pickup: point(data.pickup),

    dropoff: point(data.dropoff),

    stops: data.stops.map((stop) => ({
      ...point(stop),
      stop_order: stop.stop_order,
    })),

    driver_location:
      showDriverLocation && data.driver_location
        ? {
            latitude:
              data.driver_location.latitude,

            longitude:
              data.driver_location.longitude,

            updated_at:
              data.driver_location.updated_at,
          }
        : null,

    location_available: showDriverLocation,

    expires_at: data.expires_at,

    refreshed_at: data.refreshed_at,
  };
}

function point(
  input: LocationPoint,
): LocationPoint {
  return {
    latitude: input.latitude,
    longitude: input.longitude,
    address: input.address,
  };
}