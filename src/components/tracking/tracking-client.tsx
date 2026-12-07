'use client';

import dynamic from 'next/dynamic';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  AlertCircle,
  ArrowDownRight,
  CarFront,
  CheckCircle2,
  Clock3,
  Link2Off,
  MapPin,
  Navigation,
  RefreshCcw,
  ShieldCheck,
} from 'lucide-react';

import type {
  TrackingErrorCode,
  TrackingSnapshot,
} from '@/lib/tracking/types';

const TrackingMap = dynamic(
  () => import('./tracking-map'),
  {
    ssr: false,

    loading: () => (
      <div
        className="map-loading"
        aria-label="Loading interactive map"
      >
        Loading map…
      </div>
    ),
  },
);

type Screen =
  | 'loading'
  | 'active'
  | 'invalid'
  | 'ended'
  | 'missing'
  | 'error';

function classifyError(
  code: TrackingErrorCode | undefined,
  status: number,
): Screen {
  if (
    code === 'LINK_ENDED' ||
    status === 410
  ) {
    return 'ended';
  }

  if (
    code === 'INVALID_LINK' ||
    status === 404
  ) {
    return 'invalid';
  }

  if (
    code === 'NO_SESSION' ||
    status === 401
  ) {
    return 'missing';
  }

  return 'error';
}

async function readError(
  response: Response,
): Promise<TrackingErrorCode | undefined> {
  try {
    const payload: unknown =
      await response.json();

    if (
      payload &&
      typeof payload === 'object' &&
      'code' in payload &&
      typeof payload.code === 'string'
    ) {
      return payload.code as TrackingErrorCode;
    }
  } catch {
    // Never show raw backend errors.
  }

  return undefined;
}

function formatDate(
  iso: string,
): string {
  const date = new Date(iso);

  return Number.isNaN(
    date.getTime(),
  )
    ? 'Unavailable'
    : date.toLocaleTimeString(
        undefined,
        {
          hour: 'numeric',
          minute: '2-digit',
        },
      );
}

function statusCopy(
  status: string,
): string {
  switch (status) {
    case 'MATCHED':
      return 'Driver assigned';

    case 'DRIVER_ARRIVED':
      return 'Driver arrived';

    case 'IN_PROGRESS':
      return 'Trip in progress';

    case 'OFFERED':
      return 'Finding a driver';

    case 'REQUESTED':
      return 'Searching for a driver';

    default:
      return 'Trip status';
  }
}

export default function TrackingClient() {
  const [
    screen,
    setScreen,
  ] = useState<Screen>('loading');

  const [
    trip,
    setTrip,
  ] = useState<TrackingSnapshot | null>(
    null,
  );

  const [
    connectionLost,
    setConnectionLost,
  ] = useState(false);

  const [
    retry,
    setRetry,
  ] = useState(0);

  const incomingToken =
    useRef<string | null>(null);

  const sessionId =
    useRef<string | null>(null);

  /**
   * Initial token exchange or session recovery.
   */
  useEffect(() => {
    const controller =
      new AbortController();

    let cancelled = false;

    const fragment =
      window.location.hash.slice(1);

    if (fragment) {
      incomingToken.current = fragment;

      // Generate a random, non-secret ID
      // for this browser tab.
      const sid = Array.from(
        crypto.getRandomValues(
          new Uint8Array(16),
        ),
      )
        .map((n) =>
          n
            .toString(16)
            .padStart(2, '0'),
        )
        .join('');

      try {
        sessionStorage.setItem(
          'drift247_tracking_sid',
          sid,
        );
      } catch {
        // Private browsing can disable storage.
      }

      sessionId.current = sid;

      // Remove the bearer token BEFORE loading
      // Google Maps or third-party scripts.
      window.history.replaceState(
        null,
        '',
        window.location.pathname +
          window.location.search,
      );
    }

    const initialize = async () => {
      setScreen('loading');

      let storedSid: string | null = null;

      try {
        storedSid = sessionStorage.getItem(
          'drift247_tracking_sid',
        );
      } catch {
        // Storage unavailable.
      }

      const sid =
        sessionId.current ??
        storedSid;

      if (
        !sid ||
        !/^[a-f0-9]{32}$/.test(sid)
      ) {
        setScreen('missing');
        return;
      }

      sessionId.current = sid;

      try {
        const token =
          incomingToken.current;

        const response = await fetch(
          token
            ? '/api/tracking/session'
            : '/api/tracking',

          {
            method:
              token
                ? 'POST'
                : 'GET',

            credentials:
              'same-origin',

            headers: token
              ? {
                  'Content-Type':
                    'application/json',
                }
              : {
                  'X-Tracking-Session':
                    sid,
                },

            body: token
              ? JSON.stringify({
                  token,
                  session_id: sid,
                })
              : undefined,

            cache: 'no-store',

            signal:
              controller.signal,
          },
        );

        if (cancelled) {
          return;
        }

        if (response.ok) {
          const data =
            (
              await response.json()
            ) as TrackingSnapshot;

          if (cancelled) {
            return;
          }

          incomingToken.current = null;

          setTrip(data);

          setConnectionLost(false);

          setScreen('active');
        } else {
          const code =
            await readError(response);

          if (cancelled) {
            return;
          }

          // Retain the original token only
          // for temporary server failures.
          if (
            response.status !== 503 &&
            response.status !== 502
          ) {
            incomingToken.current = null;
          }

          setScreen(
            classifyError(
              code,
              response.status,
            ),
          );
        }
      } catch {
        if (!cancelled) {
          setScreen('error');
        }
      }
    };

    void initialize();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [retry]);

  /**
   * Poll during an active tracking session.
   */
  useEffect(() => {
    if (
      screen !== 'active'
    ) {
      return;
    }

    const controller =
      new AbortController();

    let inFlight = false;
    let stopped = false;

    const refresh = async () => {
      if (
        stopped ||
        inFlight ||
        document.visibilityState === 'hidden'
      ) {
        return;
      }

      inFlight = true;

      try {
        const response =
          await fetch(
            '/api/tracking',
            {
              cache: 'no-store',

              credentials:
                'same-origin',

              headers: {
                'X-Tracking-Session':
                  sessionId.current ?? '',
              },

              signal:
                controller.signal,
            },
          );

        if (stopped) {
          return;
        }

        if (response.ok) {
          const data =
            (
              await response.json()
            ) as TrackingSnapshot;

          if (stopped) {
            return;
          }

          setTrip(data);

          setConnectionLost(false);
        } else {
          const code =
            await readError(response);

          if (stopped) {
            return;
          }

          const next =
            classifyError(
              code,
              response.status,
            );

          if (
            next === 'error'
          ) {
            // Do not portray unverified GPS
            // as live during an outage.
            setConnectionLost(true);

            setTrip((prev) =>
              prev
                ? {
                    ...prev,

                    driver_location:
                      null,

                    location_available:
                      false,
                  }
                : prev,
            );
          } else {
            setScreen(next);
            setTrip(null);
          }
        }
      } catch {
        if (!stopped) {
          setConnectionLost(true);

          setTrip((prev) =>
            prev
              ? {
                  ...prev,

                  driver_location:
                    null,

                  location_available:
                    false,
                }
              : prev,
          );
        }
      } finally {
        inFlight = false;
      }
    };

    const timer =
      window.setInterval(
        () => {
          void refresh();
        },
        10_000,
      );

    const onFocus = () => {
      void refresh();
    };

    window.addEventListener(
      'focus',
      onFocus,
    );

    return () => {
      stopped = true;

      controller.abort();

      window.clearInterval(timer);

      window.removeEventListener(
        'focus',
        onFocus,
      );
    };
  }, [screen]);

  return (
    <div className="tracking-shell">
      <header className="topbar">
        <a
          href="https://www.drift247.africa"
          className="brand"
          aria-label="Drift247 homepage"
          rel="noreferrer"
        >
          <span className="brand-glyph">
            <Navigation
              size={18}
              strokeWidth={3}
            />
          </span>

          <span>
            drift
            <span className="brand-number">
              247
            </span>
          </span>
        </a>

        <span className="topbar-caption">
          <ShieldCheck size={16} />
          Private trip sharing
        </span>
      </header>

      <main className="tracking-main">
        {screen === 'loading' ? (
          <div
            className="center-state"
            role="status"
            aria-live="polite"
          >
            <div className="spinner" />

            <h1>
              Opening your tracking link
            </h1>

            <p>
              Verifying the link and checking
              the latest trip status.
            </p>
          </div>
        ) : screen !== 'active' || !trip ? (
          <div
            className="center-state"
            role="status"
            aria-live="polite"
          >
            <span className="state-icon">
              <Link2Off size={32} />
            </span>

            <h1>
              {screen === 'ended'
                ? 'This trip is no longer being tracked'
                : screen === 'invalid'
                  ? 'This link is no longer available'
                  : screen === 'missing'
                    ? 'Open your original tracking link'
                    : 'Tracking is temporarily unavailable'}
            </h1>

            <p>
              {screen === 'ended'
                ? 'The trip has finished, sharing has expired, or tracking has ended.'
                : screen === 'invalid'
                  ? 'It may have been revoked or replaced. Ask the rider for a new link.'
                  : screen === 'missing'
                    ? 'The sharing link is needed to reopen this trip on this browser.'
                    : 'We could not reach the tracking service. Please try again.'}
            </p>

            {screen === 'error' ? (
              <button
                className="button-primary"
                onClick={() =>
                  setRetry((x) => x + 1)
                }
              >
                <RefreshCcw size={16} />
                Try again
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="intro-row">
              <div>
                <span className="eyebrow">
                  DRIFT247 · LIVE TRIP SHARING
                </span>

                <h1>
                  Follow the journey
                </h1>

                <p>
                  Someone you care about has
                  shared their Drift247 trip
                  with you.
                </p>
              </div>

              <span className="status-chip">
                <span className="pulse-dot" />

                {statusCopy(
                  trip.trip_status,
                )}
              </span>
            </div>

            {connectionLost ? (
              <div
                className="connection-banner"
                role="alert"
              >
                <AlertCircle size={18} />

                Connection interrupted.
                We cannot verify the latest
                trip status or driver location
                right now.
              </div>
            ) : null}

            <div className="tracking-grid">
              <section
                className="map-panel"
                aria-label="Live trip map"
              >
                <div className="map-overline">
                  <span>
                    <MapPin size={17} />
                    Trip map
                  </span>

                  <span className="map-legend">
                    <i className="legend-dot" />

                    {trip.location_available
                      ? 'GPS available'
                      : 'GPS unavailable'}
                  </span>
                </div>

                <TrackingMap
                  trip={trip}
                />

                <div className="map-footnote">
                  <ShieldCheck size={16} />

                  {trip.location_available &&
                  trip.driver_location
                    ? `Driver location last reported at ${formatDate(trip.driver_location.updated_at)}`
                    : 'A current driver location is not available. This does not mean the trip has stopped.'}
                </div>
              </section>

              <aside
                className="details-panel"
                aria-label="Trip information"
              >
                <div className="details-header">
                  <span className="round-icon">
                    <CarFront size={22} />
                  </span>

                  <div>
                    <span className="subtle-label">
                      CURRENT STATUS
                    </span>

                    <h2>
                      {statusCopy(
                        trip.trip_status,
                      )}
                    </h2>
                  </div>
                </div>

                <div className="route-steps">
                  <div className="route-step">
                    <span className="route-point pickup-point" />

                    <div>
                      <span className="route-name">
                        Pickup
                      </span>

                      <strong>
                        {trip.pickup.address ||
                          'Pickup location'}
                      </strong>
                    </div>
                  </div>

                  {trip.stops.map(
                    (stop) => (
                      <div
                        className="route-step"
                        key={stop.stop_order}
                      >
                        <span className="route-point stop-point" />

                        <div>
                          <span className="route-name">
                            Stop {stop.stop_order}
                          </span>

                          <strong>
                            {stop.address ||
                              'Intermediate stop'}
                          </strong>
                        </div>
                      </div>
                    ),
                  )}

                  <div className="route-step route-step-last">
                    <span className="route-point destination-point" />

                    <div>
                      <span className="route-name">
                        Destination
                      </span>

                      <strong>
                        {trip.dropoff.address ||
                          'Trip destination'}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="details-divider" />

                <div className="info-line">
                  <Clock3 size={17} />

                  <span>
                    Last tracking refresh
                  </span>

                  <strong>
                    {formatDate(
                      trip.refreshed_at,
                    )}
                  </strong>
                </div>

                <div className="info-line">
                  <CheckCircle2 size={17} />

                  <span>
                    Link valid until
                  </span>

                  <strong>
                    {formatDate(
                      trip.expires_at,
                    )}
                  </strong>
                </div>

                <div className="privacy-note">
                  <ShieldCheck size={19} />

                  <p>
                    This page shows limited
                    trip information.
                    Contact details, trip PINs,
                    and payment information
                    are never shared.
                  </p>
                </div>
              </aside>
            </div>

            <div className="bottom-note">
              <ArrowDownRight size={17} />

              Location refreshes approximately
              every 10 seconds while this page
              is open.
            </div>
          </>
        )}
      </main>

      <footer className="site-footer">
        © Drift247 · Your journey, connected.
      </footer>
    </div>
  );
}