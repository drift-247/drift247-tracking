"use client";

import { useEffect, useRef } from "react";

import {
  APIProvider,
  AdvancedMarker,
  Map,
  Pin,
  useMap,
} from "@vis.gl/react-google-maps";

import type { TrackingSnapshot, LocationPoint } from "@/lib/tracking/types";

const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

const mapId = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID;

const toLatLng = (point: { latitude: number; longitude: number }) => ({
  lat: point.latitude,
  lng: point.longitude,
});

/**
 * Fit the map to the trip's pickup,
 * stops and destination.
 */
function FitRoute({ trip }: { trip: TrackingSnapshot }) {
  const map = useMap();

  const hasFitted = useRef(false);

  const pickup = trip.pickup;
  const dropoff = trip.dropoff;
  const stops = trip.stops;

  useEffect(() => {
    if (!map || hasFitted.current) {
      return;
    }

    hasFitted.current = true;

    const bounds = new google.maps.LatLngBounds();

    [pickup, ...stops, dropoff].forEach((point) => {
      bounds.extend(toLatLng(point));
    });

    if (bounds.isEmpty()) {
      return;
    }

    if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
      map.setCenter(toLatLng(pickup));

      map.setZoom(14);

      return;
    }

    map.fitBounds(bounds, 48);
  }, [map, pickup, dropoff, stops]);

  return null;
}

/**
 * Marker used for pickup, stops
 * and destination.
 */
function RouteMarker({
  position,
  color,
  label,
}: {
  position: LocationPoint;
  color: string;
  label: string;
}) {
  return (
    <AdvancedMarker position={toLatLng(position)} title={label}>
      <Pin background={color} borderColor="#ffffff" glyphColor="#ffffff" />
    </AdvancedMarker>
  );
}

export default function TrackingMap({ trip }: { trip: TrackingSnapshot }) {
  // Safe fallback while Google Maps
  // configuration is unavailable.
  if (!key || !mapId) {
    return (
      <div className="map-unconfigured" role="status">
        <span className="map-unconfigured-icon">◎</span>

        <strong>Trip map</strong>

        <span>
          Google Maps configuration is pending. The trip status and locations
          are shown below.
        </span>
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={key}
      region="NG"
      language="en"
      authReferrerPolicy="origin"
      disableUsageAttribution
    >
      <div
        className="map-surface"
        aria-label="Map showing trip pickup, destination and available driver position"
      >
        <Map
          mapId={mapId}
          defaultCenter={toLatLng(trip.pickup)}
          defaultZoom={12}
          gestureHandling="cooperative"
          disableDefaultUI
          zoomControl
          clickableIcons={false}
          style={{
            width: "100%",
            height: "100%",
          }}
        >
          <FitRoute trip={trip} />

          <RouteMarker position={trip.pickup} color="#008ea3" label="Pickup" />

          {trip.stops.map((stop) => (
            <RouteMarker
              key={stop.stop_order}
              position={stop}
              color="#e8a343"
              label={`Stop ${stop.stop_order}`}
            />
          ))}

          <RouteMarker
            position={trip.dropoff}
            color="#d65058"
            label="Destination"
          />

          {trip.location_available && trip.driver_location ? (
            <AdvancedMarker
              position={toLatLng(trip.driver_location)}
              title="Driver's last reported location"
              zIndex={200}
            >
              <div className="driver-map-marker" aria-label="Driver">
                🚗
              </div>
            </AdvancedMarker>
          ) : null}
        </Map>
      </div>
    </APIProvider>
  );
}